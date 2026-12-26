// Renders public/art/og.jpg (1200x630) by capturing the running title screen,
// so the social card shows the real instrument, not a picture of one.
// Start the app, then:
//   PLAYWRIGHT_MODULE=~/ai-journey/node_modules/playwright node scripts/make-og.mjs http://localhost:3000
import { createRequire } from "node:module";
import { join } from "node:path";
import sharp from "sharp";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const root = new URL("..", import.meta.url).pathname;
const url = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";

const browser = await pw.chromium.launch();
const page = await browser.newPage({
  viewport: { width: 1200, height: 630 },
  deviceScaleFactor: 2,
  colorScheme: "light",
});
await page.goto(url, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
// Hide the dev-only Next.js indicator if the app is running under `next dev`.
await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
// Let the demo reach its second chord so the ring shows a hand mid-reach.
await page.waitForTimeout(2300);
const png = await page.screenshot({ type: "png" });
await browser.close();
await sharp(png).resize(1200, 630).jpeg({ quality: 88, mozjpeg: true }).toFile(join(root, "public/art/og.jpg"));
console.log("wrote public/art/og.jpg");
