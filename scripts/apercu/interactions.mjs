// Test de navigation sur le faux Supabase local. Aucune action métier n'est déclenchée.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { UTILISATEURS } from "./donnees.mjs";
const BASE = "http://localhost:3100";
const b = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function session(qui) {
  const u = UTILISATEURS[qui];
  const access_token = `${b({alg:"HS256",typ:"JWT"})}.${b({sub:u.id,role:"authenticated",exp:4102444800,aud:"authenticated"})}.signature`;
  return {name:"sb-localhost-auth-token",value:"base64-"+b({access_token,token_type:"bearer",expires_in:3600,expires_at:4102444800,refresh_token:"faux",user:u}),url:BASE};
}
const browser = await chromium.launch();
const rapport=[];
async function scenario(nom, qui, largeur, fn) {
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
    await p.getByRole("radio",{name:"Sombre",exact:true}).click();
    await p.waitForFunction(()=>document.documentElement.dataset.theme==="dark");
    await p.getByRole("button",{name:"Réduire la barre latérale",exact:true}).click();
    await p.waitForFunction(()=>document.documentElement.dataset.barre==="reduite");
    await p.reload({waitUntil:"networkidle"});
    assert.equal(await p.locator("html").getAttribute("data-theme"),"dark");
    assert.equal(await p.locator("html").getAttribute("data-barre"),"reduite");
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
