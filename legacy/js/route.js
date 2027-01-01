/* Route geometry shared by the map and the player.
 *
 * Every leg joins two coordinates from the export. Its style says how far the
 * line between them can be trusted:
 *   'recorded' - two recorded points close together
 *   'inferred' - part of a path worked out by Google
 *   'approx'   - a straight line across a gap; the real route is unknown
 */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;

  const GAP_MS = 10 * U.MINUTE;
  const GAP_M = 5000;

  function legStyle(journey, a, b) {
    if (journey.quality !== 'recorded') return journey.quality;
    const far = U.distance(a, b) > GAP_M;
    const late = a.ms !== null && b.ms !== null && b.ms - a.ms > GAP_MS && U.distance(a, b) > 50;
    return far || late ? 'approx' : 'recorded';
  }

  /* Groups consecutive legs of the same style into drawable lines. */
  function runs(journey) {
    if (journey.runs) return journey.runs;
    const result = [];
    for (let i = 1; i < journey.route.length; i++) {
      const a = journey.route[i - 1];
      const b = journey.route[i];
      const style = legStyle(journey, a, b);
      const last = result[result.length - 1];
      if (last && last.style === style) last.points.push(b);
      else result.push({ style, points: [a, b], firstLeg: i - 1 });
    }
    journey.runs = result;
    return result;
  }

  function cumulative(journey) {
    if (!journey.cumulative) {
      const sums = [0];
      for (let i = 1; i < journey.route.length; i++) {
        sums.push(sums[i - 1] + U.distance(journey.route[i - 1], journey.route[i]));
      }
      journey.cumulative = sums;
    }
    return journey.cumulative;
  }

  /* Where the playhead is after `fraction` (0-1) of the journey's length.
   * `exact` is true only on a coordinate that is really in the export. */
  function positionAt(journey, fraction, snap) {
    const route = journey.route;
    const sums = cumulative(journey);
    const total = sums[sums.length - 1];
    const target = total * fraction;

    let leg = total ? Math.max(1, U.lowerBound(sums, target, (x) => x)) : route.length - 1;
    leg = Math.min(leg, route.length - 1);
    const a = route[leg - 1];
    const b = route[leg];
    const length = sums[leg] - sums[leg - 1];
    let t = fraction >= 1 ? 1 : length ? (target - sums[leg - 1]) / length : 1;
    if (snap && t < 1) t = 0; // reduced motion: hop from point to point

    // Untimed points (Google-inferred paths) fall back to start and end times.
    const timed = a.ms !== null && b.ms !== null;
    const ms = timed
      ? a.ms + (b.ms - a.ms) * t
      : journey.start.ms + (journey.end.ms - journey.start.ms) * fraction;
    return {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
      leg: leg - 1, ms,
      exact: timed && (t === 0 || t === 1),
    };
  }

  TL.route = { runs, positionAt };
})(globalThis.TL);
