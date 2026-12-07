"use client";
import { useTranslations } from "next-intl";
import { KEY_COUNT, KEY_ROOT, KEYMAP } from "@/lib/playground/synth/params";
import { noteName } from "./notes";
import type { SynthApi } from "./use-synth";

type Props = { synth: SynthApi };

const BLACK = new Set([1, 3, 6, 8, 10]);
const LETTER: Record<number, string> = Object.fromEntries(
  Object.entries(KEYMAP).map(([k, n]) => [n, k.toUpperCase()]),
);

const KEYS = Array.from({ length: KEY_COUNT }, (_, i) => KEY_ROOT + i);
const WHITES = KEYS.filter((n) => !BLACK.has(n % 12));

export const SynthKeyboard = ({ synth }: Props) => {
  const t = useTranslations("Synth");
  const keyProps = (note: number) => ({
    type: "button" as const,
    "aria-label": noteName(note),
    "aria-pressed": synth.held.has(note),
    onPointerDown: (ev: React.PointerEvent<HTMLButtonElement>) => {
      // Touch captures the pointer to the first key; let it go so sliding a
      // finger across the keys plays each one.
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      }
      synth.noteOn(note);
    },
    onPointerUp: () => synth.noteOff(note),
    onPointerLeave: () => synth.noteOff(note),
    onPointerCancel: () => synth.noteOff(note),
    // Sliding a finger or a held mouse onto a key plays it, like a glissando.
    onPointerEnter: (ev: React.PointerEvent<HTMLButtonElement>) => {
      if (ev.buttons & 1) synth.noteOn(note);
    },
    // Keyboard users: Enter or Space plays a short note.
    onKeyDown: (ev: React.KeyboardEvent<HTMLButtonElement>) => {
      if ((ev.key === "Enter" || ev.key === " ") && !ev.repeat) {
        ev.preventDefault();
        synth.noteOn(note);
      }
    },
    onKeyUp: (ev: React.KeyboardEvent<HTMLButtonElement>) => {
      if (ev.key === "Enter" || ev.key === " ") synth.noteOff(note);
    },
  });

  return (
    <section aria-labelledby="synth-keys">
      <h2 id="synth-keys" className="eyebrow mb-3">
        {t("keyboard")}
      </h2>
      <div className="relative flex h-40 touch-none select-none">
        {WHITES.map((note) => (
          <button
            key={note}
            {...keyProps(note)}
            className={`flex flex-1 items-end justify-center rounded-b-sm border border-line-strong pb-2 text-sm transition-colors ${
              synth.held.has(note) ? "bg-mustard text-on-mustard" : "bg-paper text-muted hover:bg-paper-deep"
            }`}
          >
            <span className="hidden sm:inline">{LETTER[note - KEY_ROOT]}</span>
          </button>
        ))}
        {KEYS.filter((n) => BLACK.has(n % 12)).map((note) => {
          // Sits on the line between the white key below it and the next.
          const left = WHITES.filter((w) => w < note).length / WHITES.length;
          return (
            <button
              key={note}
              {...keyProps(note)}
              style={{ left: `${left * 100}%`, width: `${60 / WHITES.length}%` }}
              className={`absolute top-0 z-10 flex h-[60%] -translate-x-1/2 items-end justify-center rounded-b-sm pb-1 text-xs transition-colors ${
                synth.held.has(note) ? "bg-mustard text-on-mustard" : "bg-ink text-paper hover:bg-ink-soft"
              }`}
            >
              <span className="hidden sm:inline">{LETTER[note - KEY_ROOT]}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-base text-muted">{t("keyboardHint")}</p>
    </section>
  );
};
