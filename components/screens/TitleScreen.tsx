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
import { getSongById, getSongPalette } from "@/lib/songs";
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

const DEMO_SONG = "let-it-be";
const DEMO_BARS = 8; // the verse: C G Am F C G F C
const BAR_MS = 1700;
const REACH_MS = 460; // the hand arrives, then the chord sounds
const STEP_MS = BAR_MS / 8;
const PATTERN_KEYS = ["q", "w", "e", "r"] as const;
const noTime = () => 0;
const noop = () => {};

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
// lane, chord ring, badges and pattern chips, on the first verse of Let It Be,
// played by a scripted right hand (the accent cursor) and left-hand shapes.
// It is silent (sound needs the Start tap) and inert; under reduced motion it
// holds on the first chord.
function TitleDemo() {
  const phone = useMedia(PHONE_QUERY);
  const reduce = useMedia(REDUCE_QUERY);

  const { chart, slots, symbols, timing } = useMemo(() => {
    const song = getSongById(DEMO_SONG)!;
    const palette = getSongPalette(song);
    return {
      chart: buildChart(song).slice(0, DEMO_BARS),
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
      // Always a circle here, and the badges stay inside its rim (the play
      // screen may flatten the ring on a phone; a title picture should not).
      const badge = estimateBadge(slots, phone);
      const g = computeReelGeometry(slot, slots.length, badge, false, reelGrow(slot, phone));
      return { ...g, itemR: Math.min(g.itemR, g.outer - (badge.w * g.itemScale) / 2 - 8) };
    },
    [slot, slots, phone],
  );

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
              <span className="as-hub-chord">{prettyChordSymbol(chart[held].symbol)}</span>
              <span className="as-hub-small">Next {prettyChordSymbol(chart[(held + 1) % chart.length].symbol)}</span>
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
