
import re
import sys
import pdfplumber


MARCADORES = {
    "\uf064": "A",
    "\uf065": "B",
    "\uf066": "C",
    "\uf067": "D",
    "\uf068": "E"
}

PADRAO_QUESTAO = re.compile(r"^\s*(\d{1,3})\.\s*(.*)$")


def identificar_banca(texto):
    padrao = re.match(
        r"^(.+?)\s+[–—-]\s*(.*)$",
        texto
    )

    if padrao:
        return padrao.group(1).strip(), padrao.group(2).strip()

    return "", texto.strip()


def nova_questao(numero, texto):
    banca, enunciado = identificar_banca(texto)

    return {
        "numero": int(numero),
        "banca": banca,
        "enunciado": enunciado,
        "alternativas": {},
        "alternativa_atual": None
    }


def adicionar_linha(questao, linha):
    linha = linha.strip()

    if not linha:
        return

    marcador_encontrado = None

    for marcador, letra in MARCADORES.items():
        if marcador in linha:
            marcador_encontrado = (marcador, letra)
            break

    if marcador_encontrado:
        marcador, letra = marcador_encontrado
        conteudo = linha.split(marcador, 1)[1].strip()

        questao["alternativas"][letra] = conteudo
        questao["alternativa_atual"] = letra

    elif questao["alternativa_atual"]:
        letra = questao["alternativa_atual"]
        questao["alternativas"][letra] += " " + linha

    else:
        if questao["enunciado"]:
            questao["enunciado"] += " " + linha
        else:
            questao["enunciado"] = linha


def extrair_questoes(arquivo):
    questoes = []
    questao_atual = None

    with pdfplumber.open(arquivo) as pdf:
        for pagina in pdf.pages:
            texto = pagina.extract_text(layout=True) or ""

            for linha in texto.splitlines():

                # O gabarito encerra a leitura da página.
                if "GABARITO" in linha.upper():
                    break

                correspondencia = PADRAO_QUESTAO.match(linha)

                if correspondencia:
                    if questao_atual:
                        questoes.append(questao_atual)

                    numero, conteudo = correspondencia.groups()

                    questao_atual = nova_questao(
                        numero,
                        conteudo
                    )

                elif questao_atual:
                    adicionar_linha(questao_atual, linha)

    if questao_atual:
        questoes.append(questao_atual)

    return questoes


def exibir_questoes(questoes):
    for questao in questoes:
        print("\n" + "=" * 60)
        print(f"QUESTÃO {questao['numero']}")

        if questao["banca"]:
            print(f"Banca: {questao['banca']}")

        print("\nEnunciado:")
        print(questao["enunciado"])

        print("\nAlternativas:")

        for letra in ["A", "B", "C", "D", "E"]:
            if letra in questao["alternativas"]:
                print(
                    f"{letra}) "
                    f"{questao['alternativas'][letra]}"
                )

        print(
            "\nTotal de alternativas:",
            len(questao["alternativas"])
        )


def main():
    if len(sys.argv) != 2:
        print("Uso: python importador_pdf_900.py arquivo.pdf")
        return

    arquivo = sys.argv[1]

    questoes = extrair_questoes(arquivo)

    print("Total de questões identificadas:", len(questoes))

    exibir_questoes(questoes)


if __name__ == "__main__":
    main()
