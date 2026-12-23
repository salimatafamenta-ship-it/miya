import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { OPERATIONS, liste, reponsesDepuis } from "@/lib/inscription";
import { operationsDuSavoir } from "@/lib/garde-mission";
import { decisionsDuMagasin, tachesPourMagasin } from "@/lib/tache-confier";
import { libellePrevue, lireLancement, maintenantParis, repetitionEnClair } from "@/lib/tache-lancement";
import { etatsDesParcours } from "@/lib/tache-serveur";
import { tacheRegleePubliee } from "@/lib/formulaire-taches-serveur";
import { mutuellesProposees } from "@/lib/mutuelles-proposees-serveur";
import { FormulaireConfier, type DonneesConfier } from "../FormulaireConfier";
import "../confier.css";

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const FREQUENCE: Record<string, string> = { quotidien: "chaque jour", hebdomadaire: "chaque semaine", mensuel: "chaque mois" };
/** Listes du magasin pour le périmètre : ses réponses seulement, sans les marqueurs « À compléter » ou « Aucune ». */
const propres = (v: unknown) => liste(v as string | string[] | undefined).filter((x) => !/^(à compléter|aucune?( en direct)?|je ne sais pas)$/i.test(x));

/**
 * « Tâche du magasin » : une tâche sans client (aucun dossier, aucune vente fictive), en quatre écrans courts :
 * « Mission », « Périmètre », « Planification », « Résultat attendu », avec le récapitulatif de ce que Miya va
 * consulter, modifier et envoyer.
 */
export default async function ConfierMagasin() {
  const { supabase, user } = await requireUser();
  const [{ data: mag }, { data: acces }, { data: plans }, { data: prevues }, { etats, titres, autres }, formulaire, mutuellesListe] = await Promise.all([
    supabase.from("magasins").select("parametres, autonomie").eq("owner_id", user.id).maybeSingle(),
    supabase.from("acces").select("nom, type").eq("owner_id", user.id).order("nom"),
    supabase.from("planifications").select("frequence, heure, jour_semaine, jour_mois, savoir_faire(titre)").eq("owner_id", user.id).eq("actif", true),
    supabase.from("missions").select("titre, donnees").eq("owner_id", user.id).eq("statut", "a_valider").not("donnees->lancement", "is", null).limit(50),
    etatsDesParcours(user.id),
    // Le formulaire tel que la créatrice l'a publié, sans ses consignes pour Miya
    tacheRegleePubliee("tache_magasin", { pourOpticien: true }),
    // Toutes les mutuelles répertoriées (catalogue et magasin), relues à chaque ouverture, pour le filtre « Mutuelle »
    mutuellesProposees(supabase, user.id).catch(() => undefined),
  ]);
  const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
  const rep = reponsesDepuis(parametres).reponses;
  const plateformes = [...new Set([...propres(rep.plateformes), ...(acces ?? []).filter((a) => a.type === "plateforme" || a.type === "portail_mutuelle").map((a) => String(a.nom))])];
  const groupes = tachesPourMagasin(etats, titres, autres);
  // Ce qui est déjà programmé : automatisations du magasin et missions prévues (une recherche n'est jamais programmée deux fois)
  const programmees = [
    ...(plans ?? []).map((p) => ({
      titre: String((p.savoir_faire as unknown as { titre?: string } | null)?.titre ?? "Tâche"),
      quand: `${p.frequence === "hebdomadaire" && p.jour_semaine ? `chaque ${JOURS[p.jour_semaine - 1]}` : p.frequence === "mensuel" && p.jour_mois ? `chaque mois, le ${p.jour_mois}` : FREQUENCE[p.frequence] ?? p.frequence} à ${p.heure} h`,
    })),
    ...(prevues ?? []).flatMap((m) => {
      const l = lireLancement(m.donnees);
      return l && !l.parti_le ? [{ titre: String(m.titre), quand: l.frequence ? `${repetitionEnClair(l)} · ${libellePrevue({ le: l.le })}` : libellePrevue(l) }] : [];
    }),
  ];
  const donnees: DonneesConfier = {
    genre: "magasin",
    groupes: groupes.map((g) => ({ ...g, taches: g.taches.map((t) => {
      const o = operationsDuSavoir({ id: t.id });
      return { ...t, operations: [...(o.principale ? [o.principale] : []), ...o.autres] };
    }) })),
    decisions: decisionsDuMagasin(parametres, (mag?.autonomie as string | null) ?? null),
    toutes: OPERATIONS.map((o) => o.id),
    listes: { plateformes, mutuelles: propres(rep.mutuelles), fournisseurs: [...new Set([...propres(rep.verriers), ...propres(rep["stock.fournisseurs"])])], mutuellesListe },
    programmees,
    aujourdhui: maintenantParis().date,
    logiciel: typeof parametres?.logiciel === "string" ? parametres.logiciel : "",
    formulaire,
  };
  return (
    <div className="page page-formulaire conf-page">
      <Link href="/espace/tableau#confier" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Tableau de bord</Link>
      <header className="page-tete"><div>
        <h1>Tâche du magasin</h1>
        <p className="page-sous">Une tâche pour tout le magasin, par exemple contrôler les prises en charge en attente. Aucune vente n’est créée.</p>
      </div></header>
      <FormulaireConfier d={donnees} />
    </div>
  );
}
