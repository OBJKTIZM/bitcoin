import { defineConfig } from 'vite';

// Relative base so the build works from any sub-path (GitHub Pages project
// sites, Cloudflare Pages, Netlify, or opened from a plain file server).
// The data lives one level up in ../data (shared by every app in this repo),
// so the dev server is allowed to read the parent folder.
export default defineConfig({
  base: './',
  server: { fs: { allow: ['..'] } },
  build: { target: 'es2020', outDir: 'dist', assetsInlineLimit: 0 },
});
