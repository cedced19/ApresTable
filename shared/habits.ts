// What the user has set as usual: when each meal takes place, and which ones
// are skipped. It fills in what was not said, and never changes past days.

import { isDay, isTime } from "./days.ts";
import { isEvent, type Entry } from "./events.ts";
import { emptyMeal, isSnack, SLOTS, USUAL_TIME, type Meal, type MealSlot, type Slot } from "./meals.ts";

export interface Habit {
  /** "HH:MM" */
  time: string;
  /** When the meal is usually skipped: first day, and first day it no longer is, or null if it still is. */
  skipped: [from: string, until: string | null][];
  /** Only there if the user has chosen: see wantsReminder(). */
  remind?: boolean;
}
export type Habits = Record<MealSlot, Habit>;

export const DEFAULT_HABITS: Habits = {
  breakfast: { time: USUAL_TIME.breakfast, skipped: [] },
  lunch: { time: USUAL_TIME.lunch, skipped: [] },
  dinner: { time: USUAL_TIME.dinner, skipped: [] },
};

const MAX_PERIODS = 200;

/** Checks what a client sent. Returns null if anything is missing, unknown or invalid. */
export function parseHabits(value: unknown): Habits | null {
  if (typeof value !== "object" || value === null || Object.keys(value).length !== SLOTS.length) return null;
  const valid = SLOTS.every((slot) => {
    const habit = (value as Partial<Habits>)[slot];
    return (
      typeof habit === "object" && habit !== null && Object.keys(habit).every((key) => ["time", "skipped", "remind"].includes(key)) &&
      isTime(habit.time) && (habit.remind === undefined || typeof habit.remind === "boolean") &&
      Array.isArray(habit.skipped) && habit.skipped.length <= MAX_PERIODS &&
      habit.skipped.every((period) =>
        Array.isArray(period) && period.length === 2 && isDay(period[0]) && (period[1] === null || isDay(period[1])))
    );
  });
  return valid ? (value as Habits) : null;
}

export function isUsuallySkipped(habit: Habit, day: string): boolean {
  return habit.skipped.some(([from, until]) => day >= from && (until === null || day < until));
}

/** Unless the user has chosen, there is a reminder for the meals that are not usually skipped. */
export function wantsReminder(habit: Habit, day: string): boolean {
  return habit.remind ?? !isUsuallySkipped(habit, day);
}

/** Starts or ends a period today, so that past days keep what was usual then. */
export function setUsuallySkipped(habit: Habit, skip: boolean, today: string): Habit {
  const before = habit.skipped.slice(0, -1);
  const last = habit.skipped.at(-1);
  if (skip === (last !== undefined && last[1] === null)) return habit;
  if (!skip) return { ...habit, skipped: last![0] >= today ? before : [...before, [last![0], today]] };
  // Switched off and on again the same day: as if nothing had happened.
  return { ...habit, skipped: last?.[1] === today ? [...before, [last[0], null]] : [...habit.skipped, [today, null]] };
}

/** What the user has said, otherwise what is usual. */
export function isSkipped(habits: Habits, { day, slot, skipped, food }: Pick<Meal, "day" | "slot" | "skipped" | "food">): boolean {
  if (isSnack(slot)) return false;
  return skipped ?? (food.trim() === "" && isUsuallySkipped(habits[slot], day));
}

/**
 * The meals that nobody mentioned but that are usually skipped, on the days
 * when something else was noted. Those of today only once their time has come.
 */
export function usualSkips(habits: Habits, entries: Entry[], today: string, time: string): Meal[] {
  const days = new Map<string, Slot[]>();
  for (const entry of entries) days.set(entry.day, [...(days.get(entry.day) ?? []), ...(isEvent(entry) ? [] : [entry.slot])]);
  return [...days].flatMap(([day, noted]) =>
    SLOTS.filter((slot) => !noted.includes(slot) && isUsuallySkipped(habits[slot], day))
      .filter((slot) => day < today || (day === today && habits[slot].time <= time))
      .map((slot) => ({ day, slot, ...emptyMeal(slot), sleep_hours: 0, time: habits[slot].time, time_prefilled: true })));
}

/** The meal whose usual time is the closest. Exactly halfway, it is the later one. */
export function nearestSlot(date: Date, habits: Habits): MealSlot {
  const now = date.getHours() * 60 + date.getMinutes();
  const distance = (slot: MealSlot) => Math.abs(toMinutes(habits[slot].time) - now);
  return SLOTS.reduce((best, slot) => (distance(slot) <= distance(best) ? slot : best));
}

export function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

/** "HH:MM" some minutes earlier or later, around the clock. */
export function shiftTime(time: string, minutes: number): string {
  const total = (toMinutes(time) + minutes + 24 * 60) % (24 * 60);
  return [Math.floor(total / 60), total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}
