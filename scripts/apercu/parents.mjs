// Remonte les parents d'un élément qui déborde (diagnostic local) : node scripts/apercu/parents.mjs qui chemin selecteur
import { chromium } from "playwright";
import { UTILISATEURS } from "./donnees.mjs";
const [,, qui, chemin, sel] = process.argv;
const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const u = UTILISATEURS[qui];
const jeton = `${b({alg:"HS256"})}.${b({sub:u.id,exp:4102444800})}.s`;
const nav = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
await ctx.addCookies([{ name: "sb-localhost-auth-token", value: "base64-" + Buffer.from(JSON.stringify({ access_token: jeton, token_type: "bearer", expires_in: 3600, expires_at: 4102444800, refresh_token: "f", user: u })).toString("base64url"), url: "http://localhost:3100" }]);
const p = await ctx.newPage();
await p.goto("http://localhost:3100" + chemin, { waitUntil: "networkidle" });
console.log(await p.evaluate((sel) => {
  const W = document.documentElement.clientWidth;
  const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().right > W + 1);
  const out = [];
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const s = getComputedStyle(e);
    out.push(`${e.tagName.toLowerCase()}.${[...e.classList].join(".")} w=${Math.round(e.getBoundingClientRect().width)} d=${s.display} gtc=${s.gridTemplateColumns} style=${e.getAttribute("style") ?? ""}`);
  }
  if (el) out.unshift("TEXTE: " + el.outerHTML.slice(0, 300));
  return out.join("\n");
}, sel));
await nav.close();
