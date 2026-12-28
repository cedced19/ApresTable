# ApresTable

**Log what you eat. Track how you feel. Analyze your patterns with any LLM.**

**ApresTable** is a lightweight, privacy-first **Progressive Web App (PWA)** designed to capture the link between your meals and your physical well-being — without the clutter of calorie counting, macro spreadsheets, or clinical medical interfaces.

After each meal, simply log:
1. **How you felt** since your last meal: one of five faces, and a detail if you wish.
2. **What you just ate**, as free text.

Whenever they happen, note your **symptoms** (with an intensity from 1 to 10), **stools** (on the Bristol scale), **medication** and **physical activity** in a few taps. A timeline shows the whole day in order.

ApresTable keeps data capture dead simple today, while producing **clean, structured, LLM-ready exports** so you can later feed your history into local or cloud Large Language Models to uncover subtle patterns, correlations, and hypotheses over time.

---

## Key Features

- **Feedback-Loop First:** Built around a simple cycle (*last meal → current state → new meal*) rather than obsessive calorie tracking.
- **LLM-Ready Exports:** Export your chronological log in structured formats (`JSON`, `CSV`, or clean `Markdown`), for everything or a chosen period, specifically formatted to be pasted or ingested into LLMs for pattern discovery, summaries, and delayed correlation checks (0–72h windows).
- **Installable PWA:** Works seamlessly on iOS, Android, and desktop. Add it to your home screen for an app-like experience with offline support.
- **Self-Hosted & Private:** Your health and eating habits belong to you. Data is stored in a SQLite file on your own server, with one private account per person, no ads and no third-party tracking.
- **Optional Reminders:** A notification at your usual meal times, on the devices you choose, and only if the meal is not noted yet.
- **French & English:** The language follows your browser at first login, and can be changed in the settings.
- **Fast Logging:** Designed to take less than 15 seconds per meal.
- **One-Tap Suggestions:** While you write, the foods you often note, and those you often eat together. A list of about 700 common dishes per language completes them. Everything is searched on your device, and both can be turned off in the settings.
- **Model-Agnostic Analysis:** Keep full control over your privacy — analyze your exported journal with a local LLM (Ollama, LM Studio, llama.cpp) or your preferred AI assistant whenever you want.

---

## Why ApresTable?

Most existing food and symptom trackers are either:
- **Calorie-focused apps** that ignore how food actually makes you feel.
- **Proprietary medical apps** locked behind subscriptions, designed for chronic conditions, with heavy interfaces and closed data silos.

ApresTable separates **capture** from **analysis**: a frictionless, open-source journal built for fast daily logging, leaving deep reasoning and hypothesis generation to flexible LLM workflows.

---

## Getting Started

### Use it as an app
1. Open the address of your ApresTable server in your mobile browser (Safari on iOS / Chrome on Android).
2. Tap **Share → Add to Home Screen** (iOS) or **Install App** (Android). On a phone, the app suggests it itself until it is installed.
3. Launch **ApresTable** from your home screen, online or offline. Meals noted offline are sent once the connection is back.

Installing, offline use and reminders need HTTPS, except on `localhost`.

Reminders are turned on in the settings, on each device. On an iPhone, add the app to the home screen first. The server needs to reach the internet to send them; nothing has to be configured.

### Configuration

You need Docker and a Gmail account with an [app password](https://support.google.com/accounts/answer/185833), used to send login codes.

```bash
git clone https://github.com/cedced19/ApresTable.git
cd ApresTable
cp config.example.json config.json
```

Then fill in `config.json`. It holds passwords and is ignored by git: never commit it.

| Key | Meaning |
|---|---|
| `auth.admins` | Addresses that can always log in, and allow other people from the settings screen |
| `auth.sender` | The Gmail address and app password that send the codes |
| `auth.jwt_secret` | A long random text, for example from `openssl rand -hex 32`. Changing it logs everyone out |

### Common foods

The suggested dishes are in [server/foods/fr.txt](server/foods/fr.txt) and [server/foods/en.txt](server/foods/en.txt). They are plain lists, separated by commas, with the most common first in each section: `breakfast`, `meal`, `with` (what goes along with a dish), `snack` and `other` (only found by typing). Restart the server after a change; devices download the new list at their next start.

### Run it on your computer

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml watch
```

Open <http://localhost:8766>. Changes to the code are applied automatically. While it runs, tests and type checks are started with:

```bash
docker exec aprestable npm test
docker exec aprestable npm run typecheck
```

On Windows, always use this `watch` command rather than the server one below. It keeps the database in a Docker volume, separate from `data/`: SQLite can freeze the container when its file is in a Windows folder.

### Run it on a server

```bash
docker compose up -d --build
```

- The app answers in HTTP on `127.0.0.1:8766`. Put a reverse proxy with HTTPS in front of it, such as Caddy.
- The app runs as user 1000 and stores its database in `data/`. If your own user has another number, run `sudo chown -R 1000:1000 data`.
- To update: `git pull`, then the same command again.
- To back up: `docker compose stop`, copy `data/`, then `docker compose start`. A copy made while the app is running can be incomplete.

## Exports

| Format | Best for |
|---|---|
| Markdown | Pasting into an LLM. It starts with an explanation of each field |
| CSV | Spreadsheets. Values are separated by commas: in a French or German Excel, import it with **Data → From Text/CSV** |
| JSON | Programs |

## Icons

Every icon is an SVG file in `web/icons/`. Edit one and rebuild: the app and its home screen icon follow.
