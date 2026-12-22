/**
 * Bluestreak bug report — a custom Playwright reporter.
 *
 * Writes ONE self-contained HTML file (no extra folders needed, easy to download, email or attach):
 *   - summary (passed / failed / flaky / skipped, pass rate, duration)
 *   - "Bugs found": every failed test with its error, the steps it ran, browser + network logs,
 *     stdout/stderr, the stack trace, an embedded screenshot and the command to replay its trace
 *   - the full list of passed and skipped tests
 *   - buttons to download the report (HTML), export it as CSV, or print / save as PDF
 * A timestamped copy goes to reports/history/ so scheduled runs keep a record.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

type Outcome = 'passed' | 'failed' | 'flaky' | 'skipped';

type Row = {
  id: string;
  title: string;
  suite: string;
  file: string;
  line: number;
  project: string;
  outcome: Outcome;
  status: string;
  durationMs: number;
  retries: number;
  error?: string;
  stack?: string;
  steps: Array<{ title: string; failed: boolean; ms: number }>;
  logs: string[];
  stdout: string;
  stderr: string;
  screenshot?: string;   // data: URL
  trace?: string;
  video?: string;
};

const ANSI = /\u001b\[[0-9;]*m/g;
const strip = (s: string | undefined) => (s || '').replace(ANSI, '');
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtMs = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
const chunkText = (chunks: Array<string | Buffer>) => chunks.map((c) => strip(typeof c === 'string' ? c : c.toString('utf8'))).join('').trim();

function flattenSteps(steps: TestStep[], out: Row['steps'] = [], depth = 0): Row['steps'] {
  for (const step of steps) {
    if (step.category === 'test.step' || step.category === 'pw:api' || step.category === 'expect') {
      out.push({ title: `${'  '.repeat(depth)}${step.title}`, failed: Boolean(step.error), ms: step.duration });
    }
    if (step.steps.length && depth < 3) flattenSteps(step.steps, out, depth + 1);
  }
  return out;
}

export default class BugReportReporter implements Reporter {
  private outputFile: string;
  private rows = new Map<string, Row>();
  private started = Date.now();
  private config!: FullConfig;

  constructor(options: { outputFile?: string } = {}) {
    this.outputFile = resolve(options.outputFile || 'reports/Bluestreak-Test-Report.html');
  }

  printsToStdio() { return false; }

  onBegin(config: FullConfig, _suite: Suite) {
    this.config = config;
    this.started = Date.now();
  }

  onTestEnd(test: TestCase, latest: TestResult) {
    const outcome: Outcome = test.outcome() === 'skipped' ? 'skipped'
      : test.outcome() === 'flaky' ? 'flaky'
        : test.outcome() === 'expected' ? 'passed' : 'failed';
    // A flaky test's last attempt passed: show the attempt that failed, so its card explains what went wrong.
    const result = outcome === 'flaky'
      ? test.results.find((r) => r.status !== 'passed' && r.status !== 'skipped') ?? latest
      : latest;

    const logs: string[] = [];
    let screenshot: string | undefined;
    let trace: string | undefined;
    let video: string | undefined;
    for (const a of result.attachments) {
      if (a.contentType === 'image/png' && a.path && existsSync(a.path) && !screenshot) {
        screenshot = `data:image/png;base64,${readFileSync(a.path).toString('base64')}`;
      } else if (a.name === 'trace' && a.path) {
        trace = a.path;
      } else if (a.contentType.startsWith('video/') && a.path) {
        video = a.path;
      } else if (a.contentType.startsWith('text/') && a.body) {
        logs.push(`── ${a.name} ──\n${a.body.toString('utf8')}`);
      }
    }

    const titlePath = test.titlePath().filter(Boolean);   // [root, project, file, ...describes, title]
    const describes = titlePath.slice(3, -1);
    const firstError = result.errors[0];
    this.rows.set(test.id, {
      id: test.id,
      title: test.title,
      suite: describes.join(' › '),
      file: relative(this.config?.rootDir || process.cwd(), test.location.file).replace(/\\/g, '/'),
      line: test.location.line,
      project: test.parent.project()?.name || '',
      outcome,
      status: latest.status,
      durationMs: test.results.reduce((total, r) => total + r.duration, 0), // all attempts
      retries: latest.retry,
      error: firstError ? strip(firstError.message || firstError.value) : undefined,
      stack: firstError?.stack ? strip(firstError.stack) : undefined,
      steps: outcome === 'failed' || outcome === 'flaky' ? flattenSteps(result.steps).slice(-40) : [],
      logs,
      stdout: chunkText(result.stdout),
      stderr: chunkText(result.stderr),
      screenshot,
      trace,
      video
    });
  }

  onEnd(result: FullResult) {
    const rows = [...this.rows.values()];
    if (rows.length === 0) return; // e.g. `--list`: nothing ran, keep the last real report
    const count = (o: Outcome) => rows.filter((r) => r.outcome === o).length;
    const summary = {
      status: result.status,
      startedAt: new Date(this.started).toISOString(),
      durationMs: Date.now() - this.started,
      total: rows.length,
      passed: count('passed'),
      failed: count('failed'),
      flaky: count('flaky'),
      skipped: count('skipped')
    };

    mkdirSync(dirname(this.outputFile), { recursive: true });
    writeFileSync(this.outputFile, this.render(rows, summary), 'utf8');
    writeFileSync(join(dirname(this.outputFile), 'summary.json'), JSON.stringify({ ...summary, failedTests: rows.filter((r) => r.outcome === 'failed').map((r) => ({ title: r.title, file: `${r.file}:${r.line}`, error: r.error })) }, null, 2));

    // Keep a timestamped copy of every run (last 30) — handy for scheduled runs.
    const historyDir = join(dirname(this.outputFile), 'history');
    mkdirSync(historyDir, { recursive: true });
    const at = new Date(this.started); // local time, so file names match your clock
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}_${pad(at.getHours())}-${pad(at.getMinutes())}`;
    copyFileSync(this.outputFile, join(historyDir, `report-${stamp}-${summary.failed ? 'FAILED' : 'PASSED'}.html`));
    const old = readdirSync(historyDir).filter((f) => f.endsWith('.html')).sort().reverse().slice(30);
    for (const f of old) rmSync(join(historyDir, f));

    console.log(`\n📄 Bluestreak report: ${this.outputFile}`);
  }

  private render(rows: Row[], s: { status: string; startedAt: string; durationMs: number; total: number; passed: number; failed: number; flaky: number; skipped: number }) {
    const failed = rows.filter((r) => r.outcome === 'failed');
    const flaky = rows.filter((r) => r.outcome === 'flaky');
    const passed = rows.filter((r) => r.outcome === 'passed');
    const skipped = rows.filter((r) => r.outcome === 'skipped');
    const ran = s.total - s.skipped;
    const rate = ran ? Math.round(((s.passed + s.flaky) / ran) * 100) : 0;
    const ok = s.failed === 0;
    const when = new Date(s.startedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
    const meta = (this.config?.metadata || {}) as Record<string, string>;
    const csvData = rows.map((r) => ({ outcome: r.outcome, project: r.project, suite: r.suite, title: r.title, file: `${r.file}:${r.line}`, duration: fmtMs(r.durationMs), error: (r.error || '').split('\n')[0] }));

    const bugCard = (r: Row, i: number) => `
      <article class="bug" data-search="${esc(`${r.title} ${r.suite} ${r.file} ${r.error}`.toLowerCase())}">
        <header>
          <span class="bug-no">BUG ${i + 1}</span>
          <h3>${esc(r.title)}</h3>
          <span class="chip">${esc(r.project)}</span>
        </header>
        <p class="where">${esc(r.suite)} · <code>${esc(r.file)}:${r.line}</code> · ${fmtMs(r.durationMs)}${r.retries ? ` · ${r.retries} retr${r.retries === 1 ? 'y' : 'ies'}` : ''}</p>
        <h4>What went wrong</h4>
        <pre class="error">${esc(r.error || 'No error message was recorded.')}</pre>
        ${r.steps.length ? `<h4>Steps it ran (last ${r.steps.length})</h4><ol class="steps">${r.steps.map((st) => `<li class="${st.failed ? 'fail' : ''}">${st.failed ? '✗' : '✓'} ${esc(st.title)} <span>${fmtMs(st.ms)}</span></li>`).join('')}</ol>` : ''}
        ${r.screenshot ? `<h4>Screenshot at the moment it failed</h4><img class="shot" src="${r.screenshot}" alt="Screenshot of ${esc(r.title)}">` : ''}
        <h4>Logs</h4>
        ${r.logs.length || r.stdout || r.stderr ? `
          ${r.logs.map((l) => `<pre class="log">${esc(l)}</pre>`).join('')}
          ${r.stdout ? `<pre class="log">── stdout ──\n${esc(r.stdout)}</pre>` : ''}
          ${r.stderr ? `<pre class="log">── stderr ──\n${esc(r.stderr)}</pre>` : ''}` : '<p class="muted">No browser errors, failed requests or console output were recorded.</p>'}
        ${r.stack ? `<details><summary>Full stack trace</summary><pre class="log">${esc(r.stack)}</pre></details>` : ''}
        ${r.trace ? `<details><summary>Replay this test step by step</summary><p>Run this in the <code>e2e</code> folder:</p><pre class="log">npx playwright show-trace "${esc(r.trace)}"</pre></details>` : ''}
        ${r.video ? `<p class="muted">Video: <code>${esc(r.video)}</code></p>` : ''}
      </article>`;

    const tableRows = (list: Row[], icon: string) => list.map((r) => `
      <tr data-search="${esc(`${r.title} ${r.suite} ${r.file}`.toLowerCase())}">
        <td>${icon}</td><td><strong>${esc(r.title)}</strong><small>${esc(r.suite)}</small></td>
        <td><span class="chip">${esc(r.project)}</span></td><td><code>${esc(r.file)}:${r.line}</code></td><td class="num">${fmtMs(r.durationMs)}</td>
      </tr>`).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bluestreak Test Report — ${ok ? 'PASSED' : `${s.failed} bug${s.failed === 1 ? '' : 's'}`} — ${esc(when)}</title>
<style>
  :root { --blue:#2563eb; --blue-d:#1e40af; --blue-s:#eff6ff; --text:#0f1d3a; --muted:#5d6d8c; --border:#e2eaf8; --red:#dc2626; --red-s:#fef2f2; --green:#059669; --green-s:#ecfdf5; --amber:#b45309; --amber-s:#fffbeb; }
  * { box-sizing: border-box; }
  body { margin:0; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; background:#f3f7ff; color:var(--text); line-height:1.5; }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 28px 20px 60px; }
  .hero { background: linear-gradient(125deg, #1e40af, #2563eb 60%, #60a5fa); color:#fff; border-radius:20px; padding:28px; display:flex; flex-wrap:wrap; gap:20px; align-items:center; justify-content:space-between; box-shadow:0 20px 40px -24px rgba(37,99,235,.6); }
  .hero h1 { margin:0 0 4px; font-size:26px; }
  .hero p { margin:0; opacity:.9; }
  .verdict { font-weight:800; font-size:15px; padding:10px 18px; border-radius:999px; background:${ok ? 'rgba(16,185,129,.25)' : 'rgba(239,68,68,.3)'}; border:1px solid rgba(255,255,255,.4); }
  .actions { display:flex; flex-wrap:wrap; gap:10px; margin:18px 0 8px; }
  button { font:inherit; cursor:pointer; border-radius:10px; border:1px solid var(--border); background:#fff; color:var(--blue); font-weight:650; padding:9px 16px; }
  button.primary { background:var(--blue); color:#fff; border-color:var(--blue); }
  .cards { display:grid; grid-template-columns: repeat(auto-fit, minmax(150px,1fr)); gap:12px; margin:18px 0; }
  .card { background:#fff; border:1px solid var(--border); border-radius:14px; padding:14px 16px; }
  .card small { color:var(--muted); font-weight:650; text-transform:uppercase; font-size:11.5px; letter-spacing:.04em; }
  .card strong { display:block; font-size:28px; }
  .card.pass strong { color:var(--green); } .card.fail strong { color:var(--red); } .card.flaky strong { color:var(--amber); }
  .bar { height:10px; border-radius:999px; background:#e5e7eb; overflow:hidden; display:flex; margin-top:6px; }
  .bar i { display:block; height:100%; }
  section { margin-top:28px; }
  h2 { font-size:19px; margin:0 0 12px; display:flex; gap:8px; align-items:center; }
  .count { font-size:12px; background:var(--blue-s); color:var(--blue-d); padding:2px 9px; border-radius:999px; }
  .bug { background:#fff; border:1px solid #fecaca; border-left:5px solid var(--red); border-radius:14px; padding:18px 20px; margin-bottom:16px; }
  .bug.flaky { border-color:#fde68a; border-left-color:#f59e0b; }
  .bug header { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  .bug h3 { margin:0; font-size:16.5px; flex:1; }
  .bug h4 { margin:16px 0 6px; font-size:13px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); }
  .bug-no { background:var(--red); color:#fff; font-size:11px; font-weight:800; padding:3px 9px; border-radius:6px; }
  .bug.flaky .bug-no { background:#f59e0b; }
  .where { color:var(--muted); font-size:13px; margin:6px 0 0; }
  pre { white-space:pre-wrap; word-break:break-word; font-family: Consolas, "Cascadia Code", monospace; font-size:12.5px; border-radius:10px; padding:12px 14px; margin:6px 0; max-height:420px; overflow:auto; }
  pre.error { background:var(--red-s); color:#7f1d1d; border:1px solid #fecaca; }
  pre.log { background:#0f172a; color:#e2e8f0; }
  .steps { margin:0; padding-left:22px; font-size:13px; font-family: Consolas, monospace; }
  .steps li { white-space:pre; } .steps li span { color:var(--muted); font-size:11px; } .steps li.fail { color:var(--red); font-weight:700; }
  .shot { max-width:100%; border:1px solid var(--border); border-radius:10px; }
  details { margin-top:10px; } summary { cursor:pointer; color:var(--blue); font-weight:650; }
  code { font-family: Consolas, monospace; font-size:12.5px; background:var(--blue-s); padding:1px 6px; border-radius:5px; }
  .chip { font-size:11.5px; font-weight:650; background:var(--blue-s); color:var(--blue-d); padding:2px 9px; border-radius:999px; white-space:nowrap; }
  table { width:100%; border-collapse:collapse; background:#fff; border:1px solid var(--border); border-radius:14px; overflow:hidden; }
  th, td { text-align:left; padding:10px 12px; border-bottom:1px solid var(--border); font-size:13.5px; vertical-align:top; }
  th { background:var(--blue-s); color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
  td small { display:block; color:var(--muted); font-size:12px; }
  td.num { white-space:nowrap; text-align:right; }
  .muted { color:var(--muted); }
  .good { background:var(--green-s); border:1px solid #a7f3d0; color:#065f46; border-radius:14px; padding:16px 18px; font-weight:650; }
  .search { width:100%; max-width:360px; padding:9px 12px; border-radius:10px; border:1px solid var(--border); font:inherit; }
  .meta { display:flex; flex-wrap:wrap; gap:8px 20px; color:var(--muted); font-size:13px; }
  .hidden { display:none !important; }
  @media print { .actions, .search { display:none; } body { background:#fff; } .bug { break-inside: avoid; } }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <div>
      <h1>Bluestreak — Test Report</h1>
      <p>${esc(when)} · took ${fmtMs(s.durationMs)} · ${s.total} test${s.total === 1 ? '' : 's'}</p>
    </div>
    <span class="verdict">${ok ? '✅ All tests passed' : `🐞 ${s.failed} bug${s.failed === 1 ? '' : 's'} found`}</span>
  </div>

  <div class="actions">
    <button class="primary" type="button" onclick="downloadHtml()">⬇ Download this report</button>
    <button type="button" onclick="downloadCsv()">⬇ Export results (CSV)</button>
    <button type="button" onclick="window.print()">🖨 Print / Save as PDF</button>
  </div>

  <div class="cards">
    <div class="card"><small>Total</small><strong>${s.total}</strong></div>
    <div class="card pass"><small>Passed</small><strong>${s.passed}</strong></div>
    <div class="card fail"><small>Failed (bugs)</small><strong>${s.failed}</strong></div>
    <div class="card flaky"><small>Flaky</small><strong>${s.flaky}</strong></div>
    <div class="card"><small>Skipped</small><strong>${s.skipped}</strong></div>
    <div class="card"><small>Pass rate</small><strong>${rate}%</strong>
      <div class="bar"><i style="width:${ran ? (s.passed / ran) * 100 : 0}%;background:var(--green)"></i><i style="width:${ran ? (s.flaky / ran) * 100 : 0}%;background:#f59e0b"></i><i style="width:${ran ? (s.failed / ran) * 100 : 0}%;background:var(--red)"></i></div>
    </div>
  </div>
  <div class="meta">
    <span>App: ${esc(meta.appUrl || '')}</span><span>API: ${esc(meta.apiUrl || '')}</span>
    <span>Browsers: ${esc([...new Set(rows.map((r) => r.project))].join(', '))}</span><span>Run status: ${esc(s.status)}</span>
  </div>

  <section>
    <input class="search" type="search" placeholder="Search tests, files or errors…" oninput="filterAll(this.value)">
  </section>

  <section>
    <h2>🐞 Bugs found <span class="count">${failed.length}</span></h2>
    ${failed.length ? failed.map(bugCard).join('') : '<div class="good">No bugs found in this run. Every test that ran passed. 🎉</div>'}
  </section>

  ${flaky.length ? `<section><h2>⚠️ Flaky (failed first, passed on retry) <span class="count">${flaky.length}</span></h2>${flaky.map((r, i) => bugCard(r, i).replace('class="bug"', 'class="bug flaky"').replace(`BUG ${i + 1}`, `FLAKY ${i + 1}`)).join('')}</section>` : ''}

  <section>
    <h2>✅ Passed tests <span class="count">${passed.length}</span></h2>
    ${passed.length ? `<table><thead><tr><th></th><th>Test</th><th>Browser</th><th>File</th><th>Time</th></tr></thead><tbody>${tableRows(passed, '✅')}</tbody></table>` : '<p class="muted">No tests passed.</p>'}
  </section>

  ${skipped.length ? `<section><h2>⏭ Skipped <span class="count">${skipped.length}</span></h2><table><thead><tr><th></th><th>Test</th><th>Browser</th><th>File</th><th>Time</th></tr></thead><tbody>${tableRows(skipped, '⏭')}</tbody></table></section>` : ''}

  <section class="muted">
    <p>Need more detail? Playwright's step-by-step report (with traces) is in <code>reports/playwright-html</code>. Open it with <code>npm run report:trace</code> in the <code>e2e</code> folder.</p>
  </section>
</div>

<script type="application/json" id="report-data">${JSON.stringify(csvData).replace(/</g, '\\u003c')}</script>
<script>
  function save(name, text, type) {
    var blob = new Blob([text], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  var stamp = ${JSON.stringify(s.startedAt.slice(0, 16).replace('T', '_').replace(':', '-'))};
  function downloadHtml() { save('Bluestreak-Test-Report-' + stamp + '.html', '<!DOCTYPE html>\\n' + document.documentElement.outerHTML, 'text/html'); }
  function downloadCsv() {
    var rows = JSON.parse(document.getElementById('report-data').textContent);
    var cell = function (v) { v = String(v == null ? '' : v); return /[",\\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = [['Result', 'Browser', 'Suite', 'Test', 'File', 'Duration', 'Error']].concat(rows.map(function (r) { return [r.outcome, r.project, r.suite, r.title, r.file, r.duration, r.error]; }));
    save('Bluestreak-Test-Results-' + stamp + '.csv', '\\uFEFF' + lines.map(function (l) { return l.map(cell).join(','); }).join('\\r\\n'), 'text/csv');
  }
  function filterAll(q) {
    q = q.trim().toLowerCase();
    document.querySelectorAll('[data-search]').forEach(function (el) { el.classList.toggle('hidden', q && el.getAttribute('data-search').indexOf(q) === -1); });
  }
</script>
</body>
</html>`;
  }
}
