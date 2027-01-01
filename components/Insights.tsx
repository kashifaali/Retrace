'use client';
/* The Insights tab: totals, highlights and charts, built from plain HTML. */
import { useMemo, useState, type ReactNode } from 'react';
import { placeName } from '@/lib/parser';
import { distanceBuckets, niceMax, type Bucket, type Stats, type View } from '@/lib/stats';
import type { Item, Timeline } from '@/lib/types';
import {
  fmtCoords, fmtDay, fmtDistance, fmtDuration, fmtMonth, fmtRange, fmtShortDay, fmtShortMonth, plural,
} from '@/lib/utils';
import FileInfo from './FileInfo';
import { ModeIcon, PlaceIcon } from './icons';

type Props = {
  timeline: Timeline;
  view: View;
  onDay: (day: string) => void;
  onItem: (item: Item) => void;
  onBucket: (bucket: Bucket) => void;
};

export default function Insights({ timeline, view, onDay, onItem, onBucket }: Props) {
  const { stats, from, to } = view;
  return (
    <div className="insights">
      <header>
        <h2>{from === to ? fmtDay(from) : fmtRange(from, to)}</h2>
        <p>Your file covers {fmtRange(timeline.firstDay, timeline.lastDay)}.</p>
      </header>
      {view.items.length > 0 ? (
        <>
          <Tiles stats={stats} />
          <section className="card wide">
            <h3>Distance travelled</h3>
            <p className="card-note">
              {stats.measuredCount
                ? `For ${plural(stats.measuredCount, 'journey')}, the export has no distance, so it is measured in straight lines between known points and may be too low.`
                : 'Distances are the figures stored in your export. Select a bar to open that period.'}
            </p>
            <DistanceChart view={view} onPick={onBucket} />
          </section>
          <Highlights stats={stats} onDay={onDay} onItem={onItem} />
          <section className="card"><h3>Where you spent time</h3><PlacesChart stats={stats} /></section>
          <section className="card"><h3>How you got around</h3><ModesChart stats={stats} /></section>
        </>
      ) : <p className="card wide empty-note">Nothing recorded in this period. Choose other dates to see insights.</p>}
      <FileInfo timeline={timeline} />
    </div>
  );
}

function Tiles({ stats: s }: { stats: Stats }) {
  const tiles = [
    { label: 'Visits', value: s.visitCount.toLocaleString() },
    { label: 'Different places', value: s.placeCount.toLocaleString() },
    { label: 'Journeys', value: s.journeyCount.toLocaleString() },
    { label: 'Distance', value: fmtDistance(s.distance) },
    { label: 'Time travelling', value: fmtDuration(s.travelTime) },
    { label: 'Days with data', value: s.dayCount.toLocaleString(), note: `of ${s.dayTotal.toLocaleString()}` },
  ];
  return (
    <dl className="tiles">
      {tiles.map(({ label, value, note }) => (
        <div key={label} className="tile">
          <dt>{label}</dt>
          <dd><span className="value">{value}</span>{note && <span className="note">{note}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

type HighlightsProps = { stats: Stats; onDay: (day: string) => void; onItem: (item: Item) => void };

function Highlights({ stats: { furthestDay, longestJourney, longestStay }, onDay, onItem }: HighlightsProps) {
  return (
    <ul className="highlights" aria-label="Highlights">
      {furthestDay && (
        <Highlight
          label="Most distance in a day" value={fmtDistance(furthestDay.distance)}
          note={fmtDay(furthestDay.day)} onClick={() => onDay(furthestDay.day)}
        />
      )}
      {longestJourney && (
        <Highlight
          label="Longest journey" value={fmtDistance(longestJourney.distance ?? 0)}
          note={`${longestJourney.mode}, ${fmtDay(longestJourney.startDay)}`} onClick={() => onItem(longestJourney)}
        />
      )}
      {longestStay && (
        <Highlight
          label="Longest stay" value={fmtDuration(longestStay.end.ms - longestStay.start.ms)}
          note={`${placeName(longestStay)}, ${fmtDay(longestStay.startDay)}`} onClick={() => onItem(longestStay)}
        />
      )}
    </ul>
  );
}

function Highlight({ label, value, note, onClick }: { label: string; value: string; note: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="highlight" onClick={onClick}>
        <span>{label}</span><strong>{value}</strong><span>{note}</span>
      </button>
    </li>
  );
}

/* ---------- Distance over time ---------- */

function DistanceChart({ view, onPick }: { view: View; onPick: (bucket: Bucket) => void }) {
  const { stats, from, to } = view;
  const buckets = useMemo(() => distanceBuckets(stats.distanceByDay, from, to), [stats, from, to]);
  const [hovered, setHovered] = useState<string | null>(null);

  const max = Math.max(...buckets.map((b) => b.distance));
  if (!(max > 0)) return <p className="empty-note">No distances in this period.</p>;

  const top = niceMax(max);
  const daily = buckets[0].unit === 'day';
  const label = daily ? fmtDay : fmtMonth;
  const short = daily ? fmtShortDay : fmtShortMonth;
  const hoveredIndex = buckets.findIndex((b) => b.key === hovered);
  const tip = buckets[hoveredIndex];

  return (
    <div>
      {/* The table below is the accessible equivalent of the drawing. */}
      <div className="bar-chart" aria-hidden="true">
        <div className="y-axis"><span>{fmtDistance(top)}</span><span>{fmtDistance(top / 2)}</span><span>0</span></div>
        <div className="plot" onPointerLeave={() => setHovered(null)}>
          {tip && (
            <div className="chart-tip" style={{ left: `clamp(70px, ${((hoveredIndex + 0.5) / buckets.length) * 100}%, 100% - 70px)` }}>
              <strong>{fmtDistance(tip.distance)}</strong><span>{label(tip.key)}</span>
            </div>
          )}
          {buckets.map((b) => (
            <div
              key={b.key} className={`bar-slot ${b.distance > 0 ? 'has-data' : ''}`}
              onPointerEnter={() => setHovered(b.key)} onClick={() => b.distance > 0 && onPick(b)}
            >
              <div className="bar" style={{ height: `${(b.distance / top) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="x-axis">
          <span>{short(buckets[0].key)}</span>
          {buckets.length > 4 && <span>{short(buckets[Math.floor((buckets.length - 1) / 2)].key)}</span>}
          {buckets.length > 1 && <span>{short(buckets[buckets.length - 1].key)}</span>}
        </div>
      </div>
      <details className="table-view">
        <summary>View as table</summary>
        <div className="table-scroll">
          <table>
            <caption>Distance travelled</caption>
            <thead><tr><th scope="col">{daily ? 'Day' : 'Month'}</th><th scope="col">Distance</th></tr></thead>
            <tbody>
              {buckets.filter((b) => b.distance > 0).map((b) => (
                <tr key={b.key}><th scope="row">{label(b.key)}</th><td>{fmtDistance(b.distance)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/* ---------- Ranked bars ---------- */

const MAX_ROWS = 7;
type Row = { key: string; icon: ReactNode; name: string; value: number; text: string; note: string };

function RankedBars({ rows, empty }: { rows: Row[]; empty: string }) {
  if (!rows.length) return <p className="empty-note">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return (
    <ol className="ranked">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="rank-name">{r.icon}{r.name}</span><span className="rank-value">{r.text}</span>
          <span className="track" aria-hidden="true">
            <span className="fill" style={{ width: `${Math.max(0.5, (r.value / max) * 100)}%` }} />
          </span>
          <span className="rank-note">{r.note}</span>
        </li>
      ))}
    </ol>
  );
}

function PlacesChart({ stats }: { stats: Stats }) {
  const rows = stats.places.slice(0, MAX_ROWS).map((p) => ({
    key: p.key,
    icon: <PlaceIcon label={p.name} size={16} />,
    name: p.name ?? (p.point ? `Unnamed, ${fmtCoords(p.point)}` : 'Unnamed place'),
    value: p.time, text: fmtDuration(p.time), note: plural(p.visits, 'visit'),
  }));
  return <RankedBars rows={rows} empty="No visits in this period." />;
}

function ModesChart({ stats }: { stats: Stats }) {
  const shown = stats.modes.slice(0, MAX_ROWS);
  const rest = stats.modes.slice(MAX_ROWS);
  if (rest.length) {
    shown.push({
      mode: 'Other',
      count: rest.reduce((n, m) => n + m.count, 0),
      distance: rest.reduce((n, m) => n + m.distance, 0),
    });
  }
  const rows = shown.map((m) => ({
    key: m.mode, icon: <ModeIcon mode={m.mode} />, name: m.mode, value: m.distance, text: fmtDistance(m.distance), note: plural(m.count, 'journey'),
  }));
  return <RankedBars rows={rows} empty="No journeys in this period." />;
}
