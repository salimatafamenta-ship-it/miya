import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Robot Miya : robot installé sur le PC d'un magasin. Il ne détient qu'un jeton de jumelage ;
 * à chaque appel, le serveur vérifie le jeton (non révoqué) et l'abonnement du magasin.
 */
export const hacher = (s: string) => createHash("sha256").update(s).digest("hex");

/** Code à 8 caractères, sans lettres ambiguës (0/O, 1/I/L). */
export function nouveauCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from(randomBytes(8), (b) => alphabet[b % alphabet.length]).join("");
}
export const nouveauJeton = () => randomBytes(32).toString("base64url");

export type RobotAutorise = { robotId: string; ownerId: string; email: string };
export type Refus = { erreur: string; statut: number };

/** L'abonnement permet-il au robot de travailler ? (admin : toujours ; essai : jusqu'à sa fin) */
export async function abonnementActif(ownerId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: u } = await db.auth.admin.getUserById(ownerId);
  if (u.user?.app_metadata?.role === "admin") return true;
  const { data: a } = await db.from("abonnements").select("statut, essai_fin").eq("owner_id", ownerId).maybeSingle();
  if (!a) return false;
  if (a.statut === "actif") return true;
  return a.statut === "essai" && (!a.essai_fin || a.essai_fin >= new Date().toISOString().slice(0, 10));
}

/** Vérifie le jeton présenté par le robot (en-tête Authorization: Bearer … ou x-api-key). */
export async function robotDepuisRequete(req: Request, verifierAbonnement = true): Promise<RobotAutorise | Refus> {
  const brut = req.headers.get("x-api-key") ?? req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!brut) return { erreur: "Robot non jumelé.", statut: 401 };
  const db = createAdminClient();
  const { data: r } = await db.from("robots_magasin").select("id, owner_id, revoque_le").eq("jeton_hash", hacher(brut)).maybeSingle();
  if (!r || r.revoque_le) return { erreur: "Ce robot a été déconnecté de Miya. Jumelez-le à nouveau depuis Réglages › Robot du magasin.", statut: 401 };
  if (verifierAbonnement && !(await abonnementActif(r.owner_id))) {
    return { erreur: "Abonnement Miya inactif : le robot est en pause jusqu'à la reprise de l'abonnement.", statut: 402 };
  }
  const { data: u } = await db.auth.admin.getUserById(r.owner_id);
  await db.from("robots_magasin").update({ vu_le: new Date().toISOString() }).eq("id", r.id);
  return { robotId: r.id, ownerId: r.owner_id, email: u.user?.email ?? "" };
}

export const estRefus = (x: RobotAutorise | Refus): x is Refus => "erreur" in x;
