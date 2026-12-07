import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SynthContent } from "@/components/content/synth";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Synth");
  return { title: t("title"), description: t("intro") };
}

export default function Synth() {
  return (
    <div className="page-enter">
      <SynthContent />
    </div>
  );
}
