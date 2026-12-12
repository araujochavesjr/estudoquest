# -*- coding: utf-8 -*-
"""Baixa TODOS os cadernos dos concursos alvo (cespe.unb.br) e guarda so o texto.

Filtro: mantem o .txt apenas se parecer prova de lingua portuguesa / conhecimentos
basicos (contem 'julgue' ou 'assinale' e mais de 6 KB).
"""
import os, re, sys, time, subprocess
import requests

BASE = "http://www.cespe.unb.br/concursos/"
ANOS = sys.argv[1].split(",") if len(sys.argv) > 1 else ["2014", "2015"]
HEAD = {"User-Agent": "Mozilla/5.0 (BancoQuestoes; coleta de textos de apoio)"}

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

alvo = sorted(s for s in slugs if do_ano(s))
print("concursos alvo (%s): %d" % (",".join(ANOS), len(alvo)), flush=True)

baixados = mantidos = 0
for slug in alvo:
    try:
        idx = requests.get(BASE + slug + "/", headers=HEAD, timeout=60)
        if idx.status_code != 200:
            print("SKIP", slug, idx.status_code, flush=True)
            continue
        idx.encoding = idx.apparent_encoding
        pdfs = []
        for h in re.findall(r'href="(\./arquivos/[^"]+\.(?:pdf|PDF))"', idx.text):
            h = h.strip()
            if h not in pdfs:
                pdfs.append(h)
        print("[%s] %d pdfs" % (slug, len(pdfs)), flush=True)
        for h in pdfs:
            nome = re.sub(r'[^A-Za-z0-9]+', '_', slug + "_" + os.path.basename(h))[:70]
            saida = "txt/c_%s.txt" % nome
            if os.path.exists(saida):
                continue
            try:
                pdf = requests.get(BASE + slug + "/" + h.replace("./", ""), headers=HEAD, timeout=90)
                if pdf.status_code != 200 or not pdf.content.startswith(b"%PDF"):
                    continue
                open("pdf/_tmp.pdf", "wb").write(pdf.content)
                subprocess.run(["pdftotext", "-enc", "UTF-8", "pdf/_tmp.pdf", saida], check=False)
                baixados += 1
                if os.path.exists(saida):
                    texto = open(saida, encoding="utf-8", errors="ignore").read()
                    util = len(texto) > 6000 and re.search(r'\b(julgue|assinale)\b', texto, re.I)
                    if util:
                        mantidos += 1
                    else:
                        os.remove(saida)
            except Exception as e:
                print("ERRO", slug, h, e, flush=True)
            time.sleep(0.15)
    except Exception as e:
        print("ERRO INDEX", slug, e, flush=True)

if os.path.exists("pdf/_tmp.pdf"):
    os.remove("pdf/_tmp.pdf")
print("FIM baixados=%d mantidos=%d" % (baixados, mantidos), flush=True)
