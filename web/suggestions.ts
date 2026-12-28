// Suggests foods while a meal is being typed, from what was noted before.
// Everything is computed on the device.
//
// Each past meal is cut into items: "Pâtes au saumon, salade verte" has two.
// What is learned is these items, and the words and groups of words that they
// share. Then every past meal votes for what it contains. Its vote counts more if
// it is recent, if it is the same meal of the day, and if it has foods in common
// with what is already typed.
//
// A list of common foods completes them: see common-foods.ts. What the user
// writes always comes first.

import { isSnack, MAX_TEXT, type Slot } from "../shared/meals.ts";

export interface PastMeal {
  day: string;
  slot: Slot;
  food: string;
}

export interface Suggestion {
  label: string;
  /** Whether it is a new item, rather than the end of the one being typed. */
  adds: boolean;
  /** The whole text once it is chosen, and the place of the caret. */
  text: string;
  caret: number;
}

interface Word {
  /** Without capitals or accents. */
  plain: string;
  /** Also without the final s: the same for "tomate" and "tomates". */
  key: string;
  start: number;
  end: number;
}

interface Food {
  /** Its words, separated by one space. */
  plain: string;
  /** The same for two spellings of one food. */
  id: string;
  /** The keys of the words that mean something. */
  keys: string[];
}

interface Phrase extends Food {
  /** Positions in the list of past meals. */
  meals: number[];
  /** Whether it was once an item by itself. */
  whole: boolean;
  /** How it was written, and how often. */
  forms: Map<string, number>;
}

/** The headings of the list of common foods. "with" is what goes along with a meal, "other" is only found by typing. */
export const SECTIONS = ["breakfast", "meal", "with", "snack", "other"] as const;
type Section = (typeof SECTIONS)[number];

interface CommonFood extends Food {
  label: string;
  /** Its position in each section it is in: the most common ones come first. */
  ranks: Partial<Record<Section, number>>;
}

const MAX_MEALS = 400;
const MAX_WORDS = 5;
const MAX_SUGGESTIONS = 6;
/** After a complete food such as "café": leaves room for those that go with it. */
const MAX_LONGER = 3;
/** In days: a meal that old counts half as much. */
const HALF_LIFE = 45;
const OTHER_SLOT = 0.1;
/** Lunch for a dinner, and dinner for a lunch. */
const SIMILAR_SLOT = 0.3;
/** What a past meal still counts for when it has nothing in common with the text. */
const NOTHING_IN_COMMON = 0.1;
/** For "sau", "pâtes au saumon" comes after "saumon" or "sauce". */
const INSIDE = 0.4;

const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const CUT = /[\n\r,;:+&•/()]|[.!?](\s|$)|\s-\s/;
const JOINERS = new Set(["et", "puis", "and", "then"]);
/** Never at the start or at the end of a suggestion. Not "the": without its accent, "thé" is the same. */
const EMPTY_WORDS = new Set(
  ("a au aux avec ce ces cette chez d dans de des du en l la le les ma mes mon ou par peu plus pour sa sans ses sur tres un une " +
    "an at for in my of on or some to with g kg mg l cl dl ml x").split(" "),
);

export function plainText(text: string): string {
  return text.toLowerCase().replaceAll("œ", "oe").replaceAll("æ", "ae").normalize("NFD").replace(/\p{M}/gu, "");
}

const isEmptyWord = ({ plain }: Word) => EMPTY_WORDS.has(plain) || /^\d+$/.test(plain);
const keysOf = (words: Word[]) => words.filter((word) => !isEmptyWord(word)).map(({ key }) => key);
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The items of a text. The last one is empty if the text ends with a separator. */
function itemsOf(text: string): Word[][] {
  const items: Word[][] = [[]];
  let end = 0;
  for (const { 0: found, index: start } of text.matchAll(WORD)) {
    if (CUT.test(text.slice(end, start))) items.push([]);
    const word = toWord(found, start);
    end = word.end;
    // At the very end, "et" can still become another word.
    if (JOINERS.has(word.plain) && end < text.length) items.push([]);
    else items.at(-1)!.push(word);
  }
  if (CUT.test(text.slice(end))) items.push([]);
  return items;
}

/** Meals at which the same foods are eaten. */
const kindOf = (slot: Slot): "breakfast" | "meal" | "snack" => (isSnack(slot) ? "snack" : slot === "breakfast" ? slot : "meal");

function wordsOf(text: string): Word[] {
  return [...text.matchAll(WORD)].map(({ 0: found, index: start }) => toWord(found, start));
}

function toWord(found: string, start: number): Word {
  const plain = plainText(found);
  return { plain, key: plain.length > 3 ? plain.replace(/[sx]$/, "") : plain, start, end: start + found.length };
}

/** Every group of words that starts and ends with one that means something. */
function* groupsOf(item: Word[]): Generator<Word[]> {
  for (let from = 0; from < item.length; from++) {
    for (let to = from; to < Math.min(item.length, from + MAX_WORDS); to++) {
      if (!isEmptyWord(item[from]!) && !isEmptyWord(item[to]!)) yield item.slice(from, to + 1);
    }
  }
}

const keyOf = (words: Word[]) => words.map(({ key }) => key).join(" ");

function withoutEnds(item: Word[]): Word[] {
  const from = item.findIndex((word) => !isEmptyWord(word));
  return from < 0 ? [] : item.slice(from, item.findLastIndex((word) => !isEmptyWord(word)) + 1);
}

interface Match<F extends Food> {
  food: F;
  /** Where the end being typed starts in the text. */
  from: number;
  /** Whether it was found by a word in the middle, like "saumon" in "pâtes au saumon". */
  inside: boolean;
}

/**
 * Finds foods by the beginning of one of their words. These beginnings are
 * sorted, so that a few comparisons are enough, however long the list is.
 */
class FoodIndex<F extends Food> {
  #byId = new Map<string, F>();
  #entries: { start: string; food: F; inside: boolean }[] = [];

  constructor(foods: Iterable<F>) {
    for (const food of foods) {
      this.#byId.set(food.id, food);
      const words = food.plain.split(" ");
      words.forEach((word, i) => {
        if (i === 0 || !EMPTY_WORDS.has(word)) this.#entries.push({ start: words.slice(i).join(" "), food, inside: i > 0 });
      });
    }
    this.#entries.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  }

  has(id: string): boolean {
    return this.#byId.has(id);
  }

  /** The foods that end the item being typed, each with as much of it as possible. */
  matches(typed: Word[], typing: boolean): Match<F>[] {
    const found = new Map<F, Match<F>>();
    const first = typed.findIndex((word) => !isEmptyWord(word));
    for (const [i, word] of typed.entries()) {
      if (isEmptyWord(word) && !typing) continue;
      const rest = typed.slice(i);
      const keys = keysOf(rest).join(" ");
      const alone = typing && rest.length === 1 && word.plain.length > 1 && (first < 0 || first === i);
      for (const { food, inside } of this.#startingWith(rest.map(({ plain }) => plain).join(" ") + (typing ? "" : " "))) {
        if (found.has(food) || (inside && !alone) || food.keys.join(" ") === keys) continue;
        found.set(food, { food, from: word.start, inside });
      }
    }
    return [...found.values()].sort((a, b) => a.from - b.from);
  }

  *#startingWith(start: string) {
    let [low, high] = [0, this.#entries.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.#entries[middle]!.start < start) low = middle + 1;
      else high = middle;
    }
    for (; this.#entries[low]?.start.startsWith(start); low++) yield this.#entries[low]!;
  }
}

/** The list of common foods of a language: a heading per section, then foods separated by commas or lines. */
export class CommonFoods {
  readonly index: FoodIndex<CommonFood>;
  readonly foods: CommonFood[];

  constructor(list: string) {
    const foods = new Map<string, CommonFood>();
    let section: Section = "other";
    let rank = 0;
    for (const line of list.split("\n")) {
      const heading = /^#\s*(\w+)/.exec(line)?.[1];
      if (heading) {
        section = SECTIONS.find((each) => each === heading) ?? "other";
        rank = 0;
        continue;
      }
      for (const label of line.split(",").map((each) => each.trim()).filter(Boolean)) {
        const words = wordsOf(label);
        const id = keyOf(words);
        const food = foods.get(id) ?? { plain: words.map(({ plain }) => plain).join(" "), id, keys: keysOf(words), label, ranks: {} };
        food.ranks[section] ??= rank++;
        foods.set(id, food);
      }
    }
    this.foods = [...foods.values()];
    this.index = new FoodIndex(this.foods);
  }
}

export class PastFoods {
  #phrases = new Map<string, Phrase>();
  #index: FoodIndex<Phrase>;
  #common: CommonFoods | null;
  #kind: "breakfast" | "meal" | "snack";
  #meals: { keys: Set<string>; weight: number; sameKind: boolean }[] = [];
  /** Whether the user starts texts with a capital. */
  #capitals: boolean;

  /** `meals` must not contain the one being typed. */
  constructor(meals: PastMeal[], { day, slot }: { day: string; slot: Slot }, common: CommonFoods | null = null) {
    this.#common = common;
    this.#kind = kindOf(slot);
    const recent = meals.filter(({ food }) => food.trim() !== "").sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).slice(-MAX_MEALS);
    for (const meal of recent) {
      const age = Math.abs(Date.parse(day) - Date.parse(meal.day)) / 86_400_000;
      const sameKind = kindOf(meal.slot) === this.#kind;
      const alike = meal.slot === slot || (sameKind && isSnack(slot)) ? 1 : sameKind ? SIMILAR_SLOT : OTHER_SLOT;
      this.#learn(meal.food, 0.5 ** (age / HALF_LIFE) * alike, sameKind);
    }
    this.#clean();
    this.#index = new FoodIndex(this.#phrases.values());
    this.#capitals = recent.filter(({ food }) => /^\s*\p{Lu}/u.test(food)).length * 2 >= recent.length;
  }

  get isEmpty(): boolean {
    return this.#phrases.size === 0 && this.#common === null;
  }

  #learn(food: string, weight: number, sameKind: boolean) {
    const position = this.#meals.length;
    const items = itemsOf(food);
    this.#meals.push({ keys: new Set(items.flatMap(keysOf)), weight, sameKind });
    for (const item of items) {
      const whole = keyOf(withoutEnds(item));
      for (const words of groupsOf(item)) {
        const key = keyOf(words);
        const phrase: Phrase = this.#phrases.get(key) ?? { plain: "", id: key, keys: keysOf(words), meals: [], whole: false, forms: new Map() };
        phrase.plain = words.map(({ plain }) => plain).join(" ");
        if (phrase.meals.at(-1) !== position) phrase.meals.push(position);
        phrase.whole ||= key === whole;
        let form = food.slice(words[0]!.start, words.at(-1)!.end).replace(/\s+/g, " ");
        // The capital of a first word is not part of its name, unlike "KFC".
        const first = /(^|[\n.!?])[\s\-•*]*$/.test(food.slice(0, words[0]!.start));
        if (first && !/^\p{Lu}{2}/u.test(form)) form = form.charAt(0).toLowerCase() + form.slice(1);
        phrase.forms.set(form, (phrase.forms.get(form) ?? 0) + 1);
        this.#phrases.set(key, phrase);
      }
    }
  }

  /** Drops the groups that say nothing: seen once, or always part of the same longer one. */
  #clean() {
    for (const [key, { keys, whole, meals }] of this.#phrases) if (keys.length > 1 && !whole && meals.length < 2) this.#phrases.delete(key);
    const useless = new Set<string>();
    for (const [key, { meals }] of this.#phrases) {
      const words = key.split(" ");
      for (let from = 0; from < words.length; from++) {
        for (let to = from + 1; to <= words.length; to++) {
          const part = words.slice(from, to).join(" ");
          const phrase = part === key ? undefined : this.#phrases.get(part);
          if (phrase && !phrase.whole && meals.length >= 0.8 * phrase.meals.length) useless.add(part);
        }
      }
    }
    for (const key of useless) this.#phrases.delete(key);
  }

  /**
   * The best suggestions come first. `caret` is where the user is writing; when
   * nobody is (`writing` is false), the last word is finished, even an unknown one.
   */
  suggest(text: string, caret = text.length, writing = true): Suggestion[] {
    const before = text.slice(0, caret);
    const after = text.slice(caret);
    if (!/^[^\S\n]*($|[,;\n])/.test(after)) return []; // in the middle of an item
    const items = itemsOf(before);
    const typed = items.pop()!;
    const others = [...items, ...itemsOf(after)].flatMap(keysOf);
    const typing = typed.length > 0 && typed.at(-1)!.end === before.length;

    const insert = (from: number, separator: string, food: Phrase | CommonFood, adds: boolean): Suggestion => {
      const start = before.slice(0, from) + separator;
      const capital = adds ? this.#capitals && /(^|\n)\s*$/.test(start) : /\p{Lu}/u.test(before.charAt(from));
      let label = "label" in food ? food.label : [...food.forms].reduce((best, form) => (form[1] >= best[1] ? form : best))[0];
      if (capital) label = capitalized(label);
      return { label, adds, text: start + label + after, caret: start.length + label.length };
    };

    const isNew = ({ food }: { food: Food }) => !food.keys.some((key) => others.includes(key));
    const votes = this.#votes(others);
    const own = this.#index.matches(typed, typing)
      .filter(isNew)
      .map((match) => ({ ...match, score: votes(match.food) * (match.inside ? INSIDE : 1) }));
    const common = (this.#common?.index.matches(typed, typing) ?? [])
      .filter((match) => isNew(match) && !this.#index.has(match.food.id))
      .map((match) => ({ ...match, score: this.#commonness(match.food) * (match.inside ? INSIDE : 1) }));
    // The more of the text it completes, the better: for "pâtes au s", "pâtes au saumon" before "salade".
    const endings = [...own.sort((a, b) => b.score - a.score), ...common.sort((a, b) => b.score - a.score)]
      .sort((a, b) => a.from - b.from); // keeps the order of equals

    // After "un " comes a food, after "pâtes au " the end of this one.
    const started = typed.some((word) => !isEmptyWord(word));
    const last = keyOf(withoutEnds(typed));
    const finished = !typing || !writing || this.#index.has(last) || this.#common?.index.has(last) === true;
    const found: Suggestion[] = [];
    const canAdd = started ? finished && !isEmptyWord(typed.at(-1)!) : !typing;
    for (const { food, from } of endings.slice(0, canAdd && typing ? MAX_LONGER : MAX_SUGGESTIONS)) found.push(insert(from, "", food, false));
    if (canAdd) {
      const present = new Set([...others, ...keysOf(typed)]);
      const kept = before.trimEnd();
      const separator = text.includes("\n") && !text.includes(",") ? "\n" : ", ";
      for (const food of this.#goingWith([...present])) {
        if (found.length >= MAX_SUGGESTIONS) break;
        if (food.keys.some((key) => present.has(key))) continue;
        food.keys.forEach((key) => present.add(key)); // no second suggestion with the same food
        found.push(
          started ? insert(kept.length, separator, food, true) : insert(before.length, /[^\s'’(]$/.test(before) ? " " : "", food, true),
        );
      }
    }
    return found.filter(({ text }) => text.length <= MAX_TEXT);
  }

  /** The foods often eaten at this kind of meal along with those already there, then common ones. */
  #goingWith(present: string[]): (Phrase | CommonFood)[] {
    const votes = this.#votes(present);
    const own = [...this.#phrases.values()]
      .filter(({ meals }) => meals.length > 1 && meals.some((position) => this.#meals[position]!.sameKind))
      .map((phrase) => ({ phrase, score: votes(phrase) }))
      .sort((a, b) => b.score - a.score)
      .map(({ phrase }) => phrase);
    // Nobody eats a pizza with lasagne: once there is something, what goes along with it.
    const section = this.#kind === "meal" && present.length > 0 ? "with" : this.#kind;
    const common = (this.#common?.foods ?? [])
      .filter(({ ranks }) => ranks[section] !== undefined)
      .sort((a, b) => a.ranks[section]! - b.ranks[section]!);
    return [...own, ...common];
  }

  /** From 0 to 1. Foods of this kind of meal come first. */
  #commonness({ ranks }: CommonFood): number {
    const score = (rank: number | undefined, weight: number) => (rank === undefined ? 0 : weight / (1 + rank / 20));
    return Math.max(...SECTIONS.map((section) =>
      score(ranks[section], section === this.#kind || (section === "with" && this.#kind === "meal") ? 1 : 0.3)));
  }

  /** How much the past meals speak for a phrase, given the foods already in the text. */
  #votes(context: string[]): (phrase: Phrase) => number {
    const wanted = new Set(context);
    const weights = this.#meals.map(({ keys, weight }) => {
      if (wanted.size === 0) return weight;
      const common = [...wanted].filter((key) => keys.has(key)).length;
      return weight * (NOTHING_IN_COMMON + common / wanted.size);
    });
    return ({ meals }) => meals.reduce((sum, position) => sum + weights[position]!, 0);
  }
}

/** Names already used, the most usual first. "Doliprane" and "doliprane" are the same. */
export function usualNames(used: { day: string; name: string }[], day: string): string[] {
  const names = new Map<string, { name: string; last: string; score: number }>();
  for (const { day: when, name } of used) {
    const key = plainText(name).replace(/\s+/g, " ").trim();
    const known = names.get(key) ?? { name, last: "", score: 0 };
    known.score += 0.5 ** (Math.abs(Date.parse(day) - Date.parse(when)) / 86_400_000 / HALF_LIFE);
    if (when >= known.last) [known.name, known.last] = [name, when];
    names.set(key, known);
  }
  return [...names.values()].sort((a, b) => b.score - a.score).map(({ name }) => name);
}
