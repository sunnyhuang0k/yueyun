# Yueyun-ng (月韵)

Perimenopause cycle tracker for the phone (Android) first, from one code
base that also runs in a browser and on the desktop.  Successor of the
desktop app `~/Projects/yueyun` (Python + pywebview + compiled React),
limited to two screens: **Today** and **Calendar** (records looking back,
forecast looking ahead, and a list view of the records).

## Architecture

- `src/` — Rust backend (axum).
  - `cycles.rs` — the cycle model (start date, optional end date), the
    records the user sees, and the store of the user's record file;
    every change is applied to a copy, validated whole, written
    atomically.
  - `replica.rs` / `version.rs` — the stored form, made for sync between
    devices: every cycle with a version vector + stamp, deletions kept as
    tombstones, merge (causal first, then newest wins; the losing version
    of concurrent edits kept as a local conflict note; two live cycles on
    the same day: the newest shown, the other hidden).  Conflict notes
    travel with the records.  Merge must stay
    commutative, idempotent and convergent (randomized test).
  - `device.rs` — this device's identity: an iroh secret key
    (`device.key` in the data directory); its public key names the
    device in versions.
  - `sync/` — sync with the paired devices (`peers.yaml`) over iroh,
    protocol `yueyun/sync/1`: one exchange = send our replica, the other
    merges and answers with the result, we merge.  Like Syncthing: no
    background service; while the app runs, every change is pushed to
    the peers at once, unreachable ones are retried with backoff, and the
    page reloads when `api/revision` changes.  Unpaired devices are
    refused.
  - `sync/pairing.rs` — pairing: a one-time code (QR / text, 10 min:
    address + token), protocol `yueyun/pair/1`, the inviting user
    accepts; then both list each other in `peers.yaml`.
  - `settings.rs` — this device's settings (`settings.yaml`, not
    synced): its name, custom relay servers (none: n0's public relays),
    and the date of the last successfully verified backup.
  - `app.rs` — the app on one device (identity, store, peers, settings,
    syncer, web server), shared by the CLI and `src-tauri`.
  - `stats.rs` / `forecast.rs` / `phase.rs` — cycle statistics,
    next-period and yearly predictions, current phase.  PORTED UNCHANGED
    from the desktop app's `app_compiled.js` (`calculateStats`,
    `predictNextPeriod`, `predictYearlyPeriods`, `calculateCurrentPhase`).
    "Today" always comes from the client (`?today=YYYY-MM-DD`).
  - `stage.rs` — the stage of the menopausal transition from the records
    (STRAW+10 bleeding criteria).  NOT in the desktop app (decision in
    `doc/admin.md`).
  - `desktop.rs` — backup/restore in the desktop app's unchanged
    `data.json` format; restore replaces the cycle records through the
    versioned store, so the change subsequently syncs.
  - `server/` — JSON API under `api/` + the embedded frontend
    (`rust-embed` of `frontend/dist`, SPA fallback); `cli/` — clap + kal-log.
- `data/phases.yaml` — general knowledge about the four cycle phases
  (hormones, symptoms, relief: shown as tips), zh + en + fr.  Embedded in the
  binary.  Knowledge, not user data.
- `frontend/` — Vite + Vue 3 + TypeScript, mobile-first.
- User records live in the data directory given by `--data-dir`
  (`dev-data/` in development, gitignored: health data).

## BLOCKING Rules

- **Parity with the desktop app.**  The algorithms must give exactly the
  desktop results for the same records and the same "today".  Any
  intended deviation is a decision recorded in `doc/admin.md` first.
- **The user's records are never in git** and never in test fixtures:
  tests use synthetic records.
- **No display text in code.**  Every interface string goes through
  `frontend/src/i18n.ts` (zh + en + fr).  Text inside data carries
  `{zh, en, fr}`.
- **Relative URLs only in the frontend** (`fetch('api/cycles')`).
- **Mobile-first.**  Base CSS targets a phone (touch targets ≥ 2.75rem,
  safe-area insets); wider screens are `min-width` media queries.
- Data files: YAML, dash-cased keys, `deny_unknown_fields`.
- Unknown `api/*` paths answer 404, never the SPA page.

## Build / Test

```sh
source ~/.cargo/env
cargo fmt && cargo clippy --all-targets --all-features && cargo test
(cd frontend && source ~/.nvm/nvm.sh && nvm use && npm test && npm run typecheck && npm run build)
cargo build --release
bin/android --release --no-install  # one APK: arm64-v8a + armeabi-v7a
bin/android --aab                   # one Play bundle: both ARM ABIs
```

## Platforms

Web first; Android 9+ (64-bit and 32-bit ARM in one release) by wrapping
this same server + frontend
with Tauri 2, never a second code base.  `src-tauri/` is a separate crate
depending on this one (the web build never needs Tauri): it serves the
app on a free loopback port and opens a window on it.  `src-tauri/gen/android`
is committed (edited `MainActivity.kt`, `themes.xml`, the adaptive launcher
icon: `cargo tauri icon` overwrites it, see `doc/admin.md`).  `bin/android`
builds the debug arm64 APK and installs it on the USB-connected phone;
release APKs and AABs contain both arm64-v8a and armeabi-v7a.
