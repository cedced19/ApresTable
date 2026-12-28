// The main screen: the calendar, one meal to fill in, and the timeline of the day.

import { addDays, addMonths, localDay, localTime, monthOf } from "../shared/days.ts";
import {
  isSnack, MAX_SLEEP, MAX_TEXT, nearestSlot, newSnack, previousMeal, SLEEP_STEP, SLOTS, USUAL_TIME,
  type Feeling, type MealContent, type MealPatch, type MealSlot, type Slot,
} from "../shared/meals.ts";
import { monthView, weekStrip } from "./calendar.ts";
import { fill, h } from "./dom.ts";
import { openStools, openSymptoms } from "./events.ts";
import { capitalize, formatDay, formatNumber, shortTime, t } from "./i18n/index.ts";
import { icon, type IconName } from "./icons.ts";
import type { Status, Store } from "./store.ts";
import { showTimeline } from "./timeline.ts";

const FEELINGS: Feeling[] = [5, 4, 3, 2, 1]; // green to red
const MAX_LOADING = 3000;
/** One-tap times. Any other time can be picked in the field next to them. */
const TIME_CHOICES: Record<MealSlot | "snack", string[]> = {
  breakfast: ["07:00", "07:30", "08:00", "08:30", "09:00"],
  lunch: ["11:30", "12:00", "12:30", "13:00", "13:30"],
  dinner: ["18:30", "19:00", "19:30", "20:00", "20:30"],
  snack: ["10:00", "15:00", "16:00", "17:00", "22:00"],
};

export interface Place {
  day: string;
  slot: Slot;
}

export function placeNow(): Place {
  const now = new Date();
  return { day: localDay(now), slot: nearestSlot(now) };
}

export class DayScreen {
  readonly root: HTMLElement;
  place: Place;

  #store: Store;
  #actions: { openExport: () => void; openSettings: () => void };
  /** The month shown when the calendar is open. */
  #month: string | null = null;
  #loaded = new Set<string>();
  /** The meal to come back to after a snack. */
  #lastMeal: MealSlot = "breakfast";
  #form: MealForm;

  #head = h("div", { class: "head" });
  #calendar = h("section", { class: "card calendar" });
  #tabs = h("div", { class: "tabs", role: "group" });
  #snacks = h("div", { class: "snacks" });
  #formPlace = h("div");
  /** Only for today: symptoms and stools are recorded with the current time. */
  #record = h(
    "div", { class: "record" },
    recordButton("symptoms", t.symptoms, () => openSymptoms(this.#store, { onSaved: () => this.#showTimeline() })),
    recordButton("stool", t.stools, () => openStools(this.#store, () => this.#showTimeline())),
  );
  #status = h("p", { class: "status", role: "status" });
  #timeline = h("section", { class: "timeline" });

  constructor(store: Store, actions: { openExport: () => void; openSettings: () => void }, place = placeNow()) {
    this.#store = store;
    this.#actions = actions;
    this.place = place;
    this.#form = this.#newForm(place);
    this.root = h(
      "main", { class: "page" },
      h(
        "div", { class: "screen" },
        this.#head, this.#calendar, h("div", { class: "meals" }, this.#tabs, this.#snacks, this.#record), this.#formPlace, this.#status,
      ),
      h("div", { class: "timeline-back" }, this.#timeline),
    );
    store.onChange = () => this.#refresh();
    this.goTo(place);
  }

  /** `time` is suggested for a new snack. */
  goTo(place: Place, time: string | null = null) {
    this.place = place;
    this.#month = null;
    if (this.#store.status === "saved") this.#store.status = "idle"; // it was about another meal
    if (!isSnack(place.slot)) this.#lastMeal = place.slot;
    this.#form = this.#newForm(place, time);
    this.#formPlace.replaceChildren(this.#form.element);
    this.#refresh();
    void this.#load(monthOf(place.day));
  }

  #newForm(place: Place, time: string | null = null): MealForm {
    return mealForm(this.#store, place, time, () => {
      if (this.#store.get(place.day, place.slot).noted) this.#store.edit(place.day, place.slot, { food: "", time: null, time_prefilled: false });
      this.goTo({ day: place.day, slot: this.#lastMeal });
    });
  }

  /** Nothing is saved until something is typed. On another day, the current time would be wrong. */
  #addSnack() {
    const { day } = this.place;
    const now = new Date();
    this.goTo({ day, slot: newSnack() }, day === localDay(now) ? localTime(now) : null);
    this.#form.element.querySelector("textarea")?.focus();
  }

  /** To see what was just recorded. */
  #showTimeline() {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.#timeline.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  }

  /** Gets fresh data, for example when the app comes back to the screen. */
  reload() {
    this.#loaded.clear();
    this.#refresh();
    void this.#load(monthOf(this.place.day));
  }

  async #load(month: string) {
    if (this.#loaded.has(month)) return;
    this.#loaded.add(month);
    const loading = this.#store.load(month);
    if (!this.#store.isKnown(month)) {
      // Do not let someone start typing over a meal that is about to appear.
      const form = this.#form.element;
      form.inert = true;
      await Promise.race([loading, new Promise((resolve) => setTimeout(resolve, MAX_LOADING))]);
      form.inert = false;
    }
    if (!(await loading)) this.#loaded.delete(month); // try again next time
  }

  #showMonth(month: string | null) {
    this.#month = month;
    this.#refresh();
    if (month) void this.#load(month);
  }

  #refresh() {
    const { day, slot } = this.place;
    const today = localDay(new Date());
    this.#showHead(day, today);

    const options = {
      store: this.#store, today, selected: day,
      onPick: (picked: string) => this.goTo({ day: picked, slot: picked === today ? nearestSlot(new Date()) : this.#lastMeal }),
    };
    fill(this.#calendar, this.#month ? monthView(this.#month, options) : weekStrip(options));

    fill(this.#tabs, ...SLOTS.map((each) => {
      const { noted } = this.#store.get(day, each);
      return h(
        "button",
        {
          type: "button", "data-key": each, "aria-pressed": String(each === slot),
          "aria-label": noted ? `${t.slots[each]}, ${t.noted}` : t.slots[each],
          onclick: () => this.goTo({ day, slot: each }),
        },
        icon(each), h("span", {}, t.slots[each]), noted && h("span", { class: "tick" }, icon("check")),
      );
    }));

    const snacks: Slot[] = this.#store.snacks(day);
    if (isSnack(slot) && !snacks.includes(slot)) snacks.push(slot); // the one being added
    fill(
      this.#snacks,
      ...snacks.map((each) =>
        h(
          "button",
          {
            type: "button", class: "snack", "data-key": each, "aria-pressed": String(each === slot),
            onclick: () => this.goTo({ day, slot: each }),
          },
          icon("snack"), h("span", {}, snackName(this.#store.get(day, each).content)),
        ),
      ),
      h("button", { type: "button", class: "add-snack", "data-key": "add-snack", onclick: () => this.#addSnack() }, icon("plus"), t.addSnack),
    );

    this.#record.hidden = day !== today;
    this.#form.update();
    showTimeline(this.#timeline, this.#store, day);
    showStatus(this.#status, this.#store.status);
  }

  #showHead(day: string, today: string) {
    const title =
      day === today ? t.today
      : day === addDays(today, -1) ? t.yesterday
      : capitalize(formatDay(day, { weekday: "long" }));
    const year = day.slice(0, 4) === today.slice(0, 4) ? {} : ({ year: "numeric" } as const);
    const month = this.#month;

    fill(
      this.#head,
      h(
        "div",
        { class: "title" },
        h("h1", {}, title),
        day !== today && roundButton("calendar", t.backToToday, "today", () => this.goTo(placeNow())),
        roundButton("export", t.export, "export", this.#actions.openExport),
        roundButton("settings", t.settings, "settings", this.#actions.openSettings),
      ),
      h(
        "div",
        { class: "date" },
        roundButton("chevronLeft", month ? t.previousMonth : t.previousDay, "previous", () =>
          month ? this.#showMonth(addMonths(month, -1)) : this.goTo({ slot: this.#lastMeal, day: addDays(day, -1) })),
        h(
          "button",
          {
            type: "button", class: "date-button", "data-key": "date", "aria-expanded": String(month !== null),
            title: month ? t.closeCalendar : t.openCalendar,
            onclick: () => this.#showMonth(month ? null : monthOf(day)),
          },
          h("span", {}, month
            ? capitalize(formatDay(month + "-01", { month: "long", year: "numeric" }))
            : capitalize(formatDay(day, { weekday: "long", day: "numeric", month: "long", ...year }))),
          icon("chevronDown"),
        ),
        roundButton("chevronRight", month ? t.nextMonth : t.nextDay, "next", () =>
          month ? this.#showMonth(addMonths(month, 1)) : this.goTo({ slot: this.#lastMeal, day: addDays(day, 1) }),
          month ? month >= monthOf(today) : day >= today),
      ),
    );
  }
}

function roundButton(name: IconName, label: string, key: string, onclick: () => void, disabled = false) {
  return h("button", { type: "button", class: "round", "aria-label": label, title: label, "data-key": key, disabled, onclick }, icon(name));
}

function recordButton(name: IconName, label: string, onclick: () => void) {
  return h("button", { type: "button", class: name, onclick }, icon(name), label);
}

function showStatus(element: HTMLElement, status: Status) {
  if (element.dataset.status === status) return;
  element.dataset.status = status;
  if (status === "idle") element.replaceChildren();
  else if (status === "saving") element.replaceChildren(t.saving);
  else if (status === "saved") element.replaceChildren(icon("check"), t.saved);
  else if (status === "local") element.replaceChildren(icon("savedOnPhone"), t.savedHere);
  else element.replaceChildren(icon("close"), t.notSaved);
}

interface MealForm {
  element: HTMLElement;
  /** Shows the stored values, without disturbing what is being typed. */
  update: () => void;
}

/** For a snack, only what was eaten and when: the next meal asks how it went. */
function mealForm(store: Store, { day, slot }: Place, time: string | null, onRemove: () => void): MealForm {
  const snack = isSnack(slot);
  const edit = (patch: MealPatch) => store.edit(day, slot, patch);
  const current = () => store.get(day, slot).content;

  // The time filled in by the app, saved along with the food. Kept here as well,
  // in case the food is erased and typed again. Dropped once the user decides.
  let prefilled = time ?? (current().time_prefilled ? current().time : null);
  const setTime = (chosen: string | null) => {
    prefilled = null;
    edit({ time: chosen, time_prefilled: false });
  };

  const food = textArea("food", snack ? t.snackHint : t.foodHint, (text) =>
    edit({ food: text, ...(prefilled !== null && current().time === null && { time: prefilled, time_prefilled: true }) }));
  const note = textArea("note", t.note, (text) => edit({ feeling_note: text }));
  note.setAttribute("aria-label", t.note);

  const reminder = h("p", { class: "reminder" });
  const faces = FEELINGS.map((feeling) =>
    h(
      "button",
      {
        type: "button", class: `face feeling-${feeling}`,
        onclick: () => edit({ feeling: current().feeling === feeling ? null : feeling }),
      },
      icon(`face${feeling}`),
      h("span", {}, t.feelings[feeling]),
    ),
  );

  const sickness = h(
    "button",
    {
      type: "button", role: "switch", class: "row",
      onclick: () => edit({ external_sickness: !current().external_sickness }),
    },
    icon("sickness"), h("span", { class: "grow" }, t.sickness), h("span", { class: "switch" }),
  );

  const hours = h("output", { "aria-live": "polite" });
  const sleepButton = (name: "minus" | "plus", label: string, step: number) =>
    roundButton(name, label, name, () =>
      edit({ sleep_hours: Math.min(MAX_SLEEP, Math.max(0, current().sleep_hours + step)) }));
  const less = sleepButton("minus", t.lessSleep, -SLEEP_STEP);
  const more = sleepButton("plus", t.moreSleep, SLEEP_STEP);

  // Without a time, the field shows the usual one as a hint: "vers 12:00".
  const timeInput = h("input", {
    type: "time", "aria-label": snack ? t.snackTime : t.time,
    oninput: () => setTime(timeInput.value || null),
  });
  const clearTime = roundButton("close", t.clearTime, "clear-time", () => setTime(null));
  const timeField = h(
    "span", { class: "time-field", "data-hint": snack ? t.unknownTime : t.aroundTime(shortTime(USUAL_TIME[slot])) }, timeInput, clearTime,
  );
  const choices = TIME_CHOICES[snack ? "snack" : slot];
  const isChosen = (choice: string) => current().time === choice && !current().time_prefilled;
  const times = choices.map((choice) =>
    h(
      "button",
      { type: "button", class: "time", onclick: () => setTime(isChosen(choice) ? null : choice) },
      shortTime(choice),
    ),
  );

  const element = h(
    "div",
    { class: "form" },
    h(
      "section",
      { class: "card" },
      h("div", { class: "heading" }, h("label", { class: "heading grow", for: "food" }, icon(snack ? "snack" : "food"), t.food),
        snack && roundButton("trash", t.removeSnack, "remove", onRemove)),
      food,
    ),
    !snack && h(
      "section",
      { class: "card" },
      h("h2", { class: "heading" }, icon("feeling"), t.since),
      reminder,
      h("div", { class: "faces", role: "group", "aria-label": t.since }, ...faces),
      note,
    ),
    !snack && h(
      "section",
      { class: "card rows" },
      sickness,
      h("div", { class: "row", role: "group", "aria-label": t.sleep }, icon("sleep"), h("span", { class: "grow" }, t.sleep), less, hours, more),
    ),
    h(
      "section",
      { class: "card" },
      h("div", { class: "row" }, icon("clock"), h("span", { class: "grow" }, snack ? t.snackTime : t.time), timeField),
      h("div", { class: "times", role: "group", "aria-label": snack ? t.snackTime : t.time }, ...times),
    ),
  );

  return {
    element,
    update() {
      const content = current();
      setText(food, content.food);
      setText(note, content.feeling_note);
      faces.forEach((button, i) => button.setAttribute("aria-pressed", String(FEELINGS[i] === content.feeling)));
      sickness.setAttribute("aria-checked", String(content.external_sickness));
      hours.textContent = t.hours(formatNumber(content.sleep_hours));
      less.disabled = content.sleep_hours <= 0;
      more.disabled = content.sleep_hours >= MAX_SLEEP;

      const shown = content.time ?? prefilled;
      if (timeInput.value !== (shown ?? "")) timeInput.value = shown ?? "";
      timeField.classList.toggle("set", shown !== null);
      clearTime.hidden = shown === null;
      times.forEach((button, i) => button.setAttribute("aria-pressed", String(isChosen(choices[i]!))));

      if (snack) return;
      const before = previousMeal(day, slot);
      const eaten = store.get(before.day, before.slot).content.food.trim();
      reminder.hidden = eaten === "";
      const name = t.slots[before.slot];
      reminder.replaceChildren(h("strong", {}, before.day === day ? t.sameDay(name) : t.dayBefore(name)), " ", eaten);
    },
  };
}

/** "16:00 · Pomme", to tell snacks apart. */
function snackName({ time, food }: MealContent): string {
  const firstLine = food.trim().split("\n")[0];
  return [time && shortTime(time), firstLine].filter(Boolean).join(" · ") || t.snack;
}

function textArea(id: string, placeholder: string, onText: (text: string) => void): HTMLTextAreaElement {
  const area = h("textarea", {
    id, placeholder, maxlength: MAX_TEXT, rows: 1,
    oninput: () => {
      onText(area.value);
      fitHeight(area);
    },
  });
  return area;
}

/** The stored text always includes what was typed, so this never undoes typing. */
function setText(area: HTMLTextAreaElement, text: string) {
  if (area.value === text) return;
  area.value = text;
  requestAnimationFrame(() => fitHeight(area));
}

function fitHeight(area: HTMLTextAreaElement) {
  area.style.height = "auto";
  area.style.height = `${area.scrollHeight + 2}px`;
}
