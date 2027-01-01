import type { Timeline } from '@/lib/types';
import { baseName, plural } from '@/lib/utils';

export default function FileInfo({ timeline }: { timeline: Timeline }) {
  const { files, skipped, problems, visits, journeys } = timeline;
  const unnamed = visits.some((v) => !v.nested) && !visits.some((v) => v.name);
  const noTimeZone = [...visits, ...journeys].some((i) => i.start.off === null);
  return (
    <footer className="file-info">
      <p>
        Loaded {files.length === 1 ? baseName(files[0]) : plural(files.length, 'file')}. It stays in this
        tab’s memory and is gone when you close or reload the page.
      </p>
      {skipped > 0 && (
        <p>{plural(skipped, 'incomplete record was', 'incomplete records were')} left out because a time or location was missing.</p>
      )}
      {problems.length > 0 && (
        <p>{plural(problems.length, 'file')} could not be used: {problems.slice(0, 5).map(baseName).join(', ')}{problems.length > 5 && '…'}.</p>
      )}
      {unnamed && <p>This export format has no place names, only IDs and sometimes a Home or Work label, so other places show as unnamed.</p>}
      {noTimeZone && <p>Some times had no time zone, so they are shown in this computer’s time zone.</p>}
    </footer>
  );
}
