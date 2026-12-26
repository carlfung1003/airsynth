/* eslint-disable @typescript-eslint/no-explicit-any -- browser probes read untyped window globals */
// Screenshots of every screen, at a desktop and an iPhone size, for design
// review (before/after) and for the portfolio picture.
//   PLAYWRIGHT_MODULE=~/ai-journey/node_modules/playwright npx tsx tests/capture-screens.ts [url] [outDir] [--phone|--desktop]
// The camera path needs a real webcam and is not covered here.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { SONGS, getSongPalette } from "../lib/songs";
import { buildChart, chartTiming } from "../lib/game";
import { shortLength } from "../components/screens/Setlist";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const url = args.find((a) => a.startsWith("http")) ?? "http://localhost:4317";
const outDir = args.find((a) => !a.startsWith("http")) ?? "/tmp/airsynth-screens";
const scheme = process.argv.includes("--dark") ? "dark" : "light";
const only = process.argv.includes("--phone") ? "phone" : process.argv.includes("--desktop") ? "desktop" : null;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="];

type Page = any;

async function boot(page: Page) {
  await page.addInitScript({ content: "window.__name = (f) => f;" });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
}

async function ready(page: Page) {
  await page.waitForFunction(() => (window as any).__airsynth?.status().load === "ready", null, { timeout: 120_000 });
}

async function run(kind: "desktop" | "phone") {
  const phone = kind === "phone";
  const browser = await (phone ? pw.webkit : pw.chromium).launch();
  const ctx = await browser.newContext(phone ? { ...pw.devices["iPhone 15"], colorScheme: scheme } : { viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  const page = await ctx.newPage();
  const press = (loc: any) => (phone ? loc.tap() : loc.click());
  const shot = async (name: string) => {
    await page.screenshot({ path: `${outDir}/${kind}-${name}.png` });
    console.log(`${kind}-${name}`);
  };

  await boot(page);
  await shot("01-title");
  await press(page.getByRole("button", { name: "Start" }).first());
  await ready(page);
  await page.waitForTimeout(600);
  await shot("02-setlist");

  await press(page.getByRole("button", { name: /Let It Be/ }).first());
  await press(page.getByRole("radio", { name: "Perform" }));
  await press(page.getByRole("radio", { name: "100%" }));
  await press(page.getByRole("radio", { name: "To first chorus" }));
  await page.waitForTimeout(500);
  await shot("03-setup-song");

  // Sound settings, top and bottom, then the calibrator.
  if (phone) await press(page.getByRole("button", { name: "Back to setlist" }));
  await press(page.getByRole("button", { name: "Sound settings" }).first());
  await page.waitForSelector(".as-sheet");
  await page.waitForTimeout(400);
  await shot("04-settings");
  await page.locator(".as-sheet-body").evaluate((el: HTMLElement) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(200);
  await shot("05-settings-timing");
  await press(page.getByRole("button", { name: "Calibrate" }));
  await page.locator(".as-sheet-body").evaluate((el: HTMLElement) => el.scrollTo(0, el.scrollHeight));
  await shot("06-calibrate-ready");
  await press(page.locator(".as-calibrator .as-cta"));
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: " " })), 900 + i * 600);
  });
  await page.waitForTimeout(3400);
  await page.locator(".as-sheet-body").evaluate((el: HTMLElement) => el.scrollTo(0, el.scrollHeight));
  await shot("07-calibrate-running");
  await page.waitForSelector(".as-calibrator >> text=/Offset set to|Not enough/", { timeout: 15_000 });
  await press(page.getByRole("button", { name: "Close settings" }));

  // Perform run of Let It Be to the first chorus, played on the beat.
  const song = SONGS.find((s) => s.id === "let-it-be")!;
  const palette = getSongPalette(song);
  const chart = buildChart(song).slice(0, shortLength(song));
  const timing = chartTiming(song.bpm ?? 100);
  const schedule = chart
    .filter((p) => !p.repeat)
    .map((p, n) => ({ at: timing.countIn + p.index * timing.bar - 0.04 + (n % 4 === 2 ? 0.2 : 0), key: KEYS[palette.indexOf(p.symbol)] }));
  if (phone) await press(page.getByRole("button", { name: /Let It Be/ }).first());
  await press(page.locator(".as-setup-foot .as-cta"));
  await page.evaluate((events: Array<{ at: number; key: string }>) => {
    const w = window as any;
    let i = 0;
    const tick = () => {
      const t = w.__airsynth.songTime();
      while (i < events.length && t >= events[i].at) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: events[i].key }));
        window.dispatchEvent(new KeyboardEvent("keyup", { key: events[i].key }));
        i++;
      }
      if (i < events.length) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, schedule);
  await page.waitForFunction((t: number) => (window as any).__airsynth.songTime() > t, timing.countIn - timing.beat * 1.5, { timeout: 60_000 });
  await shot("08-perform-count-in");
  await page.waitForFunction((t: number) => (window as any).__airsynth.songTime() > t, timing.countIn + 5.15 * timing.bar, { timeout: 120_000 });
  await shot("09-perform");
  await press(page.getByRole("button", { name: "Pause" }));
  await page.waitForTimeout(400);
  await shot("10-paused");
  await press(page.getByRole("button", { name: "Resume" }));
  await page.waitForSelector(".as-results", { timeout: 300_000 });
  await page.waitForTimeout(1200);
  await shot("11-results");
  await press(page.getByRole("button", { name: /Setlist/ }));

  // Practice on guitar (Perfect defaults to guitar): the lane waits, the
  // fretboard diagram shows the held chord.
  await press(page.getByRole("button", { name: /^Perfect|Perfect Ed/ }).first());
  await press(page.getByRole("radio", { name: "Practice" }));
  await press(page.getByRole("radio", { name: /Guitar/ }));
  await page.waitForTimeout(300);
  await press(page.locator(".as-setup-foot .as-cta"));
  await page.waitForSelector(".as-chord");
  await ready(page);
  await page.waitForTimeout(900);
  await shot("12-practice-guitar-idle");
  await press(page.locator(".as-chord[data-expected='true']").first());
  await page.waitForTimeout(1300);
  await shot("13-practice-guitar-held");
  await press(page.getByRole("button", { name: "Pause" }));
  await press(page.getByRole("button", { name: "Back to setlist" }).last());

  // Free play on piano.
  await press(page.getByRole("button", { name: /Free play/ }).first());
  await page.waitForTimeout(400);
  await shot("14-setup-free-play");
  await press(page.getByRole("radio", { name: /Piano/ }));
  await press(page.locator(".as-setup-foot .as-cta"));
  await page.waitForSelector(".as-chord");
  await ready(page);
  await page.waitForTimeout(700);
  await press(page.locator(".as-chord").nth(3));
  await page.waitForTimeout(1200);
  await shot("15-free-play-piano");
  await browser.close();
}

(async () => {
  mkdirSync(outDir, { recursive: true });
  if (only !== "phone") await run("desktop");
  if (only !== "desktop") await run("phone");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
