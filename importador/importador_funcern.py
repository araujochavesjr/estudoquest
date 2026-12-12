import json
import re
import pdfplumber

from pathlib import Path


# ==================================================
# CONFIGURAÇÕES
# ==================================================

PASTA_IMPORTADOR = Path(__file__).resolve().parent
PASTA_PROJETO = PASTA_IMPORTADOR.parent

ARQUIVO_PDF = (
    PASTA_PROJETO
    / "provas_baixadas"
    / "federais"
    / "funcern-2025-if-rn-professor-ebtt-area-lingua-portuguesa-e-literatura-brasileira-prova.pdf"
)

ARQUIVO_GABARITO = PASTA_IMPORTADOR / "gabarito_ifrn_2025.json"

ARQUIVO_SAIDA = PASTA_IMPORTADOR / "questoes_ifrn_2025.json"

# ==================================================
# EXTRAÇÃO DO PDF
# ==================================================

def extrair_paginas():
    if not ARQUIVO_PDF.exists():
        raise FileNotFoundError(
            f"Arquivo PDF não encontrado: {ARQUIVO_PDF}"
        )

    paginas = []

    with pdfplumber.open(ARQUIVO_PDF) as pdf:
        for numero, pagina in enumerate(pdf.pages, start=1):
            texto = pagina.extract_text() or ""

            paginas.append({
                "pagina": numero,
                "texto": texto
            })

    return paginas

    # ==================================================
# IDENTIFICAÇÃO DAS QUESTÕES
# ==================================================

def identificar_questoes(paginas):
    paginas_limpas = []

    for pagina in paginas:
        texto = pagina["texto"]

        # Remove cabeçalhos do concurso.
        texto = re.sub(
            r"(?m)^CONCURSO PÚBLICO – PROFESSOR DE ENSINO BÁSICO, TÉCNICO E TECNOLÓGICO – EBTT\s*$",
            "",
            texto
        )

        texto = re.sub(
            r"(?m)^EDITAL Nº 01/2025 – REITORIA/IFRN FUNCERN\s*$",
            "",
            texto
        )

        # Remove títulos das seções da prova.
        texto = re.sub(
            r"(?m)^PROVA DE (?:LEGISLAÇÃO|CONHECIMENTOS ESPECÍFICOS) – QUESTÕES DE MÚLTIPLA ESCOLHA\s*$",
            "",
            texto
        )

        # Remove rodapés e números das páginas.
        texto = re.sub(
            r"(?m)^LÍNGUA PORTUGUESA E LITERATURA BRASILEIRA\s*\n\d+\s*$",
            "",
            texto
        )

        paginas_limpas.append(texto)

    texto_completo = "\n".join(paginas_limpas)

    # Remove o Texto 1 e sua referência bibliográfica.
    inicio_texto_1 = re.search(
        r"(?m)^TEXTO 1\s*$",
        texto_completo
    )

    inicio_questao_6 = re.search(
        r"(?m)^06\.\s+",
        texto_completo
    )

    if inicio_texto_1 and inicio_questao_6:
        texto_completo = (
            texto_completo[:inicio_texto_1.start()]
            + "\n"
            + texto_completo[inicio_questao_6.start():]
        )

    # Remove o Texto 2.
    inicio_texto_2 = re.search(
        r"(?m)^TEXTO 2\s*$",
        texto_completo
    )

    inicio_questao_28 = re.search(
        r"(?m)^28\.\s+",
        texto_completo
    )

    if inicio_texto_2 and inicio_questao_28:
        texto_completo = (
            texto_completo[:inicio_texto_2.start()]
            + "\n"
            + texto_completo[inicio_questao_28.start():]
        )

        # Remove o aviso de introdução do Texto 2.
    texto_completo = re.sub(
        r"(?m)^O TEXTO A SEGUIR SERVIRÁ DE BASE PARA AS QUESTÕES 28 E 29\.\s*$",
        "",
        texto_completo
    )

    # Remove a prova discursiva e a folha de rascunho
    # do conteúdo das questões objetivas.
    inicio_discursiva = re.search(
        r"(?m)^PROVA DISCURSIVA",
        texto_completo
    )

    if inicio_discursiva:
        texto_completo = texto_completo[:inicio_discursiva.start()]

    padrao = re.compile(
        r"(?m)^\s*(\d{1,2})\.\s+"
    )

    marcadores = list(padrao.finditer(texto_completo))

    questoes = []

    for indice, marcador in enumerate(marcadores):
        inicio = marcador.start()

        if indice + 1 < len(marcadores):
            fim = marcadores[indice + 1].start()
        else:
            fim = len(texto_completo)

        numero = int(marcador.group(1))
        conteudo = texto_completo[inicio:fim].strip()

        questoes.append({
            "numero": numero,
            "conteudo": conteudo
        })

    return questoes

    # ==================================================
# IDENTIFICAÇÃO DAS ALTERNATIVAS
# ==================================================

def identificar_alternativas(questoes):
    padrao = re.compile(
        r"(?m)^\s*([A-D])\)\s+"
    )

    for questao in questoes:
        conteudo = questao["conteudo"]
        marcadores = list(padrao.finditer(conteudo))

        alternativas = []

        if marcadores:
            questao["enunciado"] = conteudo[
                :marcadores[0].start()
            ].strip()

        for indice, marcador in enumerate(marcadores):
            inicio = marcador.end()

            if indice + 1 < len(marcadores):
                fim = marcadores[indice + 1].start()
            else:
                fim = len(conteudo)

            alternativas.append({
                "letra": marcador.group(1),
                "texto": conteudo[inicio:fim].strip()
            })

        questao["alternativas"] = alternativas

    return questoes

# ==================================================
# LEITURA DO GABARITO OFICIAL
# ==================================================

def carregar_gabarito():
    if not ARQUIVO_GABARITO.exists():
        raise FileNotFoundError(
            f"Gabarito não encontrado: {ARQUIVO_GABARITO}"
        )

    with open(ARQUIVO_GABARITO, "r", encoding="utf-8") as arquivo:
        dados = json.load(arquivo)

    secoes = dados["secoes"]
    gabarito = {}

    for questao in secoes["legislacao"]:
        numero = questao["questao"]

        gabarito[numero] = {
            "resposta": questao["gabarito"],
            "status": questao["status"]
        }

    for questao in secoes["conhecimentos_especificos"]:
        numero = questao["numero_oficial"]

        gabarito[numero] = {
            "resposta": questao["gabarito"],
            "status": questao.get("status", "valida")
        }

    return gabarito

    # ==================================================
# ASSOCIAÇÃO DO GABARITO
# ==================================================

def associar_gabarito(questoes, gabarito):
    for questao in questoes:
        numero = questao["numero"]

        resposta = gabarito.get(numero)

        if resposta is None:
            questao["gabarito"] = None
            questao["status"] = "sem_gabarito"
        else:
            questao["gabarito"] = resposta["resposta"]
            questao["status"] = resposta["status"]

    return questoes

    # ==================================================
# PRESERVAÇÃO DO TEXTO ANTERIOR À PRIMEIRA QUESTÃO
# ==================================================

def extrair_texto_previo(paginas):
    texto_completo = "\n".join(
        pagina["texto"] for pagina in paginas
    )

    padrao = re.compile(r"(?m)^\s*(\d{1,2})\.\s+")

    primeiro_marcador = padrao.search(texto_completo)

    if primeiro_marcador is None:
        return texto_completo.strip()

    return texto_completo[:primeiro_marcador.start()].strip()

def identificar_questao_discursiva(paginas):
    texto = paginas[16]["texto"]

    marcadores = {
        "inicio_excerto": "Leia o excerto a seguir.",
        "inicio_proposta": "PROPOSTA DE PRODUÇÃO TEXTUAL",
        "inicio_orientacoes": "ORIENTAÇÕES ÀS PESSOAS CANDIDATAS",
        "inicio_atencao": "ATENÇÃO!"
    }

    posicoes = {
        nome: texto.find(marcador)
        for nome, marcador in marcadores.items()
    }

    if any(posicao == -1 for posicao in posicoes.values()):
        raise ValueError(
            "Não foi possível identificar todas as seções "
            "da questão discursiva."
        )

    return {
        "pagina": 17,
        "tipo": "discursiva",
        "excerto_motivador": texto[
            posicoes["inicio_excerto"] + len(marcadores["inicio_excerto"]):
            posicoes["inicio_proposta"]
        ].strip(),
        "proposta": texto[
            posicoes["inicio_proposta"] + len(marcadores["inicio_proposta"]):
            posicoes["inicio_orientacoes"]
        ].strip(),
        "orientacoes": texto[
            posicoes["inicio_orientacoes"] + len(marcadores["inicio_orientacoes"]):
            posicoes["inicio_atencao"]
        ].strip(),
        "criterios_nota_zero": texto[
            posicoes["inicio_atencao"] + len(marcadores["inicio_atencao"]):
        ].strip()
    }
    # ==================================================
# GERAÇÃO DO JSON PRELIMINAR
# ==================================================

def executar():
    paginas = extrair_paginas()

    questoes = identificar_questoes(paginas)
    questoes = identificar_alternativas(questoes)

    gabarito = carregar_gabarito()
    questoes = associar_gabarito(questoes, gabarito)

    questao_discursiva = identificar_questao_discursiva(paginas)
    
    dados = {
        "prova": "IFRN 2025 - FUNCERN - EBTT P15",
        "questao_discursiva": questao_discursiva,
        "total_paginas": len(paginas),
        "texto_previo": extrair_texto_previo(paginas),
        "textos_base": identificar_textos_base(paginas),
        "paginas_originais": paginas,
        "questoes": questoes
    }

    with open(ARQUIVO_SAIDA, "w", encoding="utf-8") as arquivo:
        json.dump(
            dados,
            arquivo,
            ensure_ascii=False,
            indent=4
        )

    print("Extração concluída.")
    print(f"Páginas preservadas: {len(paginas)}")
    print(f"Questões identificadas: {len(questoes)}")
    print(
        "Alternativas identificadas:",
        sum(len(q["alternativas"]) for q in questoes)
    )
    print(f"JSON gerado: {ARQUIVO_SAIDA}")




# ==================================================
# IDENTIFICAÇÃO DOS TEXTOS-BASE
# ==================================================

def identificar_textos_base(paginas):
    textos = []

    # Texto 1: páginas 3 e 4
    texto_1 = "\n".join(
        paginas[numero - 1]["texto"]
        for numero in (3, 4)
    )

    inicio_1 = re.search(
        r"(?m)^TEXTO 1\s*$",
        texto_1
    )

    fim_1 = re.search(
        r"(?m)^06\.\s+",
        texto_1
    )

    if inicio_1 and fim_1:
        conteudo_1 = texto_1[
            inicio_1.end():fim_1.start()
        ].strip()

        textos.append({
            "identificador": "TEXTO 1",
            "pagina_inicio": 3,
            "pagina_fim": 4,
            "questoes_associadas": list(range(6, 26)),
            "conteudo": conteudo_1
        })

    # Texto 2: página 15
    texto_2 = paginas[14]["texto"]

    inicio_2 = re.search(
        r"(?m)^TEXTO 2\s*$",
        texto_2
    )

    if inicio_2:
        conteudo_2 = texto_2[inicio_2.end():].strip()

        # Remove o rodapé editorial da página.
        conteudo_2 = re.sub(
            r"\nLÍNGUA PORTUGUESA E LITERATURA BRASILEIRA\s*\n14\s*$",
            "",
            conteudo_2
        ).strip()

        textos.append({
            "identificador": "TEXTO 2",
            "pagina_inicio": 15,
            "pagina_fim": 15,
            "questoes_associadas": [28, 29],
            "conteudo": conteudo_2
        })

        return textos


if __name__ == "__main__":
    executar()