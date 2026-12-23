// Un dossier dont une facture est encore « à facturer par vous sur X » (l'opticien facture lui-même sur le portail,
// étape 2 pas faite) n'est jamais passé en « Clos » ni « Sans suite » par Miya (cahier du lot « À facturer sur les
// plateformes », C3). Et un dossier clos qui a une facture en cours n'est pas remplacé par un nouveau dossier du même
// nom quand on demande une facture (sinon : doublon de dossier et seconde facture pour la même vente).
// Fonctions pures, testées dans tests/dossier-clos-garde.test.ts.
import { plateformeAFacturer } from "./facture-logiciel";

/** Étapes qui retirent un dossier de la liste des dossiers en cours. */
export const ETAPES_FERMEES: readonly string[] = ["clos", "sans_suite"];

export type FactureDuDossier = { numero?: string | null; statut: string; details?: unknown; created_at?: string | null };

/** La facture du dossier encore à facturer par l'opticien sur un portail (la plus récente), avec ce portail, ou null. */
export function factureAFacturerSurPortail(factures: readonly FactureDuDossier[]): { numero: string; plateforme: string } | null {
  const recentes = [...factures].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  for (const f of recentes) {
    const plateforme = plateformeAFacturer(f);
    if (plateforme) return { numero: String(f.numero ?? "").trim(), plateforme };
  }
  return null;
}

/** La ligne « Factures » du contexte de la conversation : numéro, état, et la plateforme où elle reste à facturer. */
export function facturesEnTexte(factures: readonly FactureDuDossier[]): string {
  const lues = factures.filter((f) => f.statut !== "annulee");
  if (!lues.length) return "aucune";
  return lues.map((f) => {
    const p = plateformeAFacturer(f);
    return `n° ${String(f.numero ?? "").trim() || "inconnu"} (${f.statut})${p ? ` · encore à facturer sur ${p} par l'opticien` : ""}`;
  }).join(" ; ");
}

/** « La facture n° 5419 » ou, sans numéro connu, « Une facture ». */
const laFacture = (numero: string) => (numero ? `La facture n° ${numero}` : "Une facture de ce dossier");

/**
 * Miya s'apprête à passer le dossier à l'étape `etape` : le refus, à écrire dans la conversation, quand l'étape ferme
 * le dossier alors qu'une facture reste à facturer sur un portail ; null sinon (toute autre étape passe comme avant).
 */
export function refusFermeture(etape: string | null | undefined, factures: readonly FactureDuDossier[]): string | null {
  if (!etape || !ETAPES_FERMEES.includes(etape)) return null;
  const f = factureAFacturerSurPortail(factures);
  if (!f) return null;
  return `${laFacture(f.numero)} est encore à facturer sur ${f.plateforme} : je laisse le dossier ouvert. ` +
    `Quand ce sera fait, cliquez sur « Facturé sur ${f.plateforme} » dans « À facturer sur les plateformes ».`;
}

/**
 * Liste « Dossiers » : une recherche par nom ou par mot répond aussi à `n` dossiers clos ou sans suite, cachés par la
 * liste. La phrase qui le dit (avant le lien « Afficher les clos et sans suite »), ou "" pour 0.
 */
export function phraseClosCaches(n: number, listeVide: boolean): string {
  if (!(n > 0)) return "";
  const un = n === 1;
  const qui = un ? "1 dossier clos ou sans suite" : `${n} dossiers clos ou sans suite`;
  return `${qui} ${un ? "correspond" : "correspondent"}${listeVide ? "" : " aussi"} à votre recherche. ${un ? "Il est caché" : "Ils sont cachés"} dans la liste des dossiers en cours.`;
}

/** Les factures « en cours » : émises et pas encore payées entièrement (ni brouillon, ni annulée, ni payée). */
const EN_COURS = ["emise", "envoyee", "payee_partiel", "en_retard"];

/**
 * La facture en cours d'un dossier clos (la plus récente), ou null. Un dossier clos dont la facture est payée (vente
 * terminée) n'en a pas : une nouvelle vente pour ce client ouvre un nouveau dossier, comme avant.
 */
export function factureEnCours(factures: readonly FactureDuDossier[]): { numero: string; plateforme: string | null } | null {
  const portail = factureAFacturerSurPortail(factures);
  if (portail) return portail;
  const f = [...factures].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
    .find((x) => EN_COURS.includes(x.statut));
  return f ? { numero: String(f.numero ?? "").trim(), plateforme: null } : null;
}

/**
 * « Faire une facture » pour un client dont le seul dossier est clos avec une facture en cours : le refus qui nomme le
 * dossier et la facture, au lieu de créer un nouveau dossier du même nom (et une seconde facture). Le chemin qui marche
 * pour une nouvelle vente est dit (« Nouvelle vente » ouvre un nouveau dossier) : rouvrir l'ancien dossier ne sert qu'à
 * finir sa facture en cours (une seconde facture y serait refusée, lib/vente-garde.ts).
 */
export function refusDossierClos(titre: string, f: { numero: string; plateforme: string | null }): string {
  const facture = f.numero ? `la facture n° ${f.numero}` : "une facture";
  const suite = f.plateforme ? `, encore à facturer sur ${f.plateforme}` : "";
  return `Le dossier ${titre.trim()} est clos et a déjà ${facture}${suite}. Aucune nouvelle facture n'a été préparée. ` +
    "Pour une nouvelle vente à ce client, passez par « Nouvelle vente » : Miya ouvre un nouveau dossier. " +
    "Rouvrez l'ancien dossier seulement pour finir sa facture en cours.";
}
