import assert from "node:assert/strict";
import { test } from "node:test";
import { exportMeals } from "../server/export.ts";
import type { Meal } from "../shared/meals.ts";

const MEALS: Meal[] = [
  {
    day: "2026-12-27", slot: "dinner", food: 'Crêpes "maison", cidre\n\n# pas un titre\r\nœufs', feeling: 2,
    feeling_note: "ballonné, fatigué", external_sickness: true, sleep_hours: 0,
  },
  {
    day: "2026-12-28", slot: "breakfast", food: "", feeling: null, feeling_note: "",
    external_sickness: false, sleep_hours: 7.5,
  },
];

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
  assert.deepEqual(header, ["day", "slot", "food", "feeling", "feeling_note", "external_sickness", "sleep_hours"]);
  assert.deepEqual(first, ["2026-12-27", "dinner", MEALS[0]!.food, "2", "ballonné, fatigué", "true", "0"]);
  assert.deepEqual(second, ["2026-12-28", "breakfast", "", "", "", "false", "7.5"]);
  assert.equal(rest.length, 0);
});

test("JSON holds the same meals, with an explanation of each field", () => {
  const data = JSON.parse(exportMeals("json", MEALS, "en", "2026-12-28"));
  assert.deepEqual(data.meals, MEALS);
  assert.equal(data.version, 1);
  assert.deepEqual(Object.keys(data.fields), Object.keys(MEALS[0]!));
});

test("Markdown has one section per day and keeps texts inside their item", () => {
  const text = exportMeals("md", MEALS, "fr", "2026-12-28");
  assert.match(text, /2 repas notés, du 2026-12-27 au 2026-12-28\. Exporté le 2026-12-28\./);
  assert.match(text, /## 2026-12-27 \(dimanche\)\n\n### dinner\n\n- food: Crêpes "maison", cidre\n  # pas un titre\n  œufs\n- feeling: 2\/5\n- feeling_note: ballonné, fatigué\n- external_sickness: true\n- sleep_hours: 0\n/);
  assert.match(text, /## 2026-12-28 \(lundi\)\n\n### breakfast\n\n- sleep_hours: 7\.5\n$/);
  assert.match(text, /n'a pas été noté/);
  assert.match(text, /un 8 peut simplement ne pas avoir été modifié/);
});

test("an empty diary can be exported in both languages", () => {
  for (const lang of ["fr", "en"] as const) {
    for (const format of ["md", "csv", "json"] as const) assert.ok(exportMeals(format, [], lang, "2026-12-28").length > 0);
  }
  assert.match(exportMeals("md", [], "en", "2026-12-28"), /0 meals noted\. Exported on/);
});
