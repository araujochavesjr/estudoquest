# -*- coding: utf-8 -*-
"""Gera textos_apoio_cespe.md a partir de casados.json + textos dos cadernos."""
import json, re, glob, os, hashlib
from collections import defaultdict, Counter

MARK = re.compile(r'^[ \t]*Text[o]?[ \t]+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})[ \t]*$', re.M)
CORTE = re.compile(r'\(com adapta|\bInternet\s*:|\bCom rela|\bJulgue os|\bJulgue o\b|\bConsiderando|'
                   r'\bA respeito|\bAcerca|\bNo que (se refere|concerne)|\bAinda com|\bAssinale|\bEm relação')
RUIDO = re.compile(r'\f|CESPE\s*\|\s*CEBRASPE\s*[–-][^\n]*|\|\|[^\n|]{4,60}\|\||\b\d{1,3}\s*$', re.M)

urls = {}
i = 0
for arq in sorted(glob.glob("urls*.txt")):
    for linha in open(arq, encoding="utf-8"):
        linha = linha.strip()
        if not linha:
            continue
        i += 1
        urls["cad%02d" % i] = linha

MANUAL = {"cad34": "Coletânea Gran Cursos — CESPE 2017 (1.300+ questões)"}

def rotulo(cad):
    if cad in MANUAL:
        return MANUAL[cad]
    p = "txt/%s.txt" % cad
    if os.path.exists(p):
        txt = open(p, encoding="utf-8", errors="ignore").read()
        m = re.search(r'CEBRASPE\s*[–-]\s*([^\n]{2,60}?)\s*[–-]\s*Aplica[çc][ãa]o:\s*(\d{4})', txt)
        if m:
            return "%s %s" % (m.group(1).strip(), m.group(2))
        m = re.search(r'CEBRASPE\s*[–-]\s*([^\n]{2,60})', txt)
        if m:
            return m.group(1).strip()
    return cad

def limpa(texto):
    texto = texto.replace("\r", "")
    texto = re.sub(r'\n\s*\d{1,3}\s*\n', ' ', texto)
    texto = re.sub(r'\n?CESPE\s*\|\s*CEBRASPE\s*[–-][^\n]*\n?', ' ', texto)
    texto = re.sub(r'\n?CIEB?BRASPE[^\n]*\n?', ' ', texto)
    texto = texto.replace("\f", " ")
    texto = re.sub(r'(?m)^\s*\d{1,3}\s+de\s+\d{3,4}\s*$', ' ', texto)
    texto = re.sub(r'(?m)^\s*grancursosonline\.com\.br\s*$', ' ', texto)
    texto = re.sub(r'www\.grancursosonline\.com\.br\s+\d{1,3}\s+de\s+\d{3,4}\s*COLET[ÂA]NEA DE QUEST[ÕO]ES\s+\d{4}\s*[–-]\s*CESPE(\s+L[íi]ngua Portuguesa)?', ' ', texto)
    texto = re.sub(r'COLET[ÂA]NEA DE QUEST[ÕO]ES\s+\d{4}\s*[–-]\s*CESPE(\s+L[íi]ngua Portuguesa)?', ' ', texto)
    texto = re.sub(r'www\.grancursosonline\.com\.br(\s+\d{1,3}\s+de\s+\d{3,4})?', ' ', texto)
    texto = re.sub(r'\s{2,}', ' ', texto)
    return texto.strip()

casados = json.load(open("casados.json", encoding="utf-8"))
qs = {q["origem"]: q for q in json.load(open("../questoes_cespe_portugues.json", encoding="utf-8"))}

textos = {}
for cad in set(v["cad"] for v in casados.values()):
    p = "txt/%s.txt" % cad
    if not os.path.exists(p):
        continue
    txt = open(p, encoding="utf-8", errors="ignore").read()
    marcas = list(MARK.finditer(txt))
    for i2, m in enumerate(marcas):
        ini = m.end()
        fim = marcas[i2 + 1].start() if i2 + 1 < len(marcas) else len(txt)
        corpo = txt[ini:fim]
        cortes = [c.start() for c in CORTE.finditer(corpo) if c.start() > 300]
        corte = cortes[0] if cortes else len(corpo)
        texto = limpa(corpo[:corte])
        citacao = corpo[corte:corte + 200].split("\n")[0].strip()
        textos[(cad, m.group(1))] = (texto, citacao)

# agrupa por (codigo, texto) juntando cadernos iguais
grupos = defaultdict(lambda: {"origens": [], "cads": [], "texto": "", "cit": ""})
for origem, v in casados.items():
    k = (v["cod"], hashlib.md5(v["texto"].encode("utf-8")).hexdigest()[:8])
    g = grupos[k]
    g["origens"].append(origem)
    if v["cad"] not in g["cads"]:
        g["cads"].append(v["cad"])
        g["texto"], g["cit"] = textos.get((v["cad"], v["cod"]), (g["texto"], g["cit"]))

ordem = sorted(grupos.items(), key=lambda kv: -len(kv[1]["origens"]))

L = []
L.append("# Textos de apoio — coleta avulsa (CEBRASPE / Língua Portuguesa)\n")
L.append("Coleta feita em 08/12/2026. Estes textos **já estão aplicados ao banco do app**: "
         "`aplicar_cespe_banco.js` insere as questões e associa cada uma ao seu texto de apoio em "
         "`textos_base` / `questoes_textos_base`. Este arquivo é a versão legível para conferência.\n")
L.append("Cada texto abaixo foi extraído do **caderno de prova oficial** (PDF do CEBRASPE) e casado com as "
         "questões de `questoes_cespe_portugues.json` que o citam. O casamento exige o mesmo código de texto "
         "(`Texto CB1A1AAA` etc.) e confere as palavras do enunciado contra o caderno.\n")
L.append("- Questões no acervo: **%d**" % len(qs))
L.append("- Questões com texto de apoio recuperado: **%d**" % len(casados))
L.append("- Textos de apoio distintos: **%d**" % len(grupos))
L.append("- Cadernos baixados e processados: **%d**\n" % len(glob.glob("txt/*.txt")))
L.append("---\n")
L.append("## Textos recuperados\n")

for (cod, h), g in ordem:
    origens = sorted(g["origens"])
    L.append("### `%s` — %d questão(ões)\n" % (cod, len(origens)))
    for cad in g["cads"]:
        u = urls.get(cad, "")
        L.append("**Fonte:** %s%s" % (rotulo(cad), (" — <%s>" % u) if u else " (caderno oficial CEBRASPE)"))
    L.append("")
    L.append("**Questões:** %s\n" % ", ".join(origens))
    L.append("**Texto de apoio:**\n")
    L.append("> " + re.sub(r'\s*\n\s*', ' ', g["texto"]) + "\n")
    if g["cit"]:
        L.append("*Referência no caderno:* %s\n" % g["cit"])
    L.append("")

COD = re.compile(r'\b[Tt]exto\s+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})\b')
falta = [q for k, q in qs.items() if k not in casados]
porcod = Counter()
for q in falta:
    m = COD.search(q["enunciado"])
    porcod[m.group(1) if m else "(sem código — 'texto acima/apresentado')"] += 1

L.append("---\n")
L.append("## Ainda sem texto de apoio\n")
L.append("**%d questões** continuam sem o texto. Distribuição:\n" % len(falta))
L.append("| código citado | questões |")
L.append("|---|---:|")
for k, n in porcod.most_common():
    L.append("| `%s` | %d |" % (k, n))
L.append("")
L.append("- `(sem código)`: provas antigas (2014–2015, sobretudo) em que o caderno dizia apenas "
         "*\"o texto acima/apresentado\"*. Para recuperar, basta baixar o caderno certo e rodar o mesmo pipeline, "
         "que casa pelo enunciado.")
L.append("- O mesmo código (`CB1A1AAA`, `CB2A1AAA`...) se repete em concursos diferentes, com textos diferentes; "
         "por isso cada prova precisa ser baixada separadamente.\n")

saida = "../textos_apoio_cespe.md"
open(saida, "w", encoding="utf-8").write("\n".join(L))
print("gerado:", os.path.abspath(saida))
print("questoes com texto:", len(casados), "| grupos:", len(grupos), "| faltam:", len(falta))
