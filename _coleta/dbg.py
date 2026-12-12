# -*- coding: utf-8 -*-
import re
src = open("match3.py", encoding="utf-8").read()
# extrai apenas as definicoes (ate a linha 'qs = json.load')
cabeca = src.split("qs = json.load")[0]
ns = {}
exec(cabeca, ns)
txt = open("txt/cad28.txt", encoding="utf-8", errors="ignore").read()
print("marcas:", len(ns["MARK"].findall(txt)))
for m in ns["MARK"].finditer(txt):
    print("  marca:", repr(m.group(0)), "->", m.group(1))
