# ApresTable: implementation plan

A small installable web app to note, at each meal, what you eat and how you have felt since the last one. One account per person, French and English, data in SQLite, export ready for an LLM.

Status: phases 1 to 7 are built. Phase 8 is waiting for the server. See section 12.

## 1. Decisions

| Topic | Decision |
|---|---|
| Address | `https://aprestable.cedric-jung.eu`, after a first version on `http://localhost:8766` |
| Accounts | Two administrators to begin with. They can allow other addresses from the settings screen. An account is created at first login |
| Development | In Docker |
| Node | Version 26 |
| HTTPS | Caddy, set up by you. It is not part of this project |

The README promises data "stored locally on your device with no mandatory account". Accounts and a SQLite database mean the data now lives on your server. The README is corrected in phase 8.

## 2. What the user sees

### Main screen

There is one main screen. It opens on today, with the nearest meal already selected.

```
┌────────────────────────────────────────┐
│ Aujourd'hui                     ⬇   ⚙  │  export, settings
│ ‹        lundi 28 décembre ⌄         › │  day by day, or tap for the month
│                                        │
│  lun  mar  mer  jeu  ven  sam  dim     │
│ [28]  29   30   31    1    2    3      │
│  ●●                                    │  one dot per meal
│                                        │
│ [Symptômes][Selles][Médicaments][Sport]│
│ [🌅 Petit-déj ✓] [☀ Déjeuner] [🌙 Dîner]│
│ [🍎 16:00 · Pomme] [+ Ajouter un snack]│
│                                        │
│ 🍴 Ce que je mange                     │
│ ┌────────────────────────────────────┐ │
│ │                                    │ │
│ └────────────────────────────────────┘ │
│ (+ Café) (+ Tartines) (+ Croissant) …  │  suggestions, one tap
│                                        │
│ ♥ Depuis le dernier repas              │
│   Petit-déj : café, tartines           │  reminder, if filled in
│    😄    🙂    😐    🙁    😣          │  green to red
│ ┌ Un détail ? (facultatif) ──────────┐ │
│ └────────────────────────────────────┘ │
│                                        │
│ 🌡 Malade, hors digestion        ( ○)  │
│ 🛏 Sommeil depuis        −   0 h   +   │
│                                        │
│              ✓ Enregistré              │
│▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│
│▓ Chronologie du jour                  ▓│  dark background, swipe for another day
│▓ Aujourd'hui                          ▓│
│▓  8:30 ● Petit-déj : café, tartines   ▓│
│▓ 14:10 ● Ballonnements 4/10 · Moyen 🗑 ▓│
│▓ 15:05 ● Selles : saucisse lisse    🗑 ▓│
└────────────────────────────────────────┘
```

The calendar combines the two reference apps:

- **From FoodLog:** the "Aujourd'hui" title, the date that opens the calendar, and the strip of seven days.
- **From OpenNutriTracker:** the month grid with coloured dots under each day, and the selected day shown below it.
- **Left out:** streaks, calories, trends, bottom tabs, the "+" button and extra categories.

### Fields for each meal

| Field | Control | Starting value |
|---|---|---|
| `food` | Text area | Empty |
| `feeling` | Five faces, green (5) to red (1). Tap again to clear | None |
| `feeling_note` | Small text area, optional | Empty |
| `external_sickness` | Switch with a thermometer icon | Off |
| `sleep_hours` | − / + in steps of 0.5 h, with a bed icon | 8 for breakfast, 0 for lunch and dinner |
| `time` | Optional. Five one-tap times around the usual hour (tap again to clear), or a field for the exact minute | Not set. The usual hour is shown as "vers 12:00" |
| `skipped` | A box under the food, "J'ai sauté ce repas". Once ticked, the food and time fields disappear, but how one felt and slept can still be noted. Unticking it brings back what was typed | Not ticked, or ticked if the meal is usually skipped (settings) |

### Snacks

A button under the three meals adds a snack, as many as wanted per day. A snack only asks what was eaten and when: how it went is asked at the next meal. On today's page the time starts at the current one, on other days it starts empty. It has a bin to delete it, and shows as a small ring after the day's dots in the calendar.

### Food suggestions

One line of buttons under the food, for meals and snacks. A tap writes the food without opening the keyboard, or without closing it.

- **Empty field:** the foods usually eaten at this meal.
- **While writing:** the end of the word or of the group of words. "pat" gives "pâtes" and "pâtes au saumon"; "saum" also gives "pâtes au saumon". Accents, capitals and plurals do not matter.
- **After a complete food:** those often eaten with it, added with the separator already used (a comma or a new line).

How it is worked out, in `web/suggestions.ts`:

1. Each past meal is cut into items at commas, new lines, "et", and so on. The words and the groups of up to five words that come back are learned. Those always seen inside the same longer one are dropped: "légumes" is not suggested if it is always "soupe de légumes".
2. Each past meal votes for the foods it contains. It counts more if it is recent (half as much after 45 days), if it is the same meal of the day, and if it shares foods with what is already written.
3. It learns from the last 400 meals on the device, for which the last 120 days are downloaded once per start.

**List of common foods.** About 700 per language in `server/foods/`, easy to edit, for new users and rare dishes. The user's own foods always come first. The device downloads the list once and only asks whether its version has changed, so nothing is sent while typing and it works offline. The beginnings of all the words are sorted, so finding one takes about ten comparisons: a suggestion takes 0.1 ms for the list, and a key about 20 ms in total with three years of meals.

The settings can turn off the suggestions, or only the list.

### Symptoms, stools, medication and physical activity

Four buttons in one row above the meals, without their text on a narrow screen, each open a sub page. The meals and snacks come below them, right above the form that they change:

- **Symptoms:** eleven common ones and a field for another. Several can be chosen at once, and each needs its own intensity from 1 to 10.
- **Stools:** one of the seven shapes of the Bristol scale, and an optional remark. No photos.
- **Medication:** its name, with the dose in the same text. Those already noted are one tap away, the most usual first, and several can be chosen at once.
- **Sport:** nine common activities and a field for any other, which is then one tap away. The duration is optional: 15 min to 1 h 30 in one tap, or any number of minutes.

The time is the current one unless the user sets another. As for a snack, on a past day it starts empty, and it has to be chosen before saving.

In the timeline, tapping one of them opens it again to change anything, time included, on any day. A bin next to it deletes it in two taps, as it is easy to touch while scrolling.

### Timeline of the day

At the very end of the page, on a dark background: everything noted on the selected day, in the order it happened. A meal without a time is placed at its usual one and shown as "vers 12:00". A skipped meal is shown as "Repas sauté", with "comme d'habitude" if it comes from the settings. A dinner after midnight ends the evening, and a snack without a time comes last.

Swiping it to the right slides to the previous day, to the left to the next one, up to today. Its title gives the day, as the top of the page may be out of sight, and it stays at the same place on the screen.

### Behaviour

- **Nearest meal.** The reference times are the usual hours of the settings, 8:00, 12:00 and 19:00 to begin with, on the phone's clock. That gives breakfast before 10:00, lunch from 10:00 to 15:29, and dinner from 15:30. The app always opens on the current date, so at 00:30 it shows the new day's breakfast; yesterday is one tap away.
- **Usual hours.** They decide which meal opens, the "vers 12:00" hint and the one-tap times. The usual hour is stored with the meal when something is noted, so changing it later does not move past meals.
- **Meals usually skipped.** The box is already ticked. Nothing is stored for it, but as soon as something else is noted that day, the meal counts as skipped in the timeline and in the exports (today, only once its usual hour has passed). A day without any entry stays empty: the app was probably not used. Turning the habit on or off applies from today; past days keep what was usual then.
- **Coming back to the app.** A phone can keep an installed app in memory for days. If the date has changed, or after 30 minutes in the background, it returns to today and the nearest meal.
- **No save button.** Changes save on their own and "Enregistré" appears. Opening a meal without changing anything saves nothing.
- **Forgotten meals are fine.** No field is required, there are no warnings, and reminders are off until the user turns them on. Any past day can be filled in later. Future days are disabled.
- **Clearing a meal** back to its starting values removes it.
- **Suggestion to install.** On a phone, when the app is open in a browser, a card on the login screen and under the calendar suggests installing it. Android browsers say whether it can be installed and is not yet: the card then has a button. An iPhone has no such button, so the card explains the two steps. Closing it hides it for 30 days on that device.
- **Calendar dots.** Up to three per day, one per meal, in the colour of the face. Grey means filled in without a face, and no dot means not filled in.

### Other screens

- **Login:** email, then the 6-digit code.
- **Export:** a small panel with three choices, Markdown (for an LLM), CSV and JSON.
- **Settings, "Mes habitudes":** for each meal, its usual hour and a "Sauté d'habitude" switch. See below.
- **Settings, "Rappels":** a switch for this device and, once on, one button per meal. See [section 10](#10-reminders).
- **Settings, "Suggestions":** a switch for the suggestions and, once on, one for the list of common foods.
- **Settings:** language, reload the cache (as in domotic-center), log out.
- **Settings, for administrators only:** "Personnes autorisées", the list of allowed addresses, with a field to add one and a bin icon to remove one. The two administrators appear in the list but can't be removed there.

### Look

- Main colour is a dark cyan, `#0e7490`, with `#155e75` for emphasis and `#ecfeff` as a pale background. White text on `#0e7490` has a contrast of 5.4:1, above the 4.5:1 accessibility minimum.
- Faces: `#15803d`, `#4d7c0f`, `#a16207`, `#c2410c`, `#b91c1c`. Each face also has its own expression and a text label, so colour is never the only cue.
- The icons are drawn for this project, one editable SVG file each in `web/icons/`. The emojis above are only placeholders.
  - Interface icons use a 24 × 24 grid, 2 px lines and `currentColor`, so the app sets their colour. `face-1.svg` to `face-5.svg` match the values of `feeling`.
  - The build includes these files directly in the app. Editing one is enough to change it on screen, and they work offline.
  - `app-icon.svg` is the installed app's icon and `favicon.svg` the browser tab's.
- System fonts, so nothing is loaded from Google.
- Designed for a phone first, with touch targets of at least 44 px.

## 3. Technical choices

| Topic | Choice | Why |
|---|---|---|
| Server | TypeScript run directly by Node 26, using `node:http` | Node 26 runs TypeScript without a build step. |
| Database | `node:sqlite`, Node's native driver | As requested. Nothing to compile for the server's ARM processor. |
| Frontend | TypeScript without a framework, bundled by esbuild | Same approach as domotic-center, for a handful of screens. |
| Email | `nodemailer` | Node has no built-in SMTP. This is the only runtime dependency, and it has none itself. |
| Tests | `node:test` | Built in. |

Development dependencies are `typescript` (type checking only), `esbuild`, `sharp` (turns the app icon into PNG), `@types/node` and `@types/nodemailer`.

In Node 26, running TypeScript is marked stable, but `node:sqlite` is still a release candidate, so all database code stays in one file. The tables below, saving over an existing meal, and the database's rejection of invalid values were tested on Node 26.15.1.

### Docker

The image is based on `node:26-alpine`, which exists for both your PC and the server's ARM processor. Two Compose files, as in domotic-center:

| File | Use | Database |
|---|---|---|
| `docker-compose.yml` | Server | `./data` folder, easy to back up |
| `docker-compose.dev.yml` | Added on your PC for development | Docker volume, because SQLite can be unreliable in a Windows folder shared with a container |

Start development, then open `http://localhost:8766`:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml watch
```

- Changes in `server/`, `shared/` and `web/` are copied into the container, which rebuilds the frontend and restarts. A change in `package.json` rebuilds the image.
- Tests and type checks also run in the container, so they use Node 26 even though the PC has Node 24.
- `config.json` is mounted read-only and is never part of the image.
- The port is only open on the machine itself (`127.0.0.1`), in development and on the server.

### Files

```
Dockerfile  docker-compose.yml  docker-compose.dev.yml
config.example.json     committed, no secrets
config.json             ignored by git
data/                   ignored by git, holds the database
dist/                   ignored by git, built frontend
server/
  main.ts               startup and shutdown
  config.ts             reads and checks config.json
  db.ts                 schema and every SQL query
  auth.ts               codes and tokens
  mailer.ts             login email, French and English
  routes.ts             API and static files
  export.ts             Markdown, CSV, JSON
  foods.ts  foods/      common foods, one list per language
  push.ts               encrypts and sends notifications
  reminders.ts          decides when, and what they say
shared/
  meals.ts              types, starting values, validation
  habits.ts             usual hours, reminders wanted, meals usually skipped, nearest meal
  events.ts             symptoms, stools, medication and physical activity, chronological order
  days.ts               days, weeks and months
  api.ts                types shared by the server and the app
web/
  index.html  styles.css  manifest.webmanifest
  icons/                one SVG per icon (done)
  app.ts                startup and navigation
  login.ts  day.ts  calendar.ts  settings.ts
  events.ts  timeline.ts
  swipe.ts              slides from one day to another
  install.ts            suggests installing the app on phones
  suggestions.ts        what to suggest while a meal is written
  common-foods.ts       the list of common foods on this device
  reminders.ts          permission and address of this device
  store.ts              local copy, pending changes
  api.ts                calls to the server
  dom.ts                small helpers to build the page
  icons.ts              loads the SVG files
  i18n/fr.ts  i18n/en.ts  i18n/index.ts
  sw.ts                 becomes /sw.js
scripts/build.ts
test/
```

## 4. Configuration and email sender

`config.json` keeps the shape of the `auth` section in domotic-center, with `admins` instead of `mails`:

```json
{
  "server": { "host": "0.0.0.0", "port": 8766 },
  "database": "data/aprestable.db",
  "auth": {
    "admins": ["you@example.com"],
    "sender": { "user": "robot@gmail.com", "pass": "gmail-app-password" },
    "smtp": { "host": "smtp.gmail.com", "port": 587 },
    "jwt_secret": "a-long-random-secret",
    "otp_ttl_minutes": 5,
    "token_validity_hours": 8760
  }
}
```

`0.0.0.0` is needed inside a container. Docker is what keeps the port private to the machine.

Unlike domotic-center, this file must never be committed, because the README presents ApresTable as open source. The order matters:

1. Commit `.gitignore` with `config.json`, `data/`, `dist/` and `node_modules/`.
2. Check that `git check-ignore config.json` prints the file name.
3. Only then create `config.json`, copying `auth.sender` and `auth.smtp` from `../domotic-center/config.json` without displaying the values.
4. Generate a **new** `jwt_secret`. With a shared secret, an ApresTable login would also be accepted by domotic-center, which opens the garage doors.
5. Put the two administrator addresses in `admins`. They are not written in this plan, for the same reason.

`.dockerignore` lists `config.json` and `data/` too, so neither ends up in the Docker image.

## 5. Login and accounts

### Kept from domotic-center

- Email, then a 6-digit code valid for 5 minutes, single use, cancelled after 5 wrong attempts.
- Codes held in memory only.
- A signed token (HS256 JWT) valid for one year, stored in `localStorage` and sent as `Authorization: Bearer`.
- The same answer whether or not an address is allowed.
- The same endpoints: `/api/auth/request`, `/api/auth/verify`, `/api/auth/me`.

### Changed

| In domotic-center | In ApresTable |
|---|---|
| Allowed addresses are only in `config.json` | Administrators are in `config.json`. The other addresses are in the database and managed from the settings screen |
| Everyone shares the same data | A `users` row is created at first login, and every query is limited to that user |
| Removing an address leaves its token valid for up to a year | Each request checks that the address is still allowed |
| No limit on requested codes, and each new code resets the 5 attempts | One code per minute and five per hour for each address |
| A failed email is ignored without a trace | The error is written to the server log |
| Starting offline shows the login screen, because a network failure is treated like a refused token | Only a real refusal (401) logs you out |
| The token is also accepted in the URL | Header only |
| Email in French | Email in the user's language |

### Allowed addresses

- An address can log in if it is an administrator or in the `allowed_emails` table.
- Only the two administrators can see or change the list. People they add get a normal account and can't add others.
- Administrators see addresses only, never anyone else's meals.
- Removing an address blocks it immediately, even if the person is logged in. Their meals are kept and come back if the address is added again.
- No invitation is sent: the administrator tells the person to go to the site and log in.
- The login screen says "if this address is allowed, a code is on its way", so someone who is not on the list isn't left waiting without a hint.

## 6. Data

```sql
CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  lang          TEXT NOT NULL CHECK (lang IN ('fr','en')),
  habits        TEXT,                   -- JSON: usual hours and skipped meals, NULL until they are set (schema version 7)
  suggestions   TEXT,                   -- JSON: suggestions wanted, NULL until they are set (schema version 10)
  created_at    TEXT NOT NULL,
  last_login_at TEXT NOT NULL
) STRICT;

CREATE TABLE allowed_emails (
  email      TEXT PRIMARY KEY,          -- lower case, no spaces
  added_by   INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE meals (
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day               TEXT NOT NULL,      -- 'YYYY-MM-DD', the user's local date
  slot              TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner') OR slot GLOB 'snack-?*'),
  food              TEXT NOT NULL DEFAULT '',
  feeling           INTEGER CHECK (feeling BETWEEN 1 AND 5),   -- 5 = very good
  feeling_note      TEXT NOT NULL DEFAULT '',
  external_sickness INTEGER NOT NULL DEFAULT 0 CHECK (external_sickness IN (0,1)),
  sleep_hours       REAL NOT NULL DEFAULT 0 CHECK (sleep_hours BETWEEN 0 AND 24),
  skipped           INTEGER CHECK (skipped IN (0,1)), -- NULL until the user says it (schema version 7)
  time              TEXT,               -- 'HH:MM' (added in schema version 2)
  time_prefilled    INTEGER NOT NULL DEFAULT 0 CHECK (time_prefilled IN (0,1)), -- 1 when the app filled in the time (schema version 4)
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (user_id, day, slot)
) STRICT, WITHOUT ROWID;
```

Symptoms and stools were added in schema version 5, medication in version 9, physical activity in version 11. A row is exactly one of the four:

```sql
CREATE TABLE events (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,             -- made by the device, so that sending twice records once
  day        TEXT NOT NULL,
  time       TEXT NOT NULL,             -- 'HH:MM'
  time_prefilled INTEGER NOT NULL DEFAULT 1 CHECK (time_prefilled IN (0,1)), -- 0 when the user set the time (schema version 6)
  symptom    TEXT,                      -- a known one such as 'bloating', or the user's own words
  intensity  INTEGER CHECK (intensity BETWEEN 1 AND 10),
  stool_type INTEGER CHECK (stool_type BETWEEN 1 AND 7),       -- Bristol scale
  stool_note TEXT,
  medication TEXT,                      -- the user's own words, up to 100 characters (schema version 9)
  activity   TEXT,                      -- a known one such as 'running', or the user's own words (schema version 11)
  duration_minutes INTEGER CHECK (duration_minutes BETWEEN 1 AND 999), -- NULL when not given
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
```

Reminders were added in schema version 8:

```sql
CREATE TABLE devices (
  endpoint    TEXT PRIMARY KEY,         -- the browser's address at its push service
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh      TEXT NOT NULL,            -- the browser's keys, to encrypt for it
  auth        TEXT NOT NULL,
  site        TEXT NOT NULL,            -- address of the app, given to the push service as a contact
  time_zone   TEXT NOT NULL,            -- such as 'Europe/Paris'
  reminded_at TEXT NOT NULL,            -- 'YYYY-MM-DD HH:MM' on the device's clock: nothing earlier is left to send
  created_at  TEXT NOT NULL
) STRICT;

CREATE TABLE secrets (
  name  TEXT PRIMARY KEY,               -- 'push': the key that signs notifications, made at the first start
  value TEXT NOT NULL
) STRICT;
```

- A forgotten meal simply has no row.
- The phone sends its own date and the server never works out "today", which avoids time zone errors.
- `PRAGMA user_version` holds the schema version, for later changes.
- WAL mode and foreign keys are switched on at startup.

## 7. API

Answers keep the domotic-center shape: `{ "ok": true, … }` or `{ "ok": false, "error": "code_expired" }`. Errors are codes that the app translates.

| Method and path | Purpose |
|---|---|
| `POST /api/auth/request` | `{ email, lang }`: sends the code |
| `POST /api/auth/verify` | `{ email, code, lang }`: returns the token, creates the account if needed |
| `GET /api/auth/me` | Email, language, habits, suggestions wanted, and whether the user is an administrator |
| `PATCH /api/me` | `{ lang?, habits?, suggestions? }`: changes one or several of them |
| `GET /api/foods/:lang?known=…` | The list of common foods, or `null` if `known` is already its version |
| `GET /api/meals?from=…&to=…` | Meals and events (symptoms, stools, medication, physical activity) between two dates |
| `PATCH /api/meals/:day/:slot` | Saves the fields that changed, or removes the meal if everything is back to its starting value |
| `PUT /api/events/:id` | Records a symptom, a stool, a medication or a physical activity, or corrects it. Its day and kind can't change |
| `DELETE /api/events/:id` | Deletes it |
| `GET /api/reminders` | The public key that browsers subscribe with |
| `PUT /api/reminders` | `{ endpoint, p256dh, auth, time_zone, confirm }`: adds or updates this device. With `confirm`, it is only kept if a first notification goes through |
| `DELETE /api/reminders` | `{ endpoint }`: removes this device |
| `GET /api/export?format=md\|csv\|json&today=…&time=…&from=…&to=…` | The user's data, dated with the user's own day and time. `from` and `to` are optional: without them, everything |
| `GET /api/allowed-emails` | Administrators: the list |
| `POST /api/allowed-emails` | Administrators: `{ email }`, adds an address |
| `DELETE /api/allowed-emails/:email` | Administrators: removes an address |

The server itself refuses the last three to anyone who isn't an administrator; hiding the section on screen is not enough.

For meals, it checks that the date exists, the meal name is known, the face is 1 to 5 or empty, sleep is 0 to 24 in half hours, and each text is at most 4,000 characters.

User text is always displayed as text, never as HTML. A `Content-Security-Policy` header limits the page to its own files.

## 8. Languages

- `fr.ts` and `en.ts` share one type, so a missing translation fails the type check.
- **First visit:** the browser's language decides. French if it starts with `fr`, otherwise English.
- **First login:** that language is saved with the account. Later logins use the saved one, on any device.
- **Settings:** changing it applies immediately and is saved to the account.
- Dates use the browser's built-in formatting. Weeks start on Monday in both languages.

## 9. Service worker and offline use

`sw.ts` follows the domotic-center `sw.js`: one versioned cache, old caches deleted on activation, pages from the network first, other files from the cache first, and `/api/` never touched. The page also reloads once when a new version takes over.

Two changes:

- **Version number.** It is calculated from the built files instead of the git commit. There is no file to modify at each deployment, and it works in Docker, where git is absent.
- **Error pages.** The original caches any page it receives, including a server error. Only successful pages are cached here.

Both work on `http://localhost`, so they can be tested on the PC before the domain is ready.

Offline entry is handled by the app rather than the service worker:

1. Each change is written to `localStorage` first, then sent. Nothing is lost if the phone closes the app.
2. Unsent changes go out when the connection returns or at the next launch. Until then the screen shows "Enregistré sur cet appareil".
3. Months already viewed stay readable offline.
4. Logging out erases this local copy. If changes are still unsent, the app asks first.

Only the fields that changed are sent. If the same field is edited on two devices, the last version to reach the server wins, and the other fields are kept.

## 10. Reminders

A notification at the usual hour of a meal, through Web Push. It works with the app closed.

- **Two settings.** The switch belongs to the device, because each browser gives its own permission. The choice of meals and their hours belong to the account, so they are the same everywhere.
- **When.** The server looks every minute, on the clock of each device. The device gives its time zone, and updates it when the app is opened, so reminders follow a trip or a clock change.
- **When not.** Nothing is sent if the meal is already noted, or if the person is no longer allowed. A meal usually skipped has no reminder to begin with, but its button can be turned on. After a restart or a failure, a reminder can be up to 10 minutes late, never more. A phone that is off keeps it for an hour.
- **Tapping it** opens the app on that meal, offline too.
- **Turning it on** sends a first notification. If it does not go through, the switch stays off and says why. Google can take a few seconds to know a new browser, so it is tried again for 10 seconds.
- **Logging out** removes the device. A browser that no longer accepts notifications is removed at the next reminder.
- **Privacy.** Google, Mozilla, Microsoft or Apple deliver the message, but it is encrypted for the browser. They only see that something was sent, and when. The text never says what was eaten.
- **No new dependency.** The encryption (RFC 8291) and the signature (RFC 8292) use `node:crypto`, and a test checks them against the example of the standard. The server only sends to the four push services it knows.
- **Limits.** It needs HTTPS, except on `localhost`, and the server needs to reach the internet. On an iPhone, the app has to be on the home screen first.

## 11. Export

The button downloads the whole history, unless a period is chosen: the last 7, 30 or 90 days in one tap, or any dates. Both ends are included, and either can be left empty. The next export starts again with everything. On phones that support it, the share sheet opens instead, so the file can go straight to another app.

- **Markdown:** a short explanation of the fields and scale, then one section per day. Meant to be pasted into an LLM.
- **CSV:** one line per meal or event, in chronological order, UTF-8 with a marker so Excel shows accents correctly.
- **JSON:** the same data, with a version number and a description of the fields.

Every format uses the same field names. The Markdown and JSON explanations include two points an LLM would otherwise get wrong:

- A missing meal means "not noted", not "skipped". A skipped meal is there, with `skipped` set to `true`.
- Sleep is prefilled (8 h at breakfast, 0 otherwise), so an 8 may simply not have been changed.

Every format also gives a `time` and a `time_set_by_user`. When the user has not set a time, `time` is the usual one (from the settings, otherwise 08:00, 12:00 or 19:00) and `time_set_by_user` is `false`. A snack, a symptom or a stool gets the time at which it was noted, also with `false`, or an empty `time` for a snack if that is unknown. The fields it does not ask for are empty.

A skipped meal has no time. `skipped_set_by_user` is `true` when the user ticked or unticked the box, and `false` when it comes from the settings.

Symptoms, stools, medication and physical activity have their own fields: `symptom`, `intensity`, `stool_type`, `stool_note`, `medication`, `activity` and `duration_minutes`. In Markdown and CSV they are placed among the meals, in JSON they have their own lists.

With a chosen period, the Markdown and JSON files say so, as what is missing may only be outside it. The name of every file has both dates.

The CSV has no explanation, since extra lines would break it in a spreadsheet.

## 12. Phases

Each phase ends with something that can be checked. Phases 1 to 7 run on `http://localhost:8766`.

Phases 1 to 7 are built and checked, except one point of phase 3: Gmail accepts the login of the sender account, but no real code has been sent yet. In phase 8, the README is corrected and the server image is ready.

| Phase | Content | Done when |
|---|---|---|
| 1. Base | `.gitignore`, project setup, Docker, configuration, email sender copied (section 4) | The app answers on localhost from the container, a code change shows up without a manual restart, and `git status` does not show `config.json` |
| 2. Database | Schema and queries | Tests pass, including: one user can never read or change another's meals. Data survives recreating the container |
| 3. Login | Codes, tokens, email, accounts, allowed addresses | A real code arrives by email and logs you in; tests cover expiry, attempts, limits, a removed address, and a normal user being refused access to the list |
| 4. Meals API | Read, save, clear | Tests pass for valid and invalid data |
| 5. Screens | Login, day, calendar, settings, allowed addresses, both languages, icons | A meal can be noted in under 15 seconds in a phone-sized browser window, in both languages |
| 6. Export | Three formats | Accents, line breaks and quotes come out correctly in each one |
| 7. Installation and offline | Service worker, manifest, PNG versions of `app-icon.svg` (iPhones don't accept SVG), pending changes | With the network cut, the app opens, a meal can be entered, and it reaches the server once back online |
| 8. Going live | Server, domain, README | The app is installed on a real phone from `https://aprestable.cedric-jung.eu`, and the phase 5 and 7 checks pass there too |

A real phone has to wait for phase 8: `localhost` only exists on the PC, and installation needs HTTPS.

You handle Caddy and the DNS record. On its side, the app answers in plain HTTP on `127.0.0.1:8766`, which Caddy can reach if it runs directly on the server. If Caddy runs in its own container, that address won't work: the two containers need a shared Docker network, and Caddy then points to the app by its service name. The production database starts empty, so test entries from the PC don't follow.

Nearest-meal tests cover the edges: 09:59, 10:00, 15:29, 15:30, 23:59 and 00:30.

### README corrections in phase 8

- Privacy: data is on your own server, with an email account.
- Entry: free text only (no tags), and one face instead of "energy, digestion, comfort, mood".
- The `git clone` command contains a Markdown link and does not work as written, and its code block is never closed.
- Replace the `npm install` and `npm start` steps with the Docker ones, and explain the configuration.

## 13. Left out of the first version

Photos, charts, built-in AI analysis, data import, dark mode and account deletion from the app.

The first addition I would make is an automatic daily copy of the database, using the backup function in `node:sqlite`. Copying the file by hand while the server is running can give an incomplete copy.

## References

- [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker): diary screenshot
- [FoodLog](https://play.google.com/store/apps/details?id=de.fylet.foodlog&hl=fr): store listing and screenshots
- [Node 26: SQLite](https://nodejs.org/docs/latest-v26.x/api/sqlite.html) and [TypeScript](https://nodejs.org/docs/latest-v26.x/api/typescript.html)
- `../domotic-center`: `auth/auth.go`, `server/auth.go`, `frontend/app.js`, `frontend/sw.js`, `docker-compose.windows.yml`
