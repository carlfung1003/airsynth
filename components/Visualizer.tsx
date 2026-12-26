"use client";

import { useEffect, useRef } from "react";
import { GESTURE_FRAME_EVENT, GestureFrame } from "@/lib/gesture-types";

type Point = { x: number; y: number };
const TRAIL = 14;

// Short fading trails behind each tracked fingertip, so you can see where
// your hands are being read: accent for the right hand (chords), ink for the
// left (patterns). One canvas, cleared every frame; it draws nothing unless a
// hand is in frame, and nothing at all under reduced motion.
export default function Visualizer() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trailsRef = useRef<{ left: Point[]; right: Point[] }>({ left: [], right: [] });

  useEffect(() => {
    const onFrame = (e: Event) => {
      const f = (e as CustomEvent<GestureFrame>).detail;
      const t = trailsRef.current;
      for (const side of ["left", "right"] as const) {
        const hand = f[side];
        const arr = t[side];
        if (hand.present) {
          arr.push({ x: hand.x, y: hand.y });
          if (arr.length > TRAIL) arr.shift();
        } else if (arr.length) {
          arr.shift();
        }
      }
    };
    window.addEventListener(GESTURE_FRAME_EVENT, onFrame);
    return () => window.removeEventListener(GESTURE_FRAME_EVENT, onFrame);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const colors = { left: "#151715", right: "#b92f0a" };
    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      colors.left = cs.getPropertyValue("--text").trim() || colors.left;
      colors.right = cs.getPropertyValue("--accent").trim() || colors.right;
    };
    readColors();
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", readColors);

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    window.addEventListener("resize", size);

    let raf = 0;
    let dirty = false;
    const tick = () => {
      const t = trailsRef.current;
      const has = t.left.length > 1 || t.right.length > 1;
      if (has || dirty) {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        dirty = has;
        ctx.lineCap = "round";
        for (const side of ["left", "right"] as const) {
          const pts = t[side];
          ctx.strokeStyle = colors[side];
          for (let i = 1; i < pts.length; i++) {
            const k = i / pts.length;
            ctx.globalAlpha = k * (side === "right" ? 0.6 : 0.35);
            ctx.lineWidth = 1 + k * 5;
            ctx.beginPath();
            ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
            ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", size);
      scheme.removeEventListener("change", readColors);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="as-visualizer" />;
}
