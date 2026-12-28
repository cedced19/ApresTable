import type { Lang, User } from "../shared/api.ts";
import { isDay, localDay } from "../shared/days.ts";
import { DEFAULT_HABITS, type Habits } from "../shared/habits.ts";
import { SLOTS } from "../shared/meals.ts";
import { ApiError, getUser, hasToken, saveProfile, setToken, Unreachable, whenUnauthorized } from "./api.ts";
import { DayScreen, placeNow, type Place } from "./day.ts";
import { guessLang, lang, t, useLang } from "./i18n/index.ts";
import { loginScreen } from "./login.ts";
import { keepReminders, turnOffReminders } from "./reminders.ts";
import { openExport, openSettings } from "./settings.ts";
import { Store } from "./store.ts";

const USER_KEY = "aprestable.user";
/** Settings that the server has not received yet, for example those changed offline. */
const LANG_KEY = "aprestable.lang-to-send";
const HABITS_KEY = "aprestable.habits-to-send";
const AWAY_LIMIT = 30 * 60_000;

let user: User | null = null;
let store: Store | null = null;
let screen: DayScreen | null = null;

function show(element: HTMLElement) {
  document.querySelectorAll("dialog").forEach((panel) => panel.remove());
  document.getElementById("app")!.replaceChildren(element);
}

function rememberUser(next: User | null) {
  user = next;
  if (next) localStorage.setItem(USER_KEY, JSON.stringify(next));
  else localStorage.removeItem(USER_KEY);
}

// --- login ---

function showLogin(notice = "") {
  store?.stop();
  store = null;
  screen = null;
  setToken(null);
  rememberUser(null);
  localStorage.removeItem(LANG_KEY);
  localStorage.removeItem(HABITS_KEY);
  show(loginScreen(notice, (token, loggedIn) => {
    setToken(token);
    openApp(loggedIn);
  }));
}

function logOut() {
  void turnOffReminders();
  store?.erase();
  showLogin();
}

// --- main screen ---

function openApp(next: User, place?: Place) {
  rememberUser(next);
  useLang(next.lang);
  store = new Store(next.email, next.habits);
  showDay(place);
  void store.flush();
  void keepReminders(next.email);
}

function showDay(place?: Place) {
  screen = new DayScreen(store!, {
    openExport: () => openExport(store!),
    openSettings: () => openSettings({ user: user!, store: store!, onLang: changeLang, onHabits: changeHabits, onLogOut: logOut }),
  }, place);
  show(screen.root);
}

function changeLang(next: Lang) {
  localStorage.setItem(LANG_KEY, next);
  applyUser({ ...user!, lang: next });
  void refreshUser();
}

function changeHabits(next: Habits) {
  localStorage.setItem(HABITS_KEY, JSON.stringify(next));
  applyUser({ ...user!, habits: next });
  void refreshUser();
}

function applyUser(next: User) {
  const newLang = next.lang !== lang;
  const newHabits = JSON.stringify(next.habits) !== JSON.stringify(user?.habits);
  rememberUser(next);
  store!.habits = next.habits;
  if (newLang) {
    useLang(next.lang);
    showDay(screen?.place);
  } else if (newHabits) screen!.goTo(screen!.place); // keeps the settings open
}

function waitingSettings(): Parameters<typeof saveProfile>[0] {
  const newLang = localStorage.getItem(LANG_KEY) as Lang | null;
  const newHabits = localStorage.getItem(HABITS_KEY);
  return { ...(newLang && { lang: newLang }), ...(newHabits && { habits: JSON.parse(newHabits) as Habits }) };
}

let refreshing = false;

/** Checks the session, and picks up what changed on another device. */
async function refreshUser() {
  if (!user || refreshing) return; // the one in progress also sends what is changed meanwhile
  refreshing = true;
  try {
    for (;;) {
      const waiting = waitingSettings();
      if (waiting.lang || waiting.habits) {
        await saveProfile(waiting);
        const later = waitingSettings();
        if (later.lang === waiting.lang) localStorage.removeItem(LANG_KEY);
        if (JSON.stringify(later.habits) === JSON.stringify(waiting.habits)) localStorage.removeItem(HABITS_KEY);
        continue;
      }
      const fresh = await getUser();
      if (localStorage.getItem(LANG_KEY) || localStorage.getItem(HABITS_KEY)) continue;
      if (user?.email === fresh.email) applyUser(fresh);
      break;
    }
  } catch (error) {
    // Offline: keep going with what is on the device.
    if (!(error instanceof Unreachable || error instanceof ApiError)) throw error;
  } finally {
    refreshing = false;
  }
}

function synchronize() {
  if (!store) return;
  void store.flush();
  void refreshUser();
  void keepReminders(user!.email);
  screen?.reload();
}

// --- life of the page ---

let shownDay = localDay(new Date());
let hiddenAt = 0;

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    void store?.flush();
    return;
  }
  // An installed app can stay in memory for days: come back to the present.
  const today = localDay(new Date());
  if (screen && (today !== shownDay || Date.now() - hiddenAt > AWAY_LIMIT)) {
    document.querySelectorAll("dialog").forEach((panel) => panel.remove());
    screen.goTo(placeNow(store!.habits));
  }
  shownDay = today;
  synchronize();
});
window.addEventListener("online", synchronize);

/** The meal of a notification, if it is one that can be opened. */
function toPlace(day: unknown, slot: unknown): Place | undefined {
  const meal = SLOTS.find((each) => each === slot);
  return isDay(day) && day <= localDay(new Date()) && meal ? { day, slot: meal } : undefined;
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  // A notification was tapped while the app was open.
  navigator.serviceWorker.addEventListener("message", ({ data }) => {
    const place = toPlace(data?.day, data?.slot);
    if (!place || !screen) return;
    hiddenAt = Date.now(); // this is where to come back to, even after a long time away
    shownDay = localDay(new Date());
    document.querySelectorAll("dialog").forEach((panel) => panel.remove());
    screen.goTo(place);
  });
  // When a new version takes over, reload once to run its files. Not on the
  // first visit, and not in the middle of a sentence.
  const hadController = navigator.serviceWorker.controller !== null;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return;
    reloading = true;
    const field = document.activeElement;
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
      field.addEventListener("blur", () => location.reload(), { once: true });
    } else location.reload();
  });
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

function start() {
  whenUnauthorized(() => {
    if (user) showLogin(t.loggedOut);
  });
  const saved = localStorage.getItem(USER_KEY);
  // The app was opened by a notification.
  const asked = new URLSearchParams(location.search);
  if (location.search) history.replaceState(null, "", "/");
  if (hasToken() && saved) {
    // Open at once with what is on the device, then check the session.
    openApp({ habits: DEFAULT_HABITS, ...JSON.parse(saved) }, toPlace(asked.get("day"), asked.get("meal"))); // an older version did not save habits
    void refreshUser();
  } else {
    useLang(guessLang());
    showLogin();
  }
  registerServiceWorker();
}

start();
