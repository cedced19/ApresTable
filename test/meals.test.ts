import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, addMonths, isDay, localDay, monthGrid, weekOf } from "../shared/days.ts";
import { DEFAULT_HABITS, nearestSlot } from "../shared/habits.ts";
import { emptyMeal, isEmpty, isSlot, MAX_TEXT, newSnack, parsePatch, previousMeal } from "../shared/meals.ts";

test("the nearest meal changes at 10:00 and 15:30", () => {
  const at = (hours: number, minutes: number) => nearestSlot(new Date(2026, 11, 28, hours, minutes), DEFAULT_HABITS);
  assert.equal(at(0, 30), "breakfast");
  assert.equal(at(8, 0), "breakfast");
  assert.equal(at(9, 59), "breakfast");
  assert.equal(at(10, 0), "lunch");
  assert.equal(at(12, 0), "lunch");
  assert.equal(at(15, 29), "lunch");
  assert.equal(at(15, 30), "dinner");
  assert.equal(at(19, 0), "dinner");
  assert.equal(at(23, 59), "dinner");
});

test("only real days are accepted", () => {
  assert.ok(isDay("2026-12-28"));
  assert.ok(isDay("2028-02-29"));
  for (const wrong of ["2026-02-29", "2026-13-01", "2026-1-1", "28/12/2026", "", null, 20261228]) {
    assert.ok(!isDay(wrong), String(wrong));
  }
});

test("the local day follows the device's clock, not UTC", () => {
  assert.equal(localDay(new Date(2026, 0, 1, 0, 5)), "2026-01-01");
  assert.equal(localDay(new Date(2026, 11, 31, 23, 55)), "2026-12-31");
});

test("days, weeks and months across year and clock changes", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-29", 1), "2026-03-30"); // European clock change
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2026-01", -1), "2025-12");
  assert.deepEqual(weekOf("2026-12-28"), [
    "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
  ]);
  assert.equal(weekOf("2027-01-03")[0], "2026-12-28"); // Sunday ends the week
});

test("a month's grid is made of whole weeks and holds the whole month", () => {
  for (const [month, first, last, length] of [
    ["2026-12", "2026-11-30", "2027-01-03", 35],
    ["2027-02", "2027-02-01", "2027-02-28", 28], // exactly four weeks
    ["2026-08", "2026-07-27", "2026-09-06", 42], // six weeks
  ] as const) {
    const grid = monthGrid(month);
    assert.equal(grid[0], first);
    assert.equal(grid.at(-1), last);
    assert.equal(grid.length, length);
  }
});

test("the meal before breakfast is the dinner of the day before", () => {
  assert.deepEqual(previousMeal("2027-01-01", "breakfast"), { day: "2026-12-31", slot: "dinner" });
  assert.deepEqual(previousMeal("2027-01-01", "dinner"), { day: "2027-01-01", slot: "lunch" });
});

test("sleep starts at 8 hours for breakfast and 0 for the others", () => {
  assert.equal(emptyMeal("breakfast").sleep_hours, 8);
  assert.equal(emptyMeal("lunch").sleep_hours, 0);
  assert.equal(emptyMeal("dinner").sleep_hours, 0);
  assert.ok(isEmpty("breakfast", { ...emptyMeal("breakfast"), food: "  \n" }));
  assert.ok(!isEmpty("breakfast", { ...emptyMeal("breakfast"), sleep_hours: 0 }));
  assert.ok(!isEmpty("lunch", { ...emptyMeal("lunch"), external_sickness: true }));
  assert.ok(!isEmpty("lunch", { ...emptyMeal("lunch"), time: "12:00" }), "a time equal to the usual one is still an answer");
  assert.ok(!isEmpty("lunch", { ...emptyMeal("lunch"), skipped: true }));
  assert.ok(!isEmpty("lunch", { ...emptyMeal("lunch"), skipped: false }), "eaten although usually skipped is an answer");
  assert.ok(isEmpty("snack-1", { ...emptyMeal("snack-1"), time: "16:12", time_prefilled: true }));
});

test("a slot is one of the three meals or an identified snack", () => {
  for (const good of ["breakfast", "lunch", "dinner", "snack-1", newSnack()]) assert.ok(isSlot(good), good);
  for (const wrong of ["snack", "snack-", "snack-A", "snack-a/b", "snack-" + "x".repeat(17), "Lunch", "", null]) assert.ok(!isSlot(wrong), String(wrong));
});

test("changes sent by a client are checked field by field", () => {
  for (const good of [
    { food: "pâtes" }, { feeling: 1 }, { feeling: null }, { external_sickness: false },
    { sleep_hours: 7.5 }, { sleep_hours: 24 }, { time: "00:00" }, { time: "23:59" }, { time: null }, { skipped: true }, { skipped: false }, { skipped: null }, { time: "16:12", time_prefilled: true }, { food: "x".repeat(MAX_TEXT), feeling: 5 },
  ]) assert.ok(parsePatch(good), JSON.stringify(good).slice(0, 60));

  for (const wrong of [
    null, [], "food", {}, { food: 3 }, { food: "x".repeat(MAX_TEXT + 1) }, { feeling: 0 }, { feeling: 6 },
    { feeling: 2.5 }, { feeling: "3" }, { external_sickness: 1 }, { sleep_hours: -0.5 }, { sleep_hours: 24.5 },
    { sleep_hours: 7.3 }, { sleep_hours: "8" }, { time: "24:00" }, { time: "12:60" }, { time: "8:00" }, { time: "" }, { time: 12 }, { time_prefilled: 1 }, { skipped: 1 }, { skipped: "true" }, { user_id: 2 }, { food: "ok", day: "2026-12-28" },
    JSON.parse('{"__proto__": {"food": "x"}}'), { toString: "x" },
  ]) assert.equal(parsePatch(wrong), null, JSON.stringify(wrong)?.slice(0, 60));
});
