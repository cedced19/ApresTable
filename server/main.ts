import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { Auth } from "./auth.ts";
import { loadConfig, type Config } from "./config.ts";
import { Database } from "./db.ts";
import { createMailer } from "./mailer.ts";
import { createApp } from "./routes.ts";

const root = resolve(import.meta.dirname, "..");

let config: Config;
try {
  config = loadConfig(process.env.APRESTABLE_CONFIG ?? join(root, "config.json"));
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const db = new Database(config.database);
const auth = new Auth({
  jwtSecret: config.jwtSecret,
  otpTtlMinutes: config.otpTtlMinutes,
  tokenValidityHours: config.tokenValidityHours,
  isAllowed: (email) => config.admins.includes(email) || db.isAllowed(email),
  mailer: createMailer(config),
});
const server = createServer(
  createApp({ db, auth, admins: config.admins, otpTtlMinutes: config.otpTtlMinutes, dist: join(root, "dist") }),
);

server.listen(config.port, config.host, () => {
  console.log(`ApresTable is listening on ${config.host}:${config.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
