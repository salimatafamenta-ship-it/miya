// Reprise d'une mission mise en pause : contrôles par le CODE (pas seulement une consigne donnée à l'IA)
// pour éviter de refaire une opération déjà validée. Module pur, testé dans tests/ia.test.ts.
//
// Principe : pendant la mission, le robot note chaque action « sensible » (clic ou touche Entrée sur un bouton
// d'envoi, de validation, de commande, de facturation…) et chaque document récupéré sur une plateforme.
// À la reprise, s'il y en a, l'IA ne redémarre PAS : la mission attend qu'un humain vérifie sur la plateforme
// et confirme explicitement (« J'ai vérifié, reprendre »).

export type ActionSensible = { t: string; texte: string };
export type Reprise = {
  le: string; raison: string; tours: number;
  journal: { t: string; texte: string }[];
  telecharges: string[];
  consignes: string[];
  /** Actions sensibles faites avant la pause (relevées par le code, pas par l'IA). */
  sensibles?: ActionSensible[];
  /** Gestes qui engagent le magasin (envoi, commande, facture…) réellement faits avant la pause. */
  gestes?: { t: string; operations: string[]; libelle: string; site: string }[];
  /** Pause sur une question posée à l'opticien : la mission attend sa réponse, à cette étape. */
  question?: { texte: string; etape: string; posee_le: string };
  /** Documents déjà récupérés qui viennent du logiciel du magasin (jamais renvoyés dans le logiciel). */
  du_logiciel?: string[];
  /** Un humain a vérifié sur la plateforme et confirmé la reprise. */
  attente_verification?: boolean;
  verifiee?: boolean;
  verifiee_par?: string;
  verifiee_le?: string;
};

/** Instantané des actions déjà jouées, commun aux interruptions du robot. */
export function memoriserReprise(
  raison: string, etat: Pick<Reprise, "tours" | "journal" | "telecharges" | "consignes" | "sensibles" | "gestes" | "question" | "du_logiciel">,
): Reprise {
  const { tours, journal, telecharges, consignes, sensibles, gestes, question, du_logiciel } = etat;
  return {
    le: new Date().toISOString(), raison, tours, journal: journal.slice(-60), telecharges, consignes, sensibles,
    ...(gestes?.length ? { gestes } : {}), ...(question ? { question } : {}), ...(du_logiciel?.length ? { du_logiciel } : {}),
  };
}

/** Libellés de boutons qui peuvent valider une opération définitive. */
const SENSIBLE = /\b(envoy|valid|confirm|transmet|t[ée]l[ée]transm|command|factur|soumet|soumission|sign|pa(y|i)e|r[èe]gl|enregistr|termin|d[ée]clar|accept|transf[ée]r|cl[ôo]tur|archiv|supprim|annul)/i;

export const estActionSensible = (libelle: string) => SENSIBLE.test(libelle.normalize("NFC"));

export type ControleReprise = { bloquer: boolean; raisons: string[] };

/**
 * Décide si l'IA peut reprendre seule. Bloque (vérification humaine obligatoire) quand :
 *  - une action sensible a été faite avant la pause ;
 *  - une mission de prise en charge a déjà récupéré un document de la plateforme (accord, accusé…) ;
 *  - la prise en charge liée porte déjà un numéro ou un statut définitif.
 * Pause sur une question à l'opticien : le robot s'est arrêté de lui-même, sur un écran connu. Sa réponse relance
 * la même mission sans autre vérification, sauf si un geste qui engage (envoi, commande, facture…) avait déjà été fait.
 */
export function controleReprise(r: Reprise | null, ctx: { pecAvecDocument: boolean; pecDejaTraitee: boolean }): ControleReprise {
  if (!r || r.verifiee) return { bloquer: false, raisons: [] };
  const raisons: string[] = [];
  if (r.attente_verification) raisons.push("Le résultat de la dernière opération doit être vérifié avant de reprendre");
  if (r.question) for (const g of (r.gestes ?? []).slice(-10)) raisons.push(`Action déjà faite avant la pause : clic sur « ${g.libelle} » (${g.site})`);
  else for (const s of (r.sensibles ?? []).slice(-10)) raisons.push(`Action déjà faite avant la pause : ${s.texte}`);
  if (ctx.pecAvecDocument && r.telecharges.length) raisons.push(`${r.telecharges.length} document(s) déjà récupéré(s) sur la plateforme`);
  if (ctx.pecDejaTraitee) raisons.push("La prise en charge porte déjà un numéro ou un statut définitif");
  return { bloquer: raisons.length > 0, raisons };
}

/** Marque une mission déjà appliquée (PEC, documents, tâches) : appliquer deux fois est interdit. */
export const dejaAppliquee = (donnees: Record<string, unknown> | null | undefined) => !!donnees?.resultat_applique;
