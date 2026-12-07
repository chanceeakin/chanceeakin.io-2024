"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createEngine, supported, type Engine } from "@/lib/playground/synth/engine";
import {
  KEY_ROOT,
  KEYMAP,
  PRESETS,
  ROWS,
  STEPS,
  rowNotes,
  type ParamKey,
  type Params,
  type Preset,
  type ScaleKey,
} from "@/lib/playground/synth/params";
import { drawScope } from "@/lib/playground/synth/scope";

export type Status = "idle" | "starting" | "ready" | "error" | "unsupported";

const FIRST = PRESETS[0];

export const useSynth = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const startingRef = useRef<Promise<Engine | null> | null>(null);

  const [status, setStatus] = useState<Status>("idle");
  const [params, setParams] = useState<Params>(FIRST.params);
  const [pattern, setPattern] = useState<number[]>(FIRST.pattern);
  const [scale, setScale] = useState<ScaleKey>(FIRST.scale);
  const [preset, setPreset] = useState<Preset["key"] | null>(FIRST.key);
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState(-1);
  const [voices, setVoices] = useState(0);
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set());
  // Notes down right now. The first note may arrive before audio has started,
  // and its key may be lifted before it has; only sound it if still held.
  const heldRef = useRef(new Set<number>());

  // The latest state, for pushing to an engine that starts later.
  const state = useRef({ params, pattern, scale, playing, step });
  useEffect(() => {
    state.current = { params, pattern, scale, playing, step };
  });

  const ensureEngine = useCallback(async (): Promise<Engine | null> => {
    if (engineRef.current) return engineRef.current;
    if (startingRef.current) return startingRef.current;
    if (!supported()) {
      setStatus("unsupported");
      return null;
    }
    setStatus("starting");
    startingRef.current = createEngine()
      .then((engine) => {
        const s = state.current;
        for (const [k, v] of Object.entries(s.params)) engine.setParam(k as ParamKey, v);
        s.pattern.forEach((mask, i) => engine.setStep(i, mask));
        rowNotes(s.scale).forEach((n, r) => engine.setRowNote(r, n));
        engine.onStep(({ step, voices }) => {
          setStep(step);
          setVoices(voices);
        });
        engineRef.current = engine;
        setStatus("ready");
        return engine;
      })
      .catch(() => {
        setStatus("error");
        return null;
      })
      .finally(() => {
        startingRef.current = null;
      });
    return startingRef.current;
  }, []);

  // Close the audio context when leaving the page.
  useEffect(
    () => () => {
      engineRef.current?.close();
      engineRef.current = null;
    },
    [],
  );

  // Scope: draws whenever the page is visible, from the analyser if sound has
  // started, or a flat line and the pattern's step markers if not.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0;
    let wave: Float32Array<ArrayBuffer> | null = null;
    let spectrum: Uint8Array<ArrayBuffer> | null = null;
    const frame = () => {
      const a = engineRef.current?.analyser;
      if (a) {
        if (!wave || wave.length !== a.fftSize) wave = new Float32Array(a.fftSize);
        if (!spectrum || spectrum.length !== a.frequencyBinCount)
          spectrum = new Uint8Array(a.frequencyBinCount);
        a.getFloatTimeDomainData(wave);
        a.getByteFrequencyData(spectrum);
      }
      const s = state.current;
      drawScope(ctx, {
        wave: a ? wave : null,
        spectrum: a ? spectrum : null,
        pattern: s.pattern,
        step: s.step,
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const updateParam = useCallback((key: ParamKey, value: number) => {
    setParams((p) => ({ ...p, [key]: value }));
    setPreset(null);
    engineRef.current?.setParam(key, value);
  }, []);

  const toggleCell = useCallback((stepIndex: number, row: number) => {
    setPattern((p) => {
      const next = p.slice();
      next[stepIndex] ^= 1 << row;
      engineRef.current?.setStep(stepIndex, next[stepIndex]);
      return next;
    });
  }, []);

  const applyPattern = useCallback((next: number[]) => {
    setPattern(next);
    next.forEach((mask, i) => engineRef.current?.setStep(i, mask));
  }, []);

  const clearPattern = useCallback(() => applyPattern(Array(STEPS).fill(0)), [applyPattern]);

  // A sparse random melody: about half the steps, one note each, with an
  // occasional fifth or octave on top, and a root on the first beat.
  const randomizePattern = useCallback(() => {
    const next = Array.from({ length: STEPS }, (_, i) => {
      if (i === 0) return 1;
      if (Math.random() < 0.45) return 0;
      const row = Math.floor(Math.random() * (ROWS - 3));
      const extra = Math.random() < 0.2 ? 1 << Math.min(ROWS - 1, row + 3) : 0;
      return (1 << row) | extra;
    });
    applyPattern(next);
  }, [applyPattern]);

  const changeScale = useCallback((next: ScaleKey) => {
    setScale(next);
    rowNotes(next).forEach((n, r) => engineRef.current?.setRowNote(r, n));
  }, []);

  const loadPreset = useCallback(
    (p: Preset) => {
      setParams(p.params);
      setPreset(p.key);
      changeScale(p.scale);
      applyPattern(p.pattern);
      const engine = engineRef.current;
      if (engine) for (const [k, v] of Object.entries(p.params)) engine.setParam(k as ParamKey, v);
    },
    [applyPattern, changeScale],
  );

  const togglePlaying = useCallback(async () => {
    const engine = await ensureEngine();
    if (!engine) return;
    const on = !state.current.playing;
    engine.setPlaying(on);
    setPlaying(on);
    if (!on) setStep(-1);
  }, [ensureEngine]);

  const noteOn = useCallback(
    async (note: number) => {
      heldRef.current.add(note);
      setHeld(new Set(heldRef.current));
      const engine = await ensureEngine();
      if (heldRef.current.has(note)) engine?.noteOn(note);
    },
    [ensureEngine],
  );

  const noteOff = useCallback((note: number) => {
    if (!heldRef.current.delete(note)) return;
    setHeld(new Set(heldRef.current));
    engineRef.current?.noteOff(note);
  }, []);

  // Computer keyboard: A-row white keys, Q-row black keys. Ignored while a
  // form control has focus, so typing in a select or nudging a slider never
  // plays notes.
  useEffect(() => {
    const isField = (t: EventTarget | null) =>
      t instanceof HTMLElement && t.closest("input, select, textarea, [contenteditable]");
    const down = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.repeat || isField(ev.target)) return;
      const k = ev.key.toLowerCase();
      if (k in KEYMAP) {
        ev.preventDefault();
        noteOn(KEY_ROOT + KEYMAP[k]);
      }
    };
    const up = (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      if (k in KEYMAP) noteOff(KEY_ROOT + KEYMAP[k]);
    };
    // Lifting a key while the tab is in the background never sends keyup.
    const blur = () => {
      for (const n of Object.values(KEYMAP)) noteOff(KEY_ROOT + n);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [noteOn, noteOff]);

  return {
    canvasRef,
    status,
    start: ensureEngine,
    params,
    updateParam,
    pattern,
    toggleCell,
    clearPattern,
    randomizePattern,
    scale,
    changeScale,
    preset,
    loadPreset,
    playing,
    togglePlaying,
    step,
    voices,
    held,
    noteOn,
    noteOff,
  };
};

export type SynthApi = ReturnType<typeof useSynth>;
