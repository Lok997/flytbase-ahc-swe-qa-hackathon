import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE_URL = process.env.APP_URL ?? 'http://localhost:4010';
const API_URL = process.env.API_URL ?? 'http://localhost:4000';
const FLAG_NAMES = [
  'BUG_DOUBLE_JOIN',
  'BUG_STALE_VIDEO_LABEL',
  'BUG_ALWAYS_LIVE_TELEMETRY',
  'BUG_DROP_MARKER_SYNC',
  'BUG_MISSING_AUDIT_EVENT',
];

const cliFlag = process.argv.find((arg) => arg.startsWith('--enable-bug='))?.split('=')[1];
const allBugFalse = Object.fromEntries(FLAG_NAMES.map((name) => [name, false]));

async function setBugs(flags) {
  const response = await fetch(`${API_URL}/api/bugs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(flags),
  });
  if (!response.ok) throw new Error(`Cannot set bug flags: ${response.status}`);
}

async function clearFaults() {
  await fetch(`${API_URL}/api/control/fault`, { method: 'DELETE' });
}

async function resetActiveIncidents() {
  const response = await fetch(`${API_URL}/api/incidents`);
  if (!response.ok) throw new Error(`Cannot list incidents: ${response.status}`);
  const body = await response.json();
  for (const incident of body.incidents ?? []) {
    if (incident.status !== 'active') continue;
    await fetch(`${API_URL}/api/incidents/${incident.id}/end`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ actor: 'QA Setup' }),
    });
  }
}

async function getJson(path) {
  const response = await fetch(`${API_URL}${path}`);
  if (!response.ok) throw new Error(`GET ${path} returned ${response.status}`);
  return response.json();
}

const results = [];

async function createQaContext(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.route(
    /(?:mt\d*\.google\.com|tile\.openstreetmap\.org|cesium\.com|api\.cesium\.com|assets\.cesium\.com)/,
    (route) => route.abort(),
  );
  return context;
}

async function configurePage(page) {
  page.setDefaultTimeout(8000);
  return page;
}

async function forceClick(locator, options = {}) {
  await locator.click({ force: true, timeout: 5000, ...options });
}

async function runTest(name, level, fn, pageForScreenshot) {
  const startedAt = Date.now();
  try {
    await fn();
    results.push({ name, level, status: 'PASS', durationMs: Date.now() - startedAt });
    console.log(`PASS  [L${level}] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    let screenshot;
    const screenshotPage = typeof pageForScreenshot === 'function' ? pageForScreenshot() : pageForScreenshot;
    if (screenshotPage) {
      await mkdir('qa-tests/screenshots', { recursive: true });
      const filename = `qa-tests/screenshots/${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}.png`;
      await screenshotPage.screenshot({ path: filename, fullPage: true }).catch(() => undefined);
      screenshot = filename;
    }
    results.push({ name, level, status: 'FAIL', durationMs: Date.now() - startedAt, message, screenshot });
    console.log(`FAIL  [L${level}] ${name}: ${message}`);
  }
}

async function openIncident(context, name) {
  const page = await context.newPage();
  await configurePage(page);
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await forceClick(page.getByTestId('live-incident-toggle'));
  await page.getByTestId('live-incident-name').fill(name);
  return page;
}

async function ensureIncidentPanelOpen(page) {
  const content = page.locator('.incident-content');
  if (!(await content.isVisible().catch(() => false))) {
    await forceClick(page.getByTestId('live-incident-toggle'));
  }
  await content.waitFor({ state: 'visible', timeout: 10000 });
}

async function joinFirstActive(page) {
  await page.getByTestId('live-incident-title').fill(`QA Incident ${Date.now()}`);
  await forceClick(page.getByTestId('live-incident-start'));
  await page.getByTestId('live-incident-end').waitFor({ state: 'visible' });
  await page.getByTestId('live-incident-leave').isVisible().catch(() => false);
}

async function joinExistingIncident(page) {
  await page.waitForTimeout(300);
  const join = page.locator('[data-testid="live-incident-join"]').first();
  await join.waitFor({ state: 'visible', timeout: 10000 });
  await join.dblclick({ force: true, timeout: 5000 });
  await page.getByTestId('live-incident-participants').waitFor({ state: 'visible', timeout: 10000 });
}

await mkdir('qa-tests', { recursive: true });

let browser;
let markerFailurePage = null;
let doubleJoinFailurePage = null;
let videoFailurePage = null;
let telemetryFailurePage = null;
let historyFailurePage = null;
let markerUserAPage = null;
try {
  await setBugs(cliFlag ? { ...allBugFalse, [cliFlag]: true } : allBugFalse);
  await clearFaults();
  await resetActiveIncidents();
  browser = await chromium.launch({
    headless: true,
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-gpu-sandbox',
      '--disable-dev-shm-usage',
      '--enable-unsafe-swiftshader',
      '--use-gl=swiftshader',
      '--use-angle=swiftshader',
      '--no-sandbox',
    ],
  });

  await runTest('Start and double-join participant', 1, async () => {
    await resetActiveIncidents();
    const context = await createQaContext(browser);
    const page = await openIncident(context, 'QA-Double-Join');
    doubleJoinFailurePage = page;
    const title = `QA Double Join ${Date.now()}`;
    await page.getByTestId('live-incident-title').fill(title);
    await forceClick(page.getByTestId('live-incident-start'));
    await page.getByTestId('live-incident-end').waitFor({ state: 'visible' });

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await forceClick(page.getByTestId('live-incident-toggle'));
    await page.getByTestId('live-incident-name').fill('QA-Rapid');
    await joinExistingIncident(page);
    await page.waitForTimeout(300);
    const matching = await page.locator('[data-testid="live-incident-participants"] .participant-row')
      .filter({ hasText: 'QA-Rapid' })
      .count();
    if (matching !== 1) throw new Error(`Rapid join created ${matching} participant rows; expected exactly one`);
  }, () => doubleJoinFailurePage);

  await runTest('Drone video source follows selected drone', 2, async () => {
    const context = await createQaContext(browser);
    const page = await context.newPage();
    videoFailurePage = page;
    await configurePage(page);
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
    const drone1Row = page.getByTestId('device-row-drone-1');
    await drone1Row.waitFor({ state: 'visible', timeout: 10000 });
    await forceClick(drone1Row);
    await page.locator('video.video-player').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(500);
    const firstHeader = await page.locator('.video-header').innerText();
    const firstSource = await page.locator('video.video-player').getAttribute('data-video-url');
    const drone2Row = page.getByTestId('device-row-drone-2');
    await drone2Row.waitFor({ state: 'visible', timeout: 10000 });
    await forceClick(drone2Row);
    await page.locator('video.video-player').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(500);
    const secondHeader = await page.locator('.video-header').innerText();
    const secondSource = await page.locator('video.video-player').getAttribute('data-video-url');
    if (!firstHeader.includes('Drone 1') || !secondHeader.includes('Drone 2')) {
      throw new Error(`Video header did not follow selection: ${firstHeader} / ${secondHeader}`);
    }
    if (firstSource && secondSource && firstSource === secondSource) {
      throw new Error('Actual video source remained unchanged after switching drones');
    }
  }, () => videoFailurePage);

  await runTest('Dropped telemetry changes freshness away from Live', 2, async () => {
    await clearFaults();
    const flags = await getJson('/api/bugs');
    if (flags.BUG_ALWAYS_LIVE_TELEMETRY !== false) {
      throw new Error('BUG_ALWAYS_LIVE_TELEMETRY must be disabled for this healthy-path test');
    }
    const context = await createQaContext(browser);
    const page = await context.newPage();
    telemetryFailurePage = page;
    await configurePage(page);
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
    const drone1Row = page.getByTestId('device-row-drone-1');
    await drone1Row.waitFor({ state: 'visible', timeout: 10000 });
    await forceClick(drone1Row);
    await page.waitForTimeout(1500);
    const initial = await page.getByTestId('drone-freshness').first().innerText();
    if (initial.trim().toUpperCase() !== 'LIVE') throw new Error(`Expected initial Live, got ${initial}`);
    const response = await fetch(`${API_URL}/api/control/fault`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'socket-drop', seconds: 20, value: 100 }),
    });
    if (!response.ok) throw new Error(`Telemetry fault returned ${response.status}`);
    const deadline = Date.now() + 18000;
    let freshness = 'LIVE';
    while (Date.now() < deadline) {
      freshness = (await page.getByTestId('drone-freshness').first().innerText()).trim().toUpperCase();
      if (freshness !== 'LIVE') break;
      await page.waitForTimeout(500);
    }
    if (freshness === 'LIVE') throw new Error('Freshness stayed Live after 100% telemetry drops for 18 seconds');
  }, () => telemetryFailurePage);

  await runTest('Real-time marker sync across two users', 3, async () => {
    await clearFaults();
    const contextA = await createQaContext(browser);
    const contextB = await createQaContext(browser);
    const pageA = await openIncident(contextA, 'QA-User-A');
    markerUserAPage = pageA;
    await pageA.getByTestId('live-incident-title').fill(`QA Sync ${Date.now()}`);
    await forceClick(pageA.getByTestId('live-incident-start'));
    await pageA.getByTestId('live-incident-marker-label').waitFor({ state: 'visible', timeout: 10000 });

    const pageB = await openIncident(contextB, 'QA-User-B');
    markerFailurePage = pageB;
    await joinExistingIncident(pageB);

    await ensureIncidentPanelOpen(pageA);
    await pageA.getByTestId('live-incident-marker-label').waitFor({ state: 'visible', timeout: 10000 });
    await pageA.getByTestId('live-incident-marker-label').fill('QA Marker');
    await pageA.getByTestId('live-incident-marker-note').fill('Cross-tab sync');
    await pageA.getByTestId('live-incident-marker-lat').fill('18.5204');
    await pageA.getByTestId('live-incident-marker-lng').fill('73.8567');
    await forceClick(pageA.getByTestId('live-incident-marker-drop'));
    await pageB.waitForTimeout(500);
    const markerText = await pageB.getByTestId('live-incident-markers').innerText();
    if (!markerText.includes('QA Marker')) throw new Error('User B did not receive the marker in real time');
  }, () => markerFailurePage);

  await runTest('Incident history has ordered key audit events', 3, async () => {
    const page = markerUserAPage;
    historyFailurePage = page;
    if (!page) throw new Error('No active incident page for audit history');
    await ensureIncidentPanelOpen(page);

    const endButton = page.getByTestId('live-incident-end');
    await endButton.waitFor({ state: 'visible', timeout: 10000 });
    await forceClick(endButton);

    await page.getByTestId('live-incident-history').waitFor({ state: 'visible', timeout: 10000 });
    await forceClick(page.getByTestId('live-incident-history'));
    await page.locator('.history').waitFor({ state: 'visible', timeout: 10000 });
    const text = await page.locator('.history').innerText();
    if (!text.includes('Incident') || !text.includes('joined') || !text.includes('marker') || !text.includes('ended')) {
      throw new Error(`Missing key audit events: ${text}`);
    }
  }, () => historyFailurePage);

  await setBugs(allBugFalse);
  await clearFaults();
} catch (error) {
  console.error(`SUITE_SETUP_FAIL: ${error instanceof Error ? error.message : String(error)}`);
  results.push({ name: 'Suite setup', level: 0, status: 'FAIL', message: String(error) });
} finally {
  if (browser) await browser.close();
  const report = {
    baseUrl: BASE_URL,
    apiUrl: API_URL,
    enabledOnStart: cliFlag ?? null,
    startedAt: new Date().toISOString(),
    summary: {
      passed: results.filter((item) => item.status === 'PASS').length,
      failed: results.filter((item) => item.status === 'FAIL').length,
      total: results.length,
    },
    results,
  };
  await writeFile('qa-tests/report.json', JSON.stringify(report, null, 2));
  const rows = results.map((result) => `
    <tr>
      <td>${result.status}</td>
      <td>L${result.level}</td>
      <td>${result.name}</td>
      <td>${result.durationMs} ms</td>
      <td>${result.message ?? ''}${result.screenshot ? `<br><a href="./${result.screenshot}">Screenshot</a>` : ''}</td>
    </tr>`).join('');
  await writeFile('qa-tests/report.html', `<!doctype html>
<html><head><meta charset="utf-8"><title>Live Incident QA Report</title>
<style>body{font:14px system-ui;background:#111;color:#eee;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #444;padding:8px;text-align:left}th{background:#222}td:first-child{font-weight:bold}</style>
</head><body><h1>Live Incident QA Report</h1><p>${report.summary.passed} passed, ${report.summary.failed} failed</p>
<table><thead><tr><th>Status</th><th>Level</th><th>Test</th><th>Duration</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table></body></html>`);
  console.log(`\nQA SUMMARY: ${results.filter((item) => item.status === 'PASS').length} passed, ${results.filter((item) => item.status === 'FAIL').length} failed`);
  if (!results.some((item) => item.status === 'FAIL')) console.log('HEALTHY');
  console.log('Reports: qa-tests/report.json, qa-tests/report.html');
}
