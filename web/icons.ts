// The build puts the content of each SVG file here, so that icons take the
// colour of the text around them. To change an icon, edit its file.

import activityCycling from "./icons/activity-cycling.svg";
import activityHiking from "./icons/activity-hiking.svg";
import activityRacketSport from "./icons/activity-racket-sport.svg";
import activityRunning from "./icons/activity-running.svg";
import activityStrength from "./icons/activity-strength.svg";
import activitySwimming from "./icons/activity-swimming.svg";
import activityTeamSport from "./icons/activity-team-sport.svg";
import activityWalking from "./icons/activity-walking.svg";
import activityYoga from "./icons/activity-yoga.svg";
import bell from "./icons/bell.svg";
import breakfast from "./icons/breakfast.svg";
import calendar from "./icons/calendar.svg";
import check from "./icons/check.svg";
import chevronDown from "./icons/chevron-down.svg";
import chevronLeft from "./icons/chevron-left.svg";
import chevronRight from "./icons/chevron-right.svg";
import clock from "./icons/clock.svg";
import close from "./icons/close.svg";
import dinner from "./icons/dinner.svg";
import edit from "./icons/edit.svg";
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
import shareIPhone from "./icons/share-iphone.svg";
import sickness from "./icons/sickness.svg";
import skipped from "./icons/skipped.svg";
import sleep from "./icons/sleep.svg";
import snack from "./icons/snack.svg";
import medication from "./icons/medication.svg";
import sport from "./icons/sport.svg";
import suggestions from "./icons/suggestions.svg";
import stool1 from "./icons/stool-1.svg";
import stool2 from "./icons/stool-2.svg";
import stool3 from "./icons/stool-3.svg";
import stool4 from "./icons/stool-4.svg";
import stool5 from "./icons/stool-5.svg";
import stool6 from "./icons/stool-6.svg";
import stool7 from "./icons/stool-7.svg";
import stool from "./icons/stool.svg";
import symptomAbdominalPain from "./icons/symptom-abdominal-pain.svg";
import symptomBloating from "./icons/symptom-bloating.svg";
import symptomBurping from "./icons/symptom-burping.svg";
import symptomCramps from "./icons/symptom-cramps.svg";
import symptomDiarrhea from "./icons/symptom-diarrhea.svg";
import symptomDizziness from "./icons/symptom-dizziness.svg";
import symptomFatigue from "./icons/symptom-fatigue.svg";
import symptomHeadache from "./icons/symptom-headache.svg";
import symptomHeartburn from "./icons/symptom-heartburn.svg";
import symptomHeaviness from "./icons/symptom-heaviness.svg";
import symptomNausea from "./icons/symptom-nausea.svg";
import symptoms from "./icons/symptoms.svg";
import timeline from "./icons/timeline.svg";
import trash from "./icons/trash.svg";

const SOURCES = {
  bell, breakfast, calendar, check, chevronDown, chevronLeft, chevronRight, clock, close, dinner, edit, export: exportIcon, exportCsv,
  exportJson, exportMarkdown, face1, face2, face3, face4, face5, feeling, food, language, lock, logout, lunch, mail,
  medication, minus, people, suggestions, plus, reload, savedOnPhone, settings, shareIPhone, sickness, skipped, sleep, snack, sport, stool,
  symptoms, timeline, trash,
  // One per activity, symptom and stool type, named after the value they stand for.
  "activity-cycling": activityCycling,
  "activity-hiking": activityHiking,
  "activity-racket_sport": activityRacketSport,
  "activity-running": activityRunning,
  "activity-strength": activityStrength,
  "activity-swimming": activitySwimming,
  "activity-team_sport": activityTeamSport,
  "activity-walking": activityWalking,
  "activity-yoga": activityYoga,
  "stool-1": stool1,
  "stool-2": stool2,
  "stool-3": stool3,
  "stool-4": stool4,
  "stool-5": stool5,
  "stool-6": stool6,
  "stool-7": stool7,
  "symptom-abdominal_pain": symptomAbdominalPain,
  "symptom-bloating": symptomBloating,
  "symptom-burping": symptomBurping,
  "symptom-cramps": symptomCramps,
  "symptom-diarrhea": symptomDiarrhea,
  "symptom-dizziness": symptomDizziness,
  "symptom-fatigue": symptomFatigue,
  "symptom-headache": symptomHeadache,
  "symptom-heartburn": symptomHeartburn,
  "symptom-heaviness": symptomHeaviness,
  "symptom-nausea": symptomNausea,
};

export type IconName = keyof typeof SOURCES;

/** Decorative: the text or label next to it carries the meaning. */
export function icon(name: IconName): Element {
  const svg = new DOMParser().parseFromString(SOURCES[name], "image/svg+xml").documentElement;
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  return document.importNode(svg, true);
}
