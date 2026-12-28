import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from "node:crypto";
import { test } from "node:test";
import { encrypt, isSubscription, newPushKey, Push, type Subscription } from "../server/push.ts";

// The example of RFC 8291, section 5 and appendix A.
const RFC = {
  text: "When I grow up, I want to be a watermelon",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  browserPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  serverPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  result:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95b" +
    "Qpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};
const bytes = (text: string) => Buffer.from(text, "base64url");
const BROWSER: Subscription = { endpoint: "https://updates.push.services.mozilla.com/wpush/v2/abc", p256dh: RFC.p256dh, auth: RFC.auth, site: "https://example.com" };

/** What the browser does with a message. */
function decrypt(message: Buffer): string {
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(bytes(RFC.browserPrivate));
  const salt = message.subarray(0, 16);
  const serverKey = message.subarray(21, 86);
  const derive = (secret: Buffer, using: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync("sha256", secret, using, info, length));
  const secret = derive(ecdh.computeSecret(serverKey), bytes(RFC.auth), Buffer.concat([Buffer.from("WebPush: info\0"), bytes(RFC.p256dh), serverKey]), 32);
  const decipher = createDecipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
  decipher.setAuthTag(message.subarray(-16));
  const text = Buffer.concat([decipher.update(message.subarray(86, -16)), decipher.final()]);
  assert.equal(text.at(-1), 2);
  return text.subarray(0, -1).toString("utf8");
}

test("a message is encrypted exactly as in the example of the standard", () => {
  assert.equal(encrypt(RFC.text, RFC, bytes(RFC.salt), bytes(RFC.serverPrivate)).toString("base64url"), RFC.result);
});

test("the request is readable by the browser only, and signed by the server", async () => {
  let sent: { url: string; init: RequestInit } | undefined;
  const push = new Push(newPushKey(), async (url, init) => {
    sent = { url: String(url), init: init! };
    return new Response("", { status: 201 });
  });
  const message = { title: "C'est l'heure du dîner" };
  assert.equal(await push.send(BROWSER, message, "meal"), "sent");
  assert.equal(sent!.url, BROWSER.endpoint);
  assert.deepEqual(JSON.parse(decrypt(Buffer.from(sent!.init.body as Uint8Array))), message);

  const headers = sent!.init.headers as Record<string, string>;
  assert.equal(headers["Content-Encoding"], "aes128gcm");
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.Authorization!)!;
  assert.equal(key, push.publicKey);
  const [header, claims, signature] = token!.split(".") as [string, string, string];
  const { aud, sub, exp } = JSON.parse(bytes(claims).toString());
  assert.deepEqual([aud, sub], ["https://updates.push.services.mozilla.com", "https://example.com"]);
  assert.ok(exp > Date.now() / 1000 && exp < Date.now() / 1000 + 24 * 3600, "at most a day, as the standard asks");
  const point = bytes(key!);
  const publicKey = createPublicKey({
    format: "jwk", key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") },
  });
  assert.ok(verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, bytes(signature)));
});

test("each answer of the push service leads to the right decision", async (context) => {
  context.mock.method(console, "error", () => {});
  const answer = (respond: () => Promise<Response>) => new Push(newPushKey(), respond).send(BROWSER, {}, "meal");
  for (const [status, delivery] of [[200, "sent"], [201, "sent"], [404, "gone"], [410, "gone"], [302, "refused"], [403, "refused"], [413, "refused"], [429, "later"], [503, "later"]] as const) {
    assert.equal(await answer(async () => new Response("", { status })), delivery, String(status));
  }
  assert.equal(await answer(async () => { throw new TypeError("fetch failed"); }), "later");
});

test("only real push services and usable keys are accepted", () => {
  const { endpoint, p256dh, auth } = BROWSER;
  for (const good of ["https://fcm.googleapis.com/fcm/send/abc", "https://wns2-par02p.notify.windows.com/w/?token=x", "https://web.push.apple.com/abc", endpoint]) {
    assert.ok(isSubscription({ endpoint: good, p256dh, auth }), good);
  }
  for (const wrong of [
    "http://fcm.googleapis.com/x", "https://localhost/x", "https://192.168.1.1/x", "https://fcm.googleapis.com:8443/x", "https://a@fcm.googleapis.com/x",
    "https://fcm.googleapis.com.example.com/x", "https://evil-push.apple.com/x", "https://example.com/?.push.apple.com", "", null, "x".repeat(3000),
  ]) assert.ok(!isSubscription({ endpoint: wrong, p256dh, auth }), String(wrong).slice(0, 60));
  assert.ok(!isSubscription({ endpoint, p256dh: "AAAA", auth }));
  assert.ok(!isSubscription({ endpoint, p256dh: Buffer.alloc(65, 4).toString("base64url"), auth }), "not on the curve");
  assert.ok(!isSubscription({ endpoint, p256dh, auth: "short" }));
  assert.ok(!isSubscription({ endpoint, p256dh, auth: undefined }));
});
