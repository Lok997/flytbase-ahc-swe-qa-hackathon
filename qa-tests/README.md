# Live Incident QA tests

The Playwright suite exercises the running cockpit and backend. It does not branch on bug flags; assertions describe the expected healthy behavior.

1. Start the stack:

```bash
docker compose watch
```

2. Install Chromium once:

```bash
npx playwright install chromium
```

3. Run with every bug flag disabled:

```bash
npm run qa:live
# or
node qa-tests/run.mjs
```

Healthy runs should report `HEALTHY` in the console and produce `qa-tests/report.json`. Failure screenshots are written to `qa-tests/screenshots/`.

To reproduce one assignment bug without editing code:

```bash
node qa-tests/run.mjs --enable-bug=BUG_DOUBLE_JOIN
node qa-tests/run.mjs --enable-bug=BUG_STALE_VIDEO_LABEL
node qa-tests/run.mjs --enable-bug=BUG_ALWAYS_LIVE_TELEMETRY
node qa-tests/run.mjs --enable-bug=BUG_DROP_MARKER_SYNC
node qa-tests/run.mjs --enable-bug=BUG_MISSING_AUDIT_EVENT
```
