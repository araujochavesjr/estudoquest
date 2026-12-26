import argparse
import base64
import io
import json
import re
from pathlib import Path

import pdfplumber
from PIL import Image

try:
    from ocr import (
        extrair_textos_ocr,
        extrair_blocos_gabarito_ocr,
        ocr_disponivel,
    )
except ImportError:  # importação como pacote (importador.importador_pdf)
    from .ocr import (
        extrair_textos_ocr,
        extrair_blocos_gabarito_ocr,
        ocr_disponivel,
    )


# ========================================================
# IMPORTAÇÃO GENÉRICA DE PROVAS EM PDF
#
# Formatos suportados:
#  - "Questão 1 — Instituição • Banca • Ano" (pciconcursos)
#  - "1. Enunciado" / "01. Enunciado" (provas de banca)
#  - Alternativas "A)", "a)", "(A)", "A.", "A -"
#  - Alternativas marcadas por glifos de fonte (Wingdings)
#  - Páginas em uma ou duas colunas
#  - Gabarito em tabela ("1 A 2 B", "1-A", "01 B")
#  - Numeração solta "N Enunciado" (FGV, VUNESP): só aceita em
#    sequência, com enunciado que começa com maiúscula e sem ponto...
#  - Alternativas e questões inline no mesmo bloco (FGV):
#    blocos "N Enunciado (A) ... (B) ..." reconhecidos pela
#    posição absoluta do número de questão e pelo título da
#    seção/disciplina.
# ========================================================

LETRAS = "ABCDE"

GLIFO_ALTERNATIVA = re.compile(r"[\ue000-\uf8ff]")

RE_QUESTAO_TEXTO = re.compile(
    r"^(?:[^\w\s]{1,3}\s*)?(?:quest[ãa]o)\s+(\d{1,4})\b\s*(.*)$",
    re.IGNORECASE
)

# "24.Enunciado" (sem espaço depois do ponto) também é questão. O texto
# depois do ponto não pode começar com dígito: "1.759" é número, não item.
RE_QUESTAO_NUMERO = re.compile(
    r"^(\d{1,4})\s*[.)]\s*(?:([^\d\s].*)|)$"
)

# Numeração solta no começo da linha: "12 Em todas as frases..." (FGV).
# Só é aceita em sequência, para não confundir anos, tabelas e gabarito.
RE_QUESTAO_NUMERO_SIMPLES = re.compile(
    r"^(\d{1,3})\s+(.+)$"
)

# Alternativa no início da linha: "(A) ..." ou "A) ...".
RE_ALTERNATIVA = re.compile(
    r"^\(?([A-Ea-e])\)?\s*[.\-–—:]\s*(.*)$"
)

# Alternativa sem pontuação depois do parêntese: "(A) Sugere que...".
RE_ALTERNATIVA_PARENTESES = re.compile(r"^\(([A-Ea-e])\)\s+(.+)$")

# Alternativa apenas com parêntese de fechamento: "A) Texto...".
# É o formato usado por provas impressas a partir de sites como o
# QConcursos e por muitos PDFs de bancas. O espaçamento é tolerante
# porque o OCR às vezes devolve "A ) Texto" ou "A)Texto".
RE_ALTERNATIVA_FECHA_PARENTESES = re.compile(r"^([A-Ea-e])\s*\)\s*(.+)$")

# Alternativa sem nenhuma pontuação: "A Na disciplina ..." (CESPE/CEBRASPE
# impresso pelo PCI Concursos). Como uma linha comum do enunciado também
# pode começar com a letra "A", o uso é restrito pela sequência de letras
# e pela linha seguinte (ver detectar_alternativa).
RE_ALTERNATIVA_SEM_PONTUACAO = re.compile(r"^([A-E])\s+(\S.*)$")

# Apenas a letra na linha: "B", com o texto começando na linha seguinte.
RE_LETRA_ISOLADA = re.compile(r"^([A-E])$")

# Alternativa ilustrada apenas pela letra entre parênteses: "(A)".
# Usado quando as alternativas são gráficos/imagens.
RE_ALTERNATIVA_SO_LETRA = re.compile(r"^\(([A-Ea-e])\)\s*$")

# Gabarito embutido no cabeçalho: "Questão 01 (Correta: B)".
RE_GABARITO_INLINE = re.compile(
    r"\(\s*(?:correta|correto|gabarito|resposta)\s*:?\s*([A-E])\s*\)",
    re.IGNORECASE
)

RE_TITULO_GABARITO = re.compile(
    r"^(?:quest[ãa]o\s+)?gabaritos?"
    r"(?:\s+(?:oficial|definitivo|das?\s+quest[õo]es))?"
    r"\s*[:\-–—]?$",
    re.IGNORECASE
)

RESPOSTAS_ANULADAS = {"anulada", "anulado", "nula", "nulo", "x"}


def normalizar_letra_ocr(letra):
    """Corrige confusões comuns do OCR em letras de gabarito (A-E)."""

    texto = str(letra or "").strip().upper()

    if len(texto) != 1:
        return texto

    mapa = {
        "I": "A",
        "L": "A",
        "1": "A",
        "O": "D",
        "0": "D",
        "G": "C",
    }

    return mapa.get(texto, texto)

RE_PARES_GABARITO = re.compile(
    r"(\d{1,4})\s*[-–—:.)]?\s*([A-EILOG]|anulada|nula|x)\b",
    re.IGNORECASE
)

RE_LINHA_DE_PARES = re.compile(
    r"^(?:\d{1,4}\s*[-–—:.)]?\s*(?:[A-E]|anulada|nula|x)\b\s*)+$",
    re.IGNORECASE
)

RE_FIM_DE_BLOCO = re.compile(
    r"^(rascunho|folha de respostas|anota[çc][õo]es|fim da prova)\b",
    re.IGNORECASE
)

# Alguns cadernos trazem o gabarito comentado logo depois de cada questão.
# O comentário não é alternativa nem enunciado: encerra a questão.
RE_COMENTARIO_QUESTAO = re.compile(
    r"^gabarito\s+comentado\s+d[ae]\s+quest",
    re.IGNORECASE
)

# Texto de apoio que antecede um grupo de questões: "TEXTO 1", "Texto II",
# "TEXTO BASE 2", sempre no início da linha.
RE_TEXTO_BASE = re.compile(
    r"^texto\s*(?:base|de apoio|para as quest[õo]es)?\s*"
    r"(?:n[º°o.]?\s*)?([0-9]{1,2}(?:\s*e\s*[0-9]{1,2})?|[IVX]{1,4})\b"
    r"\s*[:.\-–—]?\s*(.*)$",
    re.IGNORECASE
)

# Cabeçalho de seção da prova: "PROVA DE LEGISLAÇÃ – QUESTÕES DE ...".
RE_SECAO = re.compile(
    r"^prova\s+de\s+(.+?)(?:\s*[–—\-]\s*quest[õo]es.*)?$",
    re.IGNORECASE
)

# Rótulo explícito de disciplina: "DISCIPLINA: LÍNGUA PORTUGUESA".
RE_ROTULO_DISCIPLINA = re.compile(
    r"^disciplina\s*[:\-–—]\s*(.+)$",
    re.IGNORECASE
)

# Cabeçalho de impressão de sites de questões: "Português › Gramática".
RE_BREADCRUMB_DISCIPLINA = re.compile(
    r"^([A-Za-zÀ-ÿ ]{3,40})\s*[›>)]\s*(.+)$"
)

# Nomes usados como título de seção/disciplina no corpo do caderno.
# A ordem importa: os nomes mais específicos vêm primeiro.
DISCIPLINAS_CONHECIDAS = (
    "LÍNGUA PORTUGUESA", "LINGUA PORTUGUESA", "LÍNGUA ESTRANGEIRA",
    "LITERATURA BRASILEIRA", "LITERATURA", "REDAÇÃ", "REDACAO",
    "EDUCAÇÃ FÍSICA", "EDUCACAO FISICA", "EDUCAÇÃ BÁSICA",
    "FUNDAMENTOS DA EDUCAÇÃ", "CONHECIMENTOS PEDAGÓGICOS",
    "CONHECIMENTOS ESPECÍFICOS", "CONHECIMENTOS GERAIS",
    "CONHECIMENTOS BÁSICOS", "LEGISLAÇÃ EDUCACIONAL",
    "LEGISLAÇÃ MUNICIPAL", "LEGISLAÇÃ FEDERAL", "LEGISLAÇÃ",
    "PORTUGUÊS", "PORTUGUES", "MATEMÁTICA", "MATEMATICA",
    "INFORMÁTICA", "INFORMATICA", "RACIOCÍNIO LÓGICO",
    "RACIOCINIO LOGICO", "ATUALIDADES", "ADMINISTRAÇÃ", "ADMINISTRACAO",
    "CONTABILIDADE", "ECONOMIA", "ESTATÍSTICA", "ESTATISTICA",
    "DIREITO", "HISTÓRIA", "HISTORIA", "GEOGRAFIA", "FILOSOFIA",
    "SOCIOLOGIA", "BIOLOGIA", "CIÊNCIAS", "CIENCIAS", "FÍSICA", "FISICA",
    "QUÍMICA", "QUIMICA", "ENFERMAGEM", "SAÚDE", "SAUDE",
    "INGLÊS", "INGRES", "ESPANHOL", "ARTES", "MÚSICA", "MUSICA",
    "EDUCAÇÃ", "EDUCACAO"
)

# Marcadores estruturais para PDFs com bloco plano (FGV, VUNESP,...).
# Cada item é um texto que, quando aparece no PDF achatado, delimita
# uma seção ou um cabeçalho de página que o parser de "blocos inline"
# pode usar como referência de posição.
MARCADORES_ESTRUTURAIS = re.compile(
    r"(Tipo 1 – Cor BRANCA – Página \d+"
    r"|Língua Portuguesa"
    r"|Raciocínio Lógico"
    r"|Noções de Informática"
    r"|Legislação"
    r"|Fundamentos da Educação"
    r"|Conhecimentos Específicos"
    r"|Concurso Público Paulínia 2021"
    r"|FGV Conhecimento)"
)

BANCAS_CONHECIDAS = (
    "CEBRASPE", "CESPE", "FUNCERN", "FGV", "FCC", "VUNESP", "ESAF",
    "IDECAN", "IBFC", "IADES", "AOCP", "CONSULPLAN", "QUADRIX", "SELECON",
    "CESGRANRIO", "FUNDATEC", "LEGALLE", "OBJETIVA", "FADESP", "COMPERVE",
    "COPEVE", "NUCEPE", "FUNRIO", "IBEG", "FUNDEP", "AVANÇA SP",
    "INSTITUTO UNIFIL", "INSTITUTO ACCESS", "FUNDAÇÃ GETULIO VARGAS"
)

RE_INSTITUICAO_REITORIA = re.compile(
    r"\bREITORIA\s*/\s*([A-Z][A-Z0-9.\-]{1,15})"
)

RE_INSTITUICAO = re.compile(
    r"\b(INSTITUTO FEDERAL[^\n]{0,60}|UNIVERSIDADE[^\n]{0,60}|"
    r"TRIBUNAL[^\n]{0,60}|PREFEITURA[^\n]{0,60}|C[ÂA]MARA[^\n]{0,60}|"
    r"SECRETARIA[^\n]{0,60}|MINIST[ÉE]RIO[^\n]{0,60})",
    re.IGNORECASE
)

RE_SIGLA_INSTITUICAO = re.compile(
    r"\b(IF[A-Z]{2}|UF[A-Z]{2}|UFRN|UFPB|UFRJ|UFPE|UFCG|UFERSA)\b"
)

RE_CODIGO_CADERNO = re.compile(r"^[A-Z]{2,6}\s*[–—-]\s*P\d+$")

PALAVRAS_MINUSCULAS = {
    "e", "de", "da", "do", "das", "dos", "em", "a", "o", "as", "os",
    "para", "com", "por", "na", "no", "nas", "nos"
}

IGNORAR_DISCIPLINA = (
    "CADERNO", "EDITAL", "CONCURSO", "PROVA", "INSTRU", "GOVERNO",
    "ESTADO", "MUNIC", "DATA", "ASSINATURA", "PONTUA", "FOLHA",
    "NOME", "CARGO", "CPF", "SALA", "PRÉDIO", "PREDIO", "INSCRI",
    "GABARITO", "DIVULGA", "LEIA", "INSTRU"
)

RE_PREFIXO_BANCA = re.compile(
    r"^([A-ZÁÂÃÀÉÊÍÓÔÕÚÇ][A-Z0-9ÁÂÃÀÉÊÍÓÔÕÚÇ&/.\- ]{1,30}?)"
    r"\s+[–—-] (.{10,})$"
)

RE_ANO = re.compile(r"\b(19\d{2}|20\d{2})\b")

RE_LINHA_IGNORADA = re.compile(
    r"^(about:blank|\d{1,3}/\d{1,3}|\d{1,3})$",
    re.IGNORECASE
)

# Alguns PDFs do PCI Concursos desenham o número da questão com uma fonte
# sem mapa Unicode; sobra só o glifo: "(cid:1)(cid:2)(cid:3)...".
RE_LINHA_CID = re.compile(r"^(?:\(cid:\d+\))+")
RE_NUMERO_NO_OCR = re.compile(r"\bquest[ãa]o\s+(\d{1,3})\b", re.IGNORECASE)


# ------------------------------------------------------
# TEXTO E COLUNAS
# ------------------------------------------------------


def agrupar_linhas(palavras):
    """Agrupa palavras na mesma linha visual.

    A tolerância cobre marcadores de alternativa desenhados com outra
    fonte, que ficam poucos pontos acima do texto.
    """

    ordenadas = sorted(palavras, key=lambda item: (item["top"], item["x0"]))
    grupos = []

    for palavra in ordenadas:
        if grupos and abs(palavra["top"] - grupos[-1][0]["top"]) <= 3:
            grupos[-1].append(palavra)
        else:
            grupos.append([palavra])

    return [
        sorted(grupo, key=lambda item: item["x0"])
        for grupo in grupos
    ]


def avaliar_divisao(linhas, palavras, posicao):
    cruzando = sum(
        1 for linha in linhas
        if any(item["x0"] < posicao < item["x1"] for item in linha)
    )

    if cruzando / max(1, len(linhas)) > 0.15:
        return None

    esquerda = sum(
        1 for palavra in palavras
        if (palavra["x0"] + palavra["x1"]) / 2 < posicao
    )
    direita = len(palavras) - esquerda

    if esquerda < len(palavras) * 0.2 or direita < len(palavras) * 0.2:
        return None

    return posicao


def faixa_vazia_central(palavras, largura, altura):
    """Maior faixa vertical sem nenhuma palavra na zona central da página.

    A calha entre duas colunas é uma faixa em que nenhuma palavra é
    desenhada, em qualquer altura. Olhar para a projeção das palavras
    evita o erro de medir os grupos de linha: nas páginas de duas
    colunas o agrupamento por altura junta a linha da esquerda com a da
    direita, e aí parece que todas as linhas atravessam o centro.

    Cabeçalho e rodapé ficam de fora da conta, porque costumam ocupar a
    largura toda e tapar a calha.
    """

    corpo = [
        palavra for palavra in palavras
        if altura * 0.08 <= palavra["top"] <= altura * 0.92
    ]

    if len(corpo) < 40:
        return None

    bins = int(largura) + 1
    contagem = [0] * bins

    for palavra in corpo:
        inicio = max(0, int(palavra["x0"]))
        fim = min(bins - 1, int(palavra["x1"]))

        for x in range(inicio, fim + 1):
            contagem[x] += 1

    # Um título de seção ocupa a largura toda e passa por cima da calha.
    # Por isso a calha aceita algumas palavras, desde que sejam poucas em
    # relação ao corpo da página.
    tolerancia = max(2, int(len(corpo) * 0.015))

    limite_esquerdo = int(largura * 0.30)
    limite_direito = int(largura * 0.70)

    melhor = None
    inicio = None

    for x in range(limite_esquerdo, limite_direito + 1):
        if contagem[x] <= tolerancia:
            if inicio is None:
                inicio = x
            continue

        if inicio is not None:
            largura_faixa = x - inicio
            if largura_faixa >= 6 and (
                melhor is None or largura_faixa > melhor[2]
            ):
                melhor = (inicio, x, largura_faixa)
            inicio = None

    if inicio is not None:
        largura_faixa = limite_direito - inicio
        if largura_faixa >= 6 and (
            melhor is None or largura_faixa > melhor[2]
        ):
            melhor = (inicio, limite_direito, largura_faixa)

    return melhor


def avaliar_divisao_palavras(palavras, posicao):
    """Confere se a posição separa duas colunas com texto dos dois lados."""

    cruzando = sum(
        1 for palavra in palavras
        if palavra["x0"] < posicao < palavra["x1"]
    )

    # Títulos de seção atravessam a calha e não indicam coluna única.
    if cruzando > max(2, len(palavras) * 0.02):
        return False

    esquerda = sum(
        1 for palavra in palavras
        if (palavra["x0"] + palavra["x1"]) / 2 < posicao
    )
    direita = len(palavras) - esquerda

    if esquerda < 5 or direita < 5:
        return False

    return True


def encontrar_divisao_colunas(pagina, linhas, palavras):
    """Retorna o x da calha entre as colunas, se houver duas colunas."""

    # Cabeçalho e rodapé ocupam a largura toda e atrapalham a detecção:
    # trabalhamos só com o corpo da página.
    corpo_palavras = [
        palavra for palavra in palavras
        if pagina.height * 0.08 <= palavra.get("top", 0) <= pagina.height * 0.92
    ]

    if len(corpo_palavras) < 40:
        return None

    if len(palavras) < 40:
        return None

    largura = pagina.width
    meio = largura / 2

    palavras = corpo_palavras
    linhas = [
        grupo for grupo in linhas
        if grupo and any(
            pagina.height * 0.08 <= palavra.get("top", 0)
            <= pagina.height * 0.92
            for palavra in grupo
        )
    ]

    faixa = faixa_vazia_central(palavras, largura, pagina.height)

    # Prefere a calha que contém o meio da página, quando ela estiver vazia:
    # evita escolher uma lacuna interna de uma coluna larga.
    meio_int = int(largura / 2)
    bins = int(largura) + 1
    contagem = [0] * bins
    corpo = [
        palavra for palavra in palavras
        if pagina.height * 0.08 <= palavra.get("top", 0)
        <= pagina.height * 0.92
    ]

    for palavra in corpo:
        inicio = max(0, int(palavra["x0"]))
        fim = min(bins - 1, int(palavra["x1"]))

        for x in range(inicio, fim + 1):
            contagem[x] += 1

    tolerancia = max(2, int(len(corpo) * 0.015))

    if meio_int >= 0 and meio_int < bins and contagem[meio_int] <= tolerancia:
        posicao = float(meio_int)

        if avaliar_divisao_palavras(palavras, posicao):
            return posicao

    if faixa:
        posicao = (faixa[0] + faixa[1]) / 2

        if avaliar_divisao_palavras(palavras, posicao):
            return posicao

    # Página em coluna única: nenhuma faixa central e as linhas passam
    # pelo meio da página.
    cruzando_centro = sum(
        1 for linha in linhas
        if any(item["x0"] < meio < item["x1"] for item in linha)
    )

    if cruzando_centro / len(linhas) > 0.5:
        return None

    candidatos = [
        meio,
        largura * 0.45,
        largura * 0.55,
        largura * 0.38,
        largura * 0.62
    ]

    for posicao in candidatos:
        if avaliar_divisao_palavras(palavras, posicao):
            return posicao

    return None


def texto_da_linha(grupo):
    curtos = sum(1 for palavra in grupo if len(palavra["text"]) == 1)

    # Alguns PDFs justificam o texto afastando cada letra.
    # Nesses casos, o espaço entre palavras é maior que o vão entre letras.
    if len(grupo) >= 6 and curtos >= len(grupo) * 0.5:
        resultado = grupo[0]["text"]

        for anterior, palavra in zip(grupo, grupo[1:]):
            espaco = " " if palavra["x0"] - anterior["x1"] > 1.2 else ""
            resultado += espaco + palavra["text"]

        return resultado

    return " ".join(palavra["text"] for palavra in grupo)


def nome_normalizado(linha):
    return re.sub(r"\s+", " ", linha.strip().lower())


def unir_numero_questao(linhas):
    """Une um número de questão solto (em negrito) à linha seguinte.

    Em provas como a da AOCP, o número da questão é desenhado em
    negrito numa linha própria, acima do enunciado. Sem essa união o
    número desaparece na limpeza e a questão perde sua numeração.
    """

    resultado = []
    pendente = None

    for texto, eh_numero in linhas:
        # A caixa do número vem em uma linha própria, só com chaves.
        if pendente is not None and re.fullmatch(r"[\{\}\s]+", texto):
            continue

        if eh_numero:
            if pendente is not None:
                resultado.append(pendente)

            pendente = texto.strip()
            continue

        if pendente is not None:
            resultado.append(pendente + " " + texto)
            pendente = None
        else:
            resultado.append(texto)

    if pendente is not None:
        resultado.append(pendente)

    return resultado


def extrair_texto_pagina(pagina):
    palavras = pagina.extract_words(extra_attrs=["fontname", "size"])

    if not palavras:
        return ""

    linhas = agrupar_linhas(palavras)
    divisao = encontrar_divisao_colunas(pagina, linhas, palavras)

    def eh_marcador_isolado(grupo):
        if len(grupo) != 1:
            return False

        palavra = grupo[0]
        texto = str(palavra.get("text", "")).strip()

        try:
            tamanho = float(palavra.get("size", 0) or 0)
        except (TypeError, ValueError):
            tamanho = 0.0

        # Número de questão sozinho na linha: "07" (FUVEST, entre outros).
        if texto.isdigit() and len(texto) <= 3 and tamanho >= 7.5:
            return True

        if tamanho < 9:
            return False

        fonte = str(palavra.get("fontname", ""))

        # Número de questão desenhado em negrito (AOCP e similares).
        if texto.isdigit() and "Bold" in fonte:
            return True

        # Marcador de alternativa isolado na linha: "(B)" ou "B)".
        if re.fullmatch(r"\([A-E]\)|[A-E]\)", texto):
            return True

        return False

    def texto_e_marcador(grupo):
        """Devolve o texto da linha e se ele é só o número da questão.

        A FUVEST desenha o número dentro de um quadro: a linha sai como
        "07 { }". Nesse caso o número vale como início de questão.
        """

        linha = texto_da_linha(grupo).strip()
        achado = re.fullmatch(r"(\d{1,3})\s*\{\s*\}", linha)

        if achado:
            return f"Questão {achado.group(1)}", False

        return linha, eh_marcador_isolado(grupo)

    if divisao is None:
        pares = [texto_e_marcador(grupo) for grupo in linhas]
        return "\n".join(unir_numero_questao(pares))

    coluna_esquerda = []
    coluna_direita = []

    for grupo in linhas:
        lado_esquerdo = [
            palavra for palavra in grupo
            if (palavra["x0"] + palavra["x1"]) / 2 < divisao
        ]
        lado_direito = [
            palavra for palavra in grupo
            if (palavra["x0"] + palavra["x1"]) / 2 >= divisao
        ]

        if lado_esquerdo:
            coluna_esquerda.append(texto_e_marcador(lado_esquerdo))

        if lado_direito:
            coluna_direita.append(texto_e_marcador(lado_direito))

    esquerda = unir_numero_questao(coluna_esquerda)
    direita = unir_numero_questao(coluna_direita)

    return "\n".join(esquerda) + "\n" + "\n".join(direita)


RE_INSTRUCOES = re.compile(
    r"instru[çc][õo]es\s+para\s+a\s+realiza[çc][ãa]o\s+da\s+prova",
    re.IGNORECASE
)


def remover_paginas_de_instrucoes(textos):
    """Descarta a página de instruções, que imita questões numeradas.

    A folha de instruções usa itens numerados com alíneas a), b), c).
    Sem esse corte, o leitor toma cada item como uma questão.
    """

    resultado = []

    for texto in textos:
        marca = RE_INSTRUCOES.search(texto)

        if marca and "folha de respostas" in texto.lower():
            resultado.append(texto[:marca.start()].strip())
            continue

        resultado.append(texto)

    return resultado


def limpar_linhas(textos):
    """Remove cabeçalhos repetidos, rodapés e numeração de página."""

    ocorrencias = {}

    for texto in textos:
        vistas = set()

        for linha in texto.splitlines():
            chave = nome_normalizado(linha)

            if len(chave) < 12 or chave in vistas:
                continue

            vistas.add(chave)
            ocorrencias[chave] = ocorrencias.get(chave, 0) + 1

    limite = max(2, int(len(textos) * 0.3))
    repetidas = {
        chave for chave, total in ocorrencias.items()
        if total >= limite
    }

    linhas = []

    for texto in textos:
        for linha in texto.splitlines():
            limpa = linha.strip()

            if not limpa:
                continue

            if RE_LINHA_IGNORADA.match(limpa):
                continue

            if nome_normalizado(limpa) in repetidas:
                continue

            linhas.append(limpa)

    return linhas


# ------------------------------------------------------
# LEITURA DAS QUESTÕES
# ------------------------------------------------------


def normalizar_texto(texto):
    texto = GLIFO_ALTERNATIVA.sub("", texto)
    texto = re.sub(r"\s+", " ", texto).strip()

    # Normaliza lacunas (sublinhados) extraídas de PDFs: colapsa
    # underscores separados por espaços ("_ _ _") em um único bloco e
    # padroniza corridas longas de underscores para quatro, para que as
    # lacunas fiquem reconhecíveis e corrigíveis manualmente.
    texto = re.sub(r"_(?:\s+_)+", "____", texto)
    texto = re.sub(r"_{5,}", "____", texto)

    texto = re.sub(r"\b(Acesso em)(?=\d)", r"\1 ", texto)

    # Rodapé de impressão de navegador que às vezes gruda na última
    # alternativa: "about:blank 3/13".
    texto = re.sub(
        r"\s*about:blank\s+\d{1,3}/\d{1,3}\s*$",
        "",
        texto,
        flags=re.IGNORECASE
    ).strip()

    # Rodapés/cabeçalhos de impressão de provas (AOCP e similares), que
    # às vezes grudam na última alternativa ao final da coluna.
    texto = re.sub(
        r"\s*Tipo\s*\d+\s*[–—-]\s*P[áa]gina\s*\d+(?:\s+IFCE)?",
        "",
        texto,
        flags=re.IGNORECASE
    )
    texto = re.sub(
        r"\s*P[áa]gina\s*\d+(?:\s+IFCE)?(?:\s+Conhecimentos\s+"
        r"Espec.*?Sub[áa]rea)?",
        "",
        texto,
        flags=re.IGNORECASE
    )
    # Remove também "Conhecimentos Específicos..." solto, mesmo com
    # hífens suaves ou caracteres de substituição.
    texto = re.sub(
        r"\s*Conhecimentos\s+Espec.*?Sub[áa]rea",
        "",
        texto,
        flags=re.IGNORECASE
    )
    texto = re.sub(
        r"\s*PROFESSOR\s+EBTT\s*[-–—]\s*L[ÍI]NGUA\s+PORTUGUESA\s*"
        r"INSTITUTO\s+AOCP",
        "",
        texto,
        flags=re.IGNORECASE
    )

    return texto


def extrair_ano(texto):
    encontrados = RE_ANO.findall(texto)

    return int(encontrados[-1]) if encontrados else None


def formatar_titulo(texto):
    """Converte "LÍNGUA PORTUGUESA E LITERATURA" em "Língua Portuguesa e Literatura"."""

    palavras = texto.lower().split()
    resultado = []

    for indice, palavra in enumerate(palavras):
        if indice > 0 and palavra in PALAVRAS_MINUSCULAS:
            resultado.append(palavra)
        else:
            resultado.append(palavra[:1].upper() + palavra[1:])

    return " ".join(resultado)


# Palavras que podem acompanhar o nome de uma disciplina em um título.
COMPLEMENTOS_DISCIPLINA = {
    "E", "DE", "DA", "DO", "DAS", "DOS", "EM", "PARA", "A", "O", "AS",
    "OS", "I", "II", "III", "IV", "V", "VI", "CONHECIMENTOS", "BÁSICOS",
    "BÁSICAS", "ESPECÍFICOS", "ESPECÍFICAS", "GERAIS", "COMPLEMENTARES",
    "PÚBLICA", "PÚBLICO", "PRIVADA", "CONSTITUCIONAL", "CIVIL", "PENAL",
    "TRIBUTÁRIO", "ADMINISTRATIVO", "TRABALHISTA", "PROCESSUAL", "AMBIENTAL",
    "EMPRESARIAL", "INTERNACIONAL", "MUSICAL", "INFANTIL", "FUNDAMENTAL",
    "MÉDIO", "SUPERIOR", "BRASILEIRA", "BRASILEIRO", "NOÇÕES", "NOCOES"
}


CONECTORES_TITULO = {
    "de", "da", "do", "das", "dos", "e", "em", "para", "a", "o", "as",
    "os", "ao", "aos", "à", "às", "no", "na", "nos", "nas"
}


def esta_em_titulo(texto):
    """Indica se a linha está em caixa alta/título ("Língua Portuguesa")."""

    palavras = [palavra for palavra in texto.split() if palavra]

    for indice, palavra in enumerate(palavras):
        nucleo = palavra.strip(".,;:-–—")

        if not any(c.isalpha() for c in nucleo):
            continue

        if nucleo[0].isupper():
            continue

        if indice > 0 and nucleo.lower() in CONECTORES_TITULO:
            continue

        return False

    return bool(palavras)


def titulo_e_disciplina(texto):
    """Reconhece uma linha que é apenas o título de uma disciplina.

    Exige caixa alta na linha original e que, fora o nome da disciplina,
    sobrem somente conectivos ou complementos usuais — evitando capturar
    frases em caixa alta dentro do enunciado ("FICOU NA HISTÓRIA").
    """

    texto = re.sub(r"\s+", " ", str(texto or "")).strip(" .-–—|\"")

    if not texto or len(texto) > 60:
        return ""

    # Aceita títulos em caixa alta ("MATEMÁTICA") e em caixa de título
    # ("Língua Portuguesa"), como nos cadernos da FGV.
    if texto != texto.upper() and not esta_em_titulo(texto):
        return ""

    normalizado = texto.upper()

    if not re.fullmatch(r"[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ0-9 &/.\-–—ºª°]+", normalizado):
        return ""

    if len(normalizado.split()) > 6:
        return ""

    if any(palavra in normalizado for palavra in IGNORAR_DISCIPLINA):
        return ""

    if "PROFESSOR" in normalizado or "CARGO" in normalizado:
        return ""

    if not any(
        re.search(r"\b" + re.escape(chave) + r"\b", normalizado)
        for chave in DISCIPLINAS_CONHECIDAS
    ):
        return ""

    restante = normalizado

    for chave in sorted(DISCIPLINAS_CONHECIDAS, key=len, reverse=True):
        restante = re.sub(
            r"\b" + re.escape(chave) + r"\b",
            " ",
            restante
        )

    sobrando = re.sub(r"[^A-ZÁÂÃÀÉÊÍÓÔÕÚÇ0-9 ]", " ", restante).split()

    if any(palavra not in COMPLEMENTOS_DISCIPLINA for palavra in sobrando):
        return ""

    return formatar_titulo(normalizado)


def disciplina_do_cargo(texto):
    """Extrai a disciplina de títulos como "PROFESSOR DE LÍNGUA PORTUGUESA".

    Em cargos como "PROFESSOR EDUCAÇÃ BÁSICA II - PORTUGUÊS", a
    disciplina costuma vir no último segmento do título.
    """

    normalizado = str(texto or "").upper()
    segmentos = [
        segmento
        for segmento in re.split(r"\s*[–—]\s*|\s+-\s+", normalizado)
        if segmento.strip()
    ]

    for segmento in reversed(segmentos or [normalizado]):
        for chave in DISCIPLINAS_CONHECIDAS:
            if re.search(r"\b" + re.escape(chave) + r"\b", segmento):
                return formatar_titulo(chave)

    return ""


def extrair_disciplina(linhas, identificacao):
    """Procura o título da prova na capa, em caixa alta."""

    for linha in linhas[:40]:
        encontrado = RE_ROTULO_DISCIPLINA.match(linha.strip())

        if encontrado:
            return formatar_titulo(encontrado.group(1).strip())

        encontrado = RE_BREADCRUMB_DISCIPLINA.match(linha.strip())

        if encontrado:
            candidato = encontrado.group(1).strip()

            if any(
                re.search(r"\b" + re.escape(chave) + r"\b", candidato.upper())
                for chave in DISCIPLINAS_CONHECIDAS
            ):
                return formatar_titulo(candidato)

    partes = []

    for linha in linhas[:25]:
        texto = linha.strip()

        if not texto or len(texto) > 70:
            continue

        if not re.fullmatch(r"[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ0-9 &/.\-–—ºª°]+", texto):
            continue

        if not re.search(r"[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ]{4}", texto):
            continue

        if RE_CODIGO_CADERNO.match(texto):
            continue

        if any(palavra in texto for palavra in IGNORAR_DISCIPLINA):
            continue

        # "QUESTÃO 31" em caixa alta não é título de disciplina.
        if RE_QUESTAO_TEXTO.match(texto):
            continue

        partes.append(texto)

        if len(partes) >= 2:
            break

    if not partes:
        # Sem título de disciplina na capa, tenta o nome do cargo
        # ("PROFESSOR EDUCAÇÃ BÁSICA II - PORTUGUÊS" -> "Português").
        for linha in linhas[:25]:
            # Linha do corpo da prova ("O professor foi um farol para os
            # alunos...") não é título de cargo: só linhas curtas, que não
            # parecem questão nem alternativa, entram nesta busca.
            if len(linha) > 70 or len(linha.split()) > 8:
                continue

            if (
                RE_ALTERNATIVA.match(linha)
                or RE_ALTERNATIVA_FECHA_PARENTESES.match(linha)
                or RE_QUESTAO_TEXTO.match(linha)
                or RE_QUESTAO_NUMERO.match(linha)
            ):
                continue

            if re.search(r"\b(PROFESSOR|PEB)\b", linha.upper()):
                disciplina = disciplina_do_cargo(linha)

                if disciplina:
                    return disciplina

        return identificacao.get("disciplina", "")

    titulo = formatar_titulo(" ".join(partes))

    # Em títulos de cargo ("MAMPB - PROFESSOR DE LÍNGUA PORTUGUESA"),
    # isola apenas a disciplina.
    if any(
        palavra in titulo.upper()
        for palavra in ("PROFESSOR", "CARGO", "NÍVEL", "NIVEL", "PEB")
    ):
        disciplina = disciplina_do_cargo(titulo)

        if disciplina:
            return disciplina

    return titulo


def extrair_identificacao(textos):
    """Extrai banca, instituição, ano e disciplina do cabeçalho do PDF."""

    # O cabeçalho é o topo do arquivo: a leitura para na primeira questão,
    # para que enunciados e alternativas do corpo da prova não sejam
    # confundidos com dados de identificação (instituição, ano, disciplina).
    linhas = []

    for linha in "\n".join(textos[:4]).splitlines():
        texto = linha.strip()

        if not texto:
            continue

        if any(
            regex.match(texto)
            for regex in (
                RE_QUESTAO_TEXTO,
                RE_QUESTAO_NUMERO,
                RE_QUESTAO_NUMERO_SIMPLES,
            )
        ):
            break

        linhas.append(texto)

        if len(linhas) >= 60:
            break

    cabecalho = "\n".join(linhas)

    identificacao = {
        "instituicao": "",
        "banca": "",
        "ano": None,
        "disciplina": ""
    }

    # A banca aparece em caixa alta no cabeçalho; a busca diferencia
    # maiúsculas para não confundir "Prova Objetiva" com a banca OBJETIVA.
    for banca in BANCAS_CONHECIDAS:
        padrao = r"(?<!PROVA )\b" + re.escape(banca) + r"\b"

        if re.search(padrao, cabecalho):
            identificacao["banca"] = banca
            break

    encontrado = RE_INSTITUICAO_REITORIA.search(cabecalho)

    if encontrado:
        identificacao["instituicao"] = encontrado.group(1)
    else:
        encontrado = RE_INSTITUICAO.search(cabecalho)

        if encontrado:
            identificacao["instituicao"] = re.sub(
                r"\s+", " ", encontrado.group(1)
            ).strip()
        else:
            encontrado = RE_SIGLA_INSTITUICAO.search(cabecalho)

            if encontrado:
                identificacao["instituicao"] = encontrado.group(1)

    encontrado = re.search(
        r"(?:edital|concurso)[^\n]{0,60}?\b(19\d{2}|20\d{2})\b",
        cabecalho,
        re.IGNORECASE
    )

    if not encontrado:
        encontrado = RE_ANO.search(cabecalho)

    if encontrado:
        identificacao["ano"] = int(encontrado.group(1))

    identificacao["disciplina"] = extrair_disciplina(linhas, identificacao)

    return identificacao


def separar_metadados(resto):
    """Interpreta o trecho após "Questão N — ..."."""

    resto = resto.strip()
    resto = re.sub(r"^[\\s—–•|:-]+", "", resto)

    if not resto:
        return "", "", None, ""

    if "•" in resto or "|" in resto:
        partes = [
            parte.strip()
            for parte in re.split(r"[\u2022|]", resto)
            if parte.strip()
        ]

        return (
            partes[0] if partes else "",
            partes[1] if len(partes) > 1 else "",
            extrair_ano(" ".join(partes[2:])),
            ""
        )

    partes = [
        parte.strip()
        for parte in re.split(r"\s+[–—]\s+", resto)
        if parte.strip()
    ]

    if len(partes) >= 2 and all(len(parte) <= 45 for parte in partes):
        return (
            partes[0],
            partes[1] if len(partes) > 1 else "",
            extrair_ano(partes[-1]),
            ""
        )

    return "", "", None, resto


def separar_banca(texto):
    """Reconhece o padrão "NCE-UFRJ – Enunciado" no início do texto."""

    encontrado = RE_PREFIXO_BANCA.match(texto)

    if not encontrado:
        return "", texto

    prefixo = encontrado.group(1).strip()

    if len(prefixo.split()) > 4:
        return "", texto

    return prefixo, encontrado.group(2).strip()


def nova_questao(numero, instituicao, banca, ano, primeiro_texto):
    questao = {
        "numero": numero,
        "instituicao": instituicao or "",
        "banca": banca or "",
        "ano": ano,
        "enunciado": [],
        "alternativas": [],
        "gabarito_inline": None
    }

    if primeiro_texto:
        questao["enunciado"].append(primeiro_texto)

    return questao


def comeca_com_maiuscula(texto):
    for c in texto:
        if c.isalpha():
            return c.isupper()

    return True


def detectar_questao(linha, proximo_numero=None):
    encontrado = RE_QUESTAO_TEXTO.match(linha)

    if encontrado:
        numero = int(encontrado.group(1))
        resto = encontrado.group(2) or ""
        gabarito_inline = None

        marcado = RE_GABARITO_INLINE.search(resto)

        if marcado:
            gabarito_inline = marcado.group(1).upper()
            resto = RE_GABARITO_INLINE.sub("", resto, count=1)

        instituicao, banca, ano, primeiro = separar_metadados(resto)

        questao = nova_questao(numero, instituicao, banca, ano, primeiro)
        questao["gabarito_inline"] = gabarito_inline

        return questao

    encontrado = RE_QUESTAO_NUMERO.match(linha)

    if encontrado:
        numero = int(encontrado.group(1))
        resto = (encontrado.group(2) or "").strip()

        # Evita tratar anos ("2013.") como número de questão.
        if not resto and numero > 200:
            return None

        # Evita confundir referências como "121) e aquelas..." com
        # uma nova questão: o enunciado começa com maiúscula.
        if resto and not comeca_com_maiuscula(resto):
            return None

        banca, texto = separar_banca(resto)

        return nova_questao(numero, "", banca, None, texto)

    encontrado = RE_QUESTAO_NUMERO_SIMPLES.match(linha)

    if encontrado:
        numero = int(encontrado.group(1))
        resto = encontrado.group(2).strip()

        # Numeração solta só é aceita em sequência: evita confundir anos
        # ("2021 TARDE"), tabelas e linhas de gabarito com uma questão.
        if proximo_numero is None:
            if numero > 10:
                return None
        elif numero != proximo_numero:
            return None

        if re.fullmatch(r"[A-Ea-e?º°\s.\-–—]+", resto):
            return None

        # "3 Língua Portuguesa": o número é numeração de página e o resto
        # é o título da disciplina, não uma questão.
        if titulo_e_disciplina(resto):
            return None

        banca, texto = separar_banca(resto)

        return nova_questao(numero, "", banca, None, texto)

    return None


def validar_alternativa_solta(letra, texto, questao, linhas, indice):
    """Aceita alternativa sem pontuação apenas se ela continua a sequência.

    Para a primeira alternativa a linha seguinte precisa abrir a letra
    seguinte, senão o artigo "A" no meio do enunciado viraria alternativa.
    """

    usadas = {item["letra"] for item in questao["alternativas"]}
    esperada = next((item for item in LETRAS if item not in usadas), None)

    if letra != esperada:
        return None

    if not usadas:
        proxima = LETRAS[LETRAS.index(esperada) + 1:]

        if not proxima or not proxima_linha_com_letra(
            linhas, indice, proxima[0]
        ):
            return None

    return {"letra": letra, "texto": texto}


PADROES_ALTERNATIVA = (
    RE_ALTERNATIVA_SEM_PONTUACAO,
    RE_LETRA_ISOLADA,
    RE_ALTERNATIVA,
    RE_ALTERNATIVA_PARENTESES,
    RE_ALTERNATIVA_FECHA_PARENTESES,
)


def proxima_linha_com_letra(linhas, indice, letra, limite=10):
    """Indica se, adiante, a próxima alternativa é a `letra`.

    A alternativa pode estar quebrada em várias linhas, então a busca
    avança algumas linhas até encontrar algo que pareça uma alternativa
    (ou uma nova questão, que encerra a busca).
    """

    if not linhas or indice is None:
        return False

    for seguinte in linhas[indice + 1:indice + 1 + limite]:
        seguinte = (seguinte or "").strip()

        if not seguinte:
            continue

        if RE_QUESTAO_TEXTO.match(seguinte) or RE_TITULO_GABARITO.match(
            seguinte
        ):
            return False

        for padrao in PADROES_ALTERNATIVA:
            encontrado = padrao.match(seguinte)

            if encontrado:
                return encontrado.group(1).upper() == letra

    return False


def detectar_alternativa(linha, questao, linhas=None, indice=None):
    if GLIFO_ALTERNATIVA.match(linha):
        texto = GLIFO_ALTERNATIVA.sub("", linha, count=1).strip()
        usadas = {item["letra"] for item in questao["alternativas"]}
        letra = next(
            (letra for letra in LETRAS if letra not in usadas),
            None
        )

        if letra and texto:
            return {"letra": letra, "texto": texto}

        return None

    so_letra = RE_ALTERNATIVA_SO_LETRA.match(linha)

    if so_letra:
        letra = so_letra.group(1).upper()
        usadas = {item["letra"] for item in questao["alternativas"]}
        esperada = next((item for item in LETRAS if item not in usadas), None)

        if letra == esperada:
            return {"letra": letra, "texto": ""}

        return None

    encontrado = RE_ALTERNATIVA.match(linha)

    if not encontrado:
        encontrado = RE_ALTERNATIVA_PARENTESES.match(linha)

    if not encontrado:
        encontrado = RE_ALTERNATIVA_FECHA_PARENTESES.match(linha)

    if not encontrado:
        # Alternativa sem pontuação ("A Na disciplina...") ou apenas a letra
        # isolada na linha ("B", com o texto na linha seguinte), formato do
        # CESPE/CEBRASPE impresso pelo PCI Concursos.
        isolada = RE_LETRA_ISOLADA.match(linha)

        if isolada:
            return validar_alternativa_solta(
                isolada.group(1), "", questao, linhas, indice
            )

        encontrado = RE_ALTERNATIVA_SEM_PONTUACAO.match(linha)

        if not encontrado:
            return None

        return validar_alternativa_solta(
            encontrado.group(1), encontrado.group(2).strip(), questao,
            linhas, indice
        )

    bruta = encontrado.group(1)
    letra = bruta.upper()
    texto = encontrado.group(2).strip()

    if not texto:
        return None

    usadas = {item["letra"] for item in questao["alternativas"]}

    if letra in usadas:
        return None

    # O OCR às vezes devolve alternativas em minúsculas. Só aceita
    # minúscula quando ela continua a sequência (a, b, c...), para não
    # confundir com o artigo "a" no meio do enunciado.
    if bruta.islower():
        esperada = next((item for item in LETRAS if item not in usadas), None)

        if letra != esperada:
            return None

    return {"letra": letra, "texto": texto}


def adicionar_continuacao(questao, linha):
    if questao["alternativas"]:
        alvo = questao["alternativas"][-1]
        anterior = alvo["texto"]

        if anterior.endswith("-") and linha[:1].islower():
            alvo["texto"] = anterior[:-1] + linha
        else:
            alvo["texto"] = anterior + " " + linha
    else:
        questao["enunciado"].append(linha)


# Seções de conhecimentos pedagógicos e legislação educacional. Os nomes
# variam muito entre bancas; todos vão para a disciplina usada pelo app.
DISCIPLINA_PEDAGOGICA = "Educação Brasileira: Temas Educacionais e Pedagógicos"

SECOES_PEDAGOGICAS = (
    "conhecimentos pedag",
    "educaç brasileira",
    "educacao brasileira",
    "fundamentos da educa",
    "legisla educacional",
    "legislacao educacional",
    "legisla básica",
    "legislacao basica",
    "legislação e conhecimentos gerais sobre educa",
    "legislacao e conhecimentos gerais sobre educa",
    "didática",
    "didatica",
    "política educacional",
    "politica educacional",
    "gestão educacional",
    "gestao educacional",
    "psicologia da educa",
    "teorias da educa",
)


def disciplina_da_secao(secao):
    """Devolve a disciplina pedaggica de uma seção do caderno, se houver."""

    normalizado = re.sub(r"\s+", " ", str(secao or "")).strip().lower()

    if not normalizado:
        return ""

    for chave in SECOES_PEDAGOGICAS:
        if chave in normalizado:
            return DISCIPLINA_PEDAGOGICA

    return ""


def disciplina_exata(linha):
    """Indica se a linha inteira é apenas o nome de uma disciplina."""

    normalizado = re.sub(r"\s+", " ", str(linha or "")).strip(" .-–—|\"")
    normalizado = normalizado.upper()

    return normalizado in DISCIPLINAS_CONHECIDAS


def linha_continua_frase(linhas, indice):
    """Indica se a linha anterior foi quebrada no meio de uma frase."""

    if indice <= 0:
        return False

    anterior = (linhas[indice - 1] or "").strip()

    if not anterior:
        return False

    return not re.search(r"[.:;!?)]$", anterior)


RE_JULGAMENTO = re.compile(
    r"\b(?:julgue|julgar|certo\s+e\s+errado|certo/errado)\b",
    re.IGNORECASE
)

# Instrução que abre um item: "julgue os itens que se seguem".
RE_INSTRUCAO_ITEM = re.compile(
    r"\bjulgue\b[^.]{0,60}\b(?:seguem|seguintes?)\b",
    re.IGNORECASE
)


def pede_julgamento(linhas):
    """Indica se a prova pede julgamento de itens (Certo/Errado)."""

    return bool(RE_JULGAMENTO.search(" ".join(linhas)))


def alternativas_adiante(linhas, indice, limite=8):
    """Indica se o candidato a questão tem alternativas logo abaixo."""

    achadas = 0

    for seguinte in linhas[indice + 1:indice + 1 + limite]:
        texto = (seguinte or "").strip()

        if not texto:
            continue

        if RE_QUESTAO_TEXTO.match(texto) or RE_TITULO_GABARITO.match(texto):
            return False

        for padrao in PADROES_ALTERNATIVA:
            if padrao.match(texto):
                achadas += 1
                break

    return achadas >= 2


def itens_do_texto(identificador):
    """Itens citados no rotulo do texto, ex.: 'texto-33-e-34' -> {33, 34}.

    Rotulos como 'TEXTO 1' (sem 'e') sao a numeracao sequencial dos textos,
    nao itens: nesses casos o texto vale para o bloco seguinte de questoes.
    """

    m = re.search(r"(\d{1,3})-e-(\d{1,3})", identificador or "")

    if not m:
        return None

    return {int(m.group(1)), int(m.group(2))}


def texto_vale_para(identificador, numero):
    """Indica se o texto pode ser ligado a questao de numero informado."""

    itens = itens_do_texto(identificador)

    if not itens:
        return True

    try:
        return int(numero) in itens
    except (TypeError, ValueError):
        return False


def extrair_questoes(linhas):
    questoes = []
    textos = []
    atual = None
    ignorar = False
    texto_atual = None
    ultimo_texto = None
    secao = ""
    proximo_fallback = None
    # Prova de itens (julgue): a numeração às vezes se perde na extração
    # do PDF, então aqui a sequência aceita pequenos saltos.
    modo_julgamento = pede_julgamento(linhas)
    aguardando_item = False
    # Numeração "N." só vale em sequência. Listas numeradas dentro do
    # enunciado ("1. Lógica", "2. Corporal"...) usam o mesmo formato.
    proximo_numero = 1
    reiniciar_secao = False

    def encerrar_questao():
        nonlocal atual

        if atual:
            questoes.append(atual)
            atual = None

    def encerrar_texto():
        nonlocal texto_atual, ultimo_texto

        if not texto_atual:
            return

        conteudo = normalizar_texto(" ".join(texto_atual["conteudo"]))

        if len(conteudo) >= 80:
            texto_atual["conteudo"] = conteudo
            textos.append(texto_atual)
            ultimo_texto = texto_atual["identificador"]

        texto_atual = None

    for indice, linha in enumerate(linhas):
        if (
            RE_TITULO_GABARITO.match(linha)
            or RE_FIM_DE_BLOCO.match(linha)
            or RE_COMENTARIO_QUESTAO.match(linha)
        ):
            encerrar_questao()
            encerrar_texto()
            ignorar = True
            continue

        encontrado_secao = RE_SECAO.match(linha)

        if encontrado_secao:
            secao = formatar_titulo(encontrado_secao.group(1).strip())
            encerrar_texto()
            continue

        # Título de disciplina no corpo do caderno: "MATEMÁTICA",
        # "LEGISLAÇÃ EDUCACIONAL", "FUNDAMENTOS DA EDUCAÇÃ"...
        titulo_secao = titulo_e_disciplina(linha)

        # "Língua Portuguesa" isolado, em caixa de título, é título mesmo
        # depois de um cabeçalho sem pontuação final ("... – Página 3").
        # Em caixa alta a linha pode ser o fim de uma frase quebrada.
        continua_frase = linha_continua_frase(linhas, indice) and not (
            disciplina_exata(linha)
            and not linha.isupper()
            and not linha.rstrip().endswith(".")
        )

        # Dentro de um texto de apoio, só uma linha em caixa alta pode ser
        # título: nomes como "Educação Básica." fazem parte da prosa.
        if (
            titulo_secao
            and (texto_atual is None or linha.isupper())
            and not continua_frase
            and not (atual and len(atual["alternativas"]) < 2)
        ):
            secao = titulo_secao
            reiniciar_secao = True
            encerrar_texto()
            continue

        encontrado_texto = RE_TEXTO_BASE.match(linha)

        # Só é texto de apoio se não estiver no meio do enunciado de uma
        # questão sem alternativas (aí o "TEXTO n" faz parte da questão).
        if encontrado_texto and not (
            atual and len(atual["alternativas"]) < 2
        ):
            encerrar_questao()
            encerrar_texto()

            rotulo = encontrado_texto.group(1).upper()
            identificador = f"texto-{rotulo.lower().replace(' ', '-')}"
            sufixo = 2

            while any(
                texto["identificador"] == identificador for texto in textos
            ):
                identificador = (
                    f"texto-{rotulo.lower().replace(' ', '-')}-{sufixo}"
                )
                sufixo += 1

            texto_atual = {
                "identificador": identificador,
                "titulo": f"Texto {encontrado_texto.group(1)}",
                "conteudo": []
            }

            resto = (encontrado_texto.group(2) or "").strip()

            if resto:
                texto_atual["conteudo"].append(resto)

            ignorar = False
            continue

        # Numa prova de itens, a instrução "julgue os itens que se seguem"
        # encerra a questão anterior e abre um item novo, mesmo quando a
        # numeração dele se perde na extração.
        if modo_julgamento and RE_INSTRUCAO_ITEM.search(linha):
            encerrar_questao()
            encerrar_texto()
            aguardando_item = True
            ignorar = False
            continue

        candidato = RE_QUESTAO_NUMERO_SIMPLES.match(linha)
        proximo_para_detectar = proximo_fallback

        if (
            candidato
            and modo_julgamento
            and proximo_fallback is not None
            and proximo_fallback < int(candidato.group(1)) <= proximo_fallback + 3
        ):
            proximo_para_detectar = int(candidato.group(1))

        nova = detectar_questao(linha, proximo_para_detectar)


        if nova:
            encerrar_questao()
            encerrar_texto()

            proximo_numero = nova["numero"] + 1
            reiniciar_secao = False

            # Mantém a sequência apenas quando a questão veio da numeração
            # solta (sem "Questão" nem pontuação depois do número).
            if RE_QUESTAO_NUMERO_SIMPLES.match(linha) and not (
                RE_QUESTAO_TEXTO.match(linha) or RE_QUESTAO_NUMERO.match(linha)
            ):
                proximo_fallback = nova["numero"] + 1

            nova["secao"] = secao
            nova["textos_base"] = (
                [ultimo_texto]
                if ultimo_texto
                and texto_vale_para(ultimo_texto, nova.get("numero"))
                else []
            )
            atual = nova
            ignorar = False
            continue

        if ignorar:
            continue

        if texto_atual is not None:
            texto_atual["conteudo"].append(linha)
            continue

        if atual is None:
            if aguardando_item and proximo_fallback is not None:
                nova_item = nova_questao(
                    proximo_fallback, "", "", None, linha
                )
                nova_item["secao"] = secao
                nova_item["textos_base"] = (
                    [ultimo_texto]
                    if ultimo_texto
                    and texto_vale_para(ultimo_texto, proximo_fallback)
                    else []
                )
                atual = nova_item
                proximo_fallback += 1
                aguardando_item = False

            continue

        alternativa = detectar_alternativa(linha, atual, linhas, indice)

        if alternativa:
            atual["alternativas"].append(alternativa)
        else:
            adicionar_continuacao(atual, linha)

    encerrar_questao()
    encerrar_texto()

    # Pós-processamento: garante que toda questão de um grupo receba o
    # texto de apoio correspondente, mesmo quando o vínculo não foi feito
    # durante a leitura (por exemplo, itens "julgue" ou questões criadas
    # antes do texto fechar).
    # Mapa de código (ex.: CB1A1AAA) -> identificador do texto.
    codigo_para_texto = {}
    for texto in textos:
        titulo = (texto.get("titulo") or "").upper()
        # Extrai o código após "TEXTO".
        m = re.search(r"TEXTO\s+(.+)$", titulo)
        if m:
            codigo = m.group(1).strip()
            codigo_para_texto.setdefault(codigo, texto["identificador"])

    ativo = None
    for questao in questoes:
        tb = questao.get("textos_base") or []
        tb = [x for x in tb if x]

        if not tb:
            bruto = questao.get("enunciado") or ""
            if isinstance(bruto, list):
                bruto = " ".join(str(item) for item in bruto)
            en = str(bruto).upper()
            # 1) Referência explícita a um código de texto.
            m = re.search(r"TEXTO\s+([A-Z0-9]+)", en)
            if m and m.group(1) in codigo_para_texto:
                tb = [codigo_para_texto[m.group(1)]]
            else:
                # Só herda o texto ativo quando ele não é limitado a itens
                # específicos (ex.: "TEXTO 33 E 34" vale só para 33 e 34).
                vale = bool(
                    ativo
                    and texto_vale_para(ativo, questao.get("numero"))
                )
                # 2) Referência a texto precedente/acima/anterior: herda do
                #    último texto ativo.
                if re.search(
                    r"TEXTO\s+(PRECEDENTE|ACIMA|ABAIXO|ANTERIOR)", en
                ):
                    if vale:
                        tb = [ativo]
                else:
                    # 3) Sem referência explícita: usa o texto ativo se a
                    #    questão claramente depende de um texto (menção a
                    #    "o texto" / "as ideias do texto").
                    if (
                        re.search(r"\bDO TEXTO\b|\bO TEXTO\b", en)
                        and vale
                    ):
                        tb = [ativo]

        if not tb and ativo and re.search(
            r"aspectos lingu|ideias do texto|construções ling", en
        ):
            if texto_vale_para(ativo, questao.get("numero")):
                tb = [ativo]

        questao["textos_base"] = tb

        if tb:
            ativo = tb[0]

    preparadas = []
    sem_alternativas = []
    vistos = set()

    for questao in questoes:
        questao["enunciado"] = normalizar_texto(
            " ".join(questao["enunciado"])
        )

        for alternativa in questao["alternativas"]:
            alternativa["texto"] = normalizar_texto(alternativa["texto"])

        textos_originais = {
            alternativa["letra"]: alternativa["texto"]
            for alternativa in questao["alternativas"]
        }
        letras_em_imagem = [
            letra for letra, texto in textos_originais.items() if not texto
        ]

        questao["alternativas"] = [
            alternativa for alternativa in questao["alternativas"]
            if alternativa["texto"]
        ]

        # Alternativas que são gráficos/imagens: o PDF só traz "(A)", "(B)"...
        # Nesses casos mantém a questão com alternativas de referência para a
        # figura, marcada para revisão.
        if len(questao["alternativas"]) < 2 and len(letras_em_imagem) >= 2:
            questao["alternativas"] = [
                {
                    "letra": letra,
                    "texto": texto or "(Ver figura na imagem da questão)",
                }
                for letra, texto in textos_originais.items()
            ]
            questao["alternativas_em_imagem"] = True

        questao["alternativas"].sort(key=lambda item: item["letra"])

        if not questao["enunciado"]:
            continue

        chave = (
            questao["numero"],
            questao["enunciado"][:80].lower()
        )

        if chave in vistos:
            continue

        vistos.add(chave)
        questao["disciplina"] = ""
        questao["assunto"] = ""


        if len(questao["alternativas"]) < 2:
            # Itens de "julgue o item" (Certo/Errado) não têm alternativas.
            # Ficam de reserva e só entram quando o PDF não traz questões
            # de múltipla escolha (ver abaixo).
            if not questao["alternativas"]:
                sem_alternativas.append(questao)

            continue

        questao["tipo"] = "multipla_escolha"
        preparadas.append(questao)

    # Prova de itens Certo/Errado (CESPE/CEBRASPE): cada item é uma questão
    # com gabarito Certo ou Errado, sem alternativas.
    if not preparadas and len(sem_alternativas) >= 3 and pede_julgamento(linhas):
        for questao in sem_alternativas:
            questao["tipo"] = "certo_errado"
            questao["alternativas"] = []

        return sem_alternativas, textos

    return preparadas, textos


# ------------------------------------------------------
# GABARITO
# ------------------------------------------------------


def extrair_gabarito(textos):
    gabarito = {}
    anuladas = set()
    dentro = False
    numeros_pendentes = []
    respostas_pendentes = []

    def combinar():
        if (
            numeros_pendentes
            and respostas_pendentes
            and len(numeros_pendentes) == len(respostas_pendentes)
        ):
            for numero, resposta in zip(numeros_pendentes, respostas_pendentes):
                if resposta.lower() in RESPOSTAS_ANULADAS:
                    anuladas.add(numero)
                else:
                    gabarito.setdefault(numero, resposta.upper())

            numeros_pendentes.clear()
            respostas_pendentes.clear()

    def ler_linha_de_pares(limpa):
        """Le linhas como "1 B", "1 B 2 C" ou "2 ANULADA"."""

        if RE_LINHA_DE_PARES.match(limpa):
            pares = RE_PARES_GABARITO.findall(limpa)

            if not pares:
                return False
        else:
            # OCR costuma juntar o gabarito sem espaços e trocar o "1"
            # por "I" ou "l": "IA2A3B4B5C". Só aplica a reparação quando
            # a linha inteira é formada por pares número/letra.
            candidata = re.sub(r"[Il|]", "1", limpa)
            candidata = re.sub(r"\s+", " ", candidata).strip()
            pares = re.findall(
                r"(\d{1,3})\s*([A-E])(?![A-Za-z])",
                candidata,
                re.IGNORECASE
            )

            if len(pares) < 2:
                return False

            cobertos = sum(len(numero) + len(resposta)
                           for numero, resposta in pares)
            sem_espacos = len(re.sub(r"\s+", "", candidata))

            if cobertos < sem_espacos * 0.8:
                return False

        for numero, resposta in pares:
            if resposta.lower() in RESPOSTAS_ANULADAS:
                anuladas.add(int(numero))
            else:
                gabarito.setdefault(int(numero), resposta.upper())

        return True

    for texto in textos:
        for linha in texto.splitlines():
            limpa = linha.strip()

            if RE_TITULO_GABARITO.match(limpa):
                dentro = True
                numeros_pendentes.clear()
                respostas_pendentes.clear()
                continue

            if dentro and re.match(
                r"^(rascunho|resultado|recurso|anexo)\b",
                limpa,
                re.IGNORECASE
            ):
                dentro = False
                continue

            if not dentro:
                continue

            if re.fullmatch(r"\d{1,3}(?:\s+\d{1,3})+", limpa):
                numeros_pendentes[:] = [int(valor) for valor in limpa.split()]
                combinar()
                continue

            limpa_normalizada = " ".join(
                normalizar_letra_ocr(t) for t in limpa.split()
            )

            if re.fullmatch(r"[A-E](?:\s+[A-E])+", limpa_normalizada):
                respostas_pendentes[:] = limpa_normalizada.split()
                combinar()
                continue

            ler_linha_de_pares(limpa)

    return gabarito, anuladas


# ------------------------------------------------------
# GABARITO EM ARQUIVO SEPARADO
# ------------------------------------------------------


RE_LINHA_IGNORADA_GABARITO = re.compile(
    r"^(www\.|pcimarkpci|p[áa]gina\s+\d+|page\s+\d+|anexo\b|rascunho\b|"
    r"resultado\b|recurso\b)",
    re.IGNORECASE
)


def pares_da_linha(linha):
    """Devolve os pares numero/letra quando a linha é quase só gabarito."""

    encontrados = list(RE_PARES_GABARITO.finditer(linha))

    if len(encontrados) < 2:
        return None

    cobertos = sum(item.end() - item.start() for item in encontrados)

    if cobertos < len(linha) * 0.45:
        return None

    return [
        (int(item.group(1)), normalizar_letra_ocr(item.group(2)))
        for item in encontrados
        if item.group(2).lower() not in RESPOSTAS_ANULADAS
    ]


def pares_tabela_gabarito(linha_numeros, linha_letras):
    """Pareia número/letra quando vêm em linhas separadas (tabela).

    Exemplo PCI Concursos:
        "1 2 3 4 5 ... 20"
        "D A E D D ... B"
    """

    nums = linha_numeros.split()
    lets = [normalizar_letra_ocr(t) for t in linha_letras.split()]

    if len(nums) < 5 or len(nums) != len(lets):
        return None

    if not all(re.fullmatch(r"\d{1,3}", t) for t in nums):
        return None

    if not all(re.fullmatch(r"[A-EX]", t) for t in lets):
        return None

    return [(int(n), l) for n, l in zip(nums, lets)]


def eh_titulo_de_bloco(linha):
    """Reconhece o nome do cargo que abre cada bloco de gabaritos."""

    if len(linha) < 6 or len(linha) > 140:
        return False

    if re.search(r"[<>{}=]", linha):
        return False

    if re.fullmatch(r"[A-Za-z0-9+/=:]{30,}", linha):
        return False

    letras = len(re.findall(r"[A-Za-zÁÂÃÀÉÊÍÓÔÕÚÇáâãàéêíóôõúç]", linha))

    return letras >= len(linha) * 0.5


def extrair_blocos_gabarito(textos):
    blocos = []
    atual = None

    def abrir(titulo):
        nonlocal atual
        atual = {"titulo": titulo, "respostas": []}
        blocos.append(atual)

    # Coleta todas as linhas não vazias, preservando a ordem, para permitir
    # lookahead (tabelas onde números e letras vêm em linhas separadas).
    todas_linhas = []
    for texto in textos:
        for linha in texto.splitlines():
            limpa = " ".join(linha.split())
            if limpa:
                todas_linhas.append(limpa)

    i = 0
    n = len(todas_linhas)

    while i < n:
        limpa = todas_linhas[i]

        if RE_LINHA_IGNORADA_GABARITO.match(limpa):
            i += 1
            continue

        pares = pares_da_linha(limpa)

        # Tabela de gabarito: uma linha só com números seguida de uma
        # linha só com letras (ex.: PCI Concursos).
        if pares is None and i + 1 < n:
            proxima = todas_linhas[i + 1]
            pares_tab = pares_tabela_gabarito(limpa, proxima)
            if pares_tab:
                pares = pares_tab
                i += 1  # consome a linha de letras também

        if pares:
            if atual is None:
                abrir("")

            conhecidos = {item["numero"] for item in atual["respostas"]}

            for numero, letra in pares:
                if numero in conhecidos:
                    continue

                atual["respostas"].append(
                    {"numero": numero, "letra": letra}
                )
                conhecidos.add(numero)

            i += 1
            continue

        if eh_titulo_de_bloco(limpa):
            if atual is None or atual["respostas"]:
                abrir(limpa)
            else:
                # O nome do cargo e o tipo da prova podem vir em linhas
                # separadas ("M13 - PROFESSOR PEDAGOGO" e "PROVA 1").
                anterior = (atual.get("titulo") or "").strip()
                atual["titulo"] = (
                    anterior + " - " + limpa if anterior else limpa
                )

        i += 1

    # Junta blocos partidos por quebra de página: a numeração continua.
    unidos = []

    for bloco in blocos:
        if (
            unidos
            and bloco["respostas"]
            and unidos[-1]["respostas"]
            and bloco["respostas"][0]["numero"]
            == unidos[-1]["respostas"][-1]["numero"] + 1
        ):
            unidos[-1]["respostas"].extend(bloco["respostas"])
            continue

        unidos.append(bloco)

    return [bloco for bloco in unidos if len(bloco["respostas"]) >= 3]


def importar_gabarito_pdf(caminho):
    """Lê um PDF que contém apenas o gabarito, com um bloco por cargo."""

    caminho = Path(caminho)

    if not caminho.exists():
        raise FileNotFoundError(f"Arquivo nao encontrado: {caminho}")

    with pdfplumber.open(caminho) as pdf:
        paginas = [pagina.extract_text() or "" for pagina in pdf.pages]

    texto_total = "\n".join(paginas)

    # PDF com fonte sem mapa Unicode: o texto vira "(cid:n)". Nesse caso
    # tenta o OCR nativo do Windows para recuperar o gabarito.
    precisa_ocr = (
        sum(len(pagina.strip()) for pagina in paginas) < 30
        or "(cid:" in texto_total
    )

    if precisa_ocr and ocr_disponivel():
        try:
            blocos_ocr = extrair_blocos_gabarito_ocr(caminho)

            if blocos_ocr and any(
                len(bloco.get("respostas", [])) >= 3
                for bloco in blocos_ocr
            ):
                return {
                    "arquivo": caminho.name,
                    "total_paginas": len(paginas),
                    "blocos": [
                        {
                            "titulo": bloco["titulo"] or "Gabarito",
                            "total": len(bloco["respostas"]),
                            "respostas": bloco["respostas"],
                        }
                        for bloco in blocos_ocr
                    ],
                }
        except Exception:
            pass

        try:
            paginas_ocr = extrair_textos_ocr(caminho)
            if paginas_ocr and any(
                str(pagina).strip() for pagina in paginas_ocr
            ):
                paginas = paginas_ocr
                texto_total = "\n".join(paginas)
        except Exception:
            pass

    if sum(len(str(pagina).strip()) for pagina in paginas) < 30:
        raise ValueError(
            "Este PDF não possui texto selecionável (provavelmente é uma "
            "digitalização)."
        )

    blocos = extrair_blocos_gabarito(paginas)

    # Fallback: se nenhum bloco foi reconhecido (por exemplo, texto sem
    # quebras de linha), tenta extrair pares número/letra do texto inteiro.
    if not blocos:
        texto_completo = "\n".join(paginas)
        pares = RE_PARES_GABARITO.findall(texto_completo)
        respostas = [
            {"numero": int(n), "letra": l.upper()}
            for n, l in pares
            if l.lower() not in RESPOSTAS_ANULADAS
        ]
        # Remove duplicados mantendo a primeira ocorrência.
        vistos = set()
        unicos = []
        for item in respostas:
            if item["numero"] in vistos:
                continue
            vistos.add(item["numero"])
            unicos.append(item)

        if len(unicos) >= 3:
            blocos = [{"titulo": "Gabarito", "respostas": unicos}]

    # Fallback para texto sem quebras de linha (tabela de números seguida de
    # letras, ex.: PCI Concursos colado em uma única linha).
    if not blocos:
        tokens = texto_completo.split()
        pares_tab = []
        i = 0
        n_tokens = len(tokens)
        while i < n_tokens:
            nums = []
            j = i
            esperado = 1
            while (
                j < n_tokens
                and tokens[j].isdigit()
                and int(tokens[j]) == esperado
            ):
                nums.append(int(tokens[j]))
                esperado += 1
                j += 1

            if len(nums) >= 5 and j < n_tokens:
                lets = []
                k = j
                while (
                    k < n_tokens
                    and len(tokens[k]) == 1
                    and tokens[k].upper() in "ABCDE"
                ):
                    lets.append(tokens[k].upper())
                    k += 1

                if len(lets) == len(nums):
                    pares_tab.extend(zip(nums, lets))
                    i = k
                    continue

            i += 1

        if len(pares_tab) >= 3:
            vistos = set()
            unicos = []
            for numero, letra in pares_tab:
                if numero in vistos:
                    continue
                vistos.add(numero)
                unicos.append({"numero": numero, "letra": letra})
            blocos = [{"titulo": "Gabarito", "respostas": unicos}]

    if not blocos:
        raise ValueError(
            "Nenhum gabarito no formato \"01: A\" foi reconhecido neste PDF."
        )

    return {
        "arquivo": caminho.name,
        "total_paginas": len(paginas),
        "blocos": [
            {
                "titulo": bloco["titulo"] or "Gabarito",
                "total": len(bloco["respostas"]),
                "respostas": bloco["respostas"]
            }
            for bloco in blocos
        ]
    }


# ------------------------------------------------------
# SEGMENTAÇÃ EM BLOCOS INLINE (FGV e formatos similares)
# ------------------------------------------------------


def posicoes_marcadores_estruturais(texto):
    """Devolve posições absolutas dos títulos de seção/cabeçalho do PDF.

    Cada posição marca o início de uma seção conhecida (disciplina) ou
    de um cabeçalho de página ("Tipo 1 – Cor BRANCA – Página N"). Essas
    posições servem de referência para atribuir disciplina a questões
    que aparecem em blocos inline, onde o número da questão não traz
    metadados de disciplina.
    """
    posicoes = []
    for m in MARCADORES_ESTRUTURAIS.finditer(texto):
        posicoes.append((m.start(), m.group(0)))
    return posicoes


# Seções de disciplina reconhecidas em provas com estrutura plana
# (FGV, VUNESP, ...). Usadas para atribuir disciplina a questões inline.
SECOES_FGV = (
    "Língua Portuguesa",
    "Raciocínio Lógico",
    "Noções de Informática",
    "Legislação",
    "Fundamentos da Educação",
    "Conhecimentos Específicos",
)


def secao_antes_de(posicao, marcadores):
    """Indica a última seção (disciplina) vista antes da posição dada.
    Ignora cabeçalhos de página; só considera disciplinas conhecidas.
    """
    ultima = ""
    for m_pos, m_texto in marcadores:
        if m_pos <= posicao and m_texto in SECOES_FGV:
            ultima = m_texto
    return ultima


def achar_numeros_de_questao(texto, marcadores):
    """Encontra as posições absolutas dos números de questão (1..N).

    A lógica diferencia a numeração de questão de:
    - numeração de página ("Página N" ou "Página N — ..."),
    - anos ("2021 ..."),
    - posições em tabelas/gabarito ("5 milhões", "1 B 2 C"),
    - números que fazem parte do enunciado de outra questão
      (ex: "7" dentro do enunciado da questão 6).

    Só aceita " N " (espaço, número, espaço) quando:
    - não está no cabeçalho inicial (antes do título de página 1),
    - não é a numeração de página (precedida de "Página"),
    - não é o código do caderno (precedido de "Tipo"),
    - não é contagem de páginas (precedida de "de"),
    - o texto após o número começa com maiúscula ou aspas/parêntese
      (início de enunciado), descartando números dentro de fórmulas
      ou blocos codificados,
    e prefere a primeira ocorrência que satisfaça essas condições.
    """
    numeros_pos = []
    for num in range(1, 61):
        for m in re.finditer(rf" {num} ", texto):
            pos = m.start()
            inicio = max(1000, marcadores[0][0]) if marcadores else 2600
            if pos < inicio:
                continue
            ctx_before = texto[max(0, pos - 50):pos]
            tokens = ctx_before.rstrip().split()
            last_token = tokens[-1] if tokens else ""
            if last_token.lower() in {"página", "tipo", "de", "cor"}:
                continue
            after = texto[m.end():m.end() + 8].lstrip()
            if not after or not (
                after[0].isupper() or after[0] in '"“«('
            ):
                continue
            if "pcimarkpci" in ctx_before or "pcimarkpci" in texto[pos:pos + 80]:
                continue
            numeros_pos.append((num, pos))
            break
    numeros_pos.sort(key=lambda item: item[1])
    return numeros_pos


def extrair_blocos_inline(texto):
    """Reconhece questões a partir de um texto "plano" de PDF FGV/VUNESP.

    Em PDFs como o da FGV, a extração pelo pdfplumber já perde a estrutura
    de linhas e colunas, e as questões aparecem como blocos longos onde o
    número da questão e as alternativas (A) ... (B) ... estão no mesmo
    texto. Esta função:
    - localiza os números de questão pela posição absoluta no texto,
    - localiza os títulos de seção (disciplina) também por posição,
    - atribui a disciplina correta a cada questão,
    - reconstrói o enunciado e as alternativas de cada questão a partir
      do bloco delimitado pelo número de questão seguinte,
    - só funciona quando o texto está com LF ou CR (não é uma linha única).
    """
    marcadores = posicoes_marcadores_estruturais(texto)
    numeros_pos = achar_numeros_de_questao(texto, marcadores)
    numeros_pos.sort(key=lambda item: item[1])

    questoes = []
    for i, (num, pos) in enumerate(numeros_pos):
        fim = numeros_pos[i + 1][1] if i + 1 < len(numeros_pos) else len(texto)
        bloco = texto[pos:fim]

        # Início do texto da questão: depois do número.
        texto_num = re.match(r"\s*(\d{1,2})\s*[\"']?\s*", bloco)
        if texto_num:
            inicio_texto = texto_num.end()
            texto_questao = bloco[inicio_texto:]
        else:
            texto_questao = bloco

        # Remove rodapé/cabeçalho de página que pode ter sido incluído
        # no final do bloco (FGV: "www.pciconcursos.com.br pcimarkpci ..."
        # e o cabeçalho da página seguinte).
        for marcador_rodape in (
            "www.pciconcursos.com.br", "pcimarkpci",
            "Tipo 1 – Cor BRANCA", "Tipo 1 - Cor BRANCA",
            "Tipo 1 – BRANCA", "Concurso Público Paulínia",
        ):
            pos_rodape = texto_questao.find(marcador_rodape)
            if pos_rodape != -1:
                texto_questao = texto_questao[:pos_rodape]

        # Alternativas inline: "(A) ... (B) ...".
        # A regex exige parênteses nas alternativas (formato FGV) e
        # captura até a próxima alternativa ou o fim do bloco, evitando
        # re-capturas espúrias dentro do texto da alternativa.
        alts = []
        letras_usadas = set()
        for alt_m in re.finditer(
            r"\(([A-E])\)\s*(.*?)(?=\s*\([A-E]\)\s|$)",
            texto_questao,
            re.DOTALL
        ):
            letra = alt_m.group(1)
            texto_alt = alt_m.group(2).strip()
            if letra not in letras_usadas and re.search(r"\w", texto_alt):
                alts.append((letra, texto_alt))
                letras_usadas.add(letra)

        disciplina = secao_antes_de(pos, marcadores)

        # Enunciado: texto antes da primeira alternativa ("(A)").
        match_alt = re.search(r"\([A-E]\)", texto_questao)
        if match_alt:
            enunciado = texto_questao[:match_alt.start()].strip()
        else:
            enunciado = texto_questao.strip()

        questoes.append({
            "numero": num,
            "instituicao": "",
            "banca": "",
            "ano": None,
            "tipo": "multipla_escolha",
            "enunciado": enunciado,
            "alternativas": [{"letra": a, "texto": t} for a, t in alts],
            "disciplina": disciplina,
            "gabarito": None,
            "gabarito_inline": None,
            "textos_base": [],
            "status": "revisar",
        })

    return questoes


# ------------------------------------------------------
# ÚLTIMO RECURSO: QUESTÕES NUMERADAS EM TEXTO PLANO
# ------------------------------------------------------

RE_CANDIDATO_QUESTAO = re.compile(
    r"(?:[Qq]uest[ãa]o\s+(\d{1,4})\s*[:.\-–—]?"
    r"|(?<![\d/])(\d{1,4})\s*[.)\-–—]?\s+)"
    r"(?=[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ\"“(])"
)

RE_ALTERNATIVA_SOLTA = re.compile(r"(?:^|\s)\(?([A-E])\)\s*")

PALAVRAS_COMUNS = {
    "de", "a", "o", "e", "que", "do", "da", "em", "um", "uma", "para",
    "com", "não", "nao", "os", "as", "se", "por", "mais", "como", "ao",
    "dos", "das", "no", "na", "nos", "nas", "é", "e", "ou", "ser", "são"
}

ANTES_NAO_E_QUESTAO = (
    "página", "pagina", "pág.", "tipo", "ano", "nº", "n°", "art.",
    "item", "linha", "valor", "total", "questão", "questao"
)


def substituir_numeracao_cid(textos, inicio=1):
    """Troca as linhas de glifos pelo número sequencial da questão.

    Nessas provas a numeração desenhada não é recuperável do texto, mas o
    OCR da página lê o número. Como os marcadores aparecem em ordem, basta
    começar pelo primeiro número lido e seguir.
    """

    if not textos:
        return textos, 0

    # Cabem no formato tanto as linhas do número da questão quanto desenhos
    # de cabeçalho da página, que também viram sequências de glifos. Como o
    # número é sempre desenhado com o mesmo conjunto inicial de glifos
    # (o da palavra "QUESTÃO"), só as linhas com o glifo inicial mais
    # frequente são numeração de verdade.
    candidatas = []

    for texto in textos:
        for linha in texto.splitlines():
            limpa = linha.strip()
            glifos = re.findall(r"\(cid:\d+\)", limpa)

            if limpa and RE_LINHA_CID.match(limpa) and len(glifos) <= 12:
                candidatas.append(glifos[0])

    if not candidatas:
        return textos, 0

    contagem = {}

    for glifo in candidatas:
        contagem[glifo] = contagem.get(glifo, 0) + 1

    primeira_aparicao = {glifo: i for i, glifo in enumerate(candidatas)}
    glifo_inicial = min(
        contagem,
        key=lambda glifo: (-contagem[glifo], primeira_aparicao[glifo])
    )

    numero = inicio
    corrigidos = []
    trocas = 0

    for texto in textos:
        linhas = []

        for linha in texto.splitlines():
            limpa = linha.strip()
            glifos = re.findall(r"\(cid:\d+\)", limpa)

            if (
                limpa
                and RE_LINHA_CID.match(limpa)
                and len(glifos) <= 12
                and glifos[0] == glifo_inicial
            ):
                linhas.append(f"QUESTÃO {numero}")
                numero += 1
                trocas += 1
            else:
                linhas.append(linha)

        corrigidos.append("\n".join(linhas))

    return corrigidos, trocas


def primeiro_numero_do_ocr(caminho):
    """Lê no OCR o número da primeira questão do PDF (ou None)."""

    if not ocr_disponivel():
        return None

    try:
        textos_ocr = extrair_textos_ocr(caminho)
    except Exception:
        return None

    for texto in textos_ocr:
        encontrado = RE_NUMERO_NO_OCR.search(texto)

        if encontrado:
            return int(encontrado.group(1))

    return None


def texto_parece_legivel(textos):
    """Distingue uma camada de texto real de lixo de OCR antigo.

    PDFs digitalizados às vezes carregam uma camada de texto inútil (de um
    OCR malfeito, por exemplo). Nesses casos a contagem de caracteres é
    alta, mas o conteúdo não tem palavras reais: vale a pena rodar o OCR.
    """

    texto = re.sub(r"\s+", " ", "\n".join(textos)).strip()

    if not texto:
        return False

    letras = sum(1 for caractere in texto if caractere.isalpha())

    if letras / len(texto) < 0.55:
        return False

    palavras = re.findall(r"[A-Za-zÀ-ÿ]+", texto.lower())

    if len(palavras) < 20:
        return True

    comuns = sum(1 for palavra in palavras if palavra in PALAVRAS_COMUNS)

    return comuns / len(palavras) >= 0.03


def extrair_questoes_minimas(textos):
    """Reconstrói questões numeradas e alternativas soltas no texto.

    Serve de último recurso quando a extração por linhas e o modo inline
    não reconhecem nada, como em digitalizações cujo OCR devolve o texto
    todo em uma única linha ou em PDFs de layout incomum. Só aceita
    numeração em sequência (1, 2, 3...) e alternativas na ordem A, B, C...,
    justamente para não inventar questões a partir de números soltos.
    """

    texto = re.sub(r"\s+", " ", "\n".join(textos)).strip()

    if len(texto) < 200:
        return [], []

    marcadores = []
    esperado = 1

    for encontrado in RE_CANDIDATO_QUESTAO.finditer(texto):
        numero = int(encontrado.group(1) or encontrado.group(2))

        if not encontrado.group(1):
            antes = texto[max(0, encontrado.start() - 24):encontrado.start()]
            antes = antes.lower().rstrip()

            if antes.endswith(ANTES_NAO_E_QUESTAO):
                continue

        if numero == esperado:
            marcadores.append((numero, encontrado.start(), encontrado.end()))
            esperado += 1
        elif (
            numero == 1
            and marcadores
            and marcadores[-1][0] >= 3
        ):
            marcadores.append((numero, encontrado.start(), encontrado.end()))
            esperado = 2

    questoes = []
    vistos = set()

    for indice, (numero, inicio, fim_texto) in enumerate(marcadores):
        fim = (
            marcadores[indice + 1][1]
            if indice + 1 < len(marcadores)
            else len(texto)
        )
        trecho = texto[fim_texto:fim]

        alternativas = []
        esperada = "A"
        posicoes = []

        for alternativa in RE_ALTERNATIVA_SOLTA.finditer(trecho):
            if alternativa.group(1) != esperada:
                continue

            posicoes.append(
                (esperada, alternativa.start(), alternativa.end())
            )
            esperada = chr(ord(esperada) + 1)

            if esperada > "E":
                break

        if len(posicoes) < 2:
            continue

        for posicao, (letra, _, texto_inicio) in enumerate(posicoes):
            limite = (
                posicoes[posicao + 1][1]
                if posicao + 1 < len(posicoes)
                else len(trecho)
            )
            conteudo = normalizar_texto(trecho[texto_inicio:limite])

            if conteudo:
                alternativas.append({"letra": letra, "texto": conteudo})

        enunciado = normalizar_texto(trecho[:posicoes[0][1]])

        if len(enunciado) < 10 or len(alternativas) < 2:
            continue

        chave = (numero, enunciado[:60].lower())

        if chave in vistos:
            continue

        vistos.add(chave)
        questoes.append({
            "numero": numero,
            "instituicao": "",
            "banca": "",
            "ano": None,
            "tipo": "multipla_escolha",
            "enunciado": enunciado,
            "alternativas": alternativas,
            "disciplina": "",
            "assunto": "",
            "gabarito": None,
            "gabarito_inline": None,
            "textos_base": [],
            "status": "revisar",
        })

    if len(questoes) < 3:
        return [], []

    return questoes, []


# ------------------------------------------------------
# IMPORTAÇÃ
# ------------------------------------------------------


# ------------------------------------------------------
# BANCOS DE QUESTÕES EM TEXTO PURO (NÚMERO + ALTERNATIVAS)
# ------------------------------------------------------

RE_BANCO_MARCADOR = re.compile(r"^(\d{1,4})\s*[.)\-–—:]?$")

RE_BANCO_MARCADOR_TEXTO = re.compile(
    r"^(\d{1,4})\s*[.)\-–—]\s+(.+)$"
)

RE_BANCO_ALTERNATIVA = re.compile(r"^\(?([A-Ea-e])\)\s*(.+)$")


def extrair_questoes_de_banco(linhas):
    """Extrai questões de bancos em texto puro, sem heurísticas de PDF.

    Aceita o formato gerado por _preprocessar_markdown: o número da questão
    em uma linha própria ("1001)" ou "1001") ou no início da linha
    ("1001) enunciado"), seguido do enunciado e das alternativas "A)" a
    "E)". A numeração pode começar em qualquer valor (1, 1001, ...) e ter
    até quatro dígitos.
    """

    blocos = []
    numero_atual = None
    linhas_atuais = []

    for linha in linhas:
        s = linha.strip()

        if not s:
            continue

        encontrado = RE_BANCO_MARCADOR.match(s) or \
            RE_BANCO_MARCADOR_TEXTO.match(s)

        if encontrado:
            numero = int(encontrado.group(1))
            esperado = (
                numero_atual + 1 if numero_atual is not None else numero
            )

            # Só aceita numeração em sequência, para não confundir anos,
            # valores e listas numeradas dentro de um enunciado.
            if numero == esperado:
                if numero_atual is not None:
                    blocos.append((numero_atual, linhas_atuais))

                numero_atual = numero
                resto = (
                    encontrado.group(2).strip()
                    if encontrado.lastindex and encontrado.lastindex >= 2
                    else ""
                )
                linhas_atuais = [resto] if resto else []
                continue

        if numero_atual is not None:
            linhas_atuais.append(s)

    if numero_atual is not None:
        blocos.append((numero_atual, linhas_atuais))

    questoes = []

    for numero, linhas_bloco in blocos:
        enunciado_partes = []
        alternativas = []
        esperada = "A"

        for linha in linhas_bloco:
            alternativa = RE_BANCO_ALTERNATIVA.match(linha)

            if (
                alternativa
                and enunciado_partes
                and alternativa.group(1).upper() == esperada
            ):
                alternativas.append({
                    "letra": esperada,
                    "texto": normalizar_texto(alternativa.group(2)),
                })
                esperada = chr(ord(esperada) + 1)
                continue

            if alternativas:
                alternativas[-1]["texto"] = normalizar_texto(
                    alternativas[-1]["texto"] + " " + linha
                )
            else:
                enunciado_partes.append(linha)

        enunciado = normalizar_texto(" ".join(enunciado_partes))

        if len(enunciado) < 10 or len(alternativas) < 2:
            continue

        questoes.append({
            "numero": numero,
            "instituicao": "",
            "banca": "",
            "ano": None,
            "tipo": "multipla_escolha",
            "enunciado": enunciado,
            "alternativas": alternativas,
            "disciplina": "",
            "assunto": "",
            "gabarito": None,
            "gabarito_inline": None,
            "textos_base": [],
            "status": "revisar",
        })

    return questoes


def extrair_questoes_de_textos(textos):
    """Extrai questões por linhas e, se necessário, pelo modo inline."""

    linhas = limpar_linhas(textos)
    questoes, textos_base = extrair_questoes(linhas)

    if questoes:
        return questoes, textos_base

    # Bancos de questões em texto puro (.md/.txt): numeração simples seguida
    # de alternativas A) a E). Não depende do layout de PDF.
    questoes_banco = extrair_questoes_de_banco(linhas)

    if len(questoes_banco) >= 3:
        return questoes_banco, textos_base

    # Se a extração por linhas não reconheceu questões, tenta a extração
    # por blocos inline para PDFs com estrutura plana (FGV/VUNESP).
    # Achata o texto (remove quebras de linha) para o modo inline, que foi
    # projetado para PDFs FGV onde a estrutura de linhas se perde.
    texto_achatado = re.sub(r"\s+", " ", "\n".join(textos))

    # Gate robusto: só ativa o modo inline quando o PDF parece ser do
    # formato FGV/VUNESP de bloco plano — ou seja, tem pelo menos duas
    # seções de disciplina reconhecidas e pelo menos 5 números de questão
    # localizados pela heurística. Isso evita aplicar o modo inline a PDFs
    # de outros formatos que por acaso não foram reconhecidos pela
    # extração por linhas.
    marcadores_inline = posicoes_marcadores_estruturais(texto_achatado)
    numeros_inline = achar_numeros_de_questao(
        texto_achatado, marcadores_inline
    )

    # Marcador de cabeçalho de página FGV: distingue a prova de estrutura
    # plana (FGV) de provas normais que por acaso têm títulos de disciplina
    # repetidos.
    tem_cabecalho_fgv = any(
        "Página" in texto_marcador or "Tipo" in texto_marcador
        or "FGV" in texto_marcador or "Paulínia" in texto_marcador
        for _, texto_marcador in marcadores_inline
    )

    if (
        len(marcadores_inline) >= 2
        and len(numeros_inline) >= 5
        and tem_cabecalho_fgv
    ):
        questoes_inline = extrair_blocos_inline(texto_achatado)

        # Validação de sanidade: o modo inline só é aceito se a maioria das
        # questões reconhecidas tiver pelo menos 4 alternativas (formato
        # múltipla escolha). Isso evita aplicar o modo inline a PDFs de
        # outros formatos que, por acaso, passaram pelo gate.
        com_alternativas = sum(
            1 for q in questoes_inline
            if len(q.get("alternativas", [])) >= 4
        )

        if (
            len(questoes_inline) >= 5
            and com_alternativas >= len(questoes_inline) * 0.5
        ):
            return questoes_inline, textos_base

    return [], textos_base


def extrair_imagens_questoes(pdf):
    """Extrai imagens embutidas de cada página e associa à questão mais próxima acima."""

    resultado = {}

    for pagina in pdf.pages:
        try:
            palavras = pagina.extract_words()
        except Exception:
            palavras = []

        linhas = agrupar_linhas(palavras) if palavras else []
        marcadores = []

        for grupo in linhas:
            try:
                texto = texto_da_linha(grupo)
            except Exception:
                continue

            encontrado = None

            for regex in (RE_QUESTAO_TEXTO, RE_QUESTAO_NUMERO, RE_QUESTAO_NUMERO_SIMPLES):
                encontrado = regex.match(texto)

                if encontrado:
                    break

            if not encontrado:
                continue

            try:
                numero = int(encontrado.group(1))
            except (ValueError, IndexError, TypeError):
                continue

            try:
                topo = float(grupo[0].get('top', 0))
            except (TypeError, ValueError):
                topo = 0.0

            marcadores.append((topo, numero))

        area_pagina = float(getattr(pagina, 'width', 0) or 0) * \
            float(getattr(pagina, 'height', 0) or 0)

        for imagem in getattr(pagina, 'images', []) or []:
            try:
                x0 = float(imagem.get('x0', 0) or 0)
                topo = float(imagem.get('top', imagem.get('y0', 0)) or 0)
                x1 = float(imagem.get('x1', 0) or 0)
                base = float(imagem.get('bottom', imagem.get('y1', 0)) or 0)
                largura = x1 - x0
                altura = base - topo

                if largura < 40 or altura < 40:
                    continue

                area = largura * altura

                if area_pagina > 0 and area > area_pagina * 0.75:
                    continue

                dados = imagem['stream'].get_data()
                pil = Image.open(io.BytesIO(dados))

                if pil.mode not in ('RGB', 'RGBA', 'L'):
                    pil = pil.convert('RGB')

                saida = io.BytesIO()
                pil.save(saida, format='PNG')
                b64 = base64.b64encode(saida.getvalue()).decode('ascii')
                data_url = 'data:image/png;base64,' + b64

                candidatos = [item for item in marcadores if item[0] <= topo + 5]

                if not candidatos:
                    continue

                numero = max(candidatos, key=lambda item: item[0])[1]
                lista = resultado.setdefault(numero, [])

                if not any(item.endswith(b64[-48:]) for item in lista):
                    lista.append(data_url)

            except Exception:
                continue

    return resultado



def _texto_de_docx(caminho):
    """Lê .docx com python-docx, preservando as quebras de parágrafo."""
    import docx

    documento = docx.Document(str(caminho))
    blocos = []

    for paragrafo in documento.paragraphs:
        texto = paragrafo.text.strip()

        if texto:
            blocos.append(texto)

    for tabela in documento.tables:
        for linha in tabela.rows:
            celulas = [celula.text.strip() for celula in linha.cells]

            if any(celulas):
                blocos.append(" | ".join(celulas))

    return "\n".join(blocos)


def _texto_de_odt(caminho):
    """Lê .odt com oodfpy, usando o texto dos parágrafos e tabelas."""
    from odf.opendocument import load
    from odf.table import Table
    from odf.text import P

    documento = load(str(caminho))
    blocos = []

    for paragrafo in documento.getElementsByType(P):
        texto = "".join(
            noe.data for noe in paragrafo.childNodes
            if noe.nodeType == noe.TEXT_NODE
        ).strip()

        if texto:
            blocos.append(texto)

    for tabela in documento.getElementsByType(Table):
        for linha in tabela.getElementsByType("TableRow"):
            celulas = [str(celula) for celula in linha.childNodes
                       if celula.nodeType == celula.TEXT_NODE]

            if any(celulas):
                blocos.append(" | ".join(celulas))

    return "\n".join(blocos)


def _parece_markdown(texto):
    """Indica se o texto usa marcacao Markdown (titulos, negrito, fonte)."""

    if "**" in texto or "__" in texto:
        return True

    if re.search(r"^#{1,6}\s", texto, re.MULTILINE):
        return True

    if "*Fonte" in texto:
        return True

    return False


def _preprocessar_markdown(texto):
    """Remove a marcacao Markdown e o ruido estrutural de um arquivo .md.

    Transforma um banco de questoes em Markdown no formato de texto puro
    esperado pelo extrator de questoes (linhas "N) enunciado" e "a) alt").
    """

    linhas_saida = []
    disciplina_emitida = False

    for linha in texto.splitlines():
        s = linha.strip()

        if not s:
            linhas_saida.append("")
            continue

        # Titulo de questao ("### 1." ou "## Questao 12"): o numero e o
        # marcador que separa as questoes, entao ele precisa ser preservado
        # no formato "N)" em vez de ser descartado como os demais titulos.
        titulo_questao = re.match(
            r"^#{1,6}\s*(?:quest[ãa]o\s*)?(\d{1,4})\s*[.):\-–—º°]?\s*$",
            s,
            re.IGNORECASE,
        )

        if titulo_questao:
            linhas_saida.append(f"{titulo_questao.group(1)})")
            continue

        # Titulo de questao com o enunciado na mesma linha ("### 4501. Leia o
        # trecho: ..."): o numero vira o marcador "N)" e o restante da linha
        # continua sendo o enunciado da questao.
        titulo_questao_com_texto = re.match(
            r"^#{1,6}\s*(?:quest[ãa]o\s*)?(\d{1,4})\s*[.):\-–—º°]\s+(\S.*)$",
            s,
            re.IGNORECASE,
        )

        if titulo_questao_com_texto:
            resto_titulo = titulo_questao_com_texto.group(2).strip()
            resto_titulo = re.sub(
                r"\[\s*In[eé]dita\s*\]", "", resto_titulo, flags=re.IGNORECASE
            )
            resto_titulo = resto_titulo.replace("**", "").replace("__", "")
            resto_titulo = re.sub(r"\*(.+?)\*", r"\1", resto_titulo)
            resto_titulo = re.sub(r"_(.+?)_", r"\1", resto_titulo)
            linhas_saida.append(
                f"{titulo_questao_com_texto.group(1)}) {resto_titulo}".strip()
            )
            continue

        # Titulo do gabarito encerra a leitura das questoes no extrator.
        if re.match(
            r"^#{1,6}\s*(?:quest[ãa]o\s+)?gabaritos?\b",
            s,
            re.IGNORECASE,
        ):
            linhas_saida.append("GABARITO")
            continue

        # Titulo de secao com a disciplina ("## Língua Portuguesa — Questões
        # 4501 a 4750"): vira um rotulo que a identificacao do cabecalho
        # reaproveita, para o banco nao herdar a disciplina errada do corpo.
        if not disciplina_emitida:
            secao_disciplina = re.match(
                r"^#{1,6}\s*(.+?)\s*[–—-]\s*quest[õo]es\b",
                s,
                re.IGNORECASE,
            )

            if secao_disciplina:
                linhas_saida.append(
                    f"DISCIPLINA: {secao_disciplina.group(1).strip()}"
                )
                disciplina_emitida = True
                continue

        # Estrutura e metadados do Markdown que nao sao questoes.
        if re.match(r"^#{1,6}\s", s):
            continue

        if re.match(r"^-{3,}\s*$", s):
            continue

        if re.match(r"^\*{0,2}Total:\*{0,2}", s):
            continue

        if re.match(r"^\*Fonte", s):
            continue

        if re.match(r"^\*{0,2}Fontes", s):
            continue

        if re.match(r"^\*{0,2}Classifica", s):
            continue

        if re.match(r"^- ", s):
            continue

        # Linha de gabarito compacta ("1-C, 2-A, ..."): o extrator espera
        # os pares separados por espacos, nao por virgulas.
        if re.fullmatch(
            r"(?:\s*\d{1,4}\s*[-–—:.)]?\s*(?:[A-Ea-e]|anulada|nula)\s*,?\s*)+",
            s,
        ):
            linhas_saida.append(re.sub(r",", " ", s))
            continue

        # Remove a marca [Inedita] e outras marcacoes entre colchetes de ruido.
        s = re.sub(r"\[\s*In[eé]dita\s*\]", "", s, flags=re.IGNORECASE)

        # Remove a marcacao inline de negrito/italico.
        s = s.replace("**", "").replace("__", "")
        s = re.sub(r"\*(.+?)\*", r"\1", s)
        s = re.sub(r"_(.+?)_", r"\1", s)

        if s.strip():
            linhas_saida.append(s)

    return "\n".join(linhas_saida)


def ler_texto_arquivo(caminho):
    """Lê arquivos de texto e de documento, devolvia uma pagina de texto.

    Retorna o texto em uma lista com um unico elemento, no mesmo formato
    esperado por importar_pdf. Formatos que nao sao abertos sao recusados.
    """
    caminho = Path(caminho)
    extensao = caminho.suffix.lower()
    texto = ""

    if extensao in (".txt", ".md", ".markdown"):
        for codificacao in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
            try:
                texto = caminho.read_text(encoding=codificacao)
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ValueError(
                f"Nao foi possivel decodificar o arquivo {caminho.name}."
            )

    elif extensao == ".docx":
        texto = _texto_de_docx(caminho)

    elif extensao == ".odt":
        texto = _texto_de_odt(caminho)

    elif extensao == ".doc":
        raise ValueError(
            "O formato .doc (Word antigo, binario) nao pode ser lido no "
            "importador. Salve o arquivo como .docx, .txt ou .md e tente de novo."
        )

    else:
        raise ValueError(
            f"Formato {extensao or '(sem extensao)'} nao suportado. "
            "Use PDF, .txt, .md, .markdown, .docx ou .odt."
        )

    # Arquivos Markdown (ou texto com marcacao Markdown) sao limpos para
    # o formato de texto puro esperado pelo extrator de questoes.
    if _parece_markdown(texto):
        texto = _preprocessar_markdown(texto)

    if not texto.strip():
        raise ValueError(
            f"O arquivo {caminho.name} nao contem texto extraivel."
        )

    return [texto]



def _extrair_pdf(caminho, paginas=None):
    """Extrai as paginas de texto, a versao simples e as imagens de um PDF.

    Quando `paginas` for uma lista de numeros (1-based), extrai apenas
    essas paginas, o que permite reprocessar paginas que falharam.
    """
    textos = []
    textos_simples = []
    imagens_por_numero = {}

    with pdfplumber.open(caminho) as pdf:
        paginas_alvo = (
            [numero - 1 for numero in paginas]
            if paginas else list(range(len(pdf.pages)))
        )

        for indice in paginas_alvo:
            if indice < 0 or indice >= len(pdf.pages):
                continue

            pagina = pdf.pages[indice]
            # Só relê a página quando ela pode conter uma tabela de gabarito.
            texto_pagina = extrair_texto_pagina(pagina)
            texto_simples = ""

            if "gabarito" in texto_pagina.lower():
                texto_simples = pagina.extract_text() or ""

            textos.append(texto_pagina)
            textos_simples.append(texto_simples)

        try:
            imagens_por_numero = extrair_imagens_questoes(pdf)
        except Exception:
            imagens_por_numero = {}

    return textos, textos_simples, imagens_por_numero


def importar_pdf(caminho, paginas=None, forcar_ocr=False):
    caminho = Path(caminho)

    if not caminho.exists():
        raise FileNotFoundError(f"Arquivo nao encontrado: {caminho}")

    if paginas is not None:
        paginas = [int(numero) for numero in paginas]

    if caminho.suffix.lower() == ".pdf":
        textos, textos_simples, imagens_por_numero = _extrair_pdf(
            caminho, paginas
        )
        textos = remover_paginas_de_instrucoes(textos)

        if forcar_ocr and ocr_disponivel():
            try:
                textos_ocr = extrair_textos_ocr(caminho)
                if textos_ocr and any(t.strip() for t in textos_ocr):
                    textos = textos_ocr
                    textos_simples = textos_ocr
            except Exception:
                pass
    else:
        # Arquivo de texto ou de documento: uma "pagina" com o texto
        # inteiro. Não há imagens nem colunas nesta leitura.
        textos = ler_texto_arquivo(caminho)
        textos_simples = textos
        imagens_por_numero = {}


    # Numeração desenhada com fonte sem mapa Unicode: o texto nativo tem as
    # alternativas corretas, mas o número da questão virou glifo. O OCR só
    # serve para descobrir o primeiro número; o resto segue em sequência.
    marcadores_cid = sum(
        1 for texto in textos for linha in texto.splitlines()
        if RE_LINHA_CID.match(linha.strip())
    )
    inicio_cid = None
    eh_pdf = caminho.suffix.lower() == ".pdf"

    # O OCR de numeração CID só faz sentido em PDF (precisa do pdfplumber).
    # Só corrige se o OCR conseguiu ler o primeiro número: caso contrário
    # a substituição criaria numeração falsa e corromperia a prova.
    if eh_pdf and marcadores_cid >= 3:
        inicio_cid = primeiro_numero_do_ocr(caminho)

        if inicio_cid is not None:
            corrigidos, trocas = substituir_numeracao_cid(
                textos, inicio_cid
            )

            if trocas:
                textos = corrigidos
        else:
            marcadores_cid = 0

    caracteres = sum(len(texto.strip()) for texto in textos)
    total_paginas = max(1, len(textos))
    ocr_usado = False

    if marcadores_cid >= 3 and inicio_cid is not None:
        ocr_usado = True

    if caracteres >= 100:
        questoes, textos_base = extrair_questoes_de_textos(textos)
    else:
        questoes, textos_base = [], []

    legivel = texto_parece_legivel(textos)

    # Último recurso em PDFs de texto cujo layout não é reconhecido:
    # procura questões numeradas e alternativas soltas no texto achatado.
    if not questoes and caracteres >= 100 and legivel:
        questoes, textos_base = extrair_questoes_minimas(textos)

    # PDF digitalizado ou com camada de texto insuficiente/ilegível: tenta
    # o OCR nativo do Windows. A condição por página evita acionar OCR em
    # provas de texto que simplesmente usam um formato ainda não
    # reconhecido, mas a checagem de legibilidade pega digitalizações que
    # trazem uma camada de texto inútil.
    # OCR só se aplica a PDF (arquivos de texto/documento já trazem o texto).
    precisa_ocr = eh_pdf and not questoes and (
        caracteres < 100
        or caracteres / total_paginas < 200
        or not legivel
    )

    if precisa_ocr:
        if ocr_disponivel():
            try:
                textos_ocr = extrair_textos_ocr(caminho)
            except Exception as erro:
                if caracteres < 100:
                    raise ValueError(
                        "Este PDF não possui texto selecionável e o OCR "
                        "automático não conseguiu lê-lo. "
                        f"Detalhe: {erro}"
                    ) from erro

                textos_ocr = []

            if textos_ocr and any(
                texto.strip() for texto in textos_ocr
            ):
                textos = textos_ocr
                textos_simples = textos_ocr
                caracteres = sum(
                    len(texto.strip()) for texto in textos
                )
                ocr_usado = True
                questoes, textos_base = extrair_questoes_de_textos(
                    textos
                )

                if not questoes:
                    questoes, textos_base = extrair_questoes_minimas(
                        textos
                    )
            elif caracteres < 100:
                raise ValueError(
                    "Este PDF não possui texto selecionável e o OCR "
                    "automático não reconheceu texto legível."
                )
        elif caracteres < 100:
            raise ValueError(
                "Este PDF não possui texto selecionável (provavelmente é "
                "uma digitalização) e o OCR automático não está disponível "
                "nesta máquina. Instale o idioma Português (Brasil) no "
                "Windows ou use um PDF com texto."
            )

    identificacao = extrair_identificacao(textos)

    secoes_ignoradas = (
        "conhecimentos", "gerais", "específicos", "especificos"
    )

    for questao in questoes:
        for campo in ("instituicao", "banca"):
            if not questao.get(campo):
                questao[campo] = identificacao[campo]

        if questao.get("ano") is None:
            questao["ano"] = identificacao["ano"]

        secao = (questao.get("secao") or "").strip()
        disciplina_inline = (questao.get("disciplina") or "").strip()
        canonica = disciplina_da_secao(secao)

        # Questões vindas do modo inline (FGV/VUNESP) já trazem a
        # disciplina atribuída por seção; preserva-a em vez de
        # sobrescrevê-la com a disciplina da capa.
        if canonica:
            questao["disciplina"] = canonica
        elif disciplina_inline and not secao:
            questao["disciplina"] = disciplina_inline
        elif secao and not secao.lower().startswith(secoes_ignoradas):
            questao["disciplina"] = secao
        else:
            questao["disciplina"] = (
                identificacao["disciplina"] or disciplina_inline
            )

    referenciados = {
        identificador
        for questao in questoes
        for identificador in questao.get("textos_base", [])
    }

    textos_base = [
        texto for texto in textos_base
        if texto["identificador"] in referenciados
    ]

    # O gabarito costuma ser uma tabela de largura total: a leitura
    # simples da página preserva melhor as linhas da tabela.
    gabarito, anuladas = extrair_gabarito(textos_simples)

    gabarito_detalhado, anuladas_detalhadas = extrair_gabarito(textos)

    for numero, resposta in gabarito_detalhado.items():
        gabarito.setdefault(numero, resposta)

    anuladas |= anuladas_detalhadas

    for questao in questoes:
        # O gabarito impresso junto à questão é mais confiável que a tabela.
        questao["gabarito"] = (
            questao.get("gabarito_inline")
            or gabarito.get(questao["numero"])
        )

        questao.pop("gabarito_inline", None)
        anulada = questao["gabarito"] is None and questao["numero"] in anuladas

        letras = [alternativa["letra"] for alternativa in questao["alternativas"]]
        avisos = []

        if questao.get("tipo") == "certo_errado":
            # Na prova de itens o gabarito vem como C/E: converte para o
            # texto usado pelo aplicativo.
            if questao["gabarito"] in {"C", "Certo"}:
                questao["gabarito"] = "Certo"
            elif questao["gabarito"] in {"E", "Errado"}:
                questao["gabarito"] = "Errado"
            else:
                questao["gabarito"] = None

            if anulada:
                avisos.append("Questao anulada no gabarito oficial")
            elif questao["gabarito"] is None:
                avisos.append("Gabarito nao encontrado")

            questao["avisos"] = avisos
            questao["status"] = (
                "anulada" if anulada
                else ("revisar" if avisos else "conferir")
            )
            continue

        if questao.get("alternativas_em_imagem"):
            avisos.append("Alternativas em imagem: conferir a figura da questão")

        if len(letras) < 4:
            avisos.append("Menos de quatro alternativas reconhecidas")

        if len(letras) != len(set(letras)):
            avisos.append("Alternativas duplicadas")

        if anulada:
            avisos.append("Questao anulada no gabarito oficial")
        elif questao["gabarito"] is None:
            avisos.append("Gabarito nao encontrado")
        elif questao["gabarito"] not in letras:
            avisos.append("Gabarito nao corresponde a uma alternativa")

        questao["avisos"] = avisos
        questao["status"] = (
            "anulada" if anulada else ("revisar" if avisos else "conferir")
        )

    for questao in questoes:
        imagens = imagens_por_numero.get(questao.get("numero"))

        if imagens:
            questao["imagens"] = imagens

    paginas_falhas = [
        {"pagina": indice + 1, "motivo": "sem texto extraido"}
        for indice, texto in enumerate(textos)
        if not str(texto or "").strip()
        or len(str(texto or "").strip()) < 50
    ]

    return {
        "arquivo": caminho.name,
        "total_paginas": len(textos),
        "total_questoes": len(questoes),
        "total_gabaritos": sum(
            1 for questao in questoes if questao["gabarito"]
        ),
        "identificacao": identificacao,
        "ocr": ocr_usado,
        "total_textos_base": len(textos_base),
        "textos_base": textos_base,
        "questoes": questoes,
        "paginas_falhas": paginas_falhas,
        "paginas_processadas": list(range(1, len(textos) + 1))
    }


def main():
    parser = argparse.ArgumentParser(
        description="Importador de questoes em PDF"
    )

    parser.add_argument("pdf", help="Caminho do arquivo PDF")
    parser.add_argument(
        "-o",
        "--saida",
        default="importacao.json",
        help="Nome do arquivo JSON de saida"
    )

    parser.add_argument(
        "--paginas",
        default=None,
        help="Lista de paginas (1-based) separadas por virgula, para reprocessar"
    )

    parser.add_argument(
        "--forcar-ocr",
        action="store_true",
        help="Forca OCR em todas as paginas"
    )

    args = parser.parse_args()

    paginas = None
    if args.paginas:
        paginas = [int(p.strip()) for p in args.paginas.split(",") if p.strip()]

    try:
        resultado = importar_pdf(
            args.pdf,
            paginas=paginas,
            forcar_ocr=args.forcar_ocr
        )
    except Exception as erro:
        print(json.dumps({"erro": str(erro)}, ensure_ascii=False))
        raise SystemExit(1)

    saida = Path(args.saida)

    saida.write_text(
        json.dumps(resultado, ensure_ascii=False, indent=2),
        encoding="utf-8"
    )

    print("Importacao concluida.")
    print("Questoes:", resultado["total_questoes"])
    print("Gabaritos:", resultado["total_gabaritos"])
    print("Arquivo gerado:", saida.resolve())


if __name__ == "__main__":
    main()
