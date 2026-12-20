"use client";
// Cadre de la fiche dossier : retient l'onglet affiché (six vrais onglets, anciens liens #conversation… conservés,
// bouton retour du navigateur compris) et la conversation avec Miya de CE dossier : brouillon, case
// « Miya lit et répond » et envoi sont partagés entre la vue d'ensemble et l'onglet Conversation.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { ajouterCommentaire } from "../../actions";

export const ONGLETS = [
  ["vue-ensemble", "Vue d’ensemble"], ["equipements", "Équipements"], ["conversation", "Conversation"],
  ["documents", "Documents"], ["prise-en-charge", "Prise en charge"], ["facturation", "Facturation et paiements"],
] as const;
export type OngletId = (typeof ONGLETS)[number][0];
const estOnglet = (v: string): v is OngletId => ONGLETS.some(([id]) => id === v);

type Contexte = {
  dossierId: string;
  actif: OngletId;
  /** Affiche un onglet ; `saisie` place le curseur dans la zone d'écriture de la conversation. */
  aller: (id: OngletId, o?: { saisie?: boolean }) => void;
  brouillon: string;
  ecrire: (texte: string) => void;
  miyaLit: boolean;
  cocher: (v: boolean) => void;
  envoi: boolean;
  erreur: string;
  envoyer: () => void;
  /** Une réponse est arrivée pendant que l'on regardait une autre rubrique. */
  nonLu: boolean;
  /** Augmente à chaque demande de placer le curseur dans la saisie. */
  demandeSaisie: number;
};

const Ctx = createContext<Contexte | null>(null);
export function useDossier() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useDossier s'utilise dans la fiche dossier.");
  return c;
}

const cle = (dossierId: string, nom: string) => `miya:dossier:${dossierId}:${nom}`;
// Mémoire locale du navigateur : jamais bloquante (navigation privée, stockage plein…)
const lire = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const garder = (k: string, v: string | null) => {
  try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* sans mémoire locale */ }
};

export function CadreDossier({ dossierId, dernierMessage, children }: {
  dossierId: string;
  /** Date du dernier message de Miya dans le fil (sert à signaler une réponse arrivée ailleurs). */
  dernierMessage: string | null;
  children: ReactNode;
}) {
  const [actif, setActif] = useState<OngletId>("vue-ensemble");
  const [brouillon, setBrouillon] = useState("");
  const [miyaLit, setMiyaLit] = useState(true);
  const [erreur, setErreur] = useState("");
  const [vu, setVu] = useState(dernierMessage);
  const [demandeSaisie, setDemandeSaisie] = useState(0);
  const [envoi, start] = useTransition();
  const verrou = useRef(false);
  const router = useRouter();

  // Onglet demandé par l'adresse (anciens liens directs) puis par les boutons précédent / suivant du navigateur
  useEffect(() => {
    const suivre = () => {
      let hash = window.location.hash.slice(1);
      try { hash = decodeURIComponent(hash); } catch { /* adresse mal formée : vue d'ensemble */ }
      setActif(estOnglet(hash) ? hash : "vue-ensemble");
    };
    suivre();
    window.addEventListener("hashchange", suivre);
    window.addEventListener("popstate", suivre);
    return () => { window.removeEventListener("hashchange", suivre); window.removeEventListener("popstate", suivre); };
  }, []);

  // Brouillon et case retrouvés pour ce dossier
  useEffect(() => {
    setBrouillon(lire(cle(dossierId, "brouillon")) ?? "");
    setMiyaLit(lire(cle(dossierId, "miya")) !== "0");
  }, [dossierId]);

  // Le fil est visible dans la vue d'ensemble et dans l'onglet Conversation : la réponse y est lue
  const filVisible = actif === "conversation" || actif === "vue-ensemble";
  useEffect(() => { if (filVisible) setVu(dernierMessage); }, [filVisible, dernierMessage]);

  const aller = useCallback<Contexte["aller"]>((id, o) => {
    setActif(id);
    if (window.location.hash.slice(1) !== id) {
      // Téléphone : fonctionnement d'origine, une rubrique à la fois sans allonger l'historique
      if (window.matchMedia("(max-width: 900px)").matches) window.history.replaceState(window.history.state, "", `#${id}`);
      else window.history.pushState(null, "", `#${id}`);
    }
    if (o?.saisie) setDemandeSaisie((n) => n + 1);
  }, []);

  const ecrire = useCallback((texte: string) => {
    setBrouillon(texte);
    garder(cle(dossierId, "brouillon"), texte || null);
  }, [dossierId]);
  const cocher = useCallback((v: boolean) => {
    setMiyaLit(v);
    garder(cle(dossierId, "miya"), v ? null : "0");
  }, [dossierId]);

  const envoyer = useCallback(() => {
    const texte = brouillon.trim();
    if (!texte || verrou.current) return;
    verrou.current = true;
    setErreur("");
    const form = new FormData();
    form.set("dossier_id", dossierId);
    form.set("texte", texte);
    if (miyaLit) form.set("miya", "on");
    start(async () => {
      try {
        await ajouterCommentaire(form);
        setBrouillon("");
        garder(cle(dossierId, "brouillon"), null);
      } catch (e) {
        unstable_rethrow(e);
        // Le message a pu être enregistré (et Miya a pu agir) avant l'erreur : le fil est rechargé pour le vérifier.
        // Le texte reste dans la zone d'écriture : rien n'est perdu
        router.refresh();
        setErreur("Votre message n’a peut-être pas été envoyé. Votre texte est conservé : vérifiez le fil ci-dessus avant de réessayer.");
      } finally { verrou.current = false; }
    });
  }, [brouillon, dossierId, miyaLit, router]);

  const nonLu = !!dernierMessage && dernierMessage !== vu && !filVisible;
  const valeur = useMemo<Contexte>(() => ({
    dossierId, actif, aller, brouillon, ecrire, miyaLit, cocher, envoi, erreur, envoyer, nonLu, demandeSaisie,
  }), [dossierId, actif, aller, brouillon, ecrire, miyaLit, cocher, envoi, erreur, envoyer, nonLu, demandeSaisie]);

  return <Ctx.Provider value={valeur}><div className="page fiche-dossier" data-section-active={actif}>{children}</div></Ctx.Provider>;
}

/**
 * Bouton qui ouvre un onglet de la fiche (« Répondre à Miya », « Voir tout le fil », « Ajouter le document »…).
 * `cible` : sélecteur du bloc à montrer une fois l'onglet affiché (ex. l'écran de Miya en direct).
 */
export function VersOnglet({ onglet, saisie, cible, className = "btn secondaire", children }: {
  onglet: OngletId; saisie?: boolean; cible?: string; className?: string; children: ReactNode;
}) {
  const { aller } = useDossier();
  return <a href={`#${onglet}`} className={className} onClick={(e) => {
    e.preventDefault();
    aller(onglet, { saisie });
    // Après l'affichage de l'onglet (le bloc est caché avant)
    if (cible) requestAnimationFrame(() => document.querySelector(cible)?.scrollIntoView({ block: "start" }));
  }}>{children}</a>;
}
