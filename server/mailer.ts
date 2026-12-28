import nodemailer from "nodemailer";
import type { Lang } from "../shared/api.ts";
import type { Mailer } from "./auth.ts";
import type { Config } from "./config.ts";

const TEXTS: Record<Lang, { subject: string; hello: string; intro: string; outro: (minutes: number) => string }> = {
  fr: {
    subject: "ApresTable : code de connexion",
    hello: "Bonjour,",
    intro: "Votre code de connexion pour ApresTable est :",
    outro: (minutes) =>
      `Ce code expire dans ${minutes} minutes. Si vous ne l'avez pas demandé, ignorez ce message.`,
  },
  en: {
    subject: "ApresTable: login code",
    hello: "Hello,",
    intro: "Your login code for ApresTable is:",
    outro: (minutes) => `This code expires in ${minutes} minutes. If you did not ask for it, ignore this message.`,
  },
};

export function createTransport({ smtp, sender }: Config) {
  const secure = smtp.port === 465;
  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure,
    requireTLS: !secure, // the password must never travel unencrypted
    auth: sender,
  });
}

export function loginMessage(code: string, lang: Lang, minutes: number) {
  const { subject, hello, intro, outro } = TEXTS[lang];
  return {
    subject,
    text: `${hello}\n\n${intro}\n\n${code}\n\n${outro(minutes)}\n`,
    html:
      `<p>${hello}</p><p>${intro}</p>` +
      `<p style="font-size:28px;font-weight:bold;letter-spacing:5px;color:#0e7490">${code}</p>` +
      `<p>${outro(minutes)}</p>`,
  };
}

export function createMailer(config: Config): Mailer {
  const transport = createTransport(config);
  return async (to, code, lang) => {
    await transport.sendMail({
      from: { name: "ApresTable", address: config.sender.user },
      to,
      ...loginMessage(code, lang, config.otpTtlMinutes),
    });
  };
}
