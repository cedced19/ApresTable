// The lists of common foods, one file per language in foods/. They are easy to
// edit: "#" and the name of a section, then foods separated by commas or lines,
// the most common first. The sections are in web/suggestions.ts.
//
// The app searches in its own copy, so that nothing is asked while typing. It
// only downloads a list again when its version has changed.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGS, type FoodList, type Lang } from "../shared/api.ts";

function read(lang: Lang): FoodList {
  const foods = readFileSync(join(import.meta.dirname, "foods", `${lang}.txt`), "utf8").replaceAll("\r\n", "\n");
  return { version: createHash("sha256").update(foods).digest("hex").slice(0, 16), foods };
}

/** Read once, when the server starts. */
export const FOOD_LISTS = Object.fromEntries(LANGS.map((lang) => [lang, read(lang)])) as Record<Lang, FoodList>;
