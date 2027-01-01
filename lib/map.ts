/* Leaflet map: routes, places, and the moving playback marker.
 * Leaflet needs a browser, so only import this file from client-only code. */
import L from 'leaflet';
import type { BasemapId } from './basemap.ts';
import type { Frame } from './player.ts';
import { runsOf } from './route.ts';
import type { PlaceStat, View } from './stats.ts';
import type { Item, Journey, LatLng, LineStyle } from './types.ts';
import { fmtDuration, plural, reducedMotion } from './utils.ts';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const shared: L.TileLayerOptions = { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin' };

/* Satellite is two layers: the imagery, and place names and borders on top. */
const createBasemaps = (): Record<BasemapId, L.TileLayer[]> => ({
  satellite: [
    // Above zoom 18 many rural areas have no imagery, so zoom 18 is enlarged.
    L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, {
      ...shared, maxNativeZoom: 18, className: 'tiles-satellite',
      attribution: 'Imagery © <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, Vantor, Earthstar Geographics, GIS User Community',
    }),
    L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, {
      ...shared, maxNativeZoom: 18, attribution: 'Labels © Esri, HERE, Garmin, OpenStreetMap contributors',
    }),
  ],
  streets: [
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      ...shared, className: 'tiles-streets',
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    }),
  ],
  none: [],
});

/* Certain routes are saturated, uncertain ones are pale and dashed. Every line
 * sits on a dark casing so it stays readable on bright satellite imagery. */
const LINE: Record<LineStyle, L.PolylineOptions> = {
  recorded: { color: '#2f9bff', weight: 3.5, opacity: 1 },
  inferred: { color: '#ffe066', weight: 3.5, opacity: 1 },
  approx: { color: '#ffffff', weight: 2.5, opacity: 0.95, dashArray: '2 8' },
};
const CASING: L.PolylineOptions = { color: '#0b0d0f', weight: 6.5, opacity: 0.55 };
const STYLES = ['approx', 'inferred', 'recorded'] as const; // drawn in this order
const INK = '#0b0d0f';
const WHITE = '#ffffff';
const DIMMED = 0.12;
const MARGIN = 48;
const TOP_INSET = 72; // room for the floating map controls

/* Leaflet can lose track of a scheduled redraw and run it after the map has been
 * removed, when there is no canvas left to draw on. Skip it in that case. */
type CanvasInternals = { _ctx?: CanvasRenderingContext2D; _redraw: () => void };
const baseRedraw = (L.Canvas.prototype as unknown as CanvasInternals)._redraw;
const SafeCanvas = L.Canvas.extend({
  _redraw(this: CanvasInternals) {
    if (this._ctx) baseRedraw.call(this);
  },
}) as unknown as new () => L.Canvas;

type Line = L.LatLngTuple[];
type Grouped = Record<LineStyle, Line[]>;
const toLine = (points: LatLng[]): Line => points.map((p) => [p.lat, p.lng]);

/* Collects journeys into one multi-line per style, which draws quickly. */
function groupByStyle(journeys: Journey[]): Grouped {
  const grouped: Grouped = { recorded: [], inferred: [], approx: [] };
  for (const journey of journeys) {
    for (const run of runsOf(journey)) grouped[run.style].push(toLine(run.points));
  }
  return grouped;
}

/* One casing plus one line per style, updated together. */
class RouteLayer {
  private casing: L.Polyline;
  private lines: Record<LineStyle, L.Polyline>;

  constructor(parent: L.LayerGroup) {
    const line = (options: L.PolylineOptions) => L.polyline([], { ...options, interactive: false }).addTo(parent);
    this.casing = line(CASING);
    const [approx, inferred, recorded] = STYLES.map((s) => line(LINE[s]));
    this.lines = { approx, inferred, recorded };
  }

  set(grouped: Grouped) {
    this.casing.setLatLngs(STYLES.flatMap((s) => grouped[s]));
    for (const s of STYLES) this.lines[s].setLatLngs(grouped[s]);
  }

  fade(factor: number) {
    this.casing.setStyle({ opacity: CASING.opacity! * factor });
    for (const s of STYLES) this.lines[s].setStyle({ opacity: LINE[s].opacity! * factor });
  }
}

export class TimelineMap {
  private map: L.Map;
  private basemaps = createBasemaps();
  private bottomInset: () => number;
  private places: L.LayerGroup;
  private selection: L.LayerGroup;
  private routes: RouteLayer;  // everything in the current filter
  private played: RouteLayer;  // journeys already played
  private current: RouteLayer; // the journey being played
  private marker: L.Marker;
  private bounds: L.LatLngBounds | null = null;
  private pendingMove: L.LatLngBounds | null = null; // asked for while the map was hidden
  private clipIndex = -1;
  private playing = false;
  private resizer: ResizeObserver;

  /** `bottomInset` is how many pixels the player covers at the bottom of the map. */
  constructor(container: HTMLElement, bottomInset: () => number, onTileError: () => void) {
    this.bottomInset = bottomInset;
    const animate = !reducedMotion();
    this.map = L.map(container, {
      renderer: new SafeCanvas(), worldCopyJump: true, zoomControl: false, minZoom: 2,
      zoomAnimation: animate, fadeAnimation: animate, markerZoomAnimation: animate,
    }).setView([20, 10], 2);
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(this.map);
    this.map.attributionControl.setPrefix(false);
    for (const layer of Object.values(this.basemaps).flat()) layer.on('tileerror', onTileError);

    const group = () => L.layerGroup().addTo(this.map);
    this.routes = new RouteLayer(group());
    this.places = group();
    this.selection = group();
    this.played = new RouteLayer(group());
    this.current = new RouteLayer(group());

    this.marker = L.marker([0, 0], {
      interactive: false, keyboard: false, zIndexOffset: 1000,
      icon: L.divIcon({ className: 'playhead', iconSize: [20, 20] }),
    });
    this.resizer = new ResizeObserver(() => {
      this.map.invalidateSize({ animate: false });
      if (this.pendingMove && this.isVisible()) this.moveTo(this.pendingMove);
    });
    this.resizer.observe(container);
  }

  destroy() {
    this.resizer.disconnect();
    // A zoom animation ends on a timer that would otherwise run on the removed map.
    (this.map as unknown as { _animatingZoom: boolean })._animatingZoom = false;
    this.map.remove();
  }

  setBasemap(id: BasemapId) {
    for (const [key, layers] of Object.entries(this.basemaps)) {
      for (const layer of layers) {
        if (key === id) layer.addTo(this.map);
        else layer.remove();
      }
    }
  }

  zoomBy(steps: 1 | -1) {
    this.map.setZoom(this.map.getZoom() + steps);
  }

  /** Draws everything in the current filter. */
  show({ journeys, stats }: View) {
    this.selection.clearLayers();
    const grouped = groupByStyle(journeys);
    this.routes.set(grouped);

    this.places.clearLayers();
    const mostVisits = Math.max(1, ...stats.places.map((p) => p.visits));
    const corners: Line = STYLES.flatMap((s) => grouped[s].flat());
    for (const place of stats.places) {
      if (!place.point) continue;
      corners.push([place.point.lat, place.point.lng]);
      L.circleMarker(place.point, {
        radius: 5 + 7 * Math.sqrt(place.visits / mostVisits),
        color: INK, weight: 3, fillColor: WHITE, fillOpacity: 1,
      }).bindTooltip(() => placeTooltip(place)).addTo(this.places);
    }
    this.bounds = corners.length ? L.latLngBounds(corners) : null;
    this.fit();
  }

  fit() {
    if (this.bounds) this.moveTo(this.bounds);
  }

  private isVisible = () => this.map.getContainer().clientWidth > 0;

  private moveTo(bounds: L.LatLngBounds) {
    this.pendingMove = this.isVisible() ? null : bounds;
    if (this.pendingMove) return;
    this.map.fitBounds(bounds, {
      paddingTopLeft: [MARGIN, TOP_INSET],
      paddingBottomRight: [MARGIN, MARGIN + this.bottomInset()],
      maxZoom: 16, animate: !reducedMotion(),
    });
  }

  /** Highlights one visit or journey. Returns false if it has no location. */
  focus(item: Item): boolean {
    this.selection.clearLayers();
    if (item.kind === 'visit') {
      if (!item.point) return false;
      L.circleMarker(item.point, { radius: 18, color: WHITE, weight: 3, fill: false, interactive: false }).addTo(this.selection);
      this.moveTo(L.latLng(item.point).toBounds(600));
      return true;
    }
    if (item.quality === 'none') return false;
    const line = toLine(item.route);
    L.polyline(line, { color: INK, weight: 12, opacity: 0.6, interactive: false }).addTo(this.selection);
    for (const run of runsOf(item)) {
      L.polyline(toLine(run.points), { ...LINE[run.style], weight: 5, opacity: 1, interactive: false }).addTo(this.selection);
    }
    // Dots mark the real coordinates, so the straight lines between are obvious.
    for (const point of line.length <= 400 ? line : []) {
      L.circleMarker(point, { radius: 3.5, color: INK, weight: 1.5, fillColor: WHITE, fillOpacity: 1, interactive: false }).addTo(this.selection);
    }
    this.moveTo(L.latLngBounds(line));
    return true;
  }

  /* ---------- Playback ---------- */

  /** Draws one playback frame, or clears playback when there is none. */
  drawFrame(frame: Frame | null, follow: boolean) {
    if (!frame) return this.endPlayback();
    if (!this.playing) {
      this.playing = true;
      this.clipIndex = -1;
      this.selection.clearLayers();
      this.routes.fade(DIMMED);
      this.marker.addTo(this.map);
    }

    const { clips, index, item, position } = frame;
    if (index !== this.clipIndex) {
      this.clipIndex = index;
      this.played.set(groupByStyle(clips.slice(0, index).map((c) => c.item).filter((i) => i.kind === 'journey')));
      this.current.set(groupByStyle([]));
      if (follow) this.follow(item);
    }

    if (item.kind === 'journey') {
      const soFar: Grouped = { recorded: [], inferred: [], approx: [] };
      for (const run of runsOf(item)) {
        const legsDone = position.leg - run.firstLeg;
        if (legsDone < 0) break;
        const points = legsDone >= run.points.length - 1
          ? run.points : [...run.points.slice(0, legsDone + 1), position];
        soFar[run.style].push(toLine(points));
      }
      this.current.set(soFar);
    }
    this.marker.setLatLng(position);
    this.marker.getElement()?.classList.toggle('resting', item.kind === 'visit');
  }

  private endPlayback() {
    if (!this.playing) return;
    this.playing = false;
    this.routes.fade(1);
    this.played.set(groupByStyle([]));
    this.current.set(groupByStyle([]));
    this.marker.remove();
  }

  /* Moves the camera only when the item would be off-screen or tiny. */
  private follow(item: Item) {
    if (!this.isVisible()) return;
    const inset = this.bottomInset();
    if (item.kind === 'visit') {
      if (!item.point) return;
      this.map.panInside(item.point, {
        paddingTopLeft: [MARGIN, TOP_INSET], paddingBottomRight: [MARGIN, MARGIN + inset], animate: !reducedMotion(),
      });
      return;
    }
    const size = this.map.getSize();
    const clear = L.latLngBounds(
      this.map.containerPointToLatLng([MARGIN / 2, TOP_INSET / 2]),
      this.map.containerPointToLatLng([size.x - MARGIN / 2, size.y - inset - MARGIN / 2]));
    const bounds = L.latLngBounds(toLine(item.route));
    const idealZoom = Math.min(16, this.map.getBoundsZoom(bounds));
    if (!clear.contains(bounds) || idealZoom - this.map.getZoom() > 2.5) this.moveTo(bounds);
  }
}

/* Built from text nodes, so a name in the export can never act as HTML. */
function placeTooltip(place: PlaceStat): HTMLElement {
  const box = document.createElement('div');
  const name = document.createElement('strong');
  const detail = document.createElement('div');
  name.textContent = place.name ?? 'Unnamed place';
  detail.textContent = `${plural(place.visits, 'visit')}, ${fmtDuration(place.time)}`;
  box.append(name, detail);
  return box;
}
