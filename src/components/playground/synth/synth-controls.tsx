"use client";
import { useTranslations } from "next-intl";
import { button, control, field } from "@/components/playground/neural-net/ui";
import {
  GATE,
  GROUPS,
  PRESETS,
  SCALES,
  TEMPO,
  WAVES,
  formatValue,
  fromSlider,
  toSlider,
  type ScaleKey,
  type Slider,
} from "@/lib/playground/synth/params";
import type { SynthApi } from "./use-synth";

type Props = { synth: SynthApi };

const Range = ({ s, synth, label }: { s: Slider; synth: SynthApi; label: string }) => {
  const value = synth.params[s.key];
  return (
    <label className={field}>
      <span className="flex justify-between gap-3">
        {label}
        <span className="text-muted tabular-nums">{formatValue(s, value)}</span>
      </span>
      <input
        type="range"
        min={s.log ? 0 : s.min}
        max={s.log ? 1 : s.max}
        step={s.log ? 0.001 : s.step}
        value={toSlider(s, value)}
        aria-valuetext={formatValue(s, value)}
        onChange={(e) => synth.updateParam(s.key, fromSlider(s, Number(e.target.value)))}
        className="min-h-11 accent-accent"
      />
    </label>
  );
};

export const SynthTransport = ({ synth }: Props) => {
  const t = useTranslations("Synth");
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="eyebrow mb-2">{t("presets.label")}</legend>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={synth.preset === p.key}
              onClick={() => synth.loadPreset(p)}
              className={
                synth.preset === p.key
                  ? "min-h-11 rounded-full border border-accent bg-accent px-5 py-2 text-base text-paper"
                  : button
              }
            >
              {t(`presets.${p.key}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          aria-pressed={synth.playing}
          onClick={() => synth.togglePlaying()}
          className="min-h-11 min-w-28 rounded-full border border-accent bg-accent px-5 py-2 text-base text-paper transition-[filter] hover:brightness-110"
        >
          {synth.playing ? t("stop") : t("play")}
        </button>
        <button type="button" className={button} onClick={synth.randomizePattern}>
          {t("randomize")}
        </button>
        <button type="button" className={button} onClick={synth.clearPattern}>
          {t("clear")}
        </button>
      </div>
      <Range s={TEMPO} synth={synth} label={t("tempo")} />
      <Range s={GATE} synth={synth} label={t("gate")} />
      <label className={field}>
        {t("scale")}
        <select
          className={control}
          value={synth.scale}
          onChange={(e) => synth.changeScale(e.target.value as ScaleKey)}
        >
          {Object.keys(SCALES).map((k) => (
            <option key={k} value={k}>
              {t(`scales.${k}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
};

export const SynthControls = ({ synth }: Props) => {
  const t = useTranslations("Synth");
  return (
    <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
      {GROUPS.map((g) => (
        <fieldset key={g.key} className="flex flex-col gap-3">
          <legend className="eyebrow mb-2">{t(`groups.${g.key}`)}</legend>
          {g.key === "osc"
            ? (["waveA", "waveB"] as const).map((k) => (
                <label key={k} className={field}>
                  {t(k)}
                  <select
                    className={control}
                    value={synth.params[k]}
                    onChange={(e) => synth.updateParam(k, Number(e.target.value))}
                  >
                    {WAVES.map((w, i) => (
                      <option key={w} value={i}>
                        {t(`waves.${w}`)}
                      </option>
                    ))}
                  </select>
                </label>
              ))
            : null}
          {g.sliders.map((s) => (
            <Range key={s.key} s={s} synth={synth} label={t(`params.${s.key}`)} />
          ))}
        </fieldset>
      ))}
    </div>
  );
};

export const SynthReadout = ({ synth }: Props) => {
  const t = useTranslations("Synth");
  const rows: [string, string][] = [
    [t("voices"), `${synth.voices} / 8`],
    [t("stepLabel"), synth.step >= 0 ? `${synth.step + 1} / 16` : "–"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-4 text-base">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
};
