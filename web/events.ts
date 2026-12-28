// The pages to note symptoms, stools, medication and physical activity, or to correct them.

import { localDay, localTime } from "../shared/days.ts";
import {
  ACTIVITIES, INTENSITIES, MAX_ACTIVITY_NAME, MAX_DURATION, MAX_MEDICATION_NAME, MAX_SYMPTOM_NAME, newEventId, STOOL_TYPES, SYMPTOMS,
  type Activity, type ActivityEvent, type DayEvent, type EventContent, type MedicationEvent, type StoolEvent, type StoolType,
  type Symptom, type SymptomEvent,
} from "../shared/events.ts";
import { MAX_TEXT } from "../shared/meals.ts";
import { h, openPanel } from "./dom.ts";
import { formatDuration, t } from "./i18n/index.ts";
import { icon, type IconName } from "./icons.ts";
import type { Store } from "./store.ts";
import { plainText, usualNames } from "./suggestions.ts";

/** 1 = mild, 4 = very strong. Gives the word and the colour of an intensity. */
export function intensityLevel(intensity: number): 1 | 2 | 3 | 4 {
  return intensity <= 3 ? 1 : intensity <= 6 ? 2 : intensity <= 8 ? 3 : 4;
}

export function symptomName(symptom: string): string {
  return isKnown(symptom) ? t.symptomNames[symptom] : symptom;
}

export function symptomIcon(symptom: string): IconName {
  return isKnown(symptom) ? `symptom-${symptom}` : "symptoms";
}

function isKnown(symptom: string): symptom is Symptom {
  return SYMPTOMS.includes(symptom as Symptom);
}

/** The proposed symptom that the user has typed instead of choosing it, if any. */
function proposed(text: string): Symptom | undefined {
  return SYMPTOMS.find((symptom) => t.symptomNames[symptom].toLowerCase() === text.toLowerCase());
}

export function activityName(activity: string): string {
  return isListed(activity) ? t.activityNames[activity] : activity;
}

export function activityIcon(activity: string): IconName {
  return isListed(activity) ? `activity-${activity}` : "sport";
}

function isListed(activity: string): activity is Activity {
  return ACTIVITIES.includes(activity as Activity);
}

/** Where the events go, and what is done once they are saved. */
interface Options<Edited> {
  store: Store;
  day: string;
  /** The one to correct, instead of adding new ones. */
  edited?: Edited;
  onSaved?: () => void;
}

/** Like for a snack: now by default, and to be chosen when adding to another day. */
function timeField({ day, edited }: Options<DayEvent>, onInput: () => void) {
  const now = new Date();
  const initial = edited?.time ?? (day === localDay(now) ? localTime(now) : "");
  const input = h("input", {
    type: "time", value: initial, "aria-label": t.eventTime,
    oninput: () => {
      field.classList.toggle("set", input.value !== "");
      onInput();
    },
  });
  const field = h("span", { class: initial ? "time-field set" : "time-field", "data-hint": t.unknownTime }, input);
  return {
    element: h("div", { class: "row" }, icon("clock"), h("span", { class: "grow" }, t.eventTime), field),
    isSet: () => input.value !== "",
    value: () => ({ time: input.value, time_prefilled: input.value === initial && (edited?.time_prefilled ?? true) }),
  };
}

function save({ store, day, edited, onSaved }: Options<DayEvent>, time: { time: string; time_prefilled: boolean }, contents: EventContent[]) {
  store.saveEvents(contents.map((content, position) =>
    ({ id: edited?.id ?? newEventId(position), day: edited?.day ?? day, ...time, ...content }) as DayEvent));
  onSaved?.();
}

/** Says what is missing, once something is chosen. */
function showSave(button: HTMLButtonElement, chosen: boolean, missing: string | false) {
  button.disabled = !chosen || missing !== false;
  button.textContent = (chosen && missing) || t.save;
}

// --- symptoms ---

/** Notes one or several symptoms, or corrects the one given. */
export function openSymptoms(options: Options<SymptomEvent>) {
  const { edited } = options;
  /** While correcting, choosing another symptom keeps the intensity. */
  let kept = edited?.intensity ?? null;
  const chosen = new Map<Symptom | "other", { row: HTMLElement; intensity: number | null }>();
  const scales = h("div", { class: "scales" });

  const add = (key: Symptom | "other", name: HTMLElement) => {
    if (edited) [...chosen.keys()].forEach(remove);
    const row = scale(symptomIcon(key), name, kept, (intensity) => {
      if (edited) kept = intensity;
      chosen.get(key)!.intensity = intensity;
      update();
    });
    chosen.set(key, { row, intensity: kept });
    scales.append(row);
    return row;
  };
  const remove = (key: Symptom | "other") => {
    chosen.get(key)?.row.remove();
    chosen.delete(key);
  };

  const addKnown = (symptom: Symptom) => add(symptom, h("span", {}, t.symptomNames[symptom]));
  const picks = SYMPTOMS.map((symptom) =>
    pick(symptomIcon(symptom), t.symptomNames[symptom], () => {
      if (!chosen.has(symptom)) {
        if (edited) other.value = "";
        addKnown(symptom).scrollIntoView({ block: "nearest" });
      } else if (!edited) remove(symptom);
      update();
    }));

  const otherName = h("span");
  const other = h("input", {
    type: "text", class: "other", maxlength: MAX_SYMPTOM_NAME, autocomplete: "off", "aria-label": t.otherSymptom, placeholder: t.otherSymptom,
    oninput: () => showOther(),
  });
  const showOther = () => {
    otherName.textContent = other.value.trim();
    if (!otherName.textContent) remove("other");
    else if (!chosen.has("other")) add("other", otherName);
    update();
  };

  const time = timeField(options, () => update());
  const button = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      const symptoms = [...chosen].map(([key, { intensity }]) => {
        const typed = other.value.trim();
        return { kind: "symptom" as const, symptom: key === "other" ? (proposed(typed) ?? typed) : key, intensity: intensity! };
      });
      panel.close();
      save(options, time.value(), symptoms);
    },
  }, t.save);
  const update = () => {
    const missing = [...chosen.values()].some(({ intensity }) => intensity === null);
    showSave(button, chosen.size > 0, missing ? t.chooseIntensity : !time.isSet() && t.chooseTime);
    picks.forEach((button, i) => button.setAttribute("aria-pressed", String(chosen.has(SYMPTOMS[i]!))));
  };

  const panel = openPanel(
    edited ? t.editSymptom : t.symptoms, t.close, icon("close"),
    h("div", { class: "picks symptom", role: "group", "aria-label": t.symptoms }, ...picks),
    other, scales, h("div", { class: "panel-foot" }, time.element, button),
  );

  if (!edited) return;
  if (isKnown(edited.symptom)) {
    addKnown(edited.symptom);
    update();
  } else {
    other.value = edited.symptom;
    showOther();
  }
}

/** From 1 to 10, in one tap. */
function scale(name: IconName, title: HTMLElement, initial: number | null, onPick: (intensity: number) => void): HTMLElement {
  const value = h("output", { "aria-live": "polite" });
  const buttons = INTENSITIES.map((each) =>
    h("button", {
      type: "button", "aria-pressed": "false",
      onclick: () => {
        show(each);
        onPick(each);
      },
    }, String(each)));
  const show = (intensity: number) => {
    const level = intensityLevel(intensity);
    row.dataset.level = String(level);
    value.replaceChildren(h("strong", {}, String(intensity)), ` ${t.intensities[level]}`);
    buttons.forEach((button, i) => {
      button.setAttribute("aria-pressed", String(INTENSITIES[i] === intensity));
      button.classList.toggle("on", INTENSITIES[i]! <= intensity);
    });
  };
  title.classList.add("grow");
  const row = h(
    "section", { class: "scale" },
    h("h3", { class: "heading" }, icon(name), title, value),
    h("div", { class: "steps", role: "group", "aria-label": t.intensity }, ...buttons),
  );
  if (initial !== null) show(initial);
  return row;
}

// --- stools ---

/** Notes a stool, or corrects the one given. */
export function openStools(options: Options<StoolEvent>) {
  const { edited } = options;
  let chosen: StoolType | null = edited?.stool_type ?? null;
  const picks = STOOL_TYPES.map((type) =>
    pick(`stool-${type}`, t.stoolNames[type], () => {
      chosen = type;
      update();
    }));
  const note = h("textarea", { rows: 2, maxlength: MAX_TEXT, "aria-label": t.stoolNote, placeholder: t.stoolNote });
  note.value = edited?.stool_note ?? "";
  const time = timeField(options, () => update());
  const button = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      panel.close();
      save(options, time.value(), [{ kind: "stool", stool_type: chosen!, stool_note: note.value.trim() }]);
    },
  }, t.save);
  const update = () => {
    showSave(button, chosen !== null, !time.isSet() && t.chooseTime);
    picks.forEach((pick, i) => pick.setAttribute("aria-pressed", String(STOOL_TYPES[i] === chosen)));
  };

  const panel = openPanel(
    edited ? t.editStools : t.stools, t.close, icon("close"),
    h("p", {}, t.whichShape),
    h("div", { class: "picks stool", role: "group", "aria-label": t.whichShape }, ...picks),
    note, h("div", { class: "panel-foot" }, time.element, button),
  );
  update();
}

// --- medication ---

/** How many of those already noted are proposed before typing. */
const MAX_NAMES = 12;

/** Notes what was taken, or corrects the one given. Those already noted are one tap away. */
export function openMedication(options: Options<MedicationEvent>) {
  const { store, day, edited } = options;
  const names = usualNames(store.pastMedication(), day);
  const same = (a: string, b: string) => plainText(a) === plainText(b);
  const known = (name: string) => names.find((each) => same(each, name));
  const chosen = new Set<string>();
  const typed = () => input.value.replace(/\s+/g, " ").trim();

  const picks = names.map((name) =>
    h("button", {
      type: "button", class: "name", "aria-pressed": "false",
      onclick: () => {
        if (chosen.has(name)) {
          if (!edited) chosen.delete(name);
        } else {
          if (edited) chosen.clear();
          chosen.add(name);
          // What was typed was only to find it.
          if (edited || plainText(name).includes(plainText(typed()))) input.value = "";
        }
        update();
      },
    }, icon("check"), h("span", {}, name)));

  const input = h("input", {
    type: "text", class: "other", maxlength: MAX_MEDICATION_NAME, autocomplete: "off",
    "aria-label": t.whichMedication, placeholder: t.medicationHint,
    oninput: () => {
      if (edited) chosen.clear();
      update();
    },
  });
  const time = timeField(options, () => update());
  const button = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      const all = new Set(chosen);
      if (typed()) all.add(known(typed()) ?? typed());
      panel.close();
      save(options, time.value(), [...all].map((medication) => ({ kind: "medication", medication })));
    },
  }, t.save);

  const update = () => {
    const search = plainText(typed());
    const found = names.filter((name) => plainText(name).includes(search));
    const proposed = (search !== "" && found.length > 0 ? found : names).slice(0, MAX_NAMES);
    picks.forEach((pick, i) => {
      pick.hidden = !proposed.includes(names[i]!) && !chosen.has(names[i]!);
      pick.setAttribute("aria-pressed", String(chosen.has(names[i]!)));
    });
    showSave(button, chosen.size > 0 || typed() !== "", !time.isSet() && t.chooseTime);
  };

  const panel = openPanel(
    edited ? t.editMedication : t.medication, t.close, icon("close"),
    h("p", {}, t.whichMedication),
    names.length > 0 && h("div", { class: "names medication", role: "group", "aria-label": t.medication }, ...picks),
    input, h("div", { class: "panel-foot" }, time.element, button),
  );
  if (edited) chosen.add(known(edited.medication) ?? edited.medication);
  if (names.length === 0) input.focus();
  update();
}

// --- physical activity ---

/** One-tap durations, in minutes. Any other can be typed. */
const DURATIONS = [15, 30, 45, 60, 90];

/** Notes a physical activity, or corrects the one given. Only the activity is needed. */
export function openSport(options: Options<ActivityEvent>) {
  const { store, day, edited } = options;
  const same = (a: string, b: string) => plainText(a) === plainText(b);
  // The user's own ones, already noted, are one tap away.
  const names = usualNames(store.pastActivities().filter(({ name }) => !isListed(name)), day).slice(0, MAX_NAMES);
  let chosen: string | null = edited?.activity ?? null;
  const typed = () => input.value.replace(/\s+/g, " ").trim();

  const choose = (activity: string) => {
    chosen = activity;
    input.value = "";
    update();
  };
  const picks = ACTIVITIES.map((activity) => pick(activityIcon(activity), t.activityNames[activity], () => choose(activity)));
  const own = names.map((name) =>
    h("button", { type: "button", class: "name", "aria-pressed": "false", onclick: () => choose(name) }, icon("check"), h("span", {}, name)));
  const input = h("input", {
    type: "text", class: "other", maxlength: MAX_ACTIVITY_NAME, autocomplete: "off", "aria-label": t.otherActivity, placeholder: t.otherActivity,
    oninput: () => {
      // Typing one of those above chooses it.
      const text = typed();
      chosen = ACTIVITIES.find((each) => same(t.activityNames[each], text)) ?? names.find((name) => same(name, text)) ?? (text || null);
      update();
    },
  });

  const minutes = h("input", {
    type: "text", inputmode: "numeric", maxlength: String(MAX_DURATION).length, autocomplete: "off", "aria-label": t.durationInMinutes, placeholder: "–",
    oninput: () => {
      minutes.value = minutes.value.replace(/\D/g, "");
      update();
    },
  });
  if (edited?.duration_minutes) minutes.value = String(edited.duration_minutes);
  const duration = () => Number(minutes.value) || null;
  const durations = DURATIONS.map((each) =>
    h("button", {
      type: "button", class: "time", "aria-pressed": "false",
      onclick: () => {
        minutes.value = duration() === each ? "" : String(each); // a second tap clears it
        update();
      },
    }, formatDuration(each)));

  const time = timeField(options, () => update());
  const button = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      panel.close();
      save(options, time.value(), [{ kind: "activity", activity: chosen!, duration_minutes: duration() }]);
    },
  }, t.save);
  const update = () => {
    showSave(button, chosen !== null, !time.isSet() && t.chooseTime);
    picks.forEach((pick, i) => pick.setAttribute("aria-pressed", String(ACTIVITIES[i] === chosen)));
    own.forEach((pick, i) => pick.setAttribute("aria-pressed", String(names[i] === chosen)));
    durations.forEach((pick, i) => pick.setAttribute("aria-pressed", String(DURATIONS[i] === duration())));
  };

  const panel = openPanel(
    edited ? t.editSport : t.sport, t.close, icon("close"),
    h("p", {}, t.whichActivity),
    h("div", { class: "picks sport", role: "group", "aria-label": t.whichActivity }, ...picks),
    own.length > 0 && h("div", { class: "names sport", role: "group", "aria-label": t.myActivities }, ...own),
    input,
    h(
      "section", { class: "duration" },
      h("h3", { class: "heading" }, icon("clock"), h("span", { class: "grow" }, t.duration, " ", h("small", {}, t.optional)), minutes, h("span", { class: "unit" }, t.minutes)),
      h("div", { class: "times", role: "group", "aria-label": t.duration }, ...durations),
    ),
    h("div", { class: "panel-foot" }, time.element, button),
  );
  update();
}

function pick(name: IconName, label: string, onclick: () => void) {
  return h("button", { type: "button", class: "pick", "aria-pressed": "false", onclick }, icon(name), h("span", {}, label));
}
