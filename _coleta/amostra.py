# -*- coding: utf-8 -*-
import json, re
from collections import defaultdict, Counter
qs = {q["origem"]: q for q in json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))}
casados = json.load(open("casados.json", encoding="utf-8"))
COD = re.compile(r'\b[Tt]exto\s+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})\b')
falta = [q for k, q in qs.items() if k not in casados]
print("faltando:", len(falta))
gr = defaultdict(list)
for q in falta:
    m = COD.search(q["enunciado"])
    gr[m.group(1) if m else ("SEM:" + str(q["ano"]))].append(q)
for g, l in sorted(gr.items(), key=lambda x: -len(x[1])):
    print("\n## %s  n=%d  anos=%s" % (g, len(l), dict(sorted(Counter(str(x['ano']) for x in l).items()))))
    n = 0
    for q in l:
        cit = re.findall(r'[“"]([^”"]{12,90})[”"]', q["enunciado"])
        cit = [c for c in cit if len(c.split()) >= 3]
        if cit:
            print("   %s | %s" % (q["origem"], cit[0][:80]))
            n += 1
        if n >= 3: break
