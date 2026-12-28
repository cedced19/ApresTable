import type { ExportFormat, Lang } from "../shared/api.ts";
import { toDate } from "../shared/days.ts";
import { USUAL_TIME, type Meal } from "../shared/meals.ts";

export const EXPORT_TYPES: Record<ExportFormat, string> = {
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
};

const FIELDS = [
  "day", "slot", "time", "time_set_by_user", "food", "feeling", "feeling_note", "external_sickness", "sleep_hours",
] as const;

type ExportedMeal = Record<(typeof FIELDS)[number], string | number | boolean | null>;

/** Always gives a time, and says whether it comes from the user. */
function toExported({ time, ...meal }: Meal): ExportedMeal {
  return { ...meal, time: time ?? USUAL_TIME[meal.slot], time_set_by_user: time !== null };
}

/** Written for whoever analyses the file, person or LLM. */
const TEXTS = {
  fr: {
    title: "ApresTable : journal des repas et du ressenti",
    count: (n: number) => `${n} ${n > 1 ? "repas notés" : "repas noté"}`,
    period: (from: string, to: string) => `du ${from} au ${to}`,
    exported: "Exporté le",
    how: "Comment lire ce journal",
    fields: {
      day: "date du repas (AAAA-MM-JJ)",
      slot: "repas : breakfast (petit-déjeuner), lunch (déjeuner) ou dinner (dîner)",
      time: "heure du repas (HH:MM). Après minuit, un dîner reste rattaché au jour où la soirée a commencé",
      time_set_by_user:
        "true si la personne a indiqué l'heure elle-même. false si l'heure est seulement l'heure habituelle du repas (08:00, 12:00 ou 19:00), donc approximative",
      food: "ce qui a été mangé à ce repas, en texte libre",
      feeling:
        "ressenti depuis le repas précédent, de 1 (très mal) à 5 (très bien). Il décrit donc la période avant ce repas, pas l'effet de ce repas",
      feeling_note: "précision facultative sur ce ressenti",
      external_sickness: "true si la personne était malade pour une autre raison que la digestion",
      sleep_hours: "heures de sommeil depuis le repas précédent",
    },
    notes: [
      "Un repas absent n'a pas été noté. Cela ne veut pas dire qu'il a été sauté.",
      "Un ressenti absent n'a pas été renseigné.",
      "sleep_hours est prérempli (8 au petit-déjeuner, 0 aux autres repas) : un 8 peut simplement ne pas avoir été modifié.",
    ],
  },
  en: {
    title: "ApresTable: meals and feelings diary",
    count: (n: number) => `${n} ${n === 1 ? "meal" : "meals"} noted`,
    period: (from: string, to: string) => `from ${from} to ${to}`,
    exported: "Exported on",
    how: "How to read this diary",
    fields: {
      day: "date of the meal (YYYY-MM-DD)",
      slot: "meal: breakfast, lunch or dinner",
      time: "time of the meal (HH:MM). After midnight, a dinner still belongs to the day the evening started",
      time_set_by_user:
        "true if the person entered the time. false if it is only the usual time of that meal (08:00, 12:00 or 19:00), so an approximation",
      food: "what was eaten at this meal, as free text",
      feeling:
        "how the person felt since the previous meal, from 1 (very bad) to 5 (very good). It describes the time before this meal, not the effect of this meal",
      feeling_note: "optional detail about that feeling",
      external_sickness: "true if the person was sick for a reason other than digestion",
      sleep_hours: "hours slept since the previous meal",
    },
    notes: [
      "A missing meal was not noted. It does not mean that the meal was skipped.",
      "A missing feeling was not answered.",
      "sleep_hours is prefilled (8 for breakfast, 0 for the other meals): an 8 may simply not have been changed.",
    ],
  },
} satisfies Record<Lang, unknown>;

export function exportMeals(format: ExportFormat, meals: Meal[], lang: Lang, today: string): string {
  if (format === "csv") return toCsv(meals);
  return format === "md" ? toMarkdown(meals, lang, today) : toJson(meals, lang, today);
}

function toMarkdown(meals: Meal[], lang: Lang, today: string): string {
  const texts = TEXTS[lang];
  const weekday = new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" });
  const period = meals.length ? `, ${texts.period(meals[0]!.day, meals.at(-1)!.day)}` : "";
  const lines = [
    `# ${texts.title}`,
    "",
    `${texts.count(meals.length)}${period}. ${texts.exported} ${today}.`,
    "",
    `## ${texts.how}`,
    "",
    ...FIELDS.map((field) => `- \`${field}\`: ${texts.fields[field]}.`),
    "",
    ...texts.notes.map((note) => `- ${note}`),
  ];
  let day = "";
  for (const meal of meals) {
    if (meal.day !== day) {
      day = meal.day;
      lines.push("", `## ${day} (${weekday.format(toDate(day))})`);
    }
    const { time, time_set_by_user } = toExported(meal);
    lines.push("", `### ${meal.slot}`, "", `- time: ${time}`, `- time_set_by_user: ${time_set_by_user}`);
    if (meal.food.trim()) lines.push(`- food: ${inList(meal.food)}`);
    if (meal.feeling !== null) lines.push(`- feeling: ${meal.feeling}/5`);
    if (meal.feeling_note.trim()) lines.push(`- feeling_note: ${inList(meal.feeling_note)}`);
    if (meal.external_sickness) lines.push("- external_sickness: true");
    lines.push(`- sleep_hours: ${meal.sleep_hours}`);
  }
  return lines.join("\n") + "\n";
}

/** Keeps a text of several lines inside its list item. */
function inList(text: string): string {
  return text.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join("\n  ");
}

/** RFC 4180. The leading mark tells spreadsheets that the file is UTF-8. */
function toCsv(meals: Meal[]): string {
  const cell = (value: unknown) => {
    const text = value === null ? "" : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const rows = [FIELDS.join(","), ...meals.map(toExported).map((meal) => FIELDS.map((field) => cell(meal[field])).join(","))];
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

function toJson(meals: Meal[], lang: Lang, today: string): string {
  const { title, fields, notes } = TEXTS[lang];
  const ordered = meals.map(toExported).map((meal) => Object.fromEntries(FIELDS.map((field) => [field, meal[field]])));
  // Version 2 added time and time_set_by_user.
  return JSON.stringify({ format: "aprestable", version: 2, title, exported_on: today, fields, notes, meals: ordered }, null, 2) + "\n";
}
