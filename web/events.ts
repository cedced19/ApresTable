import { localDay, localTime } from "../shared/days.ts";
import {
  INTENSITIES, MAX_SYMPTOM_NAME, newEventId, STOOL_TYPES, SYMPTOMS,
  type DayEvent, type EventContent, type StoolType, type Symptom, type SymptomEvent,
} from "../shared/events.ts";
import { MAX_TEXT } from "../shared/meals.ts";
import { h, openPanel } from "./dom.ts";
import { shortTime, t } from "./i18n/index.ts";
import { icon, type IconName } from "./icons.ts";
import type { Store } from "./store.ts";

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

/** Recorded with the time of now, which cannot be chosen or changed. */
function record(store: Store, contents: EventContent[]) {
  const now = new Date();
  store.saveEvents(contents.map((content, position) =>
    ({ ...content, id: newEventId(position), day: localDay(now), time: localTime(now) }) as DayEvent));
}

// --- symptoms ---

/** Notes one or several symptoms, or corrects the one given. */
export function openSymptoms(store: Store, { edited, onSaved }: { edited?: SymptomEvent; onSaved?: () => void }) {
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

  const save = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      const symptoms = [...chosen].map(([key, { intensity }]) => {
        const typed = other.value.trim();
        return { kind: "symptom" as const, symptom: key === "other" ? (proposed(typed) ?? typed) : key, intensity: intensity! };
      });
      if (edited) store.saveEvents([{ ...edited, ...symptoms[0]! }]);
      else record(store, symptoms);
      panel.close();
      onSaved?.();
    },
  }, t.save);
  const update = () => {
    const missing = [...chosen.values()].some(({ intensity }) => intensity === null);
    save.disabled = missing || chosen.size === 0;
    save.textContent = missing ? t.chooseIntensity : t.save;
    picks.forEach((button, i) => button.setAttribute("aria-pressed", String(chosen.has(SYMPTOMS[i]!))));
  };

  const panel = openPanel(
    edited ? t.editSymptom : t.symptoms, t.close, icon("close"),
    h("div", { class: "picks symptom", role: "group", "aria-label": t.symptoms }, ...picks),
    other, scales, foot(save, edited && t.notedAt(shortTime(edited.time))),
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

export function openStools(store: Store, onSaved: () => void) {
  let chosen: StoolType | null = null;
  const picks = STOOL_TYPES.map((type) =>
    pick(`stool-${type}`, t.stoolNames[type], () => {
      chosen = type;
      picks.forEach((button, i) => button.setAttribute("aria-pressed", String(STOOL_TYPES[i] === type)));
      save.disabled = false;
    }));
  const note = h("textarea", { rows: 2, maxlength: MAX_TEXT, "aria-label": t.stoolNote, placeholder: t.stoolNote });
  const save = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      record(store, [{ kind: "stool", stool_type: chosen!, stool_note: note.value.trim() }]);
      panel.close();
      onSaved();
    },
  }, t.save);

  const panel = openPanel(
    t.stools, t.close, icon("close"),
    h("p", {}, t.whichShape),
    h("div", { class: "picks stool", role: "group", "aria-label": t.whichShape }, ...picks),
    note, foot(save),
  );
}

// --- both ---

function pick(name: IconName, label: string, onclick: () => void) {
  return h("button", { type: "button", class: "pick", "aria-pressed": "false", onclick }, icon(name), h("span", {}, label));
}

/** Stays in sight while the choices scroll behind it. */
function foot(save: HTMLElement, time = t.recordedNow) {
  return h("div", { class: "panel-foot" }, h("p", {}, icon("clock"), time), save);
}
