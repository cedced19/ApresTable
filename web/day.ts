// The main screen: the calendar, one meal to fill in, and the timeline of the day.

import { addDays, addMonths, localDay, localTime, monthOf } from "../shared/days.ts";
import { isSkipped, isUsuallySkipped, nearestSlot, shiftTime, type Habits } from "../shared/habits.ts";
import {
  isSnack, MAX_SLEEP, MAX_TEXT, newSnack, previousMeal, SLEEP_STEP, SLOTS, USUAL_TIME,
  type Feeling, type MealContent, type MealPatch, type MealSlot, type Slot,
} from "../shared/meals.ts";
import { monthView, weekStrip } from "./calendar.ts";
import { commonFoods, refreshCommonFoods } from "./common-foods.ts";
import { fill, h } from "./dom.ts";
import { openMedication, openSport, openStools, openSymptoms } from "./events.ts";
import { capitalize, formatDay, formatNumber, lang, shortTime, t } from "./i18n/index.ts";
import { icon, type IconName } from "./icons.ts";
import { installCard } from "./install.ts";
import type { Status, Store } from "./store.ts";
import { PastFoods, type Suggestion } from "./suggestions.ts";
import { onSwipe, type Step } from "./swipe.ts";
import { showTimeline } from "./timeline.ts";

const FEELINGS: Feeling[] = [5, 4, 3, 2, 1]; // green to red
const MAX_LOADING = 3000;
/** One-tap times. Any other time can be picked in the field next to them. */
const SNACK_TIMES = ["10:00", "15:00", "16:00", "17:00", "22:00"];
/** For a meal, in minutes from its usual time. */
const AROUND: Record<MealSlot, number[]> = {
  breakfast: [-60, -30, 0, 30, 60],
  lunch: [-30, 0, 30, 60, 90],
  dinner: [-30, 0, 30, 60, 90],
};

export interface Place {
  day: string;
  slot: Slot;
}

export function placeNow(habits: Habits): Place {
  const now = new Date();
  return { day: localDay(now), slot: nearestSlot(now, habits) };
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
  #record = h(
    "div", { class: "record" },
    recordButton("symptoms", t.symptoms, () => openSymptoms(this.#newEvent())),
    recordButton("stool", t.stools, () => openStools(this.#newEvent())),
    recordButton("medication", t.medication, () => openMedication(this.#newEvent())),
    recordButton("sport", t.sport, () => openSport(this.#newEvent())),
  );
  #status = h("p", { class: "status", role: "status" });
  #timeline = h("section", { class: "timeline" });
  #timelineBack = h("div", { class: "timeline-back" }, this.#timeline);

  constructor(store: Store, actions: { openExport: () => void; openSettings: () => void }, place = placeNow(store.habits)) {
    this.#store = store;
    this.#actions = actions;
    this.place = place;
    this.#form = this.#newForm(place);
    this.root = h(
      "main", { class: "page" },
      h(
        "div", { class: "screen" },
        this.#head, this.#calendar, installCard(),
        h("div", { class: "meals" }, this.#record, this.#tabs, this.#snacks), this.#formPlace, this.#status,
      ),
      this.#timelineBack,
    );
    onSwipe(this.#timelineBack, this.#timeline, (step) => step === -1 || this.place.day < localDay(new Date()), (step) => this.#swipe(step));
    store.onChange = () => this.#refresh();
    this.goTo(place);
  }

  /** `time` is suggested for a new snack. */
  goTo(place: Place, time: string | null = null) {
    this.place = place;
    this.#month = null;
    this.#timelineBack.style.minHeight = "";
    if (this.#store.status === "saved") this.#store.status = "idle"; // it was about another meal
    if (!isSnack(place.slot)) this.#lastMeal = place.slot;
    this.#form = this.#newForm(place, time);
    this.#formPlace.replaceChildren(this.#form.element);
    this.#refresh();
    void this.#load(monthOf(place.day));
    void this.#getCommonFoods();
  }

  /** The timeline stays under the finger, although what is above it does not have the same height every day. */
  #swipe(step: Step) {
    const top = Math.max(0, this.#timelineBack.getBoundingClientRect().top);
    this.goTo({ day: addDays(this.place.day, step), slot: this.#lastMeal });
    this.#timelineBack.style.minHeight = `${innerHeight - top}px`; // else a short day could not stay there
    const stay = () => scrollBy({ top: this.#timelineBack.getBoundingClientRect().top - top, behavior: "instant" });
    stay();
    requestAnimationFrame(stay); // the text fields have just taken the height of their text
  }

  async #getCommonFoods() {
    const { on, common } = this.#store.suggestions;
    if (!on || !common || !(await refreshCommonFoods(lang))) return;
    this.#store.received++;
    this.#refresh();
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

  /** Once saved, the timeline shows what was just recorded. */
  #newEvent() {
    const onSaved = () => {
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.#timeline.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
    };
    return { store: this.#store, day: this.place.day, onSaved };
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
    if (await loading) await this.#store.loadPast();
    else this.#loaded.delete(month); // try again next time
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
      onPick: (picked: string) => this.goTo({ day: picked, slot: picked === today ? nearestSlot(new Date(), this.#store.habits) : this.#lastMeal }),
    };
    fill(this.#calendar, this.#month ? monthView(this.#month, options) : weekStrip(options));

    fill(this.#tabs, ...SLOTS.map((each) => {
      const { noted, content } = this.#store.get(day, each);
      const skipped = isSkipped(this.#store.habits, { day, slot: each, ...content });
      return h(
        "button",
        {
          type: "button", "data-key": each, "aria-pressed": String(each === slot),
          "aria-label": [t.slots[each], skipped ? t.skipped : noted && t.noted].filter(Boolean).join(", "),
          onclick: () => this.goTo({ day, slot: each }),
        },
        icon(each), h("span", {}, t.slots[each]), (skipped || noted) && h("span", { class: "tick" }, icon(skipped ? "skipped" : "check")),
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
        day !== today && roundButton("calendar", t.backToToday, "today", () => this.goTo(placeNow(this.#store.habits))),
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

/** Its text is hidden on narrow screens, hence the label. */
function recordButton(name: IconName, label: string, onclick: () => void) {
  return h("button", { type: "button", class: name, "aria-label": label, title: label, onclick }, icon(name), h("span", {}, label));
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
  const current = () => store.get(day, slot).content;

  // The time filled in by the app, saved along with the first thing noted.
  // For a snack it is kept here as well, in case the food is erased and typed
  // again, and dropped once the user decides.
  let snackTime = time ?? (current().time_prefilled ? current().time : null);
  const prefilled = (): string | null => {
    if (snack) return snackTime;
    const { content, noted } = store.get(day, slot);
    if (content.time_prefilled) return content.time;
    // Meals noted before the habits existed keep the time they were given then.
    return noted && content.time === null ? USUAL_TIME[slot] : store.habits[slot].time;
  };
  const edit = (patch: MealPatch) => {
    const suggested = current().time === null ? prefilled() : null;
    store.edit(day, slot, { ...(suggested !== null && { time: suggested, time_prefilled: true }), ...patch });
  };
  const setTime = (chosen: string | null) => {
    snackTime = null;
    const back = chosen === null ? (snack ? null : store.habits[slot].time) : null;
    store.edit(day, slot, { time: chosen ?? back, time_prefilled: back !== null });
  };

  const food = textArea("food", snack ? t.snackHint : t.foodHint, (text) => edit({ food: text }));

  const suggestions = foodSuggestions(store, { day, slot }, food, (text) => edit({ food: text }));

  const skipped = () => isSkipped(store.habits, { day, slot, ...current() });
  /** What skipping has erased, in case it was a mistake. */
  let erased: MealPatch = {};
  const skip = h(
    "button",
    {
      type: "button", role: "checkbox", class: "skip", "data-key": "skip",
      onclick: () => {
        if (snack) return;
        const usual = isUsuallySkipped(store.habits[slot], day);
        if (skipped()) {
          edit({ ...erased, skipped: usual ? false : null });
          food.focus();
        } else {
          const { food: eaten, time: at, time_prefilled } = current();
          erased = { food: eaten, time: at, time_prefilled };
          edit({ skipped: usual ? null : true, food: "", time: store.habits[slot].time, time_prefilled: true });
        }
      },
    },
    h("span", { class: "box" }, icon("check")), t.skip,
  );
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

  const timeInput = h("input", {
    type: "time", "aria-label": snack ? t.snackTime : t.time,
    oninput: () => setTime(timeInput.value || null),
  });
  const clearTime = roundButton("close", t.clearTime, "clear-time", () => setTime(null));
  const timeField = h(
    "span", { class: "time-field" }, timeInput, clearTime,
  );
  const choices = snack ? SNACK_TIMES : AROUND[slot].map((minutes) => shiftTime(store.habits[slot].time, minutes));
  const isChosen = (choice: string) => current().time === choice && !current().time_prefilled;
  const times = choices.map((choice) =>
    h(
      "button",
      { type: "button", class: "time", onclick: () => setTime(isChosen(choice) ? null : choice) },
      shortTime(choice),
    ),
  );

  const timeCard = h(
    "section",
    { class: "card" },
    h("div", { class: "row" }, icon("clock"), h("span", { class: "grow" }, snack ? t.snackTime : t.time), timeField),
    h("div", { class: "times", role: "group", "aria-label": snack ? t.snackTime : t.time }, ...times),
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
      suggestions.element,
      !snack && skip,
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
    timeCard,
  );

  return {
    element,
    update() {
      const content = current();
      food.hidden = timeCard.hidden = skipped();
      skip.setAttribute("aria-checked", String(skipped()));
      setText(food, content.food);
      suggestions.update(!skipped());
      setText(note, content.feeling_note);
      faces.forEach((button, i) => button.setAttribute("aria-pressed", String(FEELINGS[i] === content.feeling)));
      sickness.setAttribute("aria-checked", String(content.external_sickness));
      hours.textContent = t.hours(formatNumber(content.sleep_hours));
      less.disabled = content.sleep_hours <= 0;
      more.disabled = content.sleep_hours >= MAX_SLEEP;

      // The time of a meal is only shown as a hint until the user sets it: "vers 12:00".
      const approximate = prefilled();
      const shown = snack ? (content.time ?? approximate) : content.time_prefilled ? null : content.time;
      timeField.dataset.hint = snack || approximate === null ? t.unknownTime : t.aroundTime(shortTime(approximate));
      if (timeInput.value !== (shown ?? "")) timeInput.value = shown ?? "";
      timeField.classList.toggle("set", shown !== null);
      clearTime.hidden = shown === null;
      times.forEach((button, i) => button.setAttribute("aria-pressed", String(isChosen(choices[i]!))));

      if (snack) return;
      // The last meal that was not skipped, up to the day before.
      const isSkippedAt = (at: { day: string; slot: MealSlot }) => isSkipped(store.habits, { ...at, ...store.get(at.day, at.slot).content });
      let before = previousMeal(day, slot);
      while (isSkippedAt(before) && previousMeal(before.day, before.slot).day >= addDays(day, -1)) before = previousMeal(before.day, before.slot);
      const eaten = store.get(before.day, before.slot).content.food.trim();
      reminder.hidden = eaten === "";
      const name = t.slots[before.slot];
      reminder.replaceChildren(h("strong", {}, before.day === day ? t.sameDay(name) : t.dayBefore(name)), " ", eaten);
    },
  };
}

/** One tap writes a usual food, without opening the keyboard or closing it. */
function foodSuggestions(store: Store, place: Place, food: HTMLTextAreaElement, onText: (text: string) => void) {
  const element = h("div", {
    class: "suggestions", role: "group", "aria-label": t.suggestions, hidden: true,
    onmousedown: (event) => event.preventDefault(), // keeps the focus where it is
  });
  let past: PastFoods | null = null;
  let received = -1;
  let shown = "";

  const choose = ({ text, caret }: Suggestion) => {
    food.value = text;
    if (document.activeElement === food) food.setSelectionRange(caret, caret);
    fitHeight(food);
    onText(text);
  };
  const show = () => {
    if (!past) return;
    const writing = document.activeElement === food;
    const found = past.suggest(food.value, writing ? food.selectionEnd : food.value.length, writing);
    const content = JSON.stringify([received, found]);
    if (content === shown) return;
    shown = content;
    element.replaceChildren(...found.map((each) =>
      h("button", { type: "button", onclick: () => choose(each) }, each.adds && icon("plus"), h("span", {}, each.label))));
    element.scrollLeft = 0;
  };
  // Learning from months of meals takes a moment: after the screen is drawn.
  const learn = () => {
    if (!element.isConnected) return;
    past = new PastFoods(store.pastMeals(place), place, store.suggestions.common ? commonFoods(lang) : null);
    element.classList.toggle("none", past.isEmpty);
    show();
  };
  for (const event of ["keyup", "click", "focus", "blur"]) food.addEventListener(event, show);

  return {
    element,
    update(visible: boolean) {
      element.hidden = !visible || !store.suggestions.on;
      if (element.hidden) return;
      if (received === store.received) return show();
      received = store.received;
      setTimeout(learn);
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
