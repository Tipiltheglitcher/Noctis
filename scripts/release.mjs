/**
 * Prépare une version de Noctis. N'envoie jamais rien sur GitHub.
 *
 *   node scripts/release.mjs version 1.4.1
 *       Change le numéro de version partout.
 *
 *   node scripts/release.mjs
 *       Contrôle l'installeur et l'APK signé par GitHub (voir README), puis ouvre la page « nouvelle
 *       release » préremplie avec les notes de CHANGELOG.md. Il reste à y glisser les fichiers et à valider.
 *
 *   node scripts/release.mjs --keystore "C:\chemin\vers\cle.jks" [--alias nom]
 *       Même chose en signant ici l'APK compilé en local, si on possède la clé.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'Tipiltheglitcher/Noctis';
const APPS = ['PC', 'Mobile', 'Site-Web'];
/** Certificat des APK déjà publiés : Android refuse une mise à jour signée avec une autre clé. */
const OFFICIAL_CERTIFICATE = 'e966657b83ffc6a9a4fab123843f4de06b3db15f9eb134f01964cde10bfe7090';

const inRoot = (...parts) => path.join(ROOT, ...parts);
const versionOf = (app) => JSON.parse(fs.readFileSync(inRoot(app, 'package.json'), 'utf8')).version;

function fail(message) {
  console.error(`\n✖ ${message}`);
  process.exit(1);
}

function setVersion(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail('Indique une version du type 1.4.1.');
  for (const app of APPS) {
    const { status } = spawnSync(
      `npm version ${version} --no-git-tag-version --allow-same-version`,
      { cwd: inRoot(app), shell: true, stdio: ['ignore', 'ignore', 'inherit'] }
    );
    if (status !== 0) fail(`Version non modifiée dans ${app}.`);
  }
  console.log(`✔ Version ${version} partout. Pense à ajouter ses nouveautés dans CHANGELOG.md.`);
}

/* ---------------- Signature de l'APK ---------------- */

function findApksigner() {
  const sdk = [
    process.env.ANDROID_HOME,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].find((dir) => dir && fs.existsSync(path.join(dir, 'build-tools')));
  const jars = sdk
    ? fs
        .readdirSync(path.join(sdk, 'build-tools'))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
        .map((dir) => path.join(sdk, 'build-tools', dir, 'lib', 'apksigner.jar'))
    : [];
  return jars.find((jar) => fs.existsSync(jar)) ?? fail('SDK Android introuvable (apksigner).');
}

function apksigner(args, stdio) {
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  return spawnSync(java, ['-jar', findApksigner(), ...args], { stdio, encoding: 'utf8' });
}

function signApk(keystore, alias, unsigned, signed) {
  if (!fs.existsSync(keystore)) fail(`Clé introuvable : ${keystore}`);
  if (!fs.existsSync(unsigned)) fail(`APK à signer introuvable : ${unsigned}\n  (npm run build:apk, dans Mobile/)`);
  // Nom provisoire tant que la clé n'est pas vérifiée : un APK mal signé ne doit jamais avoir l'air prêt
  const candidate = `${signed}.tmp`;
  const { status } = apksigner(
    ['sign', '--ks', keystore, ...(alias ? ['--ks-key-alias', alias] : []), '--v4-signing-enabled', 'false', '--out', candidate, unsigned],
    'inherit'
  );
  if (status !== 0) fail("L'APK n'a pas été signé (mot de passe incorrect ?).");
  const problem = signatureProblem(candidate);
  if (problem) {
    fs.rmSync(candidate, { force: true });
    fail(problem);
  }
  fs.renameSync(candidate, signed);
}

function signatureProblem(apk) {
  const { status, stdout } = apksigner(['verify', '--print-certs', apk], 'pipe');
  if (status !== 0) return `Signature invalide : ${apk}`;
  const found = stdout.match(/certificate SHA-256 digest: ([0-9a-f]{64})/)?.[1];
  if (found === OFFICIAL_CERTIFICATE) return null;
  return `Cet APK n'est pas signé avec la clé de Noctis : les téléphones refuseraient la mise à jour.\n  attendu ${OFFICIAL_CERTIFICATE}\n  trouvé  ${found}`;
}

/* ---------------- Page de release ---------------- */

function releaseNotes(version) {
  const changelog = fs.readFileSync(inRoot('CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
  const section = changelog.split(/^## /m).find((part) => part.split('\n', 1)[0].trim() === version);
  if (!section) fail(`CHANGELOG.md n'a pas de partie « ## ${version} ».`);
  return section.slice(section.indexOf('\n')).trim();
}

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Passe par une page locale : Windows tronque les longues adresses ouvertes directement. */
function openInBrowser(url) {
  const page = path.join(os.tmpdir(), 'noctis-release.html');
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><script>location.replace(${JSON.stringify(url).replace(/</g, '\\u003c')})</script>`);
  const [command, ...args] =
    process.platform === 'win32' ? ['explorer.exe', page] : [process.platform === 'darwin' ? 'open' : 'xdg-open', page];
  spawnSync(command, args, { stdio: 'ignore' });
}

function prepareRelease({ keystore, alias, open }) {
  const version = versionOf('PC');
  if (APPS.some((app) => versionOf(app) !== version)) {
    fail(`Versions différentes : ${APPS.map((app) => `${app} ${versionOf(app)}`).join(', ')}.`);
  }
  const exe = inRoot('PC', 'release', `Noctis-${version}-Setup.exe`);
  const apk = inRoot('Mobile', 'release', `Noctis-${version}.apk`);
  const unsigned = inRoot('Mobile', 'release', `Noctis-${version}-unsigned.apk`);
  if (keystore) signApk(path.resolve(keystore), alias, unsigned, apk);

  if (!fs.existsSync(exe)) fail(`Installeur introuvable : ${exe}\n  (npm run dist, dans PC/)`);
  const files = [exe];
  if (fs.existsSync(apk)) {
    const problem = signatureProblem(apk);
    if (problem) fail(problem);
    console.log('✔ APK signé avec la clé officielle de Noctis');
    files.push(apk);
  } else {
    console.warn("⚠ Pas d'APK signé dans Mobile/release : c'est GitHub qui le signe (voir README, « Publier une version »).");
  }

  const hashes = files.map((file) => `- ${path.basename(file)} : \`${sha256(file)}\``);
  const url = `https://github.com/${REPO}/releases/new?${new URLSearchParams({
    tag: `v${version}`,
    target: 'main',
    title: `Noctis v${version}`,
    body: `## Nouveautés & corrections — Noctis v${version}\n\n${releaseNotes(version)}\n\n### Empreintes SHA-256\n${hashes.join('\n')}\n`,
  })}`;
  console.log(`\nFichiers à glisser dans la release :\n${files.map((f) => `  ${f}`).join('\n')}`);
  console.log(`\n${hashes.join('\n')}\n\nPage préremplie (rien n'est publié tant que tu ne valides pas) :\n${url}\n`);
  if (open) openInBrowser(url);
}

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
if (args[0] === 'version') setVersion(args[1]);
else prepareRelease({ keystore: option('--keystore'), alias: option('--alias'), open: !args.includes('--no-open') });
