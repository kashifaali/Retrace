/* Filtering and statistics. Pure functions. */
import { inOrder } from './parser.ts';
import type { Item, Journey, LatLng, Timeline, Visit } from './types.ts';
import { DAY, addDays, dayToMs, daysBetween, localMs } from './utils.ts';

/* ---------- Filtering ---------- */

/** Everything the dashboard shows for one filter setting. */
export type View = {
  month: string; // 'YYYY-MM', or '' for all
  day: string;   // 'YYYY-MM-DD', or '' for none
  from: string;
  to: string;
  visits: Visit[];
  journeys: Journey[];
  items: Item[]; // both, in time order
  stats: Stats;
};

/* Visits belong to every day they overlap. Journeys belong to their start day,
 * so a distance is never counted twice. */
const lastDayOf = (item: Item) => (item.kind === 'journey' ? item.startDay : item.endDay);

export function buildView(timeline: Timeline, month: string, day: string): View {
  const [from, to] = rangeOf(timeline, month, day);
  const inRange = (item: Item) => item.startDay <= to && lastDayOf(item) >= from;
  const visits = timeline.visits.filter(inRange);
  const journeys = timeline.journeys.filter(inRange);
  return {
    month, day, from, to, visits, journeys,
    items: [...visits, ...journeys].sort(inOrder),
    stats: compute(visits, journeys, from, to),
  };
}

function rangeOf({ firstDay, lastDay }: Timeline, month: string, day: string): [string, string] {
  if (day) return [day, day];
  if (!month) return [firstDay, lastDay];
  const [year, number] = month.split('-').map(Number);
  const start = month + '-01';
  const end = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  return [start < firstDay ? firstDay : start, end > lastDay ? lastDay : end];
}

/** The month to open first: the calendar month before `today`, or the latest month with data. */
export function defaultMonth(timeline: Timeline, today: string): string {
  const hasData = (month: string) => buildView(timeline, month, '').items.length > 0;
  const lastMonth = addDays(today.slice(0, 7) + '-01', -1).slice(0, 7);
  if (hasData(lastMonth)) return lastMonth;
  return monthsBetween(timeline.firstDay, timeline.lastDay).reverse().find(hasData) ?? '';
}

/** The day heading an item is listed under. */
export const listedDay = (item: Item, view: View) => (item.startDay < view.from ? view.from : item.startDay);

/** The closest day with data before (-1) or after (+1) the current view. */
export function nearestDay(timeline: Timeline, view: View, direction: -1 | 1): string | null {
  const { from, to } = view;
  if (!view.day && view.items.length) {
    // No single day chosen yet: step into the range from its near end.
    const days = view.items.map((i) => listedDay(i, view)).sort();
    return (direction < 0 ? days.at(-1) : days[0]) ?? null;
  }
  let best: string | null = null;
  for (const item of [...timeline.visits, ...timeline.journeys]) {
    const last = lastDayOf(item);
    if (direction < 0 && item.startDay < from) {
      const day = last < from ? last : addDays(from, -1);
      if (!best || day > best) best = day;
    }
    if (direction > 0 && last > to) {
      const day = item.startDay > to ? item.startDay : addDays(to, 1);
      if (!best || day < best) best = day;
    }
  }
  return best;
}

/* ---------- Statistics ---------- */

export type PlaceStat = { key: string; name: string | null; point: LatLng | null; visits: number; time: number };
export type ModeStat = { mode: string; count: number; distance: number };
export type Stats = ReturnType<typeof compute>;

/** Time at a place, counting only the part inside the selected days. */
function timeInRange(visit: Visit, from: string, to: string): number {
  const startsAt = Math.max(localMs(visit.start), dayToMs(from));
  const endsAt = Math.min(localMs(visit.end), dayToMs(to) + DAY);
  return Math.min(Math.max(0, endsAt - startsAt), visit.end.ms - visit.start.ms);
}

function maxBy<T>(array: T[], valueOf: (item: T) => number): T | null {
  return array.reduce<T | null>((best, x) => (best === null || valueOf(x) > valueOf(best) ? x : best), null);
}

function groupSum<T>(array: T[], keyOf: (item: T) => string, valueOf: (item: T) => number): Map<string, number> {
  const sums = new Map<string, number>();
  for (const x of array) sums.set(keyOf(x), (sums.get(keyOf(x)) ?? 0) + valueOf(x));
  return sums;
}

function compute(visits: Visit[], journeys: Journey[], from: string, to: string) {
  const mainVisits = visits.filter((v) => !v.nested);
  const metres = (j: Journey) => j.distance ?? 0;

  const places = new Map<string, PlaceStat>();
  const activeDays = new Set(journeys.map((j) => j.startDay));
  for (const v of mainVisits) {
    for (let d = v.startDay < from ? from : v.startDay; d <= v.endDay && d <= to; d = addDays(d, 1)) activeDays.add(d);
    if (!v.placeKey) continue;
    const place = places.get(v.placeKey) ?? { key: v.placeKey, name: null, point: v.point, visits: 0, time: 0 };
    place.name ??= v.name ?? v.label;
    place.visits++;
    place.time += timeInRange(v, from, to);
    places.set(v.placeKey, place);
  }

  const modes = new Map<string, ModeStat>();
  const quality = { recorded: 0, inferred: 0, approx: 0, none: 0 };
  for (const j of journeys) {
    const mode = modes.get(j.mode) ?? { mode: j.mode, count: 0, distance: 0 };
    mode.count++;
    mode.distance += metres(j);
    modes.set(j.mode, mode);
    quality[j.quality]++;
  }

  const distanceByDay = groupSum(journeys, (j) => j.startDay, metres);
  const topDay = maxBy([...distanceByDay], ([, sum]) => sum);

  return {
    visitCount: mainVisits.length,
    placeCount: places.size,
    journeyCount: journeys.length,
    distance: journeys.reduce((sum, j) => sum + metres(j), 0),
    measuredCount: journeys.filter((j) => j.distanceSource === 'measured' && j.distance).length,
    travelTime: journeys.reduce((sum, j) => sum + j.end.ms - j.start.ms, 0),
    dayCount: activeDays.size,
    dayTotal: daysBetween(from, to) + 1,
    places: [...places.values()].sort((a, b) => b.time - a.time),
    modes: [...modes.values()].sort((a, b) => b.distance - a.distance),
    quality,
    distanceByDay,
    longestJourney: maxBy(journeys.filter((j) => j.distance), metres),
    furthestDay: topDay && topDay[1] > 0 ? { day: topDay[0], distance: topDay[1] } : null,
    longestStay: maxBy(mainVisits, (v) => v.end.ms - v.start.ms),
  };
}

/* ---------- Distance chart ---------- */

export type Bucket = { key: string; unit: 'day' | 'month'; distance: number };

/** Days for short ranges, months for long ones. */
export function distanceBuckets(byDay: Map<string, number>, from: string, to: string): Bucket[] {
  if (daysBetween(from, to) < 120) {
    const buckets: Bucket[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) buckets.push({ key: d, unit: 'day', distance: byDay.get(d) ?? 0 });
    return buckets;
  }
  const byMonth = groupSum([...byDay], ([day]) => day.slice(0, 7), ([, metres]) => metres);
  return monthsBetween(from, to).map((key) => ({ key, unit: 'month', distance: byMonth.get(key) ?? 0 }));
}

export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  let [year, month] = from.split('-').map(Number);
  for (;;) {
    const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
    if (key > to.slice(0, 7)) return months;
    months.push(key);
    if (++month > 12) { month = 1; year++; }
  }
}

/** A round axis maximum: 1, 2 or 5 times a power of ten. */
export function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= value) ?? value;
}
