import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { creerControleDesktop, demandePendantMission } from "../worker/controle-desktop";

test("Desktop traite l'arrêt seulement après la mission et ignore les commandes d'une autre instance", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  const controle = creerControleDesktop({ repertoire, version: "essai" });
  const commande = (action: string, pid = process.pid) => writeFile(join(repertoire, "command.json"),
    JSON.stringify({ id: randomUUID(), pid, action }));
  try {
    assert.equal(await controle.actualiser(), "disponible");
    await commande("stop", process.pid + 1);
    assert.equal(await controle.actualiser(), "disponible");
    await commande("pause");
    assert.equal(await controle.actualiser(), "pause");
    await commande("resume");
    assert.equal(await controle.actualiser(), "disponible");
    await controle.occuper("Ne journalise pas un nom de patient");
    const occupe = JSON.parse(await readFile(join(repertoire, "state.json"), "utf8"));
    assert.equal(occupe.etat, "occupe");
    assert.equal(occupe.mission, null);
    await commande("stop");
    assert.equal(await controle.actualiser(), "occupe");
    await controle.liberer();
    assert.equal(await controle.actualiser(), "arret");
    const stop = JSON.parse(await readFile(join(repertoire, "state.json"), "utf8"));
    assert.equal(stop.etat, "arret");
    assert.match(stop.ack, /^[a-z0-9-]+$/);
  } finally { await controle.liberer(); await rm(repertoire, { recursive: true, force: true }); }
});

test("une configuration locale invalide suspend la prise de missions", async () => {
  assert.equal(await creerControleDesktop({ repertoire: "relatif", version: "essai" }).actualiser(), "pause");
  assert.equal(await creerControleDesktop({ version: "cloud" }).actualiser(), "disponible");
});

test("pendant une mission, « Redémarrer » ou « Quitter » devient une demande d'arrêt, accusée seulement une fois la mission mise de côté", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  const controle = creerControleDesktop({ repertoire, version: "essai" });
  const id = randomUUID();
  try {
    await controle.occuper(randomUUID());
    assert.equal(controle.demande(), null);
    await writeFile(join(repertoire, "command.json"), JSON.stringify({ id, pid: process.pid, action: "stop" }));
    // Lue pendant la mission (la même lecture que celle faite toutes les 3 s), sans accusé de réception
    assert.equal(await controle.actualiser(), "occupe");
    assert.equal(controle.demande()?.action, "stop");
    assert.equal(controle.demande()?.id, id);
    const avant = JSON.parse(await readFile(join(repertoire, "state.json"), "utf8"));
    assert.equal(avant.etat, "occupe");
    assert.notEqual(avant.ack, id);
    // Aucun geste sûr atteint à temps : l'arrêt est accusé depuis l'extérieur de la mission
    await controle.accuserArret();
    const apres = JSON.parse(await readFile(join(repertoire, "state.json"), "utf8"));
    assert.equal(apres.etat, "arret");
    assert.equal(apres.ack, id);
    assert.equal(apres.mission, null);
    // Le robot s'arrête : plus rien ne change son état
    await controle.liberer();
    assert.equal(JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")).etat, "arret");
    assert.equal(await controle.actualiser(), "arret");
  } finally { await rm(repertoire, { recursive: true, force: true }); }
});

test("pendant une mission, « Mettre en pause » du poste est une demande ; « Reprendre » l'annule ; la pause est accusée après la mission", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  const controle = creerControleDesktop({ repertoire, version: "essai" });
  const commande = async (action: string) => {
    const id = randomUUID();
    await writeFile(join(repertoire, "command.json"), JSON.stringify({ id, pid: process.pid, action }));
    return id;
  };
  try {
    await controle.occuper(randomUUID());
    await commande("pause");
    await controle.actualiser();
    assert.equal(controle.demande()?.action, "pause");
    await commande("resume");
    await controle.actualiser();
    assert.equal(controle.demande(), null);
    const pause = await commande("pause");
    await controle.actualiser();
    assert.equal(controle.demande()?.action, "pause");
    // « accuserArret » n'accuse jamais une pause
    await controle.accuserArret();
    assert.equal(JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")).etat, "occupe");
    // Mission mise en pause puis libérée : la pause du poste est appliquée et accusée, comme avant
    await controle.liberer();
    assert.equal(controle.demande(), null);
    assert.equal(await controle.actualiser(), "pause");
    assert.equal(JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")).ack, pause);
  } finally { await controle.liberer(); await rm(repertoire, { recursive: true, force: true }); }
});

test("entre deux missions, l'arrêt ferme d'abord le Chrome du robot puis l'accuse", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  const ordre: string[] = [];
  const controle = creerControleDesktop({ repertoire, version: "essai", avantArret: async () => {
    const etat = JSON.parse(await readFile(join(repertoire, "state.json"), "utf8").catch(() => "{}"));
    ordre.push(`chrome fermé (état publié : ${etat.etat ?? "aucun"})`);
  } });
  try {
    assert.equal(await controle.actualiser(), "disponible");
    await writeFile(join(repertoire, "command.json"), JSON.stringify({ id: randomUUID(), pid: process.pid, action: "stop" }));
    assert.equal(await controle.actualiser(), "arret");
    assert.deepEqual(ordre, ["chrome fermé (état publié : disponible)"]);
    assert.equal(JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")).etat, "arret");
  } finally { await rm(repertoire, { recursive: true, force: true }); }
});

test("demandePendantMission : la dernière commande l'emporte et le délai part de la première demande", () => {
  const stop = { id: "a", action: "stop" as const };
  const d1 = demandePendantMission(stop, null, null, 1_000);
  assert.deepEqual(d1, { id: "a", action: "stop", depuis: 1_000 });
  // Même action redemandée (nouvel identifiant) : l'heure de la première demande est gardée, l'accusé suivra le nouvel identifiant
  assert.deepEqual(demandePendantMission({ id: "b", action: "stop" }, null, d1, 9_000), { id: "b", action: "stop", depuis: 1_000 });
  // Autre action : nouvelle heure
  assert.deepEqual(demandePendantMission({ id: "c", action: "pause" }, null, d1, 9_000), { id: "c", action: "pause", depuis: 9_000 });
  // « Reprendre » annule
  assert.equal(demandePendantMission({ id: "d", action: "resume" }, null, d1, 9_000), null);
  // Commande déjà accusée, ou fichier absent : rien ne change
  assert.equal(demandePendantMission({ id: "a", action: "stop" }, "a", null, 9_000), null);
  assert.equal(demandePendantMission(null, null, d1, 9_000), d1);
});

test("hors mission, l'état est publié toutes les 3 s même si la boucle du robot est longue (dossiers du bureau, abonnement inactif)", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  mock.timers.enable({ apis: ["setInterval"] });
  try {
    const controle = creerControleDesktop({ repertoire, version: "essai" });
    assert.equal(await controle.actualiser(), "disponible");
    const lire = async () => JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")) as { etat: string; vuLe: string };
    const premier = await lire();
    await new Promise((r) => setTimeout(r, 20));
    // Aucun nouvel appel de la boucle : la publication régulière suffit à montrer que le robot vit
    mock.timers.tick(3_000);
    await new Promise((r) => setTimeout(r, 50));
    const second = await lire();
    assert.equal(second.etat, "disponible");
    assert.ok(second.vuLe > premier.vuLe);
  } finally { mock.timers.reset(); await rm(repertoire, { recursive: true, force: true }); }
});

test("robot relancé par Miya Desktop alors que le poste était en pause : il démarre en pause jusqu'à « Reprendre »", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  try {
    const controle = creerControleDesktop({ repertoire, version: "essai", enPause: true });
    assert.equal(await controle.actualiser(), "pause");
    assert.equal(JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")).etat, "pause");
    await writeFile(join(repertoire, "command.json"), JSON.stringify({ id: randomUUID(), pid: process.pid, action: "resume" }));
    assert.equal(await controle.actualiser(), "disponible");
  } finally { await rm(repertoire, { recursive: true, force: true }); }
});

test("abonnement inactif dès le démarrage : l'attente publie l'état et écoute « Redémarrer » sans attendre sa fin", async () => {
  const repertoire = await mkdtemp(join(tmpdir(), "miya-controle-"));
  try {
    const controle = creerControleDesktop({ repertoire, version: "essai" });
    // Aucun appel préalable de actualiser() : c'est le cas d'un robot qui démarre alors que l'abonnement est inactif
    const attente = controle.patienter(60_000, 20);
    const etatPublie = async () => {
      for (let i = 0; i < 100; i++) {
        const lu = await readFile(join(repertoire, "state.json"), "utf8").catch(() => null);
        if (lu) return JSON.parse(lu) as { etat: string };
        await new Promise((r) => setTimeout(r, 10));
      }
      return null;
    };
    assert.equal((await etatPublie())?.etat, "disponible");
    const stop = randomUUID();
    await writeFile(join(repertoire, "command.json"), JSON.stringify({ id: stop, pid: process.pid, action: "stop" }));
    const debut = Date.now();
    assert.equal(await attente, "arret");
    assert.ok(Date.now() - debut < 5_000);
    const etat = JSON.parse(await readFile(join(repertoire, "state.json"), "utf8")) as { etat: string; ack: string };
    assert.equal(etat.etat, "arret");
    assert.equal(etat.ack, stop);
  } finally { await rm(repertoire, { recursive: true, force: true }); }
});

test("sans Miya Desktop, l'attente dure simplement le temps demandé", async () => {
  const controle = creerControleDesktop({ version: "essai" });
  const debut = Date.now();
  assert.equal(await controle.patienter(60, 20), "disponible");
  assert.ok(Date.now() - debut >= 55);
});
