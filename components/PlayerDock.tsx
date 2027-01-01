'use client';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { memo, useMemo, useState, type CSSProperties } from 'react';
import { journeyName, placeName } from '@/lib/parser';
import { usePlayer, type Clip, type Frame, type Player } from '@/lib/player';
import { listedDay, type View } from '@/lib/stats';
import type { Item, Journey } from '@/lib/types';
import { dayKey, fmtDay, fmtDistance, fmtShortDay, fmtTime, plural } from '@/lib/utils';

const SPEEDS = [0.5, 1, 2, 4, 8, 16];
const MAX_LISTED_JOURNEYS = 200;
const MAX_CHAPTERS = 60; // more would be thinner than a pixel or two

/** What clicking an item should cue: that journey, or everything. */
export const scopeOf = (item: Item) =>
  (item.kind === 'journey' && item.quality !== 'none' ? 'item:' + item.id : 'all');

/* "≈" marks a time between two recorded moments. */
function describeFrame({ item, position, time }: Frame) {
  return {
    clock: (position.exact ? '' : '≈ ') + fmtTime(time),
    day: fmtDay(dayKey(time)),
    what: item.kind === 'visit' ? placeName(item)
      : journeyName(item) + (item.quality === 'approx' ? ', approximate route' : ''),
  };
}

type Props = {
  view: View;
  player: Player;
  scope: string;
  onScope: (scope: string) => void;
  follow: boolean;
  onFollow: (on: boolean) => void;
};

export default function PlayerDock({ view, player, scope, onScope, follow, onFollow }: Props) {
  const [speed, setSpeed] = useState(1);
  const status = usePlayer(player, (s) => s.status);
  const clips = usePlayer(player, (s) => s.clips);
  const playing = status === 'playing';
  const disabled = !clips.length;
  const label = playing ? 'Pause' : status === 'paused' ? 'Resume' : 'Play';

  return (
    <div className="player" role="group" aria-label="Journey playback">
      <ProgressSlider player={player} clips={clips} />
      <div className="player-row">
        <div className="transport">
          <button id="play" type="button" className="play" aria-label={label} title={label} disabled={disabled} onClick={() => (playing ? player.pause() : player.play())}>
            {playing ? <Pause size={20} fill="currentColor" strokeWidth={0} /> : <Play size={20} fill="currentColor" strokeWidth={0} />}
          </button>
          <button id="restart" type="button" className="icon-button" aria-label="Restart" title="Restart" disabled={status === 'idle'} onClick={() => player.restart()}>
            <RotateCcw size={18} />
          </button>
        </div>
        <NowPlaying player={player} clips={clips} />
        <div className="player-options">
          <ScopeSelect view={view} scope={scope} onScope={onScope} />
          <select
            id="speed" aria-label="Playback speed" value={speed}
            onChange={(e) => {
              const next = Number(e.target.value);
              setSpeed(next);
              player.setSpeed(next);
            }}
          >
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
          <label className="switch">
            <input type="checkbox" role="switch" checked={follow} onChange={(e) => onFollow(e.target.checked)} />
            <span>Follow</span>
          </label>
        </div>
      </div>
    </div>
  );
}

function NowPlaying({ player, clips }: { player: Player; clips: Clip[] }) {
  const frame = usePlayer(player, (s) => s.frame);
  if (!frame) {
    const journeys = clips.filter((c) => c.item.kind === 'journey').length;
    return (
      <div className="now" id="clock">
        <strong>Ready to play</strong>
        <span>{plural(journeys, 'journey')}, {plural(clips.length - journeys, 'visit')}</span>
      </div>
    );
  }
  const { clock, day, what } = describeFrame(frame);
  return (
    <div className="now" id="clock">
      <strong>{clock}</strong>
      <span>{what}</span>
      <span className="now-day">{day}</span>
    </div>
  );
}

/* The track doubles as an overview: filled blocks are journeys, thin lines are
 * visits. On its own because it re-renders on every playback frame. */
function ProgressSlider({ player, clips }: { player: Player; clips: Clip[] }) {
  const frame = usePlayer(player, (s) => s.frame);
  const progress = frame?.progress ?? 0;
  const text = frame && describeFrame(frame);
  return (
    <div className="progress" style={{ '--played': progress } as CSSProperties}>
      <Chapters clips={clips} />
      <div className="played"><Chapters clips={clips} /></div>
      <input
        id="progress" type="range" min={0} max={1000} value={Math.round(progress * 1000)} disabled={!clips.length}
        aria-label="Playback position" aria-valuetext={text ? `${text.day}, ${text.clock}, ${text.what}` : undefined}
        onChange={(e) => player.seek(Number(e.target.value) / 1000)}
      />
    </div>
  );
}

const Chapters = memo(function Chapters({ clips }: { clips: Clip[] }) {
  return (
    <div className="chapters" aria-hidden="true">
      {clips.length <= MAX_CHAPTERS
        ? clips.map(({ item, seconds }) => <i key={item.id} className={item.kind} style={{ flexGrow: seconds }} />)
        : <i className="journey" />}
    </div>
  );
});

const ScopeSelect = memo(function ScopeSelect({ view, scope, onScope }: Pick<Props, 'view' | 'scope' | 'onScope'>) {
  const days = useMemo(() => [...new Set(view.items.map((i) => listedDay(i, view)))].sort(), [view]);
  const playable = useMemo(() => view.journeys.filter((j) => j.quality !== 'none'), [view]);
  // Long periods would make an endless menu: list only the journey that was clicked.
  const journeys = playable.length <= MAX_LISTED_JOURNEYS ? playable
    : playable.filter((j) => 'item:' + j.id === scope);

  const label = (j: Journey) => [
    (view.day ? '' : fmtShortDay(j.startDay) + ', ') + `${fmtTime(j.start)} ${journeyName(j)}`,
    j.distance ? fmtDistance(j.distance) : '',
  ].filter(Boolean).join(', ');

  return (
    <select id="scope" aria-label="What to play" value={scope} onChange={(e) => onScope(e.target.value)}>
      <option value="all">{view.from === view.to ? 'Whole day' : 'Whole period'}</option>
      {view.from !== view.to && days.length > 0 && (
        <optgroup label="One day">
          {days.map((d) => <option key={d} value={'day:' + d}>{fmtDay(d)}</option>)}
        </optgroup>
      )}
      {journeys.length > 0 && (
        <optgroup label="One journey">
          {journeys.map((j) => <option key={j.id} value={'item:' + j.id}>{label(j)}</option>)}
        </optgroup>
      )}
    </select>
  );
});
