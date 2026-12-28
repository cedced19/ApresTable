// The build puts the content of each SVG file here, so that icons take the
// colour of the text around them. To change an icon, edit its file.

import breakfast from "./icons/breakfast.svg";
import calendar from "./icons/calendar.svg";
import check from "./icons/check.svg";
import chevronDown from "./icons/chevron-down.svg";
import chevronLeft from "./icons/chevron-left.svg";
import chevronRight from "./icons/chevron-right.svg";
import clock from "./icons/clock.svg";
import close from "./icons/close.svg";
import dinner from "./icons/dinner.svg";
import exportCsv from "./icons/export-csv.svg";
import exportJson from "./icons/export-json.svg";
import exportMarkdown from "./icons/export-markdown.svg";
import exportIcon from "./icons/export.svg";
import face1 from "./icons/face-1.svg";
import face2 from "./icons/face-2.svg";
import face3 from "./icons/face-3.svg";
import face4 from "./icons/face-4.svg";
import face5 from "./icons/face-5.svg";
import feeling from "./icons/feeling.svg";
import food from "./icons/food.svg";
import language from "./icons/language.svg";
import lock from "./icons/lock.svg";
import logout from "./icons/logout.svg";
import lunch from "./icons/lunch.svg";
import mail from "./icons/mail.svg";
import minus from "./icons/minus.svg";
import people from "./icons/people.svg";
import plus from "./icons/plus.svg";
import reload from "./icons/reload.svg";
import savedOnPhone from "./icons/saved-on-phone.svg";
import settings from "./icons/settings.svg";
import sickness from "./icons/sickness.svg";
import sleep from "./icons/sleep.svg";
import snack from "./icons/snack.svg";
import trash from "./icons/trash.svg";

const SOURCES = {
  breakfast, calendar, check, chevronDown, chevronLeft, chevronRight, clock, close, dinner, export: exportIcon, exportCsv,
  exportJson, exportMarkdown, face1, face2, face3, face4, face5, feeling, food, language, lock, logout, lunch, mail,
  minus, people, plus, reload, savedOnPhone, settings, sickness, sleep, snack, trash,
};

export type IconName = keyof typeof SOURCES;

/** Decorative: the text or label next to it carries the meaning. */
export function icon(name: IconName): Element {
  const svg = new DOMParser().parseFromString(SOURCES[name], "image/svg+xml").documentElement;
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  return document.importNode(svg, true);
}
