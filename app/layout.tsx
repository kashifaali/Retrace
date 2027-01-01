import type { Metadata } from 'next';
import localFont from 'next/font/local';
import 'leaflet/dist/leaflet.css';
import './globals.css';

// The font is served from this project, so no font service is contacted.
const hanken = localFont({
  src: './fonts/hanken-grotesk-latin-wght-normal.woff2',
  weight: '100 900', variable: '--font-hanken',
});

export const metadata: Metadata = {
  title: 'Retrace: your Timeline, on your computer',
  description: 'A private viewer for your Google Maps Timeline export.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={hanken.variable}>
      <body>{children}</body>
    </html>
  );
}
