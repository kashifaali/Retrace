/* Generates fictional-sample.json in the Android export format.
 * The person, places visited and times are made up. Run: node sample/make-sample.js */
'use strict';
const fs = require('fs');
const path = require('path');

let seed = 7;
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const between = (a, b) => a + random() * (b - a);

const PLACES = {
  home: { at: [55.6935, 12.5492], type: 'HOME' },
  work: { at: [55.6721, 12.5785], type: 'WORK' },
  cafe: { at: [55.6868, 12.5632] },
  gym: { at: [55.6999, 12.5771] },
  park: { at: [55.6890, 12.5990] },
  market: { at: [55.6838, 12.5695] },
  roskilde: { at: [55.6415, 12.0803] },
  elsinore: { at: [56.0360, 12.6136] },
};
const OFFSET = 120; // minutes; the sample ends before the clocks change
const DAY_MS = 86400000;
const first = Date.UTC(2026, 6, 1) - OFFSET * 60000;

const iso = (ms) => new Date(ms + OFFSET * 60000).toISOString().replace('Z', '+02:00');
const text = ([lat, lng]) => `${lat.toFixed(7)}°, ${lng.toFixed(7)}°`;
const segments = [];
const span = (start, end) => ({
  startTime: iso(start), endTime: iso(end),
  startTimeTimezoneUtcOffsetMinutes: OFFSET, endTimeTimezoneUtcOffsetMinutes: OFFSET,
});

function metres(a, b) {
  const x = (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180);
  return Math.hypot(b[0] - a[0], x) * 111195;
}

function visit(name, start, end) {
  const p = PLACES[name];
  segments.push({ ...span(start, end), visit: {
    hierarchyLevel: 0, probability: 0.9,
    topCandidate: { placeId: 'fictional-' + name, semanticType: p.type || 'UNKNOWN', probability: 0.8, placeLocation: { latLng: text(p.at) } },
  } });
}

function travel(fromName, toName, start, mode) {
  const from = PLACES[fromName].at;
  const to = PLACES[toName].at;
  const speed = { WALKING: 1.3, CYCLING: 4.5, IN_TRAIN: 20, IN_PASSENGER_VEHICLE: 9 }[mode];
  const distance = metres(from, to) * 1.25;
  const end = start + Math.max(4 * 60000, (distance / speed) * 1000);
  segments.push({ ...span(start, end), activity: {
    start: { latLng: text(from) }, end: { latLng: text(to) }, distanceMeters: Math.round(distance),
    probability: 0.9, topCandidate: { type: mode, probability: 0.8 },
  } });
  if (random() < 0.72) { // the rest have only a start and an end
    const count = Math.max(4, Math.min(24, Math.round((end - start) / 100000)));
    const bend = between(-0.16, 0.16);
    const points = [];
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const side = Math.sin(t * Math.PI) * bend + between(-0.012, 0.012);
      points.push({
        point: text([from[0] + (to[0] - from[0]) * t - (to[1] - from[1]) * side * 0.55,
          from[1] + (to[1] - from[1]) * t + (to[0] - from[0]) * side * 1.7]),
        time: iso(start + (end - start) * t),
      });
    }
    segments.push({ ...span(start, end), timelinePath: points });
  }
  return end;
}

let atHomeSince = first;
for (let d = 0; d < 92; d++) {
  const at = (hour) => first + d * DAY_MS + (hour + between(-0.3, 0.3)) * 3600000;
  if (d >= 50 && d <= 56) { // a week with Timeline switched off
    if (d === 50) visit('home', atHomeSince, first + d * DAY_MS);
    atHomeSince = first + 57 * DAY_MS;
    continue;
  }
  const weekday = new Date(first + d * DAY_MS + DAY_MS / 2).getUTCDay();
  const stops = weekday === 0 || weekday === 6
    ? [[10, d % 21 < 7 ? 'roskilde' : d % 21 < 14 ? 'elsinore' : 'park', 14], [0, random() < 0.5 ? 'market' : 'cafe', 1.2]]
    : [[8, 'work', 16.5], ...(random() < 0.55 ? [[0, random() < 0.5 ? 'gym' : 'cafe', 1.1]] : [])];

  let here = 'home';
  let now = at(stops[0][0]);
  visit('home', atHomeSince, now);
  for (const [, place, until] of stops) {
    const far = metres(PLACES[here].at, PLACES[place].at);
    now = travel(here, place, now, far > 8000 ? 'IN_TRAIN' : far < 1300 ? 'WALKING' : 'CYCLING');
    const leave = until > 5 ? at(until) : now + until * 3600000;
    visit(place, now, leave);
    now = leave;
    here = place;
  }
  now = travel(here, 'home', now, random() < 0.15 ? 'IN_PASSENGER_VEHICLE' : 'CYCLING');
  atHomeSince = now;
}
visit('home', atHomeSince, first + 92 * DAY_MS);

fs.writeFileSync(path.join(__dirname, 'fictional-sample.json'),
  JSON.stringify({ fictionalSample: true, semanticSegments: segments, rawSignals: [], userLocationProfile: {} }, null, 1));
console.log(`${segments.length} fictional segments written`);
