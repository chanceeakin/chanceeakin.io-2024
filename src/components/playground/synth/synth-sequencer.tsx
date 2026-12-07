"use client";
import { useTranslations } from "next-intl";
import { ROWS, STEPS, rowNotes } from "@/lib/playground/synth/params";
import { noteName } from "./notes";
import type { SynthApi } from "./use-synth";

type Props = { synth: SynthApi };

const ROW_ORDER = Array.from({ length: ROWS }, (_, i) => ROWS - 1 - i); // high to low

export const SynthSequencer = ({ synth }: Props) => {
  const t = useTranslations("Synth");
  const notes = rowNotes(synth.scale);
  return (
    <section aria-labelledby="synth-seq">
      <h2 id="synth-seq" className="eyebrow mb-3">
        {t("sequencer")}
      </h2>
      <div className="overflow-x-auto pb-2">
        <div
          className="grid min-w-[31rem] gap-1"
          style={{ gridTemplateColumns: `2.75rem repeat(${STEPS}, minmax(0, 1fr))` }}
        >
          {ROW_ORDER.map((row) => (
            <div key={row} className="contents">
              <span className="flex items-center text-sm text-muted tabular-nums">
                {noteName(notes[row])}
              </span>
              {Array.from({ length: STEPS }, (_, s) => {
                const on = (synth.pattern[s] & (1 << row)) !== 0;
                const now = s === synth.step;
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    aria-label={t("cell", { step: s + 1, note: noteName(notes[row]) })}
                    onClick={() => synth.toggleCell(s, row)}
                    className={`aspect-square min-h-6 rounded-sm border transition-colors ${
                      on
                        ? now
                          ? "border-mustard bg-mustard"
                          : "border-accent bg-accent"
                        : now
                          ? "border-mustard bg-mustard/25"
                          : s % 4 === 0
                            ? "border-line-strong bg-paper-deep hover:bg-line"
                            : "border-line bg-paper hover:bg-paper-deep"
                    }`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="mt-2 text-base text-muted">{t("sequencerHint")}</p>
    </section>
  );
};
