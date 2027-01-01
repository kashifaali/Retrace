/* Shared helpers: time, distance and formatting. */
import type { LatLng, Moment } from './types.ts';

export const MINUTE = 60_000;
export const DAY = 86_400_000;

/* ---------- Time ----------
 * With a recorded offset we show the clock time where you were. Without one we
 * fall back to this computer's time zone. */
const offsetOf = (t: Moment) => t.off ?? -new Date(t.ms).getTimezoneOffset();

/** Shifted so that reading it as UTC gives the local wall clock. */
export const localMs = (t: Moment) => t.ms + offsetOf(t) * MINUTE;
export const dayKey = (t: Moment) => new Date(localMs(t)).toISOString().slice(0, 10);
export const dayToMs = (day: string) => Date.parse(day + 'T00:00:00Z');
export const addDays = (day: string, n: number) => new Date(dayToMs(day) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((dayToMs(b) - dayToMs(a)) / DAY);

const formatter = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(undefined, { timeZone: 'UTC', ...options });
const timeFormat = formatter({ hour: '2-digit', minute: '2-digit' });
const dayFormat = formatter({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const shortDayFormat = formatter({ day: 'numeric', month: 'short' });
const dateFormat = formatter({ day: 'numeric', month: 'short', year: 'numeric' });
const monthFormat = formatter({ month: 'long', year: 'numeric' });
const shortMonthFormat = formatter({ month: 'short', year: '2-digit' });

export const fmtTime = (t: Moment) => timeFormat.format(localMs(t));
export const fmtDay = (day: string) => dayFormat.format(dayToMs(day));
export const fmtShortDay = (day: string) => shortDayFormat.format(dayToMs(day));
export const fmtDate = (day: string) => dateFormat.format(dayToMs(day));
/** "Dec 2, 2026 – Jan 1, 2027", shortened where both ends share a year. */
export const fmtRange = (from: string, to: string) => dateFormat.formatRange(dayToMs(from), dayToMs(to));
export const fmtMonth = (month: string) => monthFormat.format(dayToMs(month + '-01'));
export const fmtShortMonth = (month: string) => shortMonthFormat.format(dayToMs(month + '-01'));

export function fmtDuration(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 1) return 'under 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 100) return `${Math.round(minutes / 60).toLocaleString()} h`;
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function fmtDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres)} m`;
  const km = metres / 1000;
  return `${km.toLocaleString(undefined, { maximumFractionDigits: km < 100 ? 1 : 0 })} km`;
}

export const fmtCoords = (p: LatLng) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const baseName = (path: string) => path.split('/').pop() ?? path;

/* ---------- Geometry ---------- */
export function distance(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pathLength(points: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  return total;
}

/** First index in a sorted array whose value is >= target. */
export function lowerBound<T>(array: T[], target: number, valueOf: (item: T) => number): number {
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (valueOf(array[mid]) < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
