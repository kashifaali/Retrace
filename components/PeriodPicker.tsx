'use client';
/* Previous / next day, and a calendar that shows how far each day went. */
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { monthsBetween, nearestDay, type View } from '@/lib/stats';
import type { Timeline } from '@/lib/types';
import { DAY, addDays, dayToMs, fmtDay, fmtDistance, fmtMonth, fmtRange } from '@/lib/utils';

type Props = {
  timeline: Timeline;
  view: View;
  onPeriod: (month: string, day: string) => void;
  onDay: (day: string) => void;
};

export default function PeriodPicker({ timeline, view, onPeriod, onDay }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const previous = useMemo(() => nearestDay(timeline, view, -1), [timeline, view]);
  const next = useMemo(() => nearestDay(timeline, view, 1), [timeline, view]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const choose = (month: string, day: string) => {
    onPeriod(month, day);
    setOpen(false);
    trigger.current?.focus();
  };

  const title = view.day ? fmtDay(view.day) : view.month ? fmtMonth(view.month) : 'All dates';
  return (
    <div className="period" ref={root}>
      <StepButton label="Previous day with data" day={previous} onDay={onDay}><ChevronLeft size={18} /></StepButton>
      <h1>
        <button ref={trigger} type="button" className="period-button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <CalendarDays size={16} aria-hidden="true" /><span id="period">{title}</span><ChevronDown size={16} aria-hidden="true" />
        </button>
      </h1>
      <StepButton label="Next day with data" day={next} onDay={onDay}><ChevronRight size={18} /></StepButton>
      {open && <Calendar timeline={timeline} view={view} onChoose={choose} />}
    </div>
  );
}

type StepProps = { label: string; day: string | null; onDay: (day: string) => void; children: React.ReactNode };

function StepButton({ label, day, onDay, children }: StepProps) {
  return (
    <button type="button" className="icon-button" aria-label={label} disabled={!day} onClick={() => day && onDay(day)}>
      {children}
    </button>
  );
}

/* Sunday or Monday first, following the browser's region where it is known. */
function firstWeekday(): number {
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number } };
  return (locale.getWeekInfo?.().firstDay ?? 7) % 7;
}
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'narrow', timeZone: 'UTC' });
const ARROWS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

type CalendarProps = { timeline: Timeline; view: View; onChoose: (month: string, day: string) => void };

function Calendar({ timeline, view, onChoose }: CalendarProps) {
  const { firstDay, lastDay } = timeline;
  const months = useMemo(() => monthsBetween(firstDay, lastDay), [firstDay, lastDay]);
  const [month, setMonth] = useState(() => (view.day || view.month || lastDay).slice(0, 7));
  const index = months.indexOf(month);
  const grid = useRef<HTMLDivElement>(null);

  // How far each day went; a day with visits but no journeys counts as 0.
  const distances = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const v of timeline.visits) {
      for (let d = v.startDay; d <= v.endDay; d = addDays(d, 1)) byDay.set(d, byDay.get(d) ?? 0);
    }
    for (const j of timeline.journeys) byDay.set(j.startDay, (byDay.get(j.startDay) ?? 0) + (j.distance ?? 0));
    return byDay;
  }, [timeline]);
  const longest = useMemo(() => Math.max(1, ...distances.values()), [distances]);

  const weekStart = firstWeekday();
  const first = month + '-01';
  const blanks = (new Date(dayToMs(first)).getUTCDay() - weekStart + 7) % 7;
  const days: string[] = [];
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) days.push(d);

  const moveFocus = (e: KeyboardEvent<HTMLButtonElement>, day: string) => {
    if (!(e.key in ARROWS)) return;
    e.preventDefault();
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${addDays(day, ARROWS[e.key])}"]:enabled`)?.focus();
  };

  return (
    <div className="calendar" role="dialog" aria-label="Choose dates">
      <div className="calendar-head">
        <button type="button" className="icon-button" aria-label="Previous month" disabled={index <= 0} onClick={() => setMonth(months[index - 1])}>
          <ChevronLeft size={18} />
        </button>
        <select id="month" aria-label="Month" autoFocus value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.toReversed().map((m) => <option key={m} value={m}>{fmtMonth(m)}</option>)}
        </select>
        <button type="button" className="icon-button" aria-label="Next month" disabled={index >= months.length - 1} onClick={() => setMonth(months[index + 1])}>
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="calendar-grid" ref={grid}>
        {Array.from({ length: 7 }, (_, i) => (
          // Day 3 of the epoch, 4 January 1970, was a Sunday.
          <span key={i} className="weekday" aria-hidden="true">{weekdayFormat.format((3 + weekStart + i) * DAY)}</span>
        ))}
        {days.map((day, i) => {
          const metres = distances.get(day);
          return (
            <button
              key={day} type="button" data-day={day} disabled={day < firstDay || day > lastDay}
              className={metres === undefined ? 'no-data' : undefined}
              style={i ? undefined : { gridColumnStart: blanks + 1 }}
              aria-current={view.day === day ? 'date' : undefined}
              aria-label={`${fmtDay(day)}, ${metres === undefined ? 'no data' : fmtDistance(metres)}`}
              title={metres === undefined ? 'No data' : fmtDistance(metres)}
              onClick={() => onChoose(view.month && month, day)} onKeyDown={(e) => moveFocus(e, day)}
            >
              {Number(day.slice(8))}
              {metres !== undefined && <i style={{ '--share': Math.sqrt(metres / longest) } as CSSProperties} />}
            </button>
          );
        })}
      </div>
      <p className="calendar-note"><i />Longer bars are days you travelled further.</p>

      <div className="calendar-actions">
        <button type="button" className="button" onClick={() => onChoose(month, '')}>All of {fmtMonth(month)}</button>
        <button type="button" className="button" onClick={() => onChoose('', '')}>All dates</button>
      </div>
      <p className="calendar-note">Your file covers {fmtRange(firstDay, lastDay)}.</p>
    </div>
  );
}
