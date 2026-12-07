// Parameter ids must match the P_* constants in rust/synth/src/lib.rs.
export const PARAM_IDS = {
  waveA: 0,
  waveB: 1,
  detune: 2,
  mix: 3,
  cutoff: 4,
  resonance: 5,
  envAmount: 6,
  attack: 7,
  decay: 8,
  sustain: 9,
  release: 10,
  delayMix: 11,
  delayTime: 12,
  delayFeedback: 13,
  tempo: 14,
  volume: 15,
  gate: 16,
  filterDecay: 17,
} as const;

export type ParamKey = keyof typeof PARAM_IDS;
export type Params = Record<ParamKey, number>;

export const WAVES = ["saw", "square", "triangle", "sine"] as const;

export const STEPS = 16;
export const ROWS = 8;

export type Slider = {
  key: ParamKey;
  min: number;
  max: number;
  step: number;
  // Sliders over a wide range (cutoff, times) move on a log scale.
  log?: boolean;
  unit?: "hz" | "s" | "ms" | "pct" | "bpm" | "oct" | "cents";
};

export const GROUPS: { key: "osc" | "filter" | "amp" | "fx"; sliders: Slider[] }[] = [
  {
    key: "osc",
    sliders: [
      { key: "detune", min: 0, max: 50, step: 1, unit: "cents" },
      { key: "mix", min: 0, max: 1, step: 0.01, unit: "pct" },
    ],
  },
  {
    key: "filter",
    sliders: [
      { key: "cutoff", min: 60, max: 12000, step: 1, log: true, unit: "hz" },
      { key: "resonance", min: 0, max: 0.98, step: 0.01, unit: "pct" },
      { key: "envAmount", min: 0, max: 6, step: 0.1, unit: "oct" },
      { key: "filterDecay", min: 0.02, max: 2, step: 0.01, log: true, unit: "s" },
    ],
  },
  {
    key: "amp",
    sliders: [
      { key: "attack", min: 0.001, max: 2, step: 0.001, log: true, unit: "s" },
      { key: "decay", min: 0.01, max: 2, step: 0.01, log: true, unit: "s" },
      { key: "sustain", min: 0, max: 1, step: 0.01, unit: "pct" },
      { key: "release", min: 0.01, max: 4, step: 0.01, log: true, unit: "s" },
    ],
  },
  {
    key: "fx",
    sliders: [
      { key: "delayMix", min: 0, max: 1, step: 0.01, unit: "pct" },
      { key: "delayTime", min: 0.05, max: 1, step: 0.005, unit: "ms" },
      { key: "delayFeedback", min: 0, max: 0.9, step: 0.01, unit: "pct" },
      { key: "volume", min: 0, max: 1, step: 0.01, unit: "pct" },
    ],
  },
];

export const TEMPO: Slider = { key: "tempo", min: 60, max: 180, step: 1, unit: "bpm" };
export const GATE: Slider = { key: "gate", min: 0.1, max: 1, step: 0.01, unit: "pct" };

export const formatValue = (s: Slider, v: number) => {
  switch (s.unit) {
    case "hz":
      return v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`;
    case "s":
      return v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`;
    case "ms":
      return `${Math.round(v * 1000)} ms`;
    case "pct":
      return `${Math.round(v * 100)}%`;
    case "bpm":
      return `${Math.round(v)} BPM`;
    case "oct":
      return `${v.toFixed(1)} oct`;
    case "cents":
      return `${Math.round(v)} ¢`;
    default:
      return String(v);
  }
};

// Range inputs run 0..1 for log sliders and map to the value here.
export const toSlider = (s: Slider, v: number) =>
  s.log ? Math.log(v / s.min) / Math.log(s.max / s.min) : v;
export const fromSlider = (s: Slider, x: number) =>
  s.log ? s.min * Math.pow(s.max / s.min, x) : x;

// Scales for the sequencer rows, as semitones above the root. Eight rows, low
// to high, run past the octave where the scale is short.
export const SCALES = {
  minorPentatonic: [0, 3, 5, 7, 10, 12, 15, 17],
  majorPentatonic: [0, 2, 4, 7, 9, 12, 14, 16],
  dorian: [0, 2, 3, 5, 7, 9, 10, 12],
  major: [0, 2, 4, 5, 7, 9, 11, 12],
} as const;
export type ScaleKey = keyof typeof SCALES;

export const ROOT = 57; // A3

export const rowNotes = (scale: ScaleKey) => SCALES[scale].map((s) => ROOT + s);

export type Preset = {
  key: "pluck" | "bass" | "pad" | "bell";
  params: Params;
  pattern: number[]; // one row bitmask per step
  scale: ScaleKey;
};

const base: Params = {
  waveA: 0,
  waveB: 1,
  detune: 7,
  mix: 0.35,
  cutoff: 900,
  resonance: 0.55,
  envAmount: 3,
  attack: 0.005,
  decay: 0.25,
  sustain: 0.5,
  release: 0.3,
  delayMix: 0.25,
  delayTime: 0.375,
  delayFeedback: 0.4,
  tempo: 112,
  volume: 0.7,
  gate: 0.5,
  filterDecay: 0.22,
};

// Patterns are written as row numbers per step (0 is the lowest row) and
// packed into bitmasks.
const pack = (steps: (number[] | null)[]) =>
  steps.map((rows) => (rows ?? []).reduce((m, r) => m | (1 << r), 0));

export const PRESETS: Preset[] = [
  {
    key: "pluck",
    scale: "minorPentatonic",
    params: base,
    pattern: pack([
      [0, 4], null, [3], [5], null, [4], [2], null,
      [0, 4], null, [6], [5], [4], null, [7], [3],
    ]),
  },
  {
    key: "bass",
    scale: "dorian",
    params: {
      ...base,
      waveA: 1,
      waveB: 0,
      detune: 3,
      mix: 0.5,
      cutoff: 220,
      resonance: 0.75,
      envAmount: 4.2,
      decay: 0.18,
      sustain: 0.2,
      release: 0.08,
      delayMix: 0.12,
      delayFeedback: 0.25,
      tempo: 124,
      gate: 0.35,
      filterDecay: 0.16,
    },
    pattern: pack([
      [0], [0], null, [0], [3], null, [0], [4],
      [0], null, [0], [5], null, [4], [3], [1],
    ]),
  },
  {
    key: "pad",
    scale: "major",
    params: {
      ...base,
      waveA: 0,
      waveB: 0,
      detune: 18,
      mix: 0.5,
      cutoff: 1400,
      resonance: 0.2,
      envAmount: 1.2,
      attack: 0.6,
      decay: 1.2,
      sustain: 0.75,
      release: 1.8,
      delayMix: 0.4,
      delayTime: 0.5,
      delayFeedback: 0.55,
      tempo: 76,
      gate: 1,
      filterDecay: 1.4,
    },
    pattern: pack([
      [0, 2, 4], null, null, null, null, null, null, null,
      [1, 3, 5], null, null, null, [2, 4, 7], null, null, null,
    ]),
  },
  {
    key: "bell",
    scale: "majorPentatonic",
    params: {
      ...base,
      waveA: 3,
      waveB: 2,
      detune: 0,
      mix: 0.3,
      cutoff: 5000,
      resonance: 0.1,
      envAmount: 1,
      attack: 0.002,
      decay: 0.8,
      sustain: 0,
      release: 1.2,
      delayMix: 0.45,
      delayTime: 0.32,
      delayFeedback: 0.5,
      tempo: 96,
      gate: 0.3,
      filterDecay: 0.5,
    },
    pattern: pack([
      [7], null, [5], null, [6], [4], null, [2],
      [5], null, [3], null, [4], [1], null, [0],
    ]),
  },
];

// Computer keys for the on-screen keyboard, in semitones above the root:
// the home row is the white keys and the row above it the black keys.
export const KEYMAP: Record<string, number> = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11,
  k: 12, o: 13, l: 14, p: 15, ";": 16,
};

// Lowest note of the on-screen and computer keyboard: middle C.
export const KEY_ROOT = 60;
export const KEY_COUNT = 17; // C4 to E5
