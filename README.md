# Retrace

A private viewer for your Google Maps Timeline: an interactive map, a dashboard, a
chronological timeline and animated journey playback. Built with Next.js, React,
TypeScript, Leaflet and Lucide icons.

## Run it

You need Node.js 22.18 or newer. In a terminal in this folder:

```sh
npm install      # first time only
npm run dev
```

Open <http://localhost:3200> and choose your Timeline file. Press Ctrl+C in the terminal
to stop.

For everyday use, the production build is faster:

```sh
npm run build
npm start
```

Both commands listen on this computer only (`127.0.0.1`), so other devices on your
network cannot open the app. The port is set in `package.json`.

No export yet? Choose `sample/fictional-sample.json` to try the app with made-up data.

The dashboard opens on last month. If your file has nothing for last month, it opens on the
latest month that has data. Use the calendar to pick another month, one day or all dates.

## Get your Timeline file

Google now stores Timeline on your phone. A Google Takeout download may contain only
`Settings.json`, which has **no visits or routes**.

- **Android:** phone Settings > Location > Location services > Timeline > Export Timeline data
- **iPhone:** Google Maps > your picture > Settings > Personal content > Export Timeline data

The start screen also has a 46-second video guide for Android, hosted on YouTube.

Menu names vary between versions. Copy the saved `.json` file to this computer. If you
used more than one phone, export from each and select all the files together.

## Supported files

Choose `.json` files or a `.zip` that contains them.

| Format | Recognised by |
|---|---|
| Android phone export | `semanticSegments`, `rawSignals` |
| iPhone or array export | a list of `visit`, `activity` and `timelinePath` entries |
| Older Takeout, monthly files | `timelineObjects` |
| Older Takeout, `Records.json` | `locations` |
| Takeout `Settings.json` | recognised and explained, but has nothing to show |

The formats were implemented from their known structure and tested with made-up data.
Google does not document them, so a future version may need changes in `lib/parser.ts`.

## What the route lines mean

| Line | Meaning |
|---|---|
| Solid blue | Joins location points recorded during the journey |
| Solid yellow | A path Google inferred (older exports only) |
| Dashed white | An approximation: a straight line between known locations, not the real route |

Gaps of more than 10 minutes or 5 km inside a recorded journey are also dashed white.

## How numbers are worked out

- Distance comes from the export. If it is missing, it is measured between known points.
- A visit counts on every day it overlaps. A journey counts on the day it starts.
- Location points vaguer than 100 m are ignored.
- Recorded movement that Google did not classify is shown as "Unclassified movement".
- Newer exports contain place IDs, not names, so most places show as "Unnamed place".
- `≈` during playback marks a time estimated between two recorded moments.
- Overlapping exports from two phones can describe the same hours twice. Only identical
  entries are merged.

## Privacy

- Your file is read in the browser tab and kept in memory only. Reloading clears it. The
  Next.js server only delivers the page; there is no API route and nothing is uploaded.
- A Content Security Policy in `next.config.ts` makes the browser block every request
  except those to this local server and to the outside sources below.
- **Map images come from outside.** Satellite (the default) uses Esri World Imagery, and
  Streets uses OpenStreetMap. The provider in use receives your IP address, the page's
  origin (such as `http://localhost:3200`) and the map areas you view, which can hint at
  where you have been. Your Timeline file is not sent.
- **The start screen video comes from outside too.** It is streamed from Mixkit, which
  receives your IP address and the page's origin, but nothing about your Timeline.
- **The video guide** loads from YouTube's `youtube-nocookie.com` address only when you click
  it. YouTube then receives your IP address and the page's origin.
- Choose "Off" for the map background to load neither map images nor the video. The app
  then makes no outside requests at all, unless you play the video
  guide. The choice is remembered for your next visit.
- The browser stores one setting: the chosen map background.
- The npm scripts turn off Next.js telemetry.
- `.gitignore` excludes ZIPs, Takeout folders and every JSON file except the project's own
  and the sample. Do not put your export in `public/`, because Next.js serves that folder.

## Before publishing this app

The map images are fine for personal use on your own computer. If you put the app online,
check the providers' terms first. Esri's own guidance is to use an ArcGIS API key, and
OpenStreetMap's servers are not meant for heavy use. The video is under the Mixkit Stock Video
Free License; host your own copy instead of linking to Mixkit's server.

## Files

```
app/                    page, layout, fonts and global styles
components/
  TimelineApp.tsx       loads files, switches between start screen and dashboard
  Welcome.tsx           start screen, file picker and errors
  VideoGuide.tsx        YouTube guide to exporting a Timeline
  RoadVideo.tsx         video behind the start screen
  Dashboard.tsx         filter, selection and playback state
  TopBar.tsx            Map and Insights tabs, open file
  PeriodPicker.tsx      previous and next day, calendar
  TimelineList.tsx      chronological list
  MapPanel.tsx          map, map key and map controls
  BasemapSwitch.tsx     Satellite, Streets or Off
  PlayerDock.tsx        play, pause, restart, progress and speed
  Insights.tsx          totals, highlights and charts
  icons.tsx             icons for places and travel modes
  EmptyState.tsx        shown when a period has no data
  FileInfo.tsx          notes about the loaded file
lib/
  parser.ts             turns each export format into visits and journeys
  loader.ts             reads JSON and ZIP files, and explains errors
  stats.ts              filters and statistics
  route.ts              route geometry and line accuracy
  player.ts             playback clock
  map.ts                Leaflet map and its image layers
  basemap.ts            remembers the chosen map background
sample/                 fictional data and the script that makes it
tests/                  checks for the data modules
legacy/                 the earlier plain HTML version; not used, safe to delete
```

## Checks

```sh
npm test
npm run typecheck
npm run lint
```
