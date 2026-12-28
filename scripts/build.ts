// Builds the frontend into dist/.

import { build } from "esbuild";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";

const web = resolve(import.meta.dirname, "../web");
const dist = resolve(import.meta.dirname, "../dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);

const png = (size: number, name: string, source = "app-icon.svg", density = 144) =>
  sharp(join(web, "icons", source), { density }).resize(size, size).png().toFile(join(dist, name));

await Promise.all([
  build({
    entryPoints: [join(web, "app.ts"), join(web, "styles.css")],
    outdir: dist,
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    loader: { ".svg": "text" },
  }),
  // Phones do not accept SVG for the icon of an installed app.
  png(192, "pwa-192.png"),
  png(512, "pwa-512.png"),
  png(180, "apple-touch-icon.png"),
  png(32, "favicon-32.png", "favicon.svg"),
  // Android fills its shape with one colour, next to a notification.
  png(96, "badge.png", "food.svg", 288),
]);
for (const name of ["index.html", "manifest.webmanifest"]) copyFileSync(join(web, name), join(dist, name));
copyFileSync(join(web, "icons/favicon.svg"), join(dist, "favicon.svg"));

// The service worker comes last: its version is a fingerprint of all the rest.
const files = readdirSync(dist).sort();
const hash = createHash("sha256").update(readFileSync(join(web, "sw.ts")));
for (const name of files) hash.update(name).update(readFileSync(join(dist, name)));
const version = hash.digest("hex").slice(0, 12);

await build({
  entryPoints: [join(web, "sw.ts")],
  outdir: dist,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  define: { VERSION: JSON.stringify(version), SHELL: JSON.stringify(["/", ...files.map((name) => "/" + name)]) },
});
console.log(`Frontend built, version ${version}`);
