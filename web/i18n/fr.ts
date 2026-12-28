import type { ErrorCode } from "../../shared/api.ts";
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

  // saving
  saving: "Enregistrement…",
  saved: "Enregistré",
  savedHere: "Enregistré sur cet appareil",
  notSaved: "Refusé par le serveur",

  // export
  export: "Exporter",
  exportIntro: "Tous vos repas dans un fichier.",
  exportFormats: {
    md: ["Markdown", "Pour une IA"],
    csv: ["CSV", "Pour un tableur"],
    json: ["JSON", "Pour un programme"],
  },
  exportUnsent: "Des repas n'ont pas encore été envoyés au serveur. Réessayez une fois connecté.",

  // settings
  settings: "Réglages",
  close: "Fermer",
  language: "Langue",
  people: "Personnes autorisées",
  peopleIntro: "Elles peuvent créer un compte. Leurs repas restent privés.",
  administrator: "administrateur",
  addPerson: "Ajouter",
  removePerson: (email: string) => `Retirer ${email}`,
  reload: "Recharger l'application",
  logOut: "Se déconnecter",
  unsentWarning: "Des repas n'ont pas encore été envoyés. Se déconnecter les effacera.",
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
    too_large: "Ce texte est trop long.",
    server_error: "Erreur du serveur. Réessayez plus tard.",
  } satisfies Record<ErrorCode, string>,
};

/** Any other language must have exactly the same texts. */
export type Messages = {
  [Key in keyof typeof fr]: (typeof fr)[Key];
};
