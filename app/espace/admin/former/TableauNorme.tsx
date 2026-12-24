"use client";

import { Fragment, useLayoutEffect, useRef, useState, useTransition, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { basculerPlanification } from "@/app/espace/actions";
import {
  champsDeFiche, estConfirme, estLibre, estPerdue, estVide, etatChamp, motPerdue, REPONSE_PERDUE, etatFicheChamps, GENRES_FICHE, lignes, PROPRE_PORTAIL, QUI_REPOND, SELON_CARTE, SEP, SEP_LIGNES,
  TYPES_CHAMP, valeur, type ActionNorme, type ChampNorme, type DonneesNorme, type Etat, type FicheNorme, type GenreFiche, type QuiRepond, type TypeChamp,
} from "@/lib/norme";
import { ajouterChamp, confirmerReponses, couperChamp, creerFiches, poserReponse, reglerChamp, retirerFiche, supprimerChamp } from "./actions";

// ---------- Couleurs des états (les mêmes que la maquette validée)
type Look = { bg: string; fg: string; sub: string; dot: string; border: string; mot: string };
const LOOK: Record<Etat, Look> = {
  pret: { bg: "var(--nm-ok-fond)", fg: "var(--nm-ok-texte)", sub: "var(--nm-ok)", dot: "var(--nm-ok)", border: "1.5px solid var(--nm-ok-fond)", mot: "prête" },
  conf: { bg: "var(--nm-ambre-fond)", fg: "var(--nm-ambre-texte)", sub: "var(--nm-ambre)", dot: "var(--nm-ambre-point)", border: "1.5px solid var(--nm-ambre-fond)", mot: "à relire" },
  trou: { bg: "var(--nm-carte)", fg: "var(--nm-texte)", sub: "var(--nm-rouge)", dot: "var(--nm-point)", border: "1.5px dashed var(--nm-point)", mot: "à compléter" },
};
const CHOIX: Look = { bg: "var(--nm-bleu-fond)", fg: "var(--nm-bleu-texte)", sub: "var(--nm-bleu)", dot: "var(--nm-bleu)", border: "1.5px solid var(--nm-bleu-fond)", mot: "au choix de l’opticien" };
const LIBRE: Look = { bg: "var(--nm-doux2)", fg: "var(--nm-gris)", sub: "var(--nm-gris)", dot: "var(--nm-point2)", border: "1.5px solid var(--nm-bord2)", mot: "facultative" };
const DEUX = "repeat(2, minmax(0, 1fr))", QUATRE = "repeat(4, minmax(0, 1fr))";
const GRIS = "var(--nm-gris)";

// ---------- Aides, exemples et précisions des questions connues (les champs ajoutés ont une aide neutre)
const AIDE: Record<string, string> = {
  "plateforme.canal": "C’est ce que Miya fera à chaque demande pour cette plateforme.",
  simulation: "Une simulation, c’est un devis fait sur la plateforme avant la vraie demande.",
  "plateforme.pieces": "Ce que Miya doit joindre à chaque demande de prise en charge.",
  consignes: "Le chemin dans le site, comme vous le diriez à une collègue.",
  verriers_imposes: "Certains réseaux obligent à commander chez des verriers précis.",
  verriers_autorises: "La plateforme donne une liste. L’opticien choisit dedans, au moment du conventionnement.",
  reglement: "Plusieurs plateformes facturent de la même façon : choisissez une façon déjà décrite, ou écrivez-en une nouvelle.",
  facturation: "Facultatif.",
  suivi_paiement: "Miya regardera à ces endroits avant de lettrer.",
  "plateforme.habitudes": "Un petit carnet par fiche, rempli au fil de l’eau.",
  via: "Quand la carte du client ne le dit pas, Miya regardera ici.",
  "mutuelle.habitudes": "Facultatif.", "mutuelle.pieces": "Facultatif.",
  "verrier.canal": "Miya suivra ce chemin à chaque commande de verres.",
  compte: "Il figure sur leurs factures.",
  prix: "Elle sert à composer l’équipement au bon prix et à contrôler leurs factures.",
  delai: "Sert au suivi des commandes : Miya vous alerte si les verres tardent.",
  detourage: "Chaque opticien le précise pour ce verrier.",
  controle_facture: "Miya compare chaque facture reçue à la commande passée.",
  role: "Miya saura quand l’ouvrir.", consigne: "Facultatif.",
  infos_portail: "« À facturer sur les plateformes » montre ces informations avec un bouton Copier. Une option ajoutée est reliée à la fiche du dossier par son nom.",
  pieces_portail: "« À facturer sur les plateformes » prépare ces pièces à télécharger. Une mutuelle derrière une plateforme peut seulement en ajouter.",
  presentation_pieces: "Un seul PDF : Miya assemble les pièces dans un fichier à déposer.",
  delai_paiement_jours: "Miya compte l’échéance à partir du jour où la facture est déposée sur le portail (30 jours si rien n’est réglé).",
  // Fiche d'une mutuelle : seules ses « Pièces à déposer » s'ajoutent à celles d'une plateforme par laquelle elle passe
  "mutuelle.infos_portail": "Pour une mutuelle qui a son propre portail. Si elle passe par une plateforme, c’est la fiche de la plateforme qui compte.",
  "mutuelle.presentation_pieces": "Pour une mutuelle qui a son propre portail. Si elle passe par une plateforme, c’est la fiche de la plateforme qui compte.",
  "mutuelle.delai_paiement_jours": "Compté à partir du dépôt sur son portail (30 jours si rien n’est réglé). Si elle passe par une plateforme, c’est la fiche de la plateforme qui compte.",
  "mutuelle.pieces_portail": "Sur son propre portail : les pièces à déposer. Si elle passe par une plateforme : des pièces en plus de celles de la plateforme.",
  // Lunettes et lentilles d'un même client (lib/pec-mixte.ts) : réglages de la créatrice, jamais demandés à l'opticien
  pec_mixte: "Oui : lunettes et lentilles d’un même client partent en une seule demande, dans un seul dossier, et Miya vérifie l’historique du client avant chaque demande sur cette plateforme. Non, vide ou « À confirmer » : deux dossiers et deux demandes, comme aujourd’hui.",
  pec_simultanees: "Non : la deuxième demande attend la condition ci-dessous (un sous-dossier lentilles « En attente de facturation des lunettes »), et Miya vérifie l’historique du client avant chaque demande sur cette plateforme. Oui, vide ou « À confirmer » : rien ne change.",
  deblocage_deuxieme_pec: "Facturation ou paiement : Miya lance la deuxième demande toute seule dès que c’est fait. Autre condition : l’opticien la débloque lui-même.",
  saisie_mixte: "Comment saisir l’équipement mixte dans le logiciel du magasin (selon sa version). Miya le lit avant chaque demande mixte.",
};
const EXEMPLE: Record<string, string> = {
  "plateforme.canal": "Autre façon de faire", simulation: "Autre : précisez", "plateforme.pieces": "Autre pièce", verriers_imposes: "Autre : précisez",
  verriers_autorises: "Autre verrier : Miya crée sa fiche", reglement: "Autre façon de facturer", suivi_paiement: "Autre endroit",
  "plateforme.habitudes": "Nouveau cas. Ex. Refus pour ordonnance périmée : redemander l’ordonnance", via: "Autre plateforme : Miya crée sa fiche",
  "mutuelle.habitudes": "Ex. toujours joindre l’ancienne ordonnance", "verrier.canal": "Autre façon de commander", compte: "Ex. 104523",
  prix: "Ex. 20 % sur les progressifs", delai: "Autre délai", detourage: "Autre : précisez", controle_facture: "Autre : précisez", role: "Autre usage",
  consigne: "Ex. ne jamais commander sans mon accord", facturation: "Ex. portail : n° et date de facture",
  infos_portail: "Autre information : écrivez le nom du champ de la fiche du dossier", pieces_portail: "Autre pièce", delai_paiement_jours: "Ex. 20 jours",
};
const PRECISION: Record<string, string> = {
  "Sur son site (portail)": "Demande en ligne, accord récupéré en PDF", "Depuis mon logiciel (PEC électronique)": "La demande part du logiciel",
  "Par email": "Avec les pièces en pièce jointe", "Oui, dans une liste": "La liste des verriers autorisés se règle dans le champ suivant",
  "Sur son portail": "Décomptes ou relevés de paiement", "Depuis mon logiciel (EDI)": "La commande part du logiciel", "Sur leur site": "Avec l’accès de l’opticien",
  "Par téléphone / commercial": "Miya vous prépare le bon de commande",
  "Ouvrir l'adresse enregistrée": "L’adresse de « Sites et accès », comme aujourd’hui",
  "Passer par une recherche Google": "Miya cherche le nom du site et clique sur le résultat officiel",
  "Passer par la page d'accueil du site": "Miya part de l’accueil du site, puis suit « Où cliquer »",
  "À confirmer": "Comme aujourd’hui, tant que ce n’est pas confirmé",
  "Facturation de la première": "La deuxième demande part dès que la première est facturée",
  "Paiement de la première": "La deuxième demande part dès que la première est payée",
  "Autre condition": "L’opticien débloque lui-même la deuxième demande",
};
const SEULS = ["Aucune", "Rien de particulier"];
const HORS_LISTE = ["Je ne l'utilise pas", "Je ne l’utilise pas", "Je ne commande pas chez eux"];
/** Champs dont le vrai Miya se sert déjà : on peut les renommer ou changer qui répond, pas les supprimer. */
const UTILISES = ["canal", "simulation", "pieces", "consignes", "verriers_imposes", "reglement", "facturation", "facturation_portail", "habitudes", "via", "chemin_connexion",
  "donnees_facture", "infos_portail", "pieces_portail", "presentation_pieces", "delai_paiement_jours",
  "pec_mixte", "pec_simultanees", "deblocage_deuxieme_pec", "saisie_mixte"];
const IDEES: Record<GenreFiche, string[]> = {
  logiciel: ["Téléphone du support", "Version du logiciel"],
  plateforme: ["Règle commune à tous les opticiens", "Téléphone du service optique", "Délai de réponse habituel", "Contact en cas de blocage"],
  mutuelle: ["Règle commune à tous les opticiens", "Téléphone", "Délai de paiement habituel"],
  verrier: ["Contact du commercial", "Franco de port", "Jour de passage du commercial"],
  autre: ["Contact", "À quel moment l’utiliser"],
};
const OU_ACTION = { logiciel: "logiciel", plateforme: "plateforme", verrier: "verrier", dossier: "dossier" } as const;
const motQui = (q: QuiRepond) => (q === "defaut" ? "par défaut" : "pour tous");
const pl = (n: number, s: string, p?: string) => `${n} ${n > 1 ? (p ?? `${s}s`) : s}`;
const aide = (c: ChampNorme) => AIDE[`${c.genre}.${c.cle}`] ?? AIDE[c.cle] ?? "";
const exemple = (c: ChampNorme) => EXEMPLE[`${c.genre}.${c.cle}`] ?? EXEMPLE[c.cle] ?? "Autre réponse";

type Vue = "plateau" | "fiche" | "parcours" | "inscrit";
type Reglage = { cle: string; nom: string; q: string; type: TypeChamp; mode: QuiRepond; choix: string[]; portee: "genre" | "fiche"; multi: boolean };
type St = {
  vue: Vue; sel: string; fiche: string; nouv: GenreFiche | ""; corr: string; revoir: boolean; brouillon: string; multi: string[] | null;
  champ: "" | "nom" | "ou" | "sel" | "qui"; champLab: string; chOu: string[] | "toutes" | null; regl: string; rg: Reglage | null; etp: string[] | null;
  passe: Record<string, Record<string, boolean>>; parcours: string; cible: Partial<Record<GenreFiche, string>>; focus: GenreFiche | ""; gsel: string;
  insc: Record<string, string>; toast: string; flip: boolean;
};
const DEPART: St = {
  vue: "plateau", sel: "", fiche: "", nouv: "", corr: "", revoir: false, brouillon: "", multi: null, champ: "", champLab: "", chOu: null, regl: "", rg: null, etp: null,
  passe: {}, parcours: "", cible: {}, focus: "", gsel: "", insc: {}, toast: "", flip: false,
};
type Opt = { n: string; d?: string; on?: boolean; coche?: boolean; pick: () => void };

export function TableauNorme({ d, ouvrir }: { d: DonneesNorme; ouvrir?: { fiche?: string; nouvelle?: GenreFiche } }) {
  const router = useRouter();
  // Lien direct depuis une action : la fiche demandée s'ouvre tout de suite.
  const [st, setSt] = useState<St>(() => ouvrir?.fiche ? { ...DEPART, vue: "fiche", fiche: ouvrir.fiche, passe: { [ouvrir.fiche]: {} } }
    : ouvrir?.nouvelle ? { ...DEPART, vue: "fiche", nouv: ouvrir.nouvelle } : DEPART);
  const [enCours, lancer] = useTransition();
  const racine = useRef<HTMLDivElement>(null);
  const [haut, setHaut] = useState(0);
  useLayoutEffect(() => {
    const mesurer = () => setHaut(Math.max(0, Math.round(racine.current?.getBoundingClientRect().top ?? 0) + window.scrollY));
    mesurer();
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, []);

  const poser1 = (o: Partial<St>) => setSt((s) => ({ ...s, ...o }));
  // Changement d'écran : message effacé, brouillon et cases cochées remis à zéro
  const maj = (o: Partial<St>) => setSt((s) => ({ ...s, toast: "", flip: !s.flip, brouillon: "", multi: null, etp: null, ...o }));
  const dire = (toast: string) => poser1({ toast });
  /** Enregistre dans Miya, puis passe à l'écran suivant. */
  const agir = (f: () => Promise<Partial<St> | void>) => lancer(async () => {
    try { const suite = await f(); maj(suite ?? {}); } catch { dire("L’enregistrement n’a pas marché. Réessayez dans un instant."); }
  });

  // ---------- Les données, rangées
  const F = new Map(d.fiches.map((f) => [f.id, f]));
  const parGenre = (g: GenreFiche) => d.fiches.filter((f) => f.genre === g);
  const LOGS = parGenre("logiciel"), PLATS = parGenre("plateforme"), MUTS = parGenre("mutuelle"), VERS = parGenre("verrier"), AUTS = parGenre("autre");
  const LISTE: Record<GenreFiche, FicheNorme[]> = { logiciel: LOGS, plateforme: PLATS, mutuelle: MUTS, verrier: VERS, autre: AUTS };
  const FOBL = [...LOGS, ...PLATS, ...MUTS, ...VERS];
  const G = new Map(d.actions.map((a) => [a.id, a]));
  const P = new Map(d.parcours.map((p) => [p.id, p]));
  const chaine = (pid: string) => (P.get(pid)?.chaine ?? []).map((id) => G.get(id)).filter((a): a is ActionNorme => !!a);
  const champsF = (f: FicheNorme) => champsDeFiche(d.champs, f.genre, f.id);
  const actionsLog = d.actions.filter((a) => a.ou === "logiciel");
  const existe = (g: GenreFiche, n: string) => LISTE[g].find((f) => f.nom.toLowerCase() === n.trim().toLowerCase());

  // Un logiciel n'a pas de questions : sa fiche, ce sont les chemins des actions qui se font dans le logiciel.
  const chemins = (f: FicheNorme) => (f.genre === "logiciel" ? actionsLog.map((a) => ({ a, ecrit: a.logiciels.includes(f.id) })) : []);
  const etatChemin = (c: { a: ActionNorme; ecrit: boolean }): Etat => (!c.ecrit ? "trou" : c.a.essayee ? "pret" : "conf");
  const etatF = (f: FicheNorme): Etat => {
    const e = [etatFicheChamps(f, d.champs), ...chemins(f).map(etatChemin)];
    return e.includes("trou") ? "trou" : e.includes("conf") ? "conf" : "pret";
  };
  // Autre site sans rien d'écrit (fournisseur de montures, outil ajouté au catalogue) : jamais « prête »
  const vide = (f: FicheNorme) => !Object.values(f.reponses ?? {}).some((v) => String(v ?? "").trim());
  const lookF = (f: FicheNorme) => (f.genre === "autre" && (etatF(f) !== "pret" || vide(f)) ? LIBRE : LOOK[etatF(f)]);
  const etatP = (pid: string): Etat => { const ch = chaine(pid); return ch.length && ch.every((a) => a.essayee) ? "pret" : "conf"; };
  const lecteursDe = (g: GenreFiche) => d.actions.filter((a) => a.genres.includes(g));
  const utilesDe = (g: GenreFiche) => { const l = new Set(lecteursDe(g).map((a) => a.id)); return d.parcours.filter((p) => p.chaine.some((id) => l.has(id))); };
  const liensDe = (g: GenreFiche) => { const l = lecteursDe(g); return l.length ? `Lue par ${pl(l.length, "action")}, utile à ${pl(utilesDe(g).length, "parcours", "parcours")} :` : "Aucune action ne s’en sert encore : fiche facultative."; };

  // Les choix proposés pour un champ, dans une fiche
  const optsDe = (f: FicheNorme, c: ChampNorme): string[] => {
    const propres = c.options_fiche[f.id];
    if (propres) return propres;
    if (c.type === "oui_non") return ["Oui", "Non"];
    if (c.options.length) return c.options;
    if (c.cle === "verriers_autorises") return VERS.map((v) => v.nom);
    if (c.cle === "via") return [...PLATS.map((p) => p.nom), PROPRE_PORTAIL, SELON_CARTE];
    return [];
  };
  const choixTxt = (f: FicheNorme, c: ChampNorme) => {
    if (c.cle === "compte") return "Chaque opticien donne le sien";
    if (c.cle === "prix") return "Chaque opticien ajoute la sienne";
    if (c.cle === "verriers_autorises" && !c.options_fiche[f.id] && !c.options.length) return "L’opticien choisit dans la liste de la plateforme (liste à régler ici)";
    const o = optsDe(f, c).filter((x) => !HORS_LISTE.includes(x));
    return o.length ? `Au choix${c.plusieurs ? " (plusieurs possibles)" : ""} : ${o.slice(0, 6).join(" · ")}${o.length > 6 ? ` · et ${o.length - 6} autres` : ""}`
      : c.type === "etapes" ? "L’opticien décrit ses étapes" : "L’opticien répond librement";
  };
  const val = (f: FicheNorme, c: ChampNorme) => (c.qui === "opticien" ? choixTxt(f, c) : valeur(f, c));
  const itemsDe = (f: FicheNorme, c: ChampNorme) => { const v = valeur(f, c); return !v ? [] : c.plusieurs ? v.split(SEP).map((x) => x.trim()).filter(Boolean) : [v]; };
  const lisible = (c: ChampNorme, v: string) => (c.type === "etapes" || c.type === "carnet" ? lignes(v).join(c.type === "carnet" ? " ¶ " : " › ") : v);

  const nFPret = FOBL.filter((f) => etatF(f) === "pret").length;
  const nGEss = d.actions.filter((a) => a.essayee).length;
  const nPPret = d.parcours.filter((p) => etatP(p.id) === "pret").length;
  let jv = 0, ja = 0, jt = 0;
  for (const f of FOBL) {
    for (const c of champsF(f)) { if (c.qui === "opticien") continue; const e = etatChamp(f, c); jt += 1; if (e === "pret") jv += 1; else if (e === "conf") ja += 1; }
    for (const c of chemins(f)) { const e = etatChemin(c); jt += 1; if (e === "pret") jv += 1; else if (e === "conf") ja += 1; }
  }
  for (const a of d.actions) { jt += 1; if (a.essayee) jv += 1; else ja += 1; }
  const pcV = jt ? Math.round((100 * jv) / jt) : 0, pcA = jt ? Math.round((100 * ja) / jt) : 0, pcT = Math.max(0, 100 - pcV - pcA);

  // ---------- Navigation
  const ouvrirFiche = (id: string) => maj({ vue: "fiche", fiche: id, regl: "", rg: null, chOu: null, nouv: "", corr: "", revoir: false, champ: "", champLab: "", passe: { ...st.passe, [id]: {} } });
  const ouvrirParcours = (pid: string, extra?: Partial<St>) => maj({ vue: "parcours", parcours: pid, gsel: "", focus: "", ...extra });
  const goPlateau = () => maj({ vue: "plateau", regl: "", rg: null, chOu: null, nouv: "", corr: "", revoir: false, champ: "", champLab: "" });
  const nouvelle = (g: GenreFiche) => maj({ vue: "fiche", fiche: "", regl: "", rg: null, chOu: null, nouv: g, sel: "", corr: "", revoir: false, champ: "", champLab: "" });
  const prochaine = (sauf: string) => [...PLATS, ...MUTS, ...VERS, ...LOGS].find((f) => f.id !== sauf && etatF(f) !== "pret");

  // ---------- Le plateau : ce qui est relié à l'élément choisi
  const selKind = st.sel[0], selId = st.sel.slice(2);
  let lies: { f: Set<string>; g: Set<string>; p: Set<string> } | null = null;
  if (st.sel && ((selKind === "f" && F.has(selId)) || (selKind === "g" && G.has(selId)) || (selKind === "p" && P.has(selId)))) {
    const f = new Set<string>(), g = new Set<string>(), p = new Set<string>();
    if (selKind === "f") { f.add(selId); const t = F.get(selId)!.genre; for (const a of d.actions) if (a.genres.includes(t)) g.add(a.id); }
    if (selKind === "g") { g.add(selId); const ts = G.get(selId)!.genres; for (const x of d.fiches) if (ts.includes(x.genre)) f.add(x.id); }
    if (selKind === "p") {
      p.add(selId); const ch = chaine(selId); for (const a of ch) g.add(a.id);
      for (const x of d.fiches) if (ch.some((a) => a.genres.includes(x.genre))) f.add(x.id);
    } else for (const x of d.parcours) if (x.chaine.some((id) => g.has(id))) p.add(x.id);
    lies = { f, g, p };
  }
  const choisir = (cle: string, on: boolean) => poser1({ sel: on ? "" : cle, toast: "" });
  const puce = (cle: string, n: string, tip: string, L: Look, dim: boolean) => {
    const on = st.sel === cle;
    return (
      <button key={cle} className="nm-chip" onClick={() => choisir(cle, on)} aria-pressed={on} title={tip}
        style={{ background: L.bg, color: L.fg, border: L.border, opacity: dim ? 0.35 : 1, outline: on ? "3px solid var(--nm-fort)" : "none", outlineOffset: 2 }}>
        <span className="nm-dot" style={{ background: L.dot }} />{n}
      </button>
    );
  };
  const chipF = (f: FicheNorme) => puce(`f:${f.id}`, f.nom, `${f.nom} : ${lookF(f).mot}`, lookF(f), !!lies && !lies.f.has(f.id));
  const chipG = (a: ActionNorme) => puce(`g:${a.id}`, a.nom, `${pl(a.nEtapes, "étape écrite", "étapes écrites")}, ${a.essayee ? "essayée" : "jamais essayée"}`, LOOK[a.essayee ? "pret" : "conf"], !!lies && !lies.g.has(a.id));
  const rowP = (pid: string) => {
    const p = P.get(pid)!, ch = chaine(pid), nE = ch.filter((a) => a.essayee).length, L = LOOK[etatP(pid)], on = st.sel === `p:${pid}`, dim = !!lies && !lies.p.has(pid);
    const actif = p.plans.filter((x) => x.actif).map((x) => x.libelle);
    const sous = `${p.groupe === "Suivi automatique" ? `${actif[0] ?? "Éteint"} · ` : ""}${pl(ch.length, "action")} · ${ch.length && nE === ch.length ? "toutes essayées" : nE ? pl(nE, "essayée") : "aucune essayée"}`;
    return (
      <button key={pid} className="nm-rowp" onClick={() => choisir(`p:${pid}`, on)} aria-pressed={on}
        style={{ background: L.bg, color: L.fg, border: L.border, opacity: dim ? 0.35 : 1, outline: on ? "3px solid var(--nm-fort)" : "none", outlineOffset: 2 }}>
        <span className="nm-dot" style={{ background: L.dot }} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontSize: 14, fontWeight: 650, lineHeight: 1.25 }}>{p.nom}</span>
          <span className="nm-sub2" style={{ display: "block", fontSize: 12.5, color: L.sub }}>{sous}</span>
        </span>
      </button>
    );
  };

  type Det = { t: string; d: string; l1?: string; go1?: () => void; l2?: string; go2?: () => void };
  let det: Det;
  const premiere = prochaine("");
  const premierParcours = d.parcours[0];
  if (!lies) {
    det = {
      t: "Vous construisez la norme : ce qui vaut pour tous les opticiens.",
      d: `Le magasin de test sert à essayer les parcours, mais ses réponses ne servent jamais de valeur par défaut. Il reste ${pl(FOBL.length - nFPret, "fiche")} à relire et ${pl(d.actions.length - nGEss, "action")} à essayer.`,
      l1: premiere ? `Commencer par ${premiere.nom}` : undefined, go1: premiere ? () => ouvrirFiche(premiere.id) : undefined,
      l2: premierParcours ? "Voir un parcours assemblé" : undefined, go2: premierParcours ? () => ouvrirParcours(premierParcours.id) : undefined,
    };
  } else if (selKind === "f") {
    const f = F.get(selId)!, vs = champsF(f), cs = chemins(f);
    const nT = vs.filter((c) => estVide(f, c)).length + cs.filter((c) => !c.ecrit).length;
    const nC = vs.filter((c) => valeur(f, c) && !estConfirme(f, c)).length + cs.filter((c) => c.ecrit && !c.a.essayee).length;
    const nO = vs.filter((c) => c.qui === "opticien").length + (f.genre === "logiciel" ? 0 : 1);
    const nG = lies.g.size, nP = lies.p.size;
    const sert = nG ? ` Lue par ${pl(nG, "action")}, utile à ${pl(nP, "parcours", "parcours")}.` : " Aucune action ne s’en sert encore : fiche facultative.";
    const total = vs.length + cs.length + (f.genre === "logiciel" ? 0 : 1);
    det = {
      t: `${f.nom} · fiche ${GENRES_FICHE[f.genre]}`,
      d: `${f.genre === "logiciel" ? "Un chemin écrit pour chaque action qui se fait dans le logiciel. " : ""}${pl(total - nT - nC - nO, "réponse confirmée", "réponses confirmées")} pour tous, ${nC} à confirmer d’un clic, ${nT} à compléter${nO ? `, ${nO} au choix de chaque opticien` : ""}.${sert}`,
      l1: etatF(f) === "pret" ? "Revoir la fiche" : nT ? "Relire et compléter" : "Relire et confirmer", go1: () => ouvrirFiche(f.id),
      l2: f.supprimable ? "Retirer cette fiche" : undefined,
      go2: f.supprimable ? () => { if (window.confirm(`Retirer la fiche « ${f.nom} » de la norme ?`)) agir(async () => { await retirerFiche(f.id); return { sel: "", toast: `Fiche « ${f.nom} » retirée.` }; }); } : undefined,
    };
  } else if (selKind === "g") {
    const a = G.get(selId)!;
    const lit = a.genres.map((g) => (g === "logiciel" ? "la fiche du logiciel (son chemin)" : `la fiche ${g === "autre" ? "d’un autre site" : g === "plateforme" || g === "mutuelle" ? `de la ${g}` : `du ${g}`}`));
    const premierP = d.parcours.find((p) => p.chaine.includes(a.id));
    det = {
      t: `${a.nom} · action`,
      d: `${pl(a.nEtapes, "étape déjà écrite", "étapes déjà écrites")}, ${a.essayee ? "essayée et validée" : "jamais essayée"}. Lit ${lit.join(", ") || "aucune fiche"}. Utilisée par ${pl(lies.p.size, "parcours", "parcours")}.`,
      l1: premierP ? "Voir dans un parcours" : "Ouvrir l’action", go1: premierP ? () => ouvrirParcours(premierP.id, { gsel: a.id }) : () => router.push(a.href),
      l2: premierP ? "Ouvrir l’action" : undefined, go2: premierP ? () => router.push(a.href) : undefined,
    };
  } else {
    const p = P.get(selId)!, ch = chaine(selId), nE = ch.filter((a) => a.essayee).length;
    det = {
      t: `${p.nom} · parcours`,
      d: `${pl(ch.length, "action enchaînée", "actions enchaînées")}, dont ${nE} déjà essayée${nE > 1 ? "s" : ""}. Se sert de ${pl(lies.f.size, "fiche")}.`,
      l1: "Ouvrir le parcours", go1: () => ouvrirParcours(selId),
    };
  }

  // ---------- Petits éléments partagés
  const pilule = (on: boolean, n: string, pick: () => void, style?: CSSProperties) => (
    <button key={n} className="nm-chip" onClick={pick} aria-pressed={on}
      style={{ minHeight: 38, padding: "5px 14px", fontSize: 14, background: on ? "var(--nm-fort)" : "var(--nm-carte)", color: on ? "var(--nm-sur-fort)" : "var(--nm-texte)", border: on ? "1.5px solid var(--nm-fort)" : "1.5px solid var(--nm-bord)", ...style }}>{n}</button>
  );
  const option = (o: Opt, i: number) => (
    <button key={`${o.n}-${i}`} className="nm-opt" onClick={o.pick} aria-pressed={!!o.on}
      style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 50, padding: "7px 14px", borderRadius: 14, border: `1.5px solid ${o.on ? "var(--nm-fort)" : "var(--nm-bord)"}`, background: o.on ? "var(--nm-doux)" : "var(--nm-carte)", textAlign: "left" }}>
      {o.coche && (
        <span aria-hidden style={{ flex: "none", width: 20, height: 20, boxSizing: "border-box", borderRadius: 6, border: `1.5px solid ${o.on ? "var(--nm-fort)" : "var(--nm-gris2)"}`, background: o.on ? "var(--nm-fort)" : "var(--nm-carte)", color: "var(--nm-sur-fort)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, lineHeight: 1 }}>{o.on ? "✓" : ""}</span>
      )}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 15, fontWeight: 600, lineHeight: 1.3 }}>{o.n}</span>
        {o.d && <span style={{ display: "block", fontSize: 13, color: GRIS }}>{o.d}</span>}
      </span>
    </button>
  );
  const sur = (t: string) => <p style={{ margin: "0 0 4px", fontSize: 14, fontWeight: 600, color: GRIS }}>{t}</p>;
  const saisie = (ph: string, btn: string, sombre: boolean, valider: () => void) => (
    <form style={{ display: "flex", gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); valider(); }}>
      <input className="nm-champ" value={st.brouillon} onChange={(e) => poser1({ brouillon: e.target.value })} placeholder={ph} aria-label={ph} />
      <button className={`nm-btn${sombre ? " nm-dark" : ""}`} style={{ flex: "none", minHeight: 46 }}>{btn}</button>
    </form>
  );
  const lien = (n: string, pick: () => void) => <button className="nm-lien" onClick={pick} style={{ display: "block", marginTop: 8 }}>{n}</button>;
  const pied = (centre: string, droite?: React.ReactNode) => (
    <footer className="nm-pied">
      <button className="nm-btn" onClick={goPlateau}>Retour à tout Miya</button>
      <span className="nm-mu" style={{ flex: 1, textAlign: "center" }}>{centre}</span>
      {droite}
    </footer>
  );
  type Slot = { cle: string; lab: string; etat: string; L: Look; on: boolean; pick: () => void; grp?: string };
  const cote = (genre: string, nomLong: string, astuce: string, slots: Slot[], ajouter: (() => void) | null, g: GenreFiche) => (
    <aside aria-label="La fiche et ce qui s’en sert" className="nm-cote" style={{ width: 380, maxWidth: "40%", padding: "14px 18px", display: "flex", flexDirection: "column", gap: 4, margin: "auto 0" }}>
      <p style={{ margin: 0, fontSize: 12.5, fontWeight: 600, color: GRIS }}>{genre}</p>
      <p style={{ margin: 0, fontSize: 20, fontWeight: 650, lineHeight: 1.25 }}>{nomLong}</p>
      <p style={{ margin: "0 0 4px", fontSize: 12.5, color: GRIS }}>{astuce}</p>
      {slots.map((s, i) => (<Fragment key={s.cle}>
        {!!s.grp && s.grp !== slots[i - 1]?.grp && <p className="nm-rub">{s.grp}</p>}
        <button onClick={s.pick} aria-label={`${s.lab} : régler ce champ`}
          style={{ flex: "none", width: "100%", boxSizing: "border-box", minHeight: 34, textAlign: "left", display: "flex", alignItems: "center", gap: 10, padding: "5px 12px", borderRadius: 10, background: s.L.bg, border: s.L.border, outline: s.on ? "3px solid var(--nm-fort)" : "none", outlineOffset: 1 }}>
          <span className="nm-dot" style={{ background: s.L.dot }} />
          <span style={{ flex: 1, fontSize: 14, fontWeight: 600, color: s.L.fg }}>{s.lab}</span>
          <span style={{ fontSize: 12.5, color: s.L.sub }}>{s.etat}</span>
        </button>
      </Fragment>))}
      {ajouter && <button className="nm-chip nm-plus" onClick={ajouter} style={{ flex: "none", alignSelf: "flex-start", marginTop: 2 }}>+ Ajouter un champ</button>}
      <p style={{ margin: "8px 0 4px", fontSize: 13.5, color: GRIS }}>{liensDe(g)}</p>
      <div className="nm-wrap">{utilesDe(g).map((p) => <span key={p.id} style={{ padding: "3px 10px", borderRadius: 999, background: "var(--nm-doux)", fontSize: 12.5, fontWeight: 600 }}>{p.nom}</span>)}</div>
    </aside>
  );
  const ecranQuestion = (o: { sur: string; question: string; aide: string; opts: Opt[]; cols?: string; maxW?: string; apres?: React.ReactNode; passer?: [string, () => void] }) => (
    <div style={{ maxWidth: o.maxW ?? "640px", margin: "auto 0" }}>
      {sur(o.sur)}
      <h1 style={{ fontSize: 31, lineHeight: 1.2, letterSpacing: "-.03em", margin: "0 0 6px" }}>{o.question}</h1>
      <p style={{ fontSize: 16, color: GRIS, margin: "0 0 16px" }}>{o.aide}</p>
      <div style={{ display: "grid", gridTemplateColumns: o.cols ?? "1fr", gap: 8 }}>{o.opts.map(option)}</div>
      {o.apres}
      {o.passer && lien(o.passer[0], o.passer[1])}
    </div>
  );
  const boutonMulti = (n: string, pick: () => void) => (
    <button className="nm-btn nm-dark" onClick={pick} style={{ display: "block", marginTop: 12, minHeight: 50, padding: "11px 26px", fontSize: 15.5 }}>{n}</button>
  );

  // ---------- Une fiche : relire ce qui existe, puis une question par écran pour les trous
  let ecranFiche: React.ReactNode = null;
  let fil = "Former Miya · la norme";
  if (st.vue === "fiche" && st.nouv) {
    const g = st.nouv, sel = st.multi ?? [];
    const connus = (d.connus[g] ?? []).filter((s) => !existe(g, s[0]));
    const options: [string, string][] = [...connus, ...sel.filter((n) => !connus.some((s) => s[0] === n)).map((n): [string, string] => [n, "Ajouté par vous"])];
    const ph = { logiciel: "Nom du logiciel", plateforme: "Nom de la plateforme", mutuelle: "Nom de la mutuelle", verrier: "Nom du verrier", autre: "Nom du site ou du fournisseur" }[g];
    const creer = (noms: string[]) => agir(async () => {
      const crees = await creerFiches(g, noms);
      if (!crees.length) return { toast: "Cette fiche existe déjà." };
      if (crees.length === 1) return { vue: "fiche", fiche: crees[0].id, nouv: "", corr: "", revoir: false, champ: "", champLab: "" };
      return { vue: "plateau", nouv: "", sel: "", toast: `${crees.length} fiches ajoutées : ${crees.map((c) => c.nom).join(", ")}. Elles restent à compléter.` };
    });
    fil = `Former Miya · nouvelle fiche ${GENRES_FICHE[g]}`;
    const main = ecranQuestion({
      sur: `Nouvelle fiche ${GENRES_FICHE[g]}`,
      question: { logiciel: "Quel logiciel voulez-vous ajouter ?", plateforme: "Quelle plateforme voulez-vous ajouter ?", mutuelle: "Quelle mutuelle voulez-vous ajouter ?", verrier: "Quel verrier voulez-vous ajouter ?", autre: "Quel site voulez-vous ranger dans une fiche ?" }[g],
      aide: connus.length ? "Ces sites sont déjà enregistrés dans « Sites & accès ». Cochez-en plusieurs si vous voulez, ou écrivez un autre nom." : "Écrivez son nom. Vous pouvez en ajouter plusieurs. Miya posera ensuite ses questions, une par une.",
      cols: options.length > 4 ? QUATRE : options.length > 1 ? DEUX : "1fr", maxW: options.length > 4 ? "780px" : "640px",
      opts: options.map((o) => ({ n: o[0], d: o[1], on: sel.includes(o[0]), coche: true, pick: () => poser1({ multi: sel.includes(o[0]) ? sel.filter((x) => x !== o[0]) : [...sel, o[0]], toast: "" }) })),
      apres: <>
        {saisie(ph, "+ Ajouter", false, () => {
          const t = st.brouillon.trim().slice(0, 40);
          if (!t) return dire("Écrivez d’abord un nom.");
          const deja = existe(g, t);
          if (deja) return poser1({ toast: `« ${deja.nom} » a déjà sa fiche.`, brouillon: "" });
          poser1({ multi: sel.some((x) => x.toLowerCase() === t.toLowerCase()) ? sel : [...sel, t], brouillon: "", toast: "" });
        })}
        {boutonMulti(sel.length > 1 ? `Créer ${sel.length} fiches` : "Créer la fiche", () => {
          const t = st.brouillon.trim().slice(0, 40);
          const noms = [...sel, ...(t && !sel.some((x) => x.toLowerCase() === t.toLowerCase()) ? [t] : [])].filter((n) => !existe(g, n));
          if (!noms.length) return dire(sel.length || t ? "Cette fiche existe déjà." : "Choisissez ou écrivez au moins un nom.");
          creer(noms);
        })}
      </>,
      passer: ["Annuler", goPlateau],
    });
    const slots: Slot[] = [
      ...(g === "logiciel" ? [] : [{ cle: "acces", lab: "Accès", etat: CHOIX.mot, L: CHOIX, on: false, pick: () => {} }]),
      ...d.champs.filter((c) => c.genre === g && !c.fiches.length).sort((a, b) => a.ordre - b.ordre).map((c): Slot => ({ cle: c.cle, lab: c.nom, etat: c.qui === "opticien" ? CHOIX.mot : estLibre(c) ? "au fil de l’eau" : "à compléter", L: c.qui === "opticien" ? CHOIX : LOOK.trou, on: false, pick: () => {} })),
      ...(g === "logiciel" ? actionsLog.map((a): Slot => ({ cle: a.id, lab: a.nom, etat: "à compléter", L: LOOK.trou, on: false, pick: () => {} })) : []),
    ];
    ecranFiche = <>{main}{null}</>;
    ecranFiche = (
      <div className="nm-vue">
        <div className="nm-deux" style={{ gap: 28, padding: "16px clamp(16px, 3vw, 44px)", alignItems: "stretch" }}>
          <main className={st.flip ? "nm-inA" : "nm-inB"} style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column" }}>{main}</main>
          {cote(`Nouvelle fiche ${GENRES_FICHE[g]}`, sel.length === 1 ? sel[0] : sel.length ? `${pl(sel.length, "fiche")} à créer` : "Ce que Miya demandera", "", slots, null, g)}
        </div>
        {pied("Tout ce que vous enregistrez ici vaut pour tous les opticiens.")}
      </div>
    );
  } else if (st.vue === "fiche" && F.has(st.fiche)) {
    const f = F.get(st.fiche)!, fid = f.id, g = f.genre, vs = champsF(f), cs = chemins(f);
    const C = (k: string) => vs.find((c) => c.cle === k);
    const pre = vs.filter((c) => c.qui === "opticien" || valeur(f, c) || estLibre(c));
    const aConf = pre.filter((c) => !estConfirme(f, c));
    const trous = vs.filter((c) => estVide(f, c) && !(st.passe[fid] ?? {})[c.cle]);
    const etape = st.regl && C(st.regl) ? "regl" : st.champ ? "champ" : st.corr && C(st.corr) ? st.corr : st.revoir || aConf.length ? "relire" : trous.length ? trous[0].cle : "fin";
    const poser = (c: ChampNorme, v: string, toast?: string, extra?: () => Promise<string>) => agir(async () => {
      await poserReponse(fid, c.cle, v);
      const plus = extra ? await extra() : "";
      return { corr: "", toast: toast ?? plus ?? "" };
    });
    const passerVar = (k: string) => maj({ passe: { ...st.passe, [fid]: { ...(st.passe[fid] ?? {}), [k]: true } } });
    const lecteurs = lecteursDe(g);
    const reste = vs.filter((c) => estVide(f, c)).length + cs.filter((c) => !c.ecrit).length;
    fil = `Former Miya · fiche ${f.nom}`;

    const slots: Slot[] = [
      ...(g === "logiciel" ? [] : [{ cle: "acces", lab: "Accès", etat: CHOIX.mot, L: CHOIX, on: false, pick: () => dire("L’accès est toujours propre à chaque opticien : il l’enregistre lui-même.") }]),
      ...vs.map((c): Slot => {
        const o = c.qui === "opticien", e = etatChamp(f, c);
        return {
          cle: c.cle, lab: c.nom, grp: c.onglet, L: o ? CHOIX : LOOK[e], on: etape === c.cle || (etape === "regl" && st.regl === c.cle),
          etat: o ? CHOIX.mot : motPerdue(f, c) ?? (estLibre(c) && !valeur(f, c) ? "au fil de l’eau" : e === "pret" ? `${motQui(c.qui)} · confirmé` : e === "conf" ? `${motQui(c.qui)} · à confirmer` : (st.passe[fid] ?? {})[c.cle] ? "plus tard" : "à compléter"),
          pick: () => maj({ regl: c.cle, rg: null, corr: "", champ: "", champLab: "" }),
        };
      }),
      ...cs.map((c): Slot => { const e = etatChemin(c); return { cle: c.a.id, lab: c.a.nom, L: LOOK[e], on: false, etat: e === "trou" ? "chemin à écrire" : e === "pret" ? "chemin essayé" : "chemin à essayer", pick: () => router.push(c.a.href) }; }),
    ];

    let main: React.ReactNode;
    if (etape === "relire") {
      // Clé React : la clé du champ (deux champs peuvent porter le même nom)
      const ligne = (cle: string, lab: string, v: string, etat: string, o: boolean, ok: boolean, corriger?: () => void) => (
        <div key={cle} style={{ flex: "none", display: "flex", alignItems: "center", gap: 12, background: o ? "var(--nm-bleu-pale)" : ok ? "var(--nm-ok-pale)" : "var(--nm-carte)", border: `1px solid ${o ? "var(--nm-bleu-bord)" : ok ? "var(--nm-ok-bord)" : "var(--nm-bord)"}`, borderRadius: 12, padding: "3px 8px 3px 14px", minHeight: 42, boxSizing: "border-box" }}>
          <span style={{ flex: "none", width: 132, fontSize: 13, fontWeight: 600, color: GRIS }}>{lab}</span>
          <span className="nm-c2" style={{ flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 1.4 }}>{v}</span>
          <span style={{ flex: "none", fontSize: 12.5, fontWeight: 600, color: o ? "var(--nm-bleu)" : ok ? "var(--nm-ok)" : "var(--nm-ambre)" }}>{etat}</span>
          {corriger && <button className="nm-btn" onClick={corriger} aria-label={`Corriger : ${lab}`} style={{ flex: "none", minHeight: 34, padding: "5px 12px", fontSize: 13.5 }}>Corriger</button>}
        </div>
      );
      main = (
        <div style={{ maxWidth: 780, margin: "auto 0", display: "flex", flexDirection: "column", minHeight: 0, maxHeight: "100%" }}>
          <p style={{ flex: "none", margin: "0 0 4px", fontSize: 14, fontWeight: 600, color: GRIS }}>Fiche {f.nom} · relecture</p>
          <h1 style={{ flex: "none", fontSize: 30, lineHeight: 1.2, letterSpacing: "-.03em", margin: "0 0 4px" }}>Voici ce que je sais déjà sur {f.nom}</h1>
          <p style={{ flex: "none", fontSize: 15.5, color: GRIS, margin: "0 0 12px" }}>
            Ce qui vaut pour tous est déjà écrit dans Miya, mais personne ne l’a encore confirmé. Corrigez une ligne si elle est fausse, sinon confirmez tout d’un coup.
            {pre.some((c) => c.qui === "opticien") || g !== "logiciel" ? " En bleu : ce que chaque opticien choisit, rien à répondre ici." : ""}
          </p>
          <div style={{ flex: "0 1 auto", minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", gap: 5 }}>
            {g !== "logiciel" && ligne("acces", "Accès", "Chaque opticien enregistre le sien", "choisie par l’opticien", true, true)}
            {pre.map((c, i) => {
              const o = c.qui === "opticien", ok = estConfirme(f, c), cur = valeur(f, c);
              const perdue = estPerdue(f, c);
              const l = ligne(c.cle, c.nom, o ? choixTxt(f, c) : cur ? lisible(c, cur) : perdue ? "Effacée par un ancien enregistrement : à ressaisir ou à retirer" : "Rien pour l’instant : à remplir au fil de l’eau",
                o ? "choisie par l’opticien" : motPerdue(f, c) ?? (!cur ? "au fil de l’eau" : ok ? `${motQui(c.qui)} · confirmé` : `${motQui(c.qui)} · à confirmer`), o, ok && !perdue,
                o ? undefined : () => maj({ corr: c.cle, brouillon: c.type === "texte" && !optsDe(f, c).some((x) => cur.startsWith(x)) ? cur : "" }));
              return c.onglet && c.onglet !== pre[i - 1]?.onglet ? <Fragment key={c.cle}><p className="nm-rub" style={{ flex: "none" }}>{c.onglet}</p>{l}</Fragment> : l;
            })}
          </div>
          <button className="nm-btn nm-dark" disabled={enCours} style={{ flex: "none", alignSelf: "flex-start", marginTop: 12, minHeight: 50, padding: "11px 26px", fontSize: 15.5 }}
            onClick={() => agir(async () => {
              const aConfirmer = pre.filter((c) => c.qui !== "opticien" && valeur(f, c));
              // Une proposition (d'après le catalogue, réponse perdue ou jamais répondue) est écrite dans la fiche en la confirmant
              await confirmerReponses(fid, aConfirmer.map((c) => c.cle), Object.fromEntries(aConfirmer
                .filter((c) => f.proposees?.includes(c.cle) || f.perdues?.includes(c.cle)).map((c) => [c.cle, valeur(f, c)])));
              return { revoir: false };
            })}>C’est bon, tout est juste</button>
        </div>
      );
    } else if (etape === "fin") {
      const pret = etatF(f) === "pret", suiv = prochaine(fid);
      const premierP = d.parcours.find((p) => chaine(p.id).some((a) => a.genres.includes(g)));
      main = (
        <div style={{ maxWidth: 660, margin: "auto 0" }}>
          <span className="nm-pop" style={{ display: "inline-flex", alignItems: "center", padding: "10px 18px", borderRadius: 14, background: pret ? "var(--nm-ok-fond)" : "var(--nm-ambre-fond)", color: pret ? "var(--nm-ok-texte)" : "var(--nm-ambre-texte)", fontWeight: 650, fontSize: 16 }}>{pret ? "Fiche prête" : "Fiche enregistrée"}</span>
          <h1 style={{ fontSize: 32, lineHeight: 1.2, letterSpacing: "-.03em", margin: "18px 0 6px" }}>{pret ? `${f.nom} est prête` : `${f.nom} : il reste ${pl(reste, "réponse")}`}</h1>
          <p style={{ fontSize: 17, color: GRIS, margin: "0 0 22px" }}>
            {!pret ? (g === "logiciel" && cs.some((c) => !c.ecrit) ? "Il manque des chemins pour ce logiciel. Cliquez sur une ligne, à droite, pour ouvrir l’action et écrire son chemin." : "Ce que vous avez confirmé est gardé. Vous pourrez compléter le reste plus tard.")
              : !lecteurs.length ? `Miya a noté vos réponses pour ${f.nom}. Aucune action ne s’en sert encore : elles serviront dès qu’une action ouvrira ce site.`
              : `${lecteurs.length > 1 ? `Les ${lecteurs.length} actions qui lisent cette fiche ont maintenant leurs réponses pour ` : "L’action qui lit cette fiche a maintenant ses réponses pour "}${f.nom}. Vous n’aurez plus à le redire, dans aucun parcours, pour aucun opticien.`}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            {suiv && <button className="nm-btn nm-dark" onClick={() => ouvrirFiche(suiv.id)}>Fiche suivante : {suiv.nom}</button>}
            {premierP && (g === "plateforme" || g === "verrier" || g === "logiciel") && (
              <button className="nm-btn" onClick={() => ouvrirParcours(premierP.id, { cible: { ...st.cible, [g]: fid } })}>{g === "plateforme" ? `Voir une vente avec ${f.nom}` : g === "logiciel" ? `Voir une vente dans ${f.nom}` : `Voir la commande chez ${f.nom}`}</button>
            )}
          </div>
          {vs.length > 0 && lien("Revoir les réponses", () => maj({ revoir: true }))}
        </div>
      );
    } else if (etape === "regl") {
      const c = C(st.regl)!;
      const d0: Reglage = { cle: c.cle, nom: c.nom, q: c.question, type: c.type, mode: c.qui, choix: optsDe(f, c), portee: c.options_fiche[fid] ? "fiche" : "genre", multi: c.plusieurs };
      const r = st.rg && st.rg.cle === c.cle ? st.rg : d0;
      const setRg = (o: Partial<Reglage>) => poser1({ rg: { ...r, ...o }, toast: "" });
      const nom = r.nom.trim().slice(0, 40) || c.nom;
      const enreg = async () => reglerChamp(c.id, fid, { nom, question: r.q.trim().slice(0, 140) || c.question, type: r.type, qui: r.mode, plusieurs: r.multi, choix: r.choix, portee: r.portee });
      const etiq: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600, color: GRIS };
      main = (
        <div style={{ maxWidth: 760, margin: "auto 0", display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            {sur(`Fiche ${f.nom} · ce réglage vaut pour toutes les fiches ${GENRES_FICHE[g]}`)}
            <h1 style={{ fontSize: 28, lineHeight: 1.2, letterSpacing: "-.03em", margin: 0 }}>Régler ce champ</h1>
          </div>
          <label style={etiq}>Son nom<input className="nm-champ" value={r.nom} onChange={(e) => setRg({ nom: e.target.value })} /></label>
          <label style={etiq}>La question posée<input className="nm-champ" value={r.q} onChange={(e) => setRg({ q: e.target.value })} /></label>
          <div><p className="nm-grp" style={{ margin: "0 0 6px" }}>Type de réponse</p>
            <div className="nm-wrap">{(Object.keys(TYPES_CHAMP) as TypeChamp[]).map((t) => pilule(r.type === t, TYPES_CHAMP[t], () => setRg({ type: t })))}</div></div>
          <div><p className="nm-grp" style={{ margin: "0 0 6px" }}>Qui répond</p>
            <div className="nm-wrap">{(Object.keys(QUI_REPOND) as QuiRepond[]).map((m) => pilule(r.mode === m, QUI_REPOND[m].court, () => setRg({ mode: m })))}</div>
            <p className="nm-mu" style={{ margin: "6px 0 0" }}>{QUI_REPOND[r.mode].aide}</p></div>
          {r.type === "choix" && (
            <div>
              <p className="nm-grp" style={{ margin: "0 0 6px" }}>Choix proposés · cliquez sur un choix pour le retirer</p>
              <div className="nm-wrap">{r.choix.map((n) => <button key={n} className="nm-chip" onClick={() => setRg({ choix: r.choix.filter((y) => y !== n) })} aria-label={`Retirer le choix ${n}`} style={{ background: "var(--nm-doux)", border: "1.5px solid var(--nm-doux)", color: "var(--nm-texte)" }}>{n} ×</button>)}</div>
              <form style={{ display: "flex", gap: 8, marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); const t = st.brouillon.trim().slice(0, 60); if (!t) return dire("Écrivez d’abord le choix."); poser1({ rg: { ...r, choix: r.choix.includes(t) ? r.choix : [...r.choix, t] }, brouillon: "", toast: "" }); }}>
                <input className="nm-champ" value={st.brouillon} onChange={(e) => poser1({ brouillon: e.target.value })} placeholder="Ajouter un choix" aria-label="Ajouter un choix" />
                <button className="nm-btn" style={{ flex: "none", minHeight: 46 }}>+ Ajouter</button>
              </form>
              <div className="nm-wrap" style={{ marginTop: 8 }}>
                {pilule(r.portee === "genre", `Même liste pour toutes les fiches ${GENRES_FICHE[g]}`, () => setRg({ portee: "genre" }))}
                {pilule(r.portee === "fiche", `Liste propre à ${f.nom}`, () => setRg({ portee: "fiche" }))}
              </div>
              <div className="nm-wrap" style={{ marginTop: 6 }}>
                {pilule(!r.multi, "Une seule réponse", () => setRg({ multi: false }))}
                {pilule(r.multi, "Plusieurs réponses possibles", () => setRg({ multi: true }))}
              </div>
            </div>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 4 }}>
            <button className="nm-btn nm-dark" disabled={enCours} onClick={() => agir(async () => { await enreg(); return { regl: "", rg: null, toast: `Champ « ${nom} » réglé.` }; })}>Enregistrer</button>
            <button className="nm-btn" disabled={enCours} onClick={() => agir(async () => {
              await enreg(); const lab2 = await couperChamp(c.id);
              return lab2 ? { regl: "", rg: null, toast: `Champ coupé en deux : « ${nom} » et « ${lab2} ». Cliquez sur chacun pour le régler.` } : { toast: "Ce champ a déjà été coupé : réglez sa « précision », à droite." };
            })}>Couper en deux</button>
            <button className="nm-btn" disabled={enCours} onClick={() => {
              const msg = UTILISES.includes(c.cle)
                ? `Supprimer « ${nom} » ? Miya se sert de ce champ aujourd’hui. Il disparaît de toutes les fiches ${GENRES_FICHE[g]} de la norme ; les réponses déjà écrites restent gardées, mais vous ne les verrez plus ici.`
                : `Supprimer « ${nom} » de toutes les fiches ${GENRES_FICHE[g]} ?`;
              if (!window.confirm(msg)) return;
              agir(async () => { await supprimerChamp(c.id); return { regl: "", rg: null, toast: `Champ « ${nom} » supprimé.` }; });
            }}>Supprimer ce champ</button>
            <button className="nm-lien" onClick={() => maj({ regl: "", rg: null })}>Annuler</button>
          </div>
        </div>
      );
    } else if (etape === "champ") {
      const lab = st.champLab, tous = LISTE[g];
      const annuler: [string, () => void] = ["Annuler", () => maj({ champ: "", champLab: "", chOu: null })];
      if (st.champ === "nom") {
        const idees = IDEES[g].filter((n) => !d.champs.some((c) => c.genre === g && c.nom === n));
        main = ecranQuestion({
          sur: `Fiche ${f.nom} · nouveau champ`, question: "Quelle information ou question voulez-vous ajouter ?",
          aide: "Donnez-lui un nom court. Vous direz ensuite dans quelles fiches elle va, et qui y répond.", cols: idees.length > 1 ? DEUX : "1fr", maxW: "720px",
          opts: idees.map((n) => ({ n, pick: () => maj({ champ: "ou", champLab: n }) })),
          apres: saisie("Ex. Délai de réponse", "Continuer", true, () => {
            const t = st.brouillon.trim().slice(0, 40);
            if (!t) return dire("Écrivez le nom du champ, ou choisissez une idée.");
            if (d.champs.some((c) => c.genre === g && c.nom.toLowerCase() === t.toLowerCase())) return dire("Ce champ existe déjà : cliquez sur sa ligne, à droite, pour le régler.");
            maj({ champ: "ou", champLab: t });
          }),
          passer: annuler,
        });
      } else if (st.champ === "ou") {
        main = ecranQuestion({
          sur: "Nouveau champ · où va-t-il ?", question: `Dans quelles fiches ajouter « ${lab} » ?`, aide: "Le champ est le même partout, mais chaque fiche garde sa propre réponse.",
          opts: [
            { n: "Cette fiche seulement", d: f.nom, pick: () => maj({ chOu: [fid], champ: "qui" }) },
            { n: `Toutes les fiches ${GENRES_FICHE[g]}`, d: `${pl(tous.length, "fiche")} aujourd’hui, et les prochaines`, pick: () => maj({ chOu: "toutes", champ: "qui" }) },
            { n: "Je choisis les fiches", d: "Vous cochez celles qui sont concernées", pick: () => maj({ champ: "sel", multi: [fid] }) },
          ],
          passer: annuler,
        });
      } else if (st.champ === "sel") {
        const sel = st.multi ?? [fid];
        main = ecranQuestion({
          sur: "Nouveau champ · où va-t-il ?", question: `Cochez les fiches où ajouter « ${lab} »`, aide: "Seules les fiches cochées auront ce champ.",
          cols: tous.length > 4 ? QUATRE : DEUX, maxW: tous.length > 4 ? "780px" : "640px",
          opts: tous.map((x) => ({ n: x.nom, on: sel.includes(x.id), coche: true, pick: () => poser1({ multi: sel.includes(x.id) ? sel.filter((y) => y !== x.id) : [...sel, x.id], toast: "" }) })),
          apres: boutonMulti(`Continuer avec ${pl(sel.length, "fiche")}`, () => { if (!sel.length) return dire("Cochez au moins une fiche."); maj({ chOu: sel, champ: "qui" }); }),
          passer: annuler,
        });
      } else {
        const fids = st.chOu === "toutes" ? null : (st.chOu ?? [fid]);
        main = ecranQuestion({
          sur: `Nouveau champ · ${fids ? pl(fids.length, "fiche") : `toutes les fiches ${GENRES_FICHE[g]}`}`, question: `« ${lab} » : qui répond ?`, maxW: "680px",
          aide: "Vous pourrez le changer ensuite, en cliquant sur la ligne du champ.",
          opts: (Object.keys(QUI_REPOND) as QuiRepond[]).map((m) => ({ n: QUI_REPOND[m].court, d: QUI_REPOND[m].aide, pick: () => agir(async () => {
            const ok = await ajouterChamp(g, lab, fids, m);
            return { champ: "", champLab: "", chOu: null, toast: !ok ? "Ce champ existe déjà." : `Champ « ${lab} » ajouté${m === "opticien" ? " : chaque opticien y répondra à l’inscription." : " : Miya vous pose la question dans chaque fiche concernée."}` };
          }) })),
          passer: annuler,
        });
      }
    } else {
      const c = C(etape)!, cur = valeur(f, c), enCorr = !!st.corr, base = optsDe(f, c);
      const passer: [string, () => void] = enCorr ? ["Annuler la correction", () => maj({ corr: "" })] : ["Je ne sais pas encore, passer", () => passerVar(c.cle)];
      // Réponse perdue (effacée par un ancien enregistrement des habitudes de base) : à ressaisir, ou à retirer
      const perdue = estPerdue(f, c);
      const avisPerdue = !perdue ? "" : cur ? `Réponse perdue. Elle avait été confirmée, puis effacée par un ancien enregistrement des habitudes de base : la réponse cochée est proposée d’après le catalogue, à valider ou à corriger. `
        : `${REPONSE_PERDUE}. Elle avait été confirmée, puis effacée par un ancien enregistrement des habitudes de base. `;
      const retirer = perdue ? lien("Retirer cette réponse (plus de réponse pour cette fiche)", () => poser(c, "", "Réponse retirée.")) : null;
      const titre = `Fiche ${f.nom}${enCorr ? " · correction" : ` · encore ${pl(trous.length, "réponse")} à compléter`}`;
      const ph = exemple(c);
      if (c.type === "etapes" || c.type === "carnet") {
        const book = c.type === "carnet";
        const steps = st.etp ?? lignes(cur);
        const setE = (e: string[]) => poser1({ etp: e, toast: "" });
        const echange = (i: number, j: number) => { if (j < 0 || j >= steps.length) return; const e = steps.slice(); [e[i], e[j]] = [e[j], e[i]]; setE(e); };
        main = ecranQuestion({
          sur: titre, question: c.question || `${c.nom} ?`, maxW: "680px",
          aide: `${avisPerdue}${aide(c) ? `${aide(c)} ` : ""}${book ? "Ajoutez un cas à la fois : ce qui arrive, et ce que Miya doit faire." : "Ajoutez les étapes une par une, dans l’ordre."}`,
          opts: book
            ? [{ n: "Voir ce que Miya propose", d: "Miya compile les refus qui reviennent souvent et les corrections qu’on lui a données", pick: () => dire("Pas encore branché : Miya proposera ici des cas tirés des refus fréquents et de vos corrections. Vous validerez chacun avant qu’il entre dans la fiche.") }]
            : [{ n: g === "logiciel" ? "Je lui montre dans le logiciel" : "Je lui montre sur le site", d: "Miya note vos clics pendant que vous le faites", pick: () => router.push("/espace/admin/taches?action=montrer&type=mini") }],
          apres: <>
            <ol style={{ listStyle: "none", margin: "10px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 5 }}>
              {steps.map((n, i) => (
                <li key={`${i}-${n}`} style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--nm-carte)", border: "1px solid var(--nm-bord)", borderRadius: 12, padding: "4px 8px 4px 10px" }}>
                  <span style={{ flex: "none", width: 24, height: 24, borderRadius: "50%", background: "var(--nm-fort)", color: "var(--nm-sur-fort)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 1.35 }}>{n}</span>
                  <button className="nm-mini" onClick={() => echange(i, i - 1)} aria-label={`Monter l’étape ${i + 1}`}>↑</button>
                  <button className="nm-mini" onClick={() => echange(i, i + 1)} aria-label={`Descendre l’étape ${i + 1}`}>↓</button>
                  <button className="nm-mini" onClick={() => setE(steps.filter((_y, j) => j !== i))} aria-label={`Retirer l’étape ${i + 1}`}>×</button>
                </li>
              ))}
            </ol>
            {saisie(book ? ph : "Étape suivante. Ex. Cliquer sur « Nouvelle demande »", book ? "+ Ajouter le cas" : "+ Ajouter l’étape", false, () => {
              const t = st.brouillon.trim().slice(0, 160);
              if (!t) return dire(book ? "Écrivez le cas." : "Écrivez l’étape.");
              poser1({ etp: [...steps, t], brouillon: "", toast: "" });
            })}
            {boutonMulti(steps.length ? `Enregistrer ${book ? `${steps.length} cas` : pl(steps.length, "étape")}` : "Enregistrer", () => {
              const t = st.brouillon.trim().slice(0, 160), tout = [...steps, ...(t ? [t] : [])];
              if (!tout.length && !book) return dire("Ajoutez au moins une étape, ou montrez-le à Miya.");
              poser(c, tout.join(SEP_LIGNES));
            })}
            {retirer}
          </>,
          passer,
        });
      } else if (c.type === "choix" && c.plusieurs) {
        const init = itemsDe(f, c), sel = st.multi ?? init;
        const seuls = base.filter((o) => SEULS.includes(o));
        const options = [...base.map((n): [string, string] => [n, PRECISION[n] ?? ""]), ...sel.filter((n) => !base.includes(n)).map((n): [string, string] => [n, init.includes(n) ? "Réponse actuelle" : "Ajouté par vous"])];
        const cible: GenreFiche | "" = c.cle === "verriers_autorises" ? "verrier" : c.cle === "via" ? "plateforme" : "";
        const finir = (items: string[]) => poser(c, items.join(SEP), undefined, async () => {
          // un verrier ou une plateforme inconnus reçoivent leur fiche, à compléter plus tard
          if (!cible) return "";
          const neufs = items.filter((n) => ![...seuls, PROPRE_PORTAIL, SELON_CARTE].includes(n) && !existe(cible, n));
          if (!neufs.length) return "";
          const crees = await creerFiches(cible, neufs);
          return crees.length ? `${crees.length > 1 ? "Fiches créées : " : `Fiche ${GENRES_FICHE[cible]} créée : `}${crees.map((x) => x.nom).join(", ")}. À compléter quand vous voulez.` : "";
        });
        const cols = options.length > 8 ? QUATRE : options.length > 4 || c.cle !== "via" ? DEUX : "1fr";
        main = ecranQuestion({
          sur: titre, question: c.question || `${c.nom} ?`, aide: `${avisPerdue}Plusieurs réponses possibles. ${aide(c)}`, cols, maxW: cols === QUATRE ? "780px" : "720px",
          opts: options.map((o) => ({ n: o[0], d: o[1], on: sel.includes(o[0]), coche: !seuls.includes(o[0]), pick: () => {
            if (seuls.includes(o[0])) return poser(c, o[0]);
            const s = sel.filter((x) => !seuls.includes(x));
            poser1({ multi: s.includes(o[0]) ? s.filter((x) => x !== o[0]) : [...s, o[0]], toast: "" });
          } })),
          apres: <>
            {saisie(ph, "+ Ajouter", false, () => {
              const t = st.brouillon.trim().slice(0, 80);
              if (!t) return dire("Écrivez d’abord votre réponse.");
              const n = (cible && existe(cible, t)?.nom) || t, s = sel.filter((x) => !seuls.includes(x));
              poser1({ multi: s.includes(n) ? s : [...s, n], brouillon: "", toast: "" });
            })}
            {boutonMulti(sel.length > 1 ? `Valider ${sel.length} réponses` : "Valider", () => {
              const t = st.brouillon.trim().slice(0, 80), n = (cible && t && existe(cible, t)?.nom) || t;
              const tout = [...sel, ...(n && !sel.includes(n) ? [n] : [])];
              if (!tout.length) return dire("Cochez au moins une réponse, ou écrivez la vôtre.");
              finir(tout.length > 1 ? tout.filter((x) => !seuls.includes(x)) : tout);
            })}
            {retirer}
          </>,
          passer,
        });
      } else {
        main = ecranQuestion({
          sur: titre, question: c.question || `${c.nom} ?`, aide: enCorr && cur ? `Miya avait noté : « ${cur} »` : `${avisPerdue}${aide(c)}`,
          opts: base.map((n) => ({ n, d: PRECISION[n], on: enCorr && !!cur && cur.startsWith(n), pick: () => poser(c, n) })),
          apres: <>{saisie(ph, "Valider", true, () => { const t = st.brouillon.trim().slice(0, 200); if (t) poser(c, t); else dire("Écrivez une réponse, ou choisissez une proposition."); })}{retirer}</>,
          passer,
        });
      }
    }
    ecranFiche = (
      <div className="nm-vue">
        <div className="nm-deux" style={{ gap: 28, padding: "16px clamp(16px, 3vw, 44px)", alignItems: "stretch" }}>
          <main className={st.flip ? "nm-inA" : "nm-inB"} style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column" }}>{main}</main>
          {cote(`Fiche ${GENRES_FICHE[g]}`, f.nom, "Cliquez sur une ligne pour la régler : nom, type de réponse, choix, qui répond.", slots, g === "logiciel" ? null : () => maj({ champ: "nom", champLab: "", corr: "", regl: "", chOu: null }), g)}
        </div>
        {pied("Tout ce que vous enregistrez ici vaut pour tous les opticiens.", g === "logiciel" ? undefined : <button className="nm-btn" onClick={() => maj({ vue: "inscrit", insc: { ...st.insc, genre: g, fiche: fid } })}>Voir comme l’opticien</button>)}
      </div>
    );
  }

  // ---------- Un parcours : la chaîne d'actions, et ce qu'elle lit dans les fiches choisies
  let ecranParcours: React.ReactNode = null;
  if (st.vue === "parcours" && P.has(st.parcours)) {
    const p = P.get(st.parcours)!, ch = chaine(p.id);
    const TY: GenreFiche[] = ["plateforme", "verrier", "logiciel"];
    const QUELQUE: Partial<Record<GenreFiche, string>> = { plateforme: "quelle que soit la plateforme", verrier: "quel que soit le verrier", logiciel: "quel que soit le logiciel" };
    const types = TY.filter((t) => LISTE[t].length && ch.some((a) => a.genres.includes(t)));
    const cibleDe = (t: GenreFiche) => LISTE[t].find((x) => x.id === st.cible[t]) ?? LISTE[t][0];
    const gs = G.get(st.gsel);
    const auto: GenreFiche | "" = gs && gs.genres.includes("logiciel") && !gs.genres.includes("plateforme") && !gs.genres.includes("verrier") && types.includes("logiciel") ? "logiciel"
      : gs && gs.genres.includes("verrier") && !gs.genres.includes("plateforme") && types.includes("verrier") ? "verrier" : types.includes("plateforme") ? "plateforme" : (types[0] ?? "");
    const focus = st.focus && types.includes(st.focus) ? st.focus : auto;
    const cible = focus ? cibleDe(focus) : undefined;
    const lit = !!gs && !!focus && gs.genres.includes(focus);
    const nEss = ch.filter((a) => a.essayee).length;
    fil = `Former Miya · parcours « ${p.nom} »`;
    const cibles = (t: GenreFiche) => LISTE[t].map((x) => {
      const L = lookF(x), on = x.id === cibleDe(t)?.id;
      return (
        <button key={x.id} className="nm-chip" aria-pressed={on} onClick={() => poser1({ cible: { ...st.cible, [t]: x.id }, focus: t, toast: "" })}
          style={{ minHeight: 30, padding: "3px 10px", fontSize: 13, background: L.bg, color: L.fg, border: on ? (focus === t ? "2px solid var(--nm-fort)" : "2px solid var(--nm-gris2)") : L.border }}>
          <span className="nm-dot" style={{ background: L.dot }} />{x.nom}
        </button>
      );
    });
    const rangee = (titre: string, contenu: React.ReactNode) => (
      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: GRIS, marginRight: 4 }}>{titre}</span>{contenu}
      </div>
    );
    const hasL = types.includes("logiciel"), hasP = types.includes("plateforme"), hasV = types.includes("verrier");
    // Plusieurs façons de faire une même action : les choix du champ que l'opticien règle à l'inscription
    const facons = (a: ActionNorme | undefined): { titre: string; liste: string[]; t: GenreFiche } | null => {
      if (!a) return null;
      const de = (genre: GenreFiche, cle: string) => (d.champs.find((c) => c.genre === genre && c.cle === cle)?.options ?? []).filter((o) => !HORS_LISTE.includes(o));
      if (/command/i.test(a.nom) && a.genres.includes("verrier")) return { titre: a.nom, liste: de("verrier", "canal"), t: "verrier" };
      if (/factur/i.test(a.nom) && /mutuelle/i.test(a.nom)) return { titre: a.nom, liste: de("plateforme", "reglement"), t: "plateforme" };
      if (/prise en charge|tiers payant/i.test(a.nom) && !/annul|lentill|refus|d[ée]rog/i.test(a.nom)) return { titre: a.nom, liste: de("plateforme", "canal"), t: "plateforme" };
      return null;
    };
    const fa = facons(gs);
    const lignesFiche: { lab: string; v: string; etat: string; efg: string; fg: string }[] = !cible ? [] : [
      ...(cible.genre === "logiciel" ? [] : [{ lab: "Accès", v: `Magasin de test : ${cible.acces || "pas encore enregistré"}`, etat: "choisie par l’opticien", efg: "var(--nm-bleu)", fg: "var(--nm-texte)" }]),
      ...champsF(cible).map((c) => {
        const o = c.qui === "opticien", v = valeur(cible, c), e = etatChamp(cible, c);
        const perdue = estPerdue(cible, c);
        return { lab: c.nom, v: o ? choixTxt(cible, c) : v ? lisible(c, v) : perdue ? REPONSE_PERDUE : estLibre(c) ? "Rien pour l’instant : au fil de l’eau" : "À compléter dans la fiche", fg: o || v || (estLibre(c) && !perdue) ? "var(--nm-texte)" : "var(--nm-rouge)",
          etat: o ? "choisie par l’opticien" : !v ? "" : e === "pret" ? `${motQui(c.qui)} · confirmé` : `${motQui(c.qui)} · à confirmer`, efg: o ? "var(--nm-bleu)" : e === "pret" ? "var(--nm-ok)" : "var(--nm-ambre)" };
      }),
      ...chemins(cible).map((c) => { const e = etatChemin(c); return { lab: c.a.nom, v: c.ecrit ? `Chemin écrit en ${pl(c.a.nEtapes, "étape")}` : "Chemin à écrire pour ce logiciel", fg: c.ecrit ? "var(--nm-texte)" : "var(--nm-rouge)", etat: e === "pret" ? "essayé" : e === "conf" ? "à essayer" : "", efg: e === "pret" ? "var(--nm-ok)" : "var(--nm-ambre)" }; }),
    ];
    const NOMT: Partial<Record<GenreFiche, string>> = { plateforme: "plateforme", verrier: "verrier", logiciel: "logiciel" };
    const change = focus === "logiciel" ? "seul le chemin change" : "seules les réponses changent";
    const note = !focus ? "Ce parcours n’ouvre aucune plateforme, aucun verrier et aucun logiciel de la norme."
      : gs ? (lit ? `« ${gs.nom} » lit cette fiche. Changez de ${NOMT[focus]} : l’action reste la même, ${change}.` : `« ${gs.nom} » ne lit rien ici : elle est identique ${QUELQUE[focus]}.`)
      : `En clair : ce que ce parcours lit dans cette fiche. Cliquez sur une action pour voir sa part. Changez de ${NOMT[focus]} en haut : ${change}.`;
    const manque = (t: GenreFiche) => { const c = cibleDe(t); return c ? champsF(c).filter((x) => estVide(c, x)).length + chemins(c).filter((x) => !x.ecrit).length : 0; };
    const etatTxt = (t: GenreFiche) => { const c = cibleDe(t)!, nb = manque(t), nc = champsF(c).filter((x) => valeur(c, x) && !estConfirme(c, x)).length; return `fiche ${c.nom} : ${nb ? `${pl(nb, "réponse")} à compléter` : nc ? `${pl(nc, "réponse")} à confirmer` : "prête"}`; };
    ecranParcours = (
      <div className="nm-vue">
        <div className="nm-deux" style={{ gap: 22, padding: "14px clamp(16px, 2.4vw, 28px)" }}>
          <section className={st.flip ? "nm-inA" : "nm-inB"} style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: GRIS }}>{p.groupe}</p>
            <h1 style={{ fontSize: 26, lineHeight: 1.2, letterSpacing: "-.02em", margin: "0 0 2px" }}>{p.nom}</h1>
            <p style={{ fontSize: 15, color: GRIS, margin: "0 0 10px" }}>
              Ce parcours est fait d’actions déjà écrites dans Miya : rien n’est à réécrire.{p.nLibres > 0 ? ` Il contient aussi ${pl(p.nLibres, "étape écrite", "étapes écrites")} directement dans le parcours.` : ""}
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
              {(p.groupe === "Suivi automatique" || p.plans.length > 0) && rangee("Miya le lance toute seule :", <>
                {pilule(!p.plans.some((x) => x.actif), "Éteint", () => agir(async () => { for (const x of p.plans.filter((y) => y.actif)) await basculerPlanification(x.id, false); }), { minHeight: 30, padding: "3px 12px", fontSize: 13 })}
                {p.plans.map((x) => pilule(x.actif, x.libelle, () => agir(async () => { await basculerPlanification(x.id, !x.actif); return { toast: x.actif ? "" : `Ce suivi est lancé « ${x.libelle.toLowerCase()} », avec le robot du magasin de test.` }; }), { minHeight: 30, padding: "3px 12px", fontSize: 13 }))}
              </>)}
              {hasL && rangee("Essayer dans le logiciel :", cibles("logiciel"))}
              {hasP && rangee(hasL ? "avec la plateforme :" : "Essayer avec la plateforme :", cibles("plateforme"))}
              {hasV && rangee(hasP || hasL ? "et le verrier :" : "Essayer avec le verrier :", cibles("verrier"))}
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "grid", gridAutoFlow: "column", gridTemplateRows: `repeat(${Math.max(4, Math.ceil(ch.length / 2))}, auto)`, gridAutoColumns: "minmax(0, 1fr)", gap: "6px 14px", alignContent: "start", padding: 4 }}>
              {ch.map((a, i) => {
                const on = st.gsel === a.id, L = LOOK[a.essayee ? "pret" : "conf"];
                return (
                  <div key={`${a.id}-${i}`} style={{ position: "relative", display: "flex", alignItems: "center", gap: 6, padding: "3px 8px 3px 10px", borderRadius: 10, background: L.bg, outline: on ? "3px solid var(--nm-fort)" : "none", outlineOffset: 1 }}>
                    {i > 0 && <span aria-hidden style={{ position: "absolute", left: 15, top: 0, width: 12, height: 6, borderRadius: "0 0 6px 6px", background: "var(--nm-fond)" }} />}
                    {i < ch.length - 1 && <span aria-hidden style={{ position: "absolute", left: 15, bottom: -6, width: 12, height: 6, borderRadius: "0 0 6px 6px", background: L.bg, zIndex: 1 }} />}
                    <button onClick={() => poser1({ gsel: on ? "" : a.id, focus: "", toast: "" })} aria-pressed={on} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 9, textAlign: "left", minHeight: 38 }}>
                      <span style={{ flex: "none", width: 22, height: 22, borderRadius: "50%", background: L.dot, color: a.essayee ? "var(--nm-sur-fort)" : "var(--nm-ambre-texte)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11.5, fontWeight: 700 }}>{i + 1}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 14, fontWeight: 650, lineHeight: 1.25, color: L.fg }}>{a.nom}</span>
                        <span className="nm-c1" style={{ fontSize: 12, color: L.sub }}>{OU_ACTION[a.ou]} · {pl(a.nEtapes, "étape")}{a.essayee ? " · essayée" : ""}</span>
                      </span>
                    </button>
                    {on && <button className="nm-mini" onClick={() => router.push(a.href)} aria-label={`Ouvrir l’action ${a.nom}`} style={{ padding: "0 10px" }}>Ouvrir</button>}
                  </div>
                );
              })}
            </div>
            <button className="nm-btn" onClick={() => router.push(p.href)} style={{ flex: "none", marginTop: 10, alignSelf: "flex-start", borderStyle: "dashed" }}>Modifier la chaîne d’actions</button>
          </section>

          <aside aria-label="Ce que Miya lit dans la fiche" className="nm-cote" style={{ width: 420, maxWidth: "42%", padding: "14px 16px", alignSelf: "flex-start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {fa && fa.liste.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 8, paddingBottom: 10, borderBottom: "1px solid var(--nm-bord2)" }}>
                  <p style={{ margin: 0, fontSize: 16, fontWeight: 650, lineHeight: 1.3 }}>« {fa.titre} » : {fa.liste.length} façons de faire</p>
                  <p style={{ margin: "0 0 2px", fontSize: 13, lineHeight: 1.4, color: GRIS }}>Chaque façon est préparée une fois dans la norme. L’opticien reçoit celle qu’il a choisie à l’inscription ; il peut en changer pour une fiche précise.</p>
                  {fa.liste.map((n) => (
                    <div key={n} style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 6px 4px 12px", borderRadius: 10, background: LIBRE.bg, border: LIBRE.border }}>
                      <span className="nm-dot" style={{ background: LIBRE.dot }} />
                      <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: LIBRE.fg }}>{n}</span><span style={{ display: "block", fontSize: 12.5, color: LIBRE.sub }}>à relier à sa version de l’action</span></span>
                      <button className="nm-btn" onClick={() => router.push(gs!.href)} aria-label={`Préparer : ${n}`} style={{ flex: "none", minHeight: 34, padding: "5px 12px", fontSize: 13.5 }}>Préparer</button>
                    </div>
                  ))}
                </div>
              )}
              <p style={{ margin: "0 0 2px", fontSize: 16, fontWeight: 650, lineHeight: 1.3 }}>{cible ? `Ce que Miya lit dans la fiche ${cible.nom}` : "Ce parcours ne lit aucune fiche plateforme ou verrier"}</p>
              {lignesFiche.map((v) => (
                <div key={v.lab} style={{ padding: "2px 10px", borderRadius: 10, opacity: gs && !lit ? 0.35 : 1, transition: "opacity .25s" }}>
                  <span style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, fontWeight: 600, color: GRIS }}><span>{v.lab}</span><span style={{ color: v.efg }}>{v.etat}</span></span>
                  <span className="nm-c1" style={{ fontSize: 13.5, lineHeight: 1.4, color: v.fg }}>{v.v}</span>
                </div>
              ))}
              <p style={{ margin: "2px 0 0", fontSize: 13, lineHeight: 1.4, color: GRIS, background: "var(--nm-doux)", borderRadius: 10, padding: "8px 12px" }}>{note}</p>
              {cible && <button className="nm-btn" onClick={() => ouvrirFiche(cible.id)}>{etatF(cible) === "pret" ? "Revoir la fiche " : "Compléter la fiche "}{cible.nom}</button>}
            </div>
          </aside>
        </div>
        {pied(`${pl(nEss, "action essayée", "actions essayées")} sur ${ch.length}${types.filter((t) => t !== "logiciel").map((t) => ` · ${etatTxt(t)}`).join("")}`,
          <button className="nm-btn nm-dark" onClick={() => router.push(`${p.href}#essais`)}>Essayer dans le magasin de test</button>)}
      </div>
    );
  }

  // ---------- Vu par un opticien qui s'inscrit : ses réponses générales lui donnent la bonne façon par défaut
  let ecranInscrit: React.ReactNode = null;
  if (st.vue === "inscrit") {
    fil = "Former Miya · un opticien s’inscrit";
    const de = (genre: GenreFiche, cle: string) => (d.champs.find((c) => c.genre === genre && c.cle === cle)?.options ?? []).filter((o) => !HORS_LISTE.includes(o));
    const pill = (k: string, n: string) => { const on = st.insc[k] === n; return pilule(on, n, () => poser1({ insc: { ...st.insc, [k]: on ? "" : n }, toast: "" }), { minHeight: 40, padding: "6px 14px" }); };
    const ATT = "En attente de sa réponse : Miya ne choisit pas à sa place.";
    const il = LOGS.find((x) => x.nom === st.insc.log);
    const recu = (t: string, texte: string, L: Look) => (
      <div key={t} style={{ flex: "none", display: "flex", alignItems: "flex-start", gap: 10, padding: "7px 12px", borderRadius: 10, background: L.bg, border: L.border }}>
        <span className="nm-dot" style={{ background: L.dot, marginTop: 6 }} />
        <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontSize: 14, fontWeight: 650, lineHeight: 1.3, color: L.fg }}>{t}</span><span style={{ display: "block", fontSize: 13, lineHeight: 1.4, color: L.sub }}>{texte}</span></span>
      </div>
    );
    const csl = il ? chemins(il) : [], nEcrits = csl.filter((c) => c.ecrit).length, el = il ? etatF(il) : "trou";
    const facon = (k: string, nom: string) => { const c = st.insc[k]; return recu(nom, !c ? ATT : `Façon « ${c} » : à relier à sa version de l’action dans la norme, pour qu’il la reçoive par défaut.`, c ? LOOK.trou : LIBRE); };
    const question = (n: string) => <p style={{ margin: "16px 0 6px", fontSize: 15.5, fontWeight: 650 }}>{n}</p>;
    const GA: GenreFiche[] = (["plateforme", "mutuelle", "verrier", "autre"] as GenreFiche[]).filter((x) => LISTE[x].length);
    const gA = GA.includes(st.insc.genre as GenreFiche) ? (st.insc.genre as GenreFiche) : GA[0];
    const fA = gA ? (LISTE[gA].find((x) => x.id === st.insc.fiche) ?? LISTE[gA][0]) : undefined;
    const csA = fA ? champsF(fA) : [], vusA = csA.filter((c) => c.qui !== "tous"), susA = csA.filter((c) => c.qui === "tous");
    const faux = (t: string) => <span key={t} style={{ display: "flex", alignItems: "center", minHeight: 42, padding: "8px 14px", border: "1.5px solid var(--nm-bord)", borderRadius: 12, background: "var(--nm-carte)", color: "var(--nm-gris2)", fontSize: 14.5 }}>{t}</span>;
    const numerotees = (l: string[]) => (
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 5 }}>
        {l.map((n, i) => (
          <li key={`${i}-${n}`} style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--nm-carte)", border: "1px solid var(--nm-bord)", borderRadius: 12, padding: "5px 10px" }}>
            <span style={{ flex: "none", width: 24, height: 24, borderRadius: "50%", background: "var(--nm-fort)", color: "var(--nm-sur-fort)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>{i + 1}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, lineHeight: 1.35 }}>{n}</span>
          </li>
        ))}
      </ol>
    );
    // Une question telle que l'opticien la voit (vu = true), ou une règle que Miya applique sans lui demander
    const carteA = (c: ChampNorme, vu: boolean) => {
      const f = fA!, v = valeur(f, c), sel = itemsDe(f, c), o = optsDe(f, c), liste = c.type === "etapes" || c.type === "carnet";
      const tag = c.qui === "opticien" ? "il répond" : c.qui === "defaut" ? (v ? "déjà rempli, il peut changer" : "pas de réponse par défaut") : v ? "il ne voit pas la question" : estLibre(c) ? "rien pour l’instant" : "à compléter dans la norme";
      const tfg = c.qui === "opticien" ? "var(--nm-bleu)" : c.qui === "tous" && !v && !estLibre(c) ? "var(--nm-rouge)" : v ? "var(--nm-ok)" : GRIS;
      return (
        <div key={c.id} style={{ background: vu ? "var(--nm-carte)" : "var(--nm-doux2)", border: `1px solid ${vu ? "var(--nm-bord)" : "var(--nm-bord2)"}`, borderRadius: 14, padding: "12px 14px" }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 650, lineHeight: 1.3 }}>{vu ? c.question || `${c.nom} ?` : c.nom}</span>
            <span style={{ flex: "none", fontSize: 12.5, fontWeight: 600, color: tfg }}>{tag}</span>
          </div>
          {liste ? (lignes(v).length ? numerotees(lignes(v)) : vu ? faux(c.type === "carnet" ? "Il ajoute ses cas un par un" : "Il ajoute ses étapes une par une") : <span className="nm-mu">{c.type === "carnet" ? "Aucun cas noté pour l’instant." : "Aucune étape écrite pour l’instant."}</span>)
            : vu && o.length ? <div className="nm-wrap">{o.map((n) => { const on = c.qui === "defaut" && sel.includes(n); return <span key={n} className="nm-chip" style={{ minHeight: 36, padding: "5px 14px", fontSize: 14, background: on ? "var(--nm-fort)" : "var(--nm-carte)", color: on ? "var(--nm-sur-fort)" : "var(--nm-texte)", border: on ? "1.5px solid var(--nm-fort)" : "1.5px solid var(--nm-bord)" }}>{n}</span>; })}</div>
            : vu ? faux(c.qui === "defaut" && v ? v : "Sa réponse")
            : v ? <span style={{ fontSize: 14.5, lineHeight: 1.4 }}>{v}</span> : <span className="nm-mu">Rien d’écrit dans la norme.</span>}
        </div>
      );
    };
    const TITRE: Record<string, string> = { plateforme: "Plateformes", mutuelle: "Mutuelles", verrier: "Verriers", autre: "Autres sites" };
    ecranInscrit = (
      <div className="nm-vue">
        <div className="nm-deux" style={{ gap: 28, padding: "16px clamp(16px, 3vw, 44px)", alignItems: "stretch" }}>
          <main className={st.flip ? "nm-inA" : "nm-inB"} style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "auto" }}>
            {sur("Vu par un opticien qui s’inscrit")}
            <h1 style={{ fontSize: 29, lineHeight: 1.2, letterSpacing: "-.03em", margin: "0 0 6px" }}>Il répond une fois, Miya lui donne les bonnes fiches</h1>
            <p style={{ fontSize: 15.5, color: GRIS, margin: 0, maxWidth: 720 }}>Ces questions générales sont posées à l’inscription. Rien n’est rempli d’avance et rien ne vient du magasin de test.</p>
            {question("1 · Quel logiciel utilisez-vous ?")}
            <div className="nm-wrap">{LOGS.map((x) => pill("log", x.nom))}</div>
            {question("2 · Comment commandez-vous vos verres ?")}
            <div className="nm-wrap">{de("verrier", "canal").map((n) => pill("canal", n))}</div>
            {question("3 · Comment faites-vous vos demandes de prise en charge ?")}
            <div className="nm-wrap">{de("plateforme", "canal").map((n) => pill("pec", n))}</div>
            <p style={{ margin: "22px 0 4px", fontSize: 15.5, fontWeight: 650 }}>4 · Ensuite, pour chaque fiche, voici son questionnaire</p>
            <p className="nm-mu" style={{ margin: "0 0 8px", maxWidth: 720 }}>Choisissez une fiche : vous voyez les questions comme l’opticien les verra, puis ce que Miya sait déjà sans lui demander.</p>
            <div className="nm-wrap" style={{ marginBottom: 6 }}>{GA.map((x) => pilule(x === gA, TITRE[x], () => poser1({ insc: { ...st.insc, genre: x, fiche: "" }, toast: "" }), { minHeight: 34, padding: "4px 12px", fontSize: 13.5 }))}</div>
            <div className="nm-wrap" style={{ marginBottom: 12 }}>{LISTE[gA].map((x) => {
              const on = x.id === fA?.id;
              return <button key={x.id} className="nm-chip" aria-pressed={on} onClick={() => poser1({ insc: { ...st.insc, fiche: x.id }, toast: "" })} style={{ background: on ? "var(--nm-doux)" : "var(--nm-carte)", color: "var(--nm-texte)", border: on ? "2px solid var(--nm-fort)" : "1.5px solid var(--nm-bord)" }}>{x.nom}</button>;
            })}</div>
            {fA && (
              <div style={{ maxWidth: 720, display: "flex", flexDirection: "column", gap: 8, paddingBottom: 8 }}>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: GRIS }}>Ce que l’opticien voit pour {fA.nom} · {pl(vusA.length + 1, "question")}</p>
                <div style={{ background: "var(--nm-carte)", border: "1px solid var(--nm-bord)", borderRadius: 14, padding: "12px 14px" }}>
                  <p style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 650, lineHeight: 1.3 }}>Votre accès à {fA.nom}</p>
                  <div style={{ display: "grid", gridTemplateColumns: DEUX, gap: 8 }}>{faux("Identifiant")}{faux("Mot de passe")}</div>
                </div>
                {vusA.map((c) => carteA(c, true))}
                <p style={{ margin: "10px 0 0", fontSize: 13, fontWeight: 600, color: GRIS }}>Ce que Miya sait déjà, sans lui demander · {susA.length}</p>
                {susA.length ? susA.map((c) => carteA(c, false)) : <p className="nm-mu" style={{ margin: 0 }}>Aucune règle générale pour ce genre de fiche.</p>}
              </div>
            )}
          </main>
          <aside aria-label="Ce que cet opticien reçoit" className="nm-cote" style={{ width: 420, maxWidth: "42%", padding: "14px 18px", display: "flex", flexDirection: "column", gap: 6, margin: "auto 0" }}>
            <p style={{ margin: "0 0 2px", fontSize: 18, fontWeight: 650, lineHeight: 1.25 }}>Ce que cet opticien reçoit</p>
            {recu("Ses chemins dans le logiciel", !il ? ATT : !csl.length ? `Fiche ${il.nom} : aucune action ne se fait encore dans un logiciel.` : `Fiche ${il.nom} : ${el === "pret" ? "tous les chemins sont écrits et essayés." : nEcrits === csl.length ? "les chemins sont écrits, encore à essayer." : `${nEcrits} chemin${nEcrits > 1 ? "s" : ""} écrit${nEcrits > 1 ? "s" : ""} sur ${csl.length} : le reste est à écrire dans la norme.`}`, il ? LOOK[el] : LIBRE)}
            {facon("canal", "Commander les verres")}
            {facon("pec", "Tiers payant et prise en charge")}
            <p style={{ margin: "4px 0 0", fontSize: 13, lineHeight: 1.4, color: GRIS, background: "var(--nm-doux)", borderRadius: 10, padding: "8px 12px" }}>Sa réponse générale donne la façon par défaut. S’il fait autrement pour un verrier ou une plateforme précise, il le dit dans sa fiche et cette réponse l’emporte.</p>
          </aside>
        </div>
        {pied("Tant que l’opticien n’a pas répondu, Miya ne choisit pas à sa place.", <button className="nm-btn" onClick={() => poser1({ insc: {}, toast: "" })}>Tout effacer</button>)}
      </div>
    );
  }

  const vue: Vue = ecranFiche ? "fiche" : ecranParcours ? "parcours" : ecranInscrit ? "inscrit" : "plateau";
  const titreCol = (n: string, cpt: string, desc: string) => (<>
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}><h2 style={{ margin: 0, fontSize: 18 }}>{n}</h2><span style={{ fontSize: 13, fontWeight: 600, color: GRIS }}>{cpt}</span></div>
    <p className="nm-mu nm-desc" style={{ margin: "2px 0 10px" }}>{desc}</p>
  </>);
  const groupeF = (titre: string, g: GenreFiche, liste: FicheNorme[], premier?: boolean) => (<>
    <p className="nm-grp" style={premier ? { marginTop: 0 } : undefined}>{titre}</p>
    <div className="nm-wrap">{liste.map(chipF)}{d.pret && <button className="nm-chip nm-plus" onClick={() => nouvelle(g)} aria-label={`Ajouter : ${GENRES_FICHE[g]}`} style={{ opacity: lies ? 0.35 : 1 }}>+ Ajouter</button>}</div>
  </>);
  const groupeG = (titre: string, liste: ActionNorme[], premier?: boolean, fin?: React.ReactNode) => (liste.length || fin ? <>
    <p className="nm-grp" style={premier ? { marginTop: 0 } : undefined}>{titre} · {liste.length}</p>
    <div className="nm-wrap">{liste.map(chipG)}{fin}</div>
  </> : null);
  const groupeP = (titre: string, groupe: string, premier?: boolean) => { const l = d.parcours.filter((p) => p.groupe === groupe); return l.length ? <>
    <p className="nm-grp" style={premier ? { marginTop: 0 } : undefined}>{titre}</p>{l.map((p) => rowP(p.id))}
  </> : null; };
  const suivis = d.parcours.filter((p) => p.groupe === "Suivi automatique"), nAll = suivis.filter((p) => p.plans.some((x) => x.actif)).length;
  const resteAut = (d.connus.autre ?? []).filter((s) => !existe("autre", s[0])).length;
  const gLog = d.actions.filter((a) => a.ou === "logiciel"), gPlat = d.actions.filter((a) => a.ou === "plateforme"), gAut = d.actions.filter((a) => a.ou === "verrier" || a.ou === "dossier");

  return (
    <div className="nm" id="norme" ref={racine} style={{ height: haut ? `calc(100dvh - ${haut}px)` : "100dvh" }} aria-busy={enCours}>
      <header className="nm-tete">
        <span style={{ fontSize: 15, fontWeight: 650, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{fil}</span>
        <span style={{ flex: 1 }} />
        {vue === "plateau" && <button className="nm-btn" onClick={() => maj({ vue: "inscrit", sel: "" })} style={{ flex: "none", minHeight: 40, padding: "6px 14px", fontSize: 14, whiteSpace: "nowrap" }}>Voir comme un opticien qui s’inscrit</button>}
        {/* Le suivi des vraies inscriptions n'a pas encore d'entrée dans le menu : on y va d'ici */}
        {vue === "plateau" && <Link href="/espace/admin/inscriptions" className="nm-btn" style={{ flex: "none", minHeight: 40, padding: "6px 14px", fontSize: 14, whiteSpace: "nowrap" }}>Suivi des inscriptions</Link>}
        <div className="nm-jauge" aria-hidden>
          <span style={{ width: `${pcV}%`, background: "var(--nm-ok)", transition: "width .5s" }} />
          <span style={{ width: `${pcA}%`, background: "var(--nm-ambre-point)", transition: "width .5s" }} />
        </div>
        <span className="nm-mot"><span className="nm-dot" style={{ background: "var(--nm-ok)" }} />{pcV} % confirmé</span>
        <span className="nm-mot nm-m2"><span className="nm-dot" style={{ background: "var(--nm-ambre-point)" }} />{pcA} % à relire</span>
        <span className="nm-mot nm-m3"><span className="nm-dot" style={{ background: "var(--nm-carte)", border: "1.5px dashed var(--nm-gris2)", boxSizing: "border-box" }} />{pcT} % à compléter</span>
      </header>

      {st.toast && <p className="nm-toast nm-pop" aria-live="polite">{st.toast}</p>}

      {vue === "plateau" && (
        <div className="nm-vue">
          <div className="nm-plateau">
            <div style={{ position: "relative", minHeight: 0, display: "flex" }}>
              <section className="nm-col" aria-label="Les fiches" style={{ flex: 1 }}>
                {titreCol("1 · Les fiches", `${nFPret} ${nFPret > 1 ? "prêtes" : "prête"} sur ${FOBL.length}`, "Avec quoi Miya travaille. Vous y écrivez la norme, une fois, pour tous les opticiens.")}
                {groupeF(`Logiciels · ${LOGS.length}`, "logiciel", LOGS, true)}
                {groupeF(`Plateformes de tiers payant · ${PLATS.length}`, "plateforme", PLATS)}
                {groupeF(`Mutuelles · ${MUTS.length}`, "mutuelle", MUTS)}
                {groupeF(`Verriers · ${VERS.length}`, "verrier", VERS)}
                {groupeF(`Autres · ${AUTS.length ? `${pl(AUTS.length, "fiche")}, ` : ""}${resteAut ? `${pl(resteAut, "site enregistré", "sites enregistrés")} à ranger` : "tout est rangé"}`, "autre", AUTS)}
              </section>
              <span className="nm-fleche" aria-hidden>→</span>
            </div>
            <div style={{ position: "relative", minHeight: 0, display: "flex" }}>
              <section className="nm-col" aria-label="Les actions" style={{ flex: 1 }}>
                {titreCol("2 · Les actions", `${nGEss} ${nGEss > 1 ? "essayées" : "essayée"} sur ${d.actions.length}`, "Ce que Miya sait faire. Écrites une seule fois : le chemin vient du logiciel, les réponses viennent des fiches.")}
                {groupeG("Dans le logiciel", gLog, true)}
                {groupeG("Chez la plateforme ou la mutuelle", gPlat, !gLog.length)}
                {groupeG("Ailleurs", gAut, !gLog.length && !gPlat.length, <button className="nm-chip nm-plus" onClick={() => router.push("/espace/admin/taches?action=creer&type=mini")} style={{ opacity: lies ? 0.35 : 1 }}>+ Apprendre une action à Miya</button>)}
              </section>
              <span className="nm-fleche" aria-hidden>→</span>
            </div>
            <section className="nm-col" aria-label="Les parcours">
              {titreCol("3 · Les parcours", `${nPPret} ${nPPret > 1 ? "prêts" : "prêt"} sur ${d.parcours.length}`, "Les actions mises bout à bout. Vous assemblez, sans rien réécrire.")}
              {groupeP(`Nouvelle vente · ${d.parcours.filter((p) => p.groupe === "Nouvelle vente").length}`, "Nouvelle vente", true)}
              {groupeP(`Boutons du dossier · ${d.parcours.filter((p) => p.groupe === "Bouton du dossier").length}`, "Bouton du dossier")}
              {groupeP(`Suivis automatiques · ${suivis.length}${nAll ? `, ${pl(nAll, "allumé")}` : ", éteints aujourd’hui"}`, "Suivi automatique")}
            </section>
          </div>
          <footer className="nm-pied">
            <div style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontWeight: 650, fontSize: 15.5 }}>{det.t}</span><span className="nm-c2" style={{ color: GRIS, fontSize: 14, lineHeight: 1.4 }}>{det.d}</span></div>
            {det.l2 && <button className="nm-btn" onClick={det.go2} style={{ flex: "none" }}>{det.l2}</button>}
            {det.l1 && <button className="nm-btn nm-dark" onClick={det.go1} style={{ flex: "none" }}>{det.l1}</button>}
          </footer>
        </div>
      )}
      {vue === "fiche" && ecranFiche}
      {vue === "parcours" && ecranParcours}
      {vue === "inscrit" && ecranInscrit}
    </div>
  );
}
