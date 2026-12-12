
import hashlib
import json
import re
from pathlib import Path


PASTA_IMPORTADOR = Path(__file__).resolve().parent
PASTA_PROJETO = PASTA_IMPORTADOR.parent

ARQUIVO_LEGADO = PASTA_IMPORTADOR / "questoes_ifrn_2025.json"
ARQUIVO_GABARITO = PASTA_IMPORTADOR / "gabarito_ifrn_2025.json"

ARQUIVO_PDF = (
    PASTA_PROJETO
    / "provas_baixadas"
    / "federais"
    / "funcern-2025-if-rn-professor-ebtt-area-lingua-portuguesa-e-literatura-brasileira-prova.pdf"
)

ARQUIVO_SAIDA = (
    PASTA_IMPORTADOR / "questoes_ifrn_2025_universal.json"
)


def carregar_json(caminho):
    with caminho.open("r", encoding="utf-8") as arquivo:
        return json.load(arquivo)


def calcular_sha256(caminho):
    sha256 = hashlib.sha256()

    with caminho.open("rb") as arquivo:
        for bloco in iter(lambda: arquivo.read(1024 * 1024), b""):
            sha256.update(bloco)

    return sha256.hexdigest()


def localizar_pagina(numero, paginas):
    """
    Localiza a página em que aparece o marcador inicial
    de uma questão objetiva.
    """

    padrao = re.compile(
        rf"(?m)^\s*0?{re.escape(str(numero))}\.\s+"
    )

    for pagina in paginas:
        texto = pagina.get("texto", "")

        if padrao.search(texto):
            return pagina["pagina"]

    return None


def carregar_gabaritos():
    dados = carregar_json(ARQUIVO_GABARITO)

    gabaritos = {}

    for item in dados["secoes"]["legislacao"]:
        numero = int(item["questao"])

        gabaritos[numero] = {
            "gabarito": item.get("gabarito"),
            "status": item.get("status", "valida")
        }

    for item in dados["secoes"]["conhecimentos_especificos"]:
        numero = int(item["numero_oficial"])

        gabaritos[numero] = {
            "gabarito": item.get("gabarito"),
            "status": item.get("status", "valida")
        }

    return dados, gabaritos


def normalizar_textos_base(textos):
    resultado = []

    for indice, texto in enumerate(textos, start=1):
        resultado.append({
            "identificador": f"TEXTO_{indice}",
            "titulo": f"Texto-base {indice}",
            "conteudo": texto["conteudo"],
            "pagina_inicio": texto["pagina_inicio"],
            "pagina_fim": texto["pagina_fim"]
        })

    return resultado


def obter_textos_associados(numero):
    if 6 <= numero <= 25:
        return ["TEXTO_1"]

    if numero in (28, 29):
        return ["TEXTO_2"]

    return []


def converter_questoes_objetivas(dados_legados, gabaritos):
    resultado = []

    for questao in dados_legados["questoes"]:
        numero = int(questao["numero"])

        registro_gabarito = gabaritos.get(numero)

        if registro_gabarito is None:
            gabarito = None
            status = "sem_gabarito"
            observacoes = [
                "Gabarito não localizado no arquivo oficial."
            ]
        else:
            gabarito = registro_gabarito["gabarito"]
            status = registro_gabarito["status"]
            observacoes = []

        if status == "anulada":
            gabarito = None
            observacoes.append(
                "Questão anulada conforme gabarito oficial definitivo."
            )

        elif status == "sem_gabarito":
            gabarito = None

        enunciado = questao.get("enunciado", "").strip()

        enunciado = re.sub(
            r"^\s*\d{1,2}\.\s*",
            "",
            enunciado,
            count=1
        )

        if 1 <= numero <= 5:
            secao = "Legislação do Serviço Público Federal"
            disciplina = "Legislação do Serviço Público Federal"
        else:
            secao = "Conhecimentos Específicos"
            disciplina = "Língua Portuguesa e Literatura Brasileira"

        pagina = localizar_pagina(
            numero,
            dados_legados["paginas_originais"]
        )

        if pagina is None:
            avisos = [
                "Página de origem não identificada automaticamente."
            ]
            pagina_inicio = None
            pagina_fim = None
        else:
            avisos = []
            pagina_inicio = pagina
            pagina_fim = pagina

        resultado.append({
            "numero_original": str(numero),
            "secao": secao,
            "disciplina": disciplina,
            "assunto": None,
            "tipo": "multipla_escolha",
            "enunciado": enunciado,
            "alternativas": questao.get("alternativas", []),
            "gabarito": gabarito,
            "status": status,
            "pagina_inicio": pagina_inicio,
	    "pagina_fim": None,
            "textos_base": obter_textos_associados(numero),
            "detalhes_discursivos": None,
            "revisao": {
                "status": "pendente",
                "revisada": False,
                "observacoes": observacoes
            },
            "avisos": avisos
        })

    return resultado


def converter_questao_discursiva(dados_legados):
    discursiva = dados_legados.get("questao_discursiva")
    if discursiva:
    discursiva = discursiva.copy()

    discursiva["criterios_nota_zero"] = re.sub(
        r"\nLÍNGUA PORTUGUESA E LITERATURA BRASILEIRA\s*\n16\s*$",
        "",
        discursiva.get("criterios_nota_zero", "")
    ).strip()

    if not discursiva:
        return None

    proposta = discursiva.get("proposta", "").strip()

    return {
        "numero_original": "Discursiva",
        "secao": "Prova discursiva",
        "disciplina": "Língua Portuguesa e Literatura Brasileira",
        "assunto": None,
        "tipo": "discursiva",
        "enunciado": proposta,
        "alternativas": [],
        "gabarito": None,
        "status": "valida",
        "pagina_inicio": discursiva.get("pagina"),
        "pagina_fim": discursiva.get("pagina"),
        "textos_base": [],
        "detalhes_discursivos": {
            "proposta": proposta,
            "excerto_motivador": discursiva.get(
                "excerto_motivador", ""
            ),
            "orientacoes": discursiva.get("orientacoes", ""),
            "criterios": discursiva.get(
                "criterios_nota_zero", ""
            )
        },
        "revisao": {
            "status": "pendente",
            "revisada": False,
            "observacoes": []
        },
        "avisos": []
    }


def construir_modelo_universal():
    dados_legados = carregar_json(ARQUIVO_LEGADO)

    dados_gabarito, gabaritos = carregar_gabaritos()

    if not ARQUIVO_PDF.exists():
        raise FileNotFoundError(
            f"PDF original não encontrado: {ARQUIVO_PDF}"
        )

    if len(dados_legados.get("questoes", [])) != 30:
        raise ValueError(
            "A extração não contém as 30 questões objetivas esperadas."
        )

    questoes = converter_questoes_objetivas(
        dados_legados,
        gabaritos
    )

    questao_discursiva = converter_questao_discursiva(
        dados_legados
    )

    if questao_discursiva:
        questoes.append(questao_discursiva)

    textos_base = normalizar_textos_base(
        dados_legados.get("textos_base", [])
    )

    caminho_relativo = ARQUIVO_PDF.relative_to(
        PASTA_PROJETO
    ).as_posix()

    modelo = {
        "versao": "1.0",

        "prova": {
            "instituicao": dados_gabarito["instituicao"],
            "banca": dados_gabarito["banca"],
            "edital": "Edital nº 01/2025 – REITORIA/IFRN",
            "cargo": dados_gabarito["cargo"],
            "esfera": "federal",
            "estado": None,
            "municipio": None,
            "ano": 2025,
            "data_prova": "2025-07-20",
            "caderno": dados_gabarito["caderno"]
        },

        "arquivos": [
            {
                "nome": ARQUIVO_PDF.name,
                "caminho": caminho_relativo,
                "hash": calcular_sha256(ARQUIVO_PDF),
                "tipo": "prova"
            }
        ],

        "textos_base": textos_base,

        "questoes": questoes,

        "diagnostico": {
            "total_paginas": dados_legados["total_paginas"],
            "questoes_detectadas": len(questoes),
            "questoes_objetivas": len(
                dados_legados["questoes"]
            ),
            "questoes_discursivas": (
                1 if questao_discursiva else 0
            ),
            "gabaritos_identificados": len(gabaritos),
            "textos_base_identificados": len(textos_base),
            "pendencias": [
                "Todas as questões aguardam revisão humana.",
                "Conferir os enunciados e as alternativas extraídos.",
                "Conferir a paginação e as associações dos textos-base."
            ],
            "revisao_concluida": False
        }
    }

    return modelo


def executar():
    modelo = construir_modelo_universal()

    with ARQUIVO_SAIDA.open(
        "w",
        encoding="utf-8"
    ) as arquivo:
        json.dump(
            modelo,
            arquivo,
            ensure_ascii=False,
            indent=2
        )

    print("ADAPTAÇÃO CONCLUÍDA")
    print(f"Arquivo: {ARQUIVO_SAIDA}")
    print(f"Páginas: {modelo['diagnostico']['total_paginas']}")
    print(
        "Questões objetivas:",
        modelo["diagnostico"]["questoes_objetivas"]
    )
    print(
        "Questões discursivas:",
        modelo["diagnostico"]["questoes_discursivas"]
    )
    print(
        "Textos-base:",
        modelo["diagnostico"]["textos_base_identificados"]
    )
    print(
        "Total de questões:",
        modelo["diagnostico"]["questoes_detectadas"]
    )
    print("Revisão concluída:", modelo["diagnostico"]["revisao_concluida"])


if __name__ == "__main__":
    executar()
