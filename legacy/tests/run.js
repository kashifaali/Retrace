/* Checks for the data modules, using made-up data only.
 * Run: node --test tests/run.js     (Node 20 or newer, no packages needed) */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

process.env.TZ = 'UTC';
const root = path.join(__dirname, '..');
globalThis.JSZip = require('../vendor/jszip/jszip.min.js');
for (const file of ['utils', 'parser', 'loader', 'stats', 'route', 'player']) {
  vm.runInThisContext(fs.readFileSync(path.join(root, 'js', file + '.js'), 'utf8'), { filename: file + '.js' });
}
const { TL } = globalThis;

const parse = (...files) => {
  const collector = new TL.parser.Collector();
  files.forEach((f) => collector.add(f));
  return collector.finish();
};
const jsonFile = (name, data) => new File([typeof data === 'string' ? data : JSON.stringify(data)], name);
const load = (...files) => TL.loader.load(files, () => {});

const android = {
  semanticSegments: [
    { startTime: '2026-05-01T20:00:00.000+05:00', endTime: '2026-05-02T09:00:00.000+05:00', startTimeTimezoneUtcOffsetMinutes: 300, endTimeTimezoneUtcOffsetMinutes: 300,
      visit: { hierarchyLevel: 0, topCandidate: { placeId: 'A', semanticType: 'INFERRED_HOME', placeLocation: { latLng: '10.0000000°, 20.0000000°' } } } },
    { startTime: '2026-05-02T09:00:00.000+05:00', endTime: '2026-05-02T09:30:00.000+05:00',
      activity: { start: { latLng: '10.0°, 20.0°' }, end: { latLng: '10.02°, 20.02°' }, distanceMeters: 3500, topCandidate: { type: 'IN_PASSENGER_VEHICLE' } } },
    { startTime: '2026-05-02T08:00:00.000+05:00', endTime: '2026-05-02T10:00:00.000+05:00',
      timelinePath: [
        { point: '10.005°, 20.01°', time: '2026-05-02T09:08:00.000+05:00' },
        { point: '10.012°, 20.012°', time: '2026-05-02T09:16:00.000+05:00' },
        { point: '10.5°, 20.5°', time: '2026-05-02T09:45:00.000+05:00' }] },
    { startTime: '2026-05-02T12:00:00.000+05:00', endTime: '2026-05-02T12:20:00.000+05:00',
      activity: { start: { latLng: '10.02°, 20.02°' }, end: { latLng: '10.0°, 20.0°' }, topCandidate: { type: 'WALKING' } } },
  ],
  rawSignals: [{ wifiScan: {} }, { position: { LatLng: '10.001°, 20.005°', accuracyMeters: 500, timestamp: '2026-05-02T09:02:00.000+05:00' } }],
};

test('Android export: visits, recorded routes and approximations', () => {
  const t = parse(android);
  assert.equal(t.visits.length, 1);
  assert.equal(TL.parser.placeName(t.visits[0]), 'Home (Google’s guess)');
  assert.equal(t.journeys.length, 2);
  const [drive, walk] = t.journeys;
  assert.equal(drive.mode, 'Driving');
  assert.equal(drive.quality, 'recorded');
  assert.equal(drive.pointCount, 2, 'vague raw signal and out-of-window point are excluded');
  assert.equal(drive.distanceSource, 'export');
  assert.equal(walk.quality, 'approx');
  assert.equal(walk.distanceSource, 'measured');
  assert.equal(walk.route.length, 2, 'no points invented');
});

test('local calendar day uses the offset in the export', () => {
  const t = parse(android);
  TL.stats.indexDays(t);
  assert.equal(t.visits[0].startDay, '2026-05-01');
  assert.equal(t.visits[0].endDay, '2026-05-02');
  assert.match(TL.utils.fmtTime(t.journeys[0].start), /^0?9:00/);
});

test('iPhone export: geo: strings, text numbers, minute offsets', () => {
  const t = parse([
    { startTime: '2026-05-02T09:00:00.000-07:00', endTime: '2026-05-02T09:30:00.000-07:00',
      activity: { start: 'geo:10.0,20.0', end: 'geo:10.02,20.02', distanceMeters: '3500.5', topCandidate: { type: 'in passenger vehicle' } } },
    { startTime: '2026-05-02T10:00:00.000-07:00', endTime: '2026-05-02T11:00:00.000-07:00',
      visit: { hierarchyLevel: '0', topCandidate: { placeID: 'X', semanticType: 'Work', placeLocation: 'geo:10.02,20.02' } } },
    { startTime: '2026-05-02T08:00:00.000-07:00', endTime: '2026-05-02T10:00:00.000-07:00',
      timelinePath: [{ point: 'geo:10.01,20.005', durationMinutesOffsetFromStartTime: '70' }] },
  ]);
  assert.equal(t.visits[0].label, 'Work');
  assert.equal(t.journeys[0].quality, 'recorded');
  assert.equal(t.journeys[0].distance, 3500.5);
});

const legacy = { timelineObjects: [
  { placeVisit: { location: { latitudeE7: 100000000, longitudeE7: 200000000, name: '<b>Corner Shop</b>', address: '1 Road', placeId: 'P' },
    duration: { startTimestamp: '2022-03-01T10:00:00Z', endTimestamp: '2022-03-01T11:00:00Z' } } },
  { activitySegment: { startLocation: { latitudeE7: 100000000, longitudeE7: 200000000 }, endLocation: { latitudeE7: 100200000, longitudeE7: 200200000 },
    duration: { startTimestampMs: '1646132400000', endTimestampMs: '1646134200000' }, distance: 3400, activityType: 'IN_BUS',
    waypointPath: { waypoints: [{ latE7: 100100000, lngE7: 200050000 }] } } },
] };

test('older monthly Takeout: names and Google-inferred paths', () => {
  const t = parse(legacy);
  assert.equal(t.visits[0].name, '<b>Corner Shop</b>');
  assert.equal(t.journeys[0].quality, 'inferred');
  assert.equal(t.journeys[0].mode, 'Bus');
});

test('older Records.json: tracks split at long gaps, never joined across', () => {
  const at = (minutes, lat) => ({ latitudeE7: lat * 1e7, longitudeE7: 200000000, accuracy: 10, timestamp: new Date(Date.UTC(2021, 0, 1, 8, minutes)).toISOString() });
  const t = parse({ locations: [at(0, 10), at(5, 10.01), at(10, 10.02), at(100, 11), at(105, 11.01)] });
  assert.equal(t.journeys.length, 2);
  assert.ok(t.journeys.every((j) => j.unclassified && j.quality === 'recorded'));
});

test('leftover path points are not joined across a visit', () => {
  const t = parse([
    { startTime: '2026-05-02T09:05:00Z', endTime: '2026-05-02T09:15:00Z', visit: { topCandidate: { placeLocation: 'geo:10,20' } } },
    { startTime: '2026-05-02T09:00:00Z', endTime: '2026-05-02T10:00:00Z', timelinePath: [
      { point: 'geo:10.1,20', durationMinutesOffsetFromStartTime: '1' }, { point: 'geo:10.2,20', durationMinutesOffsetFromStartTime: '20' }] },
  ]);
  assert.equal(t.journeys.length, 0);
});

test('bad records are skipped; overlapping files are not double counted', () => {
  const t = parse(android, android, { semanticSegments: [null, 5, { visit: {} }, { startTime: 'x', endTime: 'y', activity: {} }] });
  assert.equal(t.visits.length, 1);
  assert.equal(t.journeys.length, 2);
  assert.equal(t.skipped, 2);
  assert.equal(TL.parser.readPoint('91.0, 10.0'), null);
  assert.equal(TL.parser.readPoint('0.0°, 0.0°'), null);
});

test('long gaps inside a recorded route are drawn as approximate', () => {
  const route = [[10, 0], [10.001, 1], [10.01, 40], [10.011, 41]].map(([lat, m]) => ({ lat, lng: 20, ms: m * 60000 }));
  const runs = TL.route.runs({ quality: 'recorded', route });
  assert.deepEqual(runs.map((r) => r.style), ['recorded', 'approx', 'recorded']);
});

test('playhead: ends match the route, and in-between times are not "exact"', () => {
  const [drive] = parse(android).journeys;
  const start = TL.route.positionAt(drive, 0);
  const end = TL.route.positionAt(drive, 1);
  assert.deepEqual([start.lat, start.exact, start.ms], [10, true, drive.start.ms]);
  assert.deepEqual([end.lat, end.exact, end.ms], [10.02, true, drive.end.ms]);
  assert.equal(TL.route.positionAt(drive, 0.1).exact, false);
  assert.equal(TL.route.positionAt(drive, 0.1, true).exact, true);
});

test('stats: visits are clipped to the day and distances add up', () => {
  const t = parse(android);
  TL.stats.indexDays(t);
  const day = TL.stats.compute(TL.stats.filter(t, '2026-05-01', '2026-05-01'));
  assert.equal(day.places[0].time, 4 * 3600000);
  assert.equal(day.journeyCount, 0);
  const all = TL.stats.compute(TL.stats.filter(t, '2026-05-01', '2026-05-02'));
  assert.equal(all.dayCount, 2);
  assert.deepEqual([all.quality.recorded, all.quality.approx], [1, 1]);
  const buckets = TL.stats.distanceBuckets(all, '2026-05-01', '2026-05-02');
  assert.equal(buckets.reduce((n, b) => n + b.distance, 0), all.distance);
  assert.deepEqual(TL.stats.monthsBetween('2025-11-30', '2026-02-01'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('ZIP: reads Timeline files and ignores the rest', async () => {
  const zip = new JSZip();
  zip.file('Takeout/Timeline/Settings.json', '{"timelineEnabled":true}');
  zip.file('Takeout/archive_browser.html', '<html>');
  zip.file('Takeout/Location History/Semantic Location History/2022/2022_MARCH.json', JSON.stringify(legacy));
  const t = await load(new File([await zip.generateAsync({ type: 'uint8array' })], 'takeout.zip'));
  assert.equal(t.visits.length, 1);
  assert.deepEqual(t.problems, ['Takeout/archive_browser.html']);
});

test('helpful errors for unusable files', async () => {
  const settings = { timelineEnabled: true, retentionWindowDays: 90, deviceSettings: [{ devicePrettyName: 'Phone', deviceActiveness: { hasSavedTimelineData: true } }] };
  await assert.rejects(load(jsonFile('Settings.json', settings)), (e) =>
    /settings, but no locations/.test(e.message) && e.settings.retentionDays === 90 && e.settings.devicesWithData[0] === 'Phone');
  await assert.rejects(load(jsonFile('a.json', '{"semanticSeg')), /not valid JSON/);
  await assert.rejects(load(jsonFile('a.json', { hello: 1 })), /Unrecognised/);
  await assert.rejects(load(jsonFile('a.json', { semanticSegments: [] })), /empty/);
  await assert.rejects(load(jsonFile('a.kml', '<kml/>')), /No JSON file/);
  await assert.rejects(load(new File([new Uint8Array([0x50, 0x4b, 3, 4, 9, 9])], 'bad.zip')), /Could not open/);
});

test('the fictional sample loads', async () => {
  const t = await load(jsonFile('fictional-sample.json', fs.readFileSync(path.join(root, 'sample/fictional-sample.json'), 'utf8')));
  assert.ok(t.isSample && t.visits.length > 100 && t.journeys.length > 100);
});
