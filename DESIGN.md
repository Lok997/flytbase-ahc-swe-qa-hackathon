# Live Incident Response � Automated QA Suite Design Document

## 1. Overview & Objectives
This document outlines the architecture, design decisions, and validation results for the automated end-to-end (E2E) QA testing suite built for the Live Incident Response web application (BASE_URL=http://localhost:4010, API_URL=http://localhost:4000). The suite ensures functional correctness, real-time telemetry accuracy, multi-user synchronization, and resilience against regressions inside a reproducible containerized environment.

## 2. Test Environment & Docker Architecture
- Container Image: mcr.microsoft.com/playwright:v1.66.1-noble
- Networking: --network host to reach local backend (:4000) and frontend (:4010)
- Entrypoint: npm run qa:live (executes node qa-tests/run.mjs)
- Artifacts: qa-tests/report.json and qa-tests/report.html with failure screenshots.

## 3. Test Suite Coverage (L1 - L3)
- [L1] Start and double-join participant (guards against BUG_DOUBLE_JOIN)
- [L2] Drone video source follows selected drone
- [L2] Dropped telemetry changes freshness away from Live (18s polling)
- [L3] Real-time marker sync across two users
- [L3] Incident history has ordered key audit events

## 4. Defect Detection & Bug Injection Validation
Supports --enable-bug=BUG_DOUBLE_JOIN and --enable-bug=BUG_ALWAYS_LIVE_TELEMETRY flags to verify tests catch real regressions.

## 5. Known Challenges & Future Improvements
- Handle transient headless flakiness on device-row-drone-2.
- Deterministic cleanup of active incidents before test reruns.
- Ready for CI/CD integration via GitHub Actions.
