# Retrace

A private viewer for your Google Maps Timeline: an interactive map, a dashboard, a
chronological timeline and animated journey playback. Plain HTML, CSS and JavaScript,
with no build step and no backend.

## Run it

In a terminal in this folder, run:

```sh
./start.sh
```

It starts a local server and opens <http://localhost:8000> in your browser. Choose your
Timeline file there. Press Ctrl+C in the terminal to stop. If port 8000 is busy, use
another one: `./start.sh 8080`.

Without the script, run `python3 -m http.server 8000 --bind 127.0.0.1` and open the
address yourself. Keep `--bind 127.0.0.1`. Without it, other devices on your network
could download files from this folder, including your Timeline export.

Do not open `index.html` by double-clicking it. OpenStreetMap blocks map images for pages
opened from disk, so you would see your routes without streets.

No export yet? Choose `sample/fictional-sample.json` to try the app with made-up data.

## Get your Timeline file

Google now stores Timeline on your phone. A Google Takeout download may contain only
`Settings.json`, which has **no visits or routes**.

- **Android:** phone Settings > Location > Location services > Timeline > Export Timeline data
- **iPhone:** Google Maps > your picture > Settings > Personal content > Export Timeline data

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
Google does not document them, so a future version may need changes in `js/parser.js`.

## What the route lines mean

| Line | Meaning |
|---|---|
| Solid green | Joins location points recorded during the journey |
| Solid blue | A path Google inferred (older exports only) |
| Dotted orange | An approximation: a straight line between known locations, not the real route |

Gaps of more than 10 minutes or 5 km inside a recorded journey are also dotted orange.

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

- Your file is read in the browser tab and kept in memory only. Reloading clears it.
- A Content Security Policy in `index.html` makes the browser block every network
  request from the app except map images and its own files.
- **Map images come from OpenStreetMap.** When the street map is on, its servers receive
  your IP address, the page's origin (such as `http://localhost:8000`) and the map areas
  you view, which can hint at where you have been. Your Timeline file is not sent. Turn
  off "Street map background" to make no outside requests at all.
- The browser stores one setting: whether the street map is on.
- `.gitignore` excludes ZIPs, Takeout folders and every JSON file except the sample.

## Files

```
start.sh          starts the local server and opens the app
index.html        page structure and the Content Security Policy
css/styles.css    all styling
js/utils.js       time, distance, formatting and DOM helpers
js/parser.js      turns each export format into visits and journeys
js/loader.js      reads JSON and ZIP files, and explains errors
js/stats.js       filters and statistics
js/route.js       route geometry and line accuracy
js/map.js         Leaflet map
js/player.js      playback clock
js/timeline.js    timeline list
js/charts.js      dashboard tiles and charts
js/app.js         connects everything
sample/           fictional data and the script that makes it
tests/run.js      checks for the data modules
vendor/           Leaflet 1.9.4, JSZip 3.10.1 and fonts, stored locally with licences
```

Run the checks with Node 20 or newer: `node --test tests/run.js`
