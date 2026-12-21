import "server-only";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { ONGLETS, POURQUOI_INSCRIPTION, pagesInscription, type Reponses } from "@/lib/inscription";
import { formulairePublie } from "@/lib/formulaires-publies";
import { GROUPES_VENTE, baseVente } from "@/lib/formulaire-vente";
import { GROUPES_TACHES, baseTache, estCleTache } from "@/lib/formulaire-taches";
import {
  definitionFormulaire, etatDepuisLigne, etatVide, fusionnerOrdre, normaliser,
  type BaseFormulaire, type BlocBase, type DefinitionFormulaire, type EtatFormulaire, type Reglages,
} from "@/lib/formulaires";

// Lecture et écriture des réglages de formulaires (table « formulaires », lue et écrite par le serveur seul).
// Tout marche AVANT la migration : table absente ou lecture en échec = réglages vides, le formulaire d'origine
// s'affiche, et l'éditeur explique le problème en français. Les écritures sont réservées à la créatrice.

const TABLE = "formulaires";
const COLONNES = "cle, publie, brouillon, precedent, publie_le, precedent_le, modifie_le";
type Db = ReturnType<typeof createAdminClient>;

export type LectureFormulaire = {
  etat: EtatFormulaire;
  /** false : la table manque ou ne répond pas ; l'éditeur passe en lecture seule. */
  disponible: boolean;
  /** Explication en français, ou null. */
  probleme: string | null;
};

const TABLE_ABSENTE = /42P01|PGRST205|does not exist|Could not find the table/i;
function explication(erreur: { code?: string; message?: string } | null): string {
  const texte = `${erreur?.code ?? ""} ${erreur?.message ?? ""}`;
  return TABLE_ABSENTE.test(texte)
    ? "La base de Miya n’a pas encore la place pour enregistrer les formulaires (mise à jour à installer). Rien ne peut être enregistré ; les opticiens voient le formulaire d’origine."
    : "Les réglages des formulaires n’ont pas pu être lus. Rien ne peut être enregistré pour l’instant ; les opticiens voient le formulaire d’origine.";
}

/** Garde de la créatrice (même règle que les autres pages et actions de l'espace créateur). */
export async function estCreateur(): Promise<boolean> {
  const { user } = await requireUser();
  return user.app_metadata?.role === "admin";
}

async function lireLigne(db: Db, cle: string): Promise<LectureFormulaire> {
  try {
    const { data, error } = await db.from(TABLE).select(COLONNES).eq("cle", cle).maybeSingle();
    if (error) return { etat: etatVide(), disponible: false, probleme: explication(error) };
    // Un document abîmé est relu sans erreur (ce qui est illisible est ignoré) : l'éditeur le dit en français
    const ligne = (data ?? {}) as Record<string, unknown>;
    const abimes = ([["publie", "la version publiée"], ["brouillon", "le brouillon"]] as const).filter(([k]) => normaliser(ligne[k]).problemes.length).map(([, nom]) => nom);
    return {
      etat: data ? etatDepuisLigne(data) : etatVide(), disponible: true,
      probleme: abimes.length ? `Une partie des réglages enregistrés (${abimes.join(" et ")}) était illisible : elle est ignorée, et les opticiens voient le formulaire d’origine pour ce qui manque. Votre prochaine publication le remplacera.` : null,
    };
  } catch {
    return { etat: etatVide(), disponible: false, probleme: explication(null) };
  }
}

/** L'état d'un formulaire pour l'éditeur de la créatrice. Ne jette jamais. */
export async function lireFormulaire(cle: string): Promise<LectureFormulaire> {
  if (!definitionFormulaire(cle)) return { etat: etatVide(), disponible: false, probleme: "Ce formulaire n’existe pas." };
  return lireLigne(createAdminClient(), cle);
}

/** La version publiée, pour les opticiens : réglages vides si la table manque ou si quoi que ce soit échoue. */
export async function reglagesPublies(cle: string): Promise<Reglages> {
  return (await formulairePublie(cle)) ?? normaliser(null).reglages;
}

export type Ecriture = { ok: true; etat: EtatFormulaire } | { ok: false; erreur: string };

/**
 * Enregistre l'état d'un formulaire, pour la créatrice seulement. attendu : la date de dernière modification
 * que l'écran connaissait ; si le brouillon a changé entre-temps (autre fenêtre), rien n'est écrasé.
 */
export async function ecrireFormulaire(cle: string, etat: EtatFormulaire, attendu: string | null): Promise<Ecriture> {
  if (!(await estCreateur())) return { ok: false, erreur: "Réservé à l’équipe Miya." };
  if (!definitionFormulaire(cle)) return { ok: false, erreur: "Ce formulaire n’existe pas." };
  const db = createAdminClient();
  const actuel = await lireLigne(db, cle);
  if (!actuel.disponible) return { ok: false, erreur: actuel.probleme ?? "Enregistrement impossible pour l’instant." };
  if ((actuel.etat.modifieLe ?? null) !== (attendu ?? null))
    return { ok: false, erreur: "Ce formulaire a été modifié dans une autre fenêtre. Rechargez la page pour voir la dernière version." };
  try {
    const { data, error } = await db.from(TABLE).upsert({
      cle, publie: etat.publie, brouillon: etat.brouillon, precedent: etat.precedent,
      publie_le: etat.publieLe, precedent_le: etat.precedentLe, modifie_le: new Date().toISOString(),
    }, { onConflict: "cle" }).select(COLONNES).single();
    if (error || !data) return { ok: false, erreur: error && TABLE_ABSENTE.test(`${error.code} ${error.message}`) ? explication(error) : "L’enregistrement n’a pas abouti. Réessayez." };
    // La date relue telle que la base l'a gardée : c'est elle que l'écran renverra au prochain geste
    return { ok: true, etat: etatDepuisLigne(data) };
  } catch {
    return { ok: false, erreur: "L’enregistrement n’a pas abouti. Vérifiez la connexion puis réessayez." };
  }
}

// ---------------------------------------------------------------------------- Formulaire d'origine

/**
 * Réponses qui font apparaître un maximum de questions de l'inscription dans l'éditeur (comme IDS_FIXES) :
 * une remise, un reste à charge en pourcentage, une facturation « quelques jours après l'accord ». Elles ne
 * servent qu'à montrer les questions ; elles ne sont enregistrées nulle part.
 */
const REPONSES_EDITEUR: Reponses = {
  regle_remise: "Sur les verres en priorité", rac_souhaite: "Un pourcentage du total",
  facturer_quand: "Quelques jours après l’accord (du lundi au vendredi)",
};
const VERRIER_EXEMPLE = "Le verrier choisi par l’opticien";

/** Réunit deux listes de blocs : ceux de la seconde, plus ceux de la première qui lui manquent, à leur place. */
function reunir(a: BlocBase[], b: BlocBase[]): BlocBase[] {
  const parId = new Map([...a, ...b].map((x) => [x.id, x]));
  const tous = [...a.map((x) => x.id), ...b.map((x) => x.id).filter((id) => !a.some((x) => x.id === id))];
  return fusionnerOrdre(tous, b.map((x) => x.id)).map((id) => parId.get(id)!);
}

/**
 * Le formulaire d'origine tel que l'éditeur le montre, avec sa définition. Pour l'inscription : les pages
 * communes (les fiches de chaque plateforme, mutuelle ou verrier se règlent dans « La norme »). Pour Nouvelle
 * vente : les six rubriques et leurs pages, telles que l'écran de l'opticien les montre (rien n'est lu en base).
 * ownerId : le compte de la créatrice ; seul le catalogue commun est lu, sans accès ni réponse de magasin.
 */
export async function baseFormulaire(cle: string, ownerId: string): Promise<{ definition: DefinitionFormulaire; base: BaseFormulaire } | null> {
  const def = definitionFormulaire(cle);
  if (!def) return null;
  if (cle === "vente") return { definition: { ...def, groupes: GROUPES_VENTE }, base: baseVente() };
  // « Dossier existant » et « Tâche du magasin » : leurs étapes, telles que l'écran de l'opticien les montre
  if (estCleTache(cle)) return { definition: { ...def, groupes: GROUPES_TACHES[cle] }, base: baseTache(cle) };
  const groupes = ONGLETS.map((o) => ({ n: o.n, titre: o.titre }));
  const definition: DefinitionFormulaire = { ...def, groupes };
  try {
    // Le catalogue sans la version publiée : l'éditeur part toujours du formulaire d'origine
    const { formulaire: _publie, ...catalogue } = await catalogueInscription(ownerId, true);
    const verriers = catalogue.verriers.length ? catalogue.verriers.map((v) => v.nom) : [VERRIER_EXEMPLE];
    const communes = (rep: Reponses) => pagesInscription(catalogue, rep).filter((p) => !p.fiche);
    // Sans verrier : la page « Vos grilles tarifaires » ; avec : « Lequel est votre verrier principal ? »
    const blocs = reunir(communes(REPONSES_EDITEUR), communes({ ...REPONSES_EDITEUR, verriers }));
    return { definition, base: { blocs, groupes, verrouilles: def.verrouilles, pourquoi: POURQUOI_INSCRIPTION } };
  } catch {
    return { definition, base: { blocs: [], groupes, verrouilles: def.verrouilles, pourquoi: POURQUOI_INSCRIPTION } };
  }
}
