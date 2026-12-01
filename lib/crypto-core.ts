// Chiffrement AES-256-GCM partagé entre l'app (lib/crypto.ts) et le robot navigateur (worker/).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// ENCRYPTION_KEY : 32 octets en base64 (générer avec `openssl rand -base64 32`)
function cle() {
  const k = Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64");
  if (k.length !== 32) throw new Error("ENCRYPTION_KEY manquante ou invalide (32 octets base64).");
  return k;
}

export function chiffrer(clair: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cle(), iv);
  const data = Buffer.concat([c.update(clair, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function dechiffrer(chiffre: string): string {
  const [iv, tag, data] = chiffre.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", cle(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}
