/* Turns the different Google Timeline export formats into one simple model.
 *
 * Supported inputs
 *   Android phone export  { semanticSegments: [...], rawSignals: [...] }
 *   iPhone / array export [ { startTime, endTime, visit | activity | timelinePath } ]
 *   Older Takeout months  { timelineObjects: [ { placeVisit | activitySegment } ] }
 *   Older Takeout raw     { locations: [...] }   (Records.json)
 *   Takeout Settings.json recognised, but it contains no locations
 *
 * Output: { visits, journeys, warnings }
 *   visit   { kind, id, start, end, lat, lng, name, label, address, placeKey, nested }
 *   journey { kind, id, start, end, mode, distance, distanceSource, route, quality, pointCount }
 *
 * Nothing is invented: a journey's route contains only coordinates found in
 * the export, and `quality` records what kind of coordinates those are:
 *   'recorded' - has location points recorded along the way
 *   'inferred' - has a path that Google worked out (older exports only)
 *   'approx'   - only a start and an end, so the line between is a guess
 *   'none'     - not enough coordinates to draw anything
 */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;

  const MAX_ACCURACY_M = 100;            // ignore raw signals vaguer than this
  const TRACK_GAP_MS = 30 * U.MINUTE;    // a longer silence starts a new track
  const MIN_TRACK_M = 100;               // smaller wiggles are GPS jitter
  const STATIONARY_M = 15;               // thins Records.json while standing still

  /* ---------- Small readers ---------- */

  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const list = (v) => (Array.isArray(v) ? v.filter(isObject) : []);

  function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  /* Accepts "2026-01-01T10:00:00.000+05:00", "...Z", or epoch milliseconds. */
  function readTime(value, offsetMinutes) {
    if (value === null || value === undefined) return null;
    const text = String(value);
    const ms = /^\d{11,}$/.test(text) ? Number(text) : Date.parse(text);
    if (!Number.isFinite(ms)) return null;

    let off = toNumber(offsetMinutes);
    if (off === null) {
      const match = /([+-])(\d\d):?(\d\d)$/.exec(text);
      if (match && text.includes('T')) {
        off = (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
      }
    }
    return { ms, off };
  }

  function validPoint(lat, lng) {
    if (lat === null || lng === null) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    if (lat === 0 && lng === 0) return null; // placeholder for "unknown"
    return { lat, lng };
  }

  /* Accepts "31.5°, 74.3°", "geo:31.5,74.3", { latLng }, and the E7 integers. */
  function readPoint(value) {
    if (typeof value === 'string') {
      const match = /^(?:geo:)?\s*(-?\d+(?:\.\d+)?)°?\s*,\s*(-?\d+(?:\.\d+)?)°?/.exec(value.trim());
      return match ? validPoint(Number(match[1]), Number(match[2])) : null;
    }
    if (!isObject(value)) return null;
    if (value.latLng || value.LatLng) return readPoint(value.latLng || value.LatLng);

    const fromE7 = (raw) => {
      let n = toNumber(raw);
      if (n === null) return null;
      if (n > 1800000000) n -= 4294967296; // known overflow in some old exports
      return n / 1e7;
    };
    return validPoint(
      fromE7(value.latitudeE7 ?? value.latE7),
      fromE7(value.longitudeE7 ?? value.lngE7));
  }

  /* ---------- Labels ---------- */

  const PLACE_LABELS = {
    HOME: 'Home',
    INFERRED_HOME: 'Home (Google’s guess)',
    WORK: 'Work',
    INFERRED_WORK: 'Work (Google’s guess)',
  };
  const normalise = (type) => String(type || '').trim().toUpperCase().replace(/^TYPE_/, '').replace(/[\s-]+/g, '_');
  const placeLabel = (type) => PLACE_LABELS[normalise(type)] || null;

  const MODES = {
    WALKING: 'Walking', ON_FOOT: 'Walking', RUNNING: 'Running', HIKING: 'Hiking',
    CYCLING: 'Cycling', ON_BICYCLE: 'Cycling',
    IN_PASSENGER_VEHICLE: 'Driving', IN_VEHICLE: 'Driving', IN_ROAD_VEHICLE: 'Driving', DRIVING: 'Driving',
    MOTORCYCLING: 'Motorcycle', IN_TAXI: 'Taxi',
    IN_BUS: 'Bus', IN_TRAIN: 'Train', IN_RAIL_VEHICLE: 'Train', IN_SUBWAY: 'Subway', IN_TRAM: 'Tram',
    IN_FERRY: 'Ferry', FLYING: 'Flight',
  };
  const UNKNOWN_MODE = 'Unknown mode';
  function modeLabel(type) {
    const key = normalise(type);
    if (!key || key.startsWith('UNKNOWN')) return UNKNOWN_MODE;
    if (MODES[key]) return MODES[key];
    const words = key.toLowerCase().replace(/^in_/, '').replace(/_/g, ' ');
    return words[0].toUpperCase() + words.slice(1);
  }

  /* ---------- Format detection ---------- */

  function detectFormat(json) {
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

  /* Facts worth telling the user when they only have Settings.json. */
  function readSettings(json) {
    return {
      retentionDays: toNumber(json.retentionWindowDays),
      devicesWithData: [...new Set(list(json.deviceSettings)
        .filter((d) => d.deviceActiveness && d.deviceActiveness.hasSavedTimelineData)
        .map((d) => String(d.devicePrettyName || 'Unnamed device')))],
    };
  }

  /* ---------- Collector: one per load, may receive several files ---------- */

  class Collector {
    constructor() {
      this.visits = [];
      this.activities = [];   // becomes journeys in finish()
      this.pathPoints = [];   // recorded points that belong to the Timeline
      this.rawPoints = [];    // recorded points from rawSignals / Records.json
      this.labels = new Map();
      this.seen = new Set();
      this.skipped = 0;
    }

    /* Adds one parsed JSON file and returns its detected format. */
    add(json) {
      const format = detectFormat(json);
      if (format === 'segments') this.addSegments(json);
      if (format === 'timelineObjects') this.addTimelineObjects(json);
      if (format === 'records') this.addRecords(json);
      return format;
    }

    /* The same segment can appear in two overlapping exports. */
    isDuplicate(kind, start, end, point) {
      const key = [kind, start.ms, end.ms, point ? U.fmtCoords(point) : ''].join('|');
      if (this.seen.has(key)) return true;
      this.seen.add(key);
      return false;
    }

    addVisit({ start, end, point, name, type, address, placeId, nested }) {
      if (!start || !end || end.ms < start.ms) { this.skipped++; return; }
      if (this.isDuplicate(nested ? 'nested' : 'visit', start, end, point)) return;
      this.visits.push({
        kind: 'visit', start, end,
        lat: point ? point.lat : null,
        lng: point ? point.lng : null,
        name: name ? String(name) : null,
        label: placeLabel(type),
        address: address ? String(address) : null,
        placeId: placeId ? String(placeId) : null,
        nested: Boolean(nested),
      });
    }

    addActivity({ start, end, from, to, type, metres, inferred }) {
      if (!start || !end || end.ms < start.ms) { this.skipped++; return; }
      if (this.isDuplicate('journey', start, end, from)) return;
      this.activities.push({ start, end, from, to, mode: modeLabel(type), metres, inferred: inferred || [] });
    }

    /* Current phone exports (Android object, or iPhone-style array). */
    addSegments(json) {
      const segments = Array.isArray(json) ? json : json.semanticSegments;

      for (const s of list(segments)) {
        const start = readTime(s.startTime, s.startTimeTimezoneUtcOffsetMinutes);
        const end = readTime(s.endTime, s.endTimeTimezoneUtcOffsetMinutes);

        if (isObject(s.visit)) {
          const place = s.visit.topCandidate || {};
          this.addVisit({
            start, end,
            point: readPoint(place.placeLocation),
            name: place.name || place.placeName,
            type: place.semanticType,
            placeId: place.placeId || place.placeID,
            nested: Number(s.visit.hierarchyLevel) > 0,
          });
        } else if (isObject(s.activity)) {
          this.addActivity({
            start, end,
            from: readPoint(s.activity.start),
            to: readPoint(s.activity.end),
            type: (s.activity.topCandidate || {}).type,
            metres: toNumber(s.activity.distanceMeters),
          });
        } else if (Array.isArray(s.timelinePath)) {
          for (const entry of list(s.timelinePath)) {
            const point = readPoint(entry.point);
            let time = readTime(entry.time);
            const minutes = toNumber(entry.durationMinutesOffsetFromStartTime);
            if (!time && start && minutes !== null) time = { ms: start.ms + minutes * U.MINUTE, off: start.off };
            if (point && time) {
              if (start && start.off !== null) time.off = start.off;
              this.pathPoints.push({ ...point, ...time });
            } else this.skipped++;
          }
        }
      }

      if (Array.isArray(json)) return;

      for (const signal of list(json.rawSignals)) {
        if (!isObject(signal.position)) continue; // Wi-Fi scans etc. hold no position
        const p = signal.position;
        this.addRawPoint(readPoint(p), readTime(p.timestamp), toNumber(p.accuracyMeters));
      }

      const profile = isObject(json.userLocationProfile) ? json.userLocationProfile : {};
      for (const place of list(profile.frequentPlaces)) {
        const label = placeLabel(place.label);
        if (place.placeId && label) this.labels.set(String(place.placeId), label);
      }
    }

    /* Older Takeout: Semantic Location History/2022/2022_MAY.json */
    addTimelineObjects(json) {
      for (const object of list(json.timelineObjects)) {
        if (isObject(object.placeVisit)) this.addPlaceVisit(object.placeVisit, false);
        else if (isObject(object.activitySegment)) this.addActivitySegment(object.activitySegment);
      }
    }

    readDuration(duration) {
      const d = isObject(duration) ? duration : {};
      return {
        start: readTime(d.startTimestamp ?? d.startTimestampMs),
        end: readTime(d.endTimestamp ?? d.endTimestampMs),
      };
    }

    addPlaceVisit(visit, nested) {
      const place = isObject(visit.location) ? visit.location : {};
      this.addVisit({
        ...this.readDuration(visit.duration),
        point: readPoint(place) || readPoint({ latitudeE7: visit.centerLatE7, longitudeE7: visit.centerLngE7 }),
        name: place.name, type: place.semanticType, address: place.address, placeId: place.placeId,
        nested,
      });
      for (const child of list(visit.childVisits)) this.addPlaceVisit(child, true);
    }

    addActivitySegment(segment) {
      this.addActivity({
        ...this.readDuration(segment.duration),
        from: readPoint(segment.startLocation),
        to: readPoint(segment.endLocation),
        type: segment.activityType,
        metres: toNumber(segment.distance),
        inferred: list((segment.waypointPath || {}).waypoints).map(readPoint).filter(Boolean),
      });
      for (const raw of list((segment.simplifiedRawPath || {}).points)) {
        const point = readPoint(raw);
        const time = readTime(raw.timestamp ?? raw.timestampMs);
        if (point && time) this.pathPoints.push({ ...point, ...time });
      }
    }

    /* Older Takeout: Records.json / Location History.json */
    addRecords(json) {
      for (const r of list(json.locations)) {
        this.addRawPoint(readPoint(r), readTime(r.timestamp ?? r.timestampMs), toNumber(r.accuracy));
      }
    }

    addRawPoint(point, time, accuracy) {
      if (!point || !time) { this.skipped++; return; }
      if (accuracy !== null && accuracy > MAX_ACCURACY_M) return;
      this.rawPoints.push({ ...point, ...time });
    }

    /* ---------- Build the final model ---------- */

    finish() {
      const byTime = (a, b) => a.ms - b.ms;
      this.pathPoints.sort(byTime);
      this.rawPoints.sort(byTime);
      const allPoints = this.rawPoints.length
        ? [...this.pathPoints, ...this.rawPoints].sort(byTime) : this.pathPoints;

      const hasSegments = this.visits.length > 0 || this.activities.length > 0;
      const journeys = this.activities.map((a) => buildJourney(a, allPoints));
      journeys.push(...(hasSegments
        ? buildTracks(this.pathPoints, [...this.visits, ...this.activities])
        : buildTracks(thinStationary(allPoints), [])));

      for (const visit of this.visits) {
        visit.label = visit.label || this.labels.get(visit.placeId) || null;
        visit.placeKey = visit.placeId ||
          (visit.lat === null ? null : `${visit.lat.toFixed(3)},${visit.lng.toFixed(3)}`);
      }

      const byStart = (a, b) => a.start.ms - b.start.ms || a.end.ms - b.end.ms;
      this.visits.sort(byStart).forEach((v, i) => { v.id = 'v' + i; });
      journeys.sort(byStart).forEach((j, i) => { j.id = 'j' + i; });
      return { visits: this.visits, journeys, skipped: this.skipped };
    }
  }

  function buildJourney({ start, end, from, to, mode, metres, inferred }, points) {
    const first = U.lowerBound(points, start.ms, (p) => p.ms);
    const recorded = [];
    for (let i = first; i < points.length && points[i].ms <= end.ms; i++) {
      recorded.push({ lat: points[i].lat, lng: points[i].lng, ms: points[i].ms });
    }

    const middle = recorded.length ? recorded : inferred.map((p) => ({ ...p, ms: null }));
    const route = [
      from && { ...from, ms: start.ms },
      ...middle,
      to && { ...to, ms: end.ms },
    ].filter(Boolean);

    // Recorded points that merely repeat the start or end add no route detail.
    const along = middle.filter((p) =>
      (!from || U.distance(p, from) > 1) && (!to || U.distance(p, to) > 1)).length;
    let quality = 'approx';
    if (route.length < 2) quality = 'none';
    else if (along) quality = recorded.length ? 'recorded' : 'inferred';

    return {
      kind: 'journey', start, end, mode, route, quality,
      pointCount: recorded.length,
      distance: metres ?? (route.length > 1 ? U.pathLength(route) : null),
      distanceSource: metres !== null ? 'export' : 'measured',
      unclassified: false,
    };
  }

  /* Recorded points outside every visit and activity still show real movement.
   * Join neighbours into "unclassified" tracks, never across a visit, an
   * activity or a long silence. */
  function buildTracks(points, segments) {
    const spans = segments.map((s) => [s.start.ms, s.end.ms]).sort((a, b) => a[0] - b[0]);
    const tracks = [];
    let run = [];

    const close = () => {
      const metres = run.length > 1 ? U.pathLength(run) : 0;
      if (metres >= MIN_TRACK_M) {
        const last = run[run.length - 1];
        tracks.push({
          kind: 'journey',
          start: { ms: run[0].ms, off: run[0].off },
          end: { ms: last.ms, off: last.off },
          mode: UNKNOWN_MODE,
          route: run.map(({ lat, lng, ms }) => ({ lat, lng, ms })),
          quality: 'recorded', pointCount: run.length,
          distance: metres, distanceSource: 'measured', unclassified: true,
        });
      }
      run = [];
    };

    let next = 0;            // first span that starts after the current point
    let coveredUntil = -Infinity;
    for (const point of points) {
      const before = next;
      while (next < spans.length && spans[next][0] <= point.ms) {
        coveredUntil = Math.max(coveredUntil, spans[next][1]);
        next++;
      }
      const previous = run[run.length - 1];
      if (next !== before ||
          (previous && (point.ms - previous.ms > TRACK_GAP_MS || U.dayKey(point) !== U.dayKey(previous)))) close();
      if (point.ms <= coveredUntil) continue;
      run.push(point);
    }
    close();
    return tracks;
  }

  /* Keeps the first and last point of each stationary spell. */
  function thinStationary(points) {
    const kept = [];
    let anchor = null;
    points.forEach((point, i) => {
      const following = points[i + 1];
      const moved = !anchor || U.distance(anchor, point) >= STATIONARY_M;
      const aboutToMove = !following || U.distance(anchor || point, following) >= STATIONARY_M;
      if (moved) anchor = point;
      if (moved || aboutToMove) kept.push(point);
    });
    return kept;
  }

  /* ---------- Display names ---------- */

  const placeName = (visit) => visit.name || visit.label || 'Unnamed place';

  TL.parser = { Collector, detectFormat, readSettings, readPoint, readTime, placeName, UNKNOWN_MODE };
})(globalThis.TL);
