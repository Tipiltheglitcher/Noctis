import path from 'node:path';

const SHARED_DEPENDENCIES = [
  '@blockshub/pawnote-lts',
  '@literate.ink/utilities',
  'dompurify',
  'jsqr',
  'lucide-react',
  'react',
  'react-dom',
];

/**
 * Mobile et Site-Web compilent du code situé dans PC/ : il doit utiliser les dépendances installées
 * dans leur propre dossier, seul installé par l'intégration continue.
 * @param {string} appDir
 * @returns {Record<string, string>}
 */
export function sharedDependencyAliases(appDir) {
  return Object.fromEntries(
    SHARED_DEPENDENCIES.map((name) => [name, path.resolve(appDir, 'node_modules', name)])
  );
}
