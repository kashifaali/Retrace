/* Route geometry shared by the map and the player. */
import type { Journey, LatLng, LineStyle, RoutePoint } from './types.ts';
import { MINUTE, distance, lowerBound } from './utils.ts';

const GAP_MS = 10 * MINUTE;
const GAP_M = 5000;

/** Consecutive legs of the same style, as one drawable line. */
export type Run = { style: LineStyle; points: RoutePoint[]; firstLeg: number };
export type Position = LatLng & { leg: number; ms: number; exact: boolean };

function legStyle(quality: Journey['quality'], a: RoutePoint, b: RoutePoint): LineStyle {
  if (quality !== 'recorded') return quality === 'inferred' ? 'inferred' : 'approx';
  const metres = distance(a, b);
  const late = a.ms !== null && b.ms !== null && b.ms - a.ms > GAP_MS && metres > 50;
  return metres > GAP_M || late ? 'approx' : 'recorded';
}

const runCache = new WeakMap<RoutePoint[], Run[]>();
const lengthCache = new WeakMap<RoutePoint[], number[]>();

export function runsOf({ route, quality }: Pick<Journey, 'route' | 'quality'>): Run[] {
  const cached = runCache.get(route);
  if (cached) return cached;
  const runs: Run[] = [];
  for (let i = 1; i < route.length; i++) {
    const style = legStyle(quality, route[i - 1], route[i]);
    const last = runs.at(-1);
    if (last?.style === style) last.points.push(route[i]);
    else runs.push({ style, points: [route[i - 1], route[i]], firstLeg: i - 1 });
  }
  runCache.set(route, runs);
  return runs;
}

function cumulativeLengths(route: RoutePoint[]): number[] {
  let sums = lengthCache.get(route);
  if (!sums) {
    sums = [0];
    for (let i = 1; i < route.length; i++) sums.push(sums[i - 1] + distance(route[i - 1], route[i]));
    lengthCache.set(route, sums);
  }
  return sums;
}

/** Where the playhead is after `fraction` (0-1) of the journey's length.
 * `exact` is true only on a coordinate that is really in the export. */
export function positionAt(journey: Journey, fraction: number, snap = false): Position {
  const { route, start, end } = journey;
  const sums = cumulativeLengths(route);
  const total = sums[sums.length - 1];
  const target = total * fraction;

  const found = total ? Math.max(1, lowerBound(sums, target, (x) => x)) : route.length - 1;
  const leg = Math.min(found, route.length - 1);
  const a = route[leg - 1];
  const b = route[leg];
  const length = sums[leg] - sums[leg - 1];
  let t = fraction < 1 && length ? (target - sums[leg - 1]) / length : 1;
  if (snap && t < 1) t = 0; // reduced motion: hop from point to point

  // Untimed points (Google-inferred paths) fall back to start and end times.
  const timed = a.ms !== null && b.ms !== null;
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lng: a.lng + (b.lng - a.lng) * t,
    leg: leg - 1,
    ms: a.ms !== null && b.ms !== null
      ? a.ms + (b.ms - a.ms) * t
      : start.ms + (end.ms - start.ms) * fraction,
    exact: timed && (t === 0 || t === 1),
  };
}
