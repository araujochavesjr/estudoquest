import json
import sys
from pathlib import Path

from importador_pdf import importar_gabarito_pdf, importar_pdf


def main():
    argumentos = [arg for arg in sys.argv[1:] if arg != "--gabarito"]
    somente_gabarito = "--gabarito" in sys.argv[1:]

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

        resultado = (
            importar_gabarito_pdf(caminho)
            if somente_gabarito
            else importar_pdf(caminho)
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
