"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { HandLandmarker, HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { EyeIcon, EyeSlashIcon, XIcon } from "@phosphor-icons/react";
import {
  EMPTY_HAND,
  GESTURE_FRAME_EVENT,
  GESTURE_PINCH_EVENT,
  HandGesture,
  HandState,
  GestureFrame,
  PinchEventDetail,
} from "@/lib/gesture-types";

type Landmark = { x: number; y: number; z: number };

function detectGesture(hand: Landmark[]): HandGesture {
  // Each finger is "extended" when its tip is significantly above its PIP
  // joint (in image y-coords where smaller = higher on screen). Threshold is
  // forgiving to account for the user's hand orientation drifting.
  const fingerUp = (tip: number, pip: number) => hand[tip].y < hand[pip].y - 0.03;
  const i = fingerUp(8, 6);
  const m = fingerUp(12, 10);
  const r = fingerUp(16, 14);
  const p = fingerUp(20, 18);
  // Thumb extension: distance from thumb tip (4) to index MCP (5). When the
  // thumb is tucked into a fist it sits ~0.05 away; when extended outward
  // (open hand, thumbs up) it sits 0.13+ away.
  const dt = Math.hypot(hand[4].x - hand[5].x, hand[4].y - hand[5].y);
  const t = dt > 0.11;
  const code =
    (t ? 16 : 0) | (i ? 8 : 0) | (m ? 4 : 0) | (r ? 2 : 0) | (p ? 1 : 0);
  switch (code) {
    case 0b00000: return "fist";
    case 0b11111: return "open";
    case 0b01000: return "index";
    case 0b01100: return "peace";
    case 0b01110: return "three";
    case 0b10000: return "thumb";
    case 0b01001: return "rock";
    case 0b10001: return "hangloose";
  }
  return null;
}

// What the tile's read-out calls each left-hand shape.
const SHAPE_NAME: Record<Exclude<HandGesture, null>, string> = {
  open: "Open",
  fist: "Fist",
  index: "Index",
  peace: "Peace",
  three: "Three",
  thumb: "Thumb",
  rock: "Rock",
  hangloose: "Hang loose",
};

const PINCH_ON = 0.05;
const PINCH_OFF = 0.07;
const SMOOTHING = 0.4;

type SmoothedHand = { x: number; y: number } | null;

const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export type TrackerStatus = "idle" | "loading" | "running" | "error";

export type HandTrackerHandle = {
  start: () => void;
  stop: () => void;
};

// Camera + MediaPipe hand landmarker. Publishes a GestureFrame per video
// frame on window (GESTURE_FRAME_EVENT). It stays mounted across screens so
// the camera survives moving between songs; `visible` only controls the
// preview tile.
const HandTracker = forwardRef<HandTrackerHandle, {
  visible: boolean;
  onStatus?: (status: TrackerStatus, error?: string) => void;
}>(function HandTracker({ visible, onStatus }, ref) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);

  const smoothedLeftRef = useRef<SmoothedHand>(null);
  const smoothedRightRef = useRef<SmoothedHand>(null);
  const pinchLeftRef = useRef(false);
  const pinchRightRef = useRef(false);

  const [status, setStatusState] = useState<TrackerStatus>("idle");
  const [collapsed, setCollapsed] = useState(false);
  // Which hands the tracker sees right now, for the read-out under the
  // preview. Kept as a string key so a frame only re-renders on a change.
  const [seen, setSeen] = useState("--");
  const seenRef = useRef("--");
  const onStatusRef = useRef(onStatus);
  useEffect(() => {
    onStatusRef.current = onStatus;
  }, [onStatus]);
  const setStatus = (next: TrackerStatus, error?: string) => {
    setStatusState(next);
    onStatusRef.current?.(next, error);
  };

  const start = async () => {
    if (landmarkerRef.current) return;
    setStatus("loading");
    try {
      const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm",
      );
      landmarkerRef.current = await HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: 2,
        minHandDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: 640, height: 480 },
        audio: false,
      });
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      setStatus("running");
      loop();
    } catch (e) {
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      setStatus("error", e instanceof Error ? e.message : String(e));
    }
  };

  const stop = () => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const video = videoRef.current;
    if (video?.srcObject) {
      (video.srcObject as MediaStream).getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    }
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    smoothedLeftRef.current = null;
    smoothedRightRef.current = null;
    pinchLeftRef.current = false;
    pinchRightRef.current = false;
    publishFrame({ left: EMPTY_HAND, right: EMPTY_HAND, timestamp: performance.now() });
    seenRef.current = "--";
    setSeen("--");
    setStatus("idle");
  };

  const loop = () => {
    const video = videoRef.current;
    const lm = landmarkerRef.current;
    if (!video || !lm) return;
    if (
      video.currentTime !== lastVideoTimeRef.current &&
      video.readyState >= 2
    ) {
      lastVideoTimeRef.current = video.currentTime;
      // Test seam: tests/e2e-hands.ts supplies landmarks here, so everything
      // after the model (overlay, cursor, shapes, read-out) runs without a
      // real hand in front of a real camera.
      const fake = (window as unknown as { __airsynthHands?: () => HandLandmarkerResult | null }).__airsynthHands;
      const result = fake ? fake() : lm.detectForVideo(video, performance.now());
      if (result) handleFrame(result);
    }
    rafRef.current = requestAnimationFrame(loop);
  };

  const handleFrame = (result: HandLandmarkerResult) => {
    const hands = result.landmarks ?? [];
    const handednesses = result.handedness ?? [];
    drawOverlay(result);

    let left: HandState = EMPTY_HAND;
    let right: HandState = EMPTY_HAND;

    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i];
      const label = handednesses[i]?.[0]?.categoryName ?? "Right";
      // MediaPipe returns anatomical handedness directly — "Right" = the
      // user's right hand, regardless of where it appears in the frame.
      const handKey: "left" | "right" = label === "Right" ? "right" : "left";

      const thumb = hand[4];
      const index = hand[8];
      const dist = Math.hypot(thumb.x - index.x, thumb.y - index.y);
      // Publish the index fingertip as the cursor — radial reels use
      // "point at the slice" as the selection gesture.
      const rawX = index.x;
      const rawY = index.y;

      // Mirror X for selfie-view.
      const targetX = (1 - rawX) * window.innerWidth;
      const targetY = rawY * window.innerHeight;

      const smoothedRef =
        handKey === "left" ? smoothedLeftRef : smoothedRightRef;
      const prev = smoothedRef.current;
      const sx = prev ? prev.x + (targetX - prev.x) * (1 - SMOOTHING) : targetX;
      const sy = prev ? prev.y + (targetY - prev.y) * (1 - SMOOTHING) : targetY;
      smoothedRef.current = { x: sx, y: sy };

      const pinchPrevRef = handKey === "left" ? pinchLeftRef : pinchRightRef;
      let nextPinch = pinchPrevRef.current;
      if (!nextPinch && dist < PINCH_ON) nextPinch = true;
      else if (nextPinch && dist > PINCH_OFF) nextPinch = false;

      const justPinched = !pinchPrevRef.current && nextPinch;
      pinchPrevRef.current = nextPinch;

      const state: HandState = {
        present: true,
        x: sx,
        y: sy,
        pinch: nextPinch,
        pinchDistance: dist,
        gesture: detectGesture(hand),
      };
      if (handKey === "left") left = state;
      else right = state;

      if (justPinched) {
        const detail: PinchEventDetail = { hand: handKey, x: sx, y: sy };
        window.dispatchEvent(new CustomEvent(GESTURE_PINCH_EVENT, { detail }));
      }
    }

    // If a hand disappeared this frame, clear its smoothing/pinch state.
    if (!left.present && smoothedLeftRef.current) {
      smoothedLeftRef.current = null;
      pinchLeftRef.current = false;
    }
    if (!right.present && smoothedRightRef.current) {
      smoothedRightRef.current = null;
      pinchRightRef.current = false;
    }

    const key = `${left.present ? left.gesture ?? "?" : "-"}${right.present ? "R" : "-"}`;
    if (key !== seenRef.current) {
      seenRef.current = key;
      setSeen(key);
    }

    publishFrame({ left, right, timestamp: performance.now() });
  };

  const publishFrame = (frame: GestureFrame) => {
    window.dispatchEvent(new CustomEvent(GESTURE_FRAME_EVENT, { detail: frame }));
  };

  const drawOverlay = (result: HandLandmarkerResult) => {
    const canvas = overlayRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
    if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const w = canvas.width;
    const h = canvas.height;

    const handednesses = result.handedness ?? [];
    const lm = result.landmarks ?? [];
    for (let i = 0; i < lm.length; i++) {
      const hand = lm[i];
      const label = handednesses[i]?.[0]?.categoryName ?? "Right";
      const isLeftHand = label === "Left";
      const lineColor = isLeftHand ? "rgba(250, 250, 248, 0.8)" : "rgba(255, 106, 61, 0.95)";
      const tipColor = isLeftHand ? "#fafaf8" : "#ff6a3d";

      ctx.lineWidth = 2.5;
      ctx.strokeStyle = lineColor;
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(hand[a].x * w, hand[a].y * h);
        ctx.lineTo(hand[b].x * w, hand[b].y * h);
      }
      ctx.stroke();
      for (let j = 0; j < hand.length; j++) {
        ctx.fillStyle = j === 8 ? "#ffffff" : tipColor;
        ctx.beginPath();
        ctx.arc(hand[j].x * w, hand[j].y * h, j === 8 ? 7 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  useImperativeHandle(ref, () => ({ start: () => void start(), stop }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => stop(), []);

  const rightSeen = seen.endsWith("R");
  const leftKey = seen.slice(0, -1);
  const leftSeen = leftKey !== "-";
  const leftShape = leftSeen && leftKey !== "?" ? SHAPE_NAME[leftKey as Exclude<HandGesture, null>] : null;
  const readout = !leftSeen && !rightSeen
    ? "No hands in view"
    : `${leftSeen ? `Left hand${leftShape ? `, ${leftShape.toLowerCase()}` : ""}` : "No left hand"}. ${rightSeen ? "Right hand pointing" : "No right hand"}.`;

  return (
    <div className="as-tracker" data-status={status} data-visible={visible ? "true" : undefined} data-collapsed={collapsed ? "true" : undefined}>
      <div className="as-tracker-video">
        <video ref={videoRef} playsInline muted autoPlay />
        <canvas ref={overlayRef} />
      </div>
      <div className="as-tracker-bar">
        <button type="button" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? "Show camera preview" : "Hide camera preview"}>
          {collapsed ? <EyeIcon size={16} /> : <EyeSlashIcon size={16} />}
        </button>
        {/* L and R light up while that hand is tracked; the left one names
            the shape it reads, so a shape that does nothing is explained. */}
        <p className="as-tracker-read" role="status" aria-label={readout}>
          <b data-hand="left" data-on={leftSeen ? "true" : undefined} aria-hidden>L</b>
          <span aria-hidden>{leftSeen ? leftShape ?? "No shape" : ""}</span>
          <b data-hand="right" data-on={rightSeen ? "true" : undefined} aria-hidden>R</b>
        </p>
        <button type="button" onClick={stop} aria-label="Turn camera off">
          <XIcon size={16} />
        </button>
      </div>
    </div>
  );
});

export default HandTracker;
