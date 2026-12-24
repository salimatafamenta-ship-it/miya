import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { ETAPE_LIBELLE } from "@/lib/dossiers";
import { OPERATIONS, reponsesDepuis } from "@/lib/inscription";
import { operationsDuSavoir } from "@/lib/garde-mission";
import { decisionsDuMagasin, tachesPourDossier } from "@/lib/tache-confier";
import { attenteFacturationLunettes } from "@/lib/pec-mixte";
import { QUESTIONS_TACHES, type PecResume } from "@/lib/tache-questions";
import { maintenantParis } from "@/lib/tache-lancement";
import { autresTachesDuCatalogue, etatsDesParcours } from "@/lib/tache-serveur";
import { tacheRegleePubliee } from "@/lib/formulaire-taches-serveur";
import { chercherDossiers, RESULTATS_RECHERCHE } from "../recherche";
import { FormulaireConfier, type DonneesConfier } from "../FormulaireConfier";
import "../confier.css";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const jour = (iso: string) => new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(iso));

/**
 * « Dossier existant » : depuis la fiche, le dossier est déjà choisi ; depuis l'accueil, on le cherche. Puis trois
 * écrans courts : « Quelle tâche ? », « Que manque-t-il ? », « Quand et jusqu'où ? ».
 */
export default async function ConfierDossier({ searchParams }: { searchParams: Promise<{ dossier?: string; q?: string }> }) {
  const { dossier: idDossier, q } = await searchParams;
  const { supabase, user } = await requireUser();

  if (!idDossier || !UUID.test(idDossier)) {
    const { recherche, trouves, erreur } = q !== undefined ? await chercherDossiers(supabase, q) : { recherche: "", trouves: null, erreur: false };
    return (
      <div className="page page-formulaire conf-page">
        <Link href="/espace/tableau#confier" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Tableau de bord</Link>
        <header className="page-tete"><div>
          <h1>Dossier existant</h1>
          <p className="page-sous">Retrouvez le dossier ou la visite, puis dites à Miya ce qu’il faut faire.</p>
        </div></header>
        <section className="carte stack" aria-labelledby="conf-recherche">
          <h2 id="conf-recherche">Quel dossier ?</h2>
          <form action="/espace/confier/dossier" className="confier-recherche conf-recherche" role="search">
            <label className="champ-recherche">
              <Search size={20} strokeWidth={1.75} aria-hidden />
              <input name="q" defaultValue={q ?? ""} placeholder="Nom ou n° de PEC" aria-label="Chercher un dossier : nom du client ou n° de PEC" required minLength={2} />
            </label>
            <button className="secondary">Chercher</button>
          </form>
          {q !== undefined && (erreur ? <p className="error" role="alert">La recherche n&apos;a pas abouti. Réessayez dans un instant.</p>
            : recherche.length < 2 ? <p className="muted">Écrivez au moins deux lettres du nom du client.</p>
            : !trouves?.length ? <p className="muted">Aucun dossier ne correspond à « {recherche} ». Pour un nouveau client, passez par <Link href="/espace/vente">Nouvelle vente</Link>.</p>
            : <ul className="lignes">{trouves.slice(0, RESULTATS_RECHERCHE).map((d) => <li key={d.id}>
              <span className="ligne-texte"><strong>{d.titre}</strong>
                <small>{d.type ?? "Lunettes"}{d.parent_id ? " (sous-dossier)" : ""} · {ETAPE_LIBELLE[d.etape] ?? d.etape} · mis à jour le {jour(d.updated_at)}</small></span>
              <Link href={`/espace/confier/dossier?dossier=${d.id}`} className="btn secondaire petit">Choisir ce dossier <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>
            </li>)}</ul>)}
        </section>
      </div>
    );
  }

  const { data: dossier } = await supabase.from("dossiers").select("id, titre, type, etape, champs, parent_id, attente")
    .eq("id", idDossier).eq("owner_id", user.id).maybeSingle();
  if (!dossier) notFound();
  // La créatrice (rôle posé par le serveur, jamais par l'utilisateur) voit aussi ses tâches non publiées, sur son magasin
  const createur = user.app_metadata?.role === "admin";
  const [{ data: pecs }, { data: mag }, { etats, titres }, formulaire, autres] = await Promise.all([
    supabase.from("prises_en_charge").select("id, organisme, plateforme, numero_pec, statut, motif, created_at")
      .eq("owner_id", user.id).eq("dossier_id", dossier.id).order("created_at", { ascending: false }),
    supabase.from("magasins").select("parametres, autonomie").eq("owner_id", user.id).maybeSingle(),
    etatsDesParcours(user.id),
    // Le formulaire tel que la créatrice l'a publié, sans ses consignes pour Miya
    tacheRegleePubliee("dossier_existant", { pourOpticien: true }),
    autresTachesDuCatalogue(user.id, createur),
  ]);
  const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
  const reglages = reponsesDepuis(parametres).reponses;
  // Seulement les réglages qui répondent à une question du répertoire (rien d'autre du magasin n'est envoyé à l'écran)
  const utiles = Object.fromEntries(QUESTIONS_TACHES.flatMap((qn) => (qn.reglage && reglages[qn.reglage] !== undefined ? [[qn.reglage, reglages[qn.reglage]]] : [])));
  const champs = (dossier.champs ?? {}) as Record<string, unknown>;
  // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : rien n'est conseillé, et la demande
  // est refusée au lancement (creerMissionTache) avec la raison
  const attenteLunettes = dossier.etape !== "attente_document" && !!attenteFacturationLunettes((dossier as { attente?: unknown }).attente);
  const groupes = tachesPourDossier(etats, titres, { etape: dossier.etape, pec: (pecs?.[0]?.statut as string | undefined) ?? null, attenteLunettes }, autres);
  const donnees: DonneesConfier = {
    genre: "dossier",
    dossier: { id: dossier.id, titre: dossier.titre, detail: `${dossier.type ?? "Lunettes"}${dossier.parent_id ? " (sous-dossier)" : ""} · ${ETAPE_LIBELLE[dossier.etape] ?? dossier.etape}` },
    groupes: groupes.map((g) => ({ ...g, taches: g.taches.map((t) => {
      const o = operationsDuSavoir({ id: t.id });
      return { ...t, operations: [...(o.principale ? [o.principale] : []), ...o.autres] };
    }) })),
    contexte: {
      vente: (champs.vente && typeof champs.vente === "object" ? champs.vente : null) as Record<string, unknown> | null,
      pecs: (pecs ?? []) as PecResume[], magasin: utiles,
      dossier: (champs.reponses_taches && typeof champs.reponses_taches === "object" ? champs.reponses_taches : {}) as Record<string, unknown>,
    },
    decisions: decisionsDuMagasin(parametres, (mag?.autonomie as string | null) ?? null),
    toutes: OPERATIONS.map((o) => o.id),
    aujourdhui: maintenantParis().date,
    logiciel: typeof parametres?.logiciel === "string" ? parametres.logiciel : "",
    formulaire,
    recherche: true,
  };
  return (
    <div className="page page-formulaire conf-page">
      <Link href={`/espace/dossiers/${dossier.id}`} className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Fiche du dossier</Link>
      <header className="page-tete"><div>
        <h1>Confier une tâche sur ce dossier</h1>
        <p className="page-sous">{dossier.titre} · choisissez la tâche, complétez ce qui manque, puis dites quand Miya s’en occupe.</p>
      </div></header>
      <FormulaireConfier d={donnees} />
    </div>
  );
}
