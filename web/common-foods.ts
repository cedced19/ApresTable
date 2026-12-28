// The list of common foods on this device. The server has it; it is downloaded
// once per language, then only checked at each start of the app.

import { LANGS, type FoodList, type Lang } from "../shared/api.ts";
import { ApiError, getFoods, Unreachable } from "./api.ts";
import { CommonFoods } from "./suggestions.ts";

const keyOf = (lang: Lang) => `aprestable.foods.${lang}`;
/** Reading a list takes a moment: only once. */
const lists = new Map<Lang, { version: string; foods: CommonFoods }>();
const checked = new Set<Lang>();

export function commonFoods(lang: Lang): CommonFoods | null {
  const saved = lists.has(lang) ? null : localStorage.getItem(keyOf(lang));
  if (saved) use(lang, JSON.parse(saved) as FoodList);
  return lists.get(lang)?.foods ?? null;
}

function use(lang: Lang, { version, foods }: FoodList) {
  lists.set(lang, { version, foods: new CommonFoods(foods) });
}

/** When logging out: nothing stays on the device. */
export function forgetCommonFoods() {
  for (const lang of LANGS) localStorage.removeItem(keyOf(lang));
  lists.clear();
  checked.clear();
}

/** Asks the server, once per start of the app. Returns whether the list is new. */
export async function refreshCommonFoods(lang: Lang): Promise<boolean> {
  if (checked.has(lang)) return false;
  checked.add(lang);
  commonFoods(lang);
  try {
    const list = await getFoods(lang, lists.get(lang)?.version);
    if (!list) return false;
    use(lang, list);
    try {
      localStorage.setItem(keyOf(lang), JSON.stringify(list));
    } catch {
      // Storage is full: it will be downloaded again next time.
    }
    return true;
  } catch (error) {
    if (!(error instanceof Unreachable || error instanceof ApiError)) throw error;
    checked.delete(lang);
    return false;
  }
}
