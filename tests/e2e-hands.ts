/* eslint-disable @typescript-eslint/no-explicit-any -- browser probes read untyped window globals */
// Camera path without a webcam or a hand.
//   PLAYWRIGHT_MODULE=~/ai-journey/node_modules/playwright npx tsx tests/e2e-hands.ts [url] [shotDir]
//
// Chromium's fake camera supplies the video stream and the real MediaPipe
// model is loaded and run on it. The landmarks are then supplied through the
// tracker's test seam (window.__airsynthHands), as 21-point skeletons built
// here. That exercises everything after the model: the skeleton overlay, the
// right-hand cursor picking a chord on the ring, the eight left-hand shapes
// picking a pattern, and the L/R read-out under the preview.
//
// What it cannot show is whether the model finds a real hand in real light.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pw = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const args = process.argv.slice(2);
const url = args.find((a) => a.startsWith("http")) ?? "http://localhost:4317";
const shotDir = args.find((a) => !a.startsWith("http"));

const SHAPES: Record<string, [boolean, boolean, boolean, boolean, boolean]> = {
  // thumb, index, middle, ring, pinky
  open: [true, true, true, true, true],
  fist: [false, false, false, false, false],
  index: [false, true, false, false, false],
  peace: [false, true, true, false, false],
  three: [false, true, true, true, false],
  thumb: [true, false, false, false, false],
  rock: [false, true, false, false, true],
  hangloose: [true, false, false, false, true],
};

const fails: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) fails.push(what);
};

(async () => {
  const browser = await pw.chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["camera"] });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e: any) => errors.push(String(e)));
  await page.addInitScript({
    content: `window.__name = (f) => f;
      window.__modelFrames = 0;
      // Build a hand as MediaPipe would report it: normalised image
      // coordinates, index fingertip (8) at tipX, tipY.
      window.__hand = (tipX, tipY, up, side) => {
        const dir = side === "Left" ? -1 : 1;
        const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
        const mcpY = tipY + 0.2, pipY = tipY + 0.12, wristY = tipY + 0.38;
        pts[0] = { x: tipX + 0.04 * dir, y: wristY, z: 0 };
        [[5, 8, 0], [9, 12, 1], [13, 16, 2], [17, 20, 3]].forEach(([mcp, tip, n]) => {
          const x = tipX + n * 0.035 * dir;
          const isUp = up[n + 1];
          pts[mcp] = { x, y: mcpY, z: 0 };
          pts[mcp + 1] = { x, y: pipY, z: 0 };
          pts[mcp + 2] = { x, y: isUp ? tipY + 0.05 : pipY + 0.03, z: 0 };
          pts[tip] = { x, y: isUp ? tipY : pipY + 0.06, z: 0 };
        });
        const reach = up[0] ? 0.16 : 0.04;
        pts[1] = { x: tipX - 0.02 * dir, y: mcpY + 0.1, z: 0 };
        pts[2] = { x: tipX - reach * 0.5 * dir, y: mcpY + 0.06, z: 0 };
        pts[3] = { x: tipX - reach * 0.8 * dir, y: mcpY + 0.03, z: 0 };
        pts[4] = { x: tipX - reach * dir, y: mcpY, z: 0 };
        return { pts, side };
      };
      window.__hands = [];
      window.__setHands = (list) => { window.__hands = list; };`,
  });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start" }).first().click();
  await page.waitForFunction(() => (window as any).__airsynth?.status().load === "ready", null, { timeout: 120_000 });
  await page.getByRole("button", { name: /Free play/ }).first().click();
  await page.getByRole("radio", { name: /Piano/ }).click();
  await page.locator(".as-setup-foot .as-cta").click();
  await page.waitForSelector(".as-chord");

  // 1. The real model on the fake camera.
  await page.locator("main.as-play .as-camera-toggle, main.as-play .as-camera-btn").first().click();
  await page.waitForFunction(() => ["running", "error"].includes(document.querySelector(".as-root")?.getAttribute("data-camera") ?? ""), null, { timeout: 90_000 });
  const camState = await page.locator(".as-root").getAttribute("data-camera");
  check(camState === "running", `camera and hand model start (state: ${camState})`);
  await page.waitForTimeout(1500);
  const video = await page.evaluate(() => {
    const v = document.querySelector(".as-tracker video") as HTMLVideoElement;
    return { w: v.videoWidth, h: v.videoHeight, paused: v.paused };
  });
  check(video.w > 0 && !video.paused, `preview video plays (${video.w}x${video.h})`);
  const readout = () => page.locator(".as-tracker-read").getAttribute("aria-label");
  check((await readout()) === "No hands in view", `read-out with the model on an empty picture: "${await readout()}"`);
  if (shotDir) await page.screenshot({ path: `${shotDir}/hands-1-model-no-hands.png` });

  // 2. From here the landmarks are supplied.
  await page.evaluate(() => {
    const w = window as any;
    w.__airsynthHands = () => ({
      landmarks: w.__hands.map((h: any) => h.pts),
      worldLandmarks: [],
      handedness: w.__hands.map((h: any) => [{ categoryName: h.side, score: 1, index: 0, displayName: h.side }]),
      handednesses: [],
    });
  });

  // Right hand: point at each chord in turn.
  const chords = await page.locator(".as-chord").evaluateAll((els: HTMLElement[]) =>
    els.map((e) => {
      const b = e.getBoundingClientRect();
      return { name: (e.querySelector(".as-chord-main")?.textContent ?? e.textContent ?? "").trim(), x: (b.left + b.width / 2) / innerWidth, y: (b.top + b.height / 2) / innerHeight };
    }),
  );
  let pointed = 0;
  for (let n = 0; n < chords.length; n++) {
    const c = chords[n];
    // The picture is mirrored, so a fingertip at image x lands at 1 - x.
    await page.evaluate(([x, y, up]: any) => (window as any).__setHands([(window as any).__hand(1 - x, y, up, "Right")]), [c.x, c.y, SHAPES.index]);
    // The tracker only works on a new video frame and the fake camera can
    // stall for a second or two, so wait for the outcome, not a fixed time.
    await page.waitForFunction((i: number) => document.querySelectorAll(".as-chord")[i]?.getAttribute("data-active") === "true", n, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(150);
    const active = await page.locator(".as-chord").nth(n).getAttribute("data-active");
    if (active === "true") pointed++;
    else console.log(`     chord ${n + 1} (${c.name}) not held`);
  }
  check(pointed === chords.length, `right hand pointing holds each chord (${pointed} of ${chords.length})`);
  const level = await page.evaluate(() => (window as any).__airsynth.level());
  check(level > 0.01, `sound while a chord is held (level ${level.toFixed(3)})`);
  check((await readout()) === "No left hand. Right hand pointing.", `read-out: "${await readout()}"`);
  check((await page.locator(".as-tracker-read b[data-hand='right']").getAttribute("data-on")) === "true", "R lights up");
  check((await page.locator(".as-tracker-read b[data-hand='left']").getAttribute("data-on")) == null, "L stays off");

  // Left hand: each shape picks the first pattern that uses it.
  const patterns = await page.locator(".as-pattern").evaluateAll((els: HTMLElement[]) =>
    els.map((e) => ({ name: e.querySelector(".as-pattern-name")?.textContent?.trim() ?? "", art: (e.querySelector(".as-pattern-hand") as HTMLElement)?.style.getPropertyValue("--hand") ?? "" })),
  );
  const last = chords[chords.length - 1];
  let shaped = 0;
  const order = ["fist", "peace", "three", "thumb", "rock", "hangloose", "index", "open"];
  for (const shape of order) {
    const want = patterns.findIndex((p: any) => new RegExp(`[-/]${shape}\\.`).test(p.art));
    await page.evaluate(([x, y, up, lup]: any) => {
      const w = window as any;
      w.__setHands([w.__hand(1 - x, y, up, "Right"), w.__hand(0.8, 0.3, lup, "Left")]);
      // Both hands showing an index finger is the "previous section" command
      // and holds pattern changes back, so the right hand points with an
      // open hand for that one.
    }, [last.x, last.y, shape === "index" ? SHAPES.open : SHAPES.index, SHAPES[shape]]);
    const word = shape === "hangloose" ? "hang loose" : shape;
    await page.waitForFunction(([w, idx]: any) => {
      const said = (document.querySelector(".as-tracker-read")?.getAttribute("aria-label") ?? "").toLowerCase().includes(w);
      const act = [...document.querySelectorAll(".as-pattern")].findIndex((e) => e.getAttribute("data-active") === "true");
      return said && (idx < 0 || act === idx);
    }, [word, want], { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(150);
    const label = await readout();
    const activeIdx = await page.locator(".as-pattern").evaluateAll((els: HTMLElement[]) => els.findIndex((e) => e.getAttribute("data-active") === "true"));
    const named = (label ?? "").toLowerCase().includes(shape === "hangloose" ? "hang loose" : shape);
    const picked = want < 0 || activeIdx === want;
    if (named && picked) shaped++;
    console.log(`     ${shape}: read-out "${label}", pattern ${patterns[activeIdx]?.name}${want < 0 ? " (no pattern uses this shape here)" : picked ? "" : `, expected ${patterns[want].name}`}`);
    if (shape === "peace" && shotDir) await page.screenshot({ path: `${shotDir}/hands-2-both-hands.png` });
  }
  check(shaped === order.length, `left hand shapes are read and pick their pattern (${shaped} of ${order.length})`);
  check((await page.locator(".as-tracker-read b[data-hand='left']").getAttribute("data-on")) === "true", "L lights up");

  // Skeleton overlay: both hands drawn, in two colours.
  const overlay = await page.evaluate(() => {
    const c = document.querySelector(".as-tracker canvas") as HTMLCanvasElement;
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let accent = 0, paper = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue;
      if (d[i] > 240 && d[i + 1] > 90 && d[i + 1] < 125 && d[i + 2] < 80) accent++;
      else if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 235) paper++;
    }
    return { accent, paper, size: [c.width, c.height] };
  });
  check(overlay.accent > 50 && overlay.paper > 50, `skeleton drawn for both hands (accent ${overlay.accent}px, paper ${overlay.paper}px on ${overlay.size.join("x")})`);
  if (shotDir) await page.locator(".as-tracker").screenshot({ path: `${shotDir}/hands-3-tile.png` });

  // Hands leave: chord released, read-out cleared.
  await page.evaluate(() => (window as any).__setHands([]));
  await page.waitForTimeout(500);
  check((await page.locator(".as-chord[data-active='true']").count()) === 0, "chord released when the hands leave");
  check((await readout()) === "No hands in view", `read-out after: "${await readout()}"`);

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 2).join(" | ")}` : ""}`);
  await browser.close();
  if (fails.length) {
    console.error(`e2e-hands FAILED: ${fails.length} check(s)`);
    process.exit(1);
  }
})().catch((e) => {
  console.error(`e2e-hands FAILED: ${e?.stack ?? e}`);
  process.exit(1);
});
