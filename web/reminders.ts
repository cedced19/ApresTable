// Reminders on this device: asks the browser for permission, and gives the
// server what it needs to send notifications here. The server decides when.

import { ApiError, getPushKey, removeDevice, saveDevice } from "./api.ts";

/** The account and the browser address that the server knows, while reminders are on. */
const KEY = "aprestable.reminders";

/** Browsers can wait forever for a service that does not answer. */
const TIMEOUT = 20_000;

export type ReminderState = "on" | "off" | "blocked" | "needs-install" | "unsupported";

function registered(): { email: string; endpoint: string } | null {
  return JSON.parse(localStorage.getItem(KEY) ?? "null");
}

export function reminderState(email: string): ReminderState {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    // An iPhone only has them once the app is on the home screen.
    return "standalone" in navigator && !navigator.standalone ? "needs-install" : "unsupported";
  }
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && registered()?.email === email ? "on" : "off";
}

/** Returns false if the user does not want notifications. */
export async function turnOnReminders(email: string): Promise<boolean> {
  // First, because Safari only allows it right after a tap.
  if ((await Notification.requestPermission()) !== "granted") return false;
  await register(email, true);
  return true;
}

export async function turnOffReminders() {
  const device = registered();
  if (!device) return;
  localStorage.removeItem(KEY);
  // The request leaves now, while still logged in. If it does not arrive, the
  // browser refuses the next reminder and the server forgets it.
  const removed = removeDevice(device.endpoint).catch(() => {});
  const registration = await navigator.serviceWorker.getRegistration();
  await (await registration?.pushManager.getSubscription())?.unsubscribe().catch(() => false);
  await removed;
}

/** Time zone for which this has already been done since the page was opened. */
let checked = "";

/** Browsers can change their address, and people their time zone: tells the server. */
export async function keepReminders(email: string) {
  const device = registered();
  if (device && device.email !== email) return turnOffReminders(); // those of the previous account
  if (!device || Notification.permission !== "granted" || checked === timeZone()) return;
  try {
    await register(email, false);
    checked = timeZone();
  } catch {
    // Offline for example: done again next time.
  }
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

async function subscribe(key: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const current = await pushManager.getSubscription();
  if (current && String(new Uint8Array(current.options.applicationServerKey ?? [])) === String(key)) return current;
  await current?.unsubscribe(); // made for another server
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

async function register(email: string, confirm: boolean) {
  const key = Uint8Array.from(atob((await getPushKey()).replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
  const tooLong = new Promise<never>((_, reject) => setTimeout(reject, TIMEOUT));
  const subscription = await Promise.race([subscribe(key), tooLong]).catch(() => {
    throw new ApiError("push_failed"); // the browser could not reach its own service
  });

  const { endpoint, keys } = subscription.toJSON();
  const device = { endpoint: endpoint!, p256dh: keys!.p256dh!, auth: keys!.auth!, time_zone: timeZone(), confirm };
  try {
    await saveDevice(device);
  } catch (error) {
    if (confirm) await subscription.unsubscribe();
    throw error;
  }
  // Turned off in the meantime.
  if (!confirm && !registered()) return removeDevice(device.endpoint);
  localStorage.setItem(KEY, JSON.stringify({ email, endpoint }));
}
