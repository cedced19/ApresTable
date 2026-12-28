import type { Messages } from "./fr.ts";

export const en: Messages = {
  // login
  loginTitle: "Log in",
  loginIntro: "Enter your email address to receive a code.",
  emailLabel: "Email address",
  sendCode: "Send me a code",
  codeSent: (email, minutes) => `If ${email} is allowed, a code is on its way. It is valid for ${minutes} minutes.`,
  codeAlreadySent: "A code was just requested for this address. Use the one you received.",
  codeLabel: "6-digit code",
  logIn: "Log in",
  changeEmail: "Change address",
  sendAgain: "Send another code",
  sendAgainIn: (seconds) => `Send another code (${seconds} s)`,
  loggedOut: "Your session has ended. Please log in again.",
  waitMinutes: (minutes) => `Too many requests. Try again in ${minutes} min.`,

  // days
  today: "Today",
  yesterday: "Yesterday",
  backToToday: "Back to today",
  previousDay: "Previous day",
  nextDay: "Next day",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  openCalendar: "Open the calendar",
  closeCalendar: "Close the calendar",
  mealsNoted: (count) => (count === 1 ? "1 meal noted" : `${count} meals noted`),

  // meals
  slots: { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" },
  noted: "noted",
  food: "What I eat",
  foodHint: "Salmon pasta, salad, a coffee…",
  since: "Since the last meal",
  sameDay: (meal) => `${meal}:`,
  dayBefore: (meal) => `${meal} the day before:`,
  feelings: { 5: "Very good", 4: "Good", 3: "So-so", 2: "Bad", 1: "Very bad" },
  note: "Any detail? (optional)",
  sickness: "Sick, not digestion",
  sleep: "Sleep since",
  lessSleep: "Less sleep",
  moreSleep: "More sleep",
  hours: (value) => `${value} h`,

  // saving
  saving: "Saving…",
  saved: "Saved",
  savedHere: "Saved on this device",
  notSaved: "Refused by the server",

  // export
  export: "Export",
  exportIntro: "All your meals in one file.",
  exportFormats: {
    md: ["Markdown", "For an AI"],
    csv: ["CSV", "For a spreadsheet"],
    json: ["JSON", "For a program"],
  },
  exportUnsent: "Some meals have not reached the server yet. Try again once you are online.",

  // settings
  settings: "Settings",
  close: "Close",
  language: "Language",
  people: "Allowed people",
  peopleIntro: "They can create an account. Their meals stay private.",
  administrator: "administrator",
  addPerson: "Add",
  removePerson: (email) => `Remove ${email}`,
  reload: "Reload the app",
  logOut: "Log out",
  unsentWarning: "Some meals have not been sent yet. Logging out will erase them.",
  logOutAnyway: "Log out and erase them",
  cancel: "Cancel",

  offline: "The server cannot be reached. Try again later.",
  errors: {
    bad_request: "Invalid request.",
    invalid_email: "This email address is not valid.",
    invalid_code: "Wrong code.",
    code_expired: "This code has expired. Ask for a new one.",
    too_many_attempts: "Too many attempts. Ask for a new code.",
    too_many_requests: "Too many requests. Try again later.",
    unauthorized: "Your session has ended. Please log in again.",
    forbidden: "For administrators only.",
    is_admin: "An administrator cannot be removed.",
    not_found: "Not found.",
    too_large: "This text is too long.",
    server_error: "Server error. Try again later.",
  },
};
