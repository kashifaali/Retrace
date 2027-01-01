/* Journey playback. Turns items into short clips and runs the clock.
 *
 * Playback time is compressed: a journey takes 2-7 seconds depending on how
 * many points it has, and a visit is a brief pause.
 */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';
  const U = TL.utils;
  const VISIT_SECONDS = 0.9;

  function buildClips(items) {
    const clips = [];
    let at = 0;
    for (const item of items) {
      const playable = item.kind === 'visit' ? item.lat !== null && !item.nested : item.quality !== 'none';
      if (!playable) continue;
      const seconds = item.kind === 'visit' ? VISIT_SECONDS
        : Math.min(7, Math.max(2, 1.5 + 0.12 * item.route.length));
      clips.push({ item, at, seconds });
      at += seconds;
    }
    return clips;
  }

  class Player {
    /* onFrame({ clips, index, fraction, position, time, progress }), onState(name) */
    constructor({ onFrame, onState }) {
      this.onFrame = onFrame;
      this.onState = onState;
      this.speed = 1;
      this.tick = this.tick.bind(this);
      this.clips = [];
      this.total = 0;
      this.head = 0;
      this.state = 'idle';
    }

    /* state: 'idle' (nothing shown yet), 'playing', 'paused' or 'ended' */
    setState(state) {
      this.state = state;
      this.onState(state);
    }

    load(items) {
      cancelAnimationFrame(this.frame);
      this.clips = buildClips(items);
      const last = this.clips[this.clips.length - 1];
      this.total = last ? last.at + last.seconds : 0;
      this.head = 0;
      this.setState('idle');
    }

    play() {
      if (!this.clips.length || this.state === 'playing') return;
      if (this.state === 'ended') this.head = 0;
      this.setState('playing');
      this.last = null;
      this.render();
      this.frame = requestAnimationFrame(this.tick);
    }

    pause() {
      if (this.state !== 'playing') return;
      cancelAnimationFrame(this.frame);
      this.setState('paused');
    }

    restart() {
      cancelAnimationFrame(this.frame);
      this.head = 0;
      this.setState('paused');
      this.play();
    }

    /* progress: 0-1 of the whole selection */
    seek(progress) {
      if (!this.clips.length) return;
      this.head = progress * this.total;
      if (this.state !== 'playing') this.setState(progress >= 1 ? 'ended' : 'paused');
      this.render();
    }

    tick(now) {
      if (this.state !== 'playing') return;
      // Cap the step so returning to a background tab does not skip ahead.
      const elapsed = this.last === null ? 0 : Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.head = Math.min(this.total, this.head + elapsed * this.speed);
      this.render();
      if (this.head >= this.total) this.setState('ended');
      else this.frame = requestAnimationFrame(this.tick);
    }

    render() {
      const index = Math.max(0, U.lowerBound(this.clips, this.head + 1e-9, (c) => c.at) - 1);
      const { item, at, seconds } = this.clips[index];
      const fraction = Math.min(1, (this.head - at) / seconds);
      const position = item.kind === 'visit'
        ? { lat: item.lat, lng: item.lng, leg: 0, ms: item.start.ms, exact: true }
        : TL.route.positionAt(item, fraction, U.reducedMotion());
      this.onFrame({
        clips: this.clips, index, item, fraction, position,
        time: { ms: position.ms, off: position.ms >= item.end.ms ? item.end.off : item.start.off },
        progress: this.head / this.total,
      });
    }
  }

  TL.Player = Player;
  TL.buildClips = buildClips;
})(globalThis.TL);
