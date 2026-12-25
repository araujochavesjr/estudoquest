#!/usr/bin/env python3
"""Extrai o texto de um PDF de edital para montar o edital verticalizado.

Uso: python extrair_verticalizado.py caminho_do_pdf.pdf

Saida: JSON em uma linha no stdout.
    {"ok": true, "paginas": 22, "texto": "..."}
    {"ok": false, "erro": "..."}
"""

import json
import sys


def emitir(dados):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    print(json.dumps(dados, ensure_ascii=False))


def main():
    if len(sys.argv) < 2:
        emitir({"ok": False, "erro": "Informe o caminho do PDF do edital."})
        return 1

    caminho = sys.argv[1]

    try:
        import pdfplumber
    except Exception:
        emitir({"ok": False, "erro": "pdfplumber não está instalado no ambiente Python."})
        return 1

    try:
        paginas = []
        with pdfplumber.open(caminho) as pdf:
            for pagina in pdf.pages:
                try:
                    paginas.append(pagina.extract_text() or "")
                except Exception:
                    paginas.append("")
        emitir({"ok": True, "paginas": len(paginas), "texto": "\n".join(paginas)})
        return 0
    except Exception as erro:
        emitir({"ok": False, "erro": str(erro)})
        return 1


if __name__ == "__main__":
    sys.exit(main())
