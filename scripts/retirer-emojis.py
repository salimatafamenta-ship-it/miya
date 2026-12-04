# Retire les emojis décoratifs du code de l'interface et des textes générés (design system §3).
# Les marqueurs stockés en base (⭐ consignes, 🙋 journal robot) et les comparaisons restent intacts.
import re, pathlib, sys
EMOJI = "[\U0001F300-\U0001FAFF☀-⛿✀-➿⭐⭕⏩-⏺⌚⌛⌨⏏]"
motif = re.compile(EMOJI + "️?(‍" + EMOJI + "️?)*[  ]?")
garder = re.compile(r"startsWith\(\"(⭐|🙋)|replace\(/\^🙋|\.like\(\"(titre|consignes)\"|MARQUE_FAVORI =|\"like\", \"⭐")
exclure = {"lib/connaissances.ts"}  # traité à part (icônes de sujets)
total = 0
for p in list(pathlib.Path("app").rglob("*.ts*")) + list(pathlib.Path("components").rglob("*.ts*")) + list(pathlib.Path("lib").rglob("*.ts")):
    if str(p) in exclure: continue
    lignes = p.read_text(encoding="utf8").split("\n"); n = 0
    for i, l in enumerate(lignes):
        if garder.search(l): continue
        nl, k = motif.subn("", l)
        # garde les symboles fonctionnels courts (✓ ✕ ✔ ✖ ✗ ✘) pour un traitement manuel
        if k: lignes[i] = nl; n += k
    if n: p.write_text("\n".join(lignes), encoding="utf8"); total += n; print(n, p)
print("total", total)
