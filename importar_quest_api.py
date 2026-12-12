"""Importa questoes da Quest API (quest.api.br) para o banco do app.

Fluxo:
  1. le a chave do ambiente (QUEST_API_KEY) ou de --chave;
  2. traduz --banca/--materia para os nomes exatos das rotas de filtro;
  3. percorre GET /v2/questoes com include_gabarito=true, por cursor;
  4. grava em questoes/alternativas/provas/textos_base, sem duplicar.

uso:
  .venv/Scripts/python.exe importar_quest_api.py --bancas
  .venv/Scripts/python.exe importar_quest_api.py --banca CEBRASPE \\
      --materia "Lingua Portuguesa" --ano 2023 --limite 20 --simular
  .venv/Scripts/python.exe importar_quest_api.py --banca FGV --ano 2024

Cada questao custa 3 creditos; com gabarito, 6. Use --sem-gabarito para
gastar a metade e --limite para medir o consumo antes de rodar de verdade.
"""

import argparse
import hashlib
import html
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
from html.parser import HTMLParser
from pathlib import Path

import requests

BASE = "https://api.quest.api.br/v2"
SITE = "https://api.quest.api.br"
BANCO = os.path.join(
    os.environ.get("APPDATA", ""), "bancoquestoes", "database", "questoes.db"
)
PASTA_CACHE = Path(__file__).resolve().parent / "_coleta" / "quest_api"
LETRAS = "ABCDE"
TAMANHO_PAGINA = 100
INTERVALO = 0.5          # pausa entre chamadas (limite por minuto do plano)
CUSTO_QUESTAO = 3        # creditos por questao; com gabarito, o dobro


# ------------------------------------------------------
# TEXTO
# ------------------------------------------------------

class _HtmlParaTexto(HTMLParser):
    """Converte o HTML da API em texto simples, com quebras de linha."""

    BLOCO = {"p", "blockquote", "div", "li"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.partes = []
        self.formula = 0

    def handle_starttag(self, tag, attrs):
        if tag == "span":
            atributos = dict(attrs)
            if "ql-formula" in (atributos.get("class") or ""):
                latex = atributos.get("data-value") or ""
                if latex:
                    self.partes.append(f" ${latex}$ ")
                self.formula += 1
                return
        if self.formula:
            return
        if tag == "br":
            self.partes.append("\n")
        elif tag in self.BLOCO:
            self.partes.append("\n")

    def handle_endtag(self, tag):
        if tag == "span" and self.formula:
            self.formula -= 1
            return
        if self.formula:
            return
        if tag in self.BLOCO:
            self.partes.append("\n")

    def handle_data(self, data):
        if self.formula:
            return
        self.partes.append(data)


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


def sem_acento(texto):
    decomposto = unicodedata.normalize("NFKD", normalizar(texto))
    return "".join(c for c in decomposto if not unicodedata.combining(c))


# ------------------------------------------------------
# API
# ------------------------------------------------------

class Cliente:
    def __init__(self, chave):
        self.chave = chave
        self.sessao = requests.Session()
        self.sessao.headers.update({
            "X-API-Key": chave,
            "User-Agent": "BancoQuestoes/1.0 (importador de questoes)",
        })
        self.creditos = None

    def get(self, caminho, params=None):
        """GET com pausa, retry e leitura dos cabecalhos de limite."""
        url = caminho if caminho.startswith("http") else BASE + caminho
        for tentativa in range(4):
            time.sleep(INTERVALO)
            resposta = self.sessao.get(url, params=params, timeout=60)

            if resposta.status_code == 200:
                return resposta.json()

            if resposta.status_code == 404:
                return None

            if resposta.status_code == 429:
                espera = int(resposta.headers.get("Retry-After") or 10)
                print(f"  limite por minuto atingido; esperando {espera}s", flush=True)
                time.sleep(espera)
                continue

            if resposta.status_code in (401, 402, 403, 422):
                raise SystemExit(self._erro(resposta))

            if resposta.status_code >= 500 and tentativa < 3:
                time.sleep(2 * (tentativa + 1))
                continue

            raise SystemExit(self._erro(resposta))

        raise SystemExit("A API nao respondeu depois de 4 tentativas.")

    def _mascara(self):
        """Mostra so o comeco e o tamanho da chave enviada."""
        chave = self.chave
        if len(chave) <= 8:
            return f"{len(chave)} caracteres"
        return f"{chave[:4]}...{chave[-2:]} ({len(chave)} caracteres)"

    def _erro(self, resposta):
        try:
            corpo = resposta.json()
            mensagem = corpo.get("message") or resposta.text
        except ValueError:
            mensagem = resposta.text
        if isinstance(mensagem, list):
            mensagem = "; ".join(str(parte) for parte in mensagem)
        dicas = {
            401: "chave ausente, invalida ou revogada",
            402: "cota mensal do plano esgotada",
            403: "o plano nao inclui este recurso (ex.: gabaritos)",
            422: "parametro invalido",
        }
        base = dicas.get(resposta.status_code, "erro na API")
        texto = f"HTTP {resposta.status_code} ({base}): {mensagem}"
        if resposta.status_code == 401:
            texto += (
                f"\nChave enviada: {self._mascara()}."
                "\nConfira se o valor copiado nao tem aspas, espacos ou quebra de linha."
                " A chave deve comecar com qk_ no inicio e terminar no fim do valor."
            )
        return texto

    def saldo(self):
        """Le o consumo da janela atual. Rota gratuita; ignora falhas."""
        try:
            return self.get(SITE + "/billing/usage")
        except (SystemExit, requests.RequestException, ValueError):
            return None


def dados_de(payload):
    return (payload or {}).get("data") or {}


def listar_filtro(cliente, rota, params=None):
    """Percorre uma rota de filtro paginada e devolve todos os itens."""
    itens = []
    pagina = 1
    while True:
        pedido = {"page": pagina, "per_page": 100}
        pedido.update(params or {})
        dados = dados_de(cliente.get(rota, params=pedido))
        itens.extend(dados.get("items") or [])
        if not dados.get("has_more"):
            return itens
        pagina += 1


def resolver(cliente, rota, procurado):
    """Acha o valor exato de banca/materia a partir de um trecho."""
    if rota == "/filtros/materias":
        itens = listar_filtro(cliente, rota, {"q": procurado, "per_page": 50})
    else:
        itens = listar_filtro(cliente, rota, {"q": procurado})

    alvo = sem_acento(procurado)
    exatos = [item for item in itens if sem_acento(item) == alvo]
    if len(exatos) == 1:
        return exatos[0]

    parciais = [item for item in itens if alvo in sem_acento(item)]
    if len(parciais) == 1:
        return parciais[0]

    if not parciais:
        raise SystemExit(f'Nada encontrado para "{procurado}".')

    nomes = ", ".join(parciais[:10])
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

def eh_certo_errado(item, prova):
    tipo = sem_acento(item.get("tipo") or "")
    if "certo" in tipo and "errado" in tipo:
        return True
    if str(prova.get("alternative_type") or "").upper() == "CERTO_ERRADO":
        return True
    letras = {str(opcao.get("letra") or "").upper() for opcao in item.get("alternativas") or []}
    return letras == {"C", "E"}


def converter_questao(item):
    """Transforma o item da Quest API no formato do banco.

    Devolve (dados, motivo). Se motivo nao for None, a questao e descartada.
    """
    enunciado = html_para_texto(item.get("enunciado"))
    if not enunciado:
        return None, "sem enunciado"

    provas = item.get("provas") or [{}]
    prova = provas[0] or {}
    classificacao = item.get("classificacao") or {}

    disciplina = classificacao.get("materia") or "Geral"
    assunto = classificacao.get("assunto") or ""
    banca = prova.get("banca") or ""
    instituicao = prova.get("orgao") or ""
    ano = prova.get("ano") or ""
    cargo = prova.get("cargo") or ""

    anulada = bool(item.get("anulada"))
    tipo = "multipla_escolha"
    alternativas = []
    gabarito = None

    if eh_certo_errado(item, prova):
        tipo = "certo_errado"
        valor = normalizar(item.get("gabarito"))
        if valor in ("c", "certo"):
            gabarito = "Certo"
        elif valor in ("e", "errado"):
            gabarito = "Errado"
    else:
        for opcao in item.get("alternativas") or []:
            letra = str(opcao.get("letra") or "").strip().upper()
            texto = html_para_texto(opcao.get("texto"))
            if letra in LETRAS and texto:
                alternativas.append({"letra": letra, "texto": texto})

        letras = {alternativa["letra"] for alternativa in alternativas}
        if len(alternativas) not in (4, 5) or letras != set(LETRAS[:len(alternativas)]):
            return None, f"{len(alternativas)} alternativas validas"

        resposta = str(item.get("gabarito") or "").strip().upper()[:1]
        if resposta in letras:
            gabarito = resposta

    if anulada:
        status = "anulada"
        gabarito = "Anulada"
    elif gabarito is None:
        status = "sem_gabarito"
    else:
        status = "valida"

    imagens = [
        url for url in item.get("anexos") or []
        if isinstance(url, str) and url.startswith("http")
    ]
    for opcao in item.get("alternativas") or []:
        for url in opcao.get("imagens") or []:
            if isinstance(url, str) and url.startswith("http") and url not in imagens:
                imagens.append(url)

    textos = [
        html_para_texto(texto) for texto in item.get("textos_associados") or []
    ]
    textos = [texto for texto in textos if texto]

    dados = {
        "disciplina": disciplina,
        "assunto": assunto,
        "enunciado": enunciado,
        "alternativas": alternativas,
        "gabarito": gabarito,
        "tipo": tipo,
        "status": status,
        "banca": banca,
        "instituicao": instituicao,
        "ano": ano,
        "cargo": cargo,
        "numero_original": str(item.get("numero") or item.get("id") or ""),
        "caderno": "",
        "imagens": imagens,
        "textos_base": textos,
        "id_api": item.get("id"),
        "prova_id_api": prova.get("id") or "",
    }
    return dados, None


# ------------------------------------------------------
# IMPRESSAO
# ------------------------------------------------------

def imprimir_lista(titulo, itens):
    print(f"{len(itens)} {titulo}:")
    for item in sorted(itens, key=sem_acento):
        print(f"  {item}")


def mostrar_saldo(cliente, rotulo):
    saldo = cliente.saldo()
    if not saldo:
        return
    restante = saldo.get("remaining")
    cota = saldo.get("quotaPerCycle")
    if restante is None:
        return
    if cota:
        print(f"{rotulo}: {restante} de {cota} creditos disponiveis")
    else:
        print(f"{rotulo}: {restante} creditos disponiveis")


# ------------------------------------------------------
# PRINCIPAL
# ------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(
        description="Importa questoes da Quest API para o banco do app."
    )
    parser.add_argument("--chave", default=os.environ.get("QUEST_API_KEY", ""))
    parser.add_argument("--db", default=BANCO)
    parser.add_argument("--banca", default="", help="nome ou sigla da banca")
    parser.add_argument("--materia", default="", help="nome da materia")
    parser.add_argument("--assunto", default="", help="assunto exato da materia")
    parser.add_argument("--ano", default="", help="um ano ou varios: 2023,2024")
    parser.add_argument("--orgao", default="", help="trecho do nome do orgao")
    parser.add_argument("--cargo", default="", help="trecho do nome do cargo")
    parser.add_argument("--nivel", default="",
                        choices=["", "Fundamental", "Medio", "Superior"])
    parser.add_argument("--uf", default="", help="UF da prova, ex.: SP")
    parser.add_argument("--tipo", default="", help="tipo da questao")
    parser.add_argument("--incluir-anuladas", action="store_true")
    parser.add_argument("--limite", type=int, default=0, help="maximo de questoes")
    parser.add_argument("--sem-gabarito", action="store_true",
                        help="nao pede o gabarito (metade dos creditos)")
    parser.add_argument("--simular", action="store_true")
    parser.add_argument("--bancas", action="store_true", help="lista as bancas e sai")
    parser.add_argument("--materias-lista", action="store_true",
                        help="lista as materias e sai")
    args = parser.parse_args()

    args.chave = (args.chave or "").strip().strip('"').strip("'").strip()

    if not args.chave:
        raise SystemExit(
            "Informe a chave da Quest API: defina QUEST_API_KEY ou use --chave.\n"
            "A chave comeca com qk_ e e gerada no painel de quest.api.br."
        )

    cliente = Cliente(args.chave)

    if args.bancas or args.materias_lista:
        rota = "/filtros/bancas" if args.bancas else "/filtros/materias"
        itens = listar_filtro(cliente, rota)
        imprimir_lista("bancas" if args.bancas else "materias", itens)
        return

    params = {"per_page": TAMANHO_PAGINA}
    if not args.sem_gabarito:
        params["include_gabarito"] = "true"
    if args.banca:
        params["banca"] = resolver(cliente, "/filtros/bancas", args.banca)
        print(f"Banca: {params['banca']}")
    if args.materia:
        params["materia"] = resolver(cliente, "/filtros/materias", args.materia)
        print(f"Materia: {params['materia']}")
    if args.assunto:
        params["assunto"] = args.assunto
    if args.ano:
        anos = re.findall(r"\d{4}", args.ano)
        if anos:
            params["ano"] = anos[0]
    if args.orgao:
        params["orgao"] = args.orgao
    if args.cargo:
        params["cargo"] = args.cargo
    if args.nivel:
        params["nivel_escolaridade"] = args.nivel
    if args.uf:
        params["uf"] = args.uf.upper()
    if args.tipo:
        params["tipo"] = args.tipo
    if not args.incluir_anuladas:
        params["anulada"] = "false"

    mostrar_saldo(cliente, "Saldo antes")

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
    pagina = 1
    cursor = None

    def gravar(dados):
        nonlocal importadas, duplicadas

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

        for texto in dados["textos_base"]:
            resumo = hashlib.sha1(normalizar(texto).encode("utf-8")).hexdigest()[:16]
            identificador = f"quest-{resumo}"
            texto_base_id = textos_por_id.get(identificador)
            if texto_base_id is None:
                cur.execute(
                    "INSERT INTO textos_base (prova_id, identificador, titulo,"
                    " conteudo) VALUES (?, ?, ?, ?)",
                    (prova_id, identificador, "", texto),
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

    while True:
        pedido = dict(params)
        if cursor:
            pedido["after_id"] = cursor

        dados = dados_de(cliente.get("/questoes", params=pedido))
        itens = dados.get("items") or []

        (PASTA_CACHE / f"pagina_{pagina:04d}.json").write_text(
            json.dumps({"params": pedido, "dados": dados}, ensure_ascii=False),
            encoding="utf-8",
        )

        if not itens:
            break

        if conexao is not None:
            conexao.execute("BEGIN")

        try:
            for item in itens:
                total_lidos += 1

                convertida, motivo = converter_questao(item)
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
        except Exception:
            if conexao is not None:
                conexao.rollback()
            raise

        total = dados.get("total")
        print(
            f"pagina {pagina} "
            f"({total_lidos}/{total if total is not None else '?'}) "
            f"importadas={importadas} duplicadas={duplicadas} "
            f"descartadas={descartadas}",
            flush=True,
        )

        if args.limite and total_lidos >= args.limite:
            break
        if not dados.get("has_more"):
            break
        cursor = dados.get("next_cursor")
        if not cursor:
            break
        pagina += 1

    if conexao is not None:
        conexao.close()

    custo = total_lidos * CUSTO_QUESTAO * (1 if args.sem_gabarito else 2)
    print("")
    print(f"Questoes lidas: {total_lidos}")
    print(f"Importadas: {importadas}")
    print(f"Duplicadas: {duplicadas}")
    print(f"Descartadas: {descartadas}")
    for motivo, quantidade in sorted(motivos.items()):
        print(f"  {motivo}: {quantidade}")
    print(f"Creditos estimados nesta rodada: {custo}")
    mostrar_saldo(cliente, "Saldo depois")
    if args.simular:
        print("SIMULACAO: nada gravado.")


if __name__ == "__main__":
    main()
