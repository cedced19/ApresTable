import assert from "node:assert/strict";
import { test } from "node:test";
import { FOOD_LISTS } from "../server/foods.ts";
import { LANGS } from "../shared/api.ts";
import { addDays } from "../shared/days.ts";
import { MAX_TEXT, type Slot } from "../shared/meals.ts";
import { CommonFoods, PastFoods, plainText, SECTIONS, usualNames, type PastMeal } from "../web/suggestions.ts";

const TODAY = "2026-12-28";
/** The first one was noted yesterday, the next one the day before… */
const noted = (slot: Slot, ...foods: string[]): PastMeal[] => foods.map((food, i) => ({ day: addDays(TODAY, -1 - i), slot, food }));

const BREAKFASTS = noted("breakfast", "Café, tartines beurre confiture", "Thé vert et tartines", "Café, yaourt", "Un café, 2 tartines", "Café, tartines", "Thé vert, croissant");
const LUNCHES = noted("lunch", "Pâtes au saumon, salade verte", "Riz, poulet, brocolis", "Pâtes au pesto\nyaourt", "Riz, poulet, café", "pates au saumon et salade verte", "Sandwich jambon beurre");
const DINNERS = noted("dinner", "Soupe de légumes, pain", "KFC", "Soupe de légumes, pain, fromage", "Croque-monsieur, jus d'orange", "Pizza");
const ALL = [...BREAKFASTS, ...LUNCHES, ...DINNERS];

const suggest = (slot: Slot, text: string, caret?: number, meals = ALL) => new PastFoods(meals, { day: TODAY, slot }).suggest(text, caret);
const labels = (...args: Parameters<typeof suggest>) => suggest(...args).map(({ label }) => label);
const first = (...args: Parameters<typeof suggest>) => suggest(...args)[0]?.text;

test("an empty meal gets the usual foods of the same meal", () => {
  assert.deepEqual(labels("breakfast", "").slice(0, 3), ["Café", "Tartines", "Thé vert"]);
  assert.deepEqual(labels("dinner", "").slice(0, 2), ["Soupe de légumes", "Pain"]);
  assert.ok(["Riz", "Pâtes au saumon", "Pâtes"].includes(labels("lunch", "")[0]!));
  assert.deepEqual(labels("lunch", "", 0, []), []);
  assert.ok(new PastFoods([], { day: TODAY, slot: "lunch" }).isEmpty);
});

test("groups of words are suggested as a whole, without their meaningless parts", () => {
  assert.deepEqual(labels("lunch", "Pâ").slice(0, 3), ["Pâtes", "Pâtes au saumon", "Pâtes au pesto"]);
  assert.deepEqual(labels("dinner", "s")[0], "soupe de légumes");
  for (const text of ["", "s", "l", "au", "de", "lég"]) {
    for (const label of labels("dinner", text)) assert.doesNotMatch(label, /^(au|de|d|et|un|2|légumes|vert)( |$)|( au| de| et)$/i, label);
  }
  // "2 tartines" and "Un café" are the same foods as "tartines" and "café".
  assert.equal(labels("breakfast", "ta")[0], "tartines");
});

test("typing completes a word, whatever the accents, capitals and plural", () => {
  assert.equal(first("lunch", "pat"), "pâtes");
  assert.equal(first("lunch", "Pat"), "Pâtes");
  assert.equal(first("breakfast", "the"), "thé vert");
  assert.equal(first("lunch", "Riz, pou"), "Riz, poulet");
  assert.equal(first("lunch", "pâtes au s"), "pâtes au saumon");
  assert.equal(first("lunch", "Un café, pâtes au "), "Un café, pâtes au saumon");
  assert.equal(first("lunch", "saum"), "pâtes au saumon", "also from a word inside");
  assert.equal(first("dinner", "croque m"), "croque-monsieur");
  assert.equal(first("dinner", "jus d'"), "jus d'orange");
  assert.equal(first("dinner", "kf"), "KFC", "its capitals are part of the name");
  assert.deepEqual(labels("lunch", "xyz"), []);
});

test("a complete food is followed by those that go with it", () => {
  const [next] = suggest("lunch", "Riz");
  assert.deepEqual(next, { label: "poulet", adds: true, text: "Riz, poulet", caret: 11 });
  assert.equal(first("dinner", "Soupe de légumes"), "Soupe de légumes, pain");
  assert.equal(first("dinner", "Soupe de légumes, "), "Soupe de légumes, pain");
  assert.equal(first("lunch", "Riz et "), "Riz et poulet");
  assert.equal(first("lunch", "Riz\n"), "Riz\nPoulet");
  assert.equal(first("lunch", "Riz\nbrocolis"), "Riz\nbrocolis\nPoulet", "with the separator already used");
  assert.equal(first("breakfast", "un "), "un café");
  for (const { label } of suggest("lunch", "Riz, poulet, ")) assert.doesNotMatch(label, /riz|poulet/i, "never what is already there");
});

test("an unknown word is only finished once nobody is writing", () => {
  const past = new PastFoods(ALL, { day: TODAY, slot: "lunch" });
  assert.deepEqual(past.suggest("Riz, quinoa"), []);
  assert.equal(past.suggest("Riz, quinoa", 11, false)[0]?.text, "Riz, quinoa, poulet");
  assert.deepEqual(past.suggest("Riz au", 6, false), []);
});

test("the place of the caret is followed", () => {
  assert.deepEqual(suggest("lunch", "Pou, salade", 3)[0], { label: "Poulet", adds: false, text: "Poulet, salade", caret: 6 });
  assert.deepEqual(suggest("lunch", "Poulet salade", 3), [], "nothing in the middle of an item");
});

test("without commas, what is often written is found all the same", () => {
  const meals = noted("lunch", "riz poulet curry", "poulet curry avec du riz", "un poulet curry", "lentilles");
  assert.equal(labels("lunch", "pou", 3, meals)[0], "poulet curry");
  assert.equal(labels("lunch", "", 0, meals)[0], "poulet curry", "without a capital, as this person writes");
});

test("recent foods come before old ones", () => {
  const old = ["Raclette", "Raclette", "Raclette"].map((food, i): PastMeal => ({ day: addDays(TODAY, -200 - i), slot: "dinner", food }));
  assert.equal(labels("dinner", "", 0, [...old, ...noted("dinner", "Ratatouille", "Ratatouille")])[0], "Ratatouille");
});

test("a suggestion never makes the text too long", () => {
  const text = `${"x".repeat(MAX_TEXT - 5)}, ri`;
  assert.deepEqual(suggest("lunch", text).filter((each) => each.text.length > MAX_TEXT), []);
});

const FR = new CommonFoods(FOOD_LISTS.fr.foods);
const EN = new CommonFoods(FOOD_LISTS.en.foods);
const common = (slot: Slot, text: string, meals: PastMeal[] = [], list = FR) =>
  new PastFoods(meals, { day: TODAY, slot }, list).suggest(text).map(({ label }) => label);

test("the lists of common foods are well written", () => {
  for (const lang of LANGS) {
    const { foods, version } = FOOD_LISTS[lang];
    assert.match(version, /^[0-9a-f]{16}$/);
    const seen = new Set<string>();
    let section = "";
    for (const line of foods.split("\n")) {
      if (line.startsWith("#")) {
        section = line.slice(1).trim();
        assert.ok(SECTIONS.includes(section as "meal"), line);
        continue;
      }
      for (const food of line.split(",").map((each) => each.trim()).filter(Boolean)) {
        assert.ok(food.length <= 40 && plainText(food).match(/[a-z]/), food);
        assert.ok(!seen.has(`${section}/${plainText(food)}`), `${lang}: "${food}" is twice in ${section}`);
        seen.add(`${section}/${plainText(food)}`);
      }
    }
    assert.ok(new CommonFoods(foods).foods.length > 600, lang);
    for (const each of SECTIONS) assert.ok([...seen].filter((food) => food.startsWith(`${each}/`)).length > 50, `${lang} ${each}`);
  }
});

test("without history, the common foods of the meal are suggested", () => {
  assert.deepEqual(common("breakfast", "").slice(0, 3), ["Café", "Thé", "Tartines"]);
  assert.equal(common("lunch", "")[0], "Pâtes à la bolognaise");
  assert.equal(common("snack-a", "")[0], "Pomme");
  assert.equal(common("breakfast", "", [], EN)[0], "Coffee");
  assert.ok(common("lunch", "pâtes au s").includes("pâtes au saumon"));
  assert.equal(common("dinner", "chicken t", [], EN)[0], "chicken tikka masala");
  assert.ok(common("lunch", "Pizza, ").includes("salade verte"), "after a dish, what goes along with it");
  assert.ok(!common("lunch", "Pizza, ").some((food) => /pizza|lasagnes|poulet frites/i.test(food)));
  const after = common("breakfast", "Café");
  assert.ok(after.includes("Café au lait") && after.includes("tartines"), "both longer names and what goes with it");
});

test("what the user writes comes before the common foods, once", () => {
  assert.equal(common("lunch", "pâ", ALL)[0], "pâtes");
  assert.equal(common("lunch", "", ALL)[0], labels("lunch", "")[0]);
  const found = common("lunch", "pâtes au s", ALL);
  assert.equal(found.filter((food) => food === "pâtes au saumon").length, 1);
  assert.equal(common("breakfast", "", noted("breakfast", "Chicorée", "Chicorée"))[0], "Chicorée");
  assert.ok(!common("breakfast", "", ALL).some((food) => /poulet|soupe/i.test(food)), "nothing from the other meals");
});

test("a suggestion is found at once, even among years of meals and the whole list", () => {
  const meals = Array.from({ length: 4000 }, (_, i): PastMeal => ({ day: addDays(TODAY, -1 - (i >> 2)), slot: "lunch", food: `Plat ${i % 97} au saumon, salade ${i % 7}, un café` }));
  const past = new PastFoods(meals, { day: TODAY, slot: "lunch" }, FR);
  past.suggest("p");
  const start = performance.now();
  for (let i = 0; i < 50; i++) for (const text of ["p", "pâtes au s", "riz, ", "plat 3"]) past.suggest(text);
  assert.ok((performance.now() - start) / 200 < 5, "less than 5 ms, far below what can be noticed");
});

test("medication: the usual ones first, each once, as last written", () => {
  const used = [
    { day: "2026-12-20", name: "doliprane" }, { day: "2026-12-27", name: "Doliprane" }, { day: "2026-12-26", name: "Smecta" },
    { day: "2026-06-01", name: "Gaviscon" }, { day: "2026-06-02", name: "Gaviscon" }, { day: "2026-06-03", name: "Gaviscon" },
  ];
  assert.deepEqual(usualNames(used, TODAY), ["Doliprane", "Smecta", "Gaviscon"]);
  assert.deepEqual(usualNames([], TODAY), []);
});
