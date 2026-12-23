// consulter_fiche : ce que Miya sait d'une plateforme, d'une mutuelle ou d'un verrier, par son nom, même quand la
// mission n'a pas son accès (22/12 : « Pourquoi Miya ne va pas intuitivement sur les sites et fait des recherches dans
// la base de connaissance ? »). Avant de dire « je ne sais pas faire » ou de s'arrêter sur un site, Miya lit sa fiche :
// consignes de la fiche (cartes_catalogue), réponses de « La norme » (chemin, pièces, signature, facturation…), leçons
// validées et liste de la documentation (lisible ensuite avec lire_documentation).
// Lecture seule, taille bornée, aucune donnée d'accès : jamais la table acces, jamais un identifiant, un mot de passe,
// un code ni un numéro de compte ; la documentation d'un autre magasin n'est jamais listée.
import { reponsesDeBase, type Carte, type Process } from "./cartes-plateformes";
import type { DocumentationMission } from "./catalogue-mission";
import { CLE_FACTURATION_PORTAIL } from "./facturation-portail";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

export type GenreFicheConnue = "plateforme" | "mutuelle" | "verrier" | "logiciel" | "autre";
/** Une fiche du catalogue commun : « p:<uuid> » plateforme, « m:<uuid> » mutuelle, « f:<uuid> » fiche de la norme. */
export type FicheConnue = { id: string; genre: GenreFicheConnue; nom: string };
export type ChampLibelle = { cle: string; nom: string; ordre?: number | null };
export type DocumentFiche = DocumentationMission & { portee?: string | null; owner_id?: string | null };

const LIBELLE_GENRE: Record<GenreFicheConnue, string> = { plateforme: "plateforme", mutuelle: "mutuelle", verrier: "verrier", logiciel: "logiciel", autre: "autre site" };
/** Bornes du texte renvoyé : la fiche entière tient en quelques milliers de caractères. */
export const MAX_TEXTE_FICHE = 8_000;
const MAX_VALEUR = 600, MAX_CONSIGNES = 2_500, MAX_LECONS = 15, MAX_LECON = 300, MAX_DOCUMENTS = 20, MAX_PROCHES = 8;

/** Nom comparable : minuscules, sans accents ni ponctuation. */
export const normaliserNom = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const net = (s: string) => s.replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------------------
// Quelle fiche ?
// ---------------------------------------------------------------------------
function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 3) return 99;
  let prec = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cour = [i];
    for (let j = 1; j <= b.length; j++) cour[j] = Math.min(prec[j] + 1, cour[j - 1] + 1, prec[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prec = cour;
  }
  return prec[b.length];
}

/** Ressemblance entre le nom demandé et une fiche (0 : aucune). */
function ressemblance(demande: string, nom: string): number {
  const d = normaliserNom(demande), n = normaliserNom(nom);
  if (!d || !n) return 0;
  const colle = (s: string) => s.replace(/ /g, "");
  if (colle(d) === colle(n)) return 10;
  let score = 0;
  if (Math.min(d.length, n.length) >= 3 && (n.includes(d) || d.includes(n))) score += 5;
  if (distance(colle(d), colle(n)) <= 2) score += 4;
  const motsD = d.split(" ").filter((x) => x.length >= 2), motsN = n.split(" ").filter((x) => x.length >= 2);
  for (const md of motsD) {
    if (motsN.includes(md)) score += 2;
    else if (md.length >= 3 && motsN.some((mn) => mn.length >= 3 && mn.slice(0, 3) === md.slice(0, 3))) score += 1;
  }
  return score;
}

/**
 * La fiche demandée par son nom : le nom exact (sans accents ni ponctuation), sinon un seul nom qui contient l'autre.
 * Sinon : les fiches proches (au plus 8), à proposer à Miya.
 */
export function trouverFiche(nom: string, fiches: readonly FicheConnue[]): { fiche: FicheConnue } | { proches: FicheConnue[] } {
  const d = normaliserNom(nom);
  if (!d) return { proches: [] };
  const exactes = fiches.filter((f) => normaliserNom(f.nom).replace(/ /g, "") === d.replace(/ /g, ""));
  if (exactes.length) return { fiche: exactes.find((f) => f.genre === "plateforme") ?? exactes[0] };
  const contenues = d.length >= 3
    ? fiches.filter((f) => { const n = normaliserNom(f.nom); return n.length >= 3 && (n.includes(d) || d.includes(n)); })
    : [];
  if (contenues.length === 1) return { fiche: contenues[0] };
  const notees = fiches.map((f) => ({ f, s: ressemblance(nom, f.nom) })).filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.f.nom.localeCompare(b.f.nom, "fr"));
  return { proches: [...new Map(notees.map((x) => [x.f.id, x.f])).values()].slice(0, MAX_PROCHES) };
}

/** Le texte quand aucune fiche ne porte ce nom : les fiches proches, ou quelques fiches de chaque genre. */
export function texteFicheInconnue(nom: string, proches: readonly FicheConnue[], toutes: readonly FicheConnue[]): string {
  const liste = (l: readonly FicheConnue[]) => l.map((f) => `« ${net(f.nom)} » (${LIBELLE_GENRE[f.genre]})`).join(", ");
  if (proches.length) {
    return `Aucune fiche ne s'appelle exactement « ${net(nom)} ». Fiches proches : ${liste(proches)}. ` +
      "Rappelle consulter_fiche avec le nom exact de celle qui correspond.";
  }
  const exemples = (["plateforme", "mutuelle", "verrier", "logiciel"] as const)
    .flatMap((g) => toutes.filter((f) => f.genre === g).slice(0, 6));
  return `Aucune fiche ne ressemble à « ${net(nom)} ».` +
    (exemples.length ? ` Quelques fiches connues : ${liste(exemples)}.` : " Aucune fiche n'est lisible pour l'instant.") +
    " Si le site n'a pas de fiche, lis chaque page et avance prudemment.";
}

// ---------------------------------------------------------------------------
// Ce que la fiche dit, sans aucune donnée d'accès
// ---------------------------------------------------------------------------
/** Réponses jamais renvoyées : données de connexion (adresse comprise), codes, numéros de compte, tarifs propres à un magasin. */
const CLE_SECRETE = /(^|_)(identifiant|login|mot_?de_?passe|password|pass|secret|token|api_?key|cle_api|code_acces|code_connexion|compte|iban|rib|prix|tarif|telephone|adresse|url)(_|$)|^code$/i;
export const estCleSecrete = (cle: string) => CLE_SECRETE.test(cle);
/** Une valeur qui ressemble à un mot de passe ou un identifiant écrit en clair : écartée. */
const VALEUR_SECRETE = /mot de passe|password|identifiant\s*:|login\s*:/i;

const enTexte = (v: unknown): string => {
  if (typeof v === "string") return v.trim();
  if (typeof v === "boolean") return v ? "Oui" : "Non";
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(enTexte).filter(Boolean).join(" ; ");
  return "";
};
const libelleDeCle = (cle: string) => { const s = cle.replace(/_/g, " ").trim(); return s.charAt(0).toUpperCase() + s.slice(1); };

/**
 * Les réponses de la fiche, lisibles : libellé du champ de « La norme », valeur bornée, dans l'ordre des champs.
 * Jamais une réponse secrète (connexion, code, compte, tarif) ; « consignes » (Où cliquer) est rendu à part.
 */
export function reponsesLisibles(reponses: Record<string, unknown> | null | undefined, champs: readonly ChampLibelle[]): { libelle: string; valeur: string }[] {
  const ordre = new Map(champs.map((c, i) => [c.cle, c.ordre ?? i]));
  const noms = new Map<string, string>([[CLE_FACTURATION_PORTAIL, "Qui facture sur le portail"], ["email_pec", "Adresse e-mail des prises en charge"],
    ...champs.map((c) => [c.cle, c.nom] as [string, string])]);
  return Object.entries(reponses ?? {})
    .filter(([cle]) => !estCleSecrete(cle))
    .map(([cle, v]) => ({ cle, valeur: enTexte(v) }))
    .filter((x) => x.valeur && !VALEUR_SECRETE.test(x.valeur))
    .sort((a, b) => (ordre.get(a.cle) ?? 999) - (ordre.get(b.cle) ?? 999) || a.cle.localeCompare(b.cle))
    .map((x) => ({ libelle: noms.get(x.cle) ?? libelleDeCle(x.cle), valeur: x.valeur.length > MAX_VALEUR ? `${x.valeur.slice(0, MAX_VALEUR)}…` : x.valeur }));
}

/** La documentation qu'un magasin peut lire : celle de l'équipe Miya (générale) et la sienne, jamais celle d'un autre magasin. */
export function documentsLisibles(docs: readonly DocumentFiche[], ownerId: string): DocumentationMission[] {
  return docs.filter((d, i, l) => (d.portee === "generale" || (!!d.owner_id && d.owner_id === ownerId)) && l.findIndex((x) => x.id === d.id) === i)
    .slice(0, MAX_DOCUMENTS)
    .map(({ id, titre, url, fichier, nature }) => ({ id, titre, url, fichier, nature }));
}

export type ContenuFiche = {
  fiche: FicheConnue; reponses: { libelle: string; valeur: string }[]; consignes: string[];
  /** Plateformes par lesquelles passe la mutuelle. */
  via: string[]; lecons: string[]; documents: DocumentationMission[];
};

/** Le texte renvoyé par consulter_fiche, borné. */
export function texteFiche(c: ContenuFiche): string {
  const parties: string[] = [];
  if (c.via.length) parties.push(`Passe par : ${c.via.map(net).join(", ")}.`);
  if (c.reponses.length) parties.push(`Réponses de « La norme » :\n${c.reponses.map((r) => `- ${r.libelle} : ${r.valeur}`).join("\n")}`);
  let taille = 0;
  const consignes: string[] = [];
  for (const x of [...new Set(c.consignes.map((y) => y.trim()).filter(Boolean))]) {
    if (taille + x.length > MAX_CONSIGNES) { consignes.push(`${x.slice(0, Math.max(0, MAX_CONSIGNES - taille))}…`); break; }
    consignes.push(x); taille += x.length;
  }
  if (consignes.length) parties.push(`Consignes de navigation de l'équipe Miya (à suivre en priorité) :\n${consignes.join("\n")}`);
  const lecons = [...new Set(c.lecons.map(net).filter(Boolean))].slice(0, MAX_LECONS);
  if (lecons.length) parties.push(`Leçons validées : ${lecons.map((l) => l.slice(0, MAX_LECON)).join(" ; ")}`);
  if (c.documents.length) {
    parties.push("Documentation (ouvre seulement celle dont tu as besoin avec lire_documentation) :\n" +
      c.documents.map((d) => `- [${d.id}] ${net(d.titre)} (${d.fichier ? "PDF" : "page web"})`).join("\n"));
  }
  const entete = `Fiche « ${net(c.fiche.nom)} » (${LIBELLE_GENRE[c.fiche.genre]}), ce que Miya sait même sans accès :`;
  const pied = "Les réglages du magasin, dans tes instructions, passent avant ces réponses générales. Pour agir sur ce site, " +
    "ouvre-le avec ouvrir_site s'il est dans la liste des sites du magasin.";
  if (!parties.length) return `${entete}\nRien n'est encore écrit dans cette fiche : lis chaque page et avance prudemment.\n${pied}`;
  let corps = parties.join("\n\n");
  const place = MAX_TEXTE_FICHE - entete.length - pied.length - 4;
  if (corps.length > place) corps = `${corps.slice(0, place - 1)}…`;
  return `${entete}\n${corps}\n\n${pied}`;
}

/** Les fiches du catalogue commun lisibles par le robot : plateformes et mutuelles publiées, fiches de la norme. */
export function fichesConnues(o: {
  plateformes: readonly { id: string; nom: string | null }[]; mutuelles: readonly { id: string; nom: string | null }[];
  norme: readonly { id: string; genre: string; nom: string | null }[];
}): FicheConnue[] {
  const genreNorme = (g: string): GenreFicheConnue => (g === "verrier" || g === "logiciel" ? g : "autre");
  return [
    ...o.plateformes.map((x) => ({ id: `p:${x.id}`, genre: "plateforme" as const, nom: String(x.nom ?? "").trim() })),
    ...o.mutuelles.map((x) => ({ id: `m:${x.id}`, genre: "mutuelle" as const, nom: String(x.nom ?? "").trim() })),
    ...o.norme.map((x) => ({ id: `f:${x.id}`, genre: genreNorme(x.genre), nom: String(x.nom ?? "").trim() })),
  ].filter((f) => f.nom);
}

// ---------------------------------------------------------------------------
// Lecture (robot) : lecture seule, tolérante (une table absente ou illisible donne une fiche plus courte)
// ---------------------------------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const donnees = <T>(r: { data?: unknown; error?: unknown } | null | undefined): T[] => (r && !r.error && Array.isArray(r.data) ? r.data as T[] : []);
const sur = async <T>(p: PromiseLike<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

/**
 * consulter_fiche : lit la fiche du catalogue commun qui porte ce nom et rend le texte pour Miya, avec les documents à
 * ajouter à la liste de lire_documentation. Aucune lecture de la table acces. Nom inconnu : les fiches proches.
 */
export async function consulterFiche(db: Db, o: { ownerId: string; nom: string }): Promise<{ texte: string; documents: DocumentationMission[]; fiche: FicheConnue | null }> {
  const [p, mu, fn] = await Promise.all([
    sur(db.from("plateformes_tp").select("id, nom").is("owner_id", null).eq("publie", true).order("nom")),
    sur(db.from("mutuelles").select("id, nom").is("owner_id", null).eq("publie", true).order("nom")),
    sur(db.from("fiches_norme").select("id, genre, nom").order("nom")),
  ]);
  const toutes = fichesConnues({
    plateformes: donnees<{ id: string; nom: string }>(p as never), mutuelles: donnees<{ id: string; nom: string }>(mu as never),
    norme: donnees<{ id: string; genre: string; nom: string }>(fn as never),
  });
  const trouve = trouverFiche(o.nom, toutes);
  if (!("fiche" in trouve)) return { texte: texteFicheInconnue(o.nom, trouve.proches, toutes), documents: [], fiche: null };
  const fiche = trouve.fiche;
  const id = fiche.id.slice(2);
  if (!UUID.test(id)) return { texte: texteFicheInconnue(o.nom, [], toutes), documents: [], fiche: null };
  const catalogue = fiche.genre === "plateforme" || fiche.genre === "mutuelle";
  const colonne = fiche.genre === "plateforme" ? "plateforme_id" : "mutuelle_id";

  const [carteR, ficheR, champsR, leconsIdR, leconsNomR, docsR, viaR] = await Promise.all([
    catalogue ? sur(db.from("cartes_catalogue").select("reponses, consignes, process_pec_id, process_facturation_id").eq(colonne, id).limit(1)) : null,
    catalogue ? null : sur(db.from("fiches_norme").select("reponses").eq("id", id).limit(1)),
    sur(db.from("champs_norme").select("cle, nom, ordre").eq("genre", fiche.genre)),
    catalogue ? sur(db.from("lecons").select("texte").eq("statut", "validee").eq(colonne, id).limit(30)) : null,
    sur(db.from("lecons").select("texte").eq("statut", "validee").eq("agent_id", `robot:${fiche.nom}`).limit(30)),
    sur(catalogue
      ? db.from("documentation_plateforme").select("id, titre, url, fichier, nature, portee, owner_id").eq(colonne, id).order("titre").limit(40)
      : db.from("documentation_plateforme").select("id, titre, url, fichier, nature, portee, owner_id").eq("plateforme", fiche.nom.slice(0, 120)).order("titre").limit(40)),
    fiche.genre === "mutuelle" ? sur(db.from("mutuelle_plateformes").select("plateforme_id").eq("mutuelle_id", id)) : null,
  ]);

  let reponses: Record<string, unknown> = {};
  const consignes: string[] = [];
  if (catalogue) {
    const carte = donnees<Carte & { reponses: Record<string, unknown> | null }>(carteR as never)[0];
    if (carte) {
      const ids = [carte.process_pec_id, carte.process_facturation_id].filter((x): x is string => !!x && UUID.test(x));
      const process = ids.length ? donnees<Process>(await sur(db.from("process_partages").select("id, nom, etape, mode, email, pieces, details").in("id", ids)) as never) : [];
      // Les réponses de base de la carte (process partagés compris), puis les autres réponses de la norme telles quelles
      reponses = { ...(carte.reponses ?? {}), ...reponsesDeBase({ ...carte, reponses: (carte.reponses ?? {}) as Carte["reponses"] }, new Map(process.map((x) => [x.id, x]))) };
      if (typeof carte.consignes === "string" && carte.consignes.trim()) consignes.push(carte.consignes);
    }
  } else {
    reponses = (donnees<{ reponses: Record<string, unknown> | null }>(ficheR as never)[0]?.reponses ?? {}) as Record<string, unknown>;
  }
  // « Où cliquer » (étapes) : rendu avec les consignes de navigation
  const ouCliquer = enTexte(reponses.consignes);
  if (ouCliquer) consignes.push(ouCliquer);
  const { consignes: _c, ...autres } = reponses;
  void _c;
  const nomsPlateformes = new Map(toutes.filter((f) => f.genre === "plateforme").map((f) => [f.id.slice(2), f.nom]));
  const via = donnees<{ plateforme_id: string }>(viaR as never).map((x) => nomsPlateformes.get(x.plateforme_id)).filter((x): x is string => !!x);
  const documents = documentsLisibles(donnees<DocumentFiche>(docsR as never), o.ownerId);
  const texte = texteFiche({
    fiche, via: [...new Set(via)], consignes, documents,
    reponses: reponsesLisibles(autres, donnees<ChampLibelle>(champsR as never)),
    lecons: [...donnees<{ texte: string }>(leconsIdR as never), ...donnees<{ texte: string }>(leconsNomR as never)].map((l) => String(l.texte ?? "")),
  });
  return { texte, documents, fiche };
}

/** La consigne des instructions du robot. */
export const CONSIGNE_CONSULTER_FICHE =
  "- Avant de dire « je ne sais pas faire » ou de t'arrêter sur un site, consulte sa fiche avec consulter_fiche (nom de la " +
  "plateforme, de la mutuelle ou du verrier) : tu y trouves ce que l'équipe Miya sait de lui, même sans son accès.";
