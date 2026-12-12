# -*- coding: utf-8 -*-
"""Crawl dos cadernos do CESPE/CEBRASPE antigos (cespe.unb.br) por concurso.

- le _antigos/default.asp para achar os slugs dos concursos
- para cada concurso, lista os PDFs da pasta ./arquivos/ e baixa os primeiros N
- converte para texto (pdftotext) e apaga o PDF, guardando so o .txt em txt/
"""
import os, re, sys, time, subprocess
import requests

BASE = "http://www.cespe.unb.br/concursos/"
ANOS = sys.argv[1].split(",") if len(sys.argv) > 1 else ["2014", "2015"]
MAX_POR_CONCURSO = int(sys.argv[2]) if len(sys.argv) > 2 else 8
HEAD = {"User-Agent": "Mozilla/5.0 (BancoQuestoes; coleta de textos de apoio)"}

os.makedirs("pdf", exist_ok=True)
os.makedirs("txt", exist_ok=True)

r = requests.get(BASE + "_antigos/default.asp", headers=HEAD, timeout=60)
r.encoding = r.apparent_encoding
html = r.text
slugs = set()
for h in re.findall(r'href="\.\./([A-Za-z0-9_\-]+)"', html):
    if h.lower() in ("concursos", "_antigos", "provas.htm", "cursos.asp"):
        continue
    slugs.add(h)

def do_ano(slug):
    s = slug.upper()
    for a in ANOS:
        if re.search(r'(^|_)(%s)($|_)' % a, s):
            return True
        if a == "2014" and re.search(r'(^|_)14($|_)', s):
            return True
        if a == "2015" and re.search(r'(^|_)15($|_)', s):
            return True
        if s.endswith(a) or s.endswith("_" + a[-2:]):
            return True
    return False

alvo = sorted(s for s in slugs if do_ano(s))
print("concursos encontrados:", len(slugs), "| alvo (%s): %d" % (",".join(ANOS), len(alvo)), flush=True)

baixados = 0
for slug in alvo:
    try:
        idx = requests.get(BASE + slug + "/", headers=HEAD, timeout=45)
        if idx.status_code != 200:
            print("SKIP", slug, idx.status_code, flush=True)
            continue
        idx.encoding = idx.apparent_encoding
        pdfs = []
        for h in re.findall(r'href="(\./arquivos/[^"]+\.(?:pdf|PDF))"', idx.text):
            h = h.strip()
            if h not in pdfs:
                pdfs.append(h)
        if not pdfs:
            print("SEM PDF", slug, flush=True)
            continue
        for h in pdfs[:MAX_POR_CONCURSO]:
            nome = re.sub(r'[^A-Za-z0-9]+', '_', slug + "_" + os.path.basename(h))[:80]
            saida = "txt/c_%s.txt" % nome
            if os.path.exists(saida):
                continue
            try:
                pdf = requests.get(BASE + slug + "/" + h.replace("./", ""), headers=HEAD, timeout=90)
                if pdf.status_code != 200 or not pdf.content.startswith(b"%PDF"):
                    print("ERRO PDF", slug, h, pdf.status_code, flush=True)
                    continue
                tmp = "pdf/_tmp.pdf"
                open(tmp, "wb").write(pdf.content)
                subprocess.run(["pdftotext", "-enc", "UTF-8", tmp, saida], check=False)
                baixados += 1
            except Exception as e:
                print("ERRO", slug, h, e, flush=True)
            time.sleep(0.2)
        print("[%s] %d pdfs -> baixados ate agora %d" % (slug, len(pdfs), baixados), flush=True)
    except Exception as e:
        print("ERRO INDEX", slug, e, flush=True)

if os.path.exists("pdf/_tmp.pdf"):
    os.remove("pdf/_tmp.pdf")
print("FIM: arquivos de texto gerados:", baixados, flush=True)
