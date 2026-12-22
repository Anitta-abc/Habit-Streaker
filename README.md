<p align="center">
  <img src="client/public/favicon.svg" width="72" alt="Bluestreak logo">
</p>

<h1 align="center">Bluestreak</h1>

<p align="center">A habit tracker built so a streak means what it says: each user's own timezone, schedules for chosen days, rest days, and a 7-day window to log a missed day.</p>

<!-- latest-e2e-run:start -->
[![End-to-end tests: 36 of 36 passed](https://img.shields.io/badge/e2e%20tests-36%2F36%20passed-brightgreen?logo=playwright)](e2e/latest-run/) **Latest end-to-end run (23 Dec 2026):** 36/36 passed · 0 failed · 0 flaky · Desktop Chrome + Pixel 7 (mobile). [See the report →](e2e/latest-run/)
<!-- latest-e2e-run:end -->

## Features

- **Daily check-ins and streaks:** current streak, longest streak and completion rate for each habit and for the whole account. Days follow the user's own timezone, so a check-in at 11:30 PM counts for that day.
- **Flexible schedules:** every day, weekdays, weekends, or any chosen days. Days off never count as missed. A schedule change applies from today, so earlier streaks stay correct.
- **Rest days:** up to 2 a month. A rest day protects the streak and turns off check-ins for that day.
- **Fix a missed day:** within 7 days, log it as done or mark it as a rest day. Older days are locked.
- **Pause and resume:** paused days don't count against the user.
- **Plan the day:** reorder habits by dragging or with arrows, and group them into morning, afternoon, evening or anytime, each with its own colour.
- **History:** every day with a clear status, filters, and CSV export.
- **Reminders:** add a daily reminder to any calendar app (.ics). An email arrives only when a streak is about to break.
- **Calendar view** of full, partial, missed and rest days; **light and dark mode**; a **phone layout** with bottom navigation.
- **Accounts:** sign up, sign in, profile photo, change password, and delete the account with all its data.

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Axios, hand-written CSS |
| Backend | Node.js, Express 5, TypeScript (run directly with Node's type stripping), JWT auth, bcrypt, Nodemailer |
| Database | MongoDB Atlas with Mongoose; Luxon for timezone-safe dates |
| Testing | Playwright + TypeScript end-to-end suite with a custom HTML bug report |

## Project structure

```text
habit-tracker/
├── client/   React frontend
├── server/   Express API, MongoDB models, streak engine
└── e2e/      Playwright end-to-end tests, reports, scheduler
```

## Run it locally

You need Node.js 22.12 or newer and a MongoDB database (the MongoDB Atlas free tier works).

1. Copy `server/.env.example` to `server/.env` and fill in `MONGO_URI` and `JWT_SECRET`.
2. Start the API and the app in two terminals:

```bash
cd server
npm install
npm run dev      # API on http://localhost:5000
```

```bash
cd client
npm install
npm run dev      # app on http://localhost:5173
```

## Testing

The [`e2e/`](e2e/) folder holds an end-to-end suite written with Playwright and TypeScript. It tests the app the way a user does, in desktop Chrome and on a Pixel 7 phone layout:

- **User flows:** sign-up and sign-in, habits and check-ins, schedules, rest days, pause, reordering, history and CSV export, profile settings, and the phone layout.
- **API security:** requests without a token get 401, access to another user's data gets 403, and bad input gets 400 rather than a server error.
- **Isolated test data:** every test creates its own throwaway account through the API and deletes it afterwards.
- **Logs for every failure:** browser console errors, page crashes, and failed or 4xx/5xx API calls are attached to the failed test, along with a screenshot, video and step-by-step trace.
- **Flaky-test detection:** a failed test is retried once. If it then passes, it's reported as flaky, not passed.
- **Custom report:** a single HTML file listing each bug with its logs, the flaky and passed tests, and buttons to export CSV or save as PDF.
- **One command, from VS Code or on a schedule:** `npm test`, VS Code tasks, and daily or weekly runs through Windows Task Scheduler.

[![Bluestreak test report](e2e/latest-run/report-preview.png)](e2e/latest-run/)

```bash
cd e2e
npm install
npx playwright install chromium
npm test         # starts the app if needed, runs every test, opens the report
```

To set up and run the tests, see [e2e/README.md](e2e/README.md). For the latest results, see [e2e/latest-run/](e2e/latest-run/).
