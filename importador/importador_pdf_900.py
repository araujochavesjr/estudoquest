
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

PADRAO_QUESTAO = re.compile(
    r"^\s*(\d{1,3})\.\s*([A-Z][A-Z0-9./-]*(?:\s+[A-Z][A-Z0-9./-]*)*)\s+[–—-]\s*(.*)$"
)


def identificar_banca(texto):
    padrao = re.match(
        r"^(.+?)\s+[–—-]\s*(.*)$",
        texto
    )

    if padrao:
        return padrao.group(1).strip(), padrao.group(2).strip()

    return "", texto.strip()


def nova_questao(numero, texto, pagina, linha_original):
    banca, enunciado = identificar_banca(texto)

    return {
        "numero": int(numero),
        "banca": banca,
        "enunciado": enunciado,
        "alternativas": {},
        "alternativa_atual": None,
        "pagina_pdf": pagina,
        "linha_original": linha_original.strip()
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


def extrair_gabarito(texto):
    respostas = {}

    padrao = re.compile(r"(\d{1,3})\.\s*([A-E])\b")

    for numero, resposta in padrao.findall(texto):
        respostas[int(numero)] = resposta

    return respostas


def extrair_questoes(arquivo):
    questoes = []
    gabaritos = []
    contagem_blocos = []
    contagem_atual = 0

    questao_atual = None
    lendo_gabarito = False
    texto_gabarito = ""

    with pdfplumber.open(arquivo) as pdf:
        for pagina in pdf.pages:
            texto = pagina.extract_text(layout=True) or ""

            for linha in texto.splitlines():

                if "GABARITO" in linha.upper():
                    if questao_atual:
                        questoes.append(questao_atual)
                        questao_atual = None

                    contagem_blocos.append(contagem_atual)
                    contagem_atual = 0

                    lendo_gabarito = True
                    texto_gabarito = ""
                    continue

                if lendo_gabarito:
                    texto_gabarito += " " + linha

                    if "Material Suplementar" in linha:
                        respostas = extrair_gabarito(texto_gabarito)
                        gabaritos.append(respostas)
                        lendo_gabarito = False

                    continue

                correspondencia = PADRAO_QUESTAO.match(linha)

                if correspondencia:
                    if questao_atual:
                        questoes.append(questao_atual)

                    numero, banca, enunciado = correspondencia.groups()

                    questao_atual = nova_questao(
                        numero,
                        f"{banca} – {enunciado}",
                        pagina.page_number,
                        linha
                    )

                    contagem_atual += 1

                elif questao_atual:
                    adicionar_linha(questao_atual, linha)

    if questao_atual:
        questoes.append(questao_atual)

    if contagem_atual:
        contagem_blocos.append(contagem_atual)

    if lendo_gabarito and texto_gabarito:
        gabaritos.append(extrair_gabarito(texto_gabarito))

    return questoes, gabaritos, contagem_blocos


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

    questoes, gabaritos, contagem_blocos = extrair_questoes(arquivo)

    print("Total de questões identificadas:", len(questoes))
    print("Total de blocos de gabarito identificados:", len(gabaritos))

    print("\nQuestões identificadas por bloco:")

    for i, quantidade in enumerate(contagem_blocos, start=1):
        print(f"Bloco {i}: {quantidade} questões")

    print("\nRespostas encontradas nos gabaritos:")

    for i, gabarito in enumerate(gabaritos, start=1):
        print(f"Bloco {i}: {len(gabarito)} respostas")

    print("\nNúmeros de questões repetidos por bloco:")

    inicio = 0

    for i, quantidade in enumerate(contagem_blocos):
        bloco = questoes[inicio:inicio + quantidade]
        numeros = [q["numero"] for q in bloco]

        repetidos = sorted({
            numero for numero in numeros
            if numeros.count(numero) > 1
        })

        print(f"\nBloco {i + 1}: {repetidos}")

    for numero in repetidos:
        print(f"\nNúmero {numero}:")

        for q in bloco:
            if q["numero"] == numero:
                print("Página:", q["pagina_pdf"])
                print("Linha original:", q["linha_original"])
                print("Enunciado:", q["enunciado"][:200])

            inicio += quantidade


if __name__ == "__main__":
    main()
