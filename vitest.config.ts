import { defineConfig } from 'vitest/config';

const include = ['src/**/*.spec.ts', 'rxjs/**/*.spec.ts', 'scripts/**/*.spec.ts'];

export default defineConfig({
  test: {
    // Two projects, because the peer range admits both worlds: an application on
    // zone.js and one on zoneless change detection. The suite is the same; only
    // the environment differs.
    projects: [
      {
        // The Angular CLI downlevels async/await for a zone.js build, because zone.js cannot track a
        // native await; without the same here a timer armed after an await escapes the zone in tests only.
        esbuild: { target: 'es2016' },
        test: {
          name: 'zoned',
          environment: 'jsdom',
          globals: false,
          setupFiles: ['./src/test-setup.ts'],
          include,
        },
      },
      {
        test: {
          name: 'zoneless',
          environment: 'jsdom',
          globals: false,
          setupFiles: ['./src/test-setup.zoneless.ts'],
          include,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      // src/core is the vendored client, measured in the repository where it is
      // written; measuring it again here would report one gap in four places.
      include: ['src/**', 'rxjs/src/**'],
      exclude: [
        'src/core/**',
        'src/public-api.ts',
        'src/test-setup.ts',
        'src/test-setup.zoneless.ts',
        'src/**/*.spec.ts',
        'src/**/*.spec-helpers.ts',
        'rxjs/src/public-api.ts',
        'rxjs/**/*.spec.ts',
      ],
      reporter: ['text', 'lcov'],
      // Ratchets, not targets: they exist so a change cannot quietly lower what
      // is already proven. Raise them when the measured figure moves up.
      thresholds: { statements: 100, branches: 98, functions: 100, lines: 100 },
    },
  },
});
