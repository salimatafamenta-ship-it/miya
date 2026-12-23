// Cartes « Mutuelles et plateformes » : habitudes de base fixées par la créatrice pour chaque plateforme / mutuelle
// du catalogue, avec des process partagés (ex. « Facturation par portail » choisi pour TP+ et SP Santé).
// Côté magasin, ces réponses servent de réglage par défaut dans « Habitudes du magasin » (mêmes questions que la
// carte « Première fois avec … ») : la réponse du magasin, si elle existe, gagne toujours.
// Pas d'import serveur : utilisé aussi par le robot.
import { OPTIONS_PLATEFORME, slug } from "./connaissances";
import { CLE_FACTURATION_PORTAIL, type CarteFacturationPortail } from "./facturation-portail";
import { plateformeUniqueVia, viaDeLaMutuelle, type LienMutuellePlateforme } from "./via-mutuelle";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

export const CHAMPS_CARTE = ["canal", "email_pec", "simulation", "verriers_imposes", "reglement", "pieces", "facturation", "habitudes"] as const;
export type ChampCarte = (typeof CHAMPS_CARTE)[number];
export type ReponsesCarte = Partial<Record<ChampCarte, string>>;

export const MODES_PROCESS = {
  portail: "Sur le portail de la plateforme",
  logiciel: "Depuis le logiciel",
  email: "Par e-mail",
  teletransmission: "Télétransmission (automatique)",
  autre: "Autre",
} as const;
export type ModeProcess = keyof typeof MODES_PROCESS;
export const ETAPES_PROCESS = { pec: "Prise en charge", facturation: "Facturation / paiement" } as const;
export type EtapeProcess = keyof typeof ETAPES_PROCESS;
/** Ce que Miya sait déjà faire quand c'est « sur le portail » : pas besoin de le réécrire. */
export const PORTAIL_IMPLICITE: Record<EtapeProcess, string> = {
  pec: "demande en ligne sur le portail, accord récupéré en PDF",
  facturation: "numéro de facture, date de facture et montant saisis sur le portail",
};
export const PIECES_PROPOSEES = [
  "Ordonnance", "Devis signé", "Carte mutuelle", "Attestation Vitale", "Facture", "Accord de prise en charge", "Bon de livraison",
  "Tableau de garanties",
];

export type Process = { id: string; nom: string; etape: EtapeProcess; mode: ModeProcess; email: string; pieces: string[]; details: string };
export type Carte = {
  id?: string; plateforme_id: string | null; mutuelle_id: string | null; reponses: ReponsesCarte;
  process_pec_id: string | null; process_facturation_id: string | null; consignes: string;
};

const vide = (v: unknown) => v == null || String(v).trim() === "";
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** Phrase lisible d'un process (pour la carte et pour Miya). */
export function processEnTexte(p: Process) {
  const pieces = p.pieces.length ? ` ; pièces : ${p.pieces.join(", ")}` : "";
  const base = p.mode === "portail" ? `${MODES_PROCESS.portail} (${PORTAIL_IMPLICITE[p.etape]})`
    : p.mode === "email" ? `Par e-mail${p.email ? ` à ${p.email}` : ""}` : MODES_PROCESS[p.mode];
  return `${base}${pieces}${p.details ? ` ; ${p.details}` : ""}`;
}

/**
 * Réponses de base d'une carte, aux mêmes questions que la carte du magasin : un process choisi remplit
 * prise en charge / facturation ; le reste vient de ce qui a été saisi directement.
 */
export function reponsesDeBase(carte: Carte, process: Map<string, Process>): ReponsesCarte {
  const r: ReponsesCarte = { ...carte.reponses };
  const pec = carte.process_pec_id ? process.get(carte.process_pec_id) : undefined;
  if (pec) {
    const [portail, logiciel, email] = OPTIONS_PLATEFORME.canal;
    r.canal = pec.mode === "email" ? email : pec.mode === "logiciel" ? logiciel : portail;
    if (pec.email) r.email_pec = pec.email;
    if (pec.pieces.length || pec.details) r.pieces = [pec.pieces.join(", "), pec.details].filter(Boolean).join(" ; ");
  }
  const fac = carte.process_facturation_id ? process.get(carte.process_facturation_id) : undefined;
  if (fac) {
    const [tele, portail, email, autre] = OPTIONS_PLATEFORME.reglement;
    r.reglement = fac.mode === "teletransmission" ? tele : fac.mode === "portail" ? portail : fac.mode === "email" ? email : autre;
    r.facturation = processEnTexte(fac);
  }
  for (const k of Object.keys(r) as ChampCarte[]) if (vide(r[k])) delete r[k];
  return r;
}

/** Réponses de base rangées comme les réponses du magasin : « plateforme-<nom>.<champ> ». */
export function defautsConnaissances(cartes: Carte[], process: Process[], noms: Map<string, string>): Record<string, string> {
  const parId = new Map(process.map((p) => [p.id, p]));
  const d: Record<string, string> = {};
  for (const c of cartes) {
    const nom = noms.get((c.plateforme_id ?? c.mutuelle_id) as string);
    if (!nom) continue;
    for (const [k, v] of Object.entries(reponsesDeBase(c, parId))) d[`plateforme-${slug(nom)}.${k}`] = v as string;
  }
  return d;
}

/** Une carte est « remplie » quand la prise en charge et la facturation sont renseignées. */
export function carteRemplie(carte: Carte | undefined, process: Map<string, Process>) {
  if (!carte) return false;
  const r = reponsesDeBase(carte, process);
  return !vide(r.canal) && !vide(r.reglement);
}

/**
 * Réglages par défaut des plateformes / mutuelles PUBLIÉES du catalogue commun, pour un magasin.
 * Tolérant : avant la mise à jour de la base, renvoie {} (fonctionnement actuel inchangé).
 */
export async function chargerDefautsPlateformes(db: Db): Promise<Record<string, string>> {
  try {
    const [c, p, pl, mu] = await Promise.all([
      db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes"),
      db.from("process_partages").select("id, nom, etape, mode, email, pieces, details"),
      db.from("plateformes_tp").select("id, nom").is("owner_id", null).eq("publie", true),
      db.from("mutuelles").select("id, nom").is("owner_id", null).eq("publie", true),
    ]);
    if (c.error || p.error || pl.error || mu.error) return {};
    const noms = new Map<string, string>([...(pl.data ?? []), ...(mu.data ?? [])].map((x: { id: string; nom: string }) => [x.id, x.nom]));
    return defautsConnaissances((c.data ?? []) as Carte[], (p.data ?? []) as Process[], noms);
  } catch { return {}; }
}

/** Listes de cartes rendues sans celles des mutuelles (leur lecture a échoué) : voir cartesSansMutuelles. */
const SANS_MUTUELLES = new WeakSet<object>();

/**
 * Les cartes rendues par chargerFacturationPortail l'ont-elles été sans celles des mutuelles (lecture en échec) ?
 * Sert à ne pas retirer, à la relance d'une mission, une règle posée pour une mutuelle (Ociane Matmut).
 */
export const cartesSansMutuelles = (cartes: readonly CarteFacturationPortail[] | null | undefined): boolean => !!cartes && SANS_MUTUELLES.has(cartes);

/** Listes de cartes rendues sans les liens mutuelle → plateforme du catalogue (leur lecture a échoué). */
const SANS_LIENS = new WeakSet<object>();

/**
 * Les cartes ont-elles toutes été lues (plateformes, mutuelles et liens du catalogue) ? Sert à ne retirer une facture de
 * « À facturer sur les plateformes » que sur une lecture complète : une lecture en échec ne retire jamais une règle.
 */
export const cartesCompletes = (cartes: readonly CarteFacturationPortail[] | null | undefined): boolean =>
  !!cartes && !SANS_MUTUELLES.has(cartes) && !SANS_LIENS.has(cartes);

/** Une lecture qui ne lève jamais : une erreur (ou une exception) devient { error }. */
const sansException = (lire: () => PromiseLike<{ data?: unknown; error?: unknown }>) =>
  Promise.resolve().then(lire).then((r) => r ?? { data: null, error: "vide" }, (error: unknown) => ({ data: null, error: error ?? "erreur" }));

/**
 * Les cartes des plateformes du catalogue commun dont « Qui facture sur le portail » est réglé (lib/facturation-portail.ts),
 * avec le nom de la plateforme, puis celles des mutuelles du catalogue qui ont leur propre portail (Ociane Matmut), avec
 * le nom de la mutuelle et ses adresses au catalogue. Règle générale de la créatrice : la réponse d'un magasin ne compte pas ici.
 * Enfin, pour chaque mutuelle du catalogue qui passe par UNE seule plateforme (réponse « Par quelle plateforme », ou à
 * défaut, si elle n'a jamais été répondue, les plateformes reliées dans le catalogue : lib/via-mutuelle.ts ; une réponse
 * perdue ne compte pas avant d'être validée dans La norme), une entrée sans réglage qui porte ce nom
 * (`passe_par`) : regleFacturationPortail s'en sert quand le dossier ne nomme que la mutuelle.
 * null si la lecture des plateformes échoue (l'appelant ne change alors rien à ce qui existe) ; [] si rien n'est réglé.
 * Lecture des mutuelles en échec : les cartes des plateformes seules, comme avant (cartesSansMutuelles le dit).
 */
export async function chargerFacturationPortail(db: Db): Promise<CarteFacturationPortail[] | null> {
  try {
    const [c, pl, cm, mu, li] = await Promise.all([
      db.from("cartes_catalogue").select("plateforme_id, reponses").not("plateforme_id", "is", null),
      db.from("plateformes_tp").select("id, nom").is("owner_id", null),
      sansException(() => db.from("cartes_catalogue").select("mutuelle_id, reponses, confirmes").not("mutuelle_id", "is", null)),
      sansException(() => db.from("mutuelles").select("id, nom, url, domaines").is("owner_id", null)),
      sansException(() => db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id")),
    ]);
    if (c.error || pl.error) return null;
    const regle = (x: { reponses: unknown }) => !vide((x.reponses as Record<string, unknown> | null)?.[CLE_FACTURATION_PORTAIL]);
    const nomsP = new Map<string, string>(((pl.data ?? []) as { id: string; nom: string }[]).map((x) => [x.id, x.nom]));
    const plateformes: CarteFacturationPortail[] = ((c.data ?? []) as { plateforme_id: string | null; reponses: unknown }[])
      .filter((x) => x.plateforme_id && regle(x))
      .map((x) => ({ plateforme_id: x.plateforme_id, nom: nomsP.get(x.plateforme_id as string) ?? null, reponses: x.reponses }));
    if (cm.error || mu.error || !Array.isArray(cm.data) || !Array.isArray(mu.data)) {
      SANS_MUTUELLES.add(plateformes);
      return plateformes;
    }
    type MutuelleLue = { id: string; nom: string; url?: string | null; domaines?: string[] | null };
    const catalogue = new Map<string, MutuelleLue>((mu.data as MutuelleLue[]).map((x) => [x.id, x]));
    // Adresses du catalogue : pour reconnaître le portail de la mutuelle sous un autre nom (regleFacturationPortail)
    const adresses = (m: MutuelleLue | undefined) => ({
      ...(m?.url ? { url: m.url } : {}), ...(Array.isArray(m?.domaines) && m.domaines.length ? { domaines: m.domaines } : {}),
    });
    // La seule plateforme par laquelle passe chaque mutuelle du catalogue (liens illisibles : la réponse de la fiche seule)
    const liens = (Array.isArray(li.data) && !li.error ? li.data : []) as LienMutuellePlateforme[];
    const lues = cm.data as { mutuelle_id: string | null; reponses: unknown; confirmes?: string[] | null }[];
    const carteDe = (id: string) => lues.find((x) => x.mutuelle_id === id);
    const passePar = (id: string) => plateformeUniqueVia({ via: viaDeLaMutuelle(objet(carteDe(id)?.reponses), id, liens, nomsP, carteDe(id)?.confirmes) });
    const mutuelles: CarteFacturationPortail[] = lues
      .filter((x) => x.mutuelle_id && regle(x))
      .map((x) => {
        const p = passePar(x.mutuelle_id as string);
        return { mutuelle_id: x.mutuelle_id, nom: catalogue.get(x.mutuelle_id as string)?.nom ?? null, reponses: x.reponses,
          ...adresses(catalogue.get(x.mutuelle_id as string)), ...(p ? { passe_par: p } : {}) };
      });
    const reglees = new Set(mutuelles.map((x) => x.mutuelle_id));
    const via: CarteFacturationPortail[] = [...catalogue.values()].filter((m) => !reglees.has(m.id))
      .map((m) => ({ m, p: passePar(m.id) })).filter((x) => !!x.p)
      .map(({ m, p }) => ({ mutuelle_id: m.id, nom: m.nom, reponses: {}, passe_par: p as string }));
    const toutes = [...plateformes, ...mutuelles, ...via];
    if (li.error || !Array.isArray(li.data)) SANS_LIENS.add(toutes);
    return toutes;
  } catch { return null; }
}

/** Réponses connues d'un magasin, avec les réglages de base là où il n'a rien répondu. */
export function avecDefauts<T extends { valeur: string | string[] }>(
  c: Record<string, T>, defauts: Record<string, string>, fabrique: (v: string) => T,
): Record<string, T> {
  const r = { ...c };
  for (const [k, v] of Object.entries(defauts)) if (!r[k] || vide(r[k].valeur)) r[k] = fabrique(v);
  return r;
}
