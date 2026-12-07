import { PARAM_IDS, type ParamKey } from "./params";

// Owns the AudioContext, the worklet node that runs rust/synth, and an
// analyser the page reads to draw the scope. Must be created from a user
// gesture, since browsers only let a page start sound after one.

export type StepInfo = { step: number; voices: number };

export type Engine = {
  setParam: (key: ParamKey, value: number) => void;
  noteOn: (note: number, velocity?: number) => void;
  noteOff: (note: number) => void;
  setStep: (step: number, mask: number) => void;
  setRowNote: (row: number, note: number) => void;
  setPlaying: (on: boolean) => void;
  analyser: AnalyserNode;
  sampleRate: number;
  onStep: (cb: (info: StepInfo) => void) => void;
  suspend: () => Promise<void>;
  resume: () => Promise<void>;
  close: () => Promise<void>;
};

let bytes: Promise<ArrayBuffer> | null = null;
const fetchBytes = () => {
  bytes ??= fetch("/wasm/synth.wasm")
    .then((r) => {
      if (!r.ok) throw new Error(`synth.wasm: ${r.status}`);
      return r.arrayBuffer();
    })
    .catch((err) => {
      bytes = null;
      throw err;
    });
  return bytes;
};

export const supported = () =>
  typeof window !== "undefined" &&
  typeof AudioWorkletNode !== "undefined" &&
  typeof WebAssembly !== "undefined";

export const createEngine = async (): Promise<Engine> => {
  // Create (and so unlock) the context first, while still inside the gesture.
  const ctx = new AudioContext({ latencyHint: "interactive" });
  try {
    const [buf] = await Promise.all([
      fetchBytes(),
      ctx.audioWorklet.addModule("/worklets/synth-processor.js"),
    ]);
    const node = new AudioWorkletNode(ctx, "rust-synth", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { bytes: buf.slice(0) },
    });
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.75;
    analyser.minDecibels = -90;
    analyser.maxDecibels = -15;
    node.connect(analyser);
    analyser.connect(ctx.destination);
    if (ctx.state !== "running") await ctx.resume();

    const post = (msg: Record<string, unknown>) => node.port.postMessage(msg);
    let stepCb: ((info: StepInfo) => void) | null = null;
    node.port.onmessage = (ev) => {
      if (ev.data?.type === "step") stepCb?.({ step: ev.data.step, voices: ev.data.voices });
    };

    return {
      setParam: (key, value) => post({ type: "param", id: PARAM_IDS[key], value }),
      noteOn: (note, velocity = 0.9) => post({ type: "noteOn", note, velocity }),
      noteOff: (note) => post({ type: "noteOff", note }),
      setStep: (step, mask) => post({ type: "step", step, mask }),
      setRowNote: (row, note) => post({ type: "rowNote", row, note }),
      setPlaying: (on) => post({ type: "playing", on }),
      analyser,
      sampleRate: ctx.sampleRate,
      onStep: (cb) => {
        stepCb = cb;
      },
      suspend: () => ctx.suspend(),
      resume: () => ctx.resume(),
      close: async () => {
        node.port.onmessage = null;
        node.disconnect();
        await ctx.close();
      },
    };
  } catch (err) {
    await ctx.close().catch(() => {});
    throw err;
  }
};
