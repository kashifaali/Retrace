'use client';
/* Which map background to show. This choice is the only thing the app stores. */
import { useSyncExternalStore } from 'react';

export const BASEMAPS = [
  { id: 'satellite', label: 'Satellite', provider: 'Esri' },
  { id: 'streets', label: 'Streets', provider: 'OpenStreetMap' },
  { id: 'none', label: 'Off', provider: null },
] as const;
export type BasemapId = (typeof BASEMAPS)[number]['id'];

const KEY = 'retrace.basemap';
const DEFAULT: BasemapId = 'satellite';
const listeners = new Set<() => void>();
let current: BasemapId | null = null;

function read(): BasemapId {
  if (current) return current;
  try {
    const stored = localStorage.getItem(KEY);
    const turnedOffBefore = localStorage.getItem('retrace.tiles') === 'off'; // earlier version's setting
    current = BASEMAPS.find((b) => b.id === stored)?.id ?? (turnedOffBefore ? 'none' : DEFAULT);
  } catch {
    current = DEFAULT; // storage may be blocked
  }
  return current;
}

function write(id: BasemapId) {
  current = id;
  try { localStorage.setItem(KEY, id); } catch { /* kept for this visit only */ }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useBasemap(): [BasemapId, (id: BasemapId) => void] {
  return [useSyncExternalStore(subscribe, read, () => DEFAULT), write];
}

/** Plain statement of who can see what, shown wherever the background is chosen. */
export function privacyNote(id: BasemapId): string {
  const provider = BASEMAPS.find((b) => b.id === id)?.provider;
  return provider
    ? `Map images come from ${provider}, whose servers see your IP address and the area you are viewing. Your Timeline file is never sent.`
    : 'No map images are loaded, so nothing leaves this computer.';
}
