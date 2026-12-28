// Days are plain "YYYY-MM-DD" strings in the user's own calendar. All the
// arithmetic is done in UTC so that daylight saving changes cannot shift a day.

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** "HH:MM" on the user's clock. */
export function localTime(date: Date): string {
  return [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

export function isTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** The day it is on this device's clock. */
export function localDay(date: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toDate(day: string): Date {
  return new Date(day + "T00:00:00Z");
}

export function addDays(day: string, count: number): string {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** "YYYY-MM" of a day. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function addMonths(month: string, count: number): string {
  const date = toDate(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

/** The seven days of the week holding `day`, from Monday. */
export function weekOf(day: string): string[] {
  const sinceMonday = (toDate(day).getUTCDay() + 6) % 7;
  const monday = addDays(day, -sinceMonday);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** Every day shown in a month's grid: whole weeks, from Monday. */
export function monthGrid(month: string): string[] {
  const days: string[] = [];
  const end = addMonths(month, 1) + "-01";
  for (let day = weekOf(month + "-01")[0]!; day < end; day = addDays(day, 7)) days.push(...weekOf(day));
  return days;
}
