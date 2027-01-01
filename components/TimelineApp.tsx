'use client';
/* Switches between the start screen and the dashboard. The loaded timeline is
 * held in this component's state only: reloading the page clears it. */
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { LoadError, loadTimeline } from '@/lib/loader';
import type { Timeline } from '@/lib/types';
import Welcome from './Welcome';

// Leaflet needs a browser, so the dashboard is never rendered on the server.
const Dashboard = dynamic(() => import('./Dashboard'), { ssr: false });

export default function TimelineApp() {
  const [loaded, setLoaded] = useState<{ id: number; timeline: Timeline } | null>(null);
  const [showWelcome, setShowWelcome] = useState(true);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<LoadError | null>(null);
  const [dragging, setDragging] = useState(false);
  const busy = useRef(false);

  async function openFiles(files: File[]) {
    if (!files.length || busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const timeline = await loadTimeline(files, setProgress);
      setLoaded((previous) => ({ id: (previous?.id ?? 0) + 1, timeline }));
      setShowWelcome(false);
      window.scrollTo(0, 0);
    } catch (caught) {
      if (!(caught instanceof LoadError)) console.error(caught);
      setError(caught instanceof LoadError ? caught : new LoadError(
        'Something went wrong while reading that file',
        'The file may use a layout this app does not expect, or be too large for the available memory.'));
      setShowWelcome(true);
    } finally {
      busy.current = false;
      setProgress('');
    }
  }

  // Files can be dropped anywhere on the page.
  const openFilesRef = useRef(openFiles);
  useEffect(() => { openFilesRef.current = openFiles; });
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => { e.preventDefault(); depth++; setDragging(true); };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDragging(false); };
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      depth = 0;
      setDragging(false);
      openFilesRef.current([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  return (
    <>
      {showWelcome && (
        <Welcome
          progress={progress} error={error} dragging={dragging} onFiles={openFiles}
          onBack={loaded ? () => setShowWelcome(false) : null}
        />
      )}
      {loaded && (
        // Kept mounted while hidden, so "Back to my timeline" restores everything.
        <Dashboard
          key={loaded.id} timeline={loaded.timeline} hidden={showWelcome}
          onOpenAnother={() => { setError(null); setShowWelcome(true); }}
        />
      )}
    </>
  );
}
