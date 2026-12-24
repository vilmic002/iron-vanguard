import { defineConfig, type Plugin } from 'vite';

/** Name the recordings, fonts and pictures in the page: the service worker stores what the page refers to, so the game has them offline. */
const recordings: Plugin = {
  name: 'recordings',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, { bundle }) => Object.keys(bundle ?? {}).filter((f) => /\.(pack|mp3|woff2|jpg)$/.test(f)).map((f) => ({ tag: 'link', attrs: { rel: 'prefetch', href: `./${f}` }, injectTo: 'head' as const })),
  },
};

// The site is rebuilt whenever a test version changes; dating it by its commit keeps the published game's files the same.
const built = process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : new Date();

// Relative base: the same build works on GitHub Pages and inside a native web view.
export default defineConfig({
  base: './',
  define: { __VERSION__: '"4.0"', __BRANCH__: JSON.stringify(process.env.PREVIEW_BRANCH ?? ''), __BUILT__: JSON.stringify(built.toISOString()) },
  assetsInclude: ['**/*.pack'],
  plugins: [recordings],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
