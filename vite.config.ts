import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// Gera um único arquivo HTML (JS, CSS e o SQLite em WebAssembly embutidos),
// que abre direto do disco ou do pendrive, sem servidor e sem internet.
export default defineConfig({
  base: './',
  define: { __VERSAO_APP__: JSON.stringify(version) },
  plugins: [react(), viteSingleFile()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 5000,
    outDir: 'dist',
  },
});
