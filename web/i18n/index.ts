import type { Lang } from "../../shared/api.ts";
import { toDate } from "../../shared/days.ts";
import { en } from "./en.ts";
import { fr, type Messages } from "./fr.ts";

export let lang: Lang = "en";
/** The texts of the current language. */
export let t: Messages = en;

/** French if the browser's preferred language is French, otherwise English. */
export function guessLang(): Lang {
  return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export function useLang(next: Lang) {
  lang = next;
  t = next === "fr" ? fr : en;
  document.documentElement.lang = next;
}

/** Keeps the regional habits of the browser when it speaks the same language. */
function locale(): string {
  if (navigator.language.toLowerCase().startsWith(lang)) return navigator.language;
  return lang === "fr" ? "fr-FR" : "en-GB";
}

export function formatDay(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale(), { ...options, timeZone: "UTC" }).format(toDate(day));
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(locale()).format(value);
}

/** In minutes: "45 min", "1 h", "1 h 30". */
export function formatDuration(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${String(rest).padStart(2, "0")}`;
}

/** "08:00" as people write it: "8:00". */
export function shortTime(time: string): string {
  return time.replace(/^0/, "");
}

export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
}
