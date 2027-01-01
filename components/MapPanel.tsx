'use client';
import { Info, Maximize, Minus, Plus } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import { privacyNote, useBasemap } from '@/lib/basemap';
import { TimelineMap } from '@/lib/map';
import type { Player } from '@/lib/player';
import type { View } from '@/lib/stats';
import type { Item } from '@/lib/types';
import BasemapSwitch from './BasemapSwitch';

export type MapHandle = {
  /** Highlights an item. Returns false if it has no location. */
  focus: (item: Item) => boolean;
  /** Shows everything in the current period. */
  fit: () => void;
};

type Props = {
  ref: Ref<MapHandle>;
  hidden: boolean;
  view: View;
  player: Player;
  follow: boolean;
  message: string;
  onMessage: (message: string) => void;
  tileErrorText: string;
  children: ReactNode; // the player
};

export default function MapPanel({ ref, hidden, view, player, follow, message, onMessage, tileErrorText, children }: Props) {
  const [basemap] = useBasemap();
  const container = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const map = useRef<TimelineMap>(null);
  const followRef = useRef(follow);
  const tileErrorRef = useRef(() => {});
  useEffect(() => {
    followRef.current = follow;
    tileErrorRef.current = () => onMessage(tileErrorText);
  });

  // Leaflet manages its own DOM, so it is created once and then told what changed.
  useEffect(() => {
    // The player floats over the map on large screens. On small ones it sits below
    // and only the map key covers the bottom edge.
    const covered = () => {
      const box = dock.current;
      return box && getComputedStyle(box).position === 'absolute' ? box.offsetHeight : 40;
    };
    const created = new TimelineMap(container.current!, covered, () => tileErrorRef.current());
    map.current = created;
    return () => {
      map.current = null;
      created.destroy();
    };
  }, []);
  useEffect(() => { map.current?.setBasemap(basemap); }, [basemap]);
  useEffect(() => { map.current?.show(view); }, [view]);
  useEffect(() => {
    const draw = () => map.current?.drawFrame(player.getState().frame, followRef.current);
    return player.subscribe(draw);
  }, [player]);

  useImperativeHandle(ref, () => ({
    focus: (item) => map.current?.focus(item) ?? false,
    fit: () => map.current?.fit(),
  }), []);

  return (
    <section className="map-panel" aria-label="Map and playback" hidden={hidden}>
      <div className="map-area">
        <div id="map" ref={container} role="region" aria-label="Interactive map of your visits and journeys" />
        <MapKey view={view} />
        <div className="map-tools">
          <BasemapSwitch name="map-background" onChange={() => onMessage('')} />
          <div className="zoom">
            <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomBy(1)}><Plus size={18} /></button>
            <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomBy(-1)}><Minus size={18} /></button>
            <button type="button" aria-label="Show whole period" title="Show whole period" onClick={() => map.current?.fit()}><Maximize size={16} /></button>
          </div>
        </div>
        {message && <p className="map-message" role="status">{message}</p>}
      </div>
      <div className="dock" ref={dock}>{children}</div>
    </section>
  );
}

/* What the line styles mean, with the fine print one click away. */
function MapKey({ view }: { view: View }) {
  const [basemap] = useBasemap();
  const { recorded, inferred, approx } = view.stats.quality;
  return (
    <details className="map-key">
      <summary>
        <span className="key-item"><i className="key recorded" />Recorded <b>{recorded.toLocaleString()}</b></span>
        {inferred > 0 && <span className="key-item"><i className="key inferred" />Inferred <b>{inferred.toLocaleString()}</b></span>}
        <span className="key-item"><i className="key approx" />Approximate <b>{approx.toLocaleString()}</b></span>
        <Info size={16} aria-label="What do these mean?" />
      </summary>
      <div className="key-details">
        <p><strong>Recorded</strong> journeys follow location points saved by your phone.</p>
        {inferred > 0 && <p><strong>Inferred</strong> journeys follow a path Google worked out.</p>}
        <p><strong>Approximate</strong> lines are dashed. They join two known locations directly and are not the exact route. Recorded journeys also turn dashed across long gaps.</p>
        <p><strong>Privacy.</strong> {privacyNote(basemap)}</p>
      </div>
    </details>
  );
}
