import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Database } from "../server/db.ts";

function withUsers() {
  const db = new Database(":memory:");
  return { db, ana: db.logIn("ana@example.com", "fr"), bob: db.logIn("bob@example.com", "en") };
}

test("the account is created once and keeps its language", () => {
  const { db, ana } = withUsers();
  const again = db.logIn("ana@example.com", "en");
  assert.equal(again.id, ana.id);
  assert.equal(again.lang, "fr");
  db.setLang(ana.id, "en");
  assert.equal(db.findUser("ana@example.com")?.lang, "en");
  assert.equal(db.findUser("bob@example.com")?.lang, "en");
});

test("a meal starts from its default values and changes add up", () => {
  const { db, ana } = withUsers();
  assert.deepEqual(db.saveMeal(ana.id, "2026-12-28", "breakfast", { food: "café" }), {
    day: "2026-12-28", slot: "breakfast", food: "café", feeling: null, feeling_note: "",
    external_sickness: false, sleep_hours: 8,
  });
  db.saveMeal(ana.id, "2026-12-28", "breakfast", { feeling: 4, sleep_hours: 6.5 });
  const [meal] = db.meals(ana.id, "2026-12-28", "2026-12-28");
  assert.equal(meal?.food, "café", "a change to one field must not erase the others");
  assert.equal(meal?.feeling, 4);
  assert.equal(meal?.sleep_hours, 6.5);
});

test("clearing a meal removes it", () => {
  const { db, ana } = withUsers();
  db.saveMeal(ana.id, "2026-12-28", "lunch", { food: "soupe", feeling: 2 });
  assert.notEqual(db.saveMeal(ana.id, "2026-12-28", "lunch", { food: "" }), null);
  assert.equal(db.saveMeal(ana.id, "2026-12-28", "lunch", { feeling: null }), null);
  assert.deepEqual(db.allMeals(ana.id), []);
});

test("meals come out in the order they are eaten", () => {
  const { db, ana } = withUsers();
  for (const slot of ["dinner", "lunch", "breakfast"] as const) db.saveMeal(ana.id, "2026-12-28", slot, { food: slot });
  db.saveMeal(ana.id, "2026-12-27", "dinner", { food: "veille" });
  assert.deepEqual(db.allMeals(ana.id).map((meal) => meal.food), ["veille", "breakfast", "lunch", "dinner"]);
});

test("a user can never read or change the meals of another", () => {
  const { db, ana, bob } = withUsers();
  db.saveMeal(ana.id, "2026-12-28", "dinner", { food: "secret" });
  assert.deepEqual(db.allMeals(bob.id), []);
  db.saveMeal(bob.id, "2026-12-28", "dinner", { food: "autre" });
  db.saveMeal(bob.id, "2026-12-28", "dinner", { food: "" });
  assert.deepEqual(db.allMeals(ana.id).map((meal) => meal.food), ["secret"]);
});

test("allowed addresses can be added twice and removed", () => {
  const { db, ana } = withUsers();
  db.allow("new@example.com", ana.id);
  db.allow("new@example.com", ana.id);
  assert.deepEqual(db.allowedEmails(), ["new@example.com"]);
  assert.ok(db.isAllowed("new@example.com"));
  db.disallow("new@example.com");
  assert.ok(!db.isAllowed("new@example.com"));
});

test("data is still there after reopening the file", () => {
  const folder = mkdtempSync(join(tmpdir(), "aprestable-"));
  try {
    const path = join(folder, "sub", "test.db");
    const first = new Database(path);
    first.saveMeal(first.logIn("ana@example.com", "fr").id, "2026-12-28", "lunch", { food: "crêpes" });
    first.close();
    const second = new Database(path);
    assert.equal(second.allMeals(second.findUser("ana@example.com")!.id)[0]?.food, "crêpes");
    second.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
