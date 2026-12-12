# -*- coding: utf-8 -*-
import json, re
from collections import defaultdict, Counter
qs = {q["origem"]: q for q in json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))}
casados = json.load(open("casados.json", encoding="utf-8"))
EDIT = re.compile(r'\(R?\.?\s*\d+[^)]*\)|\(l\.?\s*\d+[^)]*\)|\(L\.?\s*\d+[^)]*\)|\(linhas?[^)]*\)|\([^)]*R\.\s*\d+[^)]*\)')
def frase(e):
    e = EDIT.sub(" ", e)
    e = re.sub(r'[“”"]', ' ', e)
    e = re.sub(r'\s+', ' ', e)
    partes = re.split(r'[.;:!?]|,\s*(?=julgue|assinale|com rela)', e)
    melhor = ""
    for p in partes:
        p = p.strip(" ,-")
        w = p.split()
        if 7 <= len(w) <= 16 and sum(len(x) for x in w) > len(melhor):
            melhor = p
    return melhor

falta = [q for k, q in qs.items() if k not in casados]
porano = defaultdict(list)
for q in falta:
    porano[q["ano"]].append(q)
for ano in sorted(porano):
    print("\n===== %s (%d) =====" % (ano, len(porano[ano])))
    vistos = set()
    n = 0
    for q in porano[ano]:
        f = frase(q["enunciado"])
        if not f or f[:40] in vistos: continue
        vistos.add(f[:40])
        print("  %s | %s" % (q["origem"], f))
        n += 1
        if n >= 14: break
