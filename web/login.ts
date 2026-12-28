import type { User } from "../shared/api.ts";
import { ApiError, requestCode, verifyCode } from "./api.ts";
import { h } from "./dom.ts";
import { lang, t } from "./i18n/index.ts";
import { icon } from "./icons.ts";
import { installCard } from "./install.ts";

const RESEND_DELAY = 60; // seconds, the server's own limit

export function errorText(error: unknown): string {
  return error instanceof ApiError ? t.errors[error.code] : t.offline;
}

/** Two steps: the email address, then the code received. */
export function loginScreen(notice: string, onLogin: (token: string, user: User) => void): HTMLElement {
  let email = "";
  let timer: ReturnType<typeof setInterval> | undefined;

  const status = h("p", { class: "form-status", role: "status" }, notice);
  const say = (text: string, isError = false) => {
    status.textContent = text;
    status.classList.toggle("error", isError);
  };

  const emailInput = h("input", {
    id: "email", type: "email", name: "email", autocomplete: "email", autocapitalize: "none", required: true,
  });
  const emailButton = h("button", { type: "submit", class: "main" }, t.sendCode);
  const emailForm = h(
    "form",
    { onsubmit: (event) => void submitEmail(event) },
    h("p", {}, t.loginIntro),
    h("label", { for: "email" }, icon("mail"), t.emailLabel),
    emailInput,
    emailButton,
  );

  const codeInput = h("input", {
    id: "code", type: "text", name: "code", inputmode: "numeric", autocomplete: "one-time-code",
    pattern: "[0-9]{6}", maxlength: 6, required: true,
    oninput: () => { if (/^\d{6}$/.test(codeInput.value)) codeForm.requestSubmit(); },
  });
  const codeButton = h("button", { type: "submit", class: "main" }, t.logIn);
  const againButton = h("button", { type: "button", class: "link", onclick: () => void askForCode(againButton) }, t.sendAgain);
  const codeForm = h(
    "form",
    { hidden: true, onsubmit: (event) => void submitCode(event) },
    h("label", { for: "code" }, icon("lock"), t.codeLabel),
    codeInput,
    codeButton,
    h("div", { class: "links" }, againButton, h("button", { type: "button", class: "link", onclick: backToEmail }, t.changeEmail)),
  );

  async function submitEmail(event: Event) {
    event.preventDefault();
    email = emailInput.value.trim().toLowerCase();
    await askForCode(emailButton);
  }

  async function askForCode(button: HTMLButtonElement) {
    button.disabled = true;
    say("");
    try {
      const { ttl_minutes } = await requestCode(email, lang);
      showCodeForm(RESEND_DELAY);
      say(t.codeSent(email, ttl_minutes));
    } catch (error) {
      if (error instanceof ApiError && error.code === "too_many_requests") {
        if (error.retryAfter <= RESEND_DELAY) {
          showCodeForm(error.retryAfter);
          say(t.codeAlreadySent);
          return;
        }
        say(t.waitMinutes(Math.ceil(error.retryAfter / 60)), true);
      } else say(errorText(error), true);
      button.disabled = false;
    }
  }

  function showCodeForm(wait: number) {
    emailButton.disabled = false;
    emailForm.hidden = true;
    codeForm.hidden = false;
    codeInput.value = "";
    codeInput.focus();
    clearInterval(timer);
    const end = Date.now() + wait * 1000;
    const count = () => {
      const left = Math.ceil((end - Date.now()) / 1000);
      againButton.disabled = left > 0;
      againButton.textContent = left > 0 ? t.sendAgainIn(left) : t.sendAgain;
      if (left <= 0) clearInterval(timer);
    };
    timer = setInterval(count, 1000);
    count();
  }

  function backToEmail() {
    clearInterval(timer);
    codeForm.hidden = true;
    emailForm.hidden = false;
    say("");
    emailInput.focus();
  }

  async function submitCode(event: Event) {
    event.preventDefault();
    if (codeButton.disabled) return;
    codeButton.disabled = true;
    say("");
    try {
      const { token, user } = await verifyCode(email, codeInput.value, lang);
      clearInterval(timer);
      onLogin(token, user);
    } catch (error) {
      say(errorText(error), true);
      codeInput.select();
      codeButton.disabled = false;
    }
  }

  return h(
    "main",
    { class: "login" },
    h("div", { class: "card" }, h("img", { src: "/favicon.svg", alt: "", width: 72, height: 72 }), h("h1", {}, "ApresTable"),
      h("h2", {}, t.loginTitle), emailForm, codeForm, status),
    installCard(),
  );
}
