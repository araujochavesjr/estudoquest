# -*- coding: utf-8 -*-
import json, re, glob, unicodedata, os
def norm(s):
    s = unicodedata.normalize('NFKD', s or '')
    s=''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'[^a-z ]',' ', s.lower())
STOP=set("texto item itens julgue seguintes seguinte respeito relacao acerca considera considerando assinale opcao correta acordo linhas linha para com que".split())
def fp(e):
    return [w for w in norm(e).split() if len(w)>=7 and w not in STOP][:18]
qs={q["origem"]:q for q in json.load(open("../questoes_cespe_portugues.json",encoding="utf-8"))}
casados=json.load(open("casados.json",encoding="utf-8"))
alvo=[q for k,q in qs.items() if k not in casados and str(q["ano"]) in ("2014","2015")]
print("alvo:", len(alvo))
docs={}
for f in glob.glob("txt/c_*.txt"):
    docs[f]=set(norm(open(f,encoding="utf-8",errors="ignore").read()).split())
print("docs antigos:", len(docs))
bom=0
for q in alvo[:400]:
    w=fp(q["enunciado"])
    if len(w)<6: continue
    best=0
    for f,s in docs.items():
        sc=sum(1 for x in w if x in s)/len(w)
        if sc>best: best=sc
    if best>=0.9: bom+=1
print("com pelo menos um caderno antigo cobrindo >=90% das palavras:", bom)
