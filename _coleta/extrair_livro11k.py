# -*- coding: utf-8 -*-
"""Extrai questoes do OCR do livro "11.000 questoes comentadas" (Saraiva, 2013).

Entrada: texto extraido do DJVU (espacamento irregular, paragrafos separados por
linha em branco). Estrutura tipica de cada item:

    N. (Cargo - Orgao - Ano - BANCA) enunciado
    (A) ... (B) ... (C) ... (D) ... (E) ...
    <paragrafo de comentario terminando em "Alternativa X.">

Itens de certo/errado aparecem numerados sob um comando sem numero, que traz o
cabecalho do grupo, por exemplo:

    (Analista - STJ - 2012 - CESPE) Considerando ... julgue os itens a seguir
    (Certo ou Errado).
    3. As causas em que as autarquias federais ...
    Art. 109, I, CF. Certa.

Uso: python extrair_livro11k.py [entrada.txt] [saida.json]
"""
import json
import re
import sys
from collections import Counter

ENTRADA = sys.argv[1] if len(sys.argv) > 1 else "../11.000 questões comentadas coleção passe em concursos_djvu.txt"
SAIDA = sys.argv[2] if len(sys.argv) > 2 else "livro11k.json"

BANCAS = [
    "CESPE/UnB", "CESPE/CEBRASPE", "CESPE", "CEBRASPE", "FCC", "OAB/FGV",
    "FGV", "ESAF", "CESGRANRIO", "VUNESP", "ESPP", "AOCP", "IBFC", "FUNIVERSA",
    "CONSULPLAN", "CEPERJ", "IDECAN", "FUNDATEC", "FEPESE", "FUNCAB", "UFMT",
    "CAIPIMES", "IBEG", "FUMARC", "ESAF",
]
BANCA_RE = "|".join(re.escape(b) for b in sorted(set(BANCAS), key=len, reverse=True))

DISCIPLINAS = [
    "DIREITO ADMINISTRATIVO",
    "DIREITO AMBIENTAL",
    "DIREITO AGRARIO",
    "DIREITO CIVIL",
    "DIREITO CONSTITUCIONAL",
    "DIREITO DO CONSUMIDOR",
    "DIREITO ELEITORAL",
    "DIREITO EMPRESARIAL E COMERCIAL",
    "DIREITO FINANCEIRO E ECONOMICO",
    "DIREITO INDIVIDUAL E COLETIVO DO TRABALHO",
    "DIREITO INTERNACIONAL PUBLICO E PRIVADO E DIREITO",
    "DIREITO PENAL",
    "DIREITO PREVIDENCIARIO E SEGURIDADE SOCIAL",
    "DIREITO PROCESSUAL CIVIL",
    "DIREITO PROCESSUAL DO TRABALHO",
    "DIREITO PROCESSUAL PENAL",
    "DIREITO TRIBUTARIO",
    "DIREITOS HUMANOS",
    "ESTATUTO DA CRIANCA E DO ADOLESCENTE",
    "ETICA E LEGISLACAO PROFISSIONAL",
    "PORTUGUES",
]

SEM_ACENTO = str.maketrans(
    "ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ",
    "AAAAAEEEEIIIIOOOOOUUUUC",
)

NOME_DISCIPLINA = {
    "DIREITO ADMINISTRATIVO": "Direito Administrativo",
    "DIREITO AMBIENTAL": "Direito Ambiental",
    "DIREITO AGRARIO": "Direito Agrário",
    "DIREITO CIVIL": "Direito Civil",
    "DIREITO CONSTITUCIONAL": "Direito Constitucional",
    "DIREITO DO CONSUMIDOR": "Direito do Consumidor",
    "DIREITO ELEITORAL": "Direito Eleitoral",
    "DIREITO EMPRESARIAL E COMERCIAL": "Direito Empresarial e Comercial",
    "DIREITO FINANCEIRO E ECONOMICO": "Direito Financeiro e Econômico",
    "DIREITO INDIVIDUAL E COLETIVO DO TRABALHO": "Direito Individual e Coletivo do Trabalho",
    "DIREITO INTERNACIONAL PUBLICO E PRIVADO E DIREITO": "Direito Internacional Público e Privado",
    "DIREITO PENAL": "Direito Penal",
    "DIREITO PREVIDENCIARIO E SEGURIDADE SOCIAL": "Direito Previdenciário e Seguridade Social",
    "DIREITO PROCESSUAL CIVIL": "Direito Processual Civil",
    "DIREITO PROCESSUAL DO TRABALHO": "Direito Processual do Trabalho",
    "DIREITO PROCESSUAL PENAL": "Direito Processual Penal",
    "DIREITO TRIBUTARIO": "Direito Tributário",
    "DIREITOS HUMANOS": "Direitos Humanos",
    "ESTATUTO DA CRIANCA E DO ADOLESCENTE": "Estatuto da Criança e do Adolescente",
    "ETICA E LEGISLACAO PROFISSIONAL": "Ética e Legislação Profissional",
    "PORTUGUES": "Português",
}

ITEM_RE = re.compile(r"^(\d{1,4})\s*\.\s*(.*)$")
CABECALHO_RE = re.compile(r"^\(([^()]{5,200})\)\s*(.*)$")
META_RE = re.compile(r"^(?P<meta>.+?)\s*-\s*(?P<banca>" + BANCA_RE + r")\s*$")
ANO_RE = re.compile(r"\b(?:19|20)\d{2}\b")
ALT_RE = re.compile(r"\(([A-E])\)\s*")
ALT_INICIO_RE = re.compile(r"\(A\)\s*")
GAB_ALT_RE = re.compile(r"Alternativa\s+([A-E])\s*\.")
RESP_RE = re.compile(r"\b(Cert[oa]|Corret[oa]|Errad[oa])\b\s*\.?\s*$", re.IGNORECASE)
RESP_FIM_RE = re.compile(r"\b(Cert[oa]|Corret[oa]|Errad[oa])\b\s*\.", re.IGNORECASE)
COMENT_INICIO_RE = re.compile(
    r"^(RESPOSTA|GABARITO|COMENT[ÁA]RIOS?|Gabarito|Resposta|Coment[áa]rios?"
    r"|Art\.|Arts\.|§|Súmula|Sumula|Ver\b|REsp|RE\b|ADIn|ADI\b|AgRg|HC\b|MS\b"
    r"|\S{2,14}[;:!<>«»|0-9]\s+(?:\(?[A-E]\)|Art\.))",
    re.IGNORECASE,
)


def chave(s):
    return re.sub(r"\s+", " ", s.translate(SEM_ACENTO)).strip().upper()


DISCIPLINAS_CHAVE = {chave(d): d for d in DISCIPLINAS}


def limpar_linha(s):
    s = s.replace("\u00ad", "")
    return re.sub(r"[ \t]+", " ", s).strip()


def carregar(caminho):
    with open(caminho, "r", encoding="utf-8", errors="replace") as fh:
        return [limpar_linha(l) for l in fh]


def montar_paragrafos(linhas):
    """Cada paragrafo do OCR termina em linha vazia."""
    atual, blocos = [], []
    for l in linhas:
        if l:
            atual.append(l)
        elif atual:
            blocos.append(" ".join(atual))
            atual = []
    if atual:
        blocos.append(" ".join(atual))
    return [re.sub(r"\s+", " ", b).strip() for b in blocos]


def ler_cabecalho(texto):
    """Cabecalho '(Cargo - Orgao - Ano - BANCA) resto' no inicio do texto."""
    m = CABECALHO_RE.match(texto.replace("—", "-").replace("–", "-"))
    if not m:
        return None
    meta = META_RE.match(m.group(1).strip())
    if not meta:
        return None
    bruto = meta.group("meta").strip()
    if not ANO_RE.search(bruto):
        return None
    partes = [p.strip() for p in bruto.split(" - ") if p.strip()]
    anos = ANO_RE.findall(bruto)
    return {
        "cargo": partes[0] if partes else "",
        "orgao": " - ".join(partes[1:-1]) if len(partes) > 2 else (partes[1] if len(partes) == 2 else ""),
        "ano": int(anos[-1]) if anos else None,
        "banca": meta.group("banca").strip(),
        "resto": m.group(2).strip(),
    }


def achar_cabecalho_no_comentario(paragrafos):
    """Localiza o comando de um novo grupo dentro dos comentarios do item."""
    for idx in range(len(paragrafos) - 1, -1, -1):
        cab = ler_cabecalho(paragrafos[idx])
        if cab:
            return idx, cab
    return None, None


def separar_certo_errado(paragrafos):
    """Acha o ultimo paragrafo com 'Certo./Errado.' e devolve (corte, gabarito)."""
    alvo = None
    m_resp = None
    for idx in range(len(paragrafos) - 1, -1, -1):
        m = RESP_RE.search(paragrafos[idx])
        if m:
            alvo, m_resp = idx, m
            break
        # o veredito pode vir antes de uma referencia no fim do paragrafo
        achados = list(RESP_FIM_RE.finditer(paragrafos[idx]))
        if achados and len(paragrafos[idx]) - achados[-1].end() <= 60:
            alvo, m_resp = idx, achados[-1]
            break
    if alvo is None:
        return None, None

    # o rotulo "RESPOSTA" (ou equivalente curto) antes da resposta faz parte do bloco
    corte = alvo
    if corte > 0:
        anterior = paragrafos[corte - 1]
        if len(anterior) <= 30 and not re.search(r"[a-z]{4,}", anterior):
            corte -= 1
    palavra = m_resp.group(1).lower()
    gabarito = "Errado" if palavra.startswith("e") else "Certo"
    return corte, gabarito


def separar_multipla_escolha(paragrafos):
    """Devolve (fim_enunciado, alternativas, inicio_comentario)."""
    texto = "\n\u0001".join(paragrafos)
    inicio = ALT_INICIO_RE.search(texto)
    if not inicio:
        return None, [], None

    marcas = []
    esperada = "A"
    pos = inicio.start()
    while esperada <= "E":
        m = ALT_RE.search(texto, pos)
        if not m or m.group(1) != esperada:
            break
        marcas.append(m)
        pos = m.end()
        esperada = chr(ord(esperada) + 1)

    # algumas bancas usam quatro alternativas (A-D)
    if len(marcas) not in (4, 5):
        return None, [], None

    fim_alts = marcas[-1].end()
    # o bloco de resposta comeca no proximo "(A) ..." ou no proximo paragrafo
    # que abre com marcador de comentario
    prox = ALT_INICIO_RE.search(texto, fim_alts)
    corte = prox.start() if prox else None
    if corte is None:
        for m in re.finditer(r"\n\u0001", texto[fim_alts:]):
            pos_par = fim_alts + m.end()
            if COMENT_INICIO_RE.match(texto[pos_par: pos_par + 40]):
                corte = pos_par
                break
    if corte is None:
        # o bloco de resposta pode comecar com o rotulo "RESPOSTA" ilegivel do
        # OCR; nesse caso ancora no paragrafo que traz "Alternativa X."
        for m in re.finditer(r"\n\u0001", texto[fim_alts:]):
            ini_par = fim_alts + m.end()
            fim_par = texto.find("\n\u0001", ini_par)
            par = texto[ini_par: fim_par if fim_par != -1 else len(texto)]
            if GAB_ALT_RE.search(par) and len(par) < 1200:
                corte = ini_par
                break
    if corte is None:
        corte = len(texto)

    alternativas = []
    for i, m in enumerate(marcas):
        fim = marcas[i + 1].start() if i + 1 < len(marcas) else corte
        bruto = texto[m.end(): fim].replace("\u0001", " ")
        alternativas.append((m.group(1), re.sub(r"\s+", " ", bruto).strip()))

    alternativas = tirar_comentario_colado(alternativas)

    return inicio.start(), alternativas, corte


CITACAO_RE = re.compile(
    r"(Art\.|Arts\.|§|S[úu]mula|STF|STJ|Lei\s+n\.|p\.\s*\d|\bCF\b|MEIRELLES"
    r"|ibidem|REsp|ADIn|Decreto|S[úu]mula Vinculante|\(RE\b)",
    re.IGNORECASE,
)


def tirar_comentario_colado(alternativas):
    """O OCR costuma colar o comentario no fim da ultima alternativa.

    O comentario sempre termina em "Alternativa X."; a alternativa, nao. Entao
    corta-se a frase do veredito e, para tras, as frases seguintes que so
    citam norma/jurisprudencia, preservando o texto proprio da alternativa.
    """
    if not alternativas:
        return alternativas

    letra, txt = alternativas[-1]
    vistos = list(re.finditer(r"Alternativa\s+[A-E]\s*\.", txt))
    if not vistos:
        return alternativas

    frases = [(m.start(), m.end()) for m in re.finditer(r".+?(?:[.!?](?=\s|$)|$)", txt)]
    if not frases:
        return alternativas

    alvo = vistos[-1].start()
    idx = next((k for k, (i, f) in enumerate(frases) if i <= alvo < f), None)
    if idx is None:
        return alternativas

    corte = frases[idx][0]
    while idx > 0:
        ini, fim = frases[idx - 1]
        trecho = txt[ini:fim]
        if not CITACAO_RE.search(trecho):
            break
        if len(txt[:ini].strip()) < 15:
            break
        corte = ini
        idx -= 1

    limpo = txt[:corte].strip()
    if not limpo:
        return alternativas

    return alternativas[:-1] + [(letra, limpo)]


def extrair(caminho):
    linhas = carregar(caminho)

    # corpo do livro: comeca no primeiro item que traz cabecalho
    inicio_corpo = 0
    for i, l in enumerate(linhas):
        if i < 1000:
            continue
        m = ITEM_RE.match(l)
        if m and ler_cabecalho(m.group(2)):
            inicio_corpo = i
            break

    # mapa de disciplinas por posicao (as partes do livro sao precedidas do titulo)
    marcos_disciplina = [
        (i, DISCIPLINAS_CHAVE[chave(l)])
        for i, l in enumerate(linhas)
        if i >= inicio_corpo - 200 and chave(l) in DISCIPLINAS_CHAVE
    ]

    def disciplina_em(pos):
        achado = None
        for i, d in marcos_disciplina:
            if i > pos:
                break
            achado = d
        return NOME_DISCIPLINA.get(achado, "Direito") if achado else "Direito"

    # linhas candidatas a inicio de item
    candidatos = []
    for i, l in enumerate(linhas):
        if i < inicio_corpo:
            continue
        m = ITEM_RE.match(l)
        if not m:
            continue
        resto = m.group(2).strip()
        if not resto or re.match(r"^[\d/.,;]", resto):
            continue
        candidatos.append((i, int(m.group(1)), resto))

    # filtro de sequencia: descarta numeros que aparecem dentro de comentarios
    itens = []
    esperado = None
    for i, num, resto in candidatos:
        cab = ler_cabecalho(resto)
        if cab:
            itens.append((i, num, resto, cab))
            esperado = num + 1
            continue
        if num == 1 or num == esperado:
            itens.append((i, num, resto, None))
            esperado = num + 1

    questoes = []
    descartes = Counter()
    assunto = ""
    cabecalho_grupo = None
    texto_grupo = ""

    for idx, (i, num, resto, cab_inline) in enumerate(itens):
        inicio_proximo = itens[idx + 1][0] if idx + 1 < len(itens) else len(linhas)

        linhas_item = linhas[i + 1: inicio_proximo]
        primeiro = resto
        cab = cab_inline
        if cab:
            primeiro = cab["resto"]

        texto_item = (" " + primeiro if primeiro else "") + " " + " ".join(linhas_item)
        # assuntos (topicos romanos) que aparecem antes do item
        for l in linhas[max(inicio_corpo, i - 6): i]:
            if re.match(r"^[IVX]{1,4}\.\s+\S", l) and len(l) < 120 and not l.endswith("."):
                assunto = l

        paragrafos = montar_paragrafos(([primeiro, ""] if primeiro else []) + linhas_item)
        paragrafos = [p for p in paragrafos if p]

        if cab_inline:
            cabecalho_grupo, texto_grupo = cab, primeiro
        elif cabecalho_grupo is None:
            descartes["sem_cabecalho"] += 1
            continue

        fim_enun, alternativas, inicio_coment = separar_multipla_escolha(paragrafos)

        if alternativas:
            tipo = "multipla_escolha"
            enunciado = "\n".join(paragrafos)
            texto = "\n\u0001".join(paragrafos)
            enunciado = texto[:fim_enun]
            comentario = texto[inicio_coment:]
            gabarito = None
            for m in GAB_ALT_RE.finditer(comentario):
                gabarito = m.group(1)
            if not gabarito:
                for m in GAB_ALT_RE.finditer(texto):
                    gabarito = m.group(1)
        else:
            tipo = "certo_errado"
            corte, gabarito = separar_certo_errado(paragrafos)
            if corte is None:
                descartes["sem_gabarito_ce"] += 1
                continue
            enunciado = "\n\u0001".join(paragrafos[:corte])
            comentario = "\n\u0001".join(paragrafos[corte:])

        enunciado = re.sub(r"[\u0001]+", " ", enunciado)
        enunciado = re.sub(r"\s+", " ", enunciado).strip()
        comentario = re.sub(r"[\u0001]+", " ", comentario)
        comentario = re.sub(r"\s+", " ", comentario).strip()

        # o comando do proximo grupo costuma vir no fim do comentario deste item
        if tipo == "certo_errado" and comentario:
            par_com = [p for p in comentario.split("\n") if p.strip()]
            pos_cab, cab_novo = achar_cabecalho_no_comentario(par_com)
            if cab_novo is not None and pos_cab > 0:
                cabecalho_grupo = cab_novo
                texto_grupo = cab_novo["resto"]
                comentario = " ".join(par_com[:pos_cab]).strip()

        if not cab_inline and texto_grupo:
            enunciado = (texto_grupo + "\n" + enunciado).strip()

        # sobra do bloco de resposta dentro do enunciado (comum em itens C/E
        # com o rotulo "RESPOSTA" perdido pelo OCR)
        if "RESPOSTA" in enunciado:
            enunciado = enunciado.split("RESPOSTA")[0].strip(" .-\n")

        # sobras do item anterior costumam vir antes do cabecalho do grupo:
        # o enunciado de verdade comeca depois do ultimo cabecalho valido
        ultimo = None
        for m_cab in re.finditer(r"\(([^()]{5,200})\)", enunciado):
            if ler_cabecalho(m_cab.group(0)):
                ultimo = m_cab
        if ultimo:
            antes = enunciado[: ultimo.start()].strip(" .-\n")
            depois = enunciado[ultimo.end():].strip(" .-\n")
            # quando o OCR cola o comando do proximo grupo nesta linha, o texto
            # anterior ao cabecalho e o comando deste item
            if len(antes) >= 40:
                enunciado = antes
            elif len(depois) >= 25:
                cab_achado = ler_cabecalho(ultimo.group(0))
                if cab_achado and cab_inline is None:
                    cab_inline = cab_achado
                enunciado = depois

        if len(enunciado) < 30:
            descartes["enunciado_curto"] += 1
            continue
        if tipo == "multipla_escolha":
            if len(alternativas) not in (4, 5):
                descartes["alternativas_%d" % len(alternativas)] += 1
                continue
            if not gabarito:
                descartes["sem_gabarito_mc"] += 1
                continue
            if any(not t or len(t) < 8 for _, t in alternativas):
                descartes["alternativa_vazia"] += 1
                continue

        questoes.append({
            "numero": num,
            "disciplina": disciplina_em(i),
            "assunto": assunto,
            "banca": (cab_inline or cabecalho_grupo)["banca"],
            "ano": (cab_inline or cabecalho_grupo)["ano"],
            "cargo": (cab_inline or cabecalho_grupo)["cargo"],
            "orgao": (cab_inline or cabecalho_grupo)["orgao"],
            "enunciado": enunciado,
            "alternativas": [{"letra": l, "texto": t} for l, t in alternativas],
            "gabarito": gabarito,
            "tipo": tipo,
            "comentario": comentario,
        })

    return questoes, descartes


def main():
    questoes, descartes = extrair(ENTRADA)

    with open(SAIDA, "w", encoding="utf-8") as fh:
        json.dump(questoes, fh, ensure_ascii=False, indent=1)

    print("questoes extraidas:", len(questoes))
    print("por tipo:", dict(Counter(q["tipo"] for q in questoes)))
    print("por banca:", Counter(q["banca"] for q in questoes).most_common(12))
    print("por disciplina:", Counter(q["disciplina"] for q in questoes).most_common())
    print("descartes:", descartes.most_common(15))

    vistos = Counter()
    for q in questoes:
        vistos[(re.sub(r"\W+", "", q["enunciado"]).lower(), q["gabarito"])] += 1
    print("duplicadas dentro do livro:", sum(c - 1 for c in vistos.values() if c > 1))

    for alvo in ("multipla_escolha", "certo_errado"):
        print("\n--- amostra", alvo, "---")
        for q in [x for x in questoes if x["tipo"] == alvo][:3]:
            print(json.dumps(q, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
