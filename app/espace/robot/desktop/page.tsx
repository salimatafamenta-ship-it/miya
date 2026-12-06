import Link from "next/link";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { requireUser } from "@/lib/supabase/server";
import { approuverDesktop } from "./actions";

export default async function AutoriserDesktop({ searchParams }: {
  searchParams: Promise<{ preuve?: string; nom?: string; approuve?: string }>
}) {
  const { user, supabase } = await requireUser();
  const { preuve = "", nom = "", approuve } = await searchParams;
  const { data: magasin } = await supabase.from("magasins").select("nom").eq("owner_id", user.id).maybeSingle();
  const valide = /^[0-9a-f]{64}$/.test(preuve) && nom.trim().length > 0 && nom.length <= 60;
  return (
    <main className="page stack">
      <Link href="/espace/robot" className="retour">Robot du magasin</Link>
      <h1>Connecter Miya Desktop</h1>
      {approuve === "1" ? <p role="status">Demande approuvée. La confirmation apparaîtra dans Miya Desktop.</p>
        : valide && magasin ? <section className="carte stack">
          <h2>{nom}</h2>
          <p>Magasin sélectionné : {magasin.nom}</p>
          <p>Repère affiché également dans Miya Desktop : <strong>{preuve.slice(0, 8).toUpperCase()}</strong>.</p>
          <p>Autorisez uniquement une demande que vous venez d’ouvrir sur cet ordinateur. Les missions de ce magasin pourront être prises par ses postes locaux.</p>
          <FormulaireActionProtegee action={approuverDesktop.bind(null, preuve, nom)}
            libelle="Autoriser cet ordinateur" attente="Autorisation…" />
        </section> : <p>Ouvrez « Connecter ce poste » dans Miya Desktop pour démarrer le jumelage.</p>}
    </main>
  );
}
