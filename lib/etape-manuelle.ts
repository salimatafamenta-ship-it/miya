// L'opticien change l'étape du dossier à la main (menu de la fiche ou glisser-déposer, `changerEtape` dans
// app/espace/actions.ts) : les faits déjà enregistrés à ce moment (demande envoyée ou accordée, commande, facture,
// paiement) sont comptés comme vus (`champs.etape_suivie.vus`, lib/etape-suivie.ts). Ainsi le suivi de l'étape ne
// revient pas sur son choix avec un fait qu'il connaissait déjà ; seul un fait nouveau peut encore faire avancer.
// Fonctions pures, testées dans tests/etape-manuelle.test.ts.
import { CLE_ETAPE_SUIVIE, faitsDuDossier, faitsVus, type DemandeFait, type FactureFait } from "./etape-suivie";

const VUS_MAX = 100;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

export type PaiementLu = { facture_id?: unknown; date_paiement?: unknown; created_at?: unknown };

/**
 * Les factures payées reçoivent la date de leur dernier paiement (comme `avecPaiements`, lib/robot-champs.ts) : c'est le
 * paiement qui fait passer à « Payé ».
 */
export function facturesAvecPaiements(factures: readonly FactureFait[], paiements: readonly PaiementLu[]): FactureFait[] {
  const dernier = new Map<string, PaiementLu>();
  for (const p of paiements) {
    if (typeof p.facture_id !== "string") continue;
    const avant = dernier.get(p.facture_id);
    if (!avant || String(p.created_at ?? "") > String(avant.created_at ?? "")) dernier.set(p.facture_id, p);
  }
  return factures.map((f) => {
    const p = typeof f.id === "string" ? dernier.get(f.id) : undefined;
    return p ? { ...f, payee_le: typeof p.date_paiement === "string" ? p.date_paiement : null, paiement_le: typeof p.created_at === "string" ? p.created_at : null } : f;
  });
}

/**
 * Les champs du dossier avec les faits du moment ajoutés à `etape_suivie.vus` (fusion : rien de déjà vu n'est perdu,
 * aucun doublon) et `etape_suivie.le` = maintenant. Les autres clés du dossier, et celles d'`etape_suivie`, restent.
 */
export function champsAvecFaitsDuMoment(champs: unknown, faits: { pecs?: readonly DemandeFait[]; factures?: readonly FactureFait[] },
  maintenant: Date): Record<string, unknown> {
  const c = objet(champs);
  const vus = faitsVus(c);
  const deja = new Set(vus);
  const nouveaux = faitsDuDossier({ etape: null, champs: c, pecs: faits.pecs, factures: faits.factures })
    .map((x) => x.cle).filter((cle) => !deja.has(cle) && (deja.add(cle), true));
  return { ...c, [CLE_ETAPE_SUIVIE]: { ...objet(c[CLE_ETAPE_SUIVIE]), vus: [...vus, ...nouveaux].slice(-VUS_MAX), le: maintenant.toISOString() } };
}
