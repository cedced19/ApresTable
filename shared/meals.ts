import { addDays } from "./days.ts";

export const SLOTS = ["breakfast", "lunch", "dinner"] as const;
export type Slot = (typeof SLOTS)[number];

/** 1 = very bad, 5 = very good. */
export type Feeling = 1 | 2 | 3 | 4 | 5;

export const MAX_TEXT = 4000;
export const MAX_SLEEP = 24;
export const SLEEP_STEP = 0.5;

/** When each meal is assumed to take place, unless the user sets a time. */
export const USUAL_TIME: Record<Slot, string> = { breakfast: "08:00", lunch: "12:00", dinner: "19:00" };

export interface MealContent {
  food: string;
  /** How the time since the previous meal went, null when not answered. */
  feeling: Feeling | null;
  feeling_note: string;
  /** Sick for a reason other than digestion. */
  external_sickness: boolean;
  /** Hours slept since the previous meal. */
  sleep_hours: number;
  /** "HH:MM", or null as long as the user has not set it. */
  time: string | null;
}

export interface Meal extends MealContent {
  day: string;
  slot: Slot;
}

/** Only the fields the user has changed. */
export type MealPatch = Partial<MealContent>;

export function isSlot(value: unknown): value is Slot {
  return SLOTS.includes(value as Slot);
}

export function emptyMeal(slot: Slot): MealContent {
  return {
    food: "",
    feeling: null,
    feeling_note: "",
    external_sickness: false,
    sleep_hours: slot === "breakfast" ? 8 : 0,
    time: null,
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
    meal.time === null
  );
}

/**
 * The meal whose usual time is the closest. The limits are the halfway points:
 * 10:00 and 15:30.
 */
export function nearestSlot(date: Date): Slot {
  const minutes = date.getHours() * 60 + date.getMinutes();
  if (minutes < 10 * 60) return "breakfast";
  if (minutes < 15 * 60 + 30) return "lunch";
  return "dinner";
}

export function previousMeal(day: string, slot: Slot): { day: string; slot: Slot } {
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
  time: (value) => value === null || (typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)),
};

function isText(value: unknown): boolean {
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
