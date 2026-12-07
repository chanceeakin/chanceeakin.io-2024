"use client";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { getExperiment } from "@/lib/playground/experiments";
import { SynthCanvas } from "@/components/playground/synth/synth-canvas";
import {
  SynthControls,
  SynthReadout,
  SynthTransport,
} from "@/components/playground/synth/synth-controls";
import { SynthKeyboard } from "@/components/playground/synth/synth-keyboard";
import { SynthSequencer } from "@/components/playground/synth/synth-sequencer";
import { useSynth } from "@/components/playground/synth/use-synth";

export const SynthContent = () => {
  const t = useTranslations("Synth");
  const format = useFormatter();
  const synth = useSynth();
  const created = getExperiment("synth")?.created;

  return (
    <div className="mx-auto max-w-6xl px-6 pt-16 pb-16 md:pt-24">
      <Link href="/playground" className="eyebrow mb-6 inline-block hover:text-accent">
        ← {t("back")}
      </Link>
      <h1 className="display text-4xl sm:text-6xl">{t("title")}</h1>
      <p className="mt-6 max-w-2xl text-lg text-ink-soft">{t("intro")}</p>
      {created ? (
        <p className="mt-3 text-base text-muted">
          <time dateTime={created}>
            {t("createdOn", {
              date: format.dateTime(new Date(`${created}-01T00:00:00Z`), {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              }),
            })}
          </time>
        </p>
      ) : null}

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <div>
            <SynthCanvas
              canvasRef={synth.canvasRef}
              status={synth.status}
              onStart={() => void synth.start()}
            />
            <p className="mt-3 text-base text-muted">{t("hint")}</p>
          </div>
          <SynthSequencer synth={synth} />
          <SynthKeyboard synth={synth} />
        </div>
        <div className="flex flex-col gap-6">
          <SynthTransport synth={synth} />
          <SynthReadout synth={synth} />
        </div>
      </div>

      <div className="mt-12">
        <SynthControls synth={synth} />
      </div>

      <div className="mt-12 grid max-w-3xl gap-4 text-lg text-ink-soft">
        <p>{t("howItWorks")}</p>
        <p>{t("sequencerNote")}</p>
        <p>{t("whyWasm")}</p>
      </div>
    </div>
  );
};
