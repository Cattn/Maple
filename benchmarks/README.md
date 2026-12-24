# Maple network benchmarks

Run from the repository root with Node 22.13+ and Chrome, Edge or Chromium installed.
If dependencies are missing, run `npm ci --include=dev` and `npm --prefix api ci --include=dev`.

```sh
node benchmarks/run-dev.mjs
```

This runs the full suite headlessly. It starts a disposable guest API and Vite on available ports, then cleans up the browser profile, database, cache and servers. No credentials, music files or running dev servers are needed.

## Run specific tests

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

## Parallel agents

Every agent can run the same command above. The API starts looking at 3100 and Vite at 5174. Each skips busy ports automatically.

Read the path printed after `Saved`. The default pair writes `benchmarks/results.json`. Other pairs write `benchmarks/results-<api>-<frontend>.json`. Later runs can reuse ports, so give each agent a unique `--out` path to retain reports. Run timing comparisons sequentially because concurrent runs compete for CPU and bandwidth.

## Agent workflow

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

## Troubleshooting

- Set `MAPLE_BENCH_BROWSER` to the browser executable path if detection fails. For browser errors, append `--manual` and open the printed URL in a fresh private window. Keep it foregrounded.
- Optional `--api-port` and `--frontend-port` flags override `MAPLE_BENCH_API_PORT` and `MAPLE_BENCH_FRONTEND_PORT`. A busy pinned port fails the run.
- Allow up to 2 minutes plus 60 seconds and the idle delay per run. Ctrl+C cancels. The separate `run.mjs` probe skips WebRTC.

