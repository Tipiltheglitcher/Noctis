# Noctis

Client scolaire open-source, rapide et en noir absolu pour **PRONOTE**, disponible sur **Web** (PC, Mac, iPhone, Android), **Windows** et **Android**.

- **Noctis Web** : https://tipiltheglitcher.github.io/Noctis/
- **Téléchargement Windows & Android** : https://tipiltheglitcher.github.io/Noctis/download.html
- **Toutes les releases (`.exe` & `.apk`)** : https://github.com/Tipiltheglitcher/Noctis/releases
- **Mentions légales & Confidentialité** : https://tipiltheglitcher.github.io/Noctis/legal.html

## Fonctionnalités

- **Connexion universelle** : recherche d'établissement sur l'annuaire officiel de l'Éducation nationale, connexion **ENT intégrée** (sur Windows & Android), **QR Code PRONOTE** et identifiants directs.
- **Emploi du temps moderne** : cours en cours mis en valeur avec barre de progression, cours passés grisés, pause déjeuner identifiée et passage automatique au jour suivant une fois les cours terminés.
- **Devoirs, Notes & Simulateur** : suivi des devoirs, moyennes par matière et simulateur de futures notes en direct.
- **Infos, Sondages, Discussions & Cantine** : compatible PRONOTE 2026, affichage séparé Midi / Soir (Internat) et indicateur de Droit à la déconnexion.
- **Mode hors ligne (PC & Android)** : consultation des dernières données sans connexion et resynchronisation automatique au retour du réseau.
- **Studio de personnalisation** : couleurs personnalisées (HEX / sélecteur libre), 5 fonds sombres, formes, style de cartes, densité et disposition sur mesure.

## Structure du dépôt

- `PC/` : application Windows (Electron + React + TypeScript), et le code commun aux trois versions :
  - `PC/shared/` : cœur PRONOTE (connexion, session, cache hors ligne, données), testé par `npm test`
  - `PC/src/hooks/` et `PC/src/utils/` : synchronisation et logique de l'interface
- `Mobile/` : application Android (Capacitor + React + TypeScript)
- `Site-Web/` : Noctis Web, portail de téléchargement, mentions légales et relais CORS sans état (`cloudflare-worker/worker.js`)

Corriger un bug dans `PC/shared/` ou `PC/src/hooks/` le corrige donc partout.

## Publier une version

```bash
node scripts/release.mjs version 1.4.1          # numéro de version partout, puis compléter CHANGELOG.md
cd PC && npm test && npm run dist               # PC/release/Noctis-1.4.1-Setup.exe
```

La clé de signature Android n'existe que dans les secrets GitHub : c'est GitHub qui signe l'APK.

1. Envoyer le code sur `main` (met aussi à jour Noctis Web).
2. Lancer le workflow « Build Android APK (Artifact Only) » et déposer l'APK obtenu dans `Mobile/release/`.
3. `node scripts/release.mjs` contrôle les deux fichiers, signature comprise, puis ouvre la page « nouvelle release » de GitHub préremplie.

Un APK compilé en local (`npm run build:apk`) n'est pas signé : aucun téléphone n'accepte de l'installer.

## Confidentialité & Non-affiliation

Noctis est un projet indépendant open-source **non affilié à Index-Éducation (PRONOTE®)**. Aucun identifiant, mot de passe ou donnée scolaire n'est stocké sur un serveur distant.
