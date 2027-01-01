/* Shared helpers: time, distance, formatting and safe DOM creation. */
globalThis.TL = globalThis.TL || {};

(function (TL) {
  'use strict';

  const MINUTE = 60000;
  const DAY = 86400000;

  /* ---------- Time ----------
   * A moment is { ms, off }:
   *   ms  = UTC epoch milliseconds
   *   off = UTC offset in minutes recorded in the export, or null if it had none.
   * With an offset we show the clock time where you were. Without one we fall
   * back to this computer's time zone.
   */
  function offsetOf(t) {
    return t.off === null ? -new Date(t.ms).getTimezoneOffset() : t.off;
  }
  // Shifted so that reading it as UTC gives the local wall clock.
  const localMs = (t) => t.ms + offsetOf(t) * MINUTE;
  const dayKey = (t) => new Date(localMs(t)).toISOString().slice(0, 10);
  const dayToMs = (day) => Date.parse(day + 'T00:00:00Z');
  const addDays = (day, n) => new Date(dayToMs(day) + n * DAY).toISOString().slice(0, 10);
  const daysBetween = (a, b) => Math.round((dayToMs(b) - dayToMs(a)) / DAY);

  const formatter = (options) =>
    new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options });
  const timeFormat = formatter({ hour: '2-digit', minute: '2-digit' });
  const dayFormat = formatter({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const shortDayFormat = formatter({ day: 'numeric', month: 'short' });
  const dateFormat = formatter({ day: 'numeric', month: 'short', year: 'numeric' });
  const monthFormat = formatter({ month: 'long', year: 'numeric' });
  const shortMonthFormat = formatter({ month: 'short', year: '2-digit' });

  const fmtTime = (t) => timeFormat.format(localMs(t));
  const fmtDay = (day) => dayFormat.format(dayToMs(day));
  const fmtShortDay = (day) => shortDayFormat.format(dayToMs(day));
  const fmtDate = (day) => dateFormat.format(dayToMs(day));
  const fmtMonth = (month) => monthFormat.format(dayToMs(month + '-01'));
  const fmtShortMonth = (month) => shortMonthFormat.format(dayToMs(month + '-01'));

  function fmtDuration(ms) {
    const minutes = Math.round(ms / MINUTE);
    if (minutes < 1) return 'under 1 min';
    if (minutes < 60) return minutes + ' min';
    const hours = Math.floor(minutes / 60);
    if (hours >= 100) return Math.round(minutes / 60).toLocaleString() + ' h';
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }

  function fmtDistance(metres) {
    if (metres < 1000) return Math.round(metres) + ' m';
    const km = metres / 1000;
    return km.toLocaleString(undefined, { maximumFractionDigits: km < 100 ? 1 : 0 }) + ' km';
  }

  const fmtCoords = (p) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
  const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many || one + 's'}`;

  /* ---------- Geometry ---------- */
  function distance(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function pathLength(points) {
    let total = 0;
    for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
    return total;
  }

  /* First index in a sorted array whose value is >= target. */
  function lowerBound(array, target, valueOf) {
    let low = 0;
    let high = array.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (valueOf(array[mid]) < target) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  /* ---------- DOM ----------
   * Strings are always inserted as text, so names inside an export can never
   * be interpreted as HTML.
   */
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return node;
  }

  const motionQuery = typeof matchMedia === 'function'
    ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  TL.utils = {
    MINUTE, DAY, offsetOf, localMs, dayKey, dayToMs, addDays, daysBetween,
    fmtTime, fmtDay, fmtShortDay, fmtDate, fmtMonth, fmtShortMonth,
    fmtDuration, fmtDistance, fmtCoords, plural,
    distance, pathLength, lowerBound, el,
    reducedMotion: () => motionQuery.matches,
  };
})(globalThis.TL);
