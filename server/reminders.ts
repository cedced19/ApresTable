// Reminds people to note a meal, at its usual hour on the clock of each device.

import { setTimeout } from "node:timers/promises";
import type { Lang, Notice } from "../shared/api.ts";
import { addDays } from "../shared/days.ts";
import { isUsuallySkipped, toMinutes } from "../shared/habits.ts";
import { isAfterMidnight, SLOTS, type MealSlot } from "../shared/meals.ts";
import type { Database, DeviceRow } from "./db.ts";
import type { Push, Subscription } from "./push.ts";

const MINUTE = 60_000;
/** After a restart or a failure, a reminder can still go out this late. */
const MAX_MINUTES_LATE = 10;

const TEXTS: Record<Lang, { meals: Record<MealSlot, string>; meal: string; on: string; onDetail: string }> = {
  fr: {
    meals: { breakfast: "C'est l'heure du petit-déj", lunch: "C'est l'heure du déjeuner", dinner: "C'est l'heure du dîner" },
    meal: "Notez ce que vous mangez et comment vous vous sentez.",
    on: "Rappels activés",
    onDetail: "Ils arriveront ici, à l'heure habituelle de vos repas.",
  },
  en: {
    meals: { breakfast: "Time for breakfast", lunch: "Time for lunch", dinner: "Time for dinner" },
    meal: "Note what you eat and how you feel.",
    on: "Reminders are on",
    onDetail: "They will arrive here, at your usual meal times.",
  },
};

/**
 * Sent when reminders are turned on, which also proves that they can arrive.
 * For a few seconds, Google can answer that a new browser is gone: `waits` is
 * how long to leave it before each new try, in milliseconds.
 */
export async function confirm(push: Push, device: Subscription, lang: Lang, waits = [1000, 2000, 3000, 4000]): Promise<boolean> {
  const notice: Notice = { title: TEXTS[lang].on, body: TEXTS[lang].onDetail, tag: "reminders" };
  for (const wait of [...waits, null]) {
    const delivery = await push.send(device, notice, "reminders");
    if (delivery !== "gone" || wait === null) return delivery === "sent";
    await setTimeout(wait);
  }
  return false;
}

/** Day and time on the clocks of a time zone. */
export function clockIn(timeZone: string, date: Date): { day: string; time: string } {
  const [day, time] = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(date).split(" ");
  return { day: day!, time: time! };
}

export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64) return false;
  try {
    clockIn(value, new Date());
    return true;
  } catch {
    return false;
  }
}

export class Reminders {
  #db: Database;
  #push: Push;
  #isAllowed: (email: string) => boolean;
  #timer: NodeJS.Timeout | undefined;
  #busy = false;

  constructor(db: Database, push: Push, isAllowed: (email: string) => boolean) {
    this.#db = db;
    this.#push = push;
    this.#isAllowed = isAllowed;
  }

  /** Checks at the start of every minute. */
  start() {
    this.#timer = globalThis.setTimeout(() => {
      this.tick(new Date()).catch((error) => console.error(error));
      this.start();
    }, MINUTE - (Date.now() % MINUTE));
  }

  stop() {
    clearTimeout(this.#timer);
  }

  async tick(now: Date) {
    if (this.#busy) return; // the previous minute is still being sent
    this.#busy = true;
    try {
      await Promise.all(this.#db.devices().map((device) => this.#remind(device, now)));
    } finally {
      this.#busy = false;
    }
  }

  async #remind(device: DeviceRow, now: Date) {
    const { user } = device;
    if (!this.#isAllowed(user.email)) return;
    const clock = clockIn(device.time_zone, now);
    for (const slot of SLOTS) {
      const habit = user.habits[slot];
      const late = toMinutes(clock.time) - toMinutes(habit.time);
      const due = `${clock.day} ${habit.time}`;
      if (habit.remind === false || late < 0 || late > MAX_MINUTES_LATE || due <= device.reminded_at) continue;
      const day = isAfterMidnight(slot, habit.time) ? addDays(clock.day, -1) : clock.day;
      if (isUsuallySkipped(habit, day) || this.#db.hasMeal(user.id, day, slot)) continue;

      const { meals, meal } = TEXTS[user.lang];
      const notice: Notice = { title: meals[slot], body: meal, tag: "meal", day, slot };
      const delivery = await this.#push.send(device, notice, "meal");
      if (delivery === "gone") return this.#db.removeDevice(device.endpoint);
      if (delivery === "later") return;
      this.#db.setReminded(device.endpoint, due);
      device.reminded_at = due;
    }
  }
}
