import { DEFAULT_SUGGESTIONS, type User } from "../shared/api.ts";
import { isDay, localDay } from "../shared/days.ts";
import { DEFAULT_HABITS } from "../shared/habits.ts";
import { SLOTS } from "../shared/meals.ts";
import { ApiError, getUser, hasToken, saveProfile, setToken, Unreachable, whenUnauthorized } from "./api.ts";
import { forgetCommonFoods } from "./common-foods.ts";
import { DayScreen, placeNow, type Place } from "./day.ts";
import { guessLang, lang, t, useLang } from "./i18n/index.ts";
import { loginScreen } from "./login.ts";
import { keepReminders, turnOffReminders } from "./reminders.ts";
import { openExport, openSettings } from "./settings.ts";
import { Store } from "./store.ts";

const USER_KEY = "aprestable.user";
/** Settings that the server has not received yet, for example those changed offline. */
const TO_SEND = {
  lang: "aprestable.lang-to-send",
  habits: "aprestable.habits-to-send",
  suggestions: "aprestable.suggestions-to-send",
};
type Setting = keyof typeof TO_SEND;
const SETTINGS = Object.keys(TO_SEND) as Setting[];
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
  for (const name of SETTINGS) localStorage.removeItem(TO_SEND[name]);
  show(loginScreen(notice, (token, loggedIn) => {
    setToken(token);
    openApp(loggedIn);
  }));
}

function logOut() {
  void turnOffReminders();
  store?.erase();
  forgetCommonFoods();
  showLogin();
}

// --- main screen ---

function openApp(next: User, place?: Place) {
  rememberUser(next);
  useLang(next.lang);
  store = new Store(next);
  showDay(place);
  void store.flush();
  void keepReminders(next.email);
}

function showDay(place?: Place) {
  screen = new DayScreen(store!, {
    openExport: () => openExport(store!),
    openSettings: () => openSettings({ user: user!, store: store!, onChange: changeSetting, onLogOut: logOut }),
  }, place);
  show(screen.root);
}

function changeSetting<Name extends Setting>(name: Name, value: User[Name]) {
  localStorage.setItem(TO_SEND[name], typeof value === "string" ? value : JSON.stringify(value));
  applyUser({ ...user!, [name]: value });
  void refreshUser();
}

function applyUser(next: User) {
  const newLang = next.lang !== lang;
  const settings = ({ habits, suggestions }: User) => JSON.stringify([habits, suggestions]);
  const newSettings = !user || settings(next) !== settings(user);
  rememberUser(next);
  store!.habits = next.habits;
  store!.suggestions = next.suggestions;
  if (newLang) {
    useLang(next.lang);
    showDay(screen?.place);
  } else if (newSettings) screen!.goTo(screen!.place); // keeps the settings open
}

/** As they are written on the device. */
function waitingSettings(): [Setting, string][] {
  return SETTINGS.flatMap((name) => {
    const text = localStorage.getItem(TO_SEND[name]);
    return text === null ? [] : [[name, text]];
  });
}

let refreshing = false;

/** Checks the session, and picks up what changed on another device. */
async function refreshUser() {
  if (!user || refreshing) return; // the one in progress also sends what is changed meanwhile
  refreshing = true;
  try {
    for (;;) {
      const waiting = waitingSettings();
      if (waiting.length > 0) {
        await saveProfile(Object.fromEntries(waiting.map(([name, text]) => [name, name === "lang" ? text : JSON.parse(text)])));
        // Those changed again meanwhile still have to be sent.
        for (const [name, text] of waiting) if (localStorage.getItem(TO_SEND[name]) === text) localStorage.removeItem(TO_SEND[name]);
        continue;
      }
      const fresh = await getUser();
      if (waitingSettings().length > 0) continue;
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
    openApp(
      { habits: DEFAULT_HABITS, suggestions: DEFAULT_SUGGESTIONS, ...JSON.parse(saved) }, // an older version did not save them
      toPlace(asked.get("day"), asked.get("meal")),
    );
    void refreshUser();
  } else {
    useLang(guessLang());
    showLogin();
  }
  registerServiceWorker();
}

start();
