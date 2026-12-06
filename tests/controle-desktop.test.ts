import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { creerControleDesktop } from "../worker/controle-desktop";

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
