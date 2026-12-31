import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import { pawnotePatchPlugin } from '../PC/shared/pawnote-patch.mjs';
import { sharedDependencyAliases } from '../PC/shared/vite-shared.mjs';

const { version } = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')
) as { version: string };

export default defineConfig({
  plugins: [react(), pawnotePatchPlugin()],
  base: './',
  define: {
    __NOCTIS_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../PC/shared'),
      '@': path.resolve(__dirname, 'src'),
      ...sharedDependencyAliases(__dirname),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-icons': ['lucide-react'],
          'vendor-pronote': ['@blockshub/pawnote-lts'],
          'vendor-utils': ['dompurify'],
        },
      },
    },
  },
  server: { fs: { allow: ['..'] } },
});
