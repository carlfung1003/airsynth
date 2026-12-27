"use client";

import { ArrowCounterClockwiseIcon, ListIcon } from "@phosphor-icons/react";
import type { Song } from "@/lib/songs";
import { prettyChordSymbol } from "@/components/play/reel-geometry";
import {
  accuracyOf,
  gradeFor,
  isFullCombo,
  timingSentence,
  timingSummary,
  timingWord,
  type ChartPosition,
  type Judgement,
  type RunStats,
} from "@/lib/game";

export type RunResult = {
  song: Song;
  stats: RunStats;
  tempo: number;
  newBest: boolean;
  short: boolean;
  chart: ChartPosition[];
  offsets: Array<number | null>;
  grades: Judgement[];
};

const GRADE_LINE: Record<string, string> = {
  S: "Every change on the beat.",
  A: "Tight. A couple of changes drifted.",
  B: "Solid run. Watch the downbeats.",
  C: "You got through it. Try it at 85% speed.",
  D: "Rough one. Practice mode waits for you.",
};

export function Results({ result, onRetry, onSetlist }: { result: RunResult; onRetry: () => void; onSetlist: () => void }) {
  const { song, stats } = result;
  const grade = gradeFor(stats);
  const fc = isFullCombo(stats);
  return (
    <main className="as-results">
      <section className="as-results-card" aria-label="Results">
        <header className="as-results-song">
          <h2>{song.title}</h2>
          <p>
            {song.artist}
            {result.tempo < 1 ? `, ${Math.round(result.tempo * 100)}% speed` : ""}
            {result.short ? ", to first chorus" : ""}
          </p>
        </header>

        <div className="as-results-main">
          <div className="as-grade" data-grade={grade} aria-label={`Grade ${grade}`}>
            {grade}
          </div>
          <div className="as-results-score">
            <span className="as-results-num">{stats.score.toLocaleString("en-US")}</span>
            <span className="as-results-tags">
              {result.newBest && <span className="as-tag" data-tone="accent">New best</span>}
              {fc && <span className="as-tag">Full combo</span>}
            </span>
            <p className="as-results-line">
              {song.coach ? "Warm-up done. Let It Be is a good first real song." : GRADE_LINE[grade]}
            </p>
          </div>
        </div>

        <dl className="as-results-stats">
          <div>
            <dt>Accuracy</dt>
            <dd>{(accuracyOf(stats) * 100).toFixed(1)}%</dd>
          </div>
          <div>
            <dt>Best streak</dt>
            <dd>{stats.maxCombo}</dd>
          </div>
          <div>
            <dt>Perfect</dt>
            <dd>{stats.counts.perfect}</dd>
          </div>
          <div>
            <dt>Great</dt>
            <dd>{stats.counts.great}</dd>
          </div>
          <div>
            <dt>Good</dt>
            <dd>{stats.counts.good}</dd>
          </div>
          <div>
            <dt>Miss</dt>
            <dd>{stats.counts.miss}</dd>
          </div>
        </dl>

        <Timing result={result} />

        <footer className="as-results-actions">
          <button type="button" className="as-cta" onClick={onRetry} autoFocus>
            <ArrowCounterClockwiseIcon size={18} weight="bold" /> Play again
          </button>
          <button type="button" className="as-ghost" onClick={onSetlist}>
            <ListIcon size={18} /> Setlist
          </button>
        </footer>
      </section>
    </main>
  );
}

// How the run went bar by bar: one tick per bar coloured by grade, section
// labels underneath, and a sentence about the player's timing tendency.
function Timing({ result }: { result: RunResult }) {
  const summary = timingSummary(result.offsets);
  const perBar = result.chart.map((p, i) => {
    const offset = result.offsets[i] ?? null;
    return { p, offset, word: timingWord(offset) };
  });
  const judged = result.grades.length;
  return (
    <section className="as-timing" aria-label="Timing">
      <p className="as-timing-line">
        {timingSentence(summary)}
        {summary.timed > 0 && (summary.early > 0 || summary.late > 0) && (
          <span>
            {" "}
            {summary.early} early, {summary.late} late.
          </span>
        )}
      </p>
      {/* Short runs name the chord in every bar, so the strip reads as the
          chart you just played, marked. Long songs fall back to plain ticks. */}
      <div
        className="as-strip"
        role="img"
        aria-label={`${judged} bars, coloured by grade`}
        data-labels={perBar.length <= 32 ? (perBar.length <= 16 ? "all" : "wide") : undefined}
      >
        {perBar.map(({ p, word }, i) => (
          <i
            key={i}
            data-start={p.sectionStart && i > 0 ? "true" : undefined}
            data-grade={result.grades[i]}
            data-word={word ?? undefined}
            title={`${p.sectionLabel}, bar ${p.chordIdx + 1}: ${p.symbol}${word ? `, ${word.toLowerCase()}` : ""}`}
          >
            {perBar.length <= 32 && <span>{prettyChordSymbol(p.symbol)}</span>}
          </i>
        ))}
      </div>
      <ul className="as-strip-key" aria-hidden>
        {(["perfect", "great", "good", "miss"] as const).map((g) => (
          <li key={g}>
            <i data-grade={g} />
            {g[0].toUpperCase() + g.slice(1)}
          </li>
        ))}
      </ul>
    </section>
  );
}
