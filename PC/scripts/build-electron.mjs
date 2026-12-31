import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchPawnoteSource } from '../shared/pawnote-patch.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Applique à pawnote-lts les correctifs communs aux trois applications. */
export const pawnotePatch = {
  name: 'noctis-pawnote-patch',
  setup(build) {
    build.onLoad(
      { filter: /[\\/]@blockshub[\\/]pawnote-lts[\\/]dist[\\/]index\.(mjs|js)$/ },
      async ({ path: file }) => ({
        contents: patchPawnoteSource(await fs.promises.readFile(file, 'utf8')),
        loader: 'js',
      })
    );
  },
};

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  minifySyntax: true,
  minifyWhitespace: true,
  legalComments: 'eof',
  external: ['electron'],
  // La version ESM de pawnote est celle que visent les correctifs
  mainFields: ['module', 'main'],
  conditions: ['import', 'node'],
};

const entries = {
  main: 'electron/main.ts',
  preload: 'electron/preload.ts',
  'ent-preload': 'electron/ent-preload.ts',
};

export async function buildElectron(outdir = path.join(rootDir, 'dist-electron')) {
  await Promise.all(
    Object.entries(entries).map(([name, entry]) =>
      esbuild.build({
        ...common,
        entryPoints: [path.join(rootDir, entry)],
        outfile: path.join(outdir, `${name}.cjs`),
        plugins: [pawnotePatch],
      })
    )
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildElectron();
  console.log('[build-electron] main.cjs, preload.cjs, ent-preload.cjs (correctifs PRONOTE appliqués)');
}
