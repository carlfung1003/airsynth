"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import ChordDiagram from "@/components/ChordDiagram";
import { ChordLane } from "@/components/play/ChordLane";
import { Patterns } from "@/components/play/Patterns";
import { ChordBadge, Reel } from "@/components/play/Reel";
import {
  computeReelGeometry,
  reelGrow,
  estimateBadge,
  itemPosition,
  prettyChordSymbol,
  type SlotRect,
} from "@/components/play/reel-geometry";
import { buildChart, chartTiming } from "@/lib/game";
import { getSongPalette, type Song } from "@/lib/songs";
import { getPatterns, resolveChordSymbol } from "@/lib/theory";

// Must match the phone media query in globals.css.
const PHONE_QUERY = "(max-width: 639px), (max-height: 500px)";
const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";
function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

// The demo plays six bars from the app's own K-Ballad Lick: a turnaround
// through extended and altered chords that lands on a 6/9 tonic, so the
// ring shows the voicings the instrument can reach, not four triads.
const DEMO_SONG: Song = {
  id: "title-demo",
  title: "Turnaround",
  artist: "AirSynth",
  rootKey: "C",
  scaleType: "major",
  bpm: 72,
  sections: [
    {
      id: "turnaround",
      label: "Turnaround",
      phrases: [["Em7"], ["A7b9"], ["Dm11"], ["G13b9"], ["Csus4"], ["C6/9"]],
    },
  ],
  structure: ["turnaround"],
};
const BAR_MS = 1700;
const REACH_MS = 460; // the hand arrives, then the chord sounds
const STEP_MS = BAR_MS / 8;
const PATTERN_KEYS = ["q", "w", "e", "r"] as const;
const noTime = () => 0;
const noop = () => {};

// Largest badge scale, and the radius for it, at which n badges clear the
// hub, the rim and each other on a round ring.
function fitRing(g: ReturnType<typeof computeReelGeometry>, badge: { w: number; h: number }, n: number) {
  const fits = (r: number, k: number) => {
    const w = (badge.w * k) / 2;
    const h = (badge.h * k) / 2;
    const at = Array.from({ length: n }, (_, i) => itemPosition(i, n, r));
    for (let i = 0; i < n; i++) {
      const { dx, dy } = at[i];
      if (Math.hypot(Math.abs(dx) + w, Math.abs(dy) + h) > g.outer - 5) return false;
      if (Math.hypot(Math.max(0, Math.abs(dx) - w), Math.max(0, Math.abs(dy) - h)) < g.dead + 4) return false;
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(dx - at[j].dx) < 2 * w + 4 && Math.abs(dy - at[j].dy) < 2 * h + 4) return false;
      }
    }
    return true;
  };
  for (let k = g.itemScale; k >= 0.5; k -= 0.03) {
    const ok: number[] = [];
    for (let r = g.outer; r > g.dead; r -= 1) if (fits(r, k)) ok.push(r);
    if (ok.length) return { ...g, itemScale: k, itemR: ok[Math.floor(ok.length / 2)] };
  }
  return { ...g, itemR: Math.min(g.itemR, g.outer - (badge.w * g.itemScale) / 2 - 8) };
}

export function TitleScreen({ onStart }: { onStart: () => void }) {
  return (
    <main className="as-title-screen">
      <div className="as-title-copy">
        <span className="as-logo">AirSynth</span>
        <h1 className="as-title-h">Play chords in the air.</h1>
        <p className="as-title-lede">
          Your right hand points at a chord. Your left hand picks how it plays. Works with a webcam, taps or keys.
        </p>
        <button type="button" className="as-cta" onClick={onStart} autoFocus>
          Start
        </button>
      </div>
      <TitleDemo />
    </main>
  );
}

// The right half of the title is the instrument itself: the play screen's
// lane, chord ring, badges and pattern chips, on a six-chord jazz turnaround,
// played by a scripted right hand (the accent cursor) and left-hand shapes.
// It is silent (sound needs the Start tap) and inert; under reduced motion it
// holds on the first chord.
function TitleDemo() {
  const phone = useMedia(PHONE_QUERY);
  const reduce = useMedia(REDUCE_QUERY);

  const { chart, slots, symbols, timing } = useMemo(() => {
    const song = DEMO_SONG;
    const palette = getSongPalette(song);
    return {
      chart: buildChart(song),
      slots: palette.map((sym) => resolveChordSymbol(sym)),
      symbols: palette,
      timing: chartTiming(song.bpm ?? 100),
    };
  }, []);
  const patterns = useMemo(() => getPatterns("piano").slice(0, PATTERN_KEYS.length), []);

  // bar = the bar the hand is reaching for; held = the bar that is sounding.
  const [bar, setBar] = useState(0);
  const [held, setHeld] = useState(0);
  const [step, setStep] = useState(0);
  const [loop, setLoop] = useState(0);
  const barRef = useRef(0);
  useEffect(() => {
    if (reduce) return;
    let reach: ReturnType<typeof setTimeout>;
    const bars = setInterval(() => {
      const next = (barRef.current + 1) % chart.length;
      barRef.current = next;
      setBar(next);
      if (next === 0) setLoop((l) => l + 1);
      reach = setTimeout(() => setHeld(next), REACH_MS);
    }, BAR_MS);
    const steps = setInterval(() => setStep((s) => (s + 1) % 8), STEP_MS);
    return () => {
      clearInterval(bars);
      clearInterval(steps);
      clearTimeout(reach);
    };
  }, [reduce, chart.length]);

  const slotRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<SlotRect | null>(null);
  useEffect(() => {
    const el = slotRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSlot((prev) =>
        prev && prev.x === r.left && prev.y === r.top && prev.w === r.width && prev.h === r.height
          ? prev
          : { x: r.left, y: r.top, w: r.width, h: r.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const geo = useMemo(
    () => {
      if (!slot || slot.w <= 0 || slot.h <= 0) return null;
      // Always a circle here (the play screen may flatten the ring on a
      // phone; a title picture should not). Six long chord names have to sit
      // between the hub and the rim without touching either or each other,
      // so find the largest badge scale that fits and centre the badges in
      // the room that scale leaves.
      const badge = estimateBadge(slots, phone);
      const g = computeReelGeometry(slot, slots.length, badge, false, reelGrow(slot, phone));
      return fitRing(g, badge, slots.length);
    },
    [slot, slots, phone],
  );

  // The hub names the sounding chord. Size it for the longest name so it
  // stays inside the hub on a small ring and does not jump between chords.
  const hubChars = Math.max(...symbols.map((sym) => prettyChordSymbol(sym).length));
  const hubSize = geo ? Math.min(phone ? 26 : 40, (geo.dead * 2 - 16) / (hubChars * 0.66)) : undefined;
  const hubRoom = geo ? geo.dead >= 52 : false;

  const heldIndex = symbols.indexOf(chart[held].symbol);
  const reachIndex = symbols.indexOf(chart[bar].symbol);
  const patternIndex = loop % patterns.length;
  const judgements = useMemo(() => new Map<number, never>(), []);

  // The fingertip sits just inside the badge it points at.
  const tip = geo ? itemPosition(reachIndex, slots.length, geo.itemR * 0.8) : null;

  return (
    <div className="as-title-demo" aria-hidden inert>
      <div className="as-lane-wrap">
        <ChordLane chart={chart} mode="practice" timing={timing} getSongTime={noTime} cursor={held} judgements={judgements} compact={phone} />
      </div>

      <div ref={slotRef} className="as-reel-slot" />
      {geo && (
        <Reel
          geo={geo}
          items={slots}
          activeIndex={heldIndex}
          expectedIndex={reachIndex}
          engaged
          renderBadge={(s, i) => (
            <ChordBadge
              slot={s}
              active={i === heldIndex}
              expected={i === reachIndex}
              dim={i !== reachIndex && i !== heldIndex}
              compact={phone}
              dense={false}
              shortcut={String(i + 1)}
              interactive={false}
              onPress={noop}
            />
          )}
          hub={
            <div className="as-hub">
              <span className="as-hub-chord" style={{ fontSize: hubSize }}>{prettyChordSymbol(chart[held].symbol)}</span>
              {hubRoom && <span className="as-hub-small">Next {prettyChordSymbol(chart[(held + 1) % chart.length].symbol)}</span>}
            </div>
          }
        />
      )}
      {geo && tip && (
        <div
          className="as-cursor as-cursor-demo"
          data-hand="right"
          style={{ left: geo.cx + tip.dx, top: geo.cy + tip.dy / geo.squash }}
        />
      )}

      <Patterns
        patterns={patterns}
        activeIndex={patternIndex}
        stepIndex={step}
        leftPresent
        leftGesture={patterns[patternIndex].gesture}
        keys={PATTERN_KEYS}
        compact={phone}
        onPick={noop}
      />

      <div className="as-status">
        <div className="as-diagram">
          <span className="as-diagram-name">{prettyChordSymbol(slots[heldIndex].symbol)}</span>
          <ChordDiagram slot={slots[heldIndex]} instrument="piano" />
        </div>
        <p className="as-hint">Left hand shapes pick the pattern.</p>
      </div>
    </div>
  );
}
