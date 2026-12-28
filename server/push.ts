// Web Push: a message is encrypted for one browser (RFC 8291), then handed to
// the push service of that browser, signed with the key of this server
// (RFC 8292). The push service cannot read it.

import {
  createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type KeyObject,
} from "node:crypto";

/** What a browser gives to receive messages. The keys are in base64url. */
export interface Subscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  /** Address of the app, for example "https://example.com". */
  site: string;
}

/** gone: the browser no longer wants messages. later: worth another try. */
export type Delivery = "sent" | "gone" | "refused" | "later";

/** The services of Chrome, Firefox, Edge and Safari. The server sends to no other address. */
const SERVICES = /^(fcm\.googleapis\.com|jmt17\.google\.com|([\w-]+\.)+(push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com))$/;
const TIMEOUT = 10_000;
/** A phone that was off for longer gets nothing: the meal is over. */
const KEEP_SECONDS = 3600;
const TOKEN_SECONDS = 12 * 3600;

export function isSubscription(value: Omit<Record<keyof Subscription, unknown>, "site">): value is Omit<Subscription, "site"> {
  const { endpoint, p256dh, auth } = value;
  if (typeof endpoint !== "string" || endpoint.length > 2000 || typeof p256dh !== "string" || typeof auth !== "string") return false;
  const url = URL.parse(endpoint);
  if (url?.protocol !== "https:" || url.port !== "" || url.username !== "" || !SERVICES.test(url.hostname)) return false;
  if (Buffer.from(auth, "base64url").length !== 16) return false;
  try {
    encrypt("", { p256dh, auth }); // refuses anything that is not a point of the curve
    return true;
  } catch {
    return false;
  }
}

/** A new key for the server. Browsers only accept messages signed with the one they subscribed with. */
export function newPushKey(): string {
  return JSON.stringify(generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ format: "jwk" }));
}

export class Push {
  #key: KeyObject;
  #fetch: typeof fetch;
  /** Given to browsers when they subscribe. */
  readonly publicKey: string;

  /** `key` comes from newPushKey(). `send` is replaced in tests. */
  constructor(key: string, send: typeof fetch = fetch) {
    const point: { x: string; y: string } = JSON.parse(key);
    this.#key = createPrivateKey({ key: JSON.parse(key), format: "jwk" });
    this.#fetch = send;
    this.publicKey = Buffer.concat([Buffer.of(4), Buffer.from(point.x, "base64url"), Buffer.from(point.y, "base64url")]).toString("base64url");
  }

  /** `topic` replaces a message on the same topic that is still waiting for the device. */
  async send(to: Subscription, message: object, topic: string): Promise<Delivery> {
    const { origin, host } = new URL(to.endpoint);
    try {
      const response = await this.#fetch(to.endpoint, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT),
        headers: {
          Authorization: `vapid t=${this.#token(origin, to.site)}, k=${this.publicKey}`,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(KEEP_SECONDS),
          Urgency: "high", // otherwise a sleeping phone may wait
          Topic: topic,
        },
        body: new Uint8Array(encrypt(JSON.stringify(message), to)),
      });
      const answer = await response.text();
      if (response.ok) return "sent";
      if (response.status === 404 || response.status === 410) return "gone";
      console.error(`Notification refused by ${host}: ${response.status} ${answer.slice(0, 200)}`);
      return response.status === 429 || response.status >= 500 ? "later" : "refused";
    } catch (error) {
      console.error(`Notification not sent to ${host}: ${(error as Error).message}`);
      return "later";
    }
  }

  #token(audience: string, site: string): string {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const body = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + TOKEN_SECONDS,
      // Who to contact. Apple requires an https address.
      sub: site.startsWith("https://") ? site : "https://localhost",
    })}`;
    return `${body}.${sign("sha256", Buffer.from(body), { key: this.#key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  }
}

/** The last two parameters are only fixed in tests. */
export function encrypt(
  text: string, { p256dh, auth }: Pick<Subscription, "p256dh" | "auth">, salt = randomBytes(16), privateKey?: Buffer,
): Buffer {
  const browserKey = Buffer.from(p256dh, "base64url");
  const ours = createECDH("prime256v1");
  if (privateKey) ours.setPrivateKey(privateKey);
  else ours.generateKeys();
  const ourKey = ours.getPublicKey();

  const derive = (secret: Uint8Array, using: Buffer, info: Buffer | string, length: number) =>
    new Uint8Array(hkdfSync("sha256", secret, using, info, length));
  const secret = derive(
    ours.computeSecret(browserKey), Buffer.from(auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, ourKey]), 32,
  );
  const cipher = createCipheriv(
    "aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12),
  );
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(4096);
  return Buffer.concat([
    salt, recordSize, Buffer.of(ourKey.length), ourKey,
    cipher.update(text, "utf8"), cipher.update(Buffer.of(2)), cipher.final(), cipher.getAuthTag(), // 2 marks the last record
  ]);
}
