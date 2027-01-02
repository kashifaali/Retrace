import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV === 'development';

/* Privacy guard enforced by the browser. The page may only talk to this local
 * server, load map images from Esri or OpenStreetMap, and load the start screen video
 * from Mixkit; every other request is blocked. The export guide is a YouTube frame, which
 * only loads when it is clicked.
 * Next.js needs inline scripts to start, and eval plus a socket for hot reload
 * during development. */
const contentSecurityPolicy = [
  "default-src 'none'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://server.arcgisonline.com https://assets.mixkit.co",
  'media-src https://assets.mixkit.co',
  'frame-src https://www.youtube-nocookie.com',
  `connect-src 'self'${dev ? ' ws://localhost:* ws://127.0.0.1:*' : ''}`,
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  poweredByHeader: false,
  devIndicators: false, // the badge would cover the timeline
  turbopack: { root: __dirname },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        // OpenStreetMap requires a Referer. Only this page's origin is sent.
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      ],
    }];
  },
};

export default config;
