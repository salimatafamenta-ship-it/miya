// La chaîne complète d'un parcours, telle que le robot la reçoit : les actions reliées au parcours et, sous
// chacune, les actions qu'elle appelle (imbriquées). Une seule source de vérité pour le temps 2 « J'aligne ses
// actions », la liste « Actions & Parcours » et « Points de départ » : tout part d'etapesRetenues et de
// resumeEtapes (lib/departs-createur.ts), qui suivent la même règle que la procédure de la mission
// (procedureComplete, lib/savoirs.ts). Fonctions pures : aucune lecture, aucune écriture.
import { etapesRetenues, resumeEtapes, texteRobot, type ActionCatalogue, type ContexteMagasin, type EtapeRetenue, type LienVersion } from "./departs-createur";
import type { Etape } from "./taches-miya";

/**
 * Sans magasin choisi : aucune version n'est retenue, chaque action est suivie telle qu'elle est écrite. C'est ce
 * que reçoit une mission sans dossier ni plateforme (la « version commune »).
 */
export const SANS_MAGASIN: ContexteMagasin = { magasin: "", acces: [] };

export type VersionMaillon = {
  methodeId: string; plateforme: string;
  /** Version réservée à un magasin (sinon : pour tous les magasins). */
  unMagasin: boolean;
  ecrite: boolean; essayee: boolean;
};

export type MaillonChaine = {
  /** Numéro tel que le robot le lit (« 3.2.1 ») : les gestes écrits comptent dans la numérotation. */
  rang: string;
  /** 0 : reliée au parcours ; 1 et plus : appelée par une autre action. */
  niveau: number;
  /** Rang, dans les étapes du parcours, de l'étape reliée d'où part ce maillon. */
  etape: number;
  /** L'action appelée ; null si elle n'existe plus. */
  id: string | null;
  titre: string;
  appeleePar: { id: string; titre: string; rang: string } | null;
  /** Ses propres étapes sont écrites (la version commune). */
  ecrite: boolean;
  essayee: boolean;
  versions: VersionMaillon[];
  mode?: Etape["mode"]; condition?: string;
  /** Pourquoi elle n'est pas dépliée (introuvable, boucle, trop de niveaux) : le robot ne reçoit que son nom. */
  arret?: string;
};

export type CompteChaine = {
  /** Actions reliées directement au parcours. */ reliees: number;
  /** Actions appelées à l'intérieur d'une autre action. */ appelees: number;
  /** Ce que le robot reçoit : reliées + appelées (une action appelée deux fois compte deux fois). */ enTout: number;
  /** Actions différentes. */ distinctes: number;
  /** Actions que le robot ne reçoit que par leur nom (introuvable, boucle, trop de niveaux). */ arrets: number;
  /** Actions sans aucune étape écrite, ni commune ni dans une version. */ aFormer: number;
};

export type ChaineParcours = { maillons: MaillonChaine[]; compte: CompteChaine };

const visible = (e: Etape) => Boolean(e.texte.trim() || e.brique);

/**
 * La chaîne d'un parcours dans l'ordre où le robot la reçoit. Calculée par etapesRetenues (comme « Points de
 * départ ») ; sans magasin, chaque action est dépliée telle qu'elle est écrite. Les gestes écrits ne sont pas des
 * maillons, mais gardent leur place dans la numérotation.
 */
export function chaineParcours(
  parcours: { id: string; etapes: readonly Etape[] }, catalogue: ReadonlyMap<string, ActionCatalogue>, liens: readonly LienVersion[],
): ChaineParcours {
  const { etapes } = etapesRetenues(parcours, catalogue, liens, SANS_MAGASIN);
  const versionsDe = (id: string): VersionMaillon[] => liens.filter((l) => l.competence_id === id).map((l) => {
    const m = catalogue.get(l.methode_id);
    return { methodeId: l.methode_id, plateforme: l.plateforme, unMagasin: l.magasin_id !== null, ecrite: Boolean(m?.etapes.some(visible)), essayee: Boolean(m?.essayee) };
  });
  // Les indices, dans le parcours, de ses étapes lues par le robot (les étapes vides ne sont pas numérotées)
  const indices = parcours.etapes.flatMap((e, i) => (visible(e) ? [i] : []));
  const maillons: MaillonChaine[] = [];
  // « sources » : les étapes écrites à ce niveau, dans l'ordre (celles du parcours, ou celles de l'action qui appelle)
  const parcourir = (liste: readonly EtapeRetenue[], sources: readonly Etape[], niveau: number, racine: number | null, parent: MaillonChaine | null) => {
    liste.forEach((e, i) => {
      const source = sources[i];
      if (!source?.brique) return;
      const etape = racine ?? indices[i] ?? i;
      const action = catalogue.get(source.brique);
      const m: MaillonChaine = {
        rang: e.rang, niveau, etape, id: action?.id ?? null, titre: action?.titre ?? e.texte,
        appeleePar: parent && parent.id ? { id: parent.id, titre: parent.titre, rang: parent.rang } : null,
        ecrite: Boolean(action?.etapes.some(visible)), essayee: Boolean(action?.essayee), versions: action ? versionsDe(action.id) : [],
        ...(e.mode && e.mode !== "obligatoire" ? { mode: e.mode } : {}), ...(e.condition ? { condition: e.condition } : {}),
        ...(e.arret ? { arret: e.arret } : {}),
      };
      maillons.push(m);
      if (action && e.enfants.length) parcourir(e.enfants, action.etapes.filter(visible), niveau + 1, etape, m);
    });
  };
  parcourir(etapes, parcours.etapes.filter(visible), 0, null, null);
  const r = resumeEtapes(etapes);
  const envoyees = maillons.filter((m) => !m.arret);
  return {
    maillons,
    compte: {
      reliees: r.directes, appelees: r.imbriquees, enTout: r.actions,
      distinctes: new Set(envoyees.map((m) => m.id)).size, arrets: maillons.filter((m) => m.arret).length,
      aFormer: new Set(envoyees.filter((m) => !m.ecrite && !m.versions.some((v) => v.ecrite)).map((m) => m.id)).size,
    },
  };
}

/**
 * Le texte des étapes que reçoit une mission sans magasin choisi (version commune) : la même fonction que
 * « Points de départ » (texteRobot). Ni accès, ni identifiant, ni consigne d'accès : seulement les étapes et les
 * règles validées.
 */
export function texteRobotCommun(
  parcours: { id: string; etapes: readonly Etape[]; procedure?: string | null; regles?: string[] },
  catalogue: ReadonlyMap<string, ActionCatalogue>, liens: readonly LienVersion[],
): string {
  return texteRobot(parcours, catalogue, liens, SANS_MAGASIN);
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** « 6 reliées au parcours · 9 appelées par une autre action · 15 en tout ». */
export function phraseCompte(c: CompteChaine): string {
  return `${pluriel(c.reliees, "reliée")} au parcours · ${pluriel(c.appelees, "appelée")} par une autre action · ${c.enTout} en tout`;
}

/** « 15 en tout, dont 6 reliées » : la même chose quand la place manque. */
export function phraseCompteCourte(c: CompteChaine): string {
  const differentes = c.distinctes !== c.enTout ? ` (${pluriel(c.distinctes, "action")} différente${c.distinctes > 1 ? "s" : ""})` : "";
  return `${c.enTout} en tout${differentes}, dont ${pluriel(c.reliees, "reliée")}`;
}

/** Sous-titre de l'onglet du temps 2, où la place est très courte : « 15 en tout » ; rien sans aucune action. */
export function phraseCompteOnglet(c: CompteChaine): string | null {
  return c.enTout > 0 ? `${c.enTout} en tout` : null;
}

/** Écrite, ou sans étapes (« à former ») ; une action sans étapes communes peut être écrite dans ses versions. */
export function etatEcriture(m: Pick<MaillonChaine, "ecrite" | "versions">): { texte: string; ok: boolean } {
  if (m.ecrite) return { texte: "écrite", ok: true };
  const n = m.versions.filter((v) => v.ecrite).length;
  return n ? { texte: `sans étapes communes · écrite dans ${pluriel(n, "version")}`, ok: true } : { texte: "sans étapes · à former", ok: false };
}

/** Essayée avec succès, ou jamais essayée ; à défaut, le nombre de versions essayées. */
export function etatEssai(m: Pick<MaillonChaine, "essayee" | "versions">): { texte: string; ok: boolean } {
  if (m.essayee) return { texte: "essayée", ok: true };
  const n = m.versions.filter((v) => v.essayee).length;
  return n ? { texte: `essayée dans ${pluriel(n, "version")}`, ok: true } : { texte: "jamais essayée", ok: false };
}

/** « 9 versions : Almerys, Viamedis… » ; vide quand l'action n'a pas de version. */
export function resumeVersions(versions: readonly VersionMaillon[]): string {
  if (!versions.length) return "";
  return `${pluriel(versions.length, "version")} : ${versions.map((v) => v.plateforme).join(", ")}`;
}

/** L'état d'une version, avec les mêmes mots : « écrite, jamais essayée », « sans étapes · à former »… */
export function etatVersion(v: VersionMaillon): string {
  const ecriture = v.ecrite ? "écrite" : "sans étapes · à former";
  return `${ecriture}, ${v.essayee ? "essayée" : "jamais essayée"}${v.unMagasin ? " · pour un seul magasin" : ""}`;
}
