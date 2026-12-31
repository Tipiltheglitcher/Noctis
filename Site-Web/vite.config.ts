import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import { pawnotePatchPlugin } from '../PC/shared/pawnote-patch.mjs';
import { sharedDependencyAliases } from '../PC/shared/vite-shared.mjs';
import { RELAY_URL } from './src/config';

const { version } = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')
) as { version: string };

/** Seconde barrière si un message piégé passait le nettoyage HTML : aucun script ni envoi vers l'extérieur. */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  `connect-src 'self' ${RELAY_URL} https://data.education.gouv.fr https://api-adresse.data.gouv.fr`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const contentSecurityPolicy: Plugin = {
  name: 'noctis-web-csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
      injectTo: 'head-prepend',
    },
  ],
};

export default defineConfig({
  plugins: [react(), pawnotePatchPlugin(), contentSecurityPolicy],
  base: './',
  define: {
    __NOCTIS_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      // L'interface est celle du PC ; les fichiers propres au Web s'importent en chemins relatifs
      '@shared': path.resolve(__dirname, '../PC/shared'),
      '@': path.resolve(__dirname, '../PC/src'),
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
