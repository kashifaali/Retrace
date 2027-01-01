'use client';
/* The moving road behind the start screen. It is streamed from Mixkit, so it follows
 * the map background setting: "Off" means no outside request at all. */
import { Pause, Play } from 'lucide-react';
import { useRef, useState, useSyncExternalStore } from 'react';
import { useBasemap } from '@/lib/basemap';
import { reducedMotion } from '@/lib/utils';

const CLIP = 'https://assets.mixkit.co/videos/52437/52437';
const noChanges = () => () => {};

export default function RoadVideo() {
  const [basemap] = useBasemap();
  // The saved setting is only known in the browser, so the server never renders the video.
  const inBrowser = useSyncExternalStore(noChanges, () => true, () => false);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  if (!inBrowser || failed || basemap === 'none') return null;

  const still = reducedMotion();
  const toggle = () => {
    if (playing) video.current?.pause();
    else video.current?.play().catch(() => {}); // the button keeps showing "play"
  };

  return (
    <>
      <div className="road-video" aria-hidden="true">
        <video
          ref={video} src={`${CLIP}-720.mp4`} poster={`${CLIP}-thumb-1080-0.jpg`}
          autoPlay={!still} preload={still ? 'none' : 'auto'} muted loop playsInline tabIndex={-1}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)}
        />
      </div>
      <button type="button" className="road-toggle" onClick={toggle} aria-label={playing ? 'Pause background video' : 'Play background video'}>
        {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
      </button>
    </>
  );
}
