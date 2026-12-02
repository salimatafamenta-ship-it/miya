import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EnTeteSite, PiedSite } from "@/components/site/Cadre";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Désinscription — Miya", robots: { index: false } };

const JETON = /^[0-9a-f-]{36}$/i;

async function seDesinscrire(form: FormData) {
  "use server";
  const j = String(form.get("j") ?? "");
  if (JETON.test(j)) {
    await createAdminClient().from("prospects")
      .update({ statut: "desinscrit", desinscrit_le: new Date().toISOString(), consentement: false, updated_at: new Date().toISOString() })
      .eq("jeton", j);
  }
  redirect("/desinscription?fait=1");
}

/** Lien présent dans chaque email : un clic de confirmation (pas de désinscription au simple chargement). */
export default async function Desinscription({ searchParams }: { searchParams: Promise<{ j?: string; fait?: string }> }) {
  const { j = "", fait } = await searchParams;
  return (
    <div className="site">
      <EnTeteSite />
      <main className="site-section site-texte">
        {fait ? (
          <><h1>C'est fait</h1><p>Vous ne recevrez plus d'emails de Miya.</p></>
        ) : JETON.test(j) ? (
          <form action={seDesinscrire} className="stack">
            <h1>Ne plus recevoir d'emails de Miya</h1>
            <input type="hidden" name="j" value={j} />
            <div><button>Me désinscrire</button></div>
          </form>
        ) : (
          <><h1>Lien incomplet</h1><p>Utilisez le lien de désinscription présent en bas de l'email reçu.</p></>
        )}
      </main>
      <PiedSite />
    </div>
  );
}
