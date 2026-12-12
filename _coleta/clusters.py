# -*- coding: utf-8 -*-
import json, re
from collections import defaultdict
qs = {q["origem"]: q for q in json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))}
casados = json.load(open("casados.json", encoding="utf-8"))
EDIT = re.compile(r'\((?:[RrL]\.?|linhas?|l\.)\s*\d+[^)]*\)')
falta = [q for k, q in qs.items() if k not in casados]
falta.sort(key=lambda q: int(q["origem"][1:]))
clusters, atual = [], []
for q in falta:
    n = int(q["origem"][1:])
    if atual and n - int(atual[-1]["origem"][1:]) > 150:
        clusters.append(atual); atual = []
    atual.append(q)
if atual: clusters.append(atual)

def chaves(e):
    e = EDIT.sub(" ", e); e = re.sub(r'[“”"]', ' ', e); e = re.sub(r'\s+', ' ', e)
    out = []
    # nomes proprios / titulos
    for m in re.finditer(r'([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{3,}(?:\s+(?:d[aeo]s?|e|do|da)\s+)?(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]{3,}){1,4})', e):
        out.append(m.group(1))
    for p in re.split(r'[.;:!?]', e):
        w = p.split()
        if 6 <= len(w) <= 14:
            out.append(" ".join(w))
    return out

for i, c in enumerate(clusters):
    if len(c) < 5: continue
    anos = sorted(set(q["ano"] for q in c))
    print("\n### cluster %d: %d questoes | %s..%s | anos %s" % (i, len(c), c[0]["origem"], c[-1]["origem"], anos))
    vistos = 0
    for q in c:
        for k in chaves(q["enunciado"]):
            if len(k.split()) >= 4 and not k.lower().startswith(("julgue","com rela","acerca","no que","considerando","a respeito")):
                print("    %s | %s" % (q["origem"], k[:110]))
                vistos += 1
                break
        if vistos >= 3: break
