#!/usr/bin/env node
/**
 * Publishes the last test run into e2e/latest-run/ so it can be committed and read on GitHub:
 *
 *   latest-run/README.md                    summary + every test (GitHub shows this page)
 *   latest-run/report-preview.png           screenshot of the report, shown on that page
 *   latest-run/Bluestreak-Test-Report.html  the full interactive report (download, open in a browser)
 *   latest-run/summary.json                 the raw numbers
 *
 * It also refreshes the "latest end-to-end run" badge in the project's root README.
 * Paths from your computer (your user folder) are removed before anything is written.
 *
 *   npm test                 # run the tests first
 *   npm run publish-report   # then publish that run
 */
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const reports = join(here, 'reports');
const out = join(here, 'latest-run');
const rootReadme = join(here, '..', 'README.md');
const resultsPath = join(reports, 'results.json');
const reportPath = join(reports, 'Bluestreak-Test-Report.html');

if (!existsSync(resultsPath) || !existsSync(reportPath)) {
  console.error('No test run found yet. Run `npm test` first, then `npm run publish-report`.');
  process.exit(1);
}

/* ---------- remove machine-specific paths ---------- */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function sanitize(text) {
  for (const [abs, label] of [[here, 'e2e'], [homedir(), '~']]) {
    const forms = new Set([abs, abs.replace(/\\/g, '/'), abs.replace(/\\/g, '\\\\')]);
    for (const form of forms) text = text.replace(new RegExp(escapeRe(form), 'gi'), label);
  }
  return text;
}

/* ---------- read the run ---------- */
const results = JSON.parse(readFileSync(resultsPath, 'utf8'));
const stats = results.stats;
const PROJECTS = { 'desktop-chrome': 'Desktop Chrome', mobile: 'Pixel 7 (mobile)' };
const strip = (s) => String(s || '').replace(/\x1b\[[0-9;]*m/g, '');
const cell = (s) => strip(s).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim();
const cleanTitle = (t) => t.replace(/\s+@\w+/g, '').trim();

const rows = [];
function walk(suite, file, parents) {
  for (const spec of suite.specs || []) {
    for (const t of spec.tests) {
      const attempts = t.results || [];
      const outcome = t.status === 'expected' ? 'passed' : t.status === 'flaky' ? 'flaky' : t.status === 'skipped' ? 'skipped' : 'failed';
      const failedAttempt = attempts.find((r) => r.status !== 'passed' && r.status !== 'skipped');
      const err = failedAttempt?.errors?.[0] || failedAttempt?.error;
      rows.push({
        file: spec.file || file,
        area: cleanTitle(parents[0] || spec.file || file),
        title: cleanTitle(spec.title),
        project: PROJECTS[t.projectName] || t.projectName,
        outcome,
        duration: attempts.reduce((sum, r) => sum + (r.duration || 0), 0),
        error: outcome === 'failed' || outcome === 'flaky' ? strip(err?.message || err?.value || '').split('\n').find((l) => l.trim()) || '' : ''
      });
    }
  }
  for (const child of suite.suites || []) walk(child, child.file || file, [...parents, child.title]);
}
for (const s of results.suites) walk(s, s.file, []);

const count = (o, list = rows) => list.filter((r) => r.outcome === o).length;
const passed = count('passed'), failed = count('failed'), flaky = count('flaky'), skipped = count('skipped');
const total = rows.length, ran = total - skipped;
const rate = ran ? Math.round(((passed + flaky) / ran) * 100) : 0;
const fmt = (ms) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s` : `${(ms / 1000).toFixed(1)}s`);
const started = new Date(stats.startTime);
const when = started.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
const day = started.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const browsers = [...new Set(rows.map((r) => r.project))].join(' + ');
const icon = { passed: '✅', failed: '❌', flaky: '⚠️', skipped: '⏭️' };
const verdict = failed ? `❌ ${failed} failed` : `✅ ${passed + flaky} / ${ran} passed`;

/* ---------- latest-run/README.md ---------- */
const byFile = new Map();
for (const r of rows) byFile.set(r.file, [...(byFile.get(r.file) || []), r]);

let md = `# Latest end-to-end test run

> Created by \`npm run publish-report\` from the most recent Playwright run of the [Bluestreak test suite](../README.md).

**${verdict}** · ${failed} failed · ${flaky} flaky · ${skipped} skipped · **${rate}% pass rate** · ${fmt(stats.duration)}

Run on ${when} · Playwright ${results.config.version} · Node ${process.version} · ${browsers}

[![Preview of the test report](report-preview.png)](Bluestreak-Test-Report.html)

**Full report:** [Bluestreak-Test-Report.html](Bluestreak-Test-Report.html). On GitHub, click it, choose **Download raw file**, and open it in a browser. It has search, CSV export and Save as PDF. A failed test shows its error, the steps it ran, a screenshot, and the browser and API logs.

## Results by area

| Area | Spec file | Tests | ✅ Passed | ❌ Failed | ⚠️ Flaky | ⏭️ Skipped |
|---|---|---:|---:|---:|---:|---:|
${[...byFile].map(([file, list]) => `| ${cell(list[0].area)} | \`tests/${file}\` | ${list.length} | ${count('passed', list)} | ${count('failed', list)} | ${count('flaky', list)} | ${count('skipped', list)} |`).join('\n')}
| **Total** | | **${total}** | **${passed}** | **${failed}** | **${flaky}** | **${skipped}** |
`;

const failing = rows.filter((r) => r.outcome === 'failed');
if (failing.length) {
  md += `\n## ❌ Bugs found\n\n| Test | Area | Error |\n|---|---|---|\n${failing.map((r) => `| ${cell(r.title)} | ${cell(r.area)} | \`${cell(r.error).slice(0, 180)}\` |`).join('\n')}\n`;
}
const flakyRows = rows.filter((r) => r.outcome === 'flaky');
if (flakyRows.length) {
  md += `\n## ⚠️ Flaky (failed first, passed on retry)\n\n| Test | Area | First error |\n|---|---|---|\n${flakyRows.map((r) => `| ${cell(r.title)} | ${cell(r.area)} | \`${cell(r.error).slice(0, 180)}\` |`).join('\n')}\n`;
}

md += `\n## Every test\n\n| | Test | Area | Browser | Time |\n|:-:|---|---|---|---:|\n${rows.map((r) => `| ${icon[r.outcome]} | ${cell(r.title)} | ${cell(r.area)} | ${r.project} | ${fmt(r.duration)} |`).join('\n')}\n`;

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'README.md'), sanitize(md));
writeFileSync(join(out, 'Bluestreak-Test-Report.html'), sanitize(readFileSync(reportPath, 'utf8')));
writeFileSync(join(out, 'summary.json'), sanitize(JSON.stringify({
  startedAt: stats.startTime, durationMs: Math.round(stats.duration), playwright: results.config.version,
  total, passed, failed, flaky, skipped, passRate: rate, browsers: browsers.split(' + ')
}, null, 2)) + '\n');

/* ---------- screenshot of the report for the README ---------- */
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  await page.goto(pathToFileURL(join(out, 'Bluestreak-Test-Report.html')).href);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, 'report-preview.png') });
} finally {
  await browser.close();
}

/* ---------- badge in the root README ---------- */
const START = '<!-- latest-e2e-run:start -->';
const END = '<!-- latest-e2e-run:end -->';
if (existsSync(rootReadme)) {
  const readme = readFileSync(rootReadme, 'utf8');
  const i = readme.indexOf(START), j = readme.indexOf(END);
  if (i !== -1 && j > i) {
    const color = failed ? 'red' : flaky ? 'yellow' : 'brightgreen';
    const label = encodeURIComponent(`${passed + flaky}/${ran} passed`).replace(/-/g, '--');
    const block = `[![End-to-end tests: ${passed + flaky} of ${ran} passed](https://img.shields.io/badge/e2e%20tests-${label}-${color}?logo=playwright)](e2e/latest-run/) ` +
      `**Latest end-to-end run (${day}):** ${passed + flaky}/${ran} passed · ${failed} failed · ${flaky} flaky · ${browsers}. [See the report →](e2e/latest-run/)`;
    writeFileSync(rootReadme, `${readme.slice(0, i + START.length)}\n${block}\n${readme.slice(j)}`);
  }
}

console.log(`📦 Published the ${day} run to e2e/latest-run/ (${verdict}, ${flaky} flaky). Commit that folder to show it on GitHub.`);
