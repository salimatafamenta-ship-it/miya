// Test de navigation sur le faux Supabase local. Aucune action métier n'est déclenchée.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("captures-stabilite",{recursive:true});
import { chromium } from "playwright";
import { UTILISATEURS } from "./donnees.mjs";
const BASE = process.env.APERCU_URL ?? "http://localhost:3100";
const b = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(qui) {
  const u = UTILISATEURS[qui];
  const access_token = `${b({alg:"HS256",typ:"JWT"})}.${b({sub:u.id,role:"authenticated",exp:4102444800,aud:"authenticated"})}.signature`;
  return {name:"sb-localhost-auth-token",value:"base64-"+b({access_token,token_type:"bearer",expires_in:3600,expires_at:4102444800,refresh_token:"faux",user:u}),url:BASE};
}
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const rapport=[];
async function scenario(nom, qui, largeur, fn) {
  if (process.env.APERCU_SCENARIOS && !nom.includes(process.env.APERCU_SCENARIOS)) return;
  const ctx=await browser.newContext({viewport:{width:largeur,height:900},isMobile:largeur<500,hasTouch:largeur<500,locale:"fr-FR"});
  if(qui)await ctx.addCookies([session(qui)]);
  const page=await ctx.newPage();
  try {
    await fn(page);
    rapport.push({nom,ok:true});console.log("OK",nom);
  } catch(e) {rapport.push({nom,ok:false,erreur:String(e)});console.error("ECHEC",nom,String(e));}
  finally {await ctx.close();}
}
async function ouvrir(p,path) {
  const r=await p.goto(BASE+path,{waitUntil:"networkidle",timeout:60000});
  assert.equal(r?.status(),200);
}
try {
  await scenario("Navigation mobile et retour focus","opticien",390,async p=>{
    await ouvrir(p,"/espace/assistant");
    const btn=p.getByRole("button",{name:"Ouvrir le menu",exact:true});
    await btn.click();
    await p.locator("#menu-principal.ouvert").waitFor();
    await p.keyboard.press("Escape");
    await p.waitForFunction(()=>!document.querySelector("#menu-principal")?.classList.contains("ouvert"));
    assert.equal(await btn.getAttribute("aria-expanded"),"false");
    assert.equal(await btn.evaluate(e=>document.activeElement===e),true);
    await btn.click();
    await p.locator("#menu-principal").getByRole("link",{name:"Assistant",exact:true}).click();
    await p.waitForFunction(()=>!document.querySelector("#menu-principal")?.classList.contains("ouvert"));
  });
  await scenario("Thème et barre latérale persistants","opticien",1440,async p=>{
    await ouvrir(p,"/espace/dossiers");
    await p.locator("#menu-principal").getByRole("combobox",{name:"Apparence",exact:true}).selectOption("sombre");
    await p.waitForFunction(()=>document.documentElement.dataset.theme==="dark");
    await p.getByRole("button",{name:"Réduire la barre latérale",exact:true}).click();
    await p.waitForFunction(()=>document.documentElement.dataset.barre==="reduite");
    await p.reload({waitUntil:"networkidle"});
    assert.equal(await p.locator("html").getAttribute("data-theme"),"dark");
    assert.equal(await p.locator("html").getAttribute("data-barre"),"reduite");
  });
  await scenario("Miya Live : journal, plein écran et contrôle accessible","admin",1440,async p=>{
    await ouvrir(p,"/espace/missions/f0000000-0000-4000-8000-000000000004");
    const live=p.locator(".mission-direct");
    await live.getByText("Vous contrôlez le navigateur",{exact:true}).waitFor();
    const journal=p.locator("#journal-miya-live");
    await live.getByRole("button",{name:"Masquer le journal",exact:true}).click();
    assert.equal(await journal.isVisible(),false);
    await live.getByRole("button",{name:"Afficher le journal",exact:true}).click();
    assert.equal(await journal.isVisible(),true);
    await live.getByRole("button",{name:"Plein écran",exact:true}).click();
    await live.getByRole("button",{name:"Quitter le plein écran",exact:true}).waitFor();
    assert.equal(await live.getByRole("button",{name:"Rendre la main à Miya",exact:true}).isVisible(),true);
    await p.screenshot({path:"captures-stabilite/miya-live-supervision.png"});
    await live.getByRole("button",{name:"Quitter le plein écran",exact:true}).click();
    await live.getByRole("button",{name:"Plein écran",exact:true}).waitFor();
  });
  await scenario("Équipement et correction conditionnelle","opticien",390,async p=>{
    await ouvrir(p,"/espace/vente");
    await p.locator('select[name="depart"]').selectOption("devis");
    assert.equal(await p.locator('input[name="od"]').isVisible(),true);
    await p.locator('input[name="od"]').fill("-2,00");
    await p.locator('select[name="transition"]').selectOption("Oui");
    assert.equal(await p.locator('select[name="couleur"]').isVisible(),true);
    await p.locator('input[name="type"][value="Lentilles"]').check();
    assert.equal(await p.locator('input[name="avec_lentilles"]').count(),0);
    // Pas de soumission.
  });
  await scenario("Onglets du dossier","opticien",390,async p=>{
    await ouvrir(p,"/espace/dossiers/d0000000-0000-4000-8000-000000000001");
    await p.locator(".onglets-dossier").getByRole("link",{name:"Conversation",exact:true}).click();
    await p.waitForFunction(()=>document.querySelector(".fiche-dossier")?.getAttribute("data-section-active")==="conversation");
    assert.equal(await p.locator("#conversation").isVisible(),true);
    assert.equal(await p.locator("#documents").isVisible(),false);
    await p.locator(".onglets-dossier").getByRole("link",{name:"Documents",exact:true}).click();
    assert.equal(await p.locator("#documents").isVisible(),true);
  });
  await scenario("Onglets de tâche et annulation de confirmation","admin",390,async p=>{
    await ouvrir(p,"/espace/admin/taches/90000000-0000-4000-8000-000000000010");
    await p.locator(".onglets-tache").getByRole("link",{name:"Étapes",exact:true}).click();
    await p.waitForFunction(()=>document.querySelector(".editeur-page")?.getAttribute("data-section-active")==="etapes");
    assert.equal(await p.locator("#etapes").isVisible(),true);
    assert.equal(await p.locator("#general").isVisible(),false);
    await p.getByLabel("Autres actions",{exact:true}).click();
    await p.getByRole("button",{name:"Supprimer cette tâche",exact:true}).click();
    const d=p.locator("dialog.miya-confirmation[open]");
    await d.waitFor();
    await d.getByRole("button",{name:"Annuler",exact:true}).click();
    await d.waitFor({state:"hidden"});
  });
  await scenario("Assistant créateur : géométrie, clics et historique unique","admin",1734,async p=>{
    await ouvrir(p,"/espace/admin/assistant");
    await p.locator("#menu-principal").getByRole("combobox",{name:"Apparence",exact:true}).selectOption("sombre");
    const nav=p.locator("#menu-principal"),chat=p.locator(".assistant-espace .chat");
    assert.equal(await p.locator(".assistant-liste").count(),0);
    const n=await nav.boundingBox(),c=await chat.boundingBox();
    assert.ok(n && c && Math.abs(n.x)<1 && Math.abs(n.width-260)<2 && c.x>=n.width-1);
    assert.equal(await p.locator(".nav-defile").evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    const composer=await p.locator(".chat-saisie .composer").boundingBox();
    const accueil=await p.locator(".chat-accueil").boundingBox();
    assert.ok(composer&&accueil&&c&&Math.abs(composer.x+composer.width/2-(c.x+c.width/2))<2);
    assert.ok(composer&&composer.width<=760.5&&composer.y+composer.height>450,"La saisie de la nouvelle conversation doit être sous le centre.");
    assert.ok(accueil && composer && composer.y > accueil.y + accueil.height,"Le champ de saisie doit suivre les actions.");
    const historique=nav.getByRole("button",{name:"Conversations récentes"});
    await historique.click();
    await p.reload({waitUntil:"networkidle"});
    await p.locator('.nav-conversations > button[aria-expanded="false"]').waitFor();
    assert.equal(await historique.getAttribute("aria-expanded"),"false");
    await historique.click();
    const texte=p.getByRole("textbox",{name:"Message",exact:true});
    await texte.fill("Brouillon fictif à conserver");
    await nav.getByRole("link",{name:"Intelligence Miya",exact:true}).click();
    await p.waitForURL("**/espace/admin/intelligence");
    await nav.getByRole("link",{name:"Assistant",exact:true}).click();
    await p.waitForURL("**/espace/admin/assistant");
    await texte.waitFor();
    assert.equal(await texte.inputValue(),"Brouillon fictif à conserver");
    const renommer=nav.getByRole("button",{name:/Renommer «/}).first();
    await renommer.click();
    const nom=p.getByRole("dialog",{name:"Renommer la conversation"});
    await nom.getByRole("textbox",{name:"Titre"}).waitFor();
    await p.keyboard.press("Escape");
    await nom.waitFor({state:"hidden"});
    await p.getByText("Exemples de demandes",{exact:true}).click();
    assert.ok(accueil&&c&&Math.abs(accueil.x+accueil.width/2-(c.x+c.width/2))<2);
    const choix=p.getByRole("button",{name:"Essais cette semaine",exact:true});
    await choix.click();
    assert.equal(await p.getByRole("textbox",{name:"Message",exact:true}).inputValue(),"Où en sont les essais cette semaine ?");
    await p.getByRole("textbox",{name:"Message",exact:true}).fill("");
    await p.screenshot({path:"captures-stabilite/assistant-createur-sombre.png"});
    await p.locator("#menu-principal").getByRole("combobox",{name:"Apparence",exact:true}).selectOption("clair");
    await p.screenshot({path:"captures-stabilite/assistant-createur-clair.png"});
    await nav.getByRole("link",{name:"Intelligence Miya",exact:true}).click();
    await p.waitForURL("**/espace/admin/intelligence");
    assert.equal(await p.getByRole("heading",{name:"Intelligence Miya",exact:true}).isVisible(),true);
    await nav.getByRole("link",{name:"Assistant",exact:true}).click();
    await p.waitForURL("**/espace/admin/assistant");
    const suppression=nav.getByRole("button",{name:/Supprimer «/}).first();
    await suppression.click();
    const d=p.locator("dialog.miya-confirmation[open]");
    await d.waitFor();
    await d.getByRole("button",{name:"Annuler",exact:true}).click();
    await d.waitFor({state:"hidden"});
  });
  await scenario("Assistant actif : compositeur et titres longs","admin",1440,async p=>{
    await ouvrir(p,"/espace/admin/assistant?c=00000000-0000-4000-8000-000000000002");
    await p.locator(".chat .message").first().waitFor();
    const compositeur = await p.locator(".chat-saisie").boundingBox();
    assert.ok(compositeur && compositeur.y + compositeur.height >= 896,"La saisie reste en bas dans une conversation active.");
    const titre=p.locator(".nav-conversations .nav-lien[title]").last();
    assert.ok((await titre.getAttribute("title"))?.length > 100,"Le titre complet est disponible.");
    assert.equal(await titre.locator(".nav-libelle").evaluate(e=>e.scrollWidth > e.clientWidth),true);
    await p.setViewportSize({width:1024,height:540});
    assert.equal(await p.locator(".nav-defile").evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    assert.equal(await p.getByRole("button",{name:"Se déconnecter",exact:true}).isVisible(),true);
    await p.getByRole("button",{name:"Réduire la barre latérale",exact:true}).click();
    assert.equal(await p.getByRole("combobox",{name:"Apparence",exact:true}).isEnabled(),true);
    await p.screenshot({path:"captures-stabilite/assistant-conversation-active.png"});
  });
  await scenario("Formulaire stable pendant un clic réel","opticien",1440,async p=>{
    await ouvrir(p,"/espace/vente");
    const champ=p.locator('input[name="titre"]');
    const carte=champ.locator("xpath=ancestor::fieldset[1]");
    await champ.scrollIntoViewIfNeeded();
    const a=await carte.boundingBox(), b=await champ.boundingBox();
    assert.ok(a&&b);
    await p.mouse.move(b.x+b.width/2,b.y+b.height/2);
    await p.mouse.down();
    await p.waitForTimeout(300);
    const c=await carte.boundingBox();
    assert.ok(c&&Math.abs(c.x-a.x)<1&&Math.abs(c.y-a.y)<1&&Math.abs(c.width-a.width)<1);
    assert.equal(await carte.evaluate(e=>getComputedStyle(e).transform),"none");
    await p.mouse.up();
    assert.equal(await champ.evaluate(e=>document.activeElement===e),true);
    await champ.fill("Exemple fictif");
    assert.equal(await champ.inputValue(),"Exemple fictif");
  });
  await scenario("Assistant mobile : boutons réellement accessibles","admin",390,async p=>{
    await ouvrir(p,"/espace/admin/assistant");
    assert.equal(await p.locator(".assistant-liste").count(),0);
    await p.getByText("Exemples de demandes",{exact:true}).click();
    await p.getByRole("button",{name:"Essais cette semaine",exact:true}).click();
    assert.equal(await p.getByRole("textbox",{name:"Message",exact:true}).inputValue(),"Où en sont les essais cette semaine ?");
    await p.getByRole("textbox",{name:"Message",exact:true}).fill("");
    await p.screenshot({path:"captures-stabilite/assistant-createur-mobile.png"});
  });
  await scenario("Tableau de bord : liste longue, largeur et navigation","opticien",1734,async p=>{
    await ouvrir(p,"/espace/tableau");
    const zone=p.locator(".tableau-demande"),liste=p.locator(".tableau-a-faire");
    const z=await zone.boundingBox(), l=await liste.boundingBox();
    assert.ok(z&&l&&Math.abs(z.x-l.x)<2&&Math.abs(z.width-l.width)<2);
    assert.ok(z.width>=1000&&z.width<=1216.5,"Le contenu doit être centré, sans s’étirer sur tout l’écran.");
    const cadre=await p.locator(".cadre-page").boundingBox();assert.ok(cadre&&Math.abs(z.x+z.width/2-(cadre.x+cadre.width/2))<2);
    const entries=liste.locator(".liste-page-element:not([hidden])");
    assert.equal(await entries.count(),5);
    const premier=await entries.first().innerText();
    await liste.getByRole("button",{name:"Page suivante : Tâches à faire"}).click();
    assert.equal(await entries.count(),5);
    assert.notEqual(await entries.first().innerText(),premier);
    await liste.getByRole("button",{name:"Page précédente : Tâches à faire"}).click();
    assert.equal(await entries.first().innerText(),premier);
    await entries.first().getByRole("button",{name:/Rappeler le client/}).click();
    assert.equal(await entries.first().getByRole("button",{name:"Marquer comme fait"}).isVisible(),true);
    await entries.first().getByRole("button",{name:/Rappeler le client/}).click();
    await p.screenshot({path:"captures-stabilite/tableau-large.png",fullPage:true});
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  });
  await scenario("Sites et accès : pop-up, consultation préservée et fermeture","opticien",1440,async p=>{
    await ouvrir(p,"/espace/acces");
    assert.equal(await p.locator(".acces-categories").isVisible(),true);
    assert.equal(await p.locator(".acces-mode").isVisible(),true);
    assert.equal(await p.getByRole("dialog").count(),0);
    await p.screenshot({path:"captures-stabilite/sites-acces.png",fullPage:true});
    await p.getByRole("link",{name:"Ajouter un site",exact:true}).click();
    let d=p.getByRole("dialog",{name:"Ajouter un site",exact:true});
    await d.waitFor();
    assert.equal(await d.locator('input[name="nom"]').isVisible(),true);
    assert.equal(await p.locator(".acces-filtres").isVisible(),true);
    await p.screenshot({path:"captures-stabilite/sites-ajout-popup.png"});
    await d.getByRole("button",{name:"Annuler",exact:true}).click();
    await d.waitFor({state:"hidden"});
    await p.getByRole("link",{name:"Importer",exact:true}).click();
    d=p.getByRole("dialog",{name:"Importer des sites",exact:true});
    await d.waitFor();
    assert.equal(await d.getByRole("heading",{name:"Importer depuis Google Chrome"}).isVisible(),true);
    await p.keyboard.press("Escape");
    await d.waitFor({state:"hidden"});
    await p.getByRole("link",{name:"Configurer",exact:true}).click();
    d=p.getByRole("dialog",{name:"Où travaille Miya ?",exact:true});
    await d.waitFor();
    assert.equal(await d.getByRole("button",{name:"Sur le serveur",exact:true}).isVisible(),true);
    await p.keyboard.press("Escape");
    await d.waitFor({state:"hidden"});
    await p.locator(".acces-modifier").first().click();
    d=p.getByRole("dialog",{name:/^Modifier /});
    await d.waitFor();
    assert.equal(await d.locator('input[name="nom"]').isVisible(),true);
    await d.getByRole("button",{name:"Annuler",exact:true}).click();
    await d.waitFor({state:"hidden"});
  });
  await scenario("Marketing : actions contextuelles","admin",1440,async p=>{
    await ouvrir(p,"/espace/admin/marketing");
    assert.equal(await p.locator('input[name="nom_liste"]').count(),0);
    await p.getByRole("link",{name:"Ajouter un prospect",exact:true}).click();
    const d=p.getByRole("dialog",{name:"Ajouter un prospect",exact:true});
    await d.waitFor();
    await d.locator('input[name="email"]').fill("exemple@example.invalid");
    await d.getByRole("button",{name:"Annuler",exact:true}).click();
    await d.waitFor({state:"hidden"});
    await p.getByRole("link",{name:"Importer",exact:true}).click();
    const imp=p.getByRole("dialog",{name:"Importer une liste d’emails",exact:true});
    await imp.waitFor();
    await imp.getByRole("button",{name:"Annuler",exact:true}).click();
    await imp.waitFor({state:"hidden"});
  });
  await scenario("Sites et accès mobile : fenêtre stable","opticien",390,async p=>{
    await ouvrir(p,"/espace/acces");
    await p.getByRole("link",{name:"Ajouter un site",exact:true}).click();
    const d=p.getByRole("dialog",{name:"Ajouter un site",exact:true});
    await d.waitFor();
    await d.locator('input[name="nom"]').fill("Exemple fictif");
    assert.equal(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
    await p.screenshot({path:"captures-stabilite/sites-ajout-mobile.png"});
    await d.getByRole("button",{name:"Annuler",exact:true}).click();
    await d.waitFor({state:"hidden"});
  });
  await scenario("Aide intégrée : aucune superposition des commandes","opticien",1440,async p=>{
    await ouvrir(p,"/espace/acces");
    assert.equal(await p.locator(".aide-flottant").count(),0);
    const aide=p.locator(".entete-page").getByRole("button",{name:"Aide : écrire à l’équipe Miya"});
    await aide.click();
    const d=p.getByRole("dialog",{name:"Écrire à l'équipe Miya"});
    await d.waitFor();
    await d.getByRole("button",{name:"Fermer",exact:true}).click();
    await d.waitFor({state:"hidden"});
    await p.locator(".acces-modifier").first().click();
    const modifier=p.getByRole("dialog",{name:/^Modifier /});
    await modifier.waitFor();
    await modifier.getByRole("button",{name:"Annuler",exact:true}).click();
    await modifier.waitFor({state:"hidden"});
  });
  await scenario("Tableau mobile : liste courte et pas de débordement","opticien",390,async p=>{
    await ouvrir(p,"/espace/tableau");
    assert.equal(await p.locator(".tableau-a-faire .liste-page-element:not([hidden])").count(),5);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await p.screenshot({path:"captures-stabilite/tableau-mobile.png",fullPage:true});
  });
  await scenario("Bibliothèque unique : création et démonstration à la demande","admin",1440,async p=>{
    await ouvrir(p,"/espace/apprendre");
    await p.waitForURL("**/espace/admin/taches");
    await p.getByRole("heading",{name:"Bibliothèque des tâches",exact:true}).waitFor();
    assert.equal(await p.locator('input[name="titre"]').count(),0);
    await p.getByRole("link",{name:"Nouvelle tâche",exact:true}).click();
    const d=p.getByRole("dialog",{name:"Nouvelle tâche",exact:true});await d.waitFor();
    await d.locator('input[name="titre"]').fill("Tâche fictive");
    await d.getByRole("button",{name:"Fermer",exact:true}).first().click();await d.waitFor({state:"hidden"});
    await p.getByRole("link",{name:"Montrer une tâche",exact:true}).click();
    const m=p.getByRole("dialog",{name:"Montrer une tâche à Miya",exact:true});await m.waitFor();
    await m.locator('input[name="titre"]').fill("Démonstration fictive");
    assert.equal(await m.getByRole("button",{name:"Commencer la démonstration",exact:true}).isEnabled(),true);
    await p.screenshot({path:"captures-stabilite/bibliotheque-demonstration.png"});
    await p.keyboard.press("Escape");await m.waitFor({state:"hidden"});
    await p.getByRole("link",{name:"Mini-tâches",exact:true}).click();
    await p.waitForURL("**/espace/admin/taches?type=mini");
    assert.equal(await p.getByRole("link",{name:"Mini-tâches",exact:true}).getAttribute("aria-current"),"page");
  });
  await scenario("Éditeur desktop : vrais onglets, saisie conservée","admin",1440,async p=>{
    await ouvrir(p,"/espace/admin/taches/90000000-0000-4000-8000-000000000010");
    await p.locator(".editeur-page[data-section-active=general]").waitFor();
    assert.equal(await p.locator("#general").isVisible(),true);
    assert.equal(await p.locator("#etapes").isVisible(),false);
    const titre=p.locator("#general").getByRole("textbox",{name:"Titre",exact:true});
    await titre.fill("Titre de test non enregistré");
    await p.locator(".onglets-tache").getByRole("link",{name:"Étapes",exact:true}).click();
    assert.equal(await p.locator("#etapes").isVisible(),true);
    assert.equal(await p.locator("#general").isVisible(),false);
    await p.locator(".onglets-tache").getByRole("link",{name:"Essais",exact:true}).click();
    assert.equal(await p.locator("#essais").isVisible(),true);
    assert.equal(await p.locator(".editeur-formulaire").isVisible(),false);
    await p.locator(".onglets-tache").getByRole("link",{name:"Général",exact:true}).click();
    assert.equal(await titre.inputValue(),"Titre de test non enregistré");
  });
  await scenario("Améliorer et Automatiser : espaces distincts","admin",1440,async p=>{
    await ouvrir(p,"/espace/admin?vue=lecons");
    assert.equal(await p.locator("#lecons").isVisible(),true);
    assert.equal(await p.locator("#regles").count(),0);
    await p.getByRole("link",{name:/^Règles actives/}).click();
    await p.locator("#regles").waitFor();
    assert.equal(await p.locator("#lecons").count(),0);
    await p.getByRole("link",{name:"Ajouter une règle",exact:true}).click();
    const d=p.getByRole("dialog",{name:"Ajouter une règle",exact:true});await d.waitFor();
    await d.getByRole("button",{name:"Annuler",exact:true}).click();await d.waitFor({state:"hidden"});
    await ouvrir(p,"/espace/admin/automatisations");
    await p.getByRole("heading",{name:"Mes automatisations",exact:true}).waitFor();
    await p.getByRole("link",{name:"Planifier une tâche",exact:true}).click();
    await p.getByRole("heading",{name:"Choisir une tâche récurrente",exact:true}).waitFor();
    assert.equal(await p.locator('form select[name="frequence"]').count(),0);
  });
  await scenario("Pages centrées : grands écrans et formulaires","admin",1734,async p=>{
    for(const url of ["/espace/admin/pilotage","/espace/admin/intelligence","/espace/acces","/espace/admin/taches","/espace/admin/marketing"]){
      await ouvrir(p,url);
      const page=await p.locator("main.content > .page").boundingBox(), cadre=await p.locator(".cadre-page").boundingBox();
      assert.ok(page&&cadre&&Math.abs(page.x+page.width/2-(cadre.x+cadre.width/2))<2,"Page centrée : "+url);
      assert.ok(page.width<=1216.5,"Largeur maximale : "+url);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    }
    await ouvrir(p,"/espace/admin/intelligence");
    await p.screenshot({path:"captures-stabilite/intelligence-centree.png"});
    await ouvrir(p,"/espace/acces");
    await p.screenshot({path:"captures-stabilite/acces-centres.png"});
  });
  await scenario("Connexion : mot de passe affichable",null,390,async p=>{
    await ouvrir(p,"/login");
    const input=p.locator('input[name="password"]');
    await input.fill("exemple-fictif-123");
    await p.getByRole("button",{name:"Afficher le mot de passe"}).click();
    assert.equal(await input.getAttribute("type"),"text");
    await p.getByRole("button",{name:"Masquer le mot de passe"}).click();
    assert.equal(await input.getAttribute("type"),"password");
  });
} finally {
  await browser.close();
  writeFileSync("rapport-interactions.json",JSON.stringify(rapport,null,2));
}
if(rapport.some(x=>!x.ok))process.exitCode=1;
