# -*- coding: utf-8 -*-
"""Casa questoes com texto de apoio.

- cadernos com marcador 'Texto CODIGO'  -> blocos por marcador (questoes com codigo)
- cadernos antigos (sem marcador)       -> blocos por citacao/fonte e cabecalho
                                           'Texto para os itens de X a Y'
"""
import json, re, glob, unicodedata, os
from collections import defaultdict

STOP = set("""a o as os um uma de do da dos das em no na nos nas por pelo pela para com que se ao aos e ou mas como mais nao sim
seu sua seus suas este esta esse essa isso aquilo ele ela eles elas foi ser sao esta estao tem ter ha ainda sobre entre apos
qual quais quando onde ja todo toda todos todas outro outra mesmo mesma pode podem deve devem parte forma caso texto item itens
julgue seguintes seguinte respeito relacao acerca considera considerando assinale opcao correta acordo linhas linha""".split())

def norm(s):
    s = unicodedata.normalize('NFKD', s or '')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return s.lower().replace('\u2019', "'")

def palavras(s):
    s = norm(s)
    s = re.sub(r'[^a-z ]', ' ', s)
    return [w for w in s.split() if len(w) >= 7 and w not in STOP]

MARK = re.compile(r'^[ \t]*Text[o]?[ \t]+((?:CB|CG)?\d{1,2}[A-Z]\d?\d?[A-Z]{3})[ \t]*$', re.M)
CITE = re.compile(r'\((?:com adapta[^)]*|adaptad[^)]*)\)|\bInternet\s*:\s*<?[^\s>]+|'
                  r'Dispon[íi]vel em\s*:?\s*<?[^\s>]+|<https?://[^>]+>', re.I)
CABEC = re.compile(r'^[ \t]*(Texto|TEXTO)\s+(para os itens[^\n]{0,60}|[IVX]{1,4}|para as quest[^\n]{0,60})[ \t]*$', re.M)
CORTE = re.compile(r'\(com adapta|\bInternet\s*:|\bDispon[íi]vel em|\bCom rela|\bJulgue os|\bJulgue o\b|'
                   r'\bConsiderando|\bA respeito|\bAcerca|\bNo que (se refere|concerne)|\bAinda com|'
                   r'\bAssinale|\bEm relação|\bCom base|\bCom referência')

def limpa(texto):
    texto = texto.replace("\r", "")
    texto = re.sub(r'(?m)^\s*\d{1,3}\s+de\s+\d{3,4}\s*$', ' ', texto)
    texto = re.sub(r'(?m)^\s*grancursosonline\.com\.br\s*$', ' ', texto)
    texto = re.sub(r'COLET[ÂA]NEA DE QUEST[ÕO]ES\s+\d{4}\s*[–-]\s*CESPE(\s+L[íi]ngua Portuguesa)?', ' ', texto)
    texto = re.sub(r'www\.grancursosonline\.com\.br(\s+\d{1,3}\s+de\s+\d{3,4})?', ' ', texto)
    texto = re.sub(r'(?m)^.*CESPE\s*[|/]\s*CEBRASPE[^\n]*$', ' ', texto)
    texto = re.sub(r'(?m)^.*CEBRASPE\s*[–-][^\n]*Aplica[çc][ãa]o[^\n]*$', ' ', texto)
    texto = texto.replace("\f", " ")
    texto = re.sub(r'(?m)^\s*\|[^\n]*\|\|\s*$', ' ', texto)
    texto = re.sub(r'\n\s*\d{1,3}\s*\n', ' ', texto)
    texto = re.sub(r'\s{2,}', ' ', texto)
    return texto.strip()

def blocos_codigo(txt):
    marcas = list(MARK.finditer(txt))
    out = []
    for i, m in enumerate(marcas):
        ini = m.end()
        fim = marcas[i + 1].start() if i + 1 < len(marcas) else len(txt)
        corpo = txt[ini:fim]
        out.append((m.group(1), corpo, m.start()))
    return out

def blocos_antigos(txt):
    """segmenta por citacao/fonte + cabecalhos 'Texto para os itens...'.

    Cada bloco devolve (texto_de_apoio, blob_para_casamento) onde o blob inclui
    tambem os itens que vem logo depois da citacao.
    """
    cortes = sorted({m.end() for m in CITE.finditer(txt)} | {m.start() for m in CABEC.finditer(txt)})
    if not cortes:
        return []
    out = []
    for i, c in enumerate(cortes):
        ini = cortes[i - 1] if i else 0
        seg = txt[ini:c]
        if len(seg) < 400:
            continue
        # texto de apoio = parte antes da citacao/comando, dentro do segmento
        interno = [m.start() for m in CORTE.finditer(seg) if m.start() > 300]
        texto = seg[:interno[0]] if interno else seg
        proximo = cortes[i + 1] if i + 1 < len(cortes) else len(txt)
        blob = seg + txt[c:min(len(txt), max(proximo, c) + 4000)]
        if len(texto) < 300:
            continue
        out.append((None, texto, blob))
    return out

qs = json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))
COD = re.compile(r'\b[Tt]exto\s+((?:CB|CG)?\d{1,2}[A-Z]\d?\d?[A-Z]{3})\b')

blocos = []
for f in sorted(glob.glob("txt/*.txt")):
    txt = open(f, encoding="utf-8", errors="ignore").read()
    cad = os.path.basename(f)[:-4]
    if len(txt) < 3000:
        continue
    tem_codigo = len(MARK.findall(txt)) > 0
    if tem_codigo:
        for cod, corpo, ini in blocos_codigo(txt):
            if len(corpo) < 400:
                continue
            blob = norm(txt[max(0, ini - 1500):ini]) + " " + norm(corpo)
            blocos.append({"cad": cad, "cod": cod, "texto": corpo,
                           "palavras": set(re.sub(r'[^a-z ]', ' ', blob).split()),
                           "tem_codigo": True})
    else:
        for cod, texto, blob in blocos_antigos(txt):
            blocos.append({"cad": cad, "cod": cod, "texto": texto,
                           "palavras": set(re.sub(r'[^a-z ]', ' ', norm(blob)).split()),
                           "tem_codigo": False})

print("blocos:", len(blocos), "| com codigo:", sum(1 for b in blocos if b["cod"]))

resultado = {}
for q in qs:
    fps = list(dict.fromkeys(palavras(q["enunciado"])))[:18]
    if len(fps) < 6:
        continue
    m = COD.search(q["enunciado"])
    if m:
        cands = [b for b in blocos if b["cod"] == m.group(1)]
    else:
        cands = [b for b in blocos if not b["tem_codigo"]]
    melhor, nota = None, 0.0
    for b in cands:
        ok = sum(1 for w in fps if w in b["palavras"])
        sc = ok / len(fps)
        if sc > nota:
            melhor, nota = b, sc
    limite = 0.92 if m else 0.95
    if q["origem"] in ("Q13079","Q20385"): print("DBG", q["origem"], "fps", len(fps), "cod", m.group(1) if m else None, "cands", len(cands), "nota", round(nota,2))
    if melhor and nota >= limite:
        resultado[q["origem"]] = {"cod": melhor["cod"] or "(sem código)",
                                  "cad": melhor["cad"],
                                  "texto": melhor["texto"],
                                  "nota": round(nota, 2)}

print("questoes com texto:", len(resultado), "de", len(qs))
c = defaultdict(int)
for v in resultado.values():
    c[v["cad"]] += 1
for k, n in sorted(c.items(), key=lambda x: -x[1])[:15]:
    print("   %4d  %s" % (n, k))
json.dump(resultado, open("casados.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
