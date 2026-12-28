import { addDays, localDay, localTime } from "../shared/days.ts";
import { chronological, isEvent, type DayEvent, type Entry } from "../shared/events.ts";
import { isSkipped, usualSkips } from "../shared/habits.ts";
import { isSnack, SLOTS, USUAL_TIME, type Meal } from "../shared/meals.ts";
import { fill, h } from "./dom.ts";
import {
  activityIcon, activityName, intensityLevel, openMedication, openSport, openStools, openSymptoms, symptomIcon, symptomName,
} from "./events.ts";
import { capitalize, formatDay, formatDuration, formatNumber, shortTime, t } from "./i18n/index.ts";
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
  const today = localDay(now);
  const entries = chronological([...noted, ...usualSkips(store.habits, noted, today, localTime(now))]);
  // Left alone when nothing changed: a deletion may be waiting for its second tap.
  const content = JSON.stringify([day, today, entries, store.habits]);
  if (shown.get(container) === content) return;
  shown.set(container, content);
  fill(
    container,
    h("h2", { class: "heading" }, icon("timeline"), h("span", {}, t.timeline, h("small", {}, dayName(day, today)))),
    entries.length > 0
      ? h("ol", {}, ...entries.map((entry) => (isEvent(entry) ? eventItem(entry, store) : mealItem(entry, isSkipped(store.habits, entry)))))
      : h("p", {}, t.nothingNoted),
  );
}

function dayName(day: string, today: string): string {
  if (day === today) return t.today;
  if (day === addDays(today, -1)) return t.yesterday;
  const year = day.slice(0, 4) === today.slice(0, 4) ? {} : ({ year: "numeric" } as const);
  return capitalize(formatDay(day, { weekday: "long", day: "numeric", month: "long", ...year }));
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

/** What is particular to each kind of event. */
function describe(event: DayEvent, store: Store): { name: string; icon: IconName; open: () => void; facts: (HTMLElement | false)[] } {
  const { day } = event;
  if (event.kind === "symptom") {
    const level = intensityLevel(event.intensity);
    return {
      name: symptomName(event.symptom), icon: symptomIcon(event.symptom),
      open: () => openSymptoms({ store, day, edited: event }),
      facts: [h("p", { class: "intensity", "data-level": level }, `${event.intensity}/10 · ${t.intensities[level]}`, icon("edit"))],
    };
  }
  if (event.kind === "stool") {
    return {
      name: t.stools, icon: `stool-${event.stool_type}`,
      open: () => openStools({ store, day, edited: event }),
      facts: [
        h("p", { class: "shape" }, t.stoolNames[event.stool_type], icon("edit")),
        event.stool_note !== "" && h("p", { class: "eaten" }, event.stool_note),
      ],
    };
  }
  if (event.kind === "activity") {
    const { activity, duration_minutes: duration } = event;
    return {
      name: activityName(activity), icon: activityIcon(activity),
      open: () => openSport({ store, day, edited: event }),
      facts: [h("p", { class: "shape" }, duration === null ? t.sport : formatDuration(duration), icon("edit"))],
    };
  }
  return {
    name: event.medication, icon: "medication",
    open: () => openMedication({ store, day, edited: event }),
    facts: [h("p", { class: "shape" }, t.oneMedication, icon("edit"))],
  };
}

function eventItem(event: DayEvent, store: Store) {
  const { name, icon: iconName, open, facts } = describe(event, store);
  const element = item(
    event.kind, shortTime(event.time), iconName,
    // A tap anywhere on it opens it, the pencil shows that it can be changed.
    h("h3", {}, h("button", { type: "button", class: "edit", "data-key": event.id, "aria-label": t.editEntry(name), onclick: open }, name)),
    ...facts,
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
