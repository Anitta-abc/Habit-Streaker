# Bluestreak API tests

The 4 API tests from the full Playwright suite, in one place. The results come from the latest full run on **23 Dec 2026** (36/36 passed). Nothing was re-run.

**4 tests · 4 passed · 0 failed · 0 flaky · 32 requests · 4.7 s**

![Bluestreak API test report](report-preview.png)

## Results

| # | Test | Type | What it sends | Expected | Result | Time |
|---|---|---|---|---|---|---|
| 1 | Requests without a token are refused | Authentication | `GET /api/habits/:userId` and `GET /api/me` with no token | 401 | ✅ Passed | 0.76 s |
| 2 | Another user cannot read, change or delete someone else's data | Authorization | 7 requests with another user's token, plus a reorder attempt | 403 | ✅ Passed | 1.98 s |
| 3 | Bad input is rejected with 400, not a server error | Input validation | Empty name, 81-character name, schedule day 9, invalid habit id, rest day in 2099 | 400 | ✅ Passed | 0.73 s |
| 4 | Only 2 rest days per month are allowed | Business rule | 3 rest days in the same month | 200, 200, then 400 | ✅ Passed | 1.25 s |

## Files

| File | What it is |
|---|---|
| [`api.spec.ts`](api.spec.ts) | The 4 test cases (the same code as in [`../tests`](../tests)) |
| [`API-Test-Report.html`](API-Test-Report.html) | A short report: what each test proves and every request it sends. Download it and open it in a browser. |
| [`../playwright.api.config.ts`](../playwright.api.config.ts) | Runs only these 4 tests and starts only the backend |

## How the requests are sent

Playwright's built-in API client, `APIRequestContext`, sends each request from the test straight to the Express REST API at `http://localhost:5000/api`. The login token goes in the `Authorization: Bearer <token>` header. The tests never open or click anything in the app.

The `api` helper that wraps the client is in [`../tests/fixtures.ts`](../tests/fixtures.ts). Each test signs up its own throwaway account and deletes it afterwards.

## Run only these 4

```bash
cd e2e
npm run test:api
```
