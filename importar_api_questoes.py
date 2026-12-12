"""Importa questoes da API das Questoes (apidasquestoes.com.br) para o banco
do app.

Fluxo:
  1. le a chave do ambiente (API_DAS_QUESTOES_KEY) ou de --chave;
  2. monta os filtros por id (banca, materia, ano, cargo, nivel);
  3. pagina GET /api/v1/questoes e guarda cada pagina em disco;
  4. busca o gabarito de cada questao em /api/v1/questoes/{id}/gabarito;
  5. grava em questoes/alternativas/provas/textos_base, sem duplicar.

uso:
  .venv/Scripts/python.exe importar_api_questoes.py --bancas
  .venv/Scripts/python.exe importar_api_questoes.py --banca Cebraspe \
      --materia "Lingua Portuguesa" --ano 2023 --limite 50 --simular
  .venv/Scripts/python.exe importar_api_questoes.py --banca FGV --ano 2024

A listagem nao traz o gabarito. Cada chamada de gabarito conta uma questao
na cota do plano; use --sem-gabarito para nao gastar a cota. As respostas
ficam em cache local, conforme a licenca (cache de ate 30 dias).
"""

import argparse
import html
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path

import requests

BASE = "https://api.apidasquestoes.com.br/api/v1"
BANCO = os.path.join(
    os.environ.get("APPDATA", ""), "bancoquestoes", "database", "questoes.db"
)
PASTA_CACHE = Path(__file__).resolve().parent / "_coleta" / "api_questoes"
LETRAS = "ABCDE"
INTERVALO = 0.6          # segundos entre chamadas; 100 por minuto, abaixo do teto de 120
ESPERA_MAXIMA = 120      # teto de uma pausa por 429
TAMANHO_PAGINA = 25      # teto do servidor


# ------------------------------------------------------
# TEXTO
# ------------------------------------------------------

class _HtmlParaTexto(HTMLParser):
    """Converte o HTML da API em texto simples, com quebras de linha."""

    BLOCO = {"p", "blockquote", "div", "li"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.partes = []

    def handle_starttag(self, tag, attrs):
        if tag == "br":
            self.partes.append("\n")
        elif tag in self.BLOCO:
            self.partes.append("\n")

    def handle_endtag(self, tag):
        if tag in self.BLOCO:
            self.partes.append("\n")

    def handle_data(self, data):
        self.partes.append(data)


IMG_SRC = re.compile(r"""<img[^>]*?src\s*=\s*["']([^"']+)["']""", re.I)


def imagens_do_html(valor):
    """Lista as figuras que aparecem no HTML, em ordem."""
    if not valor:
        return []
    return IMG_SRC.findall(str(valor))


def html_para_texto(valor):
    if not valor:
        return ""
    conversor = _HtmlParaTexto()
    conversor.feed(valor)
    conversor.close()
    texto = html.unescape("".join(conversor.partes))
    linhas = [" ".join(linha.split()) for linha in texto.splitlines()]
    resultado = "\n".join(linhas)
    return re.sub(r"\n{2,}", "\n", resultado).strip()


def normalizar(texto):
    return " ".join(str(texto or "").split()).strip().lower()


# ------------------------------------------------------
# API
# ------------------------------------------------------

def detalhes_do_429(resposta):
    """Mostra o motivo e os cabecalhos que explicam o 429."""
    partes = []
    try:
        corpo = resposta.json()
        if isinstance(corpo, dict):
            motivo = corpo.get("message") or corpo.get("error") or corpo.get("detail")
            if motivo:
                partes.append(str(motivo))
    except ValueError:
        if resposta.text:
            partes.append(resposta.text[:200])

    for nome in (
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
        "X-Plano",
        "X-Quota-Questoes-Restantes",
    ):
        valor = resposta.headers.get(nome)
        if valor:
            partes.append(f"{nome}={valor}")
    return " | ".join(partes)


def espera_do_429(resposta):
    """Le o Retry-After e devolve uma pausa em segundos, sem exagero."""
    bruto = (resposta.headers.get("Retry-After") or "").strip()

    if bruto.isdigit():
        valor = int(bruto)
        if valor > 600:   # servidor mandou milissegundos
            valor = round(valor / 1000)
        return max(1, min(valor, ESPERA_MAXIMA))

    try:
        quando = parsedate_to_datetime(bruto)
        if quando.tzinfo is None:
            quando = quando.replace(tzinfo=timezone.utc)
        return max(1, min(int(quando.timestamp() - time.time()), ESPERA_MAXIMA))
    except (TypeError, ValueError):
        return 5


class Cliente:
    def __init__(self, chave, intervalo=INTERVALO):
        self.chave = chave
        self.intervalo = intervalo
        self.sessao = requests.Session()
        self.sessao.headers.update({
            "x-api-key": chave,
            "User-Agent": "BancoQuestoes/1.0 (importador de questoes)",
        })
        self.ultimo_limitado = 0
        self.cota_restante = None

    def get(self, caminho, params=None):
        """GET com pausa, retry e leitura dos cabecalhos de cota."""
        url = BASE + caminho
        for tentativa in range(6):
            time.sleep(self.intervalo)
            resposta = self.sessao.get(url, params=params, timeout=45)

            restante = resposta.headers.get("X-Quota-Questoes-Restantes")
            if restante is not None:
                self.cota_restante = restante

            if resposta.status_code == 200:
                return resposta.json()

            if resposta.status_code == 404:
                return None

            if resposta.status_code == 429:
                motivo = detalhes_do_429(resposta)
                if "teste gr" in motivo.lower() or "meia-noite" in motivo.lower():
                    raise SystemExit(
                        "A cota diaria do teste gratis acabou (500 questoes por dia).\n"
                        f"Resposta da API: {motivo}\n"
                        "O que ja foi importado esta gravado. Rode o mesmo comando "
                        "depois da meia-noite de Brasilia para continuar de onde parou."
                    )
                espera = espera_do_429(resposta)
                print(
                    f"  limite atingido; esperando {espera}s "
                    f"(tentativa {tentativa + 1} de 6) {motivo}",
                    flush=True,
                )
                time.sleep(espera)
                continue

            if resposta.status_code in (401, 402, 403):
                raise SystemExit(self._erro(resposta))

            if resposta.status_code >= 500 and tentativa < 3:
                time.sleep(2 * (tentativa + 1))
                continue

            raise SystemExit(self._erro(resposta))

        raise SystemExit(
            "A API nao respondeu depois de 6 tentativas.\n"
            "Se o motivo for o limite de chamadas, rode o mesmo comando de novo em "
            "alguns minutos: o que ja foi importado fica gravado e e pulado como duplicado."
        )

    def _mascara(self):
        """Mostra so o comeco e o tamanho da chave enviada."""
        chave = self.chave
        if len(chave) <= 8:
            return f"{len(chave)} caracteres"
        return f"{chave[:4]}...{chave[-2:]} ({len(chave)} caracteres)"

    def _erro(self, resposta):
        try:
            mensagem = resposta.json().get("message") or resposta.text
        except ValueError:
            mensagem = resposta.text
        dicas = {
            401: "chave ausente ou invalida",
            402: "cadastro incompleto: confirme o e-mail ou inicie o teste",
            403: "conta inativa ou dominio nao cadastrado no painel",
        }
        base = dicas.get(resposta.status_code, "erro na API")
        texto = f"HTTP {resposta.status_code} ({base}): {mensagem}"
        if resposta.status_code == 401:
            texto += (
                f"\nChave enviada: {self._mascara()}."
                "\nConfira se o valor copiado nao tem aspas, espacos ou quebra de linha."
                " A chave deve aparecer inteira, sem cortes, e ser do painel de apidasquestoes.com.br."
            )
        return texto


def sem_acento(texto):
    """Tira os acentos, para comparar nomes digitados sem acento."""
    decomposto = unicodedata.normalize("NFD", str(texto or ""))
    return "".join(
        letra for letra in decomposto if unicodedata.category(letra) != "Mn"
    )


def referencia_por_nome(itens, procurado):
    """Acha o id de uma banca/materia/orgao pelo nome ou sigla."""
    alvo = normalizar(sem_acento(procurado))

    exatos = [
        item for item in itens
        if alvo in (normalizar(sem_acento(item.get("label"))),
                    normalizar(sem_acento(item.get("sigla"))))
    ]
    if len(exatos) == 1:
        return exatos[0]

    parciais = [
        item for item in itens
        if alvo in normalizar(sem_acento(item.get("label")))
        or alvo in normalizar(sem_acento(item.get("sigla")))
    ]
    if len(parciais) == 1:
        return parciais[0]

    if not parciais:
        raise SystemExit(f'Nada encontrado para "{procurado}".')

    nomes = ", ".join(item.get("label") or "?" for item in parciais[:10])
    raise SystemExit(
        f'"{procurado}" combina com {len(parciais)} itens: {nomes}.'
        " Use um nome mais exato."
    )


# ------------------------------------------------------
# BANCO
# ------------------------------------------------------

def preparar_banco(caminho):
    if not os.path.exists(caminho):
        raise SystemExit(
            f"Banco nao encontrado: {caminho}\n"
            "Abra o app uma vez para criar o banco, ou use --db."
        )
    conexao = sqlite3.connect(caminho, timeout=15)
    colunas = {linha[1] for linha in conexao.execute("PRAGMA table_info(questoes)")}
    if not {"enunciado", "disciplina", "gabarito"} <= colunas:
        raise SystemExit("O banco nao tem a tabela questoes esperada.")
    return conexao


def obter_prova(cur, dados):
    achada = cur.execute(
        "SELECT id FROM provas WHERE instituicao = ? AND banca = ?"
        " AND ano = ? AND IFNULL(cargo, '') = IFNULL(?, '')",
        (dados["instituicao"], dados["banca"], dados["ano"], dados["cargo"]),
    ).fetchone()
    if achada:
        return achada[0]

    cur.execute(
        "INSERT INTO provas (instituicao, banca, ano, cargo, caderno)"
        " VALUES (?, ?, ?, ?, ?)",
        (
            dados["instituicao"], dados["banca"], dados["ano"],
            dados["cargo"], dados["caderno"],
        ),
    )
    return cur.lastrowid


def assinatura_alternativas(textos):
    return "\x1f".join(normalizar(texto) for texto in textos)


def indice_existentes(cur):
    indice = {}
    for questao_id, enunciado in cur.execute(
        "SELECT id, enunciado FROM questoes"
    ):
        indice.setdefault(normalizar(enunciado), []).append(questao_id)
    return indice


def alternativas_do_banco(cur, questao_id):
    return [
        linha[0] for linha in cur.execute(
            "SELECT texto FROM alternativas WHERE questao_id = ? ORDER BY letra",
            (questao_id,),
        )
    ]


# ------------------------------------------------------
# CONVERSAO DA QUESTAO
# ------------------------------------------------------

def nome_de(entidade):
    """Aceita {"nome": ...} da v1 e {"label": ...} das listas de referencia."""
    entidade = entidade or {}
    return (
        entidade.get("nome")
        or entidade.get("label")
        or entidade.get("name")
        or ""
    )


def converter_questao(item, gabarito_api):
    """Transforma o JSON da API no formato do banco.

    Devolve (dados, motivo). Se motivo nao for None, a questao e descartada.
    """
    enunciado = html_para_texto(item.get("enunciado"))
    if not enunciado:
        return None, "sem enunciado"

    materia = nome_de(item.get("materia")) or "Geral"
    topico = nome_de(item.get("topico"))
    banca = nome_de(item.get("banca"))
    instituicao = nome_de(item.get("instituicao"))
    ano = item.get("ano")

    certo_errado = bool(item.get("certoOuErrado"))
    anulada = bool(item.get("anulada"))

    direto = item.get("resposta")          # chaves antigas recebem aqui
    resposta = (gabarito_api or {}).get("resposta") or direto
    anulada = anulada or bool((gabarito_api or {}).get("anulada"))

    tipo = "certo_errado" if certo_errado else "multipla_escolha"
    alternativas = []
    gabarito = None

    if certo_errado:
        if resposta and not anulada:
            valor = normalizar(resposta)
            if valor in ("certo", "errado"):
                gabarito = valor.capitalize()
    else:
        for opcao in item.get("options") or []:
            letra = str(opcao.get("key") or "").strip().upper()
            texto = html_para_texto(opcao.get("text"))
            if letra in LETRAS and texto:
                alternativas.append({"letra": letra, "texto": texto})

        letras = {alternativa["letra"] for alternativa in alternativas}
        if len(alternativas) not in (4, 5) or letras != set(LETRAS[:len(alternativas)]):
            return None, f"{len(alternativas)} alternativas validas"

        if resposta and not anulada:
            candidato = str(resposta).strip().upper()[:1]
            if candidato in letras:
                gabarito = candidato

    if anulada:
        status = "anulada"
        gabarito = "Anulada"
    elif gabarito is None:
        status = "sem_gabarito"
    else:
        status = "valida"

    texto_base = item.get("textoBase") or {}
    if texto_base and not html_para_texto(texto_base.get("texto")):
        texto_base = {}

    figuras = []
    for html_bruto in [item.get("enunciado")] + [
        opcao.get("text") for opcao in item.get("options") or []
    ]:
        figuras.extend(imagens_do_html(html_bruto))
    figuras.extend(imagens_do_html(texto_base.get("texto")))
    if item.get("imagemUrl"):
        figuras.append(item["imagemUrl"])
    figuras = list(dict.fromkeys(figuras))

    dados = {
        "disciplina": materia,
        "assunto": topico,
        "enunciado": enunciado,
        "alternativas": alternativas,
        "gabarito": gabarito,
        "tipo": tipo,
        "status": status,
        "banca": banca,
        "instituicao": instituicao,
        "ano": ano,
        "cargo": item.get("cargo") or "",
        "numero_original": item.get("externalId") or str(item.get("id") or ""),
        "caderno": item.get("nomeProva") or "",
        "imagens": figuras,
        "texto_base": texto_base,
        "id_api": item.get("id"),
    }
    return dados, None


# ------------------------------------------------------
# GABARITO
# ------------------------------------------------------

def carregar_cache_gabaritos():
    arquivo = PASTA_CACHE / "gabaritos.json"
    if arquivo.exists():
        try:
            return json.loads(arquivo.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
    return {}


def salvar_cache_gabaritos(cache):
    PASTA_CACHE.mkdir(parents=True, exist_ok=True)
    arquivo = PASTA_CACHE / "gabaritos.json"
    texto = json.dumps(cache, ensure_ascii=False, indent=0)
    arquivo.write_text(texto, encoding="utf-8")


def buscar_gabarito(cliente, cache, id_api, simular):
    chave = str(id_api)
    if chave in cache:
        return cache[chave]
    if simular:
        return None
    dados = cliente.get(f"/questoes/{id_api}/gabarito")
    if dados is None:
        dados = {"resposta": None, "anulada": False, "ausente": True}
    cache[chave] = dados
    return dados


# ------------------------------------------------------
# IMPRESSAO
# ------------------------------------------------------

def imprimir_bancas(itens):
    print(f"{len(itens)} bancas:")
    for item in sorted(itens, key=lambda i: normalizar(i.get("label")))[:200]:
        sigla = item.get("sigla") or ""
        print(f"  {item.get('id'):>5}  {item.get('label')} {sigla}")


def imprimir_materias(itens):
    print(f"{len(itens)} materias:")
    for item in sorted(itens, key=lambda i: normalizar(i.get("label"))):
        print(f"  {item.get('id'):>5}  {item.get('label')}")


# ------------------------------------------------------
# PRINCIPAL
# ------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(
        description="Importa questoes da API das Questoes para o banco do app."
    )
    parser.add_argument("--chave", default=os.environ.get("API_DAS_QUESTOES_KEY", ""))
    parser.add_argument("--db", default=BANCO)
    parser.add_argument("--banca", default="", help="nome ou sigla da banca")
    parser.add_argument("--orgao", default="", help="trecho do nome do orgao")
    parser.add_argument("--materia", default="", help="nome da materia")
    parser.add_argument("--ano", default="", help="um ano ou varios: 2023,2024")
    parser.add_argument("--cargo", default="", help="trecho do nome do cargo")
    parser.add_argument("--nivel", default="", choices=["", "FUNDAMENTAL", "MEDIO", "SUPERIOR"])
    parser.add_argument("--incluir-anuladas", action="store_true")
    parser.add_argument("--limite", type=int, default=0, help="maximo de questoes")
    parser.add_argument("--sem-gabarito", action="store_true",
                        help="nao busca o gabarito (economiza cota)")
    parser.add_argument("--intervalo", type=float, default=INTERVALO,
                        help="segundos entre chamadas (padrao 0.6)")
    parser.add_argument("--simular", action="store_true")
    parser.add_argument("--bancas", action="store_true", help="lista as bancas e sai")
    parser.add_argument("--materias-lista", action="store_true", help="lista as materias e sai")
    args = parser.parse_args()
    args.chave = (args.chave or "").strip().strip('"').strip("'").strip()

    # Endpoints de referencia nao pedem chave.
    cliente = Cliente(args.chave or "sem-chave", intervalo=args.intervalo)

    if args.bancas or args.materias_lista:
        caminho = "/bancas" if args.bancas else "/materias"
        itens = cliente.get(caminho) or []
        (imprimir_bancas if args.bancas else imprimir_materias)(itens)
        return

    if not args.chave:
        raise SystemExit(
            "Informe a chave da API: defina API_DAS_QUESTOES_KEY ou use --chave.\n"
            "A chave e gerada no painel de apidasquestoes.com.br."
        )

    params = {"size": TAMANHO_PAGINA, "origem": "acervo"}
    if args.banca:
        banca = referencia_por_nome(cliente.get("/bancas") or [], args.banca)
        params["bancaId"] = banca["id"]
        print(f"Banca: {banca.get('label')} (id {banca['id']})")
    if args.orgao:
        orgao = referencia_por_nome(cliente.get("/instituicoes") or [], args.orgao)
        params["instituicaoId"] = orgao["id"]
        print(f"Orgao: {orgao.get('label')} (id {orgao['id']})")
    if args.materia:
        materia = referencia_por_nome(cliente.get("/materias") or [], args.materia)
        params["materiaId"] = materia["id"]
        print(f"Materia: {materia.get('label')} (id {materia['id']})")
    if args.ano:
        anos = [int(ano) for ano in re.findall(r"\d{4}", args.ano)]
        if anos:
            params["ano"] = ",".join(str(ano) for ano in anos)
    if args.cargo:
        params["cargo"] = args.cargo
    if args.nivel:
        params["nivel"] = args.nivel
    if not args.incluir_anuladas:
        params["anulada"] = "false"

    cache_gabaritos = carregar_cache_gabaritos()
    indice_disco = {}

    conexao = None
    cur = None
    existentes = {}
    textos_por_id = {}

    if not args.simular:
        conexao = preparar_banco(args.db)
        cur = conexao.cursor()
        existentes = indice_existentes(cur)

    PASTA_CACHE.mkdir(parents=True, exist_ok=True)

    total_lidos = 0
    importadas = 0
    duplicadas = 0
    descartadas = 0
    motivos = {}
    pagina = 0
    ultima = False

    def gravar(dados):
        nonlocal importadas, duplicadas, descartadas

        chave = normalizar(dados["enunciado"])
        assinatura = assinatura_alternativas(
            [alternativa["texto"] for alternativa in dados["alternativas"]]
        )

        for candidata in existentes.get(chave, []):
            if assinatura_alternativas(
                alternativas_do_banco(cur, candidata)
            ) == assinatura:
                duplicadas += 1
                return

        prova_id = obter_prova(cur, {
            "instituicao": dados["instituicao"],
            "banca": dados["banca"],
            "ano": dados["ano"],
            "cargo": dados["cargo"],
            "caderno": dados["caderno"],
        })

        cur.execute(
            """
            INSERT INTO questoes (
                disciplina, assunto, enunciado, gabarito, tipo,
                prova_id, numero_original, status, ordem,
                banca, orgao, ano, cargo, imagens
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
            """,
            (
                dados["disciplina"], dados["assunto"], dados["enunciado"],
                dados["gabarito"], dados["tipo"], prova_id,
                dados["numero_original"], dados["status"],
                dados["banca"], dados["instituicao"], dados["ano"],
                dados["cargo"],
                json.dumps(dados["imagens"]) if dados["imagens"] else None,
            ),
        )
        questao_id = cur.lastrowid

        for alternativa in dados["alternativas"]:
            cur.execute(
                "INSERT INTO alternativas (questao_id, letra, texto)"
                " VALUES (?, ?, ?)",
                (questao_id, alternativa["letra"], alternativa["texto"]),
            )

        base = dados["texto_base"]
        if base:
            identificador = f"api-{base.get('id')}"
            texto_base_id = textos_por_id.get(identificador)
            if texto_base_id is None:
                cur.execute(
                    "INSERT INTO textos_base (prova_id, identificador, titulo,"
                    " conteudo) VALUES (?, ?, ?, ?)",
                    (
                        prova_id, identificador,
                        base.get("fonte") or base.get("titulo") or "",
                        html_para_texto(base.get("texto")),
                    ),
                )
                texto_base_id = cur.lastrowid
                textos_por_id[identificador] = texto_base_id
            cur.execute(
                "INSERT OR IGNORE INTO questoes_textos_base"
                " (questao_id, texto_base_id) VALUES (?, ?)",
                (questao_id, texto_base_id),
            )

        existentes.setdefault(chave, []).append(questao_id)
        importadas += 1

    while not ultima:
        params["page"] = pagina
        dados = cliente.get("/questoes", params=params)
        if dados is None:
            raise SystemExit("A API nao retornou a pagina pedida.")

        itens = dados.get("content") or []
        total_paginas = dados.get("totalPages") or 0
        total_itens = dados.get("totalElements") or 0

        (PASTA_CACHE / f"pagina_{pagina:04d}.json").write_text(
            json.dumps(dados, ensure_ascii=False), encoding="utf-8"
        )

        gerenciador = None
        if conexao is not None:
            gerenciador = conexao
            conexao.execute("BEGIN")

        try:
            for item in itens:
                total_lidos += 1

                gabarito_api = None
                if not args.sem_gabarito:
                    gabarito_api = buscar_gabarito(
                        cliente, cache_gabaritos, item.get("id"), args.simular
                    )

                convertida, motivo = converter_questao(item, gabarito_api)
                if convertida is None:
                    descartadas += 1
                    motivos[motivo] = motivos.get(motivo, 0) + 1
                elif args.simular:
                    importadas += 1
                    print(
                        f"  [{convertida['status']}] "
                        f"{convertida['disciplina']} | "
                        f"{convertida['banca']} {convertida['ano']} | "
                        f"{convertida['enunciado'][:70]}"
                    )
                else:
                    gravar(convertida)

                if args.limite and total_lidos >= args.limite:
                    break

            if conexao is not None:
                conexao.commit()
        except SystemExit:
            # Parada pedida pela API (cota do dia): guarda o que ja foi feito
            # e o cache de gabaritos, para nao gastar credito de novo.
            if conexao is not None:
                conexao.commit()
            salvar_cache_gabaritos(cache_gabaritos)
            raise
        except Exception:
            if conexao is not None:
                conexao.rollback()
            raise

        salvar_cache_gabaritos(cache_gabaritos)

        print(
            f"pagina {pagina + 1}/{total_paginas} "
            f"({total_lidos}/{total_itens}) "
            f"importadas={importadas} duplicadas={duplicadas} "
            f"descartadas={descartadas}",
            flush=True,
        )

        ultima = bool(dados.get("last")) or pagina + 1 >= total_paginas
        if args.limite and total_lidos >= args.limite:
            ultima = True
        pagina += 1

    if conexao is not None:
        conexao.close()

    print("")
    print(f"Questoes lidas: {total_lidos}")
    print(f"Importadas: {importadas}")
    print(f"Duplicadas: {duplicadas}")
    print(f"Descartadas: {descartadas}")
    for motivo, quantidade in sorted(motivos.items()):
        print(f"  {motivo}: {quantidade}")
    if cliente.cota_restante is not None:
        print(f"Cota de questoes restante no plano: {cliente.cota_restante}")
    if args.simular:
        print("SIMULACAO: nada gravado.")
        if not args.sem_gabarito:
            print(
                "A simulacao nao busca o gabarito, por isso todas aparecem"
                " como sem_gabarito."
            )
            print(
                "Para conferir o gabarito e o tipo, rode com --limite 5"
                " sem --simular."
            )


if __name__ == "__main__":
    main()
