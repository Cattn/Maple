# Maple benchmarks

Three independent suites. Run from the repository root with Node 22.13+ and Chrome, Edge or Chromium installed. If dependencies are missing, run `npm ci --include=dev` and `npm --prefix api ci --include=dev`.

| Suite | Command | Covers | Baseline |
| --- | --- | --- | --- |
| Network | `node benchmarks/run-dev.mjs` | Sockets, reconnecting, PeerJS transfers | `baseline.json` |
| App | `node benchmarks/run-app.mjs` | Startup, pages, search, playback, queue, import, delete, bundle size | `baseline-app-desktop.json`, `baseline-app-mobile.json`, `baseline-app-desktop-5000.json` (3 runs) |
| API | `node benchmarks/run-api.mjs` | Endpoints, load, playback updates, remote control, mass reconnects | `baseline-api.json` |

Every suite uses free ports, a disposable guest account and temporary storage, then cleans up. No credentials, music files or running dev servers are needed. All accept `--tests a,b`, `--runs N` and `--out path`, exit nonzero on failure, and write `summary.<metric>.p50` and `p95` plus raw `samples`.

To compare a change, run the same command before and after with different `--out` paths, on an otherwise idle machine. Never run suites in parallel when comparing timings. Leave the baseline files unchanged unless asked to refresh them.

## App suite

```sh
node benchmarks/run-app.mjs --tests startup,playback
node benchmarks/run-app.mjs --profile mobile
```

It builds an isolated production copy (about 30 seconds), seeds a synthetic library with real-sized covers, and drives the real UI in a headless browser. A full run takes several minutes, so pass `--tests` while iterating.

| Option | Default | Meaning |
| --- | --- | --- |
| `--profile` | `desktop` | `mobile` uses a phone viewport with a 4x CPU slowdown |
| `--tracks` | `1000` | Library size, minimum 500. Try 5000 to see how a cost scales |
| `--runs`, `--warmup` | `5`, `1` | Measured and discarded rounds |
| `--build` | none | Folder to keep the build in and reuse. Delete the folder after changing code, or results describe the old code |
| `--out` | `benchmarks/results-app-<profile>-<tracks>.json` | Report path |

| Test | Metrics |
| --- | --- |
| bundle | bundleJsKB, bundleJsBrotliKB, bundleCssBrotliKB, precacheFiles, precacheKB (downloaded by the service worker on install) |
| startup | cold and warm: PaintMs (first paint), LibraryMs (full count loaded and visible area painted), BlockingMs (long-task time over 50 ms), TransferKB. Also coldArtworkMs, coldRequests, profileTransferKB (`/get/me`), libraryHeapMB, libraryNodes |
| navigate | openTracksMs, openAlbumsMs, openArtistsMs, reopenTracksMs |
| search | searchTypeMs, searchClearMs, sortMs |
| scroll | scrollFrameP95Ms, scrollSlowFramesPct (over 25 ms), scrollArtworkMs (jump until visible covers load) |
| playback | playMs, nextMs, playBlockingMs, bareAudioMs (browser floor without Maple), playingBusyPct, playingScriptPct, pausedBusyPct (main-thread share) |
| queue | openQueueMs, queueBlockingMs, advanceQueueMs |
| playlist | openPlaylistMs (500 tracks), openPickerMs |
| wrapped | openWrappedMs (includes a deliberate 1,600 ms intro), wrappedBlockingMs |
| import | importTrackMs, importBlockingMs (24 files of about 3 MB) |
| delete | deleteAlbumMs (10 tracks) |

Interaction times run from the input event until the result is painted. The service worker and Google Fonts are disabled for repeatability, so warm loads use the HTTP cache. Transfer sizes include a deliberately large 1 MB profile photo.

## API suite

| Test | Metrics |
| --- | --- |
| login | loginMs, dominated by deliberate password hashing |
| http | Ms and KB for session, me (`/get/me`), meHash (`/get/me?pfp=hash`), friends, requests, photo |
| load | LoadRps and LoadP95Ms with 32 concurrent clients for session, me, meHash, friends |
| playback | playbackStartMs, playbackFanoutMs (until 20 online friends receive it) |
| connect | remoteStateMs, remoteStateKB, remoteCommandMs |
| reconnect | reconnect100Ms (100 sockets at once, as after a server restart) |

Defaults: `--runs 100 --friends 100 --users 400 --photo-kb 1024`. `--users` sets the database size, which matters: some queries slow down once the file outgrows SQLite's 64 MB memory map.

## Network suite

`node benchmarks/run-dev.mjs` runs the full suite headlessly against a disposable guest API and Vite.

### Run specific tests

Pass `--tests` with one or more comma-separated names. The default is `all`.

```sh
node benchmarks/run-dev.mjs --tests transfer
node benchmarks/run-dev.mjs --tests connect,reconnect
```

| Test | Metrics |
| --- | --- |
| html | htmlMs |
| connect | connectMs |
| reconnect | reconnectMs, syncMs, restoredMs |
| manifest | manifestMs |
| transfer | offerMs, signalingMs, channelMs, firstChunkMs, payloadMs, MiBps, Mbps, totalMs |

Required setup runs automatically but isn't reported. The idle delay applies only to `reconnect`. The report lists its selection in `tests` and contains only those metrics. Use the same `--tests` value for before and after runs. A partial run overwrites the default report, so pass `--out` to keep a full one.

### Parallel agents

Every agent can run the same command above. The API starts looking at 3100 and Vite at 5174. Each skips busy ports automatically.

Read the path printed after `Saved`. The default pair writes `benchmarks/results.json`. Other pairs write `benchmarks/results-<api>-<frontend>.json`. Later runs can reuse ports, so give each agent a unique `--out` path to retain reports. Run timing comparisons sequentially because concurrent runs compete for CPU and bandwidth.

### Agent workflow

1. For a smoke test, append `--runs 1 --warmup 0 --idle-ms 0`. For comparisons, keep the defaults of 1 warmup run, 5 measured runs, 5 seconds idle, 1,000 tracks and an 8 MiB synthetic file. Pass `--warmup 0` to include cold first-run work in the summary.
2. **Check the exit code first.** On success, read the printed report path (default `benchmarks/results.json`). A failed run can leave an older report there. Use `--out benchmarks/before.json` and `--out benchmarks/after.json` to retain separate runs. Leave `benchmarks/baseline.json` unchanged unless asked to refresh it.
3. Compare `summary.<metric>.p50` and `p95` under the same conditions. Report the sample count, before/after values and outliers from `samples`. With five runs p95 is the maximum. Cold dev-server HTML time from the first warmup iteration is reported separately as `coldHtmlMs`.

| Metric | Meaning |
| --- | --- |
| Mbps, MiBps | Verified PeerJS payload throughput, higher is better |
| payloadMs, totalMs | Payload through checksum verification, and full offer through completion |
| offerMs, signalingMs, channelMs, firstChunkMs | Cumulative time from offer to acceptance, signaling ready, channel open and first bytes |
| connectMs, reconnectMs | Initial socket connection and explicit reconnection after idle |
| restoredMs, syncMs | Reconnect through registration and remote track verification, and sync alone |
| htmlMs, manifestMs | Frontend HTML fetch and remote track list load |

Lower times are better. Two peers share one browser page on localhost. This excludes disk imports, UI rendering, mobile OS suspension and automatic retry delays.

The original baseline used a visible browser. Collect a fresh headless run before editing code so browser differences don't look like performance changes.

### Troubleshooting

- Set `MAPLE_BENCH_BROWSER` to the browser executable path if detection fails. For browser errors, append `--manual` and open the printed URL in a fresh private window. Keep it foregrounded.
- Optional `--api-port` and `--frontend-port` flags override `MAPLE_BENCH_API_PORT` and `MAPLE_BENCH_FRONTEND_PORT`. A busy pinned port fails the run.
- Allow up to 2 minutes plus 60 seconds and the idle delay per run. Ctrl+C cancels. The separate `run.mjs` probe skips WebRTC.

