"use client";

import { ArrowLeftRight, Check, ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Fragment, isValidElement, useActionState, useEffect, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from "react";
import { CAS_PARTICULIERS, raccourciVente, reglagesDuChoix, type ChoixPropose } from "@/lib/departs";
import { cleExigence, DOCS_DEPART, INFOS_DEPART, niveauxDemandes, type NiveauDemande } from "@/lib/points-depart";
import {
  CHOIX_ARTICLES, CHOIX_VISITE, CLASSEMENTS, COULEURS_TRANSITION, COUVERTURES, DEBUTS, DEVIS_SIGNE, EQUIPEMENTS_DETAIL, EQUIPEMENTS_VENTE,
  ETATS_DEVIS, PRIORITES, QUI_FAIT, RESPONSABLES_VERRES, SUITES_APRES_ACCORD, TYPES_OPTIQUES, TYPES_PIECE_VENTE,
  CONDITIONS_VENTE, type ChoixVente,
} from "@/lib/vente";
import { libelleClassement, type HabitudesVente, type OrganismesVente } from "@/lib/vente-habitudes";
import {
  CHAMPS_VENTE, existantDuChoix, pagesVisibles, RUBRIQUES_VENTE, rubriqueDePage, typePieceDevine, type IdChamp, type IdPage,
} from "@/lib/vente-formulaire";
import {
  LIMITE_ENVOI, messageChampBloquant, messageDocumentsManquants, poidsEnvoi, raisonChampInvalide, tailleEnClair, typesPiecesEnvoyees,
} from "@/lib/envoi-formulaire";
import { LIMITE_DOCUMENT, messageDocumentTropLourd } from "@/lib/envoi-direct";
import { envoyerLesLourdsAPart, messageApresEchec } from "@/lib/envoi-navigateur";
import { LienReconnexion } from "@/components/LienReconnexion";
import { titreRubrique, type VenteReglee } from "@/lib/formulaire-vente";
import { aCompleter, CHAMPS_CONVERSATION, nomDEnvoi, organismeDuClient, type IdLu } from "@/lib/vente-conversation";
import { alleger, PiecesJointes } from "@/components/PiecesJointes";
import { ChoixMutuelle } from "@/components/ChoixMutuelle";
import { aideAccesMutuelle, mutuelleDeLaListe } from "@/lib/mutuelles-liste";
import { lancerVente, type EtatVente } from "../actions";
import { ChampVente, type MarqueHabitude } from "./ChampVente";
import { useVenteReglee } from "./contexte-vente";
import { QuestionsAjoutees } from "./QuestionsAjoutees";
import { Rangee, ranger } from "./Rangee";
import { CommandeVerres } from "./CommandeVerres";
import { Mesures } from "./Mesures";
import { ContexteMiya, type MarqueMiya, type PreremplissageVente } from "./contexte-conversation";
import { pieceDejaLa, type PaireEnregistree, type ValeursDossier } from "@/lib/changer-tache";
import type { RegleMixteLot } from "@/lib/vente-lot";

/** Un choix de « Où en est le dossier ? » tel que le magasin le voit (choixPourMagasin : code et lignes de la créatrice). */
export type DepartVente = ChoixPropose;
export type DonneesVente = {
  idVente: string; departs: DepartVente[]; habitudes: HabitudesVente; organismes: OrganismesVente;
  /** Réglages publiés par la créatrice (sans ses consignes pour Miya) ; absents ou null : le formulaire d'origine. */
  formulaire?: VenteReglee | null;
  /** « Voir comme l'opticien » (créatrice) : le vrai formulaire, sans aucun envoi possible. */
  apercu?: boolean;
  /** Sous-page ouverte d'abord (aperçu de la créatrice, « Modifier » d'un dossier). */
  pageInitiale?: IdPage;
  /** « Changer de tâche » : le dossier sur lequel les boutons agissent, et ce qu'il sait déjà. */
  dossier?: DossierAChanger;
  /** Point de départ choisi à l'ouverture (« Changer de tâche » : la tâche actuelle ou celle proposée). */
  choixInitial?: string;
  /** « Plusieurs dossiers » : les plateformes réglées pour un même client en lunettes et en lentilles (La norme). */
  reglesMixte?: RegleMixteLot[];
};

/** Le dossier rouvert par « Changer de tâche » (lib/changer-tache-serveur.ts). */
export type DossierAChanger = {
  id: string; titre: string; tacheActuelle: string; choixActuel: string;
  /** Valeurs du dossier par nom d'envoi (préremplissage). */
  valeurs: ValeursDossier;
  /** Noms et types des pièces déjà rangées dans le dossier (elles restent, rien n'est à redéposer). */
  pieces: string[]; typesPieces: string[];
  /** Paires de verres enregistrées (« Miya commande les verres »). */
  paires?: PaireEnregistree[];
};

const I = { size: 20, strokeWidth: 1.75, "aria-hidden": true } as const;
const libelleDe = (l: readonly { id: string; label: string }[], id: string) => l.find((x) => x.id === id)?.label ?? id;
const cle = (s: string) => s.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Les valeurs du formulaire à l'instant (première valeur de chaque nom), pour le résumé et les habitudes. */
function lire(form: HTMLFormElement) {
  const v: Record<string, string> = {};
  // Réponses aux questions ajoutées par la créatrice (toutes les valeurs : un choix multiple en a plusieurs)
  const ajouts: Record<string, string[]> = {};
  let pieces = 0;
  // Le document le plus lourd (au-delà de 20 Mo, même l'envoi à part le refuserait)
  let plusLourd: { nom: string; taille: number; cle: string } | null = null;
  const f = new FormData(form);
  for (const [k, x] of f) {
    if (typeof x !== "string") {
      if (x.size > 0) pieces++;
      if (x.size > (plusLourd?.taille ?? 0)) plusLourd = { nom: x.name, taille: x.size, cle: k };
      continue;
    }
    if (k.startsWith("ajout:") && x.trim()) (ajouts[k.slice(6)] ??= []).push(x);
    if (!(k in v)) v[k] = x;
  }
  // Le type de chaque pièce déposée, rangé comme le serveur le range (« Ordonnance lunettes » compte pour « Ordonnance »,
  // y compris celle déposée dans son propre champ pour des lunettes avec lentilles)
  const typesPieces = typesPiecesEnvoyees(f);
  // Ce que pèse l'envoi (au-delà de la limite de l'hébergeur, les documents les plus lourds partent à part)
  const poids = poidsEnvoi(f);
  return { v, pieces, typesPieces, ajouts, poids, plusLourd };
}

/** Ce qui empêche l'envoi : le message, la sous-page où le corriger, et le champ à montrer. */
type Blocage = { texte: string; page: IdPage; element: HTMLElement | null };
const PAGE_BOUTONS: IdPage = "recapitulatif.lancement";

/** Un champ du formulaire qui ne passe pas les contrôles du navigateur (requis vide, date incomplète…). */
function premierInvalide(f: HTMLFormElement) {
  return Array.from(f.elements).find((el): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) && !el.checkValidity());
}
/** Le libellé affiché du champ (habillage commun, question ajoutée, ou son étiquette). */
function libelleAffiche(el: HTMLElement): string {
  const porte = el.closest<HTMLElement>("[data-libelle]")?.dataset.libelle;
  if (porte) return porte;
  const etiquette = (el as HTMLInputElement).labels?.[0]?.textContent ?? el.getAttribute("aria-label") ?? "";
  return etiquette.trim().replace(/\s+/g, " ");
}
/** Encadre le champ à corriger (et retire l'encadré précédent du formulaire ; sans champ, retire seulement). */
function signaler(f: HTMLFormElement, el: HTMLElement | null) {
  f.querySelectorAll("[data-a-corriger]").forEach((x) => x.removeAttribute("data-a-corriger"));
  const zone = el?.closest<HTMLElement>("[data-libelle]") ?? el?.closest<HTMLElement>("label, fieldset");
  zone?.setAttribute("data-a-corriger", "");
}

/**
 * Nouvelle vente, « Un dossier à la fois » : « Où en est le dossier ? », puis les six rubriques, une sous-page à la fois.
 * `prerempli` (mode « Conversation avec Miya ») : les valeurs comprises par Miya pour UN client, ses pièces, rien d'autre.
 * Elles ne sont que des valeurs de départ : mêmes champs, mêmes contrôles, et rien ne part sans un bouton du récapitulatif.
 */
export function FormulaireVente({ donnees, prerempli = null }: { donnees: DonneesVente; prerempli?: PreremplissageVente | null }) {
  const { idVente, departs, habitudes: h, organismes: o, apercu = false, dossier = null } = donnees;
  const reglee = useVenteReglee();
  // L'action, protégée : les documents trop lourds pour l'hébergeur partent d'abord à part (un scan de 5 Mo passe) ;
  // un envoi qui échoue avant d'arriver à Miya (connexion coupée ou expirée, délai dépassé) devient un message près
  // des boutons, jamais une page d'erreur. La redirection d'un envoi réussi (vers la mission ou le dossier) passe telle quelle.
  const [etat, action, pending] = useActionState<EtatVente, FormData>(async (avant, envoi) => {
    let poids = poidsEnvoi(envoi);
    try {
      const pret = await envoyerLesLourdsAPart(envoi);
      if ("erreur" in pret) return { erreur: pret.erreur };
      poids = poidsEnvoi(pret.formulaire);
      return await lancerVente(avant, pret.formulaire);
    } catch (e) {
      unstable_rethrow(e);
      return { erreur: await messageApresEchec(e, poids) };
    }
  }, null);
  // La page est prête une fois chargée dans le navigateur : avant, les boutons restent grisés (un clic ne ferait rien)
  const [pret, setPret] = useState(false);
  useEffect(() => setPret(true), []);
  const form = useRef<HTMLFormElement>(null);
  // Valeurs de départ de la conversation (vides sans conversation : le formulaire d'origine)
  // « Changer de tâche » : ce que le dossier sait déjà sert de valeurs de départ, comme une conversation (sans « Lu par Miya »)
  const depuisDossier = dossier ? Object.fromEntries(Object.entries(dossier.valeurs).flatMap(([k, x]) => (typeof x === "string" ? [[k, x]] : []))) : null;
  const lu: Record<string, string> = prerempli?.client.valeurs ?? depuisDossier ?? {};
  const orgLu = prerempli ? organismeDuClient(lu, o) : dossier ? organismeDuDossier(lu, o) : null;
  // Un nom lu (« mgen ») prend l'écriture de la liste (« MGEN ») : il y est choisi ; un nom hors liste reste tel quel
  const org = orgLu && { ...orgLu, mutuelle: mutuelleDeLaListe(orgLu.mutuelle, o.mutuelles)?.nom ?? orgLu.mutuelle };
  const choixLu = prerempli?.client.choix && departs.some((d) => d.id === prerempli.client.choix && d.disponible) ? prerempli.client.choix : "";
  const [page, setPage] = useState<IdPage>(donnees.pageInitiale ?? "depart.choix");
  const [choix, setChoix] = useState(choixLu || (donnees.choixInitial ?? ""));
  // Tâche choisie par Miya d'après la conversation : à confirmer (« C'est bien cette tâche ») avant de préparer ou de
  // confier, tant que l'opticien ne l'a pas choisie lui-même dans « Où en est le dossier ? »
  const [choisiParOpticien, setChoisiParOpticien] = useState(false);
  const [tacheConfirmee, setTacheConfirmee] = useState(false);
  // La case « C'est bien cette tâche » juste au-dessus des boutons (la même valeur que celle du haut du récapitulatif)
  const caseConfirmer = useRef<HTMLInputElement>(null);
  // « Changer de tâche » : la réponse enregistrée à « La commande est-elle déjà partie ? » (choix 5), sinon « Je ne sais pas »
  const [commandePartie, setCommandePartie] = useState((choixLu || donnees.choixInitial) === "commande" ? lu.commande_partie ?? "" : "");
  const [type, setType] = useState<string>(lu.type ?? "Lunettes");
  const [optique, setOptique] = useState<string>(lu.type_optique ?? TYPES_OPTIQUES[0]);
  const [avecLentilles, setAvecLentilles] = useState(lu.avec_lentilles === "on");
  const [couverture, setCouverture] = useState<string>(lu.couverture ?? h.couverture);
  const [garanties, setGaranties] = useState(dossier ? lu.rechercher_garanties ?? "" : "");
  const [mutuelle, setMutuelle] = useState(org?.mutuelle ?? "");
  const [plateforme, setPlateforme] = useState(org?.plateforme ?? o.inconnue);
  const [plateformeTouchee, setPlateformeTouchee] = useState(org?.touchee ?? false);
  const [deuxieme, setDeuxieme] = useState(!!(lu.mutuelle2 || lu.adherent2));
  // Comme la mutuelle principale : un nom lu (« mgen ») prend l'écriture de la liste, aussi dans les valeurs de départ
  // (la marque « Lu par Miya » compare la valeur affichée à celle-ci)
  const mutuelle2Lue = lu.mutuelle2 ? mutuelleDeLaListe(lu.mutuelle2, o.mutuelles)?.nom ?? lu.mutuelle2 : "";
  const [mutuelle2, setMutuelle2] = useState(mutuelle2Lue);
  const selectPlateforme2 = useRef<HTMLSelectElement>(null);
  const [responsable, setResponsable] = useState<string>(lu.responsable_verres ?? h.responsable);
  const [transition, setTransition] = useState(lu.transition ?? "Non");
  const [instant, setInstant] = useState<ReturnType<typeof lire>>({ v: {}, pieces: 0, typesPieces: [], ajouts: {}, poids: 0, plusLourd: null });
  // Ce qui a empêché le dernier clic sur un bouton d'envoi : affiché en haut de la sous-page ouverte, ou juste
  // au-dessus des boutons dans le récapitulatif ; il disparaît dès que c'est corrigé
  const [alerte, setAlerte] = useState<{ texte: string; mode: string; bouton: string } | null>(null);
  const relire = () => { if (form.current) setInstant(lire(form.current)); };
  // « Ordonnance lunettes » et « Ordonnance lentilles » : le nom du fichier choisi dans chaque champ (pour « Retirer »)
  const [ordonnances, setOrdonnances] = useState<Record<string, string>>({});
  /** « Ordonnance lunettes » et « Ordonnance lentilles » : une photo est allégée comme les autres pièces. */
  async function allegerOrdonnance(e: ChangeEvent<HTMLInputElement>) {
    const champ = e.currentTarget;
    const fichier = champ.files?.[0];
    setOrdonnances((o) => ({ ...o, [champ.name]: fichier?.name ?? "" }));
    if (fichier) {
      const leger = await alleger(fichier);
      if (leger !== fichier && champ.files?.[0] === fichier) {
        const dt = new DataTransfer();
        dt.items.add(leger);
        champ.files = dt.files;
      }
    }
    relire();
  }
  /** Un des deux champs d'ordonnance, avec « Retirer » une fois un fichier choisi. */
  const champOrdonnance = (nom: "ordonnance_lunettes" | "ordonnance_lentilles") => <>
    <input type="file" name={nom} accept="image/*,application/pdf" onChange={allegerOrdonnance} />
    {ordonnances[nom] && <button type="button" className="link vente-retirer" onClick={() => retirerOrdonnance(nom)}>Retirer « {ordonnances[nom]} »</button>}
  </>;
  /** Retire le fichier choisi dans un des deux champs d'ordonnance (ils n'ont pas de liste de pièces). */
  function retirerOrdonnance(nom: string) {
    const champ = form.current?.elements.namedItem(nom);
    if (champ instanceof HTMLInputElement) champ.value = "";
    setOrdonnances((o) => ({ ...o, [nom]: "" }));
    relire();
  }
  useEffect(relire, [page, choix, type, couverture, responsable, plateforme, deuxieme]);
  const v = instant.v;
  // Après une réponse du serveur (une erreur à corriger), React vide le formulaire : la saisie est gardée, sinon un nouvel
  // envoi enregistrerait une fiche presque vide (et, pour « Changer de tâche », l'écrirait dans le dossier). Écouteur du
  // navigateur : React ignore ses propres gestionnaires pendant qu'il applique ce changement.
  // Écouté avant les autres (phase de capture) : les pièces jointes voient que la remise à zéro est annulée et restent.
  useEffect(() => {
    const f = form.current;
    if (!f) return;
    const garder = (e: Event) => e.preventDefault();
    f.addEventListener("reset", garder, true);
    return () => f.removeEventListener("reset", garder, true);
  }, []);

  // Conversation : les champs non pilotés reçoivent leur valeur une fois, à l'ouverture ; les pièces du client rejoignent
  // « Documents » comme si l'opticien les avait déposées. Une valeur sans champ affiché pour ce départ est montrée à part.
  const [nonPlaces, setNonPlaces] = useState<string[]>([]);
  const [initiales, setInitiales] = useState<Record<string, string>>({});
  const prerempliPose = useRef(false);
  useEffect(() => {
    const f = form.current;
    // Une seule fois, même si l'effet est rejoué (mode strict en développement) : les pièces ne sont jamais déposées deux fois
    if (!prerempli || !f || prerempliPose.current) return;
    prerempliPose.current = true;
    const valeurs: Record<string, string> = { ...prerempli.client.valeurs, ...(org ? { mutuelle: org.mutuelle, plateforme: org.plateforme } : {}),
      ...(org?.plateformeAutre ? { plateforme_autre: org.plateformeAutre } : {}), ...(mutuelle2Lue ? { mutuelle2: mutuelle2Lue } : {}) };
    setInitiales(valeurs);
    const restes: string[] = [];
    for (const [nom, valeur] of Object.entries(valeurs)) {
      if (PILOTES.has(nom)) continue;
      const el = f.elements.namedItem(nom);
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) el.value = valeur;
      else restes.push(nom);
    }
    setNonPlaces(restes);
    if (prerempli.pieces.length) {
      const selection = f.querySelector<HTMLInputElement>('[data-champ="documents.pieces"] input[type=file]:not([name])');
      if (selection) {
        const dt = new DataTransfer();
        prerempli.pieces.forEach((p) => dt.items.add(p.fichier));
        selection.files = dt.files;
        selection.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    relire();
    // Une seule fois : le formulaire est remonté (nouvelle clé) à chaque nouveau préremplissage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // « Changer de tâche » : chaque valeur du dossier est posée une fois, dès que son champ est affiché (un champ qui
  // n'apparaît qu'après un choix, comme la référence de visite, la reçoit à ce moment) ; ensuite l'opticien la corrige
  const posees = useRef(new Set<string>());
  useEffect(() => {
    const f = form.current;
    if (!dossier || !f) return;
    let change = false;
    // Une plateforme enregistrée hors de la liste devient « Autre » avec son nom
    const valeurs = { ...(org?.plateformeAutre ? { plateforme_autre: org.plateformeAutre } : {}), ...dossier.valeurs };
    for (const [nom, valeur] of Object.entries(valeurs)) {
      if (PILOTES.has(nom)) continue;
      // Un champ retiré de l'écran (sous-page masquée selon le départ, champ conditionnel) reçoit de nouveau la valeur
      // du dossier quand il réapparaît, au lieu de revenir vide ou à l'habitude du magasin
      if (!f.elements.namedItem(nom)) { posees.current.delete(nom); continue; }
      if (posees.current.has(nom)) continue;
      if (poserValeur(f, nom, valeur)) { posees.current.add(nom); change = true; }
    }
    if (change) relire();
  });
  // Le type de chaque pièce de la conversation : celui retenu par Miya ou choisi par l'opticien (sinon la proposition habituelle)
  const typesConversation = new Map((prerempli?.pieces ?? []).map((p) => [sansExtension(p.fichier.name), p.type]));
  const devinerPiece = (nom: string, deja: boolean) => typesConversation.get(sansExtension(nom)) || typePieceDevine(nom, deja);
  // « Lu par Miya » tant que la valeur lue est encore là ; « À compléter » tant qu'un champ essentiel resté vide l'est toujours
  const aFaire = prerempli ? aCompleter(prerempli.client) : [];
  const marqueMiya = (id: IdChamp): MarqueMiya => {
    if (!prerempli) return null;
    const noms = CHAMPS_VENTE[id].noms as readonly string[];
    if (prerempli.client.lus.includes(id)) return noms.some((n) => initiales[n] !== undefined && v[n] === initiales[n]) ? "lu" : null;
    if (!aFaire.includes(id)) return null;
    if (id === "depart.choix") return choix ? null : "a_completer";
    if (id === "documents.pieces") return instant.pieces ? null : "a_completer";
    if (id === "mutuelle.organisme" && couverture === COUVERTURES[3]) return null;
    return noms.some((n) => v[n]?.trim()) ? null : "a_completer";
  };
  const manquants = aFaire.filter((id) => marqueMiya(id) === "a_completer");

  const pages = pagesVisibles({ choix });
  const index = Math.max(0, pages.indexOf(page));
  const aller = (p: IdPage) => {
    // Chaque sous-page a sa place dans l'historique : le retour du navigateur ramène à la précédente, sans quitter la vente
    if (p !== page) window.history.pushState({ ventePage: p }, "");
    setPage(p);
    requestAnimationFrame(() => document.getElementById("vente-haut")?.scrollIntoView({ block: "nearest" }));
  };
  useEffect(() => {
    const retour = (e: PopStateEvent) => setPage((e.state?.ventePage as IdPage | undefined) ?? "depart.choix");
    window.addEventListener("popstate", retour);
    return () => window.removeEventListener("popstate", retour);
  }, []);
  const lunettes = type === "Lunettes";
  // Les deux champs d'ordonnance disparaissent (et leurs fichiers avec) quand les lentilles sont décochées
  useEffect(() => { if (!(lunettes && avecLentilles)) setOrdonnances({}); }, [lunettes, avecLentilles]);
  const estRA = lunettes && optique === TYPES_OPTIQUES[2];
  // Le choix tel que la créatrice l'a réglé (libellé, aide, ce qu'il demande), le même que le serveur contrôle
  const choisi = departs.find((d) => d.id === choix);
  const parMiya = !!choixLu && choix === choixLu && !choisiParOpticien;
  const aConfirmer = parMiya && !tacheConfirmee;
  const existant = existantDuChoix(choix, commandePartie);
  const sansMutuelle = couverture === COUVERTURES[3];
  const mutuelleConnue = o.mutuelles.find((m) => cle(m.nom) === cle(mutuelle));
  // Sous la mutuelle choisie : l'accès à son site, et à sa plateforme quand c'est elle qui est choisie (« Sites & accès »)
  const accesMutuelle = aideAccesMutuelle(mutuelleConnue, plateforme);
  const accesMutuelle2 = aideAccesMutuelle(mutuelleDeLaListe(mutuelle2, o.mutuelles), null);
  const principaux = departs.filter((d) => d.groupe === "creation" && d.disponible);
  const commences = departs.filter((d) => d.groupe === "deja_commence" && d.disponible);
  const partie = departs.find((d) => d.id === "commande")?.commandePartie;
  // Ce que demande la ligne reliée au choix : requis, requis si… (selon cette vente), facultatif. Rien : formulaire habituel.
  const reglages = choisi ? reglagesDuChoix(choisi, commandePartie) : null;
  const venteSaisie = {
    equipement: type, typeOptique: lunettes ? optique : null, avecLentilles: lunettes && avecLentilles, couverture,
    garanties: garanties === "oui" ? {} : null, commande: lunettes && responsable ? { responsable, paires: [], correctionAutorisee: false } : null,
  } as unknown as ChoixVente;
  const demandes = reglages ? niveauxDemandes([reglages], venteSaisie) : [];
  const requise = (nom: string) => demandes.some((n) => n.genre === "information" && n.nom === nom && n.requis);
  const plateformeRequise = requise("plateforme") && !sansMutuelle;
  const dejaLa = (nom: string, types: readonly string[]) => types.includes(nom) || (!!dossier && pieceDejaLa(nom, dossier.typesPieces));
  const docsManquants = demandes.filter((n) => n.genre === "document" && n.requis && pieceDuVente(n.nom) && !dejaLa(n.nom, instant.typesPieces)).map((n) => n.nom);
  const selectPlateforme = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    // « Je ne sais pas » ne suffit pas quand le départ exige la plateforme : le navigateur ramène à ce champ
    selectPlateforme.current?.setCustomValidity(plateformeRequise && plateforme === o.inconnue ? "Choisissez la plateforme : ce point de départ en a besoin." : "");
  }, [plateformeRequise, plateforme, o.inconnue]);

  // Habitudes reprises : « Habitude du magasin » tant que la valeur est la même, « Exception pour cette vente » sinon
  const marque = (champ: string, valeur: string | undefined, habitude: string): MarqueHabitude =>
    !h.reprises.includes(champ) ? null : !valeur || valeur === habitude ? "reprise" : "exception";
  const marqueClassement = (): MarqueHabitude => {
    if (!h.reprises.includes("classement")) return null;
    const q = v.classement ?? h.classement.quand;
    return !q || (q === h.classement.quand && (q !== "jours" || (v.classement_valeur ?? "") === h.classement.valeur)) ? "reprise" : "exception";
  };
  const exceptions = [
    marque("couverture", couverture, h.couverture) === "exception" && `Financement : ${couverture}`,
    lunettes && marque("responsable", responsable, h.responsable) === "exception" && `Qui commande : ${responsable}`,
    marqueClassement() === "exception" && `Classement « À facturer » : ${libelleClassement({ quand: v.classement ?? "", valeur: v.classement_valeur ?? "" })}`,
    marque("devisSigne", v.devis_signe, h.devisSigne) === "exception" && `Devis signé : ${libelleDe(DEVIS_SIGNE, v.devis_signe ?? "")}`,
    ...SUITES_APRES_ACCORD.map((s) => marque(`suites.${s.id}`, v[s.champ], h.suites[s.id]) === "exception" && `${s.label} : ${libelleDe(QUI_FAIT, v[s.champ] ?? "")}`),
    v.exception_rac && `Plafond de reste à charge : ${v.exception_rac} %`,
    v.exception_budget && `Budget du devis : ${v.exception_budget} €`,
    v.valider_avant_envoi === "on" && "Validation avant chaque envoi",
  ].filter((x): x is string => !!x);

  function choisir(id: string) {
    setChoix(id);
    setChoisiParOpticien(true);
    if (id !== "commande") setCommandePartie("");
  }
  function raccourci(id: string) {
    const r = raccourciVente(id);
    if (!r || !("champs" in r)) return;
    choisir(r.champs.choix);
    setType(r.champs.type);
    setOptique(r.champs.type_optique);
    setAvecLentilles(false);
    aller("documents.pieces");
  }
  /** « 5. Après l'accord › 5.2 Facturation et suite » : la sous-page comme l'opticien la voit (numéros et titres affichés). */
  function nomDePage(p: IdPage): string {
    const r = rubriqueDePage(p);
    if (r.numero === 0) return r.titre;
    const visibles = r.pages.filter((x) => pages.includes(x.id));
    const i = visibles.findIndex((x) => x.id === p);
    const sous = visibles.length > 1 && i >= 0 ? ` › ${r.numero}.${i + 1} ${reglee?.pages[p]?.titre ?? visibles[i].titre}` : "";
    return `${r.numero}. ${titreRubrique(reglee, r.numero)}${sous}`;
  }
  /**
   * Ce qui empêche l'envoi par ce bouton, dans l'ordre où l'opticien le corrige : la tâche choisie par Miya à confirmer,
   * un champ requis vide ou mal rempli (sur n'importe quelle sous-page), une pièce exigée par le point de départ,
   * un document de plus de 20 Mo (les autres documents lourds partent à part). Rien : l'envoi part. Aucune règle
   * n'est ajoutée ici : ce sont les contrôles du navigateur, du point de départ et du stockage, dits en clair.
   */
  function blocage(f: HTMLFormElement, mode: string, bouton: string): Blocage | null {
    const retour = (p: IdPage) => (p === PAGE_BOUTONS ? null : nomDePage(PAGE_BOUTONS));
    if (aConfirmer && mode !== "brouillon") {
      return { page: PAGE_BOUTONS, element: caseConfirmer.current,
        texte: `Miya a choisi la tâche « ${choisi ? `${choisi.numero}. ${choisi.label}` : ""} » d’après votre message : confirmez-la en cochant « C’est bien cette tâche » ci-dessous (ou choisissez-en une autre avec « Changer »), puis cliquez de nouveau sur « ${bouton} ».` };
    }
    const invalide = premierInvalide(f);
    if (invalide) {
      const p = (invalide.closest<HTMLElement>("[data-page]")?.dataset.page as IdPage | undefined) ?? page;
      return { page: p, element: invalide, texte: messageChampBloquant({
        libelle: libelleAffiche(invalide), ou: nomDePage(p), manque: invalide.validity.valueMissing,
        raison: raisonChampInvalide(invalide.validity, invalide.type, invalide.validationMessage), bouton, retour: retour(p),
      }) };
    }
    const etat = lire(f);
    const docs = demandes.filter((n) => n.genre === "document" && n.requis && pieceDuVente(n.nom) && !dejaLa(n.nom, etat.typesPieces)).map((n) => n.nom);
    if (docs.length) return { page: "documents.pieces", element: null, texte: messageDocumentsManquants(docs, nomDePage("documents.pieces"), bouton) };
    if (etat.plusLourd && etat.plusLourd.taille > LIMITE_DOCUMENT) {
      return { page: "documents.pieces", element: null, texte: messageDocumentTropLourd(etat.plusLourd.nom, etat.plusLourd.taille) };
    }
    return null;
  }
  /** Avant l'envoi : ce qui bloque est dit en clair, et la sous-page où le corriger s'ouvre, le champ encadré. */
  function verifier(e: MouseEvent<HTMLButtonElement>) {
    const f = e.currentTarget.form;
    if (!f) return;
    const bouton = (e.currentTarget.textContent ?? "").trim();
    const b = blocage(f, e.currentTarget.value, bouton);
    if (!b) { setAlerte(null); signaler(f, null); return; }
    e.preventDefault();
    setInstant(lire(f));
    setAlerte({ texte: b.texte, mode: e.currentTarget.value, bouton });
    if (b.page !== page) aller(b.page);
    const el = b.element;
    signaler(f, el);
    // Une fois la sous-page affichée : le champ reçoit le curseur et reste visible, sous le message (qui reste en haut de l'écran)
    setTimeout(() => {
      const cible = el ?? document.getElementById("vente-alerte");
      if (!cible) return;
      el?.focus({ preventScroll: true });
      const r = cible.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) cible.scrollIntoView({ block: "center" });
      // Pas de bulle du navigateur par-dessus le champ : le message en français, qui reste en haut de l'écran, dit déjà pourquoi
    }, 80);
  }
  // Une alerte affichée suit la saisie : elle change si un autre point bloque encore, et disparaît une fois tout corrigé
  useEffect(() => {
    const f = form.current;
    if (!alerte || !f) return;
    const b = blocage(f, alerte.mode, alerte.bouton);
    if (!b) { setAlerte(null); signaler(f, null); return; }
    if (b.texte !== alerte.texte) { setAlerte({ ...alerte, texte: b.texte }); signaler(f, b.element); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instant, tacheConfirmee, choix, choisiParOpticien]);
  // Une erreur renvoyée par le serveur : visible juste au-dessus des boutons, même après un long envoi
  const erreurServeur = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (etat?.erreur) erreurServeur.current?.scrollIntoView({ block: "nearest" });
  }, [etat]);

  const optionsPlateformes = (aucune: string) => {
    const miennes = o.plateformes.filter((p) => p.duMagasin), autres = o.plateformes.filter((p) => !p.duMagasin);
    return <>
      <option value={aucune}>Je ne sais pas / À identifier</option>
      {miennes.length > 0 && <optgroup label="Plateformes de votre magasin">{miennes.map((p) => <option key={p.nom} value={p.nom}>{p.nom}</option>)}</optgroup>}
      <optgroup label={miennes.length ? "Autres plateformes" : "Plateformes"}>{autres.map((p) => <option key={p.nom} value={p.nom}>{p.nom}</option>)}</optgroup>
      <option value={o.autre}>Autre (nom lu sur la carte)</option>
    </>;
  };

  const rubriques = RUBRIQUES_VENTE.filter((r) => r.ecran === "un" && r.pages.some((p) => pages.includes(p.id)));
  const rubrique = rubriqueDePage(page);
  const sousPages = rubrique.pages.filter((p) => pages.includes(p.id));
  // Questions ajoutées par la créatrice : à la fin de la sous-page (avant les boutons pour le récapitulatif)
  const ajouts = (id: IdPage) => <QuestionsAjoutees page={id} pages={pages} valeurs={instant.ajouts} />;
  const section = (id: IdPage, contenu: ReactNode, ajoutsALaFin = true) => pages.includes(id) && (
    <section key={id} className="vente-page stack" data-page={id} hidden={page !== id} aria-labelledby={`titre-${id}`}>
      {reglee ? ranger(isValidElement<{ children?: ReactNode }>(contenu) && contenu.type === Fragment ? contenu.props.children : contenu, reglee.rangs) : contenu}
      {ajoutsALaFin && ajouts(id)}
    </section>
  );
  const intro = reglee?.pages[page]?.intro;

  return (
    <ContexteMiya.Provider value={prerempli ? marqueMiya : null}>
    <form ref={form} action={action} onChange={relire} onSubmit={apercu ? (e) => e.preventDefault() : undefined} className="vente-ecran-form" aria-busy={pending || undefined}>
      {/* Entrée dans un champ texte envoie le formulaire par son premier bouton : désactivé, il n'envoie rien */}
      <button type="submit" disabled aria-hidden="true" tabIndex={-1} style={{ display: "none" }} />
      <input type="hidden" name="vente_id" value={idVente} />
      {dossier && <input type="hidden" name="dossier_id" value={dossier.id} />}
      {/* Sous-page « Commande » non proposée (devis, facturé) : la valeur reprise part, aucune exception n'est inventée */}
      {/* (« Miya commande » demanderait des paires : rien n'est envoyé, le serveur ne compte alors aucune exception) */}
      {lunettes && !pages.includes("apres_accord.commande") && responsable !== RESPONSABLES_VERRES[0] && <input type="hidden" name="responsable_verres" value={responsable} />}
      {prerempli && <div className="vente-garde vente-prerempli" role="status">
        <p><strong>Rempli d’après votre conversation avec Miya.</strong> Relisez chaque rubrique : « Lu par Miya » vient de votre message ou de vos pièces, « À compléter » est resté vide. Rien n’est créé tant que vous n’avez pas choisi un bouton dans « {nomRubrique(reglee, 6, "Récapitulatif")} ».</p>
        {manquants.length > 0 && <p>À compléter : {manquants.map((id) => CHAMPS_VENTE[id].libelle).join(", ")}.</p>}
        {nonPlaces.length > 0 && <p>Compris par Miya, sans champ pour ce point de départ : {nonPlaces.map((n) => `${libelleDuNom(n)} : ${initiales[n] ?? ""}`).join(" ; ")}. Reportez-le dans « Notes pour Miya » si besoin.</p>}
      </div>}
      {dossier && <div className="vente-garde vente-prerempli" role="status">
        <p><strong>Tâche actuelle : {dossier.tacheActuelle ? `« ${dossier.tacheActuelle} »` : "aucune"}.</strong> Choisissez la nouvelle tâche. Ce que le dossier sait déjà est repris dans chaque rubrique, et ses pièces restent dans le dossier.</p>
        <p>Rien ne change tant que vous n’avez pas choisi un bouton dans « {nomRubrique(reglee, 6, "Récapitulatif")} ». Les missions de Miya pas encore commencées seront alors annulées ; celles déjà arrêtées ou terminées sont gardées, et ce qu’elles ont fait est rappelé dans les notes pour Miya.</p>
      </div>}
      <nav className="vente-rubriques" aria-label="Rubriques de la vente" id="vente-haut">
        {rubriques.map((r) => {
          const premiere = r.pages.find((p) => pages.includes(p.id))!.id;
          return <button key={r.id} type="button" className={`secondaire vente-rubrique${rubrique.id === r.id ? " actif" : ""}`} aria-current={rubrique.id === r.id ? "step" : undefined}
            title={r.numero > 0 ? titreRubrique(reglee, r.numero) : r.titre} onClick={() => aller(premiere)}>
            {r.numero > 0 && <span className="vente-rubrique-num">{r.numero}</span>}{reglee?.rubriques[String(r.numero)] ?? r.court}
          </button>;
        })}
      </nav>

      <div className="vente-colonnes">
        <div className="carte vente-section vente-principal">
          <header className="vente-page-tete">
            <h2 id={`titre-${page}`}>{rubrique.numero > 0 ? `${rubrique.numero}. ${titreRubrique(reglee, rubrique.numero)}` : rubrique.titre}</h2>
            {sousPages.length > 1 && <div className="vente-sous-pages" role="group" aria-label="Sous-pages">
              {sousPages.map((p, i) => <button key={p.id} type="button" className={`secondaire chip${p.id === page ? " actif" : ""}`} aria-current={p.id === page ? "page" : undefined}
                onClick={() => aller(p.id)}>{rubrique.numero}.{i + 1} · {reglee?.pages[p.id]?.titre ?? p.titre}</button>)}
            </div>}
            {intro && <p className="vente-aide">{intro}</p>}
          </header>
          {alerte && page !== PAGE_BOUTONS && <p className="error vente-alerte vente-alerte-fixe" role="alert" id="vente-alerte">{alerte.texte}</p>}

          {section("depart.choix", <>
            <ChampVente id="depart.choix" forme="groupe" libelle="Choisissez le point de départ">
              <div className="vente-departs vente-departs-principaux">
                {principaux.map((d) => <CarteDepart key={d.id} d={d} choix={choix} choisir={choisir} actuel={dossier?.choixActuel} />)}
              </div>
              {commences.length > 0 && <>
                <h3 className="vente-sous-titre">J’ai déjà commencé dans mon logiciel</h3>
                <div className="vente-departs">
                  {commences.map((d) => <CarteDepart key={d.id} d={d} choix={choix} choisir={choisir} actuel={dossier?.choixActuel} />)}
                </div>
              </>}
            </ChampVente>
            {choix === "commande" && partie && <ChampVente id="depart.commande_partie" forme="groupe">
              <div className="vente-choix vente-choix-3">
                {([["oui", "Oui", partie.oui], ["non", "Non", partie.non], ["", "Je ne sais pas", partie.oui]] as const).map(([val, txt, dispo]) =>
                  <label key={txt} className={`vente-option${commandePartie === val ? " selectionnee" : ""}${dispo ? "" : " indisponible"}`}>
                    <input type="radio" name="commande_partie" value={val} checked={dispo && commandePartie === val} disabled={!dispo} onChange={() => setCommandePartie(val)} />
                    <span>{txt}</span>
                  </label>)}
              </div>
              {(!partie.oui || !partie.non) && <p className="vente-aide">{!partie.oui && !partie.non ? "« Oui », « Non » et « Je ne sais pas » ne sont" : !partie.oui ? "« Oui » et « Je ne sais pas » ne sont" : "« Non » n’est"} pas encore prêts pour votre magasin : Miya ne peut pas les lancer.</p>}
            </ChampVente>}
            {choisi?.garde && <p className="vente-garde"><strong>Garde-fou :</strong> {choisi.garde}</p>}
            {demandes.length > 0 && <ChampVente id="depart.demandes" forme="groupe">
              <ul className="vente-demandes">
                {demandes.map((n) => <li key={`${n.genre}:${n.nom}`}>
                  <span>{libelleDemande(n)}</span>
                  <span className={`chip${n.requis ? " attention" : ""}`}>{niveauDemande(n)}</span>
                  {!n.requis && n.niveau === "requis_si" && n.si && <small className="vente-aide">Requis si : {CONDITIONS_VENTE[n.si]}</small>}
                  {ouSaisir(n, reglee) && <small className="vente-aide">{ouSaisir(n, reglee)}</small>}
                </li>)}
              </ul>
              {demandes.filter((n) => n.genre === "information" && !INFOS_DEPART.some((x) => x === n.nom)).map((n) =>
                <label key={`i:${n.nom}`} className="vente-champ" data-libelle={n.nom}><span className="vente-libelle">{n.nom}</span>
                  <input name={cleExigence("information", n.nom)} required={n.requis} maxLength={1000} autoComplete="off" /></label>)}
              {demandes.filter((n) => n.genre === "document" && !pieceDuVente(n.nom)).map((n) =>
                <label key={`d:${n.nom}`} className="vente-champ" data-libelle={n.nom}><span className="vente-libelle">{n.nom}</span>
                  <input type="file" name={cleExigence("document", n.nom)} required={n.requis} accept="image/*,application/pdf" /></label>)}
            </ChampVente>}
            <ChampVente id="depart.cas_particuliers" forme="groupe">
              <div className="vente-cas">
                {CAS_PARTICULIERS.map((c) => {
                  const r = raccourciVente(c.id);
                  return r && "champs" in r
                    ? <button key={c.id} type="button" className="btn secondaire" onClick={() => raccourci(c.id)}>{c.label}</button>
                    : <Link key={c.id} href="/espace/dossiers" className="btn secondaire" title="Choisissez d’abord la vente ou la demande d’origine">{c.label}</Link>;
                })}
              </div>
              <p className="vente-aide">« PEC refusée », « Modifier et refaire », « Annuler une PEC » et « Contrôle mutuelle » partent d’une vente qui existe déjà : choisissez-la dans Dossiers.</p>
            </ChampVente>
          </>)}

          {section("documents.pieces", <>
            <ChampVente id="documents.pieces" forme="groupe">
              <PiecesJointes name="pieces" texte="Ordonnance, carte de mutuelle, devis, accord…" types={TYPES_PIECE_VENTE} deviner={devinerPiece} changer={relire} envoiAPart />
            </ChampVente>
            {dossier && <p className="vente-aide vente-pieces-dossier">{dossier.pieces.length
              ? <>Déjà dans le dossier ({dossier.pieces.length}) : {dossier.pieces.join(" ; ")}. Elles restent : déposez seulement les nouvelles pièces.</>
              : "Aucune pièce dans le dossier pour l’instant."}</p>}
            {docsManquants.length > 0 && <p className="vente-garde" role="status">
              <strong>Demandé pour ce point de départ :</strong> {docsManquants.map((d) => `« ${d} »`).join(", ")}. Déposez la pièce et choisissez ce type dans la liste.
            </p>}
            {lunettes && avecLentilles && <Rangee className="champs-2">
              <ChampVente id="documents.ordonnance_lunettes">{champOrdonnance("ordonnance_lunettes")}</ChampVente>
              <ChampVente id="documents.ordonnance_lentilles">{champOrdonnance("ordonnance_lentilles")}</ChampVente>
            </Rangee>}
            {/* Toutes les pièces de la vente comptées ensemble (les deux ordonnances ci-dessus comprises) */}
            {/* Les pièces ci-dessus ont leur propre résumé ; ici, ce que les deux champs d'ordonnance y ajoutent */}
            {!alerte && instant.plusLourd && instant.plusLourd.taille > LIMITE_DOCUMENT && instant.plusLourd.cle !== "pieces"
              && <p className="error" role="alert">{messageDocumentTropLourd(instant.plusLourd.nom, instant.plusLourd.taille)}</p>}
            {lunettes && avecLentilles && instant.poids > LIMITE_ENVOI && (instant.plusLourd?.taille ?? 0) <= LIMITE_DOCUMENT && <p className="vente-aide" role="status">Avec les ordonnances, vos documents pèsent {tailleEnClair(instant.poids)} : les plus lourds partiront à part, directement dans votre espace privé. L’envoi prendra quelques secondes de plus.</p>}
            <p className="vente-aide">L’ordonnance sert à Miya puis est rangée dans les scans de votre logiciel ; elle n’est pas gardée dans Miya (5 jours au plus si elle n’a pas pu être scannée).</p>
          </>)}

          {section("client.identite", <Rangee className="champs-2">
            <ChampVente id="client.nom"><input name="nom" required autoComplete="off" /></ChampVente>
            <ChampVente id="client.prenom"><input name="prenom" autoComplete="off" /></ChampVente>
            <ChampVente id="client.naissance"><input name="naissance" type="date" /></ChampVente>
            <ChampVente id="client.telephone"><input name="telephone" type="tel" inputMode="tel" autoComplete="off" placeholder="06…" required={requise("telephone")} /></ChampVente>
            <ChampVente id="client.email"><input name="email" type="email" autoComplete="off" /></ChampVente>
            <ChampVente id="client.adresse"><input name="adresse" autoComplete="off" /></ChampVente>
          </Rangee>)}

          {section("client.visite", <>
            <Rangee className="champs-2">
              <ChampVente id="client.assure"><input name="assure" autoComplete="off" /></ChampVente>
              <ChampVente id="client.adherent"><input name="adherent" autoComplete="off" /></ChampVente>
              <ChampVente id="client.numero_client"><input name="numero_client" autoComplete="off" /></ChampVente>
              <ChampVente id="visite.choix" aide={null}>
                <select name="visite" defaultValue="auto">{CHOIX_VISITE.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              </ChampVente>
              {(v.visite === "existante" || v.visite === "devis") && <ChampVente id="visite.reference"><input name="visite_reference" /></ChampVente>}
            </Rangee>
            <p className="vente-aide">{CHAMPS_AIDE_VISITE}</p>
          </>)}

          {section("mutuelle.organisme", <>
            <Rangee className="champs-2">
              <ChampVente id="mutuelle.couverture" habitude={marque("couverture", couverture, h.couverture)}>
                <select name="couverture" value={couverture} onChange={(e) => { setCouverture(e.target.value); setGaranties(""); }}>
                  {COUVERTURES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </ChampVente>
              {couverture === COUVERTURES[2] && <ChampVente id="mutuelle.rechercher_garanties">
                <select name="rechercher_garanties" required value={garanties} onChange={(e) => setGaranties(e.target.value)}>
                  <option value="">Choisir…</option><option value="oui">Oui</option><option value="non">Non</option>
                </select>
              </ChampVente>}
              {couverture === COUVERTURES[2] && garanties === "oui" && <ChampVente id="mutuelle.apres_garanties">
                <select name="apres_garanties" required defaultValue=""><option value="">Choisir…</option>
                  <option value="directe">Facturer directement</option><option value="validation">Attendre la validation de l’opticien</option>
                </select>
              </ChampVente>}
            </Rangee>
            {sansMutuelle && choix === "pec" && <p className="error" role="alert">Sans mutuelle, il n’y a pas de demande de prise en charge à faire : choisissez « Devis ou estimation » ou une autre couverture.</p>}
            {!sansMutuelle && <>
              <Rangee className="champs-2">
                <ChampVente id="mutuelle.organisme" aide={mutuelle && !mutuelleConnue
                  ? "Mutuelle absente du catalogue : choisissez la plateforme « Autre » avec le nom lu sur la carte, ou « Je ne sais pas / À identifier »." : undefined}>
                  <ChoixMutuelle name="mutuelle" mutuelles={o.mutuelles} valeur={mutuelle} required={requise("mutuelle")}
                    changer={(nom) => {
                      setMutuelle(nom);
                      const m = o.mutuelles.find((x) => cle(x.nom) === cle(nom));
                      // Tant que l'opticien n'a pas choisi lui-même : la plateforme de la nouvelle mutuelle, sinon « À identifier »
                      if (!plateformeTouchee) setPlateforme(m?.plateforme ?? o.inconnue);
                    }} />
                  {accesMutuelle && <small className="vente-aide">{accesMutuelle}</small>}
                </ChampVente>
                <ChampVente id="mutuelle.plateforme" aide={!plateformeTouchee && mutuelleConnue?.plateforme && plateforme === mutuelleConnue.plateforme
                  ? `Proposée d’après le catalogue : ${mutuelleConnue.nom} passe par ${mutuelleConnue.plateforme}. Vérifiez sur la carte.` : undefined}>
                  <select ref={selectPlateforme} name="plateforme" value={plateforme} onChange={(e) => { setPlateforme(e.target.value); setPlateformeTouchee(true); }}>
                    {optionsPlateformes(o.inconnue)}
                  </select>
                </ChampVente>
                {plateforme === o.autre && <ChampVente id="mutuelle.plateforme_autre"><input name="plateforme_autre" required autoComplete="off" /></ChampVente>}
                {o.reseaux.length > 0 && <ChampVente id="mutuelle.reseau">
                  <select name="reseau" defaultValue=""><option value="">Aucun ou je ne sais pas</option>
                    {o.reseaux.map((r) => <option key={r.nom} value={r.nom}>{r.nom}{r.duMagasin ? " (partenaire du magasin)" : ""}</option>)}
                  </select>
                </ChampVente>}
              </Rangee>
              {!o.catalogue && <p className="vente-aide">Le catalogue des organismes n’a pas pu être lu : la liste habituelle des plateformes est proposée.</p>}
              {deuxieme ? <Rangee className="champs-2 vente-encadre">
                <ChampVente id="mutuelle2.organisme">
                  <ChoixMutuelle name="mutuelle2" mutuelles={o.mutuelles} valeur={mutuelle2} changer={(nom) => {
                    // La plateforme de la deuxième mutuelle suit la mutuelle tant qu'elle est vide ou qu'elle venait d'elle
                    const avant = mutuelleDeLaListe(mutuelle2, o.mutuelles)?.plateforme ?? "";
                    const apres = mutuelleDeLaListe(nom, o.mutuelles)?.plateforme ?? "";
                    const s = selectPlateforme2.current;
                    if (s && (!s.value || s.value === avant) && Array.from(s.options).some((x) => x.value === apres)) s.value = apres;
                    setMutuelle2(nom);
                  }} />
                  {accesMutuelle2 && <small className="vente-aide">{accesMutuelle2}</small>}
                </ChampVente>
                {/* À chaque affichage (« Ajouter une deuxième mutuelle » après « Retirer ») : la plateforme de la mutuelle gardée */}
                <ChampVente id="mutuelle2.plateforme"><select ref={selectPlateforme2} name="plateforme2"
                  defaultValue={mutuelleDeLaListe(mutuelle2, o.mutuelles)?.plateforme ?? ""}>{optionsPlateformes("")}</select></ChampVente>
                <ChampVente id="mutuelle2.adherent"><input name="adherent2" autoComplete="off" /></ChampVente>
                <div className="vente-bas"><button type="button" className="btn secondaire" onClick={() => setDeuxieme(false)}>Retirer la deuxième mutuelle</button></div>
              </Rangee> : <button type="button" className="btn secondaire vente-gauche" onClick={() => setDeuxieme(true)}>Ajouter une deuxième mutuelle</button>}
            </>}
          </>)}

          {section("mutuelle.existant", <>
            {existant.demande && <Rangee className="champs-2">
              <ChampVente id="demande.reference"><input name="pec_reference" autoComplete="off" /></ChampVente>
              <ChampVente id="demande.date"><input name="pec_date" type="date" /></ChampVente>
            </Rangee>}
            {existant.accord && <Rangee className="champs-2">
              <ChampVente id="accord.montant"><input name="accord_montant" inputMode="decimal" autoComplete="off" /></ChampVente>
              <ChampVente id="accord.date"><input name="accord_date" type="date" /></ChampVente>
              <ChampVente id="accord.validite"><input name="accord_validite" type="date" /></ChampVente>
            </Rangee>}
            {existant.facture && <Rangee className="champs-2">
              <ChampVente id="facture.numero"><input name="facture_numero" autoComplete="off" /></ChampVente>
              <ChampVente id="facture.date"><input name="facture_date" type="date" /></ChampVente>
              <ChampVente id="facture.envoyee">
                <select name="facture_envoyee" defaultValue=""><option value="">Je ne sais pas</option><option value="oui">Oui</option><option value="non">Non</option></select>
              </ChampVente>
            </Rangee>}
            {!existant.demande && !existant.accord && !existant.facture && <p className="vente-aide">La commande se précise dans « {nomRubrique(reglee, 5, "Après l’accord")} ».</p>}
            <p className="vente-aide">Tout est facultatif : Miya retrouve d’abord ce qui existe dans votre logiciel et sur la plateforme, et vérifie avant toute nouvelle soumission.</p>
          </>)}

          {section("mutuelle.exceptions", <>
            <p className="vente-aide">Pour cette vente seulement : les réglages du magasin ne changent pas.</p>
            <Rangee className="champs-2">
              <ChampVente id="exception.rac" aide={h.racPlafond ? `Plafond du magasin : ${h.racPlafond} %.` : "Aucun plafond réglé pour le magasin."}>
                <input name="exception_rac" inputMode="numeric" maxLength={3} autoComplete="off" placeholder={h.racPlafond || ""} />
              </ChampVente>
              <ChampVente id="exception.budget"><input name="exception_budget" inputMode="decimal" autoComplete="off" /></ChampVente>
            </Rangee>
            <ChampVente id="exception.valider_avant_envoi" forme="case"><input type="checkbox" name="valider_avant_envoi" /></ChampVente>
          </>)}

          {section("equipement.type", <>
            <ChampVente id="equipement.type" forme="groupe">
              <div className="vente-choix vente-choix-3">
                {EQUIPEMENTS_VENTE.map((t) => <label key={t} className={`vente-option${type === t ? " selectionnee" : ""}`}>
                  <input type="radio" name="type" value={t} checked={type === t} required onChange={() => { setType(t); setAvecLentilles(false); }} />
                  <span>{t}</span>{type === t && <Check size={18} strokeWidth={1.75} aria-hidden />}
                </label>)}
              </div>
            </ChampVente>
            <Rangee as="fieldset" className="vente-bloc stack" hidden={!lunettes} disabled={!lunettes}>
            <Rangee className="champs-2">
              <ChampVente id="equipement.type_optique">
                <select name="type_optique" value={optique} onChange={(e) => setOptique(e.target.value)}>{TYPES_OPTIQUES.map((t) => <option key={t}>{t}</option>)}</select>
              </ChampVente>
              <ChampVente id="equipement.articles">
                <select name="articles" defaultValue=""><option value="">Non précisé</option>{CHOIX_ARTICLES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              </ChampVente>
            </Rangee>
            <ChampVente id="equipement.avec_lentilles" forme="case">
              <input type="checkbox" name="avec_lentilles" checked={avecLentilles} onChange={(e) => setAvecLentilles(e.target.checked)} />
            </ChampVente>
            <ChampVente id="equipement.details" forme="groupe">
              <div className="vente-cases">
                {EQUIPEMENTS_DETAIL.map((e) => <label key={e} className="vente-case"><input type="checkbox" name="equipements" value={e} /><span>{e}</span></label>)}
              </div>
            </ChampVente>
            </Rangee>
          </>)}

          {section("equipement.ordonnance", <>
            <ChampVente id="correction.mesures" forme="groupe" libelle={estRA ? "Nouvelle correction validée" : undefined}
              aide={estRA ? "Renouvellement adapté : saisissez la nouvelle correction ; sans elle, Miya vous la demandera avant de créer quoi que ce soit." : undefined}>
              <Mesures prefixe="" />
            </ChampVente>
            <Rangee className="champs-2">
              <ChampVente id="ordonnance.date"><input name="ordonnance_date" type="date" /></ChampVente>
              <ChampVente id="ordonnance.prescripteur"><input name="prescripteur" autoComplete="off" /></ChampVente>
            </Rangee>
          </>)}

          {section("equipement.articles", <>
            <Rangee as="fieldset" className="vente-bloc champs-2" hidden={type === "Lentilles"} disabled={type === "Lentilles"}>
              <ChampVente id="monture.designation"><input name="monture" autoComplete="off" /></ChampVente>
              <ChampVente id="monture.prix"><input name="prix_monture" inputMode="decimal" autoComplete="off" /></ChampVente>
            </Rangee>
            <Rangee as="fieldset" className="vente-bloc champs-2" hidden={!lunettes} disabled={!lunettes}>
              <ChampVente id="verres.designation"><input name="verres" autoComplete="off" /></ChampVente>
              <ChampVente id="verres.verrier" aide={h.verrier ? `Verrier principal du magasin : ${h.verrier}.` : undefined}>
                <input name="verrier" list="vente-verriers" autoComplete="off" />
              </ChampVente>
              <ChampVente id="verres.transition">
                <select name="transition" value={transition} onChange={(e) => setTransition(e.target.value)}><option>Non</option><option>Oui</option></select>
              </ChampVente>
              {transition === "Oui" && <ChampVente id="verres.couleur">
                <select name="couleur" defaultValue={COULEURS_TRANSITION[0]}>{COULEURS_TRANSITION.map((c) => <option key={c}>{c}</option>)}</select>
              </ChampVente>}
            </Rangee>
            <datalist id="vente-verriers">{h.verriers.map((n) => <option key={n} value={n} />)}</datalist>
            <Rangee as="fieldset" className="vente-bloc champs-2" hidden={!(type === "Lentilles" || avecLentilles)} disabled={!(type === "Lentilles" || avecLentilles)}>
              <ChampVente id="lentilles.od"><input name="lentilles_od" autoComplete="off" /></ChampVente>
              <ChampVente id="lentilles.og"><input name="lentilles_og" autoComplete="off" /></ChampVente>
              <ChampVente id="lentilles.boites"><input name="lentilles_boites" autoComplete="off" /></ChampVente>
            </Rangee>
          </>)}

          {section("apres_accord.commande", <>
            {lunettes ? <CommandeVerres responsable={responsable} modifier={setResponsable} habitude={marque("responsable", responsable, h.responsable)} paires={dossier?.paires} />
              : <p className="vente-aide">Lentilles ou autre équipement : la commande suit les autorisations du magasin.</p>}
            {((lunettes && responsable === RESPONSABLES_VERRES[2]) || existant.commande) && <Rangee className="champs-2 vente-encadre">
              <ChampVente id="commande.fournisseur"><input name="commande_fournisseur" autoComplete="off" /></ChampVente>
              <ChampVente id="commande.reference"><input name="commande_reference" autoComplete="off" /></ChampVente>
              <ChampVente id="commande.date"><input name="commande_date" type="date" /></ChampVente>
              <ChampVente id="commande.livraison"><input name="commande_livraison" type="date" /></ChampVente>
            </Rangee>}
            {lunettes && responsable === RESPONSABLES_VERRES[3] && <ChampVente id="commande.reprise"><input name="commande_reprise" autoComplete="off" /></ChampVente>}
            {lunettes && responsable === RESPONSABLES_VERRES[0] && <ChampVente id="commande.consignes"><textarea name="commande_consignes" rows={2} maxLength={500} /></ChampVente>}
          </>)}

          {section("apres_accord.suite", <>
            <Rangee className="champs-2">
              <ChampVente id="classement.quand" habitude={marqueClassement()}>
                <select name="classement" defaultValue={h.classement.quand}><option value="">Non précisé</option>
                  {CLASSEMENTS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </ChampVente>
              {v.classement === "jours" && <ChampVente id="classement.valeur" libelle="Nombre de jours (du lundi au vendredi)"
                aide={v.classement_valeur ? `Échéance : ${v.classement_valeur} jour(s) ouvrés après l’accord.` : undefined}>
                <input name="classement_valeur" inputMode="numeric" maxLength={2} required defaultValue={h.classement.valeur} />
              </ChampVente>}
              {v.classement === "date" && <ChampVente id="classement.valeur" libelle="Date du classement"><input name="classement_valeur" type="date" required /></ChampVente>}
              {v.classement === "autre" && <ChampVente id="classement.valeur" libelle="Condition"><input name="classement_valeur" required /></ChampVente>}
              <ChampVente id="devis.signe" habitude={marque("devisSigne", v.devis_signe, h.devisSigne)}>
                <select name="devis_signe" defaultValue={h.devisSigne}><option value="">Selon la règle du magasin</option>
                  {DEVIS_SIGNE.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </ChampVente>
              <ChampVente id="devis.etat">
                <select name="devis_etat" defaultValue=""><option value="">Non précisé</option>{ETATS_DEVIS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
              </ChampVente>
            </Rangee>
            <h3 className="vente-sous-titre">Qui effectue la suite ?</h3>
            <Rangee className="champs-2">
              {SUITES_APRES_ACCORD.map((s) => <ChampVente key={s.id} id={`suite.${SUITE_ID[s.id]}`} habitude={marque(`suites.${s.id}`, v[s.champ], h.suites[s.id])}>
                <select name={s.champ} defaultValue={h.suites[s.id]}><option value="">Selon les autorisations du magasin</option>
                  {QUI_FAIT.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
                </select>
              </ChampVente>)}
            </Rangee>
            <p className="vente-aide">Un choix fait ici ne peut que rendre Miya plus prudente que les autorisations du magasin.</p>
          </>)}

          {section("recapitulatif.lancement", <>
            {/* La tâche en premier, en plus grand : c'est elle que Miya fera */}
            <div className={`vente-recap-tache${parMiya ? " par-miya" : ""}`}>
              <div className="vente-recap-tache-texte">
                <span className="vente-recap-tache-titre">Tâche</span>
                <strong>{choisi ? `${choisi.numero}. ${choisi.label}${choix === "commande" ? ` · ${commandePartie === "oui" ? "déjà partie" : commandePartie === "non" ? "à passer" : "je ne sais pas si elle est partie"}` : ""}` : <span className="muted">À choisir</span>}</strong>
                {parMiya && <span className="chip attention">Choisie par Miya d’après votre message : vérifiez</span>}
              </div>
              <button type="button" className="btn secondaire" onClick={() => aller("depart.choix")}><ArrowLeftRight {...I} />Changer</button>
              {parMiya && <>
                <input type="hidden" name="choix_miya" value={choixLu} />
                <label className="case vente-recap-tache-case">
                  <input type="checkbox" name="tache_confirmee" checked={tacheConfirmee} onChange={(e) => setTacheConfirmee(e.target.checked)} />
                  C’est bien cette tâche
                </label>
              </>}
            </div>
            <dl className="vente-recap vente-recap-complet">
              <Ligne titre="Client" valeur={[v.nom?.toLocaleUpperCase("fr"), v.prenom].filter(Boolean).join(" ")} manque="Nom à saisir" modifier={() => aller("client.identite")} />
              <Ligne titre="Logiciel" valeur={h.logiciel} manque="Non renseigné dans vos réglages" />
              <Ligne titre="Mutuelle" valeur={sansMutuelle ? "Sans mutuelle" : [couverture, mutuelle].filter(Boolean).join(" · ")} modifier={() => aller("mutuelle.organisme")} />
              {!sansMutuelle && <Ligne titre="Plateforme" valeur={plateforme === o.inconnue ? "À identifier" : plateforme === o.autre ? `Autre${v.plateforme_autre ? ` : ${v.plateforme_autre}` : ""}` : plateforme} modifier={() => aller("mutuelle.organisme")} />}
              <Ligne titre="Équipement" valeur={[type, lunettes && optique !== TYPES_OPTIQUES[0] && optique, avecLentilles && "avec sous-dossier lentilles"].filter(Boolean).join(" · ")} modifier={() => aller("equipement.type")} />
              <Ligne titre="Pièces" valeur={[instant.pieces && `${instant.pieces} document(s)${dossier ? " ajouté(s)" : ""}`, dossier?.pieces.length && `${dossier.pieces.length} déjà dans le dossier`].filter(Boolean).join(" · ")} manque="Aucune" modifier={() => aller("documents.pieces")} />
              <Ligne titre="Plafond" valeur={v.exception_rac ? `${v.exception_rac} % (exception pour cette vente)` : h.racPlafond ? `${h.racPlafond} % (magasin)` : ""} manque="Non réglé" modifier={() => aller("mutuelle.exceptions")} />
              {pages.includes("apres_accord.commande") && lunettes && <Ligne titre="Commande" valeur={responsable} modifier={() => aller("apres_accord.commande")} />}
              {pages.includes("apres_accord.suite") && <Ligne titre="Classement" valeur={v.classement ? libelleClassement({ quand: v.classement, valeur: v.classement_valeur ?? "" }) : ""} manque="Selon la règle du magasin" modifier={() => aller("apres_accord.suite")} />}
              {pages.includes("apres_accord.suite") && <Ligne titre="Facturation et suivi" valeur={SUITES_APRES_ACCORD.filter((s) => v[s.champ]).map((s) => `${s.label} : ${libelleDe(QUI_FAIT, v[s.champ])}`).join(" ; ")} manque="Selon les autorisations du magasin" modifier={() => aller("apres_accord.suite")} />}
            </dl>
            {exceptions.length > 0 && <p className="vente-garde"><strong>Exceptions pour cette vente</strong> (les réglages du magasin ne changent pas) : {exceptions.join(" ; ")}.</p>}
            {choisi?.garde && <p className="vente-aide"><strong>Garde-fou :</strong> {choisi.garde}</p>}
            <Rangee className="champs-2">
              <ChampVente id="lancement.debut">
                <select name="debut" defaultValue="maintenant">{DEBUTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select>
              </ChampVente>
              {(v.debut === "date" || v.debut === "evenement") && <ChampVente id="lancement.debut_valeur" libelle={v.debut === "date" ? "Date et heure" : "Événement"}>
                <input name="debut_valeur" type={v.debut === "date" ? "datetime-local" : "text"} required />
              </ChampVente>}
              <ChampVente id="lancement.priorite">
                <select name="priorite" defaultValue="normale">{PRIORITES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
              </ChampVente>
            </Rangee>
            <ChampVente id="lancement.notes" aide={requise("notes") ? "Demandées pour ce point de départ : dites ce que Miya doit savoir." : undefined}>
              <textarea name="notes" rows={3} maxLength={2000} placeholder="Particularités, souhaits du client…" required={requise("notes")} />
            </ChampVente>
            {ajouts("recapitulatif.lancement")}
            {etat?.erreur && !alerte && <p ref={erreurServeur} className="error" role="alert">{etat.erreur}<LienReconnexion texte={etat.erreur} /></p>}
            {alerte && page === PAGE_BOUTONS && <p className="error vente-alerte" role="alert" id="vente-alerte">{alerte.texte}</p>}
            {apercu && <p className="vente-garde" role="status"><strong>Aperçu :</strong> rien n’est enregistré ni envoyé depuis cette page.</p>}
            <ChampVente id="lancement.mode" forme="groupe">
              {parMiya && <div className="vente-garde vente-confirmer" role="status" data-libelle="C’est bien cette tâche">
                {aConfirmer && <p>Cochez « C’est bien cette tâche » pour préparer ou confier la vente à Miya. « Enregistrer en brouillon » reste possible.</p>}
                <label className="case">
                  <input ref={caseConfirmer} type="checkbox" checked={tacheConfirmee} onChange={(e) => setTacheConfirmee(e.target.checked)} />
                  C’est bien cette tâche : « {choisi ? `${choisi.numero}. ${choisi.label}` : ""} »
                </label>
              </div>}
              <div className="vente-boutons">
                <div className="vente-bouton">
                  <button type="submit" name="mode" value="brouillon" className="btn secondaire" disabled={!pret || pending || apercu} onClick={verifier}>Enregistrer en brouillon</button>
                  <small>{dossier ? "Le dossier est mis à jour, rien n’est lancé." : "Le dossier est créé, rien n’est lancé."}</small>
                </div>
                <div className="vente-bouton">
                  <button type="submit" name="mode" value="preparer" className="btn secondaire" disabled={!pret || pending || apercu} onClick={verifier}>Préparer sans envoyer</button>
                  <small>Miya prépare tout, sans transmission, commande ni facture.</small>
                </div>
                <div className="vente-bouton">
                  <button type="submit" name="mode" value="confier" className="btn primaire" disabled={!pret || pending || apercu} onClick={verifier}>Confier à Miya</button>
                  <small>Miya lance la mission, dans les limites de vos autorisations.</small>
                </div>
                <div className="vente-bouton">
                  <button type="submit" name="mode" value="confier_suivant" className="btn primaire" disabled={!pret || pending || apercu} onClick={verifier}>Confier à Miya et créer le dossier suivant</button>
                  <small>Puis un formulaire vierge : seules les habitudes du magasin sont reprises.</small>
                </div>
              </div>
              {!pret && !apercu && <p className="vente-aide" role="status">La page se prépare : les boutons seront disponibles dans un instant. Si cela dure, rechargez la page.</p>}
              {pending && <p className="vente-aide" role="status"><LoaderCircle {...I} className="vente-spinner" /> {dossier ? "Mise à jour du dossier en cours…" : "Création du dossier en cours…"}</p>}
            </ChampVente>
          </>, false)}

          <div className="vente-nav">
            {index > 0 && <button type="button" className="btn secondaire vente-precedent" onClick={() => aller(pages[index - 1])}><ChevronLeft {...I} />Précédent</button>}
            {index < pages.length - 1 && <button type="button" className="btn primaire vente-suivant-btn" onClick={() => aller(pages[index + 1])}>Suivant<ChevronRight {...I} /></button>}
          </div>
        </div>

        <aside className="carte vente-section vente-resume" aria-label="Résumé de la vente">
          <h2>Votre vente</h2>
          <dl className="vente-recap">
            <Ligne titre="Où en est le dossier" valeur={choisi ? choisi.label : ""} manque="À choisir" />
            <Ligne titre="Client" valeur={[v.nom?.toLocaleUpperCase("fr"), v.prenom].filter(Boolean).join(" ")} manque="À saisir" />
            <Ligne titre="Organisme" valeur={sansMutuelle ? "Sans mutuelle" : [mutuelle, plateforme === o.inconnue ? "plateforme à identifier" : plateforme].filter(Boolean).join(" · ")} />
            <Ligne titre="Équipement" valeur={type} />
            <Ligne titre="Pièces" valeur={instant.pieces || dossier?.pieces.length ? String(instant.pieces + (dossier?.pieces.length ?? 0)) : ""} manque="Aucune" />
          </dl>
          <h3 className="vente-sous-titre">Repris de vos réglages</h3>
          {h.reprises.length ? <ul className="vente-reprises">
            {h.reprises.map((r) => <li key={r}>{libelleReprise(r, h)}</li>)}
          </ul> : <p className="vente-aide">Aucune habitude enregistrée pour votre magasin : Miya garde ses valeurs de départ.</p>}
          <p className="vente-aide">{dossier ? "Les valeurs de ce dossier sont reprises : elles priment sur les habitudes." : "Rien n’est repris de la vente précédente."}</p>
        </aside>
      </div>
    </form>
    </ContexteMiya.Provider>
  );
}

/**
 * Mutuelle et plateforme d'un dossier rouvert : la plateforme enregistrée telle quelle (« Je ne sais pas », « Autre » ou
 * une plateforme de la liste) ; un nom hors liste devient « Autre » avec ce nom ; sans plateforme, celle de la mutuelle.
 */
function organismeDuDossier(valeurs: Record<string, string>, o: OrganismesVente) {
  const lue = valeurs.plateforme ?? "";
  if (!lue) return organismeDuClient(valeurs, o);
  const mutuelle = valeurs.mutuelle ?? "";
  if (lue === o.inconnue || lue === o.autre || o.plateformes.some((p) => p.nom === lue)) return { mutuelle, plateforme: lue, plateformeAutre: "", touchee: true };
  return { mutuelle, plateforme: o.autre, plateformeAutre: lue, touchee: true };
}

/** Champs dont l'écran garde lui-même la valeur (état React) : le préremplissage passe par leur valeur de départ. */
const PILOTES = new Set(["choix", "commande_partie", "type", "type_optique", "avec_lentilles", "couverture", "rechercher_garanties", "mutuelle", "mutuelle2", "plateforme", "transition", "responsable_verres"]);
const sansExtension = (nom: string) => nom.replace(/\.[^.]+$/, "");

/**
 * Pose une valeur du dossier dans le champ du même nom, s'il est affiché. Rend vrai si le champ existait.
 * Cases : cochées pour « on » (ou pour chaque valeur d'une liste, comme les précisions d'équipement).
 */
function poserValeur(f: HTMLFormElement, nom: string, valeur: string | string[]): boolean {
  const el = f.elements.namedItem(nom);
  if (!el) return false;
  const valeurs = Array.isArray(valeur) ? valeur : [valeur];
  const cases = el instanceof RadioNodeList ? Array.from(el) : [el];
  let pose = false;
  for (const c of cases) {
    if (c instanceof HTMLInputElement && (c.type === "checkbox" || c.type === "radio")) {
      const voulu = c.type === "checkbox" && c.value === "on" ? valeurs.includes("on") : valeurs.includes(c.value);
      // Une case cochée par un clic : l'écran en est prévenu (une question à choix multiple requise compte ses cases)
      if (c.type === "checkbox" && c.checked !== voulu && !c.disabled) c.click();
      c.checked = voulu;
      pose = true;
    } else if ((c instanceof HTMLInputElement && c.type !== "file" && c.type !== "hidden") || c instanceof HTMLTextAreaElement || c instanceof HTMLSelectElement) {
      c.value = valeurs[0] ?? "";
      pose = true;
    }
  }
  return pose;
}
/** Libellé d'un nom d'envoi rempli par la conversation (« commande_reference » → « Référence de commande »). */
function libelleDuNom(nom: string): string {
  const id = (Object.keys(CHAMPS_CONVERSATION) as IdLu[]).find((x) => nomDEnvoi(x) === nom);
  return id ? CHAMPS_VENTE[id].libelle : (CHAMPS_VENTE["correction.mesures"].noms as readonly string[]).includes(nom) ? `Correction (${nom.replace("_", " ")})` : nom;
}

/** Une pièce que l'on dépose avec les autres pièces de la vente (sinon le départ a son propre champ). */
const pieceDuVente = (nom: string) => ([...TYPES_PIECE_VENTE, ...DOCS_DEPART] as readonly string[]).includes(nom);
const NOMS_INFOS: Record<string, string> = { telephone: "Téléphone", mutuelle: "Mutuelle", plateforme: "Plateforme", notes: "Notes pour Miya" };
const libelleDemande = (n: NiveauDemande) => (n.genre === "information" ? NOMS_INFOS[n.nom] ?? n.nom : n.nom);
const niveauDemande = (n: NiveauDemande) => (n.requis ? "Requis" : n.niveau === "requis_si" ? "Pas requis pour cette vente" : "Facultatif");
/** Le nom d'une rubrique dans un renvoi : celui donné par la créatrice, sinon le texte d'origine du renvoi. */
const nomRubrique = (reglee: VenteReglee | null, numero: number, origine: string) => reglee?.rubriques[String(numero)] || origine;
/** Où l'opticien remplit ce que le départ demande. */
function ouSaisir(n: NiveauDemande, reglee: VenteReglee | null): string {
  if (n.genre === "document") return pieceDuVente(n.nom) ? `Dans « ${nomRubrique(reglee, 1, "Documents")} », type « ${n.nom} ».` : "";
  const mutuelle = `Dans « ${nomRubrique(reglee, 3, "Mutuelle")} ».`;
  return { telephone: `Dans « ${nomRubrique(reglee, 2, "Client et visite")} ».`, mutuelle, plateforme: mutuelle,
    notes: `Dans « ${nomRubrique(reglee, 6, "Récapitulatif")} ».` }[n.nom] ?? "";
}

const CHAMPS_AIDE_VISITE = "Miya commence dans votre logiciel : elle cherche la fiche, la visite, les devis et les demandes existantes avant de créer quoi que ce soit.";

/** Identifiant de champ « suite.* » de chaque suite après l'accord. */
const SUITE_ID = { facture: "facture", envoiMutuelle: "envoi_mutuelle", teletransmission: "teletransmission", paiements: "paiements" } as const;

function libelleReprise(r: string, h: HabitudesVente): string {
  if (r === "couverture") return `Financement : ${h.couverture}`;
  if (r === "responsable") return `Qui commande : ${h.responsable}`;
  if (r === "classement") return `Classement « À facturer » : ${libelleClassement(h.classement)}`;
  if (r === "devisSigne") return `Devis signé : ${libelleDe(DEVIS_SIGNE, h.devisSigne)}`;
  const s = SUITES_APRES_ACCORD.find((x) => r === `suites.${x.id}`);
  return s ? `${s.label} : ${libelleDe(QUI_FAIT, h.suites[s.id])}` : r;
}

function Ligne({ titre, valeur, manque = "—", modifier }: { titre: string; valeur: string | false | undefined; manque?: string; modifier?: () => void }) {
  return <div className="vente-recap-ligne">
    <dt>{titre}</dt>
    <dd>{valeur || <span className="muted">{manque}</span>}</dd>
    {modifier && <button type="button" className="link vente-modifier" onClick={modifier}>Modifier</button>}
  </div>;
}

function CarteDepart({ d, choix, choisir, actuel }: { d: DepartVente; choix: string; choisir: (id: string) => void; actuel?: string }) {
  return <label className={`vente-depart${choix === d.id ? " selectionnee" : ""}`}>
    <input type="radio" name="choix" value={d.id} checked={choix === d.id} required onChange={() => choisir(d.id)} onClick={() => choisir(d.id)} />
    <span className="vente-depart-num" aria-hidden>{d.numero}</span>
    <span className="vente-depart-texte"><strong>{d.label}</strong><small>{d.aide}</small>{actuel === d.id && <span className="chip vente-depart-actuel">Tâche actuelle</span>}</span>
  </label>;
}
