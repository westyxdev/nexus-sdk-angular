# Nexus Angular SDK

This is one of the Westyx Nexus SDKs - three browser SDKs (Angular, React, Vue) and eight backend SDKs (Go, .NET, Node.js, Python, Spring Boot, Kotlin, PHP, Rust) sharing one wire contract against the Nexus API. Two invariants apply everywhere: `is_public` was removed from the sync contract (2026-05-25) - this SDK's public (`wxp_`) key receives all configs and flags with no per-item visibility filter, and never a secret; and every release is **tag-driven** - a pushed `vX.Y.Z` git tag on a commit reachable from `origin/main` triggers the publish pipeline, a `main` commit alone releases nothing. This file covers only this repository's own identity, build, test and release commands.

## Identity
- Package: `@westyx-nexus/sdk-angular` (npmjs.com)
- Minimum: `@angular/core` and `@angular/common` peerDep `>=20.0.0`; `rxjs` is an **optional** peer, needed only by the `/rxjs` entry point. Node `>=20.19.0`.
- Two entry points: the primary one, and `@westyx-nexus/sdk-angular/rxjs` (built from `rxjs/`, `Observable`-shaped AB evaluation). The primary entry point must stay free of `rxjs` - `npm run verify:imports` asserts it on the built bundle.

## Build / test
- Build: `npm run build` (`ng-packagr` - output in `dist/`)
- Test: `npm test` (`vitest run`; both the zoned and the zoneless project)

## Release
Tag-driven. Push a semver tag `vX.Y.Z` on a commit reachable from `origin/main`; CI publishes `dist/` and `openfeature/` to npmjs.com (the publish guard refuses tags not on `origin/main`). The package version comes from the tag (`GITHUB_REF_NAME`); committing to `main` does not release. No tag = no release.

## Docs to update on release
- This repo's own README + CHANGELOG
- This SDK's page in the `public-documentation` repository's `sdks/angular` directory, sibling to this repo
