"use client";
// Formulaire protégé d'une action qui change la liste « À facturer sur les plateformes » : après un succès, la
// pastille de la barre latérale relit son nombre (lib/signal-a-facturer.ts).
import type { ComponentProps } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { signalerAFacturer } from "@/lib/signal-a-facturer";

export function FormulaireAFacturer({ action, ...reste }: ComponentProps<typeof FormulaireActionProtegee>) {
  return <FormulaireActionProtegee {...reste} action={async (form) => {
    const r = await action(form);
    if (r && r.ok) signalerAFacturer();
    return r;
  }} />;
}
