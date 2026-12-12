# -*- coding: utf-8 -*-
"""Baixa cadernos dos concursos alvo (cespe.unb.br), com filtro de lixo e retry.

uso: crawler3.py 2014,2015 [filtro_regex_do_slug]
"""
import os, re, sys, time, subprocess
import requests

BASE = "http://www.cespe.unb.br/concursos/"
ANOS = sys.argv[1].split(",") if len(sys.argv) > 1 else ["2014", "2015"]
FILTRO = re.compile(sys.argv[2], re.I) if len(sys.argv) > 2 else None
HEAD = {"User-Agent": "Mozilla/5.0 (BancoQuestoes; coleta de textos de apoio)"}
LIXO = re.compile(r'MANUAL|DEMANDA|EDITAL|RESULT|GABARIT|COMUNIC|ANEXO|RETIFIC|CONVOC|'
                  r'JUSTIFIC|ATA_|DECLARACAO|FICHA|INSCRIC|NOTA_|AVISO|ERRATA|'
                  r'RELACAO|HORARIO|LOCAL|ORIENTA|TABELA|PLANILHA|CAPA|FOLHA', re.I)

os.makedirs("pdf", exist_ok=True)
os.makedirs("txt", exist_ok=True)

html = requests.get(BASE + "_antigos/default.asp", headers=HEAD, timeout=60).text
slugs = set()
for h in re.findall(r'href="\.\./([A-Za-z0-9_\-]+)"', html):
    if h.lower() in ("concursos", "_antigos", "provas.htm", "cursos.asp"):
        continue
    slugs.add(h)

def do_ano(slug):
    s = slug.upper()
    for a in ANOS:
        curto = a[-2:]
        if re.search(r'(^|_)(%s)($|_)' % a, s) or re.search(r'(^|_)%s($|_)' % curto, s):
            return True
        if s.endswith(a) or s.endswith("_" + curto):
            return True
    return False

alvo = sorted(s for s in slugs if do_ano(s) and (not FILTRO or FILTRO.search(s)))
print("concursos alvo: %d" % len(alvo), flush=True)

def get(url, **kw):
    for tent in range(3):
        try:
            return requests.get(url, headers=HEAD, timeout=kw.get("timeout", 60))
        except Exception:
            time.sleep(1.5 * (tent + 1))
    return None

baixados = mantidos = 0
for slug in alvo:
    idx = get(BASE + slug + "/")
    if idx is None or idx.status_code != 200:
        print("SKIP", slug, flush=True)
        continue
    idx.encoding = idx.apparent_encoding
    pdfs = []
    for h in re.findall(r'href="(\./arquivos/[^"]+\.(?:pdf|PDF))"', idx.text):
        h = h.strip()
        if LIXO.search(os.path.basename(h)):
            continue
        if h not in pdfs:
            pdfs.append(h)
    print("[%s] %d cadernos" % (slug, len(pdfs)), flush=True)
    for h in pdfs:
        nome = re.sub(r'[^A-Za-z0-9]+', '_', slug + "_" + os.path.basename(h))[:70]
        saida = "txt/c_%s.txt" % nome
        if os.path.exists(saida):
            continue
        pdf = get(BASE + slug + "/" + h.replace("./", ""), timeout=90)
        if pdf is None or pdf.status_code != 200 or not pdf.content.startswith(b"%PDF"):
            continue
        open("pdf/_tmp.pdf", "wb").write(pdf.content)
        subprocess.run(["pdftotext", "-enc", "UTF-8", "pdf/_tmp.pdf", saida], check=False)
        baixados += 1
        if os.path.exists(saida):
            texto = open(saida, encoding="utf-8", errors="ignore").read()
            if len(texto) > 6000 and re.search(r'\b(julgue|assinale)\b', texto, re.I):
                mantidos += 1
            else:
                os.remove(saida)
        time.sleep(0.4)

if os.path.exists("pdf/_tmp.pdf"):
    os.remove("pdf/_tmp.pdf")
print("FIM baixados=%d mantidos=%d" % (baixados, mantidos), flush=True)
