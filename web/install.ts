// Suggests installing the app, on phones where it is open in a browser.

import { addDays, localDay } from "../shared/days.ts";
import { fill, h } from "./dom.ts";
import { t } from "./i18n/index.ts";
import { icon } from "./icons.ts";

/** The day on which the user closed the suggestion. */
const KEY = "aprestable.install-later";
/** It comes back after that many days. */
const LATER = 30;

/** Not in the types of TypeScript, as only some browsers have it. */
interface InstallEvent extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const isAndroid = /Android/.test(navigator.userAgent);
let offer: InstallEvent | null = null;
let installed = false;
let card = h("section");

window.addEventListener("beforeinstallprompt", (event) => {
  if (!isAndroid) return; // a computer has its own button in the address bar
  event.preventDefault();
  offer = event as InstallEvent;
  update();
});
window.addEventListener("appinstalled", () => {
  installed = true;
  update();
});

/** Hidden when there is nothing to suggest. It can appear a moment later. */
export function installCard(): HTMLElement {
  card = h("section", { class: "card install" });
  update();
  return card;
}

/** How to install the app here, or null if it already is, or if the user does not want to. */
function way(): "button" | "iphone" | "menu" | null {
  const { standalone } = navigator as { standalone?: boolean }; // only Safari has it
  if (installed || standalone || matchMedia("(display-mode: standalone)").matches) return null;
  const closed = localStorage.getItem(KEY);
  if (closed && localDay(new Date()) < addDays(closed, LATER)) return null;
  if (standalone === false && navigator.maxTouchPoints > 1) return "iphone";
  if (!isAndroid) return null;
  if (offer) return "button";
  // Browsers with this event stay silent when the app is already installed. The others cannot tell.
  return "onbeforeinstallprompt" in window ? null : "menu";
}

function update() {
  const how = way();
  card.hidden = how === null;
  if (how === null) return;
  fill(
    card,
    h("img", { src: "/pwa-192.png", alt: "", width: 48, height: 48 }),
    h(
      "div", { class: "grow" },
      h("h2", {}, t.installTitle),
      h("p", {}, t.installWhy),
      how === "iphone" && h("p", { class: "how" }, t.installIPhone[0], icon("shareIPhone"), t.installIPhone[1]),
      how === "menu" && h("p", { class: "how" }, t.installMenu),
      how === "button" && h("button", { type: "button", class: "main", onclick: () => void install() }, t.install),
    ),
    h("button", { type: "button", class: "round", "aria-label": t.close, onclick: later }, icon("close")),
  );
}

function later() {
  localStorage.setItem(KEY, localDay(new Date()));
  update();
}

async function install() {
  const event = offer;
  offer = null; // it only works once
  if (!event) return;
  await event.prompt();
  if ((await event.userChoice).outcome === "dismissed") later();
  else update();
}
