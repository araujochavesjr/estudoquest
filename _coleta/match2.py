# -*- coding: utf-8 -*-
import json, re, glob, unicodedata, os
from collections import defaultdict

STOP = set("""a o as os um uma de do da dos das em no na nos nas por pelo pela para com que se ao aos e ou mas como mais nao sim
seu sua seus suas este esta esse essa isso aquilo ele ela eles elas foi ser sao esta estao tem ter ha ainda sobre entre apos
qual quais quando onde ja todo toda todos todas outro outra mesmo mesma pode podem deve devem parte forma caso texto item itens
julgue seguintes seguinte respeito relacao relacao acerca considera considerando assinale opcao correta acordo""".split())

def norm(s):
    s = unicodedata.normalize('NFKD', s or '')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return s.lower().replace('\u2019',"'")

def palavras(s):
    s = norm(s)
    s = re.sub(r'[^a-z ]', ' ', s)
    return [w for w in s.split() if len(w) >= 7 and w not in STOP]

MARK = re.compile(r'^[ \t]*Text[o]?[ \t]+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})[ \t]*$', re.M)

def corta_texto(corpo):
    cortes = [c.start() for c in re.finditer(r'\(com adapta|\bInternet\s*:|\bCom rela|\bJulgue os|\bJulgue o\b|\bConsiderando|\bA respeito|\bAcerca|\bNo que (se refere|concerne)|\bAinda com|\bAssinale|\bEm relação', corpo)]
    cortes = [c for c in cortes if c > 300]
    if cortes: corpo = corpo[:cortes[0]]
    corpo = re.sub(r'\r', '', corpo)
    corpo = re.sub(r'\n\s*\d{1,3}\s*\n', ' ', corpo)
    corpo = re.sub(r'\n+', ' ', corpo)
    corpo = re.sub(r'[ \t]+', ' ', corpo).strip()
    return corpo

qs = json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))
COD = re.compile(r'\b[Tt]exto\s+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})\b')

# 1) blocos de todos os cadernos
blocos = []   # dict: cad, cod, prova, texto, palavras(set)
for f in sorted(glob.glob("txt/*.txt")):
    txt = open(f, encoding="utf-8", errors="ignore").read()
    cad = os.path.basename(f)[:-4]
    m0 = re.search(r'CEBRASPE\s*[–-]\s*([^\n]{2,60}?)\s*[–-]\s*Aplica[çc][ãa]o:\s*(\d{4})', txt)
    prova = (m0.group(1).strip() + " " + m0.group(2)) if m0 else cad
    marcas = list(MARK.finditer(txt))
    for i, m in enumerate(marcas):
        ini, fim = m.end(), (marcas[i+1].start() if i+1 < len(marcas) else len(txt))
        corpo = txt[ini:fim]
        texto = corta_texto(corpo)
        if len(texto) < 250: continue
        blob = norm(corpo) + " " + norm(txt[max(0, m.start()-1500):m.start()])
        blocos.append({"cad": cad, "cod": m.group(1), "prova": prova, "texto": texto,
                       "palavras": set(re.sub(r'[^a-z ]',' ', blob).split())})

print("blocos extraidos:", len(blocos))

# 2) casa cada questão
resultado = {}
for q in qs:
    fps = palavras(q["enunciado"])
    fps = list(dict.fromkeys(fps))
    alvo = fps[:18] if len(fps) >= 8 else fps
    if len(alvo) < 6: continue
    m = COD.search(q["enunciado"])
    cands = blocos if not m else [b for b in blocos if b["cod"] == m.group(1)]
    melhor, nota = None, 0
    for b in cands:
        ok = sum(1 for w in alvo if w in b["palavras"])
        sc = ok / len(alvo)
        if sc > nota: melhor, nota = b, sc
    if melhor and nota >= 0.92:
        resultado[q["origem"]] = {"cod": melhor["cod"], "cad": melhor["cad"], "prova": melhor["prova"],
                                  "texto": melhor["texto"], "nota": round(nota, 2)}
print("questoes com texto:", len(resultado), "de", len(qs))
json.dump(resultado, open("casados.json","w",encoding="utf-8"), ensure_ascii=False, indent=1)
c = defaultdict(int)
for v in resultado.values(): c[(v["cod"], v["prova"])] += 1
for k,n in sorted(c.items(), key=lambda x:-x[1])[:25]: print(f"  {n:4}  {k[0]:10} {k[1]}")
