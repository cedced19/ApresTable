import { addDays, isTime } from "./days.ts";

export const SLOTS = ["breakfast", "lunch", "dinner"] as const;
export type MealSlot = (typeof SLOTS)[number];
/** A day can have several snacks: each has its own identifier. */
export type SnackSlot = `snack-${string}`;
export type Slot = MealSlot | SnackSlot;

/** 1 = very bad, 5 = very good. */
export type Feeling = 1 | 2 | 3 | 4 | 5;

export const MAX_TEXT = 4000;
export const MAX_SLEEP = 24;
export const SLEEP_STEP = 0.5;

/** A dinner after midnight belongs to the day the evening started. */
export function isAfterMidnight(slot: Slot, time: string): boolean {
  return slot === "dinner" && time < "05:00";
}

/** When each meal is assumed to take place, unless the user has set something else. */
export const USUAL_TIME: Record<MealSlot, string> = { breakfast: "08:00", lunch: "12:00", dinner: "19:00" };

export interface MealContent {
  food: string;
  /** How the time since the previous meal went, null when not answered. */
  feeling: Feeling | null;
  feeling_note: string;
  /** Sick for a reason other than digestion. */
  external_sickness: boolean;
  /** Hours slept since the previous meal. */
  sleep_hours: number;
  /** Null as long as the user has not said: see isSkipped(). */
  skipped: boolean | null;
  /** "HH:MM", or null when unknown. */
  time: string | null;
  /** The app filled in the time and the user has not changed it. */
  time_prefilled: boolean;
}

export interface Meal extends MealContent {
  day: string;
  slot: Slot;
}

/** Only the fields the user has changed. */
export type MealPatch = Partial<MealContent>;

export function isSlot(value: unknown): value is Slot {
  return SLOTS.includes(value as MealSlot) || (typeof value === "string" && /^snack-[a-z0-9]{1,16}$/.test(value));
}

export function isSnack(slot: Slot): slot is SnackSlot {
  return slot.startsWith("snack-");
}

/** Based on the time, so that snacks sort in the order they were added. */
export function newSnack(): SnackSlot {
  return `snack-${Date.now().toString(36)}`;
}

export function emptyMeal(slot: Slot): MealContent {
  return {
    food: "",
    feeling: null,
    feeling_note: "",
    external_sickness: false,
    sleep_hours: slot === "breakfast" ? 8 : 0,
    skipped: null,
    time: null,
    time_prefilled: false,
  };
}

/** True when a meal holds nothing more than its starting values. */
export function isEmpty(slot: Slot, meal: MealContent): boolean {
  return (
    meal.food.trim() === "" &&
    meal.feeling === null &&
    meal.feeling_note.trim() === "" &&
    !meal.external_sickness &&
    meal.sleep_hours === emptyMeal(slot).sleep_hours &&
    meal.skipped === null &&
    (meal.time === null || meal.time_prefilled)
  );
}

export function previousMeal(day: string, slot: MealSlot): { day: string; slot: MealSlot } {
  if (slot === "dinner") return { day, slot: "lunch" };
  if (slot === "lunch") return { day, slot: "breakfast" };
  return { day: addDays(day, -1), slot: "dinner" };
}

const checks: { [Field in keyof MealContent]: (value: unknown) => boolean } = {
  food: isText,
  feeling: (value) => value === null || (Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 5),
  feeling_note: isText,
  external_sickness: (value) => typeof value === "boolean",
  sleep_hours: (value) =>
    typeof value === "number" && value >= 0 && value <= MAX_SLEEP && Number.isInteger(value / SLEEP_STEP),
  skipped: (value) => value === null || typeof value === "boolean",
  time: (value) => value === null || isTime(value),
  time_prefilled: (value) => typeof value === "boolean",
};

export function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_TEXT;
}

/** Checks what a client sent. Returns null if any field is unknown or invalid. */
export function parsePatch(value: unknown): MealPatch | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0) return null;
  for (const [field, content] of entries) {
    if (!Object.hasOwn(checks, field) || !checks[field as keyof MealContent](content)) return null;
  }
  return value as MealPatch;
}
