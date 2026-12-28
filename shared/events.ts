// Symptoms, stools, medication and physical activity, with the time at which they happened.

import { isDay, isTime } from "./days.ts";
import { isAfterMidnight, isSnack, isText, USUAL_TIME, type Meal } from "./meals.ts";

export const SYMPTOMS = [
  "bloating", "cramps", "nausea", "heartburn", "abdominal_pain", "heaviness", "burping", "diarrhea", "fatigue", "headache",
  "dizziness",
] as const;
export type Symptom = (typeof SYMPTOMS)[number];

export const INTENSITIES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const MAX_SYMPTOM_NAME = 60;
export const MAX_MEDICATION_NAME = 100;

/** The Bristol stool scale: 1 = separate hard lumps, 7 = liquid. */
export const STOOL_TYPES = [1, 2, 3, 4, 5, 6, 7] as const;
export type StoolType = (typeof STOOL_TYPES)[number];

export const ACTIVITIES = [
  "walking", "running", "cycling", "swimming", "strength", "yoga", "hiking", "team_sport", "racket_sport",
] as const;
export type Activity = (typeof ACTIVITIES)[number];
export const MAX_ACTIVITY_NAME = 60;
/** In minutes. */
export const MAX_DURATION = 999;

interface Recorded {
  /** Made by the device, so that sending an event twice records it once. */
  id: string;
  day: string;
  /** "HH:MM" */
  time: string;
  /** The app filled in the time and the user has not changed it. */
  time_prefilled: boolean;
}
export interface SymptomEvent extends Recorded {
  kind: "symptom";
  /** One of SYMPTOMS, or the user's own words. */
  symptom: string;
  /** From 1 to 10. */
  intensity: number;
}
export interface StoolEvent extends Recorded {
  kind: "stool";
  stool_type: StoolType;
  stool_note: string;
}
export interface MedicationEvent extends Recorded {
  kind: "medication";
  /** The user's own words, often with the dose. */
  medication: string;
}
export interface ActivityEvent extends Recorded {
  kind: "activity";
  /** One of ACTIVITIES, or the user's own words. */
  activity: string;
  /** null when the user did not say. */
  duration_minutes: number | null;
}
export type DayEvent = SymptomEvent | StoolEvent | MedicationEvent | ActivityEvent;
/** What is specific to each. */
export type EventContent =
  | Omit<SymptomEvent, keyof Recorded> | Omit<StoolEvent, keyof Recorded>
  | Omit<MedicationEvent, keyof Recorded> | Omit<ActivityEvent, keyof Recorded>;

/** Starts with the time, so that events sort in the order they were recorded. */
export function newEventId(position = 0): string {
  return `${(Date.now() + position).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isEventId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9-]{1,40}$/.test(value);
}

/** Checks what a client sent. Returns null if anything is missing, unknown or invalid. */
export function parseEvent(id: unknown, value: Record<string, unknown>): DayEvent | null {
  // An app that was offline during an update can still send events without time_prefilled.
  const { kind, day, time, time_prefilled = true, ...content } = value;
  if (!isEventId(id) || !isDay(day) || !isTime(time) || typeof time_prefilled !== "boolean") return null;
  const recorded = { id, day, time, time_prefilled };
  const only = (...fields: string[]) => Object.keys(content).every((field) => fields.includes(field));
  const isName = (name: unknown, max: number): name is string => typeof name === "string" && name.trim() !== "" && name.length <= max;

  if (kind === "symptom") {
    const { symptom, intensity } = content;
    if (!only("symptom", "intensity") || !isName(symptom, MAX_SYMPTOM_NAME) || !INTENSITIES.includes(intensity as 1)) return null;
    return { ...recorded, kind, symptom, intensity: intensity as number };
  }
  if (kind === "stool") {
    const { stool_type, stool_note } = content;
    if (!only("stool_type", "stool_note") || !STOOL_TYPES.includes(stool_type as StoolType) || !isText(stool_note)) return null;
    return { ...recorded, kind, stool_type: stool_type as StoolType, stool_note };
  }
  if (kind === "medication") {
    const { medication } = content;
    return only("medication") && isName(medication, MAX_MEDICATION_NAME) ? { ...recorded, kind, medication } : null;
  }
  if (kind === "activity") {
    const { activity, duration_minutes: duration } = content;
    if (!only("activity", "duration_minutes") || !isName(activity, MAX_ACTIVITY_NAME)) return null;
    if (duration !== null && !(Number.isInteger(duration) && Number(duration) >= 1 && Number(duration) <= MAX_DURATION)) return null;
    return { ...recorded, kind, activity, duration_minutes: duration as number | null };
  }
  return null;
}

export type Entry = Meal | DayEvent;

export function isEvent(entry: Entry): entry is DayEvent {
  return "kind" in entry;
}

/** The time of a meal is its usual one until the user sets it. */
export function timeOf(entry: Entry): string | null {
  return entry.time ?? (isEvent(entry) || isSnack(entry.slot) ? null : USUAL_TIME[entry.slot]);
}

/** Everything in the order it happened. Within a day, what has no time comes last. */
export function chronological<Each extends Entry>(entries: Each[]): Each[] {
  const order = (entry: Entry) => {
    const time = timeOf(entry) ?? "99:99";
    const late = !isEvent(entry) && isAfterMidnight(entry.slot, time);
    return `${entry.day} ${late ? "24+" : ""}${time} ${isEvent(entry) ? entry.id : ""}`;
  };
  return entries
    .map((entry) => ({ entry, key: order(entry) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ entry }) => entry);
}
