/* Turns the different Google Timeline export formats into one simple model.
 *
 * Supported inputs
 *   Android phone export  { semanticSegments: [...], rawSignals: [...] }
 *   iPhone / array export [ { startTime, endTime, visit | activity | timelinePath } ]
 *   Older Takeout months  { timelineObjects: [ { placeVisit | activitySegment } ] }
 *   Older Takeout raw     { locations: [...] }   (Records.json)
 *   Takeout Settings.json recognised, but it contains no locations
 *
 * Nothing is invented: a route contains only coordinates found in the export,
 * and `quality` records what kind of coordinates those are.
 */
import type { Journey, LatLng, Moment, ParsedTimeline, RoutePoint, SettingsInfo, Visit } from './types.ts';
import { MINUTE, dayKey, distance, fmtCoords, lowerBound, pathLength } from './utils.ts';

const MAX_ACCURACY_M = 100;         // ignore raw signals vaguer than this
const TRACK_GAP_MS = 30 * MINUTE;   // a longer silence starts a new track
const MIN_TRACK_M = 100;            // smaller wiggles are GPS jitter
const STATIONARY_M = 15;            // thins Records.json while standing still

type Raw = Record<string, unknown>;
type TimedPoint = LatLng & Moment;
type Activity = {
  start: Moment; end: Moment; from: LatLng | null; to: LatLng | null;
  mode: string; metres: number | null; inferred: LatLng[];
};
export type Format = 'segments' | 'timelineObjects' | 'records' | 'settings' | 'unknown';

/* ---------- Small readers ---------- */

const isObject = (v: unknown): v is Raw => v !== null && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Raw => (isObject(v) ? v : {});
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter(isObject) : []);
const text = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Accepts "2026-01-01T10:00:00.000+05:00", "...Z", or epoch milliseconds. */
export function readTime(value: unknown, offsetMinutes?: unknown): Moment | null {
  const raw = text(value);
  if (!raw) return null;
  const ms = /^\d{11,}$/.test(raw) ? Number(raw) : Date.parse(raw);
  if (!Number.isFinite(ms)) return null;

  let off = toNumber(offsetMinutes);
  if (off === null && raw.includes('T')) {
    const match = /([+-])(\d\d):?(\d\d)$/.exec(raw);
    if (match) off = (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
  }
  return { ms, off };
}

function validPoint(lat: number | null, lng: number | null): LatLng | null {
  if (lat === null || lng === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null; // placeholder for "unknown"
  return { lat, lng };
}

function fromE7(raw: unknown): number | null {
  let n = toNumber(raw);
  if (n === null) return null;
  if (n > 1_800_000_000) n -= 4_294_967_296; // known overflow in some old exports
  return n / 1e7;
}

/** Accepts "31.5°, 74.3°", "geo:31.5,74.3", { latLng }, and the E7 integers. */
export function readPoint(value: unknown): LatLng | null {
  if (typeof value === 'string') {
    const match = /^(?:geo:)?\s*(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)°?/.exec(value.trim());
    return match ? validPoint(Number(match[1]), Number(match[2])) : null;
  }
  if (!isObject(value)) return null;
  const nested = value.latLng ?? value.LatLng;
  if (nested) return readPoint(nested);
  return validPoint(fromE7(value.latitudeE7 ?? value.latE7), fromE7(value.longitudeE7 ?? value.lngE7));
}

/* ---------- Labels ---------- */

const PLACE_LABELS: Record<string, string> = {
  HOME: 'Home',
  INFERRED_HOME: 'Home',
  WORK: 'Work',
  INFERRED_WORK: 'Work',
};
const normalise = (type: unknown) =>
  String(type ?? '').trim().toUpperCase().replace(/^TYPE_/, '').replace(/[\s-]+/g, '_');
const placeLabel = (type: unknown) => PLACE_LABELS[normalise(type)] ?? null;

const MODES: Record<string, string> = {
  WALKING: 'Walking', ON_FOOT: 'Walking', RUNNING: 'Running', HIKING: 'Hiking',
  CYCLING: 'Cycling', ON_BICYCLE: 'Cycling',
  IN_PASSENGER_VEHICLE: 'Driving', IN_VEHICLE: 'Driving', IN_ROAD_VEHICLE: 'Driving', DRIVING: 'Driving',
  MOTORCYCLING: 'Motorcycle', IN_TAXI: 'Taxi',
  IN_BUS: 'Bus', IN_TRAIN: 'Train', IN_RAIL_VEHICLE: 'Train', IN_SUBWAY: 'Subway', IN_TRAM: 'Tram',
  IN_FERRY: 'Ferry', FLYING: 'Flight',
};
const UNKNOWN_MODE = 'Unknown mode';

function modeLabel(type: unknown): string {
  const key = normalise(type);
  if (!key || key.startsWith('UNKNOWN')) return UNKNOWN_MODE;
  if (MODES[key]) return MODES[key];
  const words = key.toLowerCase().replace(/^in_/, '').replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const placeName = (visit: Visit) => visit.name ?? visit.label ?? 'Unnamed place';
export const journeyName = (journey: Journey) => (journey.unclassified ? 'Unclassified movement' : journey.mode);

/* ---------- Format detection ---------- */

export function detectFormat(json: unknown): Format {
  if (Array.isArray(json)) {
    return json.some((s) => isObject(s) && s.startTime && (s.visit || s.activity || s.timelinePath))
      ? 'segments' : 'unknown';
  }
  if (!isObject(json)) return 'unknown';
  if (Array.isArray(json.semanticSegments) || Array.isArray(json.rawSignals)) return 'segments';
  if (Array.isArray(json.timelineObjects)) return 'timelineObjects';
  if (Array.isArray(json.locations)) return 'records';
  if (Array.isArray(json.deviceSettings) || 'timelineEnabled' in json || 'historyEnabled' in json) return 'settings';
  return 'unknown';
}

/** Facts worth telling the user when they only have Settings.json. */
export function readSettings(json: unknown): SettingsInfo {
  const settings = obj(json);
  return {
    retentionDays: toNumber(settings.retentionWindowDays),
    devicesWithData: [...new Set(list(settings.deviceSettings)
      .filter((d) => obj(d.deviceActiveness).hasSavedTimelineData)
      .map((d) => text(d.devicePrettyName) ?? 'Unnamed device'))],
  };
}

/* ---------- Collector: one per load, may receive several files ---------- */

type VisitInput = {
  start: Moment | null; end: Moment | null; point: LatLng | null;
  name?: unknown; type?: unknown; address?: unknown; placeId?: unknown; nested: boolean;
};
type ActivityInput = {
  start: Moment | null; end: Moment | null; from: LatLng | null; to: LatLng | null;
  type: unknown; metres: number | null; inferred?: LatLng[];
};

export class Collector {
  private visits: (Omit<Visit, 'id'> & { placeId: string | null })[] = [];
  private activities: Activity[] = [];   // become journeys in finish()
  private pathPoints: TimedPoint[] = []; // recorded points that belong to the Timeline
  private rawPoints: TimedPoint[] = [];  // recorded points from rawSignals / Records.json
  private labels = new Map<string, string>();
  private seen = new Set<string>();
  private skipped = 0;

  /** Adds one parsed JSON file and returns its detected format. */
  add(json: unknown): Format {
    const format = detectFormat(json);
    if (format === 'segments') this.addSegments(json);
    if (format === 'timelineObjects') this.addTimelineObjects(obj(json));
    if (format === 'records') this.addRecords(obj(json));
    return format;
  }

  /** The same segment can appear in two overlapping exports. */
  private isDuplicate(kind: string, start: Moment, end: Moment, point: LatLng | null): boolean {
    const key = [kind, start.ms, end.ms, point ? fmtCoords(point) : ''].join('|');
    if (this.seen.has(key)) return true;
    this.seen.add(key);
    return false;
  }

  private addVisit({ start, end, point, name, type, address, placeId, nested }: VisitInput) {
    if (!start || !end || end.ms < start.ms) { this.skipped++; return; }
    if (this.isDuplicate(nested ? 'nested' : 'visit', start, end, point)) return;
    this.visits.push({
      kind: 'visit', start, end, ...days(start, end), point, nested,
      name: text(name), label: placeLabel(type), labelIsGuess: normalise(type).startsWith('INFERRED_'), address: text(address),
      placeId: text(placeId), placeKey: null,
    });
  }

  private addActivity({ start, end, from, to, type, metres, inferred = [] }: ActivityInput) {
    if (!start || !end || end.ms < start.ms) { this.skipped++; return; }
    if (this.isDuplicate('journey', start, end, from)) return;
    this.activities.push({ start, end, from, to, mode: modeLabel(type), metres, inferred });
  }

  /* Current phone exports (Android object, or iPhone-style array). */
  private addSegments(json: unknown) {
    const file = obj(json);

    for (const s of list(Array.isArray(json) ? json : file.semanticSegments)) {
      const start = readTime(s.startTime, s.startTimeTimezoneUtcOffsetMinutes);
      const end = readTime(s.endTime, s.endTimeTimezoneUtcOffsetMinutes);

      if (isObject(s.visit)) {
        const place = obj(s.visit.topCandidate);
        this.addVisit({
          start, end,
          point: readPoint(place.placeLocation),
          name: place.name ?? place.placeName,
          type: place.semanticType,
          placeId: place.placeId ?? place.placeID,
          nested: Number(s.visit.hierarchyLevel) > 0,
        });
      } else if (isObject(s.activity)) {
        this.addActivity({
          start, end,
          from: readPoint(s.activity.start),
          to: readPoint(s.activity.end),
          type: obj(s.activity.topCandidate).type,
          metres: toNumber(s.activity.distanceMeters),
        });
      } else if (Array.isArray(s.timelinePath)) {
        for (const entry of list(s.timelinePath)) this.addPathPoint(entry, start);
      }
    }

    for (const signal of list(file.rawSignals)) {
      if (!isObject(signal.position)) continue; // Wi-Fi scans etc. hold no position
      const p = signal.position;
      this.addRawPoint(readPoint(p), readTime(p.timestamp), toNumber(p.accuracyMeters));
    }

    for (const place of list(obj(file.userLocationProfile).frequentPlaces)) {
      const id = text(place.placeId);
      const label = placeLabel(place.label);
      if (id && label) this.labels.set(id, label);
    }
  }

  private addPathPoint(entry: Raw, start: Moment | null) {
    const point = readPoint(entry.point);
    const minutes = toNumber(entry.durationMinutesOffsetFromStartTime);
    const time = readTime(entry.time, start?.off) ??
      (start && minutes !== null ? { ms: start.ms + minutes * MINUTE, off: start.off } : null);
    if (point && time) this.pathPoints.push({ ...point, ...time });
    else this.skipped++;
  }

  /* Older Takeout: Semantic Location History/2022/2022_MAY.json */
  private addTimelineObjects(json: Raw) {
    for (const object of list(json.timelineObjects)) {
      if (isObject(object.placeVisit)) this.addPlaceVisit(object.placeVisit, false);
      else if (isObject(object.activitySegment)) this.addActivitySegment(object.activitySegment);
    }
  }

  private addPlaceVisit(visit: Raw, nested: boolean) {
    const place = obj(visit.location);
    this.addVisit({
      ...readDuration(visit.duration),
      point: readPoint(place) ?? readPoint({ latitudeE7: visit.centerLatE7, longitudeE7: visit.centerLngE7 }),
      name: place.name, type: place.semanticType, address: place.address, placeId: place.placeId,
      nested,
    });
    for (const child of list(visit.childVisits)) this.addPlaceVisit(child, true);
  }

  private addActivitySegment(segment: Raw) {
    this.addActivity({
      ...readDuration(segment.duration),
      from: readPoint(segment.startLocation),
      to: readPoint(segment.endLocation),
      type: segment.activityType,
      metres: toNumber(segment.distance),
      inferred: list(obj(segment.waypointPath).waypoints).map(readPoint).filter((p) => p !== null),
    });
    for (const raw of list(obj(segment.simplifiedRawPath).points)) {
      const point = readPoint(raw);
      const time = readTime(raw.timestamp ?? raw.timestampMs);
      if (point && time) this.pathPoints.push({ ...point, ...time });
    }
  }

  /* Older Takeout: Records.json / Location History.json */
  private addRecords(json: Raw) {
    for (const r of list(json.locations)) {
      this.addRawPoint(readPoint(r), readTime(r.timestamp ?? r.timestampMs), toNumber(r.accuracy));
    }
  }

  private addRawPoint(point: LatLng | null, time: Moment | null, accuracy: number | null) {
    if (!point || !time) { this.skipped++; return; }
    if (accuracy !== null && accuracy > MAX_ACCURACY_M) return;
    this.rawPoints.push({ ...point, ...time });
  }

  /* ---------- Build the final model ---------- */

  finish(): ParsedTimeline {
    const byTime = (a: TimedPoint, b: TimedPoint) => a.ms - b.ms;
    this.pathPoints.sort(byTime);
    const allPoints = this.rawPoints.length
      ? [...this.pathPoints, ...this.rawPoints].sort(byTime) : this.pathPoints;

    const hasSegments = this.visits.length > 0 || this.activities.length > 0;
    const journeys = [
      ...this.activities.map((a) => buildJourney(a, allPoints)),
      ...(hasSegments
        ? buildTracks(this.pathPoints, [...this.visits, ...this.activities])
        : buildTracks(thinStationary(allPoints), [])),
    ];

    const visits = this.visits.map(({ placeId, ...visit }) => ({
      ...visit,
      label: visit.label ?? (placeId ? this.labels.get(placeId) ?? null : null),
      placeKey: placeId ?? (visit.point ? `${visit.point.lat.toFixed(3)},${visit.point.lng.toFixed(3)}` : null),
    }));

    return {
      visits: visits.sort(inOrder).map((v, i) => ({ ...v, id: 'v' + i })),
      journeys: journeys.sort(inOrder).map((j, i) => ({ ...j, id: 'j' + i })),
      skipped: this.skipped,
    };
  }
}

/** Sorts visits and journeys chronologically. */
export const inOrder = (a: { start: Moment; end: Moment }, b: { start: Moment; end: Moment }) =>
  a.start.ms - b.start.ms || a.end.ms - b.end.ms;

/** The local calendar days an item touches. */
function days(start: Moment, end: Moment) {
  const startDay = dayKey(start);
  // Ending exactly at midnight does not touch the next day.
  const endDay = dayKey({ ms: Math.max(start.ms, end.ms - 1), off: end.off });
  return { startDay, endDay: endDay < startDay ? startDay : endDay }; // earlier when flying west
}

function readDuration(duration: unknown) {
  const d = obj(duration);
  return {
    start: readTime(d.startTimestamp ?? d.startTimestampMs),
    end: readTime(d.endTimestamp ?? d.endTimestampMs),
  };
}

function buildJourney({ start, end, from, to, mode, metres, inferred }: Activity, points: TimedPoint[]): Omit<Journey, 'id'> {
  const recorded: RoutePoint[] = [];
  for (let i = lowerBound(points, start.ms, (p) => p.ms); i < points.length && points[i].ms <= end.ms; i++) {
    recorded.push({ lat: points[i].lat, lng: points[i].lng, ms: points[i].ms });
  }

  const middle = recorded.length ? recorded : inferred.map((p) => ({ ...p, ms: null }));
  const route: RoutePoint[] = [...middle];
  if (from) route.unshift({ ...from, ms: start.ms });
  if (to) route.push({ ...to, ms: end.ms });

  // Recorded points that merely repeat the start or end add no route detail.
  const hasDetail = middle.some((p) => (!from || distance(p, from) > 1) && (!to || distance(p, to) > 1));
  let quality: Journey['quality'] = 'approx';
  if (route.length < 2) quality = 'none';
  else if (hasDetail) quality = recorded.length ? 'recorded' : 'inferred';

  return {
    kind: 'journey', start, end, ...days(start, end), mode, route, quality,
    pointCount: recorded.length,
    distance: metres ?? (route.length > 1 ? pathLength(route) : null),
    distanceSource: metres !== null ? 'export' : 'measured',
    unclassified: false,
  };
}

/* Recorded points outside every visit and activity still show real movement.
 * Join neighbours into "unclassified" tracks, never across a visit, an
 * activity or a long silence. */
function buildTracks(points: TimedPoint[], segments: { start: Moment; end: Moment }[]): Omit<Journey, 'id'>[] {
  const spans = segments.map((s) => ({ from: s.start.ms, to: s.end.ms })).sort((a, b) => a.from - b.from);
  const tracks: Omit<Journey, 'id'>[] = [];
  let run: TimedPoint[] = [];

  const close = () => {
    const metres = pathLength(run);
    if (metres >= MIN_TRACK_M) {
      const start = { ms: run[0].ms, off: run[0].off };
      const end = { ms: run[run.length - 1].ms, off: run[run.length - 1].off };
      tracks.push({
        kind: 'journey', start, end, ...days(start, end), mode: UNKNOWN_MODE,
        route: run.map(({ lat, lng, ms }) => ({ lat, lng, ms })),
        quality: 'recorded', pointCount: run.length,
        distance: metres, distanceSource: 'measured', unclassified: true,
      });
    }
    run = [];
  };

  let next = 0; // first span that starts after the current point
  let coveredUntil = -Infinity;
  for (const point of points) {
    const before = next;
    while (next < spans.length && spans[next].from <= point.ms) {
      coveredUntil = Math.max(coveredUntil, spans[next].to);
      next++;
    }
    const previous = run.at(-1);
    const gap = previous && (point.ms - previous.ms > TRACK_GAP_MS || dayKey(point) !== dayKey(previous));
    if (next !== before || gap) close();
    if (point.ms > coveredUntil) run.push(point);
  }
  close();
  return tracks;
}

/* Keeps the first and last point of each stationary spell. */
function thinStationary(points: TimedPoint[]): TimedPoint[] {
  const kept: TimedPoint[] = [];
  let anchor: TimedPoint | null = null;
  points.forEach((point, i) => {
    const following = points[i + 1];
    const moved = !anchor || distance(anchor, point) >= STATIONARY_M;
    const aboutToMove = !following || distance(anchor ?? point, following) >= STATIONARY_M;
    if (moved) anchor = point;
    if (moved || aboutToMove) kept.push(point);
  });
  return kept;
}
