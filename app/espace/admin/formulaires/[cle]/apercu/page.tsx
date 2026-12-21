import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { lireFormulaire } from "@/lib/formulaires-serveur";
import { pourOpticien } from "@/lib/formulaires";
import { estCleTache, tacheReglee } from "@/lib/formulaire-taches";
import { OPERATIONS, liste, reponsesDepuis } from "@/lib/inscription";
import { operationsDuSavoir } from "@/lib/garde-mission";
import { decisionsDuMagasin, tachesPourDossier, tachesPourMagasin } from "@/lib/tache-confier";
import { QUESTIONS_TACHES } from "@/lib/tache-questions";
import { maintenantParis } from "@/lib/tache-lancement";
import { etatsDesParcours } from "@/lib/tache-serveur";
import type { DonneesConfier } from "@/app/espace/confier/FormulaireConfier";
import { ApercuConfier } from "../../ApercuConfier";
import "@/app/espace/confier/confier.css";

/** Listes du magasin pour le périmètre : ses réponses seulement, sans les marqueurs « À compléter » ou « Aucune ». */
const propres = (v: unknown) => liste(v as string | string[] | undefined).filter((x) => !/^(à compléter|aucune?( en direct)?|je ne sais pas)$/i.test(x));

/**
 * « Voir comme l'opticien » (Former Miya › Formulaires › Dossier existant ou Tâche du magasin) : le vrai écran
 * « Confier une tâche », avec le brouillon de la créatrice (ou la version publiée), sans ses consignes pour Miya.
 * Réservé à la créatrice ; les tâches, réglages et autorisations sont ceux de son propre magasin, le dossier est
 * fictif. Rien n'y est enregistré ni envoyé.
 */
export default async function ApercuTache({ params, searchParams }: { params: Promise<{ cle: string }>; searchParams: Promise<{ version?: string }> }) {
  const { cle } = await params;
  const { version } = await searchParams;
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  // L'inscription et Nouvelle vente ont leur propre aperçu (/bienvenue/apercu, /espace/vente/apercu)
  if (!estCleTache(cle)) notFound();
  const publiee = version === "publie";
  const [lecture, { data: mag }, { etats, titres, autres }] = await Promise.all([
    lireFormulaire(cle),
    supabase.from("magasins").select("parametres, autonomie").eq("owner_id", user.id).maybeSingle(),
    etatsDesParcours(user.id),
  ]);
  const reglages = publiee ? lecture.etat.publie : lecture.etat.brouillon;
  const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
  const rep = reponsesDepuis(parametres).reponses;
  const dossier = cle === "dossier_existant";
  const groupes = dossier ? tachesPourDossier(etats, titres, { etape: "pec_a_faire", pec: null }) : tachesPourMagasin(etats, titres, autres);
  const donnees: DonneesConfier = {
    genre: dossier ? "dossier" : "magasin",
    ...(dossier ? {
      dossier: { id: "apercu", titre: "Client exemple", detail: "Lunettes · dossier fictif de l’aperçu" },
      // Seulement les réglages qui répondent à une question du répertoire, comme l'écran de l'opticien
      contexte: { vente: null, pecs: [], dossier: {},
        magasin: Object.fromEntries(QUESTIONS_TACHES.flatMap((qn) => (qn.reglage && rep[qn.reglage] !== undefined ? [[qn.reglage, rep[qn.reglage]]] : []))) },
    } : {
      listes: { plateformes: propres(rep.plateformes), mutuelles: propres(rep.mutuelles), fournisseurs: [...new Set([...propres(rep.verriers), ...propres(rep["stock.fournisseurs"])])] },
      programmees: [],
    }),
    groupes: groupes.map((g) => ({ ...g, taches: g.taches.map((t) => {
      const o = operationsDuSavoir({ id: t.id });
      return { ...t, operations: [...(o.principale ? [o.principale] : []), ...o.autres] };
    }) })),
    decisions: decisionsDuMagasin(parametres, (mag?.autonomie as string | null) ?? null),
    toutes: OPERATIONS.map((o) => o.id),
    aujourdhui: maintenantParis().date,
    logiciel: typeof parametres?.logiciel === "string" ? parametres.logiciel : "",
    formulaire: tacheReglee(cle, pourOpticien(reglages)),
  };
  return (
    <div className="page page-formulaire conf-page">
      <Link href={`/espace/admin/formulaires/${cle}`} className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Formulaires</Link>
      <header className="page-tete"><div>
        <h1>{dossier ? "Confier une tâche sur ce dossier" : "Tâche du magasin"}</h1>
        <p className="page-sous">Aperçu {publiee ? "de la version publiée" : "avec votre brouillon"}, tel que l’opticien le verra{dossier ? ", sur un dossier fictif" : ""}. Rien n’est enregistré ni envoyé depuis cette page.</p>
      </div></header>
      {lecture.probleme && <p className="warn" role="alert">{lecture.probleme}</p>}
      <ApercuConfier d={donnees} />
    </div>
  );
}
