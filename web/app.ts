import type { Lang, User } from "../shared/api.ts";
import { localDay } from "../shared/days.ts";
import { ApiError, getUser, hasToken, saveLang, setToken, Unreachable, whenUnauthorized } from "./api.ts";
import { DayScreen, placeNow, type Place } from "./day.ts";
import { guessLang, lang, t, useLang } from "./i18n/index.ts";
import { loginScreen } from "./login.ts";
import { openExport, openSettings } from "./settings.ts";
import { Store } from "./store.ts";

const USER_KEY = "aprestable.user";
/** A language chosen while offline, to be sent later. */
const LANG_KEY = "aprestable.lang-to-send";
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
  show(loginScreen(notice, (token, loggedIn) => {
    setToken(token);
    openApp(loggedIn);
  }));
}

function logOut() {
  store?.erase();
  showLogin();
}

// --- main screen ---

function openApp(next: User) {
  rememberUser(next);
  useLang(next.lang);
  store = new Store(next.email);
  showDay();
  void store.flush();
}

function showDay(place?: Place) {
  screen = new DayScreen(store!, {
    openExport: () => openExport(store!),
    openSettings: () => openSettings({ user: user!, store: store!, onLang: changeLang, onLogOut: logOut }),
  }, place);
  show(screen.root);
}

function changeLang(next: Lang) {
  localStorage.setItem(LANG_KEY, next);
  applyUser({ ...user!, lang: next });
  void refreshUser();
}

function applyUser(next: User) {
  const changed = next.lang !== lang;
  rememberUser(next);
  if (!changed) return;
  useLang(next.lang);
  showDay(screen?.place);
}

/** Checks the session, and picks up what changed on another device. */
async function refreshUser() {
  if (!user) return;
  try {
    const waiting = localStorage.getItem(LANG_KEY) as Lang | null;
    if (waiting) {
      await saveLang(waiting);
      if (localStorage.getItem(LANG_KEY) === waiting) localStorage.removeItem(LANG_KEY);
    }
    const fresh = await getUser();
    if (user?.email === fresh.email && !localStorage.getItem(LANG_KEY)) applyUser(fresh);
  } catch (error) {
    // Offline: keep going with what is on the device.
    if (!(error instanceof Unreachable || error instanceof ApiError)) throw error;
  }
}

function synchronize() {
  if (!store) return;
  void store.flush();
  void refreshUser();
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
    screen.goTo(placeNow());
  }
  shownDay = today;
  synchronize();
});
window.addEventListener("online", synchronize);

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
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
  if (hasToken() && saved) {
    // Open at once with what is on the device, then check the session.
    openApp(JSON.parse(saved));
    void refreshUser();
  } else {
    useLang(guessLang());
    showLogin();
  }
  registerServiceWorker();
}

start();
