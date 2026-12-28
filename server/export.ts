import type { ExportFormat, Lang } from "../shared/api.ts";
import { toDate } from "../shared/days.ts";
import { chronological, isEvent, type DayEvent, type Entry } from "../shared/events.ts";
import { isSkipped, usualSkips, type Habits } from "../shared/habits.ts";
import { isSnack, USUAL_TIME, type Meal } from "../shared/meals.ts";

export const EXPORT_TYPES: Record<ExportFormat, string> = {
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
};

const MEAL_FIELDS = [
  "day", "slot", "time", "time_set_by_user", "skipped", "skipped_set_by_user", "food", "feeling", "feeling_note",
  "external_sickness", "sleep_hours",
] as const;
const SYMPTOM_FIELDS = ["day", "time", "time_set_by_user", "symptom", "intensity"] as const;
const STOOL_FIELDS = ["day", "time", "time_set_by_user", "stool_type", "stool_note"] as const;
const MEDICATION_FIELDS = ["day", "time", "time_set_by_user", "medication"] as const;
const FIELDS = [...MEAL_FIELDS, "symptom", "intensity", "stool_type", "stool_note", "medication"] as const;

type Field = (typeof FIELDS)[number];
type Exported = Partial<Record<Field, string | number | boolean | null>>;

export interface Diary {
  meals: Meal[];
  events: DayEvent[];
  habits: Habits;
}

/** A line of the export, and whether it only comes from the habits of the user. */
interface Line {
  entry: Entry;
  usual: boolean;
}

/**
 * Says whether the time comes from the user. Otherwise a meal gets its usual
 * time, and the rest the time at which it was noted, if known. What was not
 * asked, or not answered, is empty, so that it does not look like an answer.
 */
function toExported({ entry, usual }: Line, habits: Habits): Exported {
  if (isEvent(entry)) {
    const { id: _id, kind, time_prefilled, ...event } = entry;
    return { ...event, slot: kind, time_set_by_user: !time_prefilled };
  }
  const { slot, time, time_prefilled, skipped: said, ...meal } = entry;
  const time_set_by_user = time !== null && !time_prefilled;
  const unanswered = { external_sickness: null, sleep_hours: null };
  if (isSnack(slot)) return { ...meal, slot: "snack", time, time_set_by_user, ...unanswered };
  const skipped = isSkipped(habits, entry);
  return {
    ...meal, slot, skipped, skipped_set_by_user: said !== null,
    ...(skipped ? { time: null, time_set_by_user: null } : { time: time ?? USUAL_TIME[slot], time_set_by_user }),
    ...(usual && unanswered),
  };
}

/** Written for whoever analyses the file, person or LLM. */
const TEXTS = {
  fr: {
    title: "ApresTable : journal des repas et du ressenti",
    count: (n: number) => `${n} ${n > 1 ? "repas notés" : "repas noté"}`,
    skipped: (n: number) => `${n} ${n > 1 ? "repas sautés" : "repas sauté"}`,
    snacks: (n: number) => `${n} ${n > 1 ? "snacks" : "snack"}`,
    symptoms: (n: number) => `${n} ${n > 1 ? "symptômes" : "symptôme"}`,
    stools: (n: number) => `${n} ${n > 1 ? "passages aux toilettes" : "passage aux toilettes"}`,
    medications: (n: number) => `${n} ${n > 1 ? "prises de médicament" : "prise de médicament"}`,
    period: (from: string, to: string) => `du ${from} au ${to}`,
    exported: "Exporté le",
    how: "Comment lire ce journal",
    fields: {
      day: "date (AAAA-MM-JJ)",
      slot: "repas : breakfast (petit-déjeuner), lunch (déjeuner) ou dinner (dîner), ou snack. Un jour peut avoir plusieurs snacks",
      time: "heure du repas, du symptôme, des selles ou de la prise du médicament (HH:MM). Après minuit, un dîner reste rattaché au jour où la soirée a commencé",
      time_set_by_user:
        "true si la personne a indiqué l'heure elle-même. false si l'heure vient de l'application, donc approximative : l'heure habituelle du repas (celle des réglages, sinon 08:00, 12:00 ou 19:00) ou, pour un snack, un symptôme, des selles ou un médicament, l'heure à laquelle ils ont été notés, ou rien si elle est inconnue",
      skipped: "true si le repas a été sauté. Il n'a alors pas d'heure",
      skipped_set_by_user:
        "true si la personne a dit elle-même si elle avait sauté ce repas. false sinon : un repas sauté l'est alors d'après ses habitudes, indiquées dans les réglages",
      food: "ce qui a été mangé à ce repas, en texte libre",
      feeling:
        "ressenti depuis le repas précédent (snacks non comptés), de 1 (très mal) à 5 (très bien). Il décrit donc la période avant ce repas, pas l'effet de ce repas",
      feeling_note: "précision facultative sur ce ressenti",
      external_sickness: "true si la personne était malade pour une autre raison que la digestion",
      sleep_hours: "heures de sommeil depuis le repas précédent",
      symptom:
        "symptôme : bloating (ballonnements), cramps (crampes), nausea (nausées), heartburn (brûlures d'estomac), abdominal_pain (douleurs abdominales), heaviness (lourdeur d'estomac), burping (éructations), diarrhea (diarrhée), fatigue, headache (maux de tête), dizziness (vertiges), ou un autre avec les mots de la personne",
      intensity: "intensité du symptôme, de 1 (très léger) à 10 (très fort)",
      stool_type:
        "forme des selles sur l'échelle de Bristol : 1 petites boules dures et séparées, 2 saucisse grumeleuse, 3 saucisse craquelée, 4 saucisse lisse, 5 morceaux mous, 6 pâteuse aux bords irréguliers, 7 liquide",
      stool_note: "précision facultative sur les selles",
      medication: "médicament pris, avec les mots de la personne, parfois avec la dose",
    },
    notes: [
      "Un repas absent n'a pas été noté. Cela ne veut pas dire qu'il a été sauté : un repas sauté est marqué skipped.",
      "Un ressenti absent n'a pas été renseigné.",
      "Pour un snack, seuls le contenu et l'heure sont demandés.",
      "L'absence de symptôme, de selles ou de médicament ne veut pas dire qu'il n'y a rien eu, seulement que rien n'a été noté.",
      "Tout est dans l'ordre chronologique.",
      "sleep_hours est prérempli (8 au petit-déjeuner, 0 aux autres repas) : un 8 peut simplement ne pas avoir été modifié.",
    ],
  },
  en: {
    title: "ApresTable: meals and feelings diary",
    count: (n: number) => `${n} ${n === 1 ? "meal" : "meals"} noted`,
    skipped: (n: number) => `${n} skipped`,
    snacks: (n: number) => `${n} ${n === 1 ? "snack" : "snacks"}`,
    symptoms: (n: number) => `${n} ${n === 1 ? "symptom" : "symptoms"}`,
    stools: (n: number) => `${n} ${n === 1 ? "stool" : "stools"}`,
    medications: (n: number) => `${n} ${n === 1 ? "medication" : "medications"} taken`,
    period: (from: string, to: string) => `from ${from} to ${to}`,
    exported: "Exported on",
    how: "How to read this diary",
    fields: {
      day: "date (YYYY-MM-DD)",
      slot: "meal: breakfast, lunch or dinner, or snack. A day can have several snacks",
      time: "time of the meal, symptom, stool or medication (HH:MM). After midnight, a dinner still belongs to the day the evening started",
      time_set_by_user:
        "true if the person entered the time. false if it comes from the app, so an approximation: the usual time of the meal (the one in the settings, otherwise 08:00, 12:00 or 19:00) or, for a snack, a symptom, a stool or a medication, the time at which it was noted, or nothing if unknown",
      skipped: "true if the meal was skipped. It then has no time",
      skipped_set_by_user:
        "true if the person said whether they had skipped this meal. false otherwise: a skipped meal then comes from their habits, given in the settings",
      food: "what was eaten at this meal, as free text",
      feeling:
        "how the person felt since the previous meal (not counting snacks), from 1 (very bad) to 5 (very good). It describes the time before this meal, not the effect of this meal",
      feeling_note: "optional detail about that feeling",
      external_sickness: "true if the person was sick for a reason other than digestion",
      sleep_hours: "hours slept since the previous meal",
      symptom:
        "symptom: bloating, cramps, nausea, heartburn, abdominal_pain, heaviness (heavy stomach), burping, diarrhea, fatigue, headache, dizziness, or another one in the person's own words",
      intensity: "how strong the symptom was, from 1 (very mild) to 10 (very strong)",
      stool_type:
        "shape of the stool on the Bristol scale: 1 separate hard lumps, 2 lumpy sausage, 3 cracked sausage, 4 smooth sausage, 5 soft pieces, 6 mushy with ragged edges, 7 liquid",
      stool_note: "optional detail about the stool",
      medication: "medication taken, in the person's own words, sometimes with the dose",
    },
    notes: [
      "A missing meal was not noted. It does not mean that the meal was skipped: a skipped meal is marked as skipped.",
      "A missing feeling was not answered.",
      "For a snack, only the food and the time are asked.",
      "No symptom, stool or medication does not mean that nothing happened, only that nothing was noted.",
      "Everything is in chronological order.",
      "sleep_hours is prefilled (8 for breakfast, 0 for the other meals): an 8 may simply not have been changed.",
    ],
  },
} satisfies Record<Lang, unknown>;

/** `today` and `time` are those of the user. */
export function exportDiary(format: ExportFormat, { meals, events, habits }: Diary, lang: Lang, today: string, time: string): string {
  const noted = [...meals, ...events];
  const usual = new Set<Entry>(usualSkips(habits, noted, today, time));
  const rows = chronological<Entry>([...noted, ...usual]).map((entry) => toExported({ entry, usual: usual.has(entry) }, habits));
  if (format === "csv") return toCsv(rows);
  return format === "md" ? toMarkdown(rows, lang, today) : toJson(rows, lang, today);
}

function toMarkdown(rows: Exported[], lang: Lang, today: string): string {
  const texts = TEXTS[lang];
  const weekday = new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" });
  const period = rows.length ? `, ${texts.period(String(rows[0]!.day), String(rows.at(-1)!.day))}` : "";
  const skipped = rows.filter((row) => row.skipped).length;
  const total = (slot: string) => rows.filter((row) => row.slot === slot).length;
  const others = { snacks: total("snack"), symptoms: total("symptom"), stools: total("stool"), medications: total("medication") };
  const { snacks, symptoms, stools, medications } = others;
  const count = [
    texts.count(rows.length - skipped - snacks - symptoms - stools - medications), skipped && texts.skipped(skipped),
    snacks && texts.snacks(snacks), symptoms && texts.symptoms(symptoms), stools && texts.stools(stools),
    medications && texts.medications(medications),
  ].filter(Boolean).join(", ");
  const lines = [
    `# ${texts.title}`,
    "",
    `${count}${period}. ${texts.exported} ${today}.`,
    "",
    `## ${texts.how}`,
    "",
    ...FIELDS.map((field) => `- \`${field}\`: ${texts.fields[field]}.`),
    "",
    ...texts.notes.map((note) => `- ${note}`),
  ];
  const scales: Partial<Record<Field, string>> = { feeling: "/5", intensity: "/10" };
  let day: Exported["day"];
  for (const row of rows) {
    if (row.day !== day) {
      day = row.day;
      lines.push("", `## ${day} (${weekday.format(toDate(String(day)))})`);
    }
    lines.push("", `### ${row.slot}`, "");
    for (const field of FIELDS) {
      const value = row[field];
      if (field === "day" || field === "slot" || value === undefined || value === null) continue;
      if ((field === "external_sickness" || field === "skipped") && !value) continue;
      if (field === "skipped_set_by_user" && !row.skipped) continue;
      const text = typeof value === "string" ? inList(value) : String(value);
      if (text) lines.push(`- ${field}: ${text}${scales[field] ?? ""}`);
    }
  }
  return lines.join("\n") + "\n";
}

/** Keeps a text of several lines inside its list item. */
function inList(text: string): string {
  return text.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join("\n  ");
}

/** RFC 4180. The leading mark tells spreadsheets that the file is UTF-8. */
function toCsv(exported: Exported[]): string {
  const cell = (value: unknown) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const rows = [FIELDS.join(","), ...exported.map((row) => FIELDS.map((field) => cell(row[field])).join(","))];
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

function toJson(rows: Exported[], lang: Lang, today: string): string {
  const { title, fields, notes } = TEXTS[lang];
  const list = (names: readonly Field[], keep: (slot: Exported["slot"]) => boolean) =>
    rows.filter((row) => keep(row.slot)).map((row) => Object.fromEntries(names.map((name) => [name, row[name]])));
  const diary = {
    format: "aprestable",
    // Version 2 added time and time_set_by_user, 3 added snacks, 4 added symptoms
    // and stools, 5 added time_set_by_user to them, 6 added skipped meals, 7 added
    // medication.
    version: 7,
    title, exported_on: today, fields, notes,
    meals: list(MEAL_FIELDS, (slot) => !["symptom", "stool", "medication"].includes(String(slot))),
    symptoms: list(SYMPTOM_FIELDS, (slot) => slot === "symptom"),
    stools: list(STOOL_FIELDS, (slot) => slot === "stool"),
    medications: list(MEDICATION_FIELDS, (slot) => slot === "medication"),
  };
  return JSON.stringify(diary, null, 2) + "\n";
}
