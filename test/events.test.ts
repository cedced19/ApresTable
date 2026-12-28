import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVITIES, chronological, isEventId, newEventId, parseEvent, SYMPTOMS, type DayEvent, type Entry } from "../shared/events.ts";
import { emptyMeal, type Slot } from "../shared/meals.ts";

const DAY = "2026-12-28";
const symptom = { kind: "symptom", day: DAY, time: "14:10", time_prefilled: false, symptom: "bloating", intensity: 4 };
const stool = { kind: "stool", day: DAY, time: "09:05", time_prefilled: true, stool_type: 4, stool_note: "" };

const medication = { kind: "medication", day: DAY, time: "10:00", time_prefilled: true, medication: "Paracétamol 1 g" };

const activity = { kind: "activity", day: DAY, time: "18:00", time_prefilled: true, activity: "walking", duration_minutes: 45 };

test("complete events of each kind are accepted", () => {
  for (const each of [...ACTIVITIES, "Jardinage"]) assert.deepEqual(parseEvent("s", { ...activity, activity: each }), { id: "s", ...activity, activity: each });
  for (const duration_minutes of [null, 1, 999]) assert.ok(parseEvent("s", { ...activity, duration_minutes }));
  assert.deepEqual(parseEvent("m", medication), { id: "m", ...medication });
  assert.ok(parseEvent("m", { ...medication, medication: "x".repeat(100) }));
  for (const each of SYMPTOMS) assert.deepEqual(parseEvent("a-1", { ...symptom, symptom: each }), { id: "a-1", ...symptom, symptom: each });
  for (const intensity of [1, 10]) assert.ok(parseEvent("a", { ...symptom, intensity }));
  assert.ok(parseEvent("a", { ...symptom, symptom: "Vertiges" }));
  for (const stool_type of [1, 7]) assert.ok(parseEvent("a", { ...stool, stool_type, stool_note: "rien à signaler" }));
  const { time_prefilled: _, ...older } = symptom;
  assert.equal(parseEvent("a", older)?.time_prefilled, true, "sent by an older version of the app");
  assert.ok(isEventId(newEventId()) && newEventId() !== newEventId());
});

test("incomplete or invalid ones are refused", () => {
  for (const bad of [
    {}, { ...symptom, kind: "photo" }, { ...symptom, intensity: 0 }, { ...symptom, intensity: 11 }, { ...symptom, intensity: 2.5 },
    { ...symptom, intensity: null }, { ...symptom, symptom: " " }, { ...symptom, symptom: "x".repeat(61) }, { ...symptom, symptom: 3 },
    { ...symptom, time: "24:00" }, { ...symptom, time: null }, { ...symptom, time_prefilled: 1 }, { ...symptom, day: "2026-02-30" }, { ...symptom, stool_type: 3 },
    { ...stool, stool_type: 0 }, { ...stool, stool_type: 8 }, { ...stool, stool_note: undefined }, { ...stool, stool_note: "x".repeat(4001) },
    { ...stool, user_id: 2 },
    { ...medication, medication: " " }, { ...medication, medication: "x".repeat(101) }, { ...medication, medication: null }, { ...medication, intensity: 3 }, { ...symptom, medication: "x" },
    { ...activity, activity: "" }, { ...activity, activity: "x".repeat(61) }, { ...activity, duration_minutes: undefined }, { ...activity, duration_minutes: 0 },
    { ...activity, duration_minutes: 1000 }, { ...activity, duration_minutes: 1.5 }, { ...activity, duration_minutes: "45" }, { ...activity, intensity: 3 }, { ...medication, duration_minutes: 5 },
  ]) assert.equal(parseEvent("a", bad), null, JSON.stringify(bad).slice(0, 90));
  for (const id of ["", "A", "a/b", "x".repeat(41), undefined]) assert.equal(parseEvent(id, symptom), null);
});

test("everything is put in chronological order", () => {
  const meal = (slot: Slot, time: string | null, day = DAY): Entry => ({ day, slot, ...emptyMeal(slot), time });
  const event = (id: string, time: string): DayEvent => ({ id, kind: "stool", day: DAY, time, time_prefilled: true, stool_type: 4, stool_note: "" });
  const entries = [
    meal("dinner", "00:30"), meal("lunch", null), meal("breakfast", null), meal("snack-b", null), meal("snack-a", "16:00"),
    event("c", "12:30"), event("b", "11:59"), event("a", "12:30"), event("d", "23:50"), meal("breakfast", "09:00", "2026-12-29"),
  ];
  assert.deepEqual(chronological(entries).map((entry) => ("kind" in entry ? entry.id : entry.slot)), [
    "breakfast", "b", "lunch", "a", "c", "snack-a", "d", "dinner", "snack-b", "breakfast",
  ], "a dinner after midnight ends the evening, and what has no time comes last");
});
