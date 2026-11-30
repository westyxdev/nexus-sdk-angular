#!/usr/bin/env node
/**
 * Asserts that every bare import in the built bundles is declared in the built
 * manifest, and that the primary entry point pulls in no RxJS.
 *
 * ng-packagr's `allowedNonPeerDependencies` check reads declared dependencies,
 * not emitted imports, so an import of a package declared nowhere resolves for a
 * consumer only as long as some other dependency happens to bring it.
 *
 * Run against `dist/`, which is what a consumer installs.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bareImports } from './import-scan.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

if (!existsSync(dist)) {
  console.error('dist/ is missing - run `npm run build` first.');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8'));
const declared = new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.peerDependencies ?? {}),
]);

const bundles = readdirSync(join(dist, 'fesm2022')).filter((f) => f.endsWith('.mjs'));
const failures = [];

for (const file of bundles) {
  const source = readFileSync(join(dist, 'fesm2022', file), 'utf8');
  const imports = bareImports(source);

  for (const name of imports) {
    if (!declared.has(name)) failures.push(`${file} imports "${name}", declared in neither`);
  }

  const isPrimary = file === 'westyx-nexus-sdk-angular.mjs';
  if (isPrimary && imports.has('rxjs')) {
    failures.push(
      `${file} imports "rxjs". The RxJS-shaped API lives in the "/rxjs" entry point so that a ` +
        'consumer who never imports it does not ship RxJS.',
    );
  }

  console.log(`${file}: ${[...imports].sort().join(', ') || '(no bare imports)'}`);
}

if (failures.length > 0) {
  console.error(`\n${failures.join('\n')}`);
  process.exit(1);
}

console.log('\nEvery bare import is declared, and the primary entry point is RxJS-free.');
