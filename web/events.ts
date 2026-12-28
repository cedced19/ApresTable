import { localDay, localTime } from "../shared/days.ts";
import {
  INTENSITIES, MAX_SYMPTOM_NAME, newEventId, STOOL_TYPES, SYMPTOMS,
  type DayEvent, type EventContent, type StoolType, type Symptom,
} from "../shared/events.ts";
import { MAX_TEXT } from "../shared/meals.ts";
import { h, openPanel } from "./dom.ts";
import { t } from "./i18n/index.ts";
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

/** Recorded with the time of now, which cannot be chosen or changed. */
function record(store: Store, contents: EventContent[]) {
  const now = new Date();
  store.addEvents(contents.map((content, position) =>
    ({ ...content, id: newEventId(position), day: localDay(now), time: localTime(now) }) as DayEvent));
}

// --- symptoms ---

export function openSymptoms(store: Store, onSaved: () => void) {
  const chosen = new Map<Symptom | "other", { row: HTMLElement; intensity: number | null }>();
  const scales = h("div", { class: "scales" });

  const add = (key: Symptom | "other", name: HTMLElement) => {
    const row = scale(symptomIcon(key), name, (intensity) => {
      chosen.get(key)!.intensity = intensity;
      update();
    });
    chosen.set(key, { row, intensity: null });
    scales.append(row);
    return row;
  };
  const remove = (key: Symptom | "other") => {
    chosen.get(key)?.row.remove();
    chosen.delete(key);
  };

  const picks = SYMPTOMS.map((symptom) => {
    const button = pick(symptomIcon(symptom), t.symptomNames[symptom], () => {
      if (chosen.has(symptom)) remove(symptom);
      else add(symptom, h("span", {}, t.symptomNames[symptom])).scrollIntoView({ block: "nearest" });
      button.setAttribute("aria-pressed", String(chosen.has(symptom)));
      update();
    });
    return button;
  });

  const otherName = h("span");
  const other = h("input", {
    type: "text", class: "other", maxlength: MAX_SYMPTOM_NAME, autocomplete: "off", "aria-label": t.otherSymptom, placeholder: t.otherSymptom,
    oninput: () => {
      otherName.textContent = other.value.trim();
      if (!otherName.textContent) remove("other");
      else if (!chosen.has("other")) add("other", otherName);
      update();
    },
  });

  const save = h("button", {
    type: "button", class: "main", disabled: true,
    onclick: () => {
      record(store, [...chosen].map(([key, { intensity }]) =>
        ({ kind: "symptom", symptom: key === "other" ? other.value.trim() : key, intensity: intensity! })));
      panel.close();
      onSaved();
    },
  }, t.save);
  const update = () => {
    const missing = [...chosen.values()].some(({ intensity }) => intensity === null);
    save.disabled = missing || chosen.size === 0;
    save.textContent = missing ? t.chooseIntensity : t.save;
  };

  const panel = openPanel(
    t.symptoms, t.close, icon("close"),
    h("div", { class: "picks symptom", role: "group", "aria-label": t.symptoms }, ...picks),
    other, scales, foot(save),
  );
}

/** From 1 to 10, in one tap. */
function scale(name: IconName, title: HTMLElement, onPick: (intensity: number) => void): HTMLElement {
  const value = h("output", { "aria-live": "polite" });
  const buttons = INTENSITIES.map((each) =>
    h("button", {
      type: "button", "aria-pressed": "false",
      onclick: () => {
        const level = intensityLevel(each);
        row.dataset.level = String(level);
        value.replaceChildren(h("strong", {}, String(each)), ` ${t.intensities[level]}`);
        buttons.forEach((button, i) => {
          button.setAttribute("aria-pressed", String(INTENSITIES[i] === each));
          button.classList.toggle("on", INTENSITIES[i]! <= each);
        });
        onPick(each);
      },
    }, String(each)));
  title.classList.add("grow");
  const row = h(
    "section", { class: "scale" },
    h("h3", { class: "heading" }, icon(name), title, value),
    h("div", { class: "steps", role: "group", "aria-label": t.intensity }, ...buttons),
  );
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
function foot(save: HTMLElement) {
  return h("div", { class: "panel-foot" }, h("p", {}, icon("clock"), t.recordedNow), save);
}
