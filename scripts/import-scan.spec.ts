import { describe, expect, it } from 'vitest';
import { bareImports } from './import-scan.mjs';

describe('bareImports', () => {
  it('finds static, side-effect and dynamic imports, and re-exports', () => {
    const source = [
      "import { a } from '@angular/core';",
      "export { b } from 'tslib';",
      "import 'rxjs';",
      "const m = await import('rxjs/operators');",
      "import('./local.mjs');",
      "import x from '../relative';",
    ].join('\n');

    expect([...bareImports(source)].sort()).toEqual(['@angular/core', 'rxjs', 'tslib']);
  });

  it('reads a minified side-effect import with no whitespace', () => {
    expect([...bareImports('import\'zone.js\';import("@scope/pkg/deep")')].sort()).toEqual([
      '@scope/pkg',
      'zone.js',
    ]);
  });
});
