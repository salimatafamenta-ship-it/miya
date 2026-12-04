// Liste les éléments qui dépassent la largeur du téléphone (390 px) : node scripts/apercu/deborde.mjs opticien /espace/dossiers
import { chromium } from "playwright";
import { UTILISATEURS } from "./donnees.mjs";
const [,, qui, chemin] = process.argv;
const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const u = UTILISATEURS[qui];
const jeton = `${b({alg:"HS256"})}.${b({sub:u.id,exp:4102444800})}.s`;
const nav = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
await ctx.addCookies([{ name: "sb-localhost-auth-token", value: "base64-" + Buffer.from(JSON.stringify({ access_token: jeton, token_type: "bearer", expires_in: 3600, expires_at: 4102444800, refresh_token: "f", user: u })).toString("base64url"), url: "http://localhost:3100" }]);
const p = await ctx.newPage();
await p.goto("http://localhost:3100" + chemin, { waitUntil: "networkidle" });
const r = await p.evaluate(() => {
  const W = document.documentElement.clientWidth; const out = [];
  for (const el of document.querySelectorAll("main *")) {
    const rc = el.getBoundingClientRect();
    if (rc.right > W + 1 && rc.width > 0) {
      const parentDeborde = el.parentElement && el.parentElement.getBoundingClientRect().right > W + 1;
      if (!parentDeborde || out.length < 3) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join(".")} w=${Math.round(rc.width)} right=${Math.round(rc.right)}`);
    }
  }
  return out.slice(0, 12);
});
console.log(r.join("\n"));
await nav.close();
