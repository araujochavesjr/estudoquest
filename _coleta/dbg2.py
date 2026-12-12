# -*- coding: utf-8 -*-
import re, json
src = open("match3.py", encoding="utf-8").read()
ns = {}
exec(src.split("qs = json.load")[0], ns)
qs = {q["origem"]: q for q in json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))}
txt = open("txt/cad28.txt", encoding="utf-8", errors="ignore").read()
todas = []
for cod, corpo, ini in ns["blocos_codigo"](txt):
    blob = ns["norm"](txt[max(0, ini-1500):ini]) + " " + ns["norm"](corpo)
    todas.append((cod, set(re.sub(r'[^a-z ]',' ', blob).split()), len(corpo)))
for k in ("Q13079","Q20385"):
    q = qs[k]
    fps = list(dict.fromkeys(ns["palavras"](q["enunciado"])))
    print(k, "fps:", len(fps), fps[:6])
    for cod, palavras, n in todas:
        ok = sum(1 for w in fps[:18] if w in palavras)
        print("   ", cod, "score=%.2f" % (ok/max(1,len(fps[:18]))), "len=", n)
    print()
