// Ce qu'un assistant du site (lecture d'un document : lib/agents/run.ts ; réponse dans la conversation :
// lib/agents/commentaire.ts) a appris pour les champs du dossier, avant de l'écrire dans `dossiers.champs`.
// - lecture d'un document : la même règle que le robot (lib/robot-champs.ts) : ce que Miya lit passe devant une valeur
//   saisie par l'opticien, avec une phrase qui le dit, sauf une lecture qu'il a déjà corrigée ; un état (statut,
//   Oui / Non…) corrigé revient seulement avec un fait nouveau (ecritureMiya) ;
// - message de l'opticien dans la conversation : c'est SA valeur, elle s'écrit et elle est marquée comme saisie par lui.
// Fonction pure, testée dans tests/champs-appris.test.ts.
import {
  CHAMPS_ORIGINE, CLE_HISTORIQUE, CLE_SAISIES, champPourDossier, cleReservee, depasserSaisie, ecritureMiya, estChampEtat, leverRefus, lireSaisie,
  memeValeur, nouvelleSaisie, saisieEnPlace, type ChampDossier, type DocumentLu, type EcritureMiya, type TypeChampDossier,
} from "./champs-dossier";
import { HISTORIQUE_MAX, ressembleSecret, type EntreeHistorique } from "./robot-champs";
import { CLE_ETAPE_SUIVIE } from "./etape-suivie";

export type ChampAppris = { champ: string; valeur: string };
export type IssueAppris = {
  /** Les valeurs qui changent (seulement celles qui peuvent s'écrire). */
  ecrire: Record<string, string>;
  /** Phrases pour la conversation : valeur de l'opticien remplacée par une lecture, ou valeur qui n'a pas pu être notée. */
  notes: string[];
  /** Les champs du dossier à enregistrer : les valeurs, et leurs marques (historique des lectures de Miya, saisies de
   * l'opticien). Toutes les autres clés restent telles quelles. */
  champs: Record<string, unknown>;
};
export type OptionsAppris = {
  /** Les valeurs viennent du message de l'opticien : elles s'écrivent et sont marquées comme saisies par lui. */
  parOpticien?: boolean;
  /** Ce n'est pas une lecture (assistant lancé sans document) : une valeur saisie par l'opticien est gardée, sans rien
   * dire ; seuls les champs qu'il n'a pas saisis se remplissent. */
  garderSaisies?: boolean;
  /**
   * Les documents lus, avec leur date d'arrivée dans le dossier : un état corrigé avant leur arrivée peut revenir ;
   * des documents tous déjà là à la correction n'apportent aucun fait nouveau, même avec une autre valeur.
   */
  documents?: readonly DocumentLu[];
  quand?: Date;
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
// Comparaison d'un choix : sans casse, accents ni espaces (« a (100 % santé) » = « A (100% Santé) »)
const plat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const serre = (s: string) => plat(s).replace(/ /g, "");

/**
 * La valeur lue par l'assistant rapprochée de ce que le champ attend, avant la vérification (lireSaisie) :
 * - un choix écrit sans la casse, les accents ou les espaces exacts prend le libellé de la liste ; le début seul d'un
 *   libellé suffit quand il n'en désigne qu'un (« B » = « B (libre) », jamais « C » pour « Commandée ») ;
 * - un montant suivi de « EUR » ou « euros » perd ce mot (« 350 EUR » = 350).
 */
export function rapprocher(c: Pick<ChampDossier, "type" | "options">, brut: string): string {
  if (c.type === "choix") {
    const exact = c.options.find((o) => serre(o) === serre(brut));
    if (exact) return exact;
    const debut = plat(brut);
    const candidats = debut ? c.options.filter((o) => plat(o).startsWith(debut) && !/[a-z0-9]/.test(plat(o).charAt(debut.length))) : [];
    return candidats.length === 1 ? candidats[0] : brut;
  }
  if (c.type === "montant") return brut.replace(/^(€|eur)\s*/i, "").replace(/\s*(€|eur|euros?)\.?$/i, "").trim();
  return brut;
}

const RAISON_REFUS: Record<TypeChampDossier, (c: Pick<ChampDossier, "options">) => string> = {
  montant: () => "ce n'est pas un montant en euros valable", nombre: () => "ce n'est pas un nombre valable",
  date: () => "ce n'est pas une date valable", oui_non: () => "la réponse attendue est Oui ou Non",
  choix: (c) => `les choix possibles sont : ${c.options.join(" / ")}`, texte: () => "le texte dépasse 500 caractères",
};

/** La phrase quand une valeur lue n'a pas pu être notée (jamais pour une valeur qui ressemble à un secret). */
export function noteRefus(c: Pick<ChampDossier, "nom" | "type" | "options">, brut: string, ou: string): string {
  const vue = brut.length > 80 ? `${brut.slice(0, 80)}…` : brut;
  return `Je n'ai pas noté « ${vue} » (${c.nom}), lu ${ou} : ${RAISON_REFUS[c.type](c)}. Vous pouvez saisir la valeur dans la fiche.`;
}

/**
 * Trie ce que l'assistant a appris :
 * - les 12 champs d'origine restent acceptés ; les clés de la liste active (`champsActifs`) aussi, avec une valeur
 *   rapprochée (rapprocher) puis vérifiée selon le type du champ (lireSaisie) ; jamais une clé réservée (vente,
 *   historique…) ni un secret ;
 * - une valeur refusée est dite dans la conversation (noteRefus), sauf un secret, qui n'est jamais répété ;
 * - une valeur vide n'efface rien ;
 * - lecture de Miya (document) : elle passe devant une valeur saisie par l'opticien, avec la phrase d'ecritureMiya, sauf
 *   une lecture qu'il a déjà corrigée ; un état corrigé (statut, Oui / Non…) est décidé en dernier et revient avec un
 *   fait nouveau (faitNouveau : un autre n°, une date ou un montant vraiment nouveau de cette lecture, sauf si tous les
 *   `documents` lus étaient déjà là à sa correction ; ou des `documents` tous arrivés après sa correction), et c'est
 *   dit ; chaque valeur changée entre dans l'historique des champs ;
 * - un champ donné plusieurs fois : seule sa dernière valeur non vide compte ;
 * - message de l'opticien (`parOpticien`) : la valeur s'écrit, même sur une valeur saisie avant, et elle est marquée
 *   comme saisie par lui (nouvelleSaisie : une valeur de Miya qu'elle remplace ne lui sera pas réimposée) ;
 * - assistant sans document (`garderSaisies`) : ce n'est pas une lecture, une valeur saisie par l'opticien est gardée.
 * `ou` : où la valeur a été lue (« dans le document », « dans votre message »).
 */
export function champsAppris(avant: unknown, liste: readonly ChampDossier[], appris: readonly ChampAppris[] | null | undefined,
  ou = "dans le document", o: OptionsAppris = {}): IssueAppris {
  const actuels = objet(avant);
  const r: IssueAppris = { ecrire: {}, notes: [], champs: { ...actuels } };
  const quand = o.quand ?? new Date();
  const le = quand.toISOString();
  const saisies: Record<string, unknown> = { ...objet(actuels[CLE_SAISIES]) };
  const historique: unknown[] = Array.isArray(actuels[CLE_HISTORIQUE]) ? [...actuels[CLE_HISTORIQUE] as unknown[]] : [];
  let marques = false, trace = false;
  const noter = (n: string) => { if (!r.notes.includes(n)) r.notes.push(n); };
  // Une lecture de Miya écrite : phrase, saisie de l'opticien dépassée, refus levé (état remis), historique
  const ecrireLecture = (c: Pick<ChampDossier, "cle" | "type">, valeur: string, ancienne: string, decision: EcritureMiya) => {
    const opticien = !!saisieEnPlace(actuels, c.cle);
    if (decision.note) noter(decision.note);
    if (opticien || decision.remise) {
      // La valeur de l'opticien est remplacée : sa saisie est dépassée (plus « Saisi par vous », ses refus restent) ;
      // un état remis grâce à un fait nouveau sort de ses refus
      const copie: Record<string, unknown> = { ...actuels, [CLE_SAISIES]: saisies };
      depasserSaisie(copie, c.cle, quand);
      if (decision.remise) leverRefus(copie, c, valeur);
      Object.assign(saisies, objet(copie[CLE_SAISIES]));
      marques = true;
    }
    const remise = decision.remise ? { refusee: decision.remise.refusee, raison: decision.remise.raison, corrigee_le: decision.remise.corrigeeLe } : null;
    historique.push({ cle: c.cle, avant: ancienne, apres: valeur, par: "miya", source: ou, le, ...(opticien ? { opticien: true } : {}),
      ...(remise ? { remise } : {}) } satisfies EntreeHistorique);
    trace = true;
    r.ecrire[c.cle] = valeur;
    r.champs[c.cle] = valeur;
  };
  // Les états que l'opticien a corrigés, décidés quand toutes les autres valeurs de cette lecture sont connues
  const etatsCorriges: { c: ChampDossier; valeur: string; ancienne: string }[] = [];
  const lectures: { c: ChampDossier; valeur: string; avant: string; opticien: boolean }[] = [];
  // Un champ donné plusieurs fois : seule sa dernière valeur non vide compte (une valeur intermédiaire ne prouve rien)
  const parChamp = new Map<string, string>();
  for (const a of appris ?? []) {
    const cle = typeof a?.champ === "string" ? a.champ.trim() : "";
    const brut = typeof a?.valeur === "string" ? a.valeur.trim() : "";
    if (cle && brut) parChamp.set(cle, brut);
  }
  for (const [cle, brut] of parChamp) {
    if (cleReservee(cle)) continue;
    const actif = liste.find((c) => c.cle === cle && c.actif);
    const origine = CHAMPS_ORIGINE.find((c) => c.cle === cle);
    const c = actif ?? origine;
    if (!c) continue;
    if (ressembleSecret(cle, brut)) continue;
    let valeur = brut;
    if (actif) {
      const actuelle = typeof actuels[cle] === "string" ? actuels[cle] as string : "";
      const lue = lireSaisie(actif, rapprocher(actif, brut), actuelle);
      if (!lue.ok) { noter(noteRefus(actif, brut, ou)); continue; }
      if (!lue.valeur) continue;
      valeur = lue.valeur;
    }
    if (ressembleSecret(cle, valeur)) continue;
    const ancienne = typeof actuels[cle] === "string" ? (actuels[cle] as string).trim() : typeof actuels[cle] === "number" ? String(actuels[cle]) : "";
    // La même valeur, même écrite autrement (« 189,90 » et « 189.90 ») : rien ne change
    if (valeur === ancienne || memeValeur(c, valeur, ancienne)) continue;
    if (o.parOpticien) {
      saisies[cle] = nouvelleSaisie(actuels, cle, valeur, ancienne, quand, c);
      marques = true;
    } else {
      if (o.garderSaisies && saisieEnPlace(actuels, cle)) continue;
      const decision = ecritureMiya(actuels, c, valeur, ou);
      if (!decision.ecrire) {
        if (estChampEtat(c)) etatsCorriges.push({ c, valeur, ancienne });
        continue;
      }
      lectures.push({ c, valeur, avant: ancienne, opticien: !!saisieEnPlace(actuels, c.cle) });
      ecrireLecture(c, valeur, ancienne, decision);
      continue;
    }
    r.ecrire[cle] = valeur;
    r.champs[cle] = valeur;
  }
  if (etatsCorriges.length) {
    // Fait nouveau (faitNouveau) : un autre n°, une date ou un montant vraiment nouveau dans cette lecture (pas si tous
    // les documents lus étaient déjà là à la correction), ou des documents tous arrivés après la correction
    const contexte = {
      autres: lectures.map((l) => ({ ...l.c, valeur: l.valeur, avant: l.avant, ...(l.opticien ? { opticien: true } : {}) })),
      documents: o.documents ?? [],
    };
    for (const { c, valeur, ancienne } of etatsCorriges) {
      const decision = ecritureMiya(actuels, c, valeur, ou, contexte);
      if (decision.ecrire) ecrireLecture(c, valeur, ancienne, decision);
    }
  }
  if (marques) r.champs[CLE_SAISIES] = saisies;
  if (trace) r.champs[CLE_HISTORIQUE] = historique.slice(-HISTORIQUE_MAX);
  return r;
}

// Même description que la consigne du robot (lib/robot-champs.ts, DESCRIPTION_TYPE)
const DESCRIPTION_TYPE: Record<TypeChampDossier, (c: ChampDossier) => string> = {
  texte: () => "texte", nombre: () => "nombre", montant: () => "montant en euros (ex. 300,50)", date: () => "date JJ/MM/AAAA",
  choix: (c) => `un choix parmi : ${c.options.join(" / ")}`, oui_non: () => "Oui ou Non",
};

/**
 * Les champs que l'assistant peut remplir, pour sa consigne, un par ligne : « - cle · Nom · type · consigne de la
 * créatrice ». Avec `typeDossier`, seulement ceux qui concernent ce dossier (comme le robot).
 */
export function clesPourAssistant(liste: readonly ChampDossier[], typeDossier?: string | null): string {
  return liste.filter((c) => c.actif && !cleReservee(c.cle) && (typeDossier === undefined || champPourDossier(c, typeDossier)))
    .map((c) => `- ${c.cle} · ${c.nom} · ${DESCRIPTION_TYPE[c.type](c)}${c.consigne ? ` · ${c.consigne}` : ""}`).join("\n");
}

/** Les champs du dossier tels que l'assistant de la conversation les lit : sans les marques internes (historique des
 * valeurs notées, saisies de l'opticien, faits vus par le suivi de l'étape), qui ne lui servent à rien. */
export function champsPourAssistant(champs: unknown): Record<string, unknown> {
  const { [CLE_HISTORIQUE]: _h, [CLE_SAISIES]: _s, [CLE_ETAPE_SUIVIE]: _e, ...reste } = objet(champs);
  return reste;
}
