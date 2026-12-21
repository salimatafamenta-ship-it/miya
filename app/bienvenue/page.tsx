import { requireUser } from "@/lib/supabase/server";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { objet, reponsesDepuis } from "@/lib/inscription";
import { pourOpticien } from "@/lib/formulaires";
import { Inscription } from "./Inscription";

// Miya peut lire une photo ou un PDF de grille pendant l'import (action lireGrilleDocument)
export const maxDuration = 300;

const chaines = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Inscription du magasin : trois onglets, des pages courtes, enregistrées une par une. Elle lit le catalogue
 * commun (« La norme ») et les réponses du seul magasin connecté ; la rouvrir ne remet rien à zéro.
 */
export default async function BienvenuePage({ searchParams }: { searchParams: Promise<{ page?: string; reprendre?: string }> }) {
  const { page, reprendre } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: m }, catalogue] = await Promise.all([
    supabase.from("magasins").select("parametres, nom, adresse, siret, numero_adeli, finess, telephone, email").eq("owner_id", user.id).maybeSingle(),
    catalogueInscription(user.id),
  ]);
  const parametres = (m?.parametres ?? {}) as Record<string, unknown>;
  const { reponses, grilles } = reponsesDepuis(parametres, (m ?? {}) as Record<string, string | null>);
  const meta = objet(parametres.inscription);
  return (
    // Les consignes pour Miya restent au serveur : le navigateur reçoit seulement ce qui s'affiche
    <Inscription catalogue={catalogue.formulaire ? { ...catalogue, formulaire: pourOpticien(catalogue.formulaire) } : catalogue} initial={reponses} grillesInitiales={grilles}
      depart={{ position: typeof meta.position === "string" ? (meta.position === "2B2" ? "2A2" : meta.position) : "", plusTard: chaines(meta.plus_tard), commence: Number(meta.version) >= 2 }}
      pageDemandee={page ?? null} reprendre={reprendre === "1"} magasin={typeof m?.nom === "string" ? m.nom : ""} />
  );
}
