'use client';
/* Everything shown once a timeline is loaded. Owns the filter, the playback
 * selection and the player, and passes them to the panels. */
import { useEffect, useRef, useState } from 'react';
import { Player } from '@/lib/player';
import { buildView, defaultMonth, listedDay, type Bucket, type View } from '@/lib/stats';
import type { Item, Timeline } from '@/lib/types';
import { dayKey, fmtDistance, fmtDuration } from '@/lib/utils';
import EmptyState from './EmptyState';
import Insights from './Insights';
import MapPanel, { type MapHandle } from './MapPanel';
import PeriodPicker from './PeriodPicker';
import PlayerDock, { scopeOf } from './PlayerDock';
import TimelineList from './TimelineList';
import TopBar, { type Tab } from './TopBar';

const NO_LOCATION = 'The export has no usable location for this entry, so it cannot be shown on the map.';
const TILE_ERROR = 'Some map images could not be loaded. Your routes are not affected.';

const today = () => dayKey({ ms: Date.now(), off: null });

/* Scope: 'all', 'day:YYYY-MM-DD' or 'item:<id>'. */
function itemsInScope(view: View, scope: string): Item[] {
  if (scope.startsWith('day:')) return view.items.filter((i) => listedDay(i, view) === scope.slice(4));
  if (scope.startsWith('item:')) return view.items.filter((i) => i.id === scope.slice(5));
  return view.items;
}

type Props = { timeline: Timeline; hidden: boolean; onOpenAnother: () => void };

export default function Dashboard({ timeline, hidden, onOpenAnother }: Props) {
  const [tab, setTab] = useState<Tab>('map');
  const [view, setView] = useState(() => buildView(timeline, defaultMonth(timeline, today()), ''));
  const [scope, setScope] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [message, setMessage] = useState('');
  const map = useRef<MapHandle>(null);
  const [player] = useState(() => {
    const created = new Player();
    created.load(view.items);
    return created;
  });
  useEffect(() => () => player.pause(), [player]);

  function showTab(next: Tab) {
    if (next !== 'map') player.pause();
    setTab(next);
  }

  /* ---------- Period ---------- */

  function showPeriod(month: string, day: string) {
    const next = buildView(timeline, month, day);
    setView(next);
    setScope('all');
    setSelectedId(null);
    setMessage('');
    player.load(next.items);
  }
  // Stepping to another day keeps the chosen month in step with it.
  const showDay = (day: string) => showPeriod(view.month && day.slice(0, 7), day);
  const showBucket = (b: Bucket) => (b.unit === 'day' ? showDay(b.key) : showPeriod(b.key, ''));

  /* ---------- What to play ---------- */

  function cue(nextScope: string): Item[] {
    const items = itemsInScope(view, nextScope);
    setScope(nextScope);
    setMessage('');
    player.load(items);
    return items;
  }

  function chooseScope(nextScope: string) {
    const items = cue(nextScope);
    setSelectedId(null);
    if (nextScope.startsWith('item:')) map.current?.focus(items[0]);
    else map.current?.fit();
  }

  /* A click in the timeline: show it on the map, and cue journeys to play. */
  function selectItem(item: Item) {
    setTab('map');
    cue(scopeOf(item));
    setSelectedId(item.id);
    if (!map.current?.focus(item)) setMessage(NO_LOCATION);
  }

  function playDay(day: string) {
    setTab('map');
    cue(view.day ? 'all' : 'day:' + day);
    setSelectedId(null);
    player.play();
  }

  /* ---------- Layout ---------- */

  const { stats } = view;
  const isEmpty = !view.items.length;

  return (
    <div className="app" hidden={hidden} data-tab={tab}>
      <TopBar
        tab={tab} onTab={showTab} isSample={timeline.isSample}
        onOpenAnother={() => { player.pause(); onOpenAnother(); }}
      />

      <aside className="sidebar">
        <PeriodPicker timeline={timeline} view={view} onPeriod={showPeriod} onDay={showDay} />
        {isEmpty ? <EmptyState timeline={timeline} view={view} onDay={(day) => showPeriod('', day)} /> : (
          <>
            <dl className="summary">
              <div><dt>Distance</dt><dd>{fmtDistance(stats.distance)}</dd></div>
              <div><dt>Travelling</dt><dd>{fmtDuration(stats.travelTime)}</dd></div>
              <div><dt>Visits</dt><dd>{stats.visitCount.toLocaleString()}</dd></div>
            </dl>
            <TimelineList view={view} player={player} selectedId={selectedId} onSelect={selectItem} onPlayDay={playDay} />
          </>
        )}
      </aside>

      <main className="stage">
        <MapPanel
          ref={map} hidden={tab !== 'map'} view={view} player={player} follow={follow}
          message={message} onMessage={setMessage} tileErrorText={TILE_ERROR}
        >
          {!isEmpty && (
            <PlayerDock view={view} player={player} scope={scope} onScope={chooseScope} follow={follow} onFollow={setFollow} />
          )}
        </MapPanel>
        {tab === 'insights' && (
          <Insights timeline={timeline} view={view} onDay={showDay} onItem={selectItem} onBucket={showBucket} />
        )}
      </main>
    </div>
  );
}
