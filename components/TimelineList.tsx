'use client';
/* The chronological list of visits and journeys. */
import { Play } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { journeyName, placeName } from '@/lib/parser';
import { usePlayer, type Player } from '@/lib/player';
import { listedDay, type View } from '@/lib/stats';
import type { Item, Journey, Visit } from '@/lib/types';
import {
  dayKey, daysBetween, fmtCoords, fmtDay, fmtDistance, fmtDuration, fmtTime, plural, reducedMotion,
} from '@/lib/utils';
import { ModeIcon, PlaceIcon } from './icons';

const DAYS_PER_BATCH = 30; // long histories are added to the page in batches

type Props = {
  view: View;
  player: Player;
  selectedId: string | null;
  onSelect: (item: Item) => void;
  onPlayDay: (day: string) => void;
};

export default function TimelineList(props: Props) {
  const { month, day } = props.view;
  return <Days key={`${month}|${day}`} {...props} />; // a new period starts from the top
}

function Days({ view, player, selectedId, onSelect, onPlayDay }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const scrolledAt = useRef(0);
  const [shown, setShown] = useState(DAYS_PER_BATCH);

  const days = useMemo(() => {
    const byDay = Map.groupBy(view.items, (item) => listedDay(item, view));
    return [...byDay].sort(([a], [b]) => (a < b ? -1 : 1));
  }, [view]);
  const dayIndex = useMemo(
    () => new Map(days.flatMap(([, items], index) => items.map((item) => [item.id, index] as const))), [days]);

  const playingId = usePlayer(player, (s) => s.frame?.item.id ?? null);
  const activeId = playingId ?? selectedId;
  // Playback can reach a day that is not on the page yet.
  const needed = activeId ? (dayIndex.get(activeId) ?? 0) + 1 : 0;
  if (needed > shown) setShown(needed + DAYS_PER_BATCH);

  const hasMore = shown < days.length;
  useEffect(() => {
    if (!hasMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown((n) => n + DAYS_PER_BATCH);
    }, { root: box.current, rootMargin: '400px' });
    observer.observe(more.current!);
    return () => observer.disconnect();
  }, [hasMore, shown]);

  // Keep the active entry in view. Scrolls only this list, never the page.
  useEffect(() => {
    const list = box.current;
    const entry = list?.querySelector('.entry.active');
    if (!list || !entry) return;
    const frame = list.getBoundingClientRect();
    const rect = entry.getBoundingClientRect();
    if (rect.top >= frame.top + 60 && rect.bottom <= frame.bottom - 40) return;
    const top = rect.top - frame.top - frame.height / 3;
    // Jump when far away or moving fast: restarted smooth scrolls never arrive.
    const now = performance.now();
    const hurry = Math.abs(top) > frame.height || now - scrolledAt.current < 500;
    scrolledAt.current = now;
    list.scrollBy({ top, behavior: hurry || reducedMotion() ? 'auto' : 'smooth' });
  }, [activeId]);

  return (
    <div ref={box} className="timeline" tabIndex={0} role="region" aria-label="Timeline">
      {days.slice(0, shown).map(([day, items]) => (
        <section key={day} className="day">
          <header className="day-head">
            <div>
              <h2>{fmtDay(day)}</h2>
              <p>{daySummary(items)}</p>
            </div>
            <button className="icon-button" type="button" aria-label={`Play ${fmtDay(day)}`} title="Play this day" onClick={() => onPlayDay(day)}>
              <Play size={15} fill="currentColor" strokeWidth={0} />
            </button>
          </header>
          <ol>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button" className={entryClass(item, item.id === activeId)}
                  aria-current={item.id === activeId || undefined} onClick={() => onSelect(item)}
                >
                  <EntryContent item={item} />
                  {item.id === playingId && <EntryProgress player={player} />}
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
      {hasMore && (
        <button ref={more} className="text-button more" type="button" onClick={() => setShown(shown + DAYS_PER_BATCH)}>
          Show more days
        </button>
      )}
    </div>
  );
}

function daySummary(items: Item[]): string {
  const journeys = items.filter((i) => i.kind === 'journey');
  if (!journeys.length) return 'No journeys';
  const metres = journeys.reduce((sum, j) => sum + (j.distance ?? 0), 0);
  const time = journeys.reduce((sum, j) => sum + j.end.ms - j.start.ms, 0);
  return `${fmtDistance(metres)} in ${fmtDuration(time)}`;
}

function entryClass(item: Item, active: boolean) {
  const kind = item.kind === 'journey' ? `journey q-${item.quality}` : item.nested ? 'visit nested' : 'visit';
  return `entry ${kind}${active ? ' active' : ''}`;
}

const EntryContent = memo(function EntryContent({ item }: { item: Item }) {
  return (
    <>
      <time className="entry-time">{fmtTime(item.start)}</time>
      <span className="entry-rail">
        {item.kind === 'visit' ? <PlaceIcon label={item.label} /> : <ModeIcon mode={item.mode} size={15} />}
      </span>
      <span className="entry-body">
        {item.kind === 'visit' ? <VisitText visit={item} /> : <JourneyText journey={item} />}
      </span>
    </>
  );
});

function VisitText({ visit }: { visit: Visit }) {
  const { start, end, point, address, name, label, labelIsGuess, nested } = visit;
  const extraDays = daysBetween(visit.startDay, dayKey(end));
  const detail = address ?? (!point ? 'Location not recorded' : name ? null
    : label ? (labelIsGuess ? `${label} inferred by Google` : null) : fmtCoords(point));
  return (
    <>
      <strong>{placeName(visit)}</strong>
      <span>{fmtDuration(end.ms - start.ms)}, until {fmtTime(end)}{extraDays > 0 && ` +${extraDays}d`}</span>
      {detail && <span className="faint">{detail}</span>}
      {nested && <span className="faint">Inside the previous place</span>}
    </>
  );
}

function JourneyText({ journey }: { journey: Journey }) {
  const { distance, distanceSource, quality, pointCount, start, end } = journey;
  const note = {
    recorded: plural(pointCount, 'recorded point'),
    inferred: 'Path inferred by Google',
    approx: distanceSource === 'measured' ? 'Approximate route, straight-line distance' : 'Approximate route',
    none: 'No route location in export',
  }[quality];
  return (
    <>
      <span className="journey-main">
        {journeyName(journey)}
        <b>{[distance !== null && fmtDistance(distance), fmtDuration(end.ms - start.ms)].filter(Boolean).join(', ')}</b>
      </span>
      <span className="faint">{note}</span>
    </>
  );
}

/* On its own because it re-renders on every playback frame. */
function EntryProgress({ player }: { player: Player }) {
  const fraction = usePlayer(player, (s) => s.frame?.fraction ?? 0);
  return <span className="entry-progress" style={{ '--progress': fraction } as CSSProperties} />;
}
