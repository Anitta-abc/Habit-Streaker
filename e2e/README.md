# Bluestreak end-to-end tests (Playwright + TypeScript)

These tests use the real app in a real browser, the way a person would: they sign up, add habits, check in, take rest days, reorder, export history, and change settings. API tests check that the backend refuses requests it shouldn't accept.

**Latest run:** [latest-run/](latest-run/) shows a summary, every test, and the full downloadable report.

## Setup (once)

You need Node.js 22.12 or newer, and the app set up as described in the [main README](../README.md) (including `server/.env`).

```bash
cd e2e
npm install
npx playwright install chromium
```

## Run all tests

```bash
cd e2e
npm test
```

- Starts the backend (`server`, port 5000) and frontend (`client`, port 5173) if they aren't already running.
- Runs every test, then opens **`reports/Bluestreak-Test-Report.html`** in your browser.
- Each test signs up its own throwaway account (`e2e+…@bluestreak.test`) and deletes it afterwards, so real accounts aren't touched.
- A failed test is retried once. If it passes on the retry, it's reported as **flaky** instead of passed.

In VS Code: **Terminal → Run Task… → "E2E: Run all tests + open report"**. The recommended Playwright Test extension also works with this folder.

| Command | What it does |
|---|---|
| `npm test` | run everything and open the report |
| `npm run test:headed` | same, but you can watch the browser |
| `npm test -- -g "rest day"` | run only the tests whose names match |
| `npm run report` | open the last report again |
| `npm run report:trace` | Playwright's own report, with step-by-step traces |
| `npm run publish-report` | copy the last run into `latest-run/` for GitHub |

## The report

`reports/Bluestreak-Test-Report.html` is one self-contained file, so it can be downloaded, emailed or attached to a ticket. It contains:

- **Summary:** total, passed, failed, flaky and skipped tests, the pass rate, and how long the run took.
- **Bugs found:** for each failed test, the error, the steps it ran, a screenshot, browser console errors, failed or 4xx/5xx API calls, stdout/stderr, the stack trace, and the command to replay it step by step.
- **Flaky tests:** the attempt that failed, with the same details.
- **Passed and skipped tests:** the full list, with a search box.
- **Buttons:** Download this report, Export results (CSV), and Print / Save as PDF.

Each run also keeps a dated copy in `reports/history/` (the last 30 runs). `reports/` is not committed.

## Publish a run to GitHub

```bash
npm test
npm run publish-report
```

This writes `latest-run/`: a summary page GitHub can display, a preview image, the full report, and `summary.json`. It also updates the test badge in the root README. Paths from your computer are removed. Commit `latest-run/` and `README.md` to share the run.

## Schedule the full run (Windows Task Scheduler)

```bash
npm run schedule -- daily 09:00          # every day at 9 AM
npm run schedule -- weekdays 18:30       # Monday to Friday
npm run schedule -- weekly MON,THU 08:00
npm run schedule -- hourly 3             # every 3 hours
npm run schedule -- status               # next run, last run and result
npm run schedule -- run-now
npm run schedule -- remove
```

Scheduled runs work while VS Code is closed, as long as you're signed in to Windows. Each one saves its output to `reports/logs/` and updates the report. The report opens on its own only when a test failed. On macOS or Linux, the script prints a cron line to use instead.

**Note:** the tests use the app's normal database. If you use MongoDB Atlas with an IP access list, a new IP address needs to be added in Atlas (Network Access), or the run reports connection failures.

## What's covered

| File | Area |
|---|---|
| `tests/auth.spec.ts` | sign up, sign in and out, wrong password, show password, expired session |
| `tests/habits.spec.ts` | add, check in, undo, edit, duplicate names, schedules, time-of-day sections, pause and resume, delete, quick starters, guide |
| `tests/rest-days.spec.ts` | rest-day lock, counter, new habits on a rest day, undo, 2-per-month limit |
| `tests/reorder.spec.ts` | reorder with arrows, change time of day, cancel |
| `tests/history.spec.ts` | statuses, status guide, rest days in history, CSV export, filters |
| `tests/profile.spec.ts` | rename, dark mode, change password, CSV from profile, delete account |
| `tests/security.spec.ts` | no token → 401, another user's data → 403, bad input → 400 |
| `tests/mobile.spec.ts` | phone layout and bottom navigation (Pixel 7) |

## How it's built

- `playwright.config.ts`: desktop Chrome and Pixel 7 projects, starts both dev servers automatically, keeps a trace, screenshot and video for every failure, and retries a failed test once.
- `tests/fixtures.ts`: an API helper; an `account` fixture that creates a throwaway user and deletes it after the test; and a `diagnostics` fixture that records browser errors and API calls and attaches them to failures.
- Most locators use roles and labels (`getByRole`, `getByLabel`), the same names a screen reader uses, so the tests break when what people see breaks, not when CSS classes change.
- `reporters/bug-report.ts`: a custom reporter that builds the single-file HTML report.
- `run-tests.mjs`, `schedule.mjs` and `publish-report.mjs`: the one-command runner, the Windows scheduler, and the GitHub publisher.
