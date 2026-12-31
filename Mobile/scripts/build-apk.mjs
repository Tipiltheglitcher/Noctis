/**
 * Compile l'APK de release dans Mobile/release/.
 * Signé seulement si NOCTIS_KEYSTORE_PATH, _KEYSTORE_PASS, _KEY_ALIAS et _KEY_PASS sont définis (c'est le
 * cas sur GitHub). Sinon le fichier se termine par « -unsigned » : il vérifie que tout compile, mais aucun
 * téléphone ne peut l'installer.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOBILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUTS = path.join(MOBILE, 'android', 'app', 'build', 'outputs', 'apk', 'release');
const { version } = JSON.parse(fs.readFileSync(path.join(MOBILE, 'package.json'), 'utf8'));

const windowsSdk = path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const env = { ...process.env };
if (!env.ANDROID_HOME && fs.existsSync(windowsSdk)) env.ANDROID_HOME = windowsSdk;

function run(command, cwd) {
  const { status } = spawnSync(command, { cwd, env, shell: true, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

const built = { 'app-release.apk': `Noctis-${version}.apk`, 'app-release-unsigned.apk': `Noctis-${version}-unsigned.apk` };
for (const name of Object.keys(built)) fs.rmSync(path.join(OUTPUTS, name), { force: true });

run('npm run cap:sync', MOBILE);
run(process.platform === 'win32' ? '.\\gradlew.bat assembleRelease' : './gradlew assembleRelease', path.join(MOBILE, 'android'));

fs.mkdirSync(path.join(MOBILE, 'release'), { recursive: true });
for (const [name, target] of Object.entries(built)) {
  const source = path.join(OUTPUTS, name);
  if (!fs.existsSync(source)) continue;
  fs.copyFileSync(source, path.join(MOBILE, 'release', target));
  console.log(`\n✔ Mobile/release/${target}`);
}
