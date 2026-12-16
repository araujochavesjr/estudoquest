import json
import sys
from pathlib import Path

from importador_pdf import importar_gabarito_pdf, importar_pdf


def main():
    argv = sys.argv[1:]
    somente_gabarito = "--gabarito" in argv
    forcar_ocr = "--forcar-ocr" in argv

    paginas = None
    if "--paginas" in argv:
        indice = argv.index("--paginas")
        if indice + 1 < len(argv):
            paginas = [
                int(p.strip())
                for p in argv[indice + 1].split(",")
                if p.strip()
            ]

    argumentos = []
    ignorar_proximo = False
    for arg in argv:
        if ignorar_proximo:
            ignorar_proximo = False
            continue
        if arg in ("--gabarito", "--paginas", "--forcar-ocr"):
            if arg == "--paginas":
                ignorar_proximo = True
            continue
        argumentos.append(arg)

    if len(argumentos) != 1:
        print(
            json.dumps({
                "erro": "Informe o caminho do arquivo."
            }, ensure_ascii=False)
        )
        sys.exit(1)

    caminho = Path(argumentos[0])

    try:
        # A prova pode ser PDF ou um arquivo de texto/doc (.txt, .md,
        # .markdown, .docx, .odt). A leitura fica no importador_pdf.
        if somente_gabarito and caminho.suffix.lower() != ".pdf":
            raise ValueError(
                "O gabarito em arquivo separado só pode ser um PDF."
            )

        if somente_gabarito:
            resultado = importar_gabarito_pdf(caminho)
        else:
            resultado = importar_pdf(
                caminho, paginas=paginas, forcar_ocr=forcar_ocr
            )

        print(
            json.dumps(
                resultado,
                ensure_ascii=False
            )
        )

    except Exception as erro:
        print(
            json.dumps({
                "erro": str(erro)
            }, ensure_ascii=False)
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
