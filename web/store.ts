// What is on this device: a copy of what the server has, plus the changes it has
// not received yet. Everything is written to localStorage right away, so
// nothing is lost if the phone closes the app or has no network.

import type { SuggestionSettings, User } from "../shared/api.ts";
import { addDays, localDay, monthGrid } from "../shared/days.ts";
import type { DayEvent } from "../shared/events.ts";
import type { Habits } from "../shared/habits.ts";
import { emptyMeal, isEmpty, isSnack, type Meal, type MealContent, type MealPatch, type Slot, type SnackSlot } from "../shared/meals.ts";
import { ApiError, getNoted, patchMeal, removeEvent, saveEvent, Unreachable } from "./api.ts";
import type { PastMeal } from "./suggestions.ts";

const SEND_DELAY = 600;
const RETRY_DELAY = 20_000;
/** In days: what the suggestions are based on. */
const PAST = 120;

export type Status = "idle" | "saving" | "saved" | "local" | "refused";

type Key = `${string}/${Slot}`;
interface Stored {
  meals: Record<Key, MealContent>;
  pending: Record<Key, MealPatch>;
  /** Symptoms, stools, medication and physical activity, by id. */
  events: Record<string, DayEvent>;
  /** Those to save, and null for those to delete. */
  pendingEvents: Record<string, DayEvent | null>;
  /** Months already received at least once. */
  months: string[];
}

/** What can be downloaded again, unlike unsent changes. */
const COPIES: (keyof Stored)[] = ["meals", "events", "months"];
const UNSENT: (keyof Stored)[] = ["pending", "pendingEvents"];

export class Store {
  status: Status = "idle";
  habits: Habits;
  suggestions: SuggestionSettings;
  /** Changes each time something is received, so that suggestions follow. */
  received = 0;
  /** Called after every change. */
  onChange = () => {};

  #prefix: string;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #sending: Promise<void> | null = null;
  /** When each meal or event last changed here, to ignore older answers of the server. */
  #changes = new Map<string, number>();
  #clock = 0;
  /**
   * The copies, kept in memory: decoding years of meals for each day of
   * the calendar would make typing slow. Unsent changes are always read again,
   * as another tab may have added some.
   */
  #memory: Partial<Stored> = {};
  #snacksByDay: Map<string, SnackSlot[]> | null = null;
  #hasPast = false;
  #onStorage = () => this.#forget();

  /** Each account has its own data, in case several people share a device. */
  constructor({ email, habits, suggestions }: Pick<User, "email" | "habits" | "suggestions">) {
    this.habits = habits;
    this.suggestions = suggestions;
    this.#prefix = `aprestable.${email}.`;
    if (this.hasPending()) this.status = "local";
    window.addEventListener("storage", this.#onStorage); // changed by another tab
  }

  #forget() {
    this.#memory = {};
    this.#snacksByDay = null;
  }

  #read<Name extends keyof Stored>(name: Name): Stored[Name] {
    const known = this.#memory[name];
    if (known) return known as Stored[Name];
    const text = localStorage.getItem(this.#prefix + name);
    const value = (text !== null ? JSON.parse(text) : name === "months" ? [] : {}) as Stored[Name];
    if (COPIES.includes(name)) this.#memory[name] = value;
    return value;
  }

  #write<Name extends keyof Stored>(name: Name, value: Stored[Name]) {
    const text = JSON.stringify(value);
    this.#snacksByDay = null;
    if (COPIES.includes(name)) this.#memory[name] = value;
    try {
      localStorage.setItem(this.#prefix + name, text);
    } catch {
      // Storage is full: make room for the unsent changes.
      for (const copy of COPIES) localStorage.removeItem(this.#prefix + copy);
      this.#forget();
      if (UNSENT.includes(name)) localStorage.setItem(this.#prefix + name, text);
    }
  }

  get(day: string, slot: Slot): { content: MealContent; noted: boolean } {
    const key: Key = `${day}/${slot}`;
    const content = { ...emptyMeal(slot), ...this.#read("meals")[key], ...this.#read("pending")[key] };
    return { content, noted: !isEmpty(slot, content) };
  }

  /** The snacks of a day, by time. Those without a time come last. */
  snacks(day: string): SnackSlot[] {
    this.#snacksByDay ??= this.#findSnacks();
    const order = (slot: SnackSlot) => `${this.get(day, slot).content.time ?? "99:99"} ${slot}`;
    return (this.#snacksByDay.get(day) ?? [])
      .filter((slot) => this.get(day, slot).noted)
      .sort((a, b) => (order(a) < order(b) ? -1 : 1));
  }

  #findSnacks(): Map<string, SnackSlot[]> {
    const found = new Map<string, SnackSlot[]>();
    for (const key of new Set([...Object.keys(this.#read("meals")), ...Object.keys(this.#read("pending"))])) {
      const [day, slot] = key.split("/") as [string, Slot];
      if (isSnack(slot)) found.set(day, [...(found.get(day) ?? []), slot]);
    }
    return found;
  }

  hasPending(): boolean {
    return UNSENT.some((name) => Object.keys(this.#read(name)).length > 0);
  }

  /** Every meal on this device in which something was eaten, except the one given. */
  pastMeals(except: { day: string; slot: Slot }): PastMeal[] {
    const [meals, pending] = [this.#read("meals"), this.#read("pending")];
    return [...new Set([...Object.keys(meals), ...Object.keys(pending)] as Key[])]
      .filter((key) => key !== `${except.day}/${except.slot}`)
      .map((key) => ({ day: key.slice(0, 10), slot: key.slice(11) as Slot, food: pending[key]?.food ?? meals[key]?.food ?? "" }))
      .filter(({ food }) => food.trim() !== "");
  }

  /** Every medication noted on this device. */
  pastMedication(): { day: string; name: string }[] {
    return this.#allEvents().flatMap((event) => (event.kind === "medication" ? [{ day: event.day, name: event.medication }] : []));
  }

  /** Every physical activity noted on this device. */
  pastActivities(): { day: string; name: string }[] {
    return this.#allEvents().flatMap((event) => (event.kind === "activity" ? [{ day: event.day, name: event.activity }] : []));
  }

  /** The symptoms, stools, medication and physical activity of a day, in no particular order. */
  events(day: string): DayEvent[] {
    return this.#allEvents().filter((event) => event.day === day);
  }

  #allEvents(): DayEvent[] {
    const pending = this.#read("pendingEvents");
    const received = Object.values(this.#read("events")).filter(({ id }) => !(id in pending));
    return [...received, ...Object.values(pending).filter((event) => event !== null)];
  }

  /** Records new ones, or corrects one that has the same id. */
  saveEvents(events: DayEvent[]) {
    this.#changeEvents(Object.fromEntries(events.map((event) => [event.id, event])));
  }

  removeEvent(id: string) {
    this.#changeEvents({ [id]: null });
  }

  #changeEvents(changes: Stored["pendingEvents"]) {
    this.#write("pendingEvents", { ...this.#read("pendingEvents"), ...changes });
    for (const id of Object.keys(changes)) this.#changes.set(id, ++this.#clock);
    this.#update(navigator.onLine ? "saving" : "local");
    this.#sendIn(SEND_DELAY);
  }

  isKnown(month: string): boolean {
    return this.#read("months").includes(month);
  }

  /** Saves changed fields here at once, and on the server shortly after. */
  edit(day: string, slot: Slot, patch: MealPatch) {
    const key: Key = `${day}/${slot}`;
    const pending = this.#read("pending");
    pending[key] = { ...pending[key], ...patch };
    this.#write("pending", pending);
    this.#changes.set(key, ++this.#clock);
    this.#update(navigator.onLine ? "saving" : "local");
    this.#sendIn(SEND_DELAY);
  }

  #sendIn(delay: number) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), delay);
  }

  /** Sends every waiting change. */
  flush(): Promise<void> {
    clearTimeout(this.#timer);
    this.#sending ??= this.#send().finally(() => (this.#sending = null));
    return this.#sending;
  }

  async #send() {
    const refused = new Set<string>();
    let sent = false;
    for (;;) {
      const key = UNSENT.flatMap((name) => Object.keys(this.#read(name))).find((each) => !refused.has(each));
      if (key === undefined) break;
      const patch = this.#read("pending")[key as Key];
      try {
        if (patch) {
          const [day, slot] = key.split("/") as [string, Slot];
          this.#received(key as Key, patch, await patchMeal(day, slot, patch));
        } else {
          const event = this.#read("pendingEvents")[key]!;
          await (event === null ? removeEvent(key) : saveEvent(event));
          this.#eventReceived(key, event);
        }
        sent = true;
      } catch (error) {
        if (error instanceof Unreachable) {
          this.#update("local");
          this.#sendIn(RETRY_DELAY);
          return;
        }
        if (!(error instanceof ApiError)) throw error;
        if (error.code === "unauthorized") return; // the login screen is shown, changes are kept
        refused.add(key);
      }
    }
    if (refused.size > 0) this.#update("refused");
    else if (sent) this.#update("saved");
  }

  #received(key: Key, patch: MealPatch, meal: Meal | null) {
    const meals = this.#read("meals");
    if (meal) {
      const { day: _day, slot: _slot, ...content } = meal;
      meals[key] = content;
    } else delete meals[key];
    this.#write("meals", meals);

    // Fields changed again while sending stay in the list.
    const pending = this.#read("pending");
    const rest = Object.entries(pending[key] ?? {}).filter(([field, value]) => patch[field as keyof MealPatch] !== value);
    if (rest.length > 0) pending[key] = Object.fromEntries(rest);
    else delete pending[key];
    this.#write("pending", pending);
    this.#changes.set(key, ++this.#clock);
  }

  #eventReceived(id: string, event: DayEvent | null) {
    const events = { ...this.#read("events") };
    if (event) events[id] = event;
    else delete events[id];
    this.#write("events", events);

    // An event changed or deleted while it was being sent has to be sent again.
    const pending = this.#read("pendingEvents");
    if (JSON.stringify(pending[id]) === JSON.stringify(event)) delete pending[id];
    this.#write("pendingEvents", pending);
    this.#changes.set(id, ++this.#clock);
  }

  /** Gets a month, with the days around it shown in the calendar. */
  async load(month: string): Promise<boolean> {
    const grid = monthGrid(month);
    const from = addDays(grid[0]!, -1); // for the reminder of the dinner before
    if (!(await this.#receive(from, grid.at(-1)!))) return false;
    if (!this.isKnown(month)) this.#write("months", [...this.#read("months"), month]);
    this.onChange();
    return true;
  }

  /** Gets the last months once, for the suggestions. */
  async loadPast() {
    if (this.#hasPast) return;
    this.#hasPast = true;
    const today = localDay(new Date());
    this.#hasPast = await this.#receive(addDays(today, -PAST), today);
    if (this.#hasPast) this.onChange();
  }

  async #receive(from: string, to: string): Promise<boolean> {
    const start = this.#clock;
    let received;
    try {
      received = await getNoted(from, to);
    } catch (error) {
      if (error instanceof Unreachable || error instanceof ApiError) return false;
      throw error;
    }
    const unchanged = (key: string) => (this.#changes.get(key) ?? 0) <= start;
    const meals = this.#read("meals");
    for (const key of Object.keys(meals) as Key[]) {
      const day = key.slice(0, 10);
      if (day >= from && day <= to && unchanged(key)) delete meals[key];
    }
    for (const { day, slot, ...content } of received.meals) {
      const key: Key = `${day}/${slot}`;
      if (unchanged(key)) meals[key] = content;
    }
    this.#write("meals", meals);

    const events = this.#read("events");
    for (const { id, day } of Object.values(events)) if (day >= from && day <= to && unchanged(id)) delete events[id];
    for (const event of received.events) if (unchanged(event.id)) events[event.id] = event;
    this.#write("events", events);
    this.received++;
    return true;
  }

  /** Forgets everything on this device, unsent changes included. */
  erase() {
    clearTimeout(this.#timer);
    for (const name of [...COPIES, ...UNSENT]) localStorage.removeItem(this.#prefix + name);
    this.#forget();
  }

  stop() {
    clearTimeout(this.#timer);
    window.removeEventListener("storage", this.#onStorage);
    this.onChange = () => {};
  }

  #update(status: Status) {
    this.status = status;
    this.onChange();
  }
}
