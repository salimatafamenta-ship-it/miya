import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { IconeMetier } from "@/components/IconeMetier";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { getAgent } from "@/lib/agents/definitions";
import { FormAgent } from "@/components/FormAgent";

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const agent = getAgent(id);
  if (!agent) notFound();

  let factures: { id: string; libelle: string }[] = [];
  if (agent.champs.some((c) => c.type === "facture")) {
    const { supabase } = await requireUser();
    const { data } = await supabase.from("factures")
      .select("id, numero, client_nom, montant_ttc, montant_paye")
      .in("statut", ["emise", "payee_partiel", "en_retard"]).order("date_emission");
    factures = (data ?? []).map((f) => ({
      id: f.id, libelle: `${f.numero} — ${f.client_nom} — reste ${(f.montant_ttc - f.montant_paye).toFixed(2)} €`,
    }));
  }

  return (
    <div className="page page-formulaire">
      <Link href="/espace/tableau" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Tableau de bord</Link>
      <header className="page-tete">
        <div className="titre-icone">
          <span className="tuile-icone"><IconeMetier nom={agent.icone} /></span>
          <div>
            <h1>{agent.titre}</h1>
            <p className="page-sous">{agent.description}</p>
          </div>
        </div>
      </header>
      <FormAgent agentId={agent.id} factures={factures} />
    </div>
  );
}
