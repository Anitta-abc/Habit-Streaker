# Bluestreak

Bluestreak is a timezone-aware habit tracker. The React client talks to the Express API in the sibling `server` project.

## Project Structure

```text
habit-tracker/
├── client/   # React frontend
├── server/   # Express API and MongoDB backend
└── e2e/      # Playwright end-to-end tests
```

## Run locally

From `server`, create a `.env` file:

```env
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_long_random_secret
PORT=5000
```

Then start both projects in separate terminals:

```bash
cd server
npm install
npm run dev
```

```bash
cd client
npm install
npm run dev
```

The client runs at `http://localhost:5173` and uses `http://localhost:5000/api` by default. Set `VITE_API_URL` when the API is hosted elsewhere.

## Local-day rules

The server converts each UTC check-in instant into the user’s IANA timezone and stores the resulting `YYYY-MM-DD` local date. A habit can be checked in once per local day. Future dates, dates before habit creation, and backfills older than seven days are rejected by the API.

Account streaks count perfect local days, meaning every habit that existed on that day was completed. A current streak can end today or yesterday. The longest streak is displayed after seven consecutive perfect days; an expired backfill miss starts a new streak run.
