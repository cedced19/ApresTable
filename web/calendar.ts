import { monthGrid, monthOf, weekOf } from "../shared/days.ts";
import { SLOTS } from "../shared/meals.ts";
import { h } from "./dom.ts";
import { formatDay, t } from "./i18n/index.ts";
import type { Store } from "./store.ts";

interface CalendarOptions {
  store: Store;
  today: string;
  selected: string;
  onPick: (day: string) => void;
}

/** The seven days around the selected one, from Monday. */
export function weekStrip(options: CalendarOptions): HTMLElement {
  return h("div", { class: "days" }, ...weekdayNames(), ...weekOf(options.selected).map((day) => dayButton(day, options)));
}

export function monthView(month: string, options: CalendarOptions): HTMLElement {
  return h(
    "div",
    { class: "days" },
    ...weekdayNames(),
    ...monthGrid(month).map((day) => dayButton(day, options, monthOf(day) !== month)),
  );
}

function weekdayNames(): HTMLElement[] {
  return weekOf("2026-12-28").map((day) =>
    h("span", { class: "weekday", "aria-hidden": "true" }, formatDay(day, { weekday: "short" }).replace(".", "")),
  );
}

function dayButton(day: string, { store, today, selected, onPick }: CalendarOptions, outside = false): HTMLElement {
  const meals = SLOTS.map((slot) => store.get(day, slot));
  const count = meals.filter((meal) => meal.noted).length;
  const label = formatDay(day, { weekday: "long", day: "numeric", month: "long" });
  return h(
    "button",
    {
      type: "button",
      class: `day${day === today ? " today" : ""}${outside ? " outside" : ""}`,
      "data-key": day,
      "aria-pressed": String(day === selected),
      "aria-label": count > 0 ? `${label}, ${t.mealsNoted(count)}` : label,
      disabled: day > today,
      onclick: () => onPick(day),
    },
    h("span", { class: "number" }, String(Number(day.slice(8)))),
    // Always three places, so that a dot's position tells which meal it is.
    h("span", { class: "dots" }, ...meals.map(({ noted, content }) =>
      h("i", { class: noted ? `dot feeling-${content.feeling ?? 0}` : "dot" }))),
  );
}
