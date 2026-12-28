import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { Auth, AuthError } from "../server/auth.ts";
import { loginMessage } from "../server/mailer.ts";
import type { ErrorCode } from "../shared/api.ts";

const ANA = "ana@example.com";
const SECRET = "a-secret-used-only-by-these-tests-0123456789";

function setup() {
  const clock = { now: Date.UTC(2026, 11, 28, 12) };
  const allowed = new Set([ANA]);
  const sent: { to: string; code: string; lang: string }[] = [];
  const auth = new Auth({
    jwtSecret: SECRET,
    otpTtlMinutes: 5,
    tokenValidityHours: 8760,
    isAllowed: (email) => allowed.has(email),
    mailer: async (to, code, lang) => void sent.push({ to, code, lang }),
    now: () => clock.now,
  });
  const wait = (seconds: number) => void (clock.now += seconds * 1000);
  return { auth, allowed, sent, wait };
}

const refuses = (code: ErrorCode, action: () => unknown) =>
  assert.throws(action, (error) => error instanceof AuthError && error.code === code, code);
const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

test("a code gives a token, once", () => {
  const { auth, sent } = setup();
  auth.request(ANA, "fr");
  assert.equal(sent.length, 1);
  assert.match(sent[0]!.code, /^\d{6}$/);
  assert.equal(sent[0]!.lang, "fr");
  refuses("invalid_code", () => auth.verify(ANA, wrong(sent[0]!.code)));
  assert.equal(auth.parse(auth.verify(ANA, sent[0]!.code)), ANA);
  refuses("invalid_code", () => auth.verify(ANA, sent[0]!.code));
});

test("nothing is sent to an address that is not allowed, and the answer is the same", () => {
  const { auth, sent } = setup();
  auth.request("stranger@example.com", "fr");
  assert.equal(sent.length, 0);
  refuses("invalid_code", () => auth.verify("stranger@example.com", "123456"));
  refuses("too_many_requests", () => auth.request("stranger@example.com", "fr"));
});

test("a code expires after five minutes", () => {
  const { auth, sent, wait } = setup();
  auth.request(ANA, "fr");
  wait(5 * 60 + 1);
  refuses("code_expired", () => auth.verify(ANA, sent[0]!.code));
});

test("the fifth wrong attempt cancels the code", () => {
  const { auth, sent } = setup();
  auth.request(ANA, "fr");
  const { code } = sent[0]!;
  for (let i = 0; i < 4; i++) refuses("invalid_code", () => auth.verify(ANA, wrong(code)));
  refuses("too_many_attempts", () => auth.verify(ANA, wrong(code)));
  refuses("invalid_code", () => auth.verify(ANA, code));
});

test("one code per minute and five per hour", () => {
  const { auth, sent, wait } = setup();
  auth.request(ANA, "fr");
  wait(20);
  assert.throws(() => auth.request(ANA, "fr"), (error) => error instanceof AuthError && error.retryAfter === 40);
  assert.equal(auth.parse(auth.verify(ANA, sent[0]!.code)), ANA, "the first code still works");
  for (let i = 0; i < 4; i++) {
    wait(60);
    auth.request(ANA, "fr");
  }
  wait(60);
  refuses("too_many_requests", () => auth.request(ANA, "fr"));
  assert.equal(sent.length, 5);
  wait(3600);
  auth.request(ANA, "fr");
  assert.equal(sent.length, 6);
});

test("an address removed while its code is on the way cannot log in", () => {
  const { auth, allowed, sent } = setup();
  auth.request(ANA, "fr");
  allowed.delete(ANA);
  refuses("invalid_code", () => auth.verify(ANA, sent[0]!.code));
});

test("a token is refused when changed, expired or signed with another secret", () => {
  const { auth, sent, wait } = setup();
  auth.request(ANA, "fr");
  const token = auth.verify(ANA, sent[0]!.code);
  const [header, payload, signature] = token.split(".") as [string, string, string];
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { sub: "bob@example.com", iat: 0, exp: 9e9 };

  assert.equal(auth.parse(`${header}.${encode(claims)}.${signature}`), null);
  assert.equal(auth.parse(`${encode({ alg: "none" })}.${encode(claims)}.`), null);
  const body = `${header}.${payload}`;
  assert.equal(auth.parse(`${body}.${createHmac("sha256", "another-secret").update(body).digest("base64url")}`), null);
  for (const text of ["", "a.b.c", "....", token + ".x"]) assert.equal(auth.parse(text), null);

  wait(364 * 24 * 3600);
  assert.equal(auth.parse(token), ANA);
  wait(2 * 24 * 3600);
  assert.equal(auth.parse(token), null);
});

test("a failed email is logged and does not stop the server", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const auth = new Auth({
    jwtSecret: SECRET, otpTtlMinutes: 5, tokenValidityHours: 1, isAllowed: () => true,
    mailer: async () => { throw new Error("SMTP is down"); },
  });
  auth.request(ANA, "fr");
  await new Promise(setImmediate);
  assert.match(String(logged.mock.calls[0]?.arguments[0]), /SMTP is down/);
});

test("the email holds the code in both languages", () => {
  const french = loginMessage("012345", "fr", 5);
  assert.match(french.subject, /code de connexion/);
  assert.match(french.text, /012345[\s\S]*5 minutes/);
  assert.match(french.html, /012345/);
  assert.match(loginMessage("012345", "en", 5).subject, /login code/);
});
