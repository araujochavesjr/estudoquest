import json, re
from collections import Counter, defaultdict
qs = json.load(open("questoes_cespe_portugues.json", encoding="utf-8"))
pat = re.compile(r'\b[Tt]exto\s+([0-9A-Za-z]{2,12})')
c = Counter()
ids = defaultdict(list)
for q in qs:
    m = pat.search(q["enunciado"])
    if m:
        c[m.group(1)] += 1
        ids[m.group(1)].append((q["origem"], q["ano"]))
print("questoes com codigo de texto:", sum(c.values()), "| codigos distintos:", len(c))
for k,v in c.most_common(60):
    anos = Counter(a for _,a in ids[k])
    print(f"  {k:12} {v:4}  anos={dict(sorted(anos.items()))}")
