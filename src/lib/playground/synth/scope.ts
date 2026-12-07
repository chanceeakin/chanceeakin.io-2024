import { STEPS } from "./params";

export const SCOPE_W = 1200;
export const SCOPE_H = 480;

type Frame = {
  wave: Float32Array | null;
  spectrum: Uint8Array | null;
  pattern: number[];
  step: number;
};

type Colors = { line: string; fill: string; mark: string; on: string; now: string };

// Theme colours come from the site's CSS variables; re-read now and then so a
// light/dark switch shows up without a reload.
let colors: Colors | null = null;
let age = 0;
const readColors = (el: HTMLElement): Colors => {
  if (colors && age++ < 30) return colors;
  age = 0;
  const cs = getComputedStyle(el);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  colors = {
    line: v("--accent", "#7e4e2a"),
    fill: v("--moss", "#4f5d2a"),
    mark: v("--line", "#e3d1b4"),
    on: v("--line-strong", "#8f775e"),
    now: v("--mustard", "#d9a521"),
  };
  return colors;
};

const MARK_H = 10;
const MARK_GAP = 6;
const PAD = 24;

export const drawScope = (ctx: CanvasRenderingContext2D, f: Frame) => {
  const { width: w, height: h } = ctx.canvas;
  const c = readColors(ctx.canvas);
  ctx.clearRect(0, 0, w, h);
  const plotH = h - PAD - MARK_H - PAD;
  const mid = PAD + plotH / 2;

  // Spectrum: log-spaced bars behind the wave, 30 Hz to ~16 kHz.
  if (f.spectrum) {
    const bins = f.spectrum.length;
    const bars = 96;
    const bw = w / bars;
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = c.fill;
    for (let i = 0; i < bars; i++) {
      const lo = Math.floor(Math.pow(bins / 1.5, i / bars) * 1.5);
      const hi = Math.max(lo + 1, Math.floor(Math.pow(bins / 1.5, (i + 1) / bars) * 1.5));
      let m = 0;
      for (let j = lo; j < hi && j < bins; j++) m = Math.max(m, f.spectrum[j]);
      const bh = (m / 255) * plotH;
      ctx.fillRect(i * bw + 1, PAD + plotH - bh, bw - 2, bh);
    }
    ctx.globalAlpha = 1;
  }

  // Waveform, triggered on a rising zero crossing so a held note stands still.
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 3;
  ctx.lineJoin = "round";
  ctx.beginPath();
  const wave = f.wave;
  if (wave) {
    const span = Math.floor(wave.length / 2);
    let start = 0;
    for (let i = 1; i < wave.length - span; i++) {
      if (wave[i - 1] < 0 && wave[i] >= 0) {
        start = i;
        break;
      }
    }
    // Quiet passages are scaled up (to a point) so the shape stays readable.
    let peak = 0;
    for (let i = 0; i < span; i++) peak = Math.max(peak, Math.abs(wave[start + i]));
    const gain = ((plotH / 2) * 0.9) / Math.max(peak, 0.25);
    for (let i = 0; i < span; i++) {
      const x = (i / (span - 1)) * w;
      const y = mid - wave[start + i] * gain;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  } else {
    ctx.moveTo(0, mid);
    ctx.lineTo(w, mid);
  }
  ctx.stroke();

  // Sequencer steps along the bottom: filled where the step has notes, the
  // one sounding now in mustard.
  const cell = (w - PAD * 2 - MARK_GAP * (STEPS - 1)) / STEPS;
  const y = h - PAD - MARK_H;
  for (let i = 0; i < STEPS; i++) {
    ctx.fillStyle = i === f.step ? c.now : f.pattern[i] ? c.on : c.mark;
    ctx.fillRect(PAD + i * (cell + MARK_GAP), y, cell, MARK_H);
  }
};
