# Instructions for Claude

## Version bump with every product change

Every change to the product (web, server, Android app, console client, or anything shipped in the npm package) ends
with one version bump for that piece of work: `npm run release -- <next>` (patch for fixes, minor for new features;
major only when asked). Then replace the "Fixes." it writes in two places: the version's section in `CHANGELOG.md`,
which is the GitHub Release's notes (what changed for users, admins and the apps, in some detail: the commits aren't
quoted), and `fastlane/metadata/android/en-US/changelogs/<code>.txt`, the app's short "What's new" (500 characters at
most). Changes to docs, tests, CI or tooling alone don't bump. Pushing the new version to master publishes the Release
once CI passes (docs/ANDROID.md §28.8), so keep a bump out of commits that change `.github/workflows/`.

## The Android app (`android/`)

The app was frozen from 2026-10-21 and unfrozen on 2026-10-23. It is in active development again: web features and
fixes that the app lacks should be ported, and server/API changes should keep the app working (update
`docs/ANDROID.md` and `android/PARITY.md` with the work).

## The console client (`cli/`)

A third client of the API (docs/CLI.md): server/API changes must keep it working too (its tests run against a real
server in CI's `cli` job). Its copy of the contract lives in `cli/internal/contract`; update it with the other two.
A change to `web/src/lib/emoji-names.ts` needs `go generate ./internal/emoji` in `cli/` (its test fails until then).
