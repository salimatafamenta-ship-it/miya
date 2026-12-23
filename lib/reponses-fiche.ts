// Réponses d'une fiche de « La norme » (cartes_catalogue des plateformes et mutuelles, fiches_norme des logiciels,
// verriers et autres sites) : un enregistrement ne change QUE les réponses qu'il touche (23/12 : « Habitudes de base »
// réécrivait les huit réponses de son formulaire et effaçait toutes les autres, dont « Par quelle plateforme »,
// « Qui facture sur le portail » et « À saisir pour facturer »).
// - fusionnerReponses (fonction pure) : ce que le formulaire envoie est comparé à ce qu'il montrait ; une réponse non
//   touchée reste telle quelle, même si quelqu'un l'a changée entre-temps ; une réponse vidée par l'utilisatrice est
//   retirée (et retirée de `confirmes`) ; une réponse déjà vide qui reste vide ne change rien.
// - ecrireFiche : relit la fiche, applique le calcul, puis écrit seulement si la fiche n'a pas bougé depuis la lecture
//   (même `updated_at`) ; sinon elle relit et recommence. Deux enregistrements croisés n'effacent rien.
// Aucune dépendance serveur : testé dans tests/reponses-fiche.test.ts.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

/** Longueur la plus grande d'une réponse de fiche (La norme, poserReponse ; « Habitudes de base », enregistrerCarte). */
export const LONGUEUR_REPONSE = 8000;

export type EtatFiche = { reponses: Record<string, unknown>; confirmes: string[] };
export type FusionReponses = { reponses: Record<string, unknown>; confirmes: string[]; changees: string[] };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.map(String).join(" ; ") : v == null ? "" : String(v));
const espaces = (v: unknown) => texte(v).replace(/\s+/g, " ").trim();
/** Ce qu'un champ d'une ligne (<input>) envoie d'une réponse sur plusieurs lignes : le navigateur RETIRE les retours. */
const surUneLigne = (v: unknown) => texte(v).replace(/[\r\n]+/g, "").replace(/\s+/g, " ").trim();
/**
 * Deux réponses sont « les mêmes » aux espaces près, ou une fois les retours à la ligne retirés : un champ d'une ligne
 * montre une réponse sur plusieurs lignes, et le navigateur l'envoie collée (« Facture\nAccord » → « FactureAccord »).
 */
export const memeReponse = (a: unknown, b: unknown) => espaces(a) === espaces(b) || surUneLigne(a) === surUneLigne(b);

/**
 * Les réponses après un enregistrement : `envoyees` (clé → valeur envoyée par le formulaire) et `affichees` (clé →
 * valeur que le formulaire montrait à son ouverture ; absente pour un formulaire ancien). Pour chaque clé envoyée :
 * - même valeur que celle montrée (aux espaces près) : non touchée, rien ne change ;
 * - valeur non vide différente : écrite (la confirmation de la clé ne change pas) ;
 * - valeur vide alors que le formulaire montrait une réponse, encore présente dans la fiche : retirée, et retirée de
 *   `confirmes` ; vide sans réponse montrée (ou formulaire ancien) : rien (une réponse perdue reste signalée).
 * Toutes les autres clés de la fiche restent intactes.
 */
export function fusionnerReponses(lue: EtatFiche, envoyees: Record<string, string>, affichees?: Record<string, string | undefined>): FusionReponses {
  const reponses = { ...objet(lue.reponses) };
  const confirmes = new Set(lue.confirmes ?? []);
  const changees: string[] = [];
  for (const [cle, brut] of Object.entries(envoyees)) {
    const v = (brut ?? "").trim();
    const montree = affichees && cle in affichees ? affichees[cle] ?? "" : undefined;
    if (montree !== undefined && memeReponse(v, montree)) continue;
    const actuelle = reponses[cle];
    if (v) {
      if (memeReponse(v, actuelle)) continue;
      reponses[cle] = v;
      changees.push(cle);
      continue;
    }
    // Vide : retirée seulement si le formulaire montrait une réponse et que la fiche l'a encore (personne ne l'a changée)
    if (montree === undefined || !montree.trim() || !texte(actuelle).trim() || !memeReponse(actuelle, montree)) continue;
    delete reponses[cle];
    confirmes.delete(cle);
    changees.push(cle);
  }
  return { reponses, confirmes: [...confirmes], changees };
}

/** Ce qu'un enregistrement écrit sur la fiche relue : réponses, confirmations et autres colonnes ; null = rien. */
export type MajFiche = { reponses?: Record<string, unknown>; confirmes?: string[]; autres?: Record<string, unknown> } | null;

/** Nombre de relectures quand la fiche a bougé entre la lecture et l'écriture. */
export const ESSAIS_ECRITURE = 4;

/**
 * Écrit une fiche sans rien perdre : lecture (réponses, confirmations, `updated_at`), calcul de la mise à jour sur ce
 * qui vient d'être lu, écriture seulement si la fiche n'a pas changé depuis. Ligne changée entre-temps : nouvelle
 * lecture et nouveau calcul ; au dernier essai, l'écriture se fait sur la dernière lecture (rien n'est jamais
 * abandonné en silence). `creer` : la ligne est créée si elle n'existe pas (carte d'une plateforme ou d'une mutuelle).
 * Rend vrai si la fiche est écrite (ou s'il n'y avait rien à écrire).
 */
export async function ecrireFiche(db: Db, o: { table: "cartes_catalogue" | "fiches_norme"; colonne: string; valeur: string; creer: boolean },
  calcul: (lue: EtatFiche) => MajFiche): Promise<boolean> {
  for (let essai = 1; essai <= ESSAIS_ECRITURE; essai++) {
    const { data, error } = await db.from(o.table).select("id, reponses, confirmes, updated_at").eq(o.colonne, o.valeur).maybeSingle();
    if (error) return false;
    const lue: EtatFiche = { reponses: objet(data?.reponses), confirmes: Array.isArray(data?.confirmes) ? (data.confirmes as unknown[]).map(String) : [] };
    const maj = calcul(lue);
    if (!maj) return true;
    const ligne = {
      ...(maj.reponses ? { reponses: maj.reponses } : {}), ...(maj.confirmes ? { confirmes: maj.confirmes } : {}),
      ...(maj.autres ?? {}), updated_at: new Date().toISOString(),
    };
    if (!data) {
      if (!o.creer) return false;
      const { error: e } = await db.from(o.table).insert({ [o.colonne]: o.valeur, ...ligne });
      if (!e) return true;
      continue; // créée entre-temps par un autre enregistrement : relire
    }
    let q = db.from(o.table).update(ligne).eq("id", data.id);
    // Dernier essai : écriture sur la dernière lecture, sans condition (rien n'est abandonné)
    if (essai < ESSAIS_ECRITURE) q = data.updated_at ? q.eq("updated_at", data.updated_at) : q.is("updated_at", null);
    const { data: ecrites, error: e2 } = await q.select("id");
    if (!e2 && Array.isArray(ecrites) && ecrites.length) return true;
    if (e2 && essai === ESSAIS_ECRITURE) return false;
  }
  return false;
}
