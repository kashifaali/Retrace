import { nearestDay, type View } from '@/lib/stats';
import type { Timeline } from '@/lib/types';
import { fmtDay, fmtMonth } from '@/lib/utils';

type Props = { timeline: Timeline; view: View; onDay: (day: string) => void };

export default function EmptyState({ timeline, view, onDay }: Props) {
  const jumps = [
    { label: 'Go to previous', day: nearestDay(timeline, view, -1) },
    { label: 'Go to next', day: nearestDay(timeline, view, 1) },
  ];
  return (
    <div className="empty">
      <h2>{view.day ? `Nothing recorded on ${fmtDay(view.day)}` : `Nothing recorded in ${fmtMonth(view.month)}`}</h2>
      <p>Your file has no visits or journeys here. Timeline may have been off, or the data was deleted.</p>
      <div className="empty-actions">
        {jumps.map(({ label, day }) => day && (
          <button key={label} type="button" className="button" onClick={() => onDay(day)}>{label}: {fmtDay(day)}</button>
        ))}
      </div>
    </div>
  );
}
