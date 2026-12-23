// Ce qu'un assistant du site (lecture d'un document : lib/agents/run.ts ; réponse dans la conversation :
// lib/agents/commentaire.ts) a appris pour les champs du dossier, avant de l'écrire dans `dossiers.champs`.
// La même règle que le robot (lib/robot-champs.ts) : une valeur saisie ou corrigée par l'opticien n'est jamais écrasée ;
// si l'assistant a lu autre chose, une phrase le dit (« J'ai lu …, vous aviez mis … : je garde la vôtre. »).
// Fonction pure, testée dans tests/champs-appris.test.ts.
import { CHAMPS_ORIGINE, CLE_SAISIES, cleReservee, ecritureMiya, lireSaisie, type ChampDossier } from "./champs-dossier";
import { CLE_HISTORIQUE, ressembleSecret } from "./robot-champs";
import { CLE_ETAPE_SUIVIE } from "./etape-suivie";

export type ChampAppris = { champ: string; valeur: string };
export type IssueAppris = {
  /** Les valeurs à fusionner dans `dossiers.champs` (seulement celles qui peuvent s'écrire). */
  ecrire: Record<string, string>;
  /** Phrases pour la conversation : valeur de l'opticien gardée. */
  notes: string[];
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/**
 * Trie ce que l'assistant a appris :
 * - les 12 champs d'origine restent acceptés comme avant ; les clés de la liste active (`champsActifs`) aussi, avec une
 *   valeur vérifiée selon le type du champ (lireSaisie) ; jamais une clé réservée (vente, historique…) ni un secret ;
 * - une valeur vide n'efface rien ;
 * - un champ dont l'opticien a saisi la valeur (saisieEnPlace) garde la sienne : la phrase d'ecritureMiya est rendue.
 * `ou` : où l'assistant l'a lue (« dans le document », « dans votre message »).
 */
export function champsAppris(avant: unknown, liste: readonly ChampDossier[], appris: readonly ChampAppris[] | null | undefined,
  ou = "dans le document"): IssueAppris {
  const actuels = objet(avant);
  const r: IssueAppris = { ecrire: {}, notes: [] };
  for (const a of appris ?? []) {
    const cle = typeof a?.champ === "string" ? a.champ.trim() : "";
    const brut = typeof a?.valeur === "string" ? a.valeur.trim() : "";
    if (!cle || !brut || cleReservee(cle)) continue;
    const actif = liste.find((c) => c.cle === cle && c.actif);
    const origine = CHAMPS_ORIGINE.find((c) => c.cle === cle);
    const c = actif ?? origine;
    if (!c) continue;
    let valeur = brut;
    if (actif) {
      const lue = lireSaisie(actif, brut, typeof actuels[cle] === "string" ? actuels[cle] as string : "");
      if (!lue.ok || !lue.valeur) continue;
      valeur = lue.valeur;
    }
    if (ressembleSecret(cle, valeur)) continue;
    const decision = ecritureMiya(actuels, c, valeur, ou);
    if (!decision.ecrire) {
      if (decision.note && !r.notes.includes(decision.note)) r.notes.push(decision.note);
      continue;
    }
    r.ecrire[cle] = valeur;
  }
  return r;
}

/** La liste des clés que l'assistant peut remplir, pour sa consigne : « cle (Nom), … ». */
export function clesPourAssistant(liste: readonly ChampDossier[]): string {
  return liste.filter((c) => c.actif && !cleReservee(c.cle)).map((c) => `${c.cle} (${c.nom})`).join(", ");
}

/** Les champs du dossier tels que l'assistant de la conversation les lit : sans les marques internes (historique des
 * valeurs notées, saisies de l'opticien, faits vus par le suivi de l'étape), qui ne lui servent à rien. */
export function champsPourAssistant(champs: unknown): Record<string, unknown> {
  const { [CLE_HISTORIQUE]: _h, [CLE_SAISIES]: _s, [CLE_ETAPE_SUIVIE]: _e, ...reste } = objet(champs);
  return reste;
}
