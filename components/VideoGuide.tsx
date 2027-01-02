'use client';
/* A short YouTube guide to exporting a Timeline. YouTube is only contacted after a click,
 * so the thumbnail is drawn here instead of being loaded from there. */
import { useState } from 'react';

const VIDEO_ID = 'o2Kgle4A7Ro';
const TITLE = 'How to export your Timeline file';

export default function VideoGuide() {
  const [open, setOpen] = useState(false);

  if (open) {
    return (
      <section className="video-guide">
        <iframe
          ref={(frame) => frame?.focus()} title={TITLE}
          src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
        />
        <p className="video-caption">
          <strong>{TITLE}</strong>
          <span>
            By Tutorials With Nathan.{' '}
            <a href={`https://www.youtube.com/watch?v=${VIDEO_ID}`} target="_blank" rel="noopener noreferrer">Open on YouTube</a>
          </span>
        </p>
      </section>
    );
  }
  return (
    <section className="video-guide">
      <button type="button" onClick={() => setOpen(true)} aria-label={`Play video: ${TITLE}, for Android, 46 seconds, from YouTube`}>
        <span className="video-poster">
          <Poster />
          <svg className="video-play" viewBox="0 0 68 48" aria-hidden="true">
            <rect width="68" height="48" rx="13" /><path d="M27 14v20l18-10z" />
          </svg>
          <span className="video-length">0:46</span>
        </span>
        <span className="video-caption">
          <strong>{TITLE}</strong>
          <span>Video guide for Android. Plays from YouTube.</span>
        </span>
      </button>
    </section>
  );
}

/* A phone on the Timeline settings page, with the export row picked out. */
function Poster() {
  return (
    <svg viewBox="0 0 640 360" aria-hidden="true">
      <defs>
        <linearGradient id="poster-sky" x2="1" y2="1"><stop stopColor="#1d5f9c" /><stop offset="1" stopColor="#0d2338" /></linearGradient>
      </defs>
      <rect width="640" height="360" fill="url(#poster-sky)" />
      <g fill="none" stroke="#fff" strokeOpacity=".09" strokeWidth="10">
        <path d="M-10 90 250 40 420 130 660 60M-10 290 180 230 330 300 660 220M130-10 180 230 120 370M420-10 420 130 330 300 360 370" />
      </g>
      <path d="M40 318C120 318 110 262 190 268s90 52 170 30" fill="none" stroke="#7cc0ff" strokeWidth="7" strokeLinecap="round" />
      <circle cx="40" cy="318" r="10" fill="#fff" />
      <text x="36" y="92" className="poster-title">Export your</text>
      <text x="36" y="142" className="poster-title">Timeline</text>

      <g transform="rotate(5 500 200)">
        <rect x="410" y="34" width="186" height="380" rx="26" fill="#0b0d0f" stroke="#55616c" strokeWidth="4" />
        <text x="430" y="84" className="poster-head">Timeline</text>
        {[106, 150, 250, 294].map((y) => (
          <g key={y}>
            <circle cx="442" cy={y + 14} r="11" fill="#39424a" />
            <rect x="464" y={y + 3} width="104" height="8" rx="4" fill="#59646e" />
            <rect x="464" y={y + 18} width="68" height="6" rx="3" fill="#39424a" />
          </g>
        ))}
        <rect x="402" y="188" width="204" height="48" rx="12" fill="#2f9bff" />
        <path d="M428 222h20M438 200v14m-6-6 6 6 6-6" fill="none" stroke="#04121f" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
        <text x="462" y="218" className="poster-row">Export data</text>
      </g>
    </svg>
  );
}
