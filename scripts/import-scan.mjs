/** `@scope/name/deep` and `name/deep` both belong to the package, not to `deep`. */
export function packageOf(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

// `import ... from 'x'` / `export ... from 'x'`, a bare `import 'x'`, and a dynamic `import('x')`.
const PATTERNS = [
  /(?:^|[;\s])(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/gm,
  /(?:^|[;\s])import\s*['"]([^'"]+)['"]/gm,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gm,
];

/** The packages a bundle imports by bare specifier; relative and absolute paths are skipped. */
export function bareImports(source) {
  const found = new Set();
  for (const pattern of PATTERNS) {
    for (const [, specifier] of source.matchAll(pattern)) {
      if (specifier.startsWith('.') || specifier.startsWith('/')) continue;
      found.add(packageOf(specifier));
    }
  }
  return found;
}
