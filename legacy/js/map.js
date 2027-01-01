/* Leaflet map: routes, places, and the moving playback marker. */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;
  const { el } = U;

  const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const LINE = {
    recorded: { color: '#00a888', weight: 3, opacity: 0.85 },
    inferred: { color: '#338ced', weight: 3, opacity: 0.85 },
    approx: { color: '#e76624', weight: 2, opacity: 0.8, dashArray: '3 8' },
  };
  const STYLES = Object.keys(LINE);
  const DIMMED = 0.16;
  const latLngs = (points) => points.map((p) => [p.lat, p.lng]);

  class TimelineMap {
    constructor(container, { onTileError }) {
      this.map = L.map(container, {
        preferCanvas: true, worldCopyJump: true, zoomControl: false, minZoom: 2,
        zoomAnimation: !U.reducedMotion(), fadeAnimation: !U.reducedMotion(), markerZoomAnimation: !U.reducedMotion(),
      }).setView([20, 10], 2);
      L.control.zoom({ position: 'topright' }).addTo(this.map);
      L.control.scale({ imperial: false, position: 'topleft' }).addTo(this.map);

      this.tiles = L.tileLayer(TILE_URL, {
        maxZoom: 19,
        referrerPolicy: 'strict-origin-when-cross-origin', // OSM requires a Referer: only this page's origin is sent
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      });
      this.tiles.on('tileerror', onTileError);

      const lines = (pane) => Object.fromEntries(STYLES.map((s) =>
        [s, L.polyline([], { ...LINE[s], interactive: false }).addTo(pane)]));
      this.routes = L.layerGroup().addTo(this.map);
      this.places = L.layerGroup().addTo(this.map);
      this.selection = L.layerGroup().addTo(this.map);
      this.trail = L.layerGroup().addTo(this.map);
      this.routeLines = lines(this.routes);
      this.doneLines = lines(this.trail);

      this.marker = L.marker([0, 0], {
        interactive: false, keyboard: false, zIndexOffset: 1000,
        icon: L.divIcon({ className: 'playhead', iconSize: [18, 18] }),
      });
      this.bounds = null;
      new ResizeObserver(() => this.map.invalidateSize({ animate: false })).observe(container);
    }

    setTiles(on) {
      if (on) this.tiles.addTo(this.map);
      else this.tiles.remove();
    }

    /* Draws everything in the current filter. `places` come from the stats. */
    show(journeys, places) {
      this.clearSelection();
      const grouped = Object.fromEntries(STYLES.map((s) => [s, []]));
      for (const journey of journeys) {
        for (const run of TL.route.runs(journey)) grouped[run.style].push(latLngs(run.points));
      }
      for (const style of STYLES) this.routeLines[style].setLatLngs(grouped[style]);

      this.places.clearLayers();
      const mostVisits = Math.max(1, ...places.map((p) => p.visits));
      for (const place of places) {
        if (place.lat === null) continue;
        L.circleMarker([place.lat, place.lng], {
          radius: 4 + 9 * Math.sqrt(place.visits / mostVisits),
          color: '#0c1315', weight: 2, fillColor: '#f3ead3', fillOpacity: 0.9,
        }).bindTooltip(() => el('div', {},
          el('strong', {}, place.name || 'Unnamed place'),
          el('div', {}, `${U.plural(place.visits, 'visit')}, ${U.fmtDuration(place.time)}`)))
          .addTo(this.places);
      }

      this.bounds = L.latLngBounds([
        ...places.filter((p) => p.lat !== null).map((p) => [p.lat, p.lng]),
        ...STYLES.flatMap((s) => grouped[s].flat()),
      ]);
      this.fit();
    }

    fit() {
      if (this.bounds && this.bounds.isValid()) this.moveTo(this.bounds, 16);
    }

    moveTo(bounds, maxZoom) {
      this.map.fitBounds(bounds, { padding: [48, 48], maxZoom, animate: !U.reducedMotion() });
    }

    clearSelection() { this.selection.clearLayers(); }

    /* Highlights one visit or journey. Returns false if it has no location. */
    focus(item) {
      this.clearSelection();
      if (item.kind === 'visit') {
        if (item.lat === null) return false;
        L.circleMarker([item.lat, item.lng], {
          radius: 16, color: '#f3ead3', weight: 2, fill: false, interactive: false,
        }).addTo(this.selection);
        this.map.setView([item.lat, item.lng], Math.max(this.map.getZoom(), 15), { animate: !U.reducedMotion() });
        return true;
      }
      if (item.quality === 'none') return false;
      const points = latLngs(item.route);
      L.polyline(points, { color: '#f3ead3', weight: 9, opacity: 0.25, interactive: false }).addTo(this.selection);
      for (const run of TL.route.runs(item)) {
        L.polyline(latLngs(run.points), { ...LINE[run.style], opacity: 1, weight: 4, interactive: false }).addTo(this.selection);
      }
      // Dots mark the real coordinates, so the straight lines between are obvious.
      for (const point of points.length <= 400 ? points : []) {
        L.circleMarker(point, { radius: 3, stroke: false, fillColor: '#f3ead3', fillOpacity: 1, interactive: false }).addTo(this.selection);
      }
      this.moveTo(L.latLngBounds(points), 16);
      return true;
    }

    /* ---------- Playback ---------- */

    beginPlayback() {
      this.clearSelection();
      for (const s of STYLES) this.routeLines[s].setStyle({ opacity: DIMMED });
      this.clipIndex = -1;
      this.marker.addTo(this.map);
    }

    endPlayback() {
      for (const s of STYLES) {
        this.routeLines[s].setStyle({ opacity: LINE[s].opacity });
        this.doneLines[s].setLatLngs([]);
      }
      this.clearCurrent();
      this.marker.remove();
    }

    clearCurrent() {
      for (const line of this.currentLines || []) line.remove();
      this.currentLines = [];
    }

    /* Draws the playhead: finished journeys, then the current one in part. */
    drawPlayback(clips, index, position, follow) {
      const { item } = clips[index];
      if (index !== this.clipIndex) {
        this.clipIndex = index;
        this.clearCurrent();
        const done = Object.fromEntries(STYLES.map((s) => [s, []]));
        for (let i = 0; i < index; i++) {
          if (clips[i].item.kind !== 'journey') continue;
          for (const run of TL.route.runs(clips[i].item)) done[run.style].push(latLngs(run.points));
        }
        for (const s of STYLES) this.doneLines[s].setLatLngs(done[s]);
        if (item.kind === 'journey') {
          this.currentLines = TL.route.runs(item).map((run) =>
            L.polyline([], { ...LINE[run.style], weight: 5, opacity: 1, interactive: false }).addTo(this.trail));
        }
        if (follow) this.follow(item);
      }

      if (item.kind === 'journey') {
        TL.route.runs(item).forEach((run, i) => {
          const legsDone = position.leg - run.firstLeg;
          const points = legsDone < 0 ? []
            : legsDone >= run.points.length - 1 ? run.points
              : [...run.points.slice(0, legsDone + 1), position];
          this.currentLines[i].setLatLngs(latLngs(points));
        });
      }
      this.marker.setLatLng([position.lat, position.lng]);
      const node = this.marker.getElement();
      if (node) node.classList.toggle('resting', item.kind === 'visit');
    }

    /* Moves the camera only when the item would be off-screen or tiny. */
    follow(item) {
      const points = item.kind === 'visit' ? [[item.lat, item.lng]] : latLngs(item.route);
      const bounds = L.latLngBounds(points);
      const inView = this.map.getBounds().pad(-0.1).contains(bounds);
      if (item.kind === 'visit') {
        if (!inView) this.map.panTo(points[0], { animate: !U.reducedMotion() });
        return;
      }
      const idealZoom = Math.min(16, this.map.getBoundsZoom(bounds));
      if (!inView || idealZoom - this.map.getZoom() > 2.5) this.moveTo(bounds, 16);
    }
  }

  TL.TimelineMap = TimelineMap;
})(globalThis.TL);
