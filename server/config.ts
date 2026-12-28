import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isEmail, normalizeEmail } from "../shared/api.ts";

export interface Config {
  host: string;
  port: number;
  /** Absolute path of the SQLite file. */
  database: string;
  admins: string[];
  sender: { user: string; pass: string };
  smtp: { host: string; port: number };
  jwtSecret: string;
  otpTtlMinutes: number;
  tokenValidityHours: number;
}

type Json = Record<string, unknown>;

/** Reads config.json. Error messages name the faulty key, never its value. */
export function loadConfig(path: string): Config {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`Cannot read ${path}: copy config.example.json to config.json and fill it in.`, { cause: error });
  }
  let root: Json;
  try {
    root = JSON.parse(raw);
  } catch {
    throw new Error(`${path} is not valid JSON.`); // the parser's own message could quote a password
  }

  const auth = section(root, "auth");
  const sender = section(auth, "sender");
  const smtp = section(auth, "smtp");
  const server = section(root, "server");

  const admins = (Array.isArray(auth.admins) ? auth.admins : []).map(normalizeEmail);
  if (admins.length === 0 || !admins.every(isEmail)) {
    throw new Error("config.json: auth.admins must list at least one email address.");
  }
  const jwtSecret = text(auth, "jwt_secret");
  if (jwtSecret.length < 32 || jwtSecret.startsWith("change-me")) {
    throw new Error("config.json: auth.jwt_secret must be a random text of at least 32 characters.");
  }

  return {
    host: text(server, "host", "127.0.0.1"),
    port: number(server, "port", 8766),
    database: resolve(dirname(path), text(root, "database", "data/aprestable.db")),
    admins,
    sender: { user: text(sender, "user"), pass: text(sender, "pass") },
    smtp: { host: text(smtp, "host", "smtp.gmail.com"), port: number(smtp, "port", 587) },
    jwtSecret,
    otpTtlMinutes: number(auth, "otp_ttl_minutes", 5),
    tokenValidityHours: number(auth, "token_validity_hours", 24 * 365),
  };
}

function section(parent: Json, key: string): Json {
  const value = parent[key];
  return typeof value === "object" && value !== null ? (value as Json) : {};
}

function text(parent: Json, key: string, fallback?: string): string {
  const value = parent[key] ?? fallback;
  if (typeof value !== "string" || value === "") throw new Error(`config.json: "${key}" is missing.`);
  return value;
}

function number(parent: Json, key: string, fallback: number): number {
  const value = parent[key] ?? fallback;
  if (typeof value !== "number" || !(value > 0)) throw new Error(`config.json: "${key}" must be a positive number.`);
  return value;
}
