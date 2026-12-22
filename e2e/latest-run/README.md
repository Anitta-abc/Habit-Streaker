# Latest end-to-end test run

> Created by `npm run publish-report` from the most recent Playwright run of the [Bluestreak test suite](../README.md).

**✅ 36 / 36 passed** · 0 failed · 0 flaky · 0 skipped · **100% pass rate** · 1m 6s

Run on 23 Dec 2026, 03:40 GMT+5:30 · Playwright 1.66.0 · Node v24.19.0 · Desktop Chrome + Pixel 7 (mobile)

[![Preview of the test report](report-preview.png)](Bluestreak-Test-Report.html)

**Full report:** [Bluestreak-Test-Report.html](Bluestreak-Test-Report.html). On GitHub, click it, choose **Download raw file**, and open it in a browser. It has search, CSV export and Save as PDF. A failed test shows its error, the steps it ran, a screenshot, and the browser and API logs.

## Results by area

| Area | Spec file | Tests | ✅ Passed | ❌ Failed | ⚠️ Flaky | ⏭️ Skipped |
|---|---|---:|---:|---:|---:|---:|
| Sign up, sign in and sessions | `tests/auth.spec.ts` | 5 | 5 | 0 | 0 | 0 |
| Habits on the dashboard | `tests/habits.spec.ts` | 10 | 10 | 0 | 0 | 0 |
| History & export | `tests/history.spec.ts` | 5 | 5 | 0 | 0 | 0 |
| Profile & settings | `tests/profile.spec.ts` | 5 | 5 | 0 | 0 | 0 |
| Reorder habits | `tests/reorder.spec.ts` | 3 | 3 | 0 | 0 | 0 |
| Rest days | `tests/rest-days.spec.ts` | 4 | 4 | 0 | 0 | 0 |
| Security & privacy (API) | `tests/security.spec.ts` | 3 | 3 | 0 | 0 | 0 |
| Phone layout | `tests/mobile.spec.ts` | 1 | 1 | 0 | 0 | 0 |
| **Total** | | **36** | **36** | **0** | **0** | **0** |

## Every test

| | Test | Area | Browser | Time |
|:-:|---|---|---|---:|
| ✅ | a new user can create an account and lands on the dashboard | Sign up, sign in and sessions | Desktop Chrome | 7.9s |
| ✅ | an existing user can sign in and sign out | Sign up, sign in and sessions | Desktop Chrome | 4.0s |
| ✅ | a wrong password shows a clear error and stays on the sign-in page | Sign up, sign in and sessions | Desktop Chrome | 2.4s |
| ✅ | the password can be shown and hidden | Sign up, sign in and sessions | Desktop Chrome | 1.4s |
| ✅ | an expired or invalid session sends the user back to sign in with a message | Sign up, sign in and sessions | Desktop Chrome | 2.0s |
| ✅ | add a habit, check in, and undo | Habits on the dashboard | Desktop Chrome | 8.1s |
| ✅ | duplicate habit names are rejected with a friendly message | Habits on the dashboard | Desktop Chrome | 3.8s |
| ✅ | edit a habit name and description | Habits on the dashboard | Desktop Chrome | 3.3s |
| ✅ | a habit scheduled on other days shows "Not scheduled today" and does not count today | Habits on the dashboard | Desktop Chrome | 3.3s |
| ✅ | presets set the schedule (Weekdays / Weekends / Every day) | Habits on the dashboard | Desktop Chrome | 2.8s |
| ✅ | time of day groups habits into coloured sections | Habits on the dashboard | Desktop Chrome | 2.5s |
| ✅ | pause a habit, see it in Paused habits, then resume it | Habits on the dashboard | Desktop Chrome | 4.0s |
| ✅ | delete a habit after confirming | Habits on the dashboard | Desktop Chrome | 3.7s |
| ✅ | a quick starter can be added in one tap | Habits on the dashboard | Desktop Chrome | 2.9s |
| ✅ | the "How Bluestreak works" guide can be hidden and reopened | Habits on the dashboard | Desktop Chrome | 3.3s |
| ✅ | a check-in appears in history as On Time with an Undo button | History & export | Desktop Chrome | 2.9s |
| ✅ | the status guide explains every status | History & export | Desktop Chrome | 2.6s |
| ✅ | a rest day shows in history and can be undone there | History & export | Desktop Chrome | 3.8s |
| ✅ | Export CSV downloads the history as a spreadsheet file | History & export | Desktop Chrome | 4.4s |
| ✅ | the status filter narrows the table | History & export | Desktop Chrome | 3.0s |
| ✅ | update the display name | Profile & settings | Desktop Chrome | 3.2s |
| ✅ | dark mode can be switched on and is remembered | Profile & settings | Desktop Chrome | 4.7s |
| ✅ | change password (wrong current password is rejected) | Profile & settings | Desktop Chrome | 5.3s |
| ✅ | "Download my history" on the profile page saves a CSV | Profile & settings | Desktop Chrome | 3.4s |
| ✅ | delete the account permanently | Profile & settings | Desktop Chrome | 3.7s |
| ✅ | arrows change the order and it is saved after a reload | Reorder habits | Desktop Chrome | 4.8s |
| ✅ | picking a time of day in reorder mode moves the habit to that section | Reorder habits | Desktop Chrome | 4.4s |
| ✅ | cancel leaves the order unchanged | Reorder habits | Desktop Chrome | 3.7s |
| ✅ | taking a rest day locks check-ins for every habit and shows how many are left | Rest days | Desktop Chrome | 4.1s |
| ✅ | new habits can still be added on a rest day, but not checked in | Rest days | Desktop Chrome | 2.9s |
| ✅ | undoing the rest day turns check-ins back on | Rest days | Desktop Chrome | 2.9s |
| ✅ | only 2 rest days per month are allowed | Rest days | Desktop Chrome | 1.2s |
| ✅ | requests without a token are refused | Security & privacy (API) | Desktop Chrome | 0.8s |
| ✅ | another user cannot read, change or delete someone else's data | Security & privacy (API) | Desktop Chrome | 2.0s |
| ✅ | bad input is rejected with 400, not a server error | Security & privacy (API) | Desktop Chrome | 0.7s |
| ✅ | bottom navigation works and habits can be checked in on a phone | Phone layout | Pixel 7 (mobile) | 2.9s |
