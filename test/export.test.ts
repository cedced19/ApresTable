import assert from "node:assert/strict";
import { test } from "node:test";
import { exportDiary } from "../server/export.ts";
import type { DayEvent } from "../shared/events.ts";
import { DEFAULT_HABITS, type Habits } from "../shared/habits.ts";
import type { Meal } from "../shared/meals.ts";

const MEALS: Meal[] = [
  {
    day: "2026-12-27", slot: "dinner", food: 'Crêpes "maison", cidre\n\n# pas un titre\r\nœufs', feeling: 2,
    feeling_note: "ballonné, fatigué", external_sickness: true, sleep_hours: 0, skipped: null, time: "20:15", time_prefilled: false,
  },
  {
    day: "2026-12-28", slot: "breakfast", food: "", feeling: null, feeling_note: "",
    external_sickness: false, sleep_hours: 7.5, skipped: null, time: null, time_prefilled: false,
  },
];

function exported({ time_prefilled: _, ...meal }: Meal, time: string, time_set_by_user: boolean) {
  return { ...meal, time, time_set_by_user, skipped: false, skipped_set_by_user: false };
}

const exportMeals = (format: "md" | "csv" | "json", meals: Meal[], lang: "fr" | "en", today: string, events: DayEvent[] = [], habits: Habits = DEFAULT_HABITS, time = "23:59") =>
  exportDiary(format, { meals, events, habits }, lang, today, time);

/** A small RFC 4180 reader, to check the file the way a spreadsheet reads it. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "," || char === "\r") { rows.at(-1)!.push(cell); cell = ""; if (char === "\r") { rows.push([]); i++; } }
    else cell += char;
  }
  return rows.slice(0, -1);
}

test("CSV keeps accents, quotes, commas and line breaks", () => {
  const text = exportMeals("csv", MEALS, "fr", "2026-12-28");
  assert.equal(text.charCodeAt(0), 0xfeff);
  const [header, first, second, ...rest] = readCsv(text.slice(1));
  assert.deepEqual(header, ["day", "slot", "time", "time_set_by_user", "skipped", "skipped_set_by_user", "food", "feeling", "feeling_note", "external_sickness", "sleep_hours", "symptom", "intensity", "stool_type", "stool_note", "medication", "activity", "duration_minutes"]);
  assert.deepEqual(first, ["2026-12-27", "dinner", "20:15", "true", "false", "false", MEALS[0]!.food, "2", "ballonné, fatigué", "true", "0", "", "", "", "", "", "", ""]);
  assert.deepEqual(second, ["2026-12-28", "breakfast", "08:00", "false", "false", "false", "", "", "", "false", "7.5", "", "", "", "", "", "", ""]);
  assert.equal(rest.length, 0);
});

test("JSON holds the same meals, with an explanation of each field", () => {
  const data = JSON.parse(exportMeals("json", MEALS, "en", "2026-12-28"));
  assert.deepEqual(data.meals, [
    exported(MEALS[0]!, "20:15", true),
    exported(MEALS[1]!, "08:00", false),
  ]);
  assert.equal(data.version, 8);
  assert.deepEqual(data.period, { from: null, to: null });
  assert.deepEqual(Object.keys(data.fields), [...Object.keys(data.meals[0]), "symptom", "intensity", "stool_type", "stool_note", "medication", "activity", "duration_minutes"]);
});

test("Markdown has one section per day and keeps texts inside their item", () => {
  const text = exportMeals("md", MEALS, "fr", "2026-12-28");
  assert.match(text, /2 repas notés, du 2026-12-27 au 2026-12-28\. Exporté le 2026-12-28\./);
  assert.match(text, /## 2026-12-27 \(dimanche\)\n\n### dinner\n\n- time: 20:15\n- time_set_by_user: true\n- food: Crêpes "maison", cidre\n  # pas un titre\n  œufs\n- feeling: 2\/5\n- feeling_note: ballonné, fatigué\n- external_sickness: true\n- sleep_hours: 0\n/);
  assert.match(text, /## 2026-12-28 \(lundi\)\n\n### breakfast\n\n- time: 08:00\n- time_set_by_user: false\n- sleep_hours: 7\.5\n$/);
  assert.match(text, /false si l'heure vient de l'application, donc approximative/);
  assert.match(text, /n'a pas été noté/);
  assert.match(text, /un 8 peut simplement ne pas avoir été modifié/);
});

test("snacks only export what is asked for them", () => {
  const snack = (slot: "snack-a" | "snack-b", food: string, time: string | null, time_prefilled = false): Meal =>
    ({ day: "2026-12-28", slot, food, skipped: null, time, time_prefilled, feeling: null, feeling_note: "", external_sickness: false, sleep_hours: 0 });
  const meals = [MEALS[1]!, snack("snack-a", "pomme", "16:00"), snack("snack-b", "noix", null)];

  const markdown = exportMeals("md", meals, "fr", "2026-12-28");
  assert.match(markdown, /1 repas noté, 2 snacks, du/);
  assert.match(markdown, /### snack\n\n- time: 16:00\n- time_set_by_user: true\n- food: pomme\n\n### snack\n\n- time_set_by_user: false\n- food: noix\n$/);
  const [, , first, second] = readCsv(exportMeals("csv", meals, "fr", "2026-12-28").slice(1));
  assert.deepEqual(first, ["2026-12-28", "snack", "16:00", "true", "", "", "pomme", "", "", "", "", "", "", "", "", "", "", ""]);
  assert.deepEqual(second, ["2026-12-28", "snack", "", "false", "", "", "noix", "", "", "", "", "", "", "", "", "", "", ""]);
  const last = JSON.parse(exportMeals("json", meals, "fr", "2026-12-28")).meals[2];
  assert.deepEqual([last.slot, last.time, last.time_set_by_user, last.sleep_hours], ["snack", null, false, null]);
  const [added] = JSON.parse(exportMeals("json", [snack("snack-a", "pomme", "16:12", true)], "fr", "2026-12-28")).meals;
  assert.deepEqual([added.time, added.time_set_by_user, "time_prefilled" in added], ["16:12", false, false]);
});

test("symptoms and stools are exported among the meals, in chronological order", () => {
  const events: DayEvent[] = [
    { id: "b", kind: "symptom", day: "2026-12-28", time: "14:10", time_prefilled: true, symptom: "bloating", intensity: 4 },
    { id: "a", kind: "stool", day: "2026-12-28", time: "07:15", time_prefilled: false, stool_type: 6, stool_note: "deux\n# fois" },
    { id: "c", kind: "symptom", day: "2026-12-29", time: "09:00", time_prefilled: true, symptom: "Vertiges, légers", intensity: 10 },
  ];
  const markdown = exportMeals("md", MEALS, "fr", "2026-12-29", events);
  assert.match(markdown, /2 repas notés, 2 symptômes, 1 passage aux toilettes, du 2026-12-27 au 2026-12-29/);
  assert.match(markdown, /### stool\n\n- time: 07:15\n- time_set_by_user: true\n- stool_type: 6\n- stool_note: deux\n  # fois\n\n### breakfast\n/);
  assert.match(markdown, /- sleep_hours: 7\.5\n\n### symptom\n\n- time: 14:10\n- time_set_by_user: false\n- symptom: bloating\n- intensity: 4\/10\n\n## 2026-12-29/);
  assert.match(markdown, /bloating \(ballonnements\)/);

  const rows = readCsv(exportMeals("csv", MEALS, "fr", "2026-12-29", events).slice(1));
  assert.deepEqual(rows.slice(1).map((row) => [row[1], row[2]]), [
    ["dinner", "20:15"], ["stool", "07:15"], ["breakfast", "08:00"], ["symptom", "14:10"], ["symptom", "09:00"],
  ]);
  assert.deepEqual(rows[5], ["2026-12-29", "symptom", "09:00", "false", "", "", "", "", "", "", "", "Vertiges, légers", "10", "", "", "", "", ""]);

  const json = JSON.parse(exportMeals("json", MEALS, "en", "2026-12-29", events));
  assert.equal(json.meals.length, 2);
  assert.deepEqual(json.symptoms[0], { day: "2026-12-28", time: "14:10", time_set_by_user: false, symptom: "bloating", intensity: 4 });
  assert.deepEqual(json.stools, [{ day: "2026-12-28", time: "07:15", time_set_by_user: true, stool_type: 6, stool_note: "deux\n# fois" }]);
});

test("medication is exported in the person's own words", () => {
  const events: DayEvent[] = ["Smecta", "Paracétamol 1 g, le soir"].map((medication, i) =>
    ({ id: `m${i}`, kind: "medication", day: "2026-12-28", time: `1${i}:30`, time_prefilled: i === 0, medication }));
  const markdown = exportMeals("md", MEALS, "fr", "2026-12-28", events);
  assert.match(markdown, /2 repas notés, 2 prises de médicament, du/);
  assert.match(markdown, /### medication\n\n- time: 11:30\n- time_set_by_user: true\n- medication: Paracétamol 1 g, le soir\n$/);
  assert.match(exportMeals("md", [], "en", "2026-12-28", events.slice(1)), /0 meals noted, 1 medication taken, from/);
  assert.deepEqual(readCsv(exportMeals("csv", MEALS, "fr", "2026-12-28", events).slice(1)).at(-1),
    ["2026-12-28", "medication", "11:30", "true", "", "", "", "", "", "", "", "", "", "", "", "Paracétamol 1 g, le soir", "", ""]);
  const json = JSON.parse(exportMeals("json", MEALS, "en", "2026-12-28", events));
  assert.deepEqual([json.meals.length, json.symptoms, json.stools], [2, [], []]);
  assert.deepEqual(json.medications[0], { day: "2026-12-28", time: "10:30", time_set_by_user: false, medication: "Smecta" });
});

test("physical activity is exported with its duration, if known", () => {
  const events: DayEvent[] = [{ activity: "running", duration_minutes: 45 }, { activity: "Jardinage", duration_minutes: null }].map((content, i) =>
    ({ id: `s${i}`, kind: "activity", day: "2026-12-28", time: `1${i}:30`, time_prefilled: i === 0, ...content }));
  const markdown = exportMeals("md", MEALS, "fr", "2026-12-28", events);
  assert.match(markdown, /2 repas notés, 2 activités physiques, du/);
  assert.match(markdown, /### activity\n\n- time: 10:30\n- time_set_by_user: false\n- activity: running\n- duration_minutes: 45\n\n### activity\n\n- time: 11:30\n- time_set_by_user: true\n- activity: Jardinage\n$/);
  assert.match(exportMeals("md", [], "en", "2026-12-28", events.slice(1)), /0 meals noted, 1 physical activity, from/);
  assert.deepEqual(readCsv(exportMeals("csv", MEALS, "fr", "2026-12-28", events).slice(1)).at(-2),
    ["2026-12-28", "activity", "10:30", "false", "", "", "", "", "", "", "", "", "", "", "", "", "running", "45"]);
  const json = JSON.parse(exportMeals("json", MEALS, "en", "2026-12-28", events));
  assert.equal(json.meals.length, 2);
  assert.deepEqual(json.activities[1], { day: "2026-12-28", time: "11:30", time_set_by_user: true, activity: "Jardinage", duration_minutes: null });
});

test("a chosen period is written in the file, as the rest is missing", () => {
  const diary = { meals: MEALS, events: [], habits: DEFAULT_HABITS };
  const text = (lang: "fr" | "en", from: string | null, to: string | null) => exportDiary("md", diary, lang, "2026-12-28", "23:59", { from, to });
  assert.match(text("fr", "2026-12-01", "2026-12-28"), /Exporté le 2026-12-28\.\n\nPériode choisie : du 2026-12-01 au 2026-12-28\. Ce qui a été noté en dehors n'est pas inclus\.\n\n## /);
  assert.match(text("fr", null, "2026-12-28"), /Période choisie : jusqu'au 2026-12-28\./);
  assert.match(text("en", "2026-12-01", null), /Chosen period: from 2026-12-01 on\./);
  assert.doesNotMatch(text("fr", null, null), /Période choisie/);
  const period = { from: "2026-12-01", to: null };
  assert.deepEqual(JSON.parse(exportDiary("json", diary, "en", "2026-12-28", "23:59", period)).period, period);
});

test("skipped meals say whether the user said so or it is a habit", () => {
  const skippedDinner: Meal = { ...MEALS[0]!, day: "2026-12-28", food: "", feeling: 3, feeling_note: "", external_sickness: false, skipped: true, time: "19:00", time_prefilled: true };
  const eatenLunch: Meal = { ...MEALS[0]!, day: "2026-12-29", slot: "lunch", food: "riz", skipped: false };
  const meals = [...MEALS, skippedDinner, eatenLunch];
  const habits: Habits = {
    ...DEFAULT_HABITS, breakfast: { time: "07:30", skipped: [["2026-12-29", null]] }, lunch: { time: "12:45", skipped: [["2026-12-28", null]] },
  };
  const rows = (time: string, today = "2026-12-29") => JSON.parse(exportMeals("json", meals, "fr", today, [], habits, time)).meals
    .map((meal: Record<string, unknown>) => [String(meal.day).slice(8), meal.slot, meal.time, meal.skipped, meal.skipped_set_by_user, meal.sleep_hours].join(" "));
  assert.deepEqual(rows("23:00"), [
    "27 dinner 20:15 false false 0", "28 breakfast 08:00 false false 7.5", "28 lunch  true false ", "28 dinner  true true 0",
    "29 breakfast  true false ", "29 lunch 20:15 false true 0",
  ]);
  assert.equal(rows("07:29").length, 5, "not before its usual time");

  const markdown = exportMeals("md", meals, "fr", "2026-12-29", [], habits);
  assert.match(markdown, /3 repas notés, 3 repas sautés, du/);
  assert.match(markdown, /### lunch\n\n- skipped: true\n- skipped_set_by_user: false\n\n### dinner\n\n- skipped: true\n- skipped_set_by_user: true\n- feeling: 3\/5\n/);
  assert.equal(markdown.match(/- skipped: false/g), null);
  const lunch = readCsv(exportMeals("csv", meals, "fr", "2026-12-29", [], habits).slice(1))[3];
  assert.deepEqual(lunch, ["2026-12-28", "lunch", "", "", "true", "false", "", "", "", "", "", "", "", "", "", "", "", ""]);
});

test("an empty diary can be exported in both languages", () => {
  for (const lang of ["fr", "en"] as const) {
    for (const format of ["md", "csv", "json"] as const) assert.ok(exportMeals(format, [], lang, "2026-12-28").length > 0);
  }
  assert.match(exportMeals("md", [], "en", "2026-12-28"), /0 meals noted\. Exported on/);
});
