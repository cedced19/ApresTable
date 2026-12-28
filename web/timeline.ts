import { localDay, localTime } from "../shared/days.ts";
import { chronological, isEvent, type DayEvent, type Entry } from "../shared/events.ts";
import { isSkipped, usualSkips } from "../shared/habits.ts";
import { isSnack, SLOTS, USUAL_TIME, type Meal } from "../shared/meals.ts";
import { fill, h } from "./dom.ts";
import { intensityLevel, openStools, openSymptoms, symptomIcon, symptomName } from "./events.ts";
import { formatNumber, shortTime, t } from "./i18n/index.ts";
import { icon, type IconName } from "./icons.ts";
import type { Store } from "./store.ts";

const shown = new WeakMap<HTMLElement, string>();

/** Everything noted on a day, in the order it happened, with the meals usually skipped. */
export function showTimeline(container: HTMLElement, store: Store, day: string) {
  const meals = [...SLOTS, ...store.snacks(day)]
    .map((slot) => ({ slot, ...store.get(day, slot) }))
    .filter(({ noted }) => noted)
    .map(({ slot, content }): Meal => ({ day, slot, ...content }));
  const noted: Entry[] = [...meals, ...store.events(day)];
  const now = new Date();
  const entries = chronological([...noted, ...usualSkips(store.habits, noted, localDay(now), localTime(now))]);
  // Left alone when nothing changed: a deletion may be waiting for its second tap.
  const content = JSON.stringify([day, entries, store.habits]);
  if (shown.get(container) === content) return;
  shown.set(container, content);
  fill(
    container,
    h("h2", { class: "heading" }, icon("timeline"), t.timeline),
    entries.length > 0
      ? h("ol", {}, ...entries.map((entry) => (isEvent(entry) ? eventItem(entry, store) : mealItem(entry, isSkipped(store.habits, entry)))))
      : h("p", {}, t.nothingNoted),
  );
}

function item(kind: string, time: string, name: IconName, ...content: (HTMLElement | false)[]) {
  return h(
    "li", { class: `entry ${kind}` },
    h("span", { class: "when" }, time), h("span", { class: "node" }, icon(name)), h("div", { class: "grow" }, ...content),
  );
}

function fact(name: IconName, text: string, kind = "") {
  return h("p", { class: `fact ${kind}` }, icon(name), h("span", {}, text));
}

function mealItem({ slot, time, time_prefilled, food, feeling, feeling_note, external_sickness, sleep_hours, skipped: said }: Meal, skipped: boolean) {
  const about = !isSnack(slot) && (time === null || time_prefilled);
  const when = about ? t.aroundTime(shortTime(time ?? USUAL_TIME[slot])) : time !== null ? shortTime(time) : "?";
  const felt = [feeling !== null && t.felt(t.feelings[feeling]), feeling_note.trim()].filter(Boolean).join(t.colon);
  return item(
    `meal${about ? " about" : ""}${skipped ? " skipped" : ""}`, when, isSnack(slot) ? "snack" : slot,
    h("h3", {}, isSnack(slot) ? t.snack : t.slots[slot]),
    skipped && fact("skipped", said === null ? t.mealUsuallySkipped : t.mealSkipped),
    food.trim() !== "" && h("p", { class: "eaten" }, food.trim()),
    felt !== "" && fact(feeling ? `face${feeling}` : "feeling", felt, feeling ? `feeling-${feeling}` : ""),
    external_sickness && fact("sickness", t.sickness),
    sleep_hours > 0 && fact("sleep", t.slept(formatNumber(sleep_hours))),
  );
}

function eventItem(event: DayEvent, store: Store) {
  const symptom = event.kind === "symptom";
  const { day } = event;
  const open = () => (event.kind === "symptom" ? openSymptoms({ store, day, edited: event }) : openStools({ store, day, edited: event }));
  const name = symptom ? symptomName(event.symptom) : t.stools;
  const element = item(
    event.kind, shortTime(event.time), symptom ? symptomIcon(event.symptom) : `stool-${event.stool_type}`,
    // A tap anywhere on it opens it, the pencil shows that it can be changed.
    h("h3", {}, h("button", { type: "button", class: "edit", "data-key": event.id, "aria-label": t.editEntry(name), onclick: open }, name)),
    symptom
      ? h("p", { class: "intensity", "data-level": intensityLevel(event.intensity) },
          `${event.intensity}/10 · ${t.intensities[intensityLevel(event.intensity)]}`, icon("edit"))
      : h("p", { class: "shape" }, t.stoolNames[event.stool_type], icon("edit")),
    !symptom && event.stool_note !== "" && h("p", { class: "eaten" }, event.stool_note),
  );

  // Two taps, as it is easy to touch while scrolling.
  const bin = h("button", {
    type: "button", class: "round", "aria-label": t.deleteEntry(name), title: t.deleteEntry(name),
    onclick: () => {
      const confirm = h("button", {
        type: "button", class: "confirm",
        onclick: () => store.removeEvent(event.id),
        onblur: () => confirm.replaceWith(bin),
      }, t.confirmDelete);
      bin.replaceWith(confirm);
      confirm.focus({ preventScroll: true });
    },
  }, icon("trash"));
  element.append(bin);
  return element;
}
