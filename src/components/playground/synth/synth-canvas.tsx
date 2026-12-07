"use client";
import { useTranslations } from "next-intl";
import { FullscreenFrame } from "@/components/playground/fullscreen-frame";
import { SCOPE_H, SCOPE_W } from "@/lib/playground/synth/scope";
import type { RefObject } from "react";
import type { Status } from "./use-synth";

type Props = {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  status: Status;
  onStart: () => void;
};

export const SynthCanvas = ({ canvasRef, status, onStart }: Props) => {
  const t = useTranslations("Synth");
  return (
    <FullscreenFrame ratio={SCOPE_W / SCOPE_H}>
      <canvas
        ref={canvasRef}
        width={SCOPE_W}
        height={SCOPE_H}
        role="img"
        aria-label={t("canvasLabel")}
        className="aspect-[5/2] w-full rounded-sm border border-line-strong bg-paper-deep"
      />
      {status !== "ready" ? (
        <div
          role={status === "error" || status === "unsupported" ? "alert" : "status"}
          className="absolute inset-0 flex items-center justify-center rounded-sm bg-paper/70 p-6 text-center text-base"
        >
          {status === "idle" ? (
            <button
              type="button"
              onClick={onStart}
              className="min-h-11 rounded-full bg-accent px-6 py-2 text-lg text-paper transition-[filter] hover:brightness-110"
            >
              {t("start")}
            </button>
          ) : status === "starting" ? (
            t("starting")
          ) : status === "unsupported" ? (
            t("unsupported")
          ) : (
            t("loadError")
          )}
        </div>
      ) : null}
    </FullscreenFrame>
  );
};
