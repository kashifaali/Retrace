/* Journey playback. Turns items into short clips and runs the clock.
 *
 * Playback time is compressed: a journey takes 2-7 seconds depending on how
 * many points it has, and a visit is a brief pause.
 *
 * The player lives outside React state, because it changes up to 60 times a
 * second. Components read it with usePlayer(), so only they re-render.
 */
import { useSyncExternalStore } from 'react';
import { positionAt, type Position } from './route.ts';
import type { Item, Moment } from './types.ts';
import { lowerBound, reducedMotion } from './utils.ts';

const VISIT_SECONDS = 0.9;

export type Clip = { item: Item; at: number; seconds: number };
export type Frame = {
  clips: Clip[]; index: number; item: Item;
  fraction: number;  // 0-1 through the current item
  progress: number;  // 0-1 through the whole selection
  position: Position; time: Moment;
};
export type Status = 'idle' | 'playing' | 'paused' | 'ended';
/** `frame` is null only while idle, when nothing has been played yet. */
export type PlayerState = { status: Status; frame: Frame | null; clips: Clip[] };

export function buildClips(items: Item[]): Clip[] {
  const clips: Clip[] = [];
  let at = 0;
  for (const item of items) {
    const playable = item.kind === 'visit' ? item.point && !item.nested : item.quality !== 'none';
    if (!playable) continue;
    const seconds = item.kind === 'visit' ? VISIT_SECONDS
      : Math.min(7, Math.max(2, 1.5 + 0.12 * item.route.length));
    clips.push({ item, at, seconds });
    at += seconds;
  }
  return clips;
}

export class Player {
  private speed = 1;
  private clips: Clip[] = [];
  private total = 0;
  private head = 0;
  private lastTick: number | null = null;
  private raf = 0;
  private listeners = new Set<() => void>();
  private state: PlayerState = { status: 'idle', frame: null, clips: [] };

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getState = () => this.state;

  private emit(status: Status) {
    this.state = {
      status,
      frame: status === 'idle' ? null : this.currentFrame(),
      clips: this.clips,
    };
    for (const listener of this.listeners) listener();
  }

  load(items: Item[]) {
    cancelAnimationFrame(this.raf);
    this.clips = buildClips(items);
    const last = this.clips.at(-1);
    this.total = last ? last.at + last.seconds : 0;
    this.head = 0;
    this.emit('idle');
  }

  play() {
    if (!this.clips.length || this.state.status === 'playing') return;
    if (this.state.status === 'ended') this.head = 0;
    this.lastTick = null;
    this.emit('playing');
    this.raf = requestAnimationFrame(this.tick);
  }

  pause() {
    if (this.state.status !== 'playing') return;
    cancelAnimationFrame(this.raf);
    this.emit('paused');
  }

  restart() {
    this.pause();
    this.head = 0;
    this.play();
  }

  setSpeed(speed: number) {
    this.speed = speed;
  }

  /** progress: 0-1 of the whole selection */
  seek(progress: number) {
    if (!this.clips.length) return;
    this.head = progress * this.total;
    const { status } = this.state;
    this.emit(status === 'playing' ? status : progress >= 1 ? 'ended' : 'paused');
  }

  private tick = (now: number) => {
    if (this.state.status !== 'playing') return;
    // Cap the step so returning to a background tab does not skip ahead.
    const elapsed = this.lastTick === null ? 0 : Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.head = Math.min(this.total, this.head + elapsed * this.speed);
    const ended = this.head >= this.total;
    this.emit(ended ? 'ended' : 'playing');
    if (!ended) this.raf = requestAnimationFrame(this.tick);
  };

  private currentFrame(): Frame {
    const index = Math.max(0, lowerBound(this.clips, this.head + 1e-9, (c) => c.at) - 1);
    const { item, at, seconds } = this.clips[index];
    const fraction = Math.min(1, (this.head - at) / seconds);
    const position: Position = item.kind === 'visit' && item.point
      ? { ...item.point, leg: 0, ms: item.start.ms, exact: true }
      : positionAt(item as Extract<Item, { kind: 'journey' }>, fraction, reducedMotion());
    return {
      clips: this.clips, index, item, fraction, position,
      time: { ms: position.ms, off: position.ms >= item.end.ms ? item.end.off : item.start.off },
      progress: this.head / this.total,
    };
  }
}

/** Reads part of the player state; re-renders only when that part changes. */
export function usePlayer<T>(player: Player, select: (state: PlayerState) => T): T {
  const read = () => select(player.getState());
  return useSyncExternalStore(player.subscribe, read, read);
}
