import argparse
import json
import re
import sys
from pathlib import Path

import pdfplumber

# Tokens longos demais indicam palavras coladas ("Segundooexcepcional").
TAMANHO_TOKEN_SUSPEITO = 28
# Muitas letras isoladas indicam espaçamento excessivo ("N o s i stem a").
PROPORCAO_LETRAS_SOLTAS = 0.18
# Pequenas penalidades são ruído (um token longo isolado).
PONTUACAO_ACEITAVEL = -0.05

TOKEN = re.compile(r"\S+")
CID = re.compile(r"\(cid:\d+\)")
PONTUACAO = re.compile(r"^\W+|\W+$")

# Palavras muito frequentes em textos em português. Páginas em que
# nenhuma delas aparece costumam ter texto extraído ilegível.
PALAVRAS_COMUNS = {
    "a", "o", "e", "é", "de", "da", "do", "das", "dos", "em",
    "na", "no", "nas", "nos", "que", "para", "por", "com", "se",
    "um", "uma", "não", "ao", "aos", "à", "às", "como", "mais"
}

ALFABETO = set("abcdefghijklmnopqrstuvwxyzáàâãéêíóôõúüç")
ESPACOS = re.compile(r"[ \t]{2,}")
LINHAS_VAZIAS = re.compile(r"\n{3,}")
CONTROLE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]")
HIFENIZACAO = re.compile(
    r"([A-Za-zÀ-ÖØ-öø-ÿ])-[ \t]*\n[ \t]*([a-zà-öø-ÿ])"
)


def limpar_texto(texto):
    texto = texto.replace("\r\n", "\n").replace("\r", "\n")
    texto = texto.replace("\u00a0", " ")
    texto = CID.sub(" ", texto)
    texto = CONTROLE.sub("", texto)
    texto = ESPACOS.sub(" ", texto)
    texto = "\n".join(linha.strip() for linha in texto.split("\n"))
    texto = LINHAS_VAZIAS.sub("\n\n", texto)
    texto = HIFENIZACAO.sub(r"\1\2", texto)
    return texto.strip()


def pontuar_texto(texto):
    tokens = TOKEN.findall(texto)
    letras = sum(1 for caractere in texto if caractere.isalnum())

    if not tokens or letras < 20:
        return float("-inf")

    total = len(tokens)
    colados = sum(
        1 for token in tokens if len(token) >= TAMANHO_TOKEN_SUSPEITO
    )
    soltas = sum(1 for token in tokens if len(token) == 1)
    excesso_soltas = max(
        0.0, (soltas / total) - PROPORCAO_LETRAS_SOLTAS
    )

    return -(6.0 * colados / total + 6.0 * excesso_soltas)


def texto_parece_util(texto):
    """Detecta texto ilegível (fonte sem mapa de caracteres)."""
    letras = [caractere.lower() for caractere in texto if caractere.isalpha()]

    if len(letras) < 150:
        return True

    fora_do_alfabeto = sum(1 for letra in letras if letra not in ALFABETO)

    if (fora_do_alfabeto / len(letras)) < 0.15:
        return True

    tokens = [
        PONTUACAO.sub("", token.lower())
        for token in TOKEN.findall(texto)
    ]
    tokens = [token for token in tokens if token]
    comuns = sum(1 for token in tokens if token in PALAVRAS_COMUNS)

    return (comuns / max(len(tokens), 1)) >= 0.05


def texto_pdfplumber(pagina, **opcoes):
    try:
        return pagina.extract_text(**opcoes) or ""
    except Exception:
        return ""


def texto_pdfium(pagina):
    try:
        return pagina.get_textpage().get_text_bounded() or ""
    except Exception:
        return ""


def extrair_sumario(documento_pdfium):
    """Lê os marcadores (sumário) embutidos no PDF."""
    if documento_pdfium is None:
        return []

    try:
        marcadores = documento_pdfium.get_toc()
    except Exception:
        return []

    itens = []

    for marcador in marcadores:
        try:
            titulo = re.sub(r"\s+", " ", marcador.get_title() or "").strip()
            destino = marcador.get_dest()
            indice = destino.get_index() if destino is not None else None
        except Exception:
            continue

        if not titulo or indice is None or indice < 0:
            continue

        itens.append({
            "titulo": titulo,
            "nivel": max(0, int(marcador.level or 0)),
            "pagina": indice + 1
        })

    return itens


def candidatos_pagina(pagina, pagina_pdfium):
    if pagina_pdfium is not None:
        try:
            yield texto_pdfium(pagina_pdfium)
        except Exception:
            pass

    # O pdfium costuma acertar melhor os espaços entre palavras e a
    # ordem das colunas; o pdfplumber fica como alternativa e só é
    # executado quando o texto do pdfium não serve.
    yield texto_pdfplumber(pagina)
    yield texto_pdfplumber(pagina, x_tolerance_ratio=0.12)


def extrair_material(caminho):
    import pypdfium2 as pdfium

    paginas = []

    documento_pdfium = None

    try:
        documento_pdfium = pdfium.PdfDocument(str(caminho))
    except Exception:
        documento_pdfium = None

    with pdfplumber.open(str(caminho)) as pdf:
        for indice, pagina in enumerate(pdf.pages, start=1):
            pagina_pdfium = None

            if documento_pdfium is not None:
                try:
                    pagina_pdfium = documento_pdfium[indice - 1]
                except Exception:
                    pagina_pdfium = None

            melhor = ""
            melhor_pontuacao = float("-inf")

            for candidato in candidatos_pagina(pagina, pagina_pdfium):
                limpo = limpar_texto(candidato)

                if not texto_parece_util(limpo):
                    continue

                pontuacao = pontuar_texto(limpo)

                if pontuacao > melhor_pontuacao:
                    melhor = limpo
                    melhor_pontuacao = pontuacao

                if melhor_pontuacao >= PONTUACAO_ACEITAVEL:
                    break

            if melhor_pontuacao == float("-inf"):
                melhor = ""

            paginas.append({
                "numero": indice,
                "texto": melhor
            })

    sumario = extrair_sumario(documento_pdfium)

    if documento_pdfium is not None:
        try:
            documento_pdfium.close()
        except Exception:
            pass

    return {
        "arquivo": caminho.name,
        "total_paginas": len(paginas),
        "paginas": paginas,
        "sumario": sumario
    }


def main():
    parser = argparse.ArgumentParser(
        description="Extrator e visualizador de materiais de estudo"
    )
    parser.add_argument("arquivo")

    argumentos = parser.parse_args()

    try:
        caminho = Path(argumentos.arquivo)

        if not caminho.exists():
            raise FileNotFoundError(
                f"Arquivo não encontrado: {caminho}"
            )

        resultado = extrair_material(caminho)

        print(json.dumps(resultado, ensure_ascii=False))

    except Exception as erro:
        print(json.dumps({"erro": str(erro)}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    main()
