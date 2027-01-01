/* Filtering and statistics. Pure functions, no DOM. */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;

  /* Adds the local calendar days each item touches, so filters are quick. */
  function indexDays(timeline) {
    for (const item of [...timeline.visits, ...timeline.journeys]) {
      item.startDay = U.dayKey(item.start);
      // A visit ending exactly at midnight does not touch the next day.
      const lastMoment = { ms: Math.max(item.start.ms, item.end.ms - 1), off: item.end.off };
      item.endDay = U.dayKey(lastMoment);
      if (item.endDay < item.startDay) item.endDay = item.startDay; // flew west
    }
    const all = [...timeline.visits, ...timeline.journeys];
    return {
      first: all.reduce((min, i) => (i.startDay < min ? i.startDay : min), all[0].startDay),
      last: all.reduce((max, i) => (i.endDay > max ? i.endDay : max), all[0].endDay),
    };
  }

  /* Visits belong to every day they overlap. Journeys belong to their start day,
   * so a distance is never counted twice. */
  function filter(timeline, from, to) {
    return {
      from, to,
      visits: timeline.visits.filter((v) => v.startDay <= to && v.endDay >= from),
      journeys: timeline.journeys.filter((j) => j.startDay >= from && j.startDay <= to),
    };
  }

  /* Time at a place, counting only the part inside the selected days. */
  function timeInRange(visit, from, to) {
    const startsAt = Math.max(U.localMs(visit.start), U.dayToMs(from));
    const endsAt = Math.min(U.localMs(visit.end), U.dayToMs(to) + U.DAY);
    return Math.min(Math.max(0, endsAt - startsAt), visit.end.ms - visit.start.ms);
  }

  const maxBy = (array, valueOf) =>
    array.reduce((best, x) => (best === null || valueOf(x) > valueOf(best) ? x : best), null);

  function groupSum(array, keyOf, valueOf) {
    const sums = new Map();
    for (const x of array) sums.set(keyOf(x), (sums.get(keyOf(x)) || 0) + valueOf(x));
    return sums;
  }

  function compute({ from, to, visits, journeys }) {
    const mainVisits = visits.filter((v) => !v.nested);
    const metres = (j) => j.distance || 0;

    const places = new Map();
    for (const v of mainVisits) {
      if (!v.placeKey) continue;
      let place = places.get(v.placeKey);
      if (!place) {
        place = { key: v.placeKey, name: null, lat: v.lat, lng: v.lng, visits: 0, time: 0 };
        places.set(v.placeKey, place);
      }
      place.name = place.name || v.name || v.label;
      place.visits++;
      place.time += timeInRange(v, from, to);
    }

    const activeDays = new Set(journeys.map((j) => j.startDay));
    for (const v of mainVisits) {
      for (let d = v.startDay < from ? from : v.startDay; d <= v.endDay && d <= to; d = U.addDays(d, 1)) activeDays.add(d);
    }

    const modes = new Map();
    for (const j of journeys) {
      const m = modes.get(j.mode) || { mode: j.mode, count: 0, distance: 0 };
      m.count++;
      m.distance += metres(j);
      modes.set(j.mode, m);
    }

    const quality = { recorded: 0, inferred: 0, approx: 0, none: 0 };
    for (const j of journeys) quality[j.quality]++;

    const distanceByDay = groupSum(journeys, (j) => j.startDay, metres);
    const topDay = maxBy([...distanceByDay], (entry) => entry[1]);

    return {
      visitCount: mainVisits.length,
      placeCount: places.size,
      journeyCount: journeys.length,
      distance: journeys.reduce((sum, j) => sum + metres(j), 0),
      measuredCount: journeys.filter((j) => j.distanceSource === 'measured' && j.distance).length,
      travelTime: journeys.reduce((sum, j) => sum + j.end.ms - j.start.ms, 0),
      dayCount: activeDays.size,
      dayTotal: U.daysBetween(from, to) + 1,
      places: [...places.values()].sort((a, b) => b.time - a.time),
      modes: [...modes.values()].sort((a, b) => b.distance - a.distance),
      quality,
      distanceByDay,
      longestJourney: maxBy(journeys.filter((j) => j.distance), metres),
      furthestDay: topDay && topDay[1] > 0 ? { day: topDay[0], distance: topDay[1] } : null,
      longestStay: maxBy(mainVisits, (v) => v.end.ms - v.start.ms),
    };
  }

  /* Bars for the distance chart: days for short ranges, months for long ones. */
  function distanceBuckets(stats, from, to) {
    const buckets = [];
    if (U.daysBetween(from, to) < 120) {
      for (let d = from; d <= to; d = U.addDays(d, 1)) {
        buckets.push({ key: d, unit: 'day', distance: stats.distanceByDay.get(d) || 0 });
      }
      return buckets;
    }
    const byMonth = groupSum([...stats.distanceByDay], ([day]) => day.slice(0, 7), ([, m]) => m);
    for (const month of monthsBetween(from, to)) {
      buckets.push({ key: month, unit: 'month', distance: byMonth.get(month) || 0 });
    }
    return buckets;
  }

  function monthsBetween(from, to) {
    const months = [];
    let [year, month] = from.split('-').map(Number);
    for (;;) {
      const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
      if (key > to.slice(0, 7)) return months;
      months.push(key);
      if (++month > 12) { month = 1; year++; }
    }
  }

  TL.stats = { indexDays, filter, compute, distanceBuckets, monthsBetween, timeInRange };
})(globalThis.TL);
