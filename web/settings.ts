import { EXPORT_FORMATS, LANGS, type AllowedEmails, type ExportFormat, type Lang, type Period, type SuggestionSettings, type User } from "../shared/api.ts";
import { addDays, localDay, localTime } from "../shared/days.ts";
import { isUsuallySkipped, setUsuallySkipped, wantsReminder, type Habit, type Habits } from "../shared/habits.ts";
import { SLOTS, type MealSlot } from "../shared/meals.ts";
import { allow, disallow, getAllowed, getExport } from "./api.ts";
import { fill, h, openPanel } from "./dom.ts";
import { lang, shortTime, t } from "./i18n/index.ts";
import { icon, type IconName } from "./icons.ts";
import { errorText } from "./login.ts";
import { reminderState, turnOffReminders, turnOnReminders } from "./reminders.ts";
import type { Store } from "./store.ts";

const LANG_NAMES: Record<Lang, string> = { fr: "Français", en: "English" };
const FORMAT_ICONS: Record<ExportFormat, IconName> = { md: "exportMarkdown", csv: "exportCsv", json: "exportJson" };

function statusLine() {
  const element = h("p", { class: "form-status", role: "status" });
  const say = (text: string, isError = false) => {
    element.textContent = text;
    element.classList.toggle("error", isError);
  };
  return { element, say };
}

// --- export ---

/** One-tap periods, in days until today. null is everything. */
const PERIODS = [null, 7, 30, 90];

/** Everything by default. Either end of the period can be left empty. */
function periodFields() {
  const today = localDay(new Date());
  const field = (label: string, hint: string) => {
    const input = h("input", { type: "date", max: today, "aria-label": label, oninput: () => update() });
    return { input, element: h("div", {}, h("span", {}, label), h("span", { class: "time-field", "data-hint": hint }, input)) };
  };
  const [from, to] = [field(t.periodFrom, t.periodStart), field(t.periodTo, t.periodEnd)];
  const daysOf = (count: number | null) => (count === null ? ["", ""] : [addDays(today, 1 - count), today]) as [string, string];
  const buttons = PERIODS.map((count) =>
    h("button", {
      type: "button", class: "time", "aria-pressed": "false",
      onclick: () => {
        [from.input.value, to.input.value] = daysOf(count);
        update();
      },
    }, count === null ? t.everything : t.lastDays(count)));
  const update = () => {
    for (const { input } of [from, to]) input.parentElement!.classList.toggle("set", input.value !== "");
    buttons.forEach((button, i) => {
      const [first, last] = daysOf(PERIODS[i]!);
      button.setAttribute("aria-pressed", String(from.input.value === first && to.input.value === last));
    });
  };
  update();
  return {
    element: h(
      "section", { class: "period" },
      h("h3", { class: "heading" }, icon("calendar"), t.period),
      h("div", { class: "times", role: "group", "aria-label": t.period }, ...buttons),
      h("div", { class: "dates" }, from.element, to.element),
    ),
    /** null if a date is half typed, or if the end comes before the start. */
    value: (): Period | null => {
      const [first, last] = [from.input.value, to.input.value];
      if (from.input.validity.badInput || to.input.validity.badInput || (first && last && first > last)) return null;
      return { from: first || null, to: last || null };
    },
  };
}

export function openExport(store: Store) {
  const { element: status, say } = statusLine();
  const period = periodFields();
  const buttons = EXPORT_FORMATS.map((format) => {
    const [name, use] = t.exportFormats[format] as [string, string];
    return h(
      "button",
      { type: "button", class: "choice", onclick: () => void run(format) },
      icon(FORMAT_ICONS[format]), h("strong", {}, name), h("span", {}, use),
    );
  });

  async function run(format: ExportFormat) {
    const now = new Date();
    const days = period.value();
    if (!days) return say(t.wrongPeriod, true);
    buttons.forEach((button) => (button.disabled = true));
    say("");
    try {
      await store.flush();
      if (store.hasPending()) say(t.exportUnsent, true);
      else await deliver(await getExport(format, days, localDay(now), localTime(now)));
    } catch (error) {
      say(errorText(error), true);
    } finally {
      buttons.forEach((button) => (button.disabled = false));
    }
  }

  openPanel(t.export, t.close, icon("close"), period.element, h("p", {}, t.exportIntro), h("div", { class: "choices" }, ...buttons), status);
}

/** The share sheet on phones that accept the file, otherwise a download. */
async function deliver(file: File) {
  const isTouch = matchMedia("(pointer: coarse)").matches;
  if (isTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if ((error as Error).name === "AbortError") return; // closed by the user
    }
  }
  const url = URL.createObjectURL(file);
  h("a", { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// --- settings ---

interface SettingsOptions {
  user: User;
  store: Store;
  onChange: <Name extends "lang" | "habits" | "suggestions">(name: Name, value: User[Name]) => void;
  onLogOut: () => void;
}

export function openSettings({ user, store, onChange, onLogOut }: SettingsOptions) {
  const onHabits = (habits: Habits) => onChange("habits", habits);
  const { element: status, say } = statusLine();

  const languages = h("div", { class: "choices" }, ...LANGS.map((each) =>
    h(
      "button",
      {
        type: "button", class: "choice", lang: each, "aria-pressed": String(each === lang),
        onclick: () => {
          panel.close();
          if (each !== lang) onChange("lang", each);
        },
      },
      h("strong", {}, LANG_NAMES[each]),
    )));

  const logOutPlace = h("div", {}, action("logout", t.logOut, () => {
    if (!store.hasPending()) return leave();
    logOutPlace.replaceChildren(
      h("p", { class: "form-status error" }, t.unsentWarning),
      h("div", { class: "choices" },
        h("button", { type: "button", class: "choice", onclick: () => panel.close() }, h("strong", {}, t.cancel)),
        h("button", { type: "button", class: "choice danger", onclick: leave }, h("strong", {}, t.logOutAnyway))),
    );
  }));
  const leave = () => {
    panel.close();
    onLogOut();
  };

  const reminders = remindersSection(user.email, store, onHabits);

  const panel = openPanel(
    t.settings, t.close, icon("close"),
    h("p", { class: "account" }, user.email),
    habitsSection(store, (habits) => {
      onHabits(habits);
      reminders.update();
    }),
    reminders.element,
    suggestionsSection(store, (suggestions) => onChange("suggestions", suggestions)),
    h("h3", { class: "heading" }, icon("language"), t.language),
    languages,
    user.admin && peopleSection(),
    action("reload", t.reload, () => void reloadApp().catch(() => say(t.offline, true))),
    logOutPlace,
    status,
  );
}

function action(name: IconName, label: string, onclick: () => void) {
  return h("button", { type: "button", class: "row action", onclick }, icon(name), h("span", { class: "grow" }, label));
}

/** One line per meal: its usual time, and whether it is usually skipped. */
function habitsSection(store: Store, onHabits: (habits: Habits) => void): HTMLElement {
  const today = localDay(new Date());
  const change = (slot: MealSlot, habit: Habit) => onHabits({ ...store.habits, [slot]: habit });

  const rows = SLOTS.map((slot) => {
    const time = h("input", {
      type: "time", value: store.habits[slot].time, required: true, "aria-label": t.usualTimeOf(t.slots[slot]),
      oninput: () => {
        if (time.value) change(slot, { ...store.habits[slot], time: time.value });
      },
      onblur: () => {
        time.value = store.habits[slot].time; // there is always one
      },
    });
    const skip = h("button", {
      type: "button", role: "switch", class: "habit-skip", "aria-label": t.usuallySkip(t.slots[slot]),
      "aria-checked": String(isUsuallySkipped(store.habits[slot], today)),
      onclick: () => {
        const habit = store.habits[slot];
        change(slot, setUsuallySkipped(habit, !isUsuallySkipped(habit, today), today));
        skip.setAttribute("aria-checked", String(isUsuallySkipped(store.habits[slot], today)));
      },
    }, h("span", { class: "switch" }));
    return h("div", { class: "habit" }, icon(slot), h("strong", {}, t.slots[slot]), h("span", { class: "time-field set" }, time), skip);
  });

  return h(
    "section", {},
    h("h3", { class: "heading" }, icon("clock"), t.habits),
    h("p", {}, t.habitsIntro),
    h("div", { class: "habits" },
      h("div", { class: "habit titles", "aria-hidden": "true" }, h("span"), h("span"), h("span", {}, t.usualTime), h("span", {}, t.usuallySkipped)),
      ...rows),
  );
}

/** Whether this device gets reminders, and for which meals. The choice of meals is the same on every device. */
function remindersSection(email: string, store: Store, onHabits: (habits: Habits) => void) {
  const { element: status, say } = statusLine();
  const problems = { blocked: t.remindersBlocked, "needs-install": t.remindersNeedInstall, unsupported: t.remindersUnsupported, on: "", off: "" };
  const toggle = h(
    "button", { type: "button", role: "switch", class: "row", onclick: () => void flip() },
    h("span", { class: "grow" }, t.remindersHere), h("span", { class: "switch" }),
  );
  const meals = h("div", { class: "choices", role: "group", "aria-label": t.reminders });

  function update() {
    const today = localDay(new Date());
    const state = reminderState(email);
    toggle.setAttribute("aria-checked", String(state === "on"));
    toggle.hidden = state === "needs-install" || state === "unsupported";
    meals.hidden = state !== "on";
    fill(meals, ...SLOTS.map((slot) => {
      const habit = store.habits[slot];
      const remind = wantsReminder(habit, today);
      return h(
        "button",
        {
          type: "button", class: "choice", "data-key": slot, "aria-pressed": String(remind),
          onclick: () => {
            onHabits({ ...store.habits, [slot]: { ...habit, remind: !remind } });
            update();
          },
        },
        icon(slot), h("strong", {}, t.slots[slot]), h("span", {}, shortTime(habit.time)),
      );
    }));
    if (problems[state]) say(problems[state]);
  }

  async function flip() {
    const wasOn = reminderState(email) === "on";
    toggle.disabled = true;
    say(wasOn ? "" : t.remindersStarting);
    try {
      if (wasOn) await turnOffReminders();
      else say((await turnOnReminders(email)) ? "" : t.remindersRefused);
    } catch (error) {
      say(errorText(error), true);
    }
    toggle.disabled = false;
    update();
  }

  update();
  const element = h(
    "section", { class: "reminders" },
    h("h3", { class: "heading" }, icon("bell"), t.reminders),
    h("p", {}, t.remindersIntro),
    toggle, meals, status,
  );
  return { element, update };
}

/** Whether foods are suggested, and whether the common ones are among them. */
function suggestionsSection(store: Store, onChange: (suggestions: SuggestionSettings) => void): HTMLElement {
  const line = (name: keyof SuggestionSettings, label: string) =>
    h("button", {
      type: "button", role: "switch", class: "row",
      onclick: () => {
        onChange({ ...store.suggestions, [name]: !store.suggestions[name] });
        update();
      },
    }, h("span", { class: "grow" }, label), h("span", { class: "switch" }));
  const on = line("on", t.suggestFoods);
  const common = line("common", t.suggestCommon);
  const update = () => {
    on.setAttribute("aria-checked", String(store.suggestions.on));
    common.setAttribute("aria-checked", String(store.suggestions.common));
    common.hidden = !store.suggestions.on;
  };
  update();
  return h(
    "section", { class: "suggesting" },
    h("h3", { class: "heading" }, icon("suggestions"), t.suggestions),
    h("p", {}, t.suggestionsIntro),
    h("div", {}, on, common),
  );
}

/** Only shown to administrators. The server checks it as well. */
function peopleSection(): HTMLElement {
  const { element: status, say } = statusLine();
  const list = h("ul", { class: "people" });
  const input = h("input", {
    type: "email", required: true, autocomplete: "off", autocapitalize: "none", "aria-label": t.emailLabel, placeholder: "email@example.com",
  });
  const add = h("button", { type: "submit", class: "round filled", "aria-label": t.addPerson, title: t.addPerson }, icon("plus"));

  const show = ({ admins, emails }: AllowedEmails) =>
    fill(
      list,
      ...admins.map((email) => h("li", {}, h("span", { class: "grow" }, email), h("small", {}, t.administrator))),
      ...emails.map((email) =>
        h("li", {}, h("span", { class: "grow" }, email),
          h("button", { type: "button", class: "round", "aria-label": t.removePerson(email), title: t.removePerson(email),
            onclick: () => void run(() => disallow(email)) }, icon("trash")))),
    );

  async function run(request: () => Promise<AllowedEmails>): Promise<boolean> {
    say("");
    try {
      show(await request());
      return true;
    } catch (error) {
      say(errorText(error), true);
      return false;
    }
  }

  void run(getAllowed);
  return h(
    "section",
    {},
    h("h3", { class: "heading" }, icon("people"), t.people),
    h("p", {}, t.peopleIntro),
    list,
    h("form", {
      class: "add",
      onsubmit: async (event) => {
        event.preventDefault();
        add.disabled = true;
        if (await run(() => allow(input.value))) input.value = "";
        add.disabled = false;
      },
    }, input, add),
    status,
  );
}

/**
 * Drops the service worker and its cache, then reloads, as in domotic-center.
 * Fails without touching anything if the server cannot be reached, because the
 * app could not start again.
 */
async function reloadApp() {
  const page = await fetch("/", { cache: "reload" });
  if (!page.ok) throw new Error("unreachable");
  const registrations = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  await Promise.all(registrations.map((registration) => registration.unregister()));
  const keys = "caches" in window ? await caches.keys() : [];
  await Promise.all(keys.filter((key) => key.startsWith("aprestable-")).map((key) => caches.delete(key)));
  location.reload();
}
