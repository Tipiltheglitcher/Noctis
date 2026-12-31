/**
 * `npm test` : compile les tests avec esbuild puis les lance avec le testeur intégré à Node.
 * La bibliothèque PRONOTE est remplacée par `tests/fake-pawnote.ts` : aucun accès réseau.
 */
import * as esbuild from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = path.join(rootDir, 'tests');
const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'noctis-tests-'));

try {
  await esbuild.build({
    entryPoints: fs
      .readdirSync(testsDir)
      .filter((f) => /\.test\.tsx?$/.test(f))
      .map((f) => path.join(testsDir, f)),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    outdir,
    outExtension: { '.js': '.mjs' },
    alias: {
      '@blockshub/pawnote-lts': path.join(testsDir, 'fake-pawnote.ts'),
      '@shared': path.join(rootDir, 'shared'),
      '@': path.join(rootDir, 'src'),
    },
  });
  const files = fs.readdirSync(outdir).map((f) => path.join(outdir, f));
  process.exitCode = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1;
} finally {
  fs.rmSync(outdir, { recursive: true, force: true });
}
