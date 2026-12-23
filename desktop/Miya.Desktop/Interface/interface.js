"use strict";

const vue = document.body.dataset.vue;
const element = (id) => document.getElementById(id);
const cacher = (id, cache) => { element(id).hidden = Boolean(cache); };
const texte = (id, valeur) => { element(id).textContent = valeur ?? ""; };
const envoyer = (action, valeur) => window.chrome?.webview?.postMessage({ action, valeur });

document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-action]");
  if (!b || b.disabled) return;
  const action = b.dataset.action;
  const valeur = action === "connecter" ? element("nom-initial").value
    : action === "renommer" ? element("nom").value
    : action === "recuperer" ? [element("nom-initial").value, element("code").value] : undefined;
  envoyer(action, valeur);
  if (action === "recuperer") element("code").value = "";
});
if (vue === "coque") {
  document.addEventListener("pointerdown", (e) => {
    if (e.button === 0 && e.target.matches("[data-deplacer]")) envoyer("deplacer");
  });
} else {
  element("demarrage").addEventListener("change", (e) => envoyer("demarrage-windows", e.currentTarget.checked));
}

function renseigner(id, valeur) {
  const champ = element(id);
  if (document.activeElement !== champ && champ.dataset.serveur !== valeur) {
    champ.value = valeur ?? "";
    champ.dataset.serveur = valeur ?? "";
  }
}

function afficherRobot(s) {
  if (s.retour) { texte("retour", s.retour); cacher("retour", false); }
  else cacher("retour", true);
  texte("titre", s.jumele ? "Robot du magasin" : "Bienvenue dans Miya");
  texte("description", s.jumele ? "Supervisez le robot et gérez les réglages de cet ordinateur." : "Connectez cet ordinateur à votre magasin pour commencer.");
  cacher("connexion-initiale", s.jumele);
  cacher("migration", !s.ancien);
  cacher("depannage", s.jumele);
  cacher("carte-robot", !s.jumele);
  cacher("parametres", !s.jumele);
  cacher("test-connexion", !s.jumele);
  if (!s.jumele) renseigner("nom-initial", s.nom);
  else renseigner("nom", s.nom);
  texte("prerequis", s.prerequis);
  texte("prerequis-initial", s.prerequis);
  cacher("prerequis", !s.prerequis);
  cacher("prerequis-initial", !s.prerequis);
  texte("statut", s.statut);
  element("statut").dataset.etat = s.etat;
  texte("magasin", s.magasin);
  texte("nom-poste", s.nom);
  texte("vue", s.vuLe);
  texte("versions", s.versions);
  cacher("mission-ligne", !s.mission);
  cacher("demarrer", s.actif);
  element("demarrer").disabled = !!s.prerequis;
  cacher("pause", !s.actif || s.etat === "pause" || s.etat === "hors-ligne");
  cacher("resume", !s.actif || s.etat !== "pause");
  // Un robot qui ne répond plus peut toujours être redémarré ou arrêté (Miya l'arrête elle-même au besoin)
  cacher("restart", !s.actif);
  cacher("stop", !s.actif);
  element("demarrage").checked = s.demarrageWindows;
  texte("mise-a-jour-info", s.miseAJour);
  texte("navigateur", s.navigateur);
  texte("identifiant", s.identifiant ? "Identifiant du poste : " + s.identifiant : "");
}

window.chrome?.webview?.addEventListener("message", ({ data: s }) => {
  if (!s || typeof s !== "object") return;
  document.documentElement.dataset.theme = s.theme === "dark" ? "dark" : "light";
  if (vue === "coque") {
    texte("connexion", s.etiquette);
    document.querySelectorAll("nav button").forEach((b) => {
      if (b.dataset.action === s.page) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  } else afficherRobot(s);
});
