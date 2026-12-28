import type { ErrorCode } from "../../shared/api.ts";
import type { StoolType, Symptom } from "../../shared/events.ts";
import type { Feeling, MealSlot } from "../../shared/meals.ts";

export const fr = {
  // login
  loginTitle: "Connexion",
  loginIntro: "Entrez votre adresse email pour recevoir un code.",
  emailLabel: "Adresse email",
  sendCode: "Recevoir le code",
  codeSent: (email: string, minutes: number) =>
    `Si ${email} est autorisée, un code vient de partir. Il est valable ${minutes} minutes.`,
  codeAlreadySent: "Un code vient déjà d'être demandé pour cette adresse. Utilisez celui que vous avez reçu.",
  codeLabel: "Code à 6 chiffres",
  logIn: "Se connecter",
  changeEmail: "Changer d'adresse",
  sendAgain: "Renvoyer un code",
  sendAgainIn: (seconds: number) => `Renvoyer un code (${seconds} s)`,
  loggedOut: "Votre session est terminée. Reconnectez-vous.",
  waitMinutes: (minutes: number) => `Trop de demandes. Réessayez dans ${minutes} min.`,

  // days
  today: "Aujourd'hui",
  yesterday: "Hier",
  backToToday: "Revenir à aujourd'hui",
  previousDay: "Jour précédent",
  nextDay: "Jour suivant",
  previousMonth: "Mois précédent",
  nextMonth: "Mois suivant",
  openCalendar: "Ouvrir le calendrier",
  closeCalendar: "Fermer le calendrier",
  mealsNoted: (count: number) => (count > 1 ? `${count} repas notés` : `${count} repas noté`),
  snacksNoted: (count: number) => (count > 1 ? `${count} snacks` : `${count} snack`),

  // meals
  slots: { breakfast: "Petit-déj", lunch: "Déjeuner", dinner: "Dîner" } satisfies Record<MealSlot, string>,
  noted: "noté",
  snack: "Snack",
  addSnack: "Ajouter un snack",
  removeSnack: "Supprimer ce snack",
  snackHint: "Une pomme, un yaourt…",
  food: "Ce que je mange",
  foodHint: "Pâtes au saumon, salade, un café…",
  skip: "J'ai sauté ce repas",
  skipped: "sauté",
  since: "Depuis le dernier repas",
  sameDay: (meal: string) => `${meal} :`,
  dayBefore: (meal: string) => `${meal} de la veille :`,
  feelings: { 5: "Très bien", 4: "Bien", 3: "Moyen", 2: "Mal", 1: "Très mal" } satisfies Record<Feeling, string>,
  note: "Un détail ? (facultatif)",
  sickness: "Malade, hors digestion",
  sleep: "Sommeil depuis",
  lessSleep: "Moins de sommeil",
  moreSleep: "Plus de sommeil",
  hours: (value: string) => `${value} h`,
  time: "Heure du repas",
  snackTime: "Heure du snack",
  unknownTime: "Quand ?",
  aroundTime: (time: string) => `vers ${time}`,
  clearTime: "Effacer l'heure",

  // symptoms and stools
  symptoms: "Symptômes",
  stools: "Selles",
  save: "Enregistrer",
  eventTime: "Heure",
  chooseTime: "Choisissez l'heure",
  symptomNames: {
    bloating: "Ballonnements", cramps: "Crampes", nausea: "Nausées", heartburn: "Brûlures d'estomac",
    abdominal_pain: "Douleurs abdominales", heaviness: "Lourdeur d'estomac", burping: "Éructations", diarrhea: "Diarrhée",
    fatigue: "Fatigue", headache: "Maux de tête", dizziness: "Vertiges",
  } satisfies Record<Symptom, string>,
  otherSymptom: "Autre symptôme",
  editSymptom: "Modifier le symptôme",
  intensity: "Intensité de 1 à 10",
  chooseIntensity: "Choisissez l'intensité de 1 à 10",
  intensities: { 1: "Léger", 2: "Moyen", 3: "Fort", 4: "Très fort" },
  editStools: "Modifier les selles",
  whichShape: "Quelle forme correspond le mieux ?",
  stoolNames: {
    1: "Petites boules dures", 2: "Saucisse grumeleuse", 3: "Saucisse craquelée", 4: "Saucisse lisse", 5: "Morceaux mous",
    6: "Pâteuse, bords irréguliers", 7: "Liquide",
  } satisfies Record<StoolType, string>,
  stoolNote: "Une remarque ? (facultatif)",

  // timeline
  timeline: "Chronologie du jour",
  mealSkipped: "Repas sauté",
  mealUsuallySkipped: "Repas sauté, comme d'habitude",
  nothingNoted: "Rien de noté pour ce jour.",
  felt: (feeling: string) => `${feeling} depuis le dernier repas`,
  colon: " : ",
  slept: (value: string) => `${value} h de sommeil`,
  editEntry: (name: string) => `Modifier : ${name}`,
  deleteEntry: (name: string) => `Supprimer : ${name}`,
  confirmDelete: "Supprimer ?",

  // saving
  saving: "Enregistrement…",
  saved: "Enregistré",
  savedHere: "Enregistré sur cet appareil",
  notSaved: "Refusé par le serveur",

  // export
  export: "Exporter",
  exportIntro: "Tout ce que vous avez noté, dans un fichier.",
  exportFormats: {
    md: ["Markdown", "Pour une IA"],
    csv: ["CSV", "Pour un tableur"],
    json: ["JSON", "Pour un programme"],
  },
  exportUnsent: "Des données n'ont pas encore été envoyées au serveur. Réessayez une fois connecté.",

  // settings
  settings: "Réglages",
  close: "Fermer",
  habits: "Mes habitudes",
  habitsIntro: "Sert à ouvrir le bon repas et à le préremplir. Les jours passés ne changent pas.",
  usualTime: "Heure",
  usualTimeOf: (meal: string) => `${meal} : heure habituelle`,
  usuallySkipped: "Sauté d'habitude",
  usuallySkip: (meal: string) => `${meal} : sauté d'habitude`,
  reminders: "Rappels",
  remindersIntro: "Une notification à l'heure habituelle du repas, sauf s'il est déjà noté.",
  remindersHere: "Sur cet appareil",
  remindersStarting: "Activation… Cela peut prendre quelques secondes.",
  remindersBlocked: "Les notifications sont bloquées pour ApresTable. Autorisez-les dans les réglages du navigateur ou du téléphone.",
  remindersRefused: "Sans votre accord pour les notifications, les rappels restent désactivés.",
  remindersNeedInstall: "Sur iPhone et iPad, ajoutez d'abord l'application à l'écran d'accueil, puis ouvrez-la de là.",
  remindersUnsupported: "Ce navigateur ne permet pas les notifications.",
  language: "Langue",
  people: "Personnes autorisées",
  peopleIntro: "Elles peuvent créer un compte. Leurs données restent privées.",
  administrator: "administrateur",
  addPerson: "Ajouter",
  removePerson: (email: string) => `Retirer ${email}`,
  reload: "Recharger l'application",
  logOut: "Se déconnecter",
  unsentWarning: "Des données n'ont pas encore été envoyées. Se déconnecter les effacera.",
  logOutAnyway: "Se déconnecter et les effacer",
  cancel: "Annuler",

  offline: "Pas de connexion au serveur. Réessayez plus tard.",
  errors: {
    bad_request: "Demande invalide.",
    invalid_email: "Cette adresse email n'est pas valide.",
    invalid_code: "Code incorrect.",
    code_expired: "Ce code a expiré. Demandez-en un nouveau.",
    too_many_attempts: "Trop d'essais. Demandez un nouveau code.",
    too_many_requests: "Trop de demandes. Réessayez plus tard.",
    unauthorized: "Votre session est terminée. Reconnectez-vous.",
    forbidden: "Réservé aux administrateurs.",
    is_admin: "Un administrateur ne peut pas être retiré.",
    not_found: "Introuvable.",
    push_failed: "Les notifications ne peuvent pas arriver sur cet appareil pour le moment. Réessayez plus tard.",
    too_large: "Ce texte est trop long.",
    server_error: "Erreur du serveur. Réessayez plus tard.",
  } satisfies Record<ErrorCode, string>,
};

/** Any other language must have exactly the same texts. */
export type Messages = {
  [Key in keyof typeof fr]: (typeof fr)[Key];
};
