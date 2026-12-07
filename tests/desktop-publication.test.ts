import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { desktopAActualiser, lirePublicationDesktop, verifierPublicationDesktop } from "../lib/desktop-publication";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const cle = publicKey.export({ type: "spki", format: "der" }).toString("base64");
const site = "https://miya.example";
const p = { version: "1.2.3", sha256: "a".repeat(64), url: site + "/desktop/releases/MiyaDesktop-1.2.3.exe" };
function signer(x: unknown) {
  const donnees = Buffer.from(JSON.stringify(x));
  return { donnees: donnees.toString("base64"), signature: sign("RSA-SHA256", donnees, privateKey).toString("base64") };
}

test("Desktop accepte uniquement une publication signée vers un installateur sur son origine", () => {
  assert.deepEqual(verifierPublicationDesktop(signer(p), cle, site), p);
  for (const url of ["https://externe.example/desktop/releases/Miya.exe", site + "/ailleurs/Miya.exe",
    site + "/desktop/releases/Miya.exe?url=https://externe.example", site + "/desktop/releases/Miya.exe#x"]) {
    assert.equal(verifierPublicationDesktop(signer({ ...p, url }), cle, site), null);
  }
  assert.equal(verifierPublicationDesktop({ ...signer(p), donnees: signer({ ...p, version: "9.0" }).donnees }, cle, site), null);
  assert.equal(verifierPublicationDesktop(signer(p), "incorrecte", site), null);
});

test("Desktop masque le téléchargement si le serveur ne livre pas l’installateur", async () => {
  const lire = async (entree: URL | RequestInfo, options?: RequestInit) => {
    assert.equal(options?.redirect, "error");
    if (String(entree).endsWith(".json")) return Response.json(signer(p));
    assert.equal(options?.method, "HEAD");
    assert.equal(String(entree), p.url);
    return new Response(null, { headers: { "content-type": "application/octet-stream" } });
  };
  assert.deepEqual(await lirePublicationDesktop({ site, cle }, lire), p);
  assert.equal(await lirePublicationDesktop({ site, cle }, (u, o) => String(u).endsWith(".json") ? lire(u, o) : Promise.resolve(new Response("erreur"))), null);
  assert.equal(await lirePublicationDesktop({ site, cle: undefined }, async () => { throw new Error("appel superflu"); }), null);
  assert.equal(desktopAActualiser("1.2.2", p.version), true);
  assert.equal(desktopAActualiser("1.10.0", p.version), false);
  assert.equal(desktopAActualiser(null, p.version), false);
});
