# Planeta 🌿

A multi-user plant care assistant. Take a photo of a plant, confirm which species it is, say where it lives (indoors, on a balcony or in a garden), and keep all your plants in one place.

The app UI is in Hebrew (right to left). Code, comments and docs are in English.

## Status

Built as a portfolio project in phases. See `CLAUDE.md` for the full plan.

| Phase | What | State |
|---|---|---|
| 1 | Photo upload and identification with Pl@ntNet | Done |
| 2 | Accounts, confirm and save plants, plants list, daily limits | Done |
| 3 | Care data and an LLM-written care plan | Done |
| 4 | Watering reminders (web push, email) and the watering log | Built; web push tested on an iPhone |
| 5 | Weather and watering-interval learning | Weather and interval suggestions built; the agent not yet |
| 6 | Evaluation of identification accuracy, deploy | Not built |

There is no demo mode and no sample data. Everything you see comes from a real account.

## What works today

- Sign up and log in (email and password, httpOnly cookie session).
- A visitor can upload a plant photo and sees only a teaser ("a match was found, 94%"), never the species. After signing up they get the held result without a second identification.
- Identification with [Pl@ntNet](https://plantnet.org): the top 3 candidates with reference photos and confidence. The user always confirms; nothing is accepted automatically. If none fits, they can type a name.
- Placement: indoor (window direction, light level), balcony (sun exposure, pot size) or garden (sun exposure), optionally in a shared planter or garden bed.
- A plants list with edit and delete, and a settings page (city, timezone, reminder time and channel).
- A watering interval per plant, taken from the care data when it gives a number of days, or typed by the user. The app never invents one.
- Weather adjustments for outdoor plants: rain postpones, heat pulls forward (see below).
- A suggested watering interval from your own answers (see below).
- On every plant: when it was last watered, when it is next due, and the answers (watered, still moist once due, dry). The "due today" screen lists only the due ones.
- One daily reminder per user at the time they chose, by web push or email, or none.
- A care panel per plant: care data for the species from [Perenual](https://perenual.com) (cached, shared between users) and a short Hebrew care plan written by an LLM (Anthropic) from that data and the plant's placement. The plan is marked as AI-written.
- When Perenual has no data for a species, the app says so. It does not invent care advice.
- Warnings computed by plain code, not by the LLM: pet and human toxicity (as reported by the database), and planter-mates with very different watering or light needs.
- A plan is marked stale when the placement changes, and the user decides whether to regenerate it.
- Daily limits to protect the shared Pl@ntNet quota and the Anthropic budget (see below).

## Tech

- **Client:** React 19, Vite, React Router. Plain CSS, mobile first, RTL.
- **Server:** Node.js, Express 5, Mongoose. Layers: routes, controllers, services, models.
- **Database:** MongoDB (Atlas).
- **Auth:** bcrypt password hashes, JWT in an httpOnly cookie.
- **Care data:** Perenual API, cached in MongoDB (`species_cache`) so each species costs at most one lookup per 30 days.
- **LLM:** Anthropic Messages API (`@anthropic-ai/sdk`) with JSON-schema structured output. The default model is Claude Haiku 5.5, changeable with `CARE_PLAN_MODEL`.
- **Reminders:** a one-minute timer inside the server; web push (`web-push`, VAPID, a service worker) and email through the Brevo HTTPS API.
- **Tests:** Vitest and supertest (server).

## How a request flows

1. The browser sends the photo to `POST /api/identify`. Vite proxies `/api` to the Express server in development.
2. Express applies rate limits, then multer checks the file (JPG or PNG, size limit) and keeps it in memory. Photos are never written to disk or stored.
3. For a logged-in user, a daily counter is spent, then the server calls Pl@ntNet (the API key stays on the server) and returns the top 3 candidates.
4. For a visitor, the server holds the real result under a random token (30 minutes, single use) and returns only a teaser. The hiding happens on the server, not in the UI.
5. The user picks a candidate, sets the placement, and the plant is saved with `POST /api/plants`. Every query on user data is filtered by the user id taken from the signed login cookie, never from the request body.

## How a care plan is made

1. After a plant is saved, the client calls `POST /api/plants/:id/care` in the background. The call is idempotent: a plan that already matches the placement is returned at no cost.
2. The server looks up care data for the species: the cache first, Perenual only on a miss. "Not found" and "plan restricted" answers are cached too, because the free plan allows only 100 requests a day.
3. No data means no plan and no LLM call.
4. Otherwise one LLM call is counted against the user's daily allowance, and the model gets only plant data (species, care facts, placement). No user id, email, name or city is ever sent.
5. The model must answer in a fixed JSON schema. The backend validates the shape, the lengths and that the text is Hebrew, and rejects anything else.
6. The plan is stored on the plant with a fingerprint of the placement it was written for. Change the placement and the plan shows as stale.
7. A short lock on the plant makes simultaneous requests produce one LLM call, not several.

`GET /api/plants/:id/care` only reads: it never calls an API that costs anything.

## How a reminder works

1. A plant gets an interval: the middle of the care data's "days between waterings" range, or a number the user types (which always wins). A plant with no interval is never due.
2. Every minute the server looks for users with due plants whose reminder time has passed in their own timezone.
3. Before sending, it inserts a row that is unique per user and local date, so each user gets at most one message a day. A failed send is not retried that day.
4. One short Hebrew message covers all due plants, sent by the user's channel. No LLM is involved.
5. The message opens `/due`. "Already watered" schedules the next date, "still moist" waits 2 more days, "dry" is logged and the plant stays due (answered early, it becomes due at once). These are fixed rules, not learning.

## How weather changes the schedule

Plain rules in code, using [Open-Meteo](https://open-meteo.com). No LLM, and nothing is learned.

- Saving a city in Settings looks up its coordinates once (city level, never an address).
- When a user's reminder time arrives, the server reads yesterday's and today's rain and today's highest temperature for that city. Forecasts are cached for 3 hours.
- **Rain:** 5 mm or more (yesterday and today together) postpones a due, rain-exposed plant by 2 days. Gardens count as exposed, balconies only if the user ticked "exposed to rain".
- **Heat:** at 32°C or more, an outdoor plant due within a day is included today, unless it was watered today.
- The plant shows why it moved. The user's next answer removes the note.
- If the city is unknown or the service is down, reminders go out as without weather.
- The three numbers are first guesses, not horticultural advice. They are constants in `watering.service.js`.
- Adjustments happen when the reminder runs, so users who turned reminders off get none.

## How the interval suggestion works

A fixed rule (a moving average), **not machine learning**.

- A cycle is the time from one watering to the next.
- Dry, or watered, before the due date: the cycle counts as the days until then.
- "Still moist" before watering: it counts as the days until the watering.
- Anything else, such as watering on time or late, counts as the current interval. Being busy is not evidence that a plant can wait.
- The suggestion is the average of the last 3 cycles since the interval last changed, ignoring cycles that rain postponed.
- The app only suggests. The interval changes when the user accepts.
- Known limit: a cycle shortened by the heat rule still counts, which may pull summer suggestions slightly shorter.

### Reminders on an iPhone

Web push needs HTTPS, and on iOS (16.4 or later) the app must first be added to the Home Screen: open the site in Safari, Share, "Add to Home Screen", open Planeta from the icon, log in, then turn reminders on in Settings. Tested on an iPhone against the deployed app (December 2026): the test notification, the tap opening `/due`, and the scheduled daily reminder.

## Setup

You need:

- **Node.js 24** (what it is developed on)
- A **MongoDB Atlas** database (the free tier is enough)
- A **Pl@ntNet API key** from [my.plantnet.org](https://my.plantnet.org)
- A **Perenual API key** from [perenual.com](https://perenual.com/user/developer) (free plan)
- An **Anthropic API key** from the [Claude Console](https://console.anthropic.com), with prepaid credit. Without credit the API answers "credit balance is too low" and care plans fail with a Hebrew "unavailable" message

```bash
npm run setup
```

This installs the root, `server/` and `client/` dependencies.

Then create the server config:

```bash
cp server/.env.example server/.env
```

Fill in `server/.env`. Never commit it.

| Variable | Meaning |
|---|---|
| `PLANTNET_API_KEY` | Your Pl@ntNet key |
| `MONGODB_URI` | Atlas connection string for the app database |
| `JWT_SECRET` | A long random string. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `MONGODB_TEST_URI` | A **separate** database for tests. Its name must contain "test" |
| `PORT` | Server port (default 4000) |
| `CLIENT_ORIGIN` | Where the client runs (default `http://localhost:5173`) |
| `MAX_IMAGE_MB` | Largest accepted photo (default 5) |
| `JWT_EXPIRES_DAYS` | Login lifetime in days (default 7) |
| `COOKIE_SECURE` | `true` in production (HTTPS only) |
| `VISITOR_DAILY_LIMIT` | Identifications per IP per day without an account (default 3) |
| `USER_DAILY_IDENTIFY_LIMIT` | Identifications per logged-in user per UTC day (default 10) |
| `IDENTIFY_KILL_SWITCH` | `true` turns identification off for everyone |
| `PERENUAL_API_KEY` | Your Perenual key, for care data |
| `CARE_CACHE_DAYS` | How long a cached species answer is trusted (default 30) |
| `ANTHROPIC_API_KEY` | Your Anthropic key, for care plans |
| `CARE_PLAN_MODEL` | Model for care plans (default `claude-haiku-5-5`) |
| `USER_DAILY_LLM_LIMIT` | Care plans per logged-in user per UTC day (default 20) |
| `LLM_KILL_SWITCH` | `true` turns care-plan generation off for everyone |
| `SCHEDULER_ENABLED` | `false` stops the reminder timer |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Web push keys. Generate once with `npm --prefix server run vapid`. Changing them breaks existing subscriptions |
| `VAPID_SUBJECT` | A contact URL or `mailto:` sent to the push services |
| `BREVO_API_KEY` | A Brevo **API** key (starts with `xkeysib-`, not an SMTP key) |
| `EMAIL_FROM` | A sender address verified in Brevo |
| `EMAIL_FROM_NAME` | Sender name (default `Planeta`) |
| `APP_URL` | Public address of the app, used for links in emails (default `CLIENT_ORIGIN`) |

## Run

```bash
npm run dev
```

One command starts the server (port 4000) and the client (port 5173), with both outputs in one terminal. Open http://localhost:5173. Press Ctrl+C to stop both.

## Test

```bash
npm test
```

Runs the server tests. Pl@ntNet, Perenual, the LLM, push and email are all mocked, so tests never spend real quota or money.

**Warning:** the database tests **delete everything** in the database named by `MONGODB_TEST_URI`. They refuse to run unless its name contains "test". Without `MONGODB_TEST_URI`, those tests are skipped and only the tests that need no database run. There are no client tests yet.

## Build

```bash
npm run build
```

Builds the client into `client/dist`.

## Deploy (Render)

One web service serves both the API and the built client.

| Setting | Value |
|---|---|
| Build command | `npm --prefix server install && npm --prefix client install --include=dev && npm run build` |
| Start command | `npm --prefix server start` |
| Health check path | `/api/health` |
| Node version | from `.node-version` |

- Set the variables from the table above in the Render dashboard (no `.env` file there). Also set `TRUST_PROXY=1`, `COOKIE_SECURE=true`, and `APP_URL` and `CLIENT_ORIGIN` to the service's address.
- Use a database separate from your local one, or both servers send reminders to the same users. Allow Render's [outbound IP ranges](https://render.com/docs/static-outbound-ip-addresses) in Atlas.
- [Free web services](https://render.com/docs/free) sleep after 15 minutes without traffic, which stops reminders.

## Daily limits

The Pl@ntNet free quota is shared by everyone, so:

- Visitors: 3 identifications per IP per day.
- Logged-in users: 10 per day (UTC), counted before the Pl@ntNet call because failed requests may still use credits. The page shows how many are left.
- A kill switch (`IDENTIFY_KILL_SWITCH`) disables identification for everyone.
- Users never see how much of the shared quota remains.
- Care plans: 20 LLM calls per user per UTC day, counted before the call. A second kill switch (`LLM_KILL_SWITCH`) stops all LLM calls.
- Perenual's free plan allows 100 requests a day. The server stops calling it when few are left and serves cached answers.

## Known limitations

- Photos are not stored. After sign-up the visitor's photo is gone and only the candidates remain.
- HEIC photos (some iPhones) are rejected; Safari usually converts them to JPEG on upload.
- No password reset and no email verification yet.
- A manually typed plant name is stored as given and is not matched to a species. A non-Latin name (such as a Hebrew one) gets no care data.
- Perenual's free plan misses some common plants (for example the ZZ plant and mint). Those plants show "no care data" instead of a guessed plan. A better source or fallback is a later decision.
- A care plan takes about 15 to 20 seconds to generate. There is no progress indicator beyond a "preparing" message and no polling.
- The Haiku model sometimes adds a small tip that goes slightly beyond the data. Switch `CARE_PLAN_MODEL` to Sonnet for more careful wording at about 12 times the cost.
- No linter is set up yet.
- The reminder timer runs inside the server process, so a host that puts the server to sleep stops reminders. To be solved at deploy time.
- Email is the default channel, and stopping it requires logging in (Settings). There is no one-click unsubscribe.
- Brevo's free plan allows 300 emails a day for all users together.
- The app icons are placeholders.

## Privacy

- Stored: email, password hash, city (and its coordinates), timezone, your plants, your watering answers and, if you turn push on, the device's push subscription. Photos are not stored.
- Sent to other services: the photo to Pl@ntNet; the species name to Perenual; your city name, and then its coordinates, to Open-Meteo; plant data (no personal details) to Anthropic; your email address and the reminder text, including plant names, to Brevo. Push messages go through the browser vendor's push service with the content encrypted.
- There is no account deletion yet.

## Attribution

Plant identification by [Pl@ntNet](https://plantnet.org). Care data from [Perenual](https://perenual.com). Care plans are written by Anthropic's Claude from that data. Weather data by [Open-Meteo.com](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); city locations from [GeoNames](https://www.geonames.org). Open-Meteo's free API is for [non-commercial use](https://open-meteo.com/en/terms) only.

Before this app is opened to the public, these must be checked (planned for Phase 6): Pl@ntNet's terms for hosted, multi-user apps and for caching, and Perenual's terms for commercial use and data storage.
