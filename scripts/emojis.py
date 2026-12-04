# Inventaire des emojis et pictogrammes Unicode dans le code de l'interface (pas dans les données).
import re, sys, pathlib, collections
motif = re.compile("[\U0001F300-\U0001FAFF☀-➿⬀-⯿←-⇿️⌀-⏿■-◿＋]")
compte = collections.Counter(); fichiers = collections.Counter()
for p in list(pathlib.Path("app").rglob("*.ts*")) + list(pathlib.Path("components").rglob("*.ts*")) + list(pathlib.Path("lib").rglob("*.ts")):
    for c in motif.findall(p.read_text(encoding="utf8")):
        compte[c] += 1; fichiers[str(p)] += 1
print(sum(compte.values()), "occurrences dans", len(fichiers), "fichiers")
print(" ".join(f"{c}{n}" for c, n in compte.most_common()))
for f, n in fichiers.most_common(): print(n, f)
