"use server";

import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

export type EtatRappel = { ok?: boolean; erreur?: string };

const Rappel = z.object({
  nom: z.string().trim().min(2, "Indiquez votre nom.").max(120),
  magasin: z.string().trim().min(2, "Indiquez le nom de votre magasin.").max(160),
  email: z.string().trim().toLowerCase().email("Email invalide.").max(200),
  telephone: z.string().trim().min(6, "Indiquez un téléphone pour qu'on vous rappelle.").max(30),
  ville: z.string().trim().max(120).default(""),
  logiciel: z.string().trim().max(120).default(""),
  message: z.string().trim().max(2000).default(""),
});

/** Formulaire « Être rappelé » du site : le prospect arrive dans Admin › Marketing. */
export async function demanderRappel(_: EtatRappel, form: FormData): Promise<EtatRappel> {
  // Piège à robots : champ invisible pour un humain
  if (String(form.get("site_web") ?? "")) return { ok: true };
  const champ = (k: string) => String(form.get(k) ?? "");
  const r = Rappel.safeParse({
    nom: champ("nom"), magasin: champ("magasin"), email: champ("email"), telephone: champ("telephone"),
    ville: champ("ville"), logiciel: champ("logiciel"), message: champ("message"),
  });
  if (!r.success) return { erreur: r.error.issues[0]?.message ?? "Formulaire incomplet." };

  let utm: Record<string, string> = {};
  try {
    const brut = JSON.parse(champ("utm") || "{}") as Record<string, unknown>;
    utm = Object.fromEntries(Object.entries(brut).slice(0, 10).map(([k, v]) => [k.slice(0, 40), String(v).slice(0, 200)]));
  } catch { /* provenance illisible : ignorée */ }

  const db = createAdminClient();
  const p = r.data;
  const consentement = form.get("consentement") === "on";
  const { data: existant } = await db.from("prospects").select("id, notes, statut").eq("email", p.email).maybeSingle(); // emails toujours enregistrés en minuscules
  const note = `${new Date().toLocaleDateString("fr-FR")} — demande de rappel via le site${p.message ? ` : ${p.message}` : ""}`;
  const { error } = existant
    ? await db.from("prospects").update({
        nom: p.nom, magasin: p.magasin, telephone: p.telephone, ville: p.ville, logiciel: p.logiciel, message: p.message,
        consentement, notes: [existant.notes, note].filter(Boolean).join("\n"),
        // Un prospect qui redemande à être rappelé revient dans les nouveaux (sauf s'il est déjà client)
        statut: ["client", "essai"].includes(existant.statut) ? existant.statut : "nouveau",
        desinscrit_le: null, updated_at: new Date().toISOString(),
      }).eq("id", existant.id)
    : await db.from("prospects").insert({ ...p, source: "site", consentement, utm, notes: note });
  if (error) {
    console.error("demanderRappel", error);
    return { erreur: "Envoi impossible pour le moment. Réessayez dans un instant." };
  }
  return { ok: true };
}
