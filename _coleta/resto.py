import json, re
from collections import Counter, defaultdict
qs = {q["origem"]: q for q in json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))}
mapa = json.load(open("mapa.json", encoding="utf-8"))
COD = re.compile(r'\b[Tt]exto\s+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})\b')
falta = [q for k,q in qs.items() if k not in mapa]
print("faltando:", len(falta))
grupos = defaultdict(list)
for q in falta:
    m = COD.search(q["enunciado"])
    grupos[m.group(1) if m else "(sem codigo)"].append(q)
print("grupos:", len(grupos))
for g, l in sorted(grupos.items(), key=lambda x: -len(x[1]))[:12]:
    print(f"\n### {g}  n={len(l)}  anos={dict(sorted(Counter(str(x['ano']) for x in l).items()))}")
    for q in l[:2]:
        print("   ", q["origem"], "|", q["enunciado"][:150])
