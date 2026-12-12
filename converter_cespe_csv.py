# -*- coding: utf-8 -*-
"""
Converte o anexo questoesPortuguesCespe.csv (tabela markdown quebrada) para
JSON importavel no BancoQuestoes.

Estrutura do arquivo:
  | Q<id>,<enunciado>,"<alternativas separadas por \\|>",<gab>,<ano>;;;...  |  |  |
  - linhas quebradas: o enunciado continua em linhas seguintes, cada uma
    comecando com "| " (celulas vazias da tabela markdown);
  - ";" repetidos marcam colunas vazias do export original;
  - "\\|" separa alternativas; " | " separa celulas markdown.
"""
import re, sys, json, sqlite3, unicodedata
from collections import Counter

ANEXO = ".cloud-attachments/67a84b0d41a0a100c496a204c92ccf34b624221d59f4baa19ee15e22e1c378cf.txt"
SAIDA = "questoes_cespe_portugues.json"
DB = "C:/Users/AraujoJr/AppData/Roaming/bancoquestoes/database/questoes.db"

# aspas internas ("" ou \") viram marcador, para que as aspas restantes sejam
# apenas delimitadoras de campo
MARCA = '\x01'
raw = open(ANEXO, encoding="utf-8-sig").read().replace('""', MARCA).replace('\\"', MARCA)

TERM = re.compile(r',\s*(Certo|Errado|[a-eA-E])\s*,\s*(\d{4})\s*;{2,}')

def limpar(s):
    s = re.sub(r'^[\s|]+', '', s)
    s = re.sub(r'[;\s]+$', '', s)
    s = re.sub(r'\s*;\s*', ' ', s)
    s = re.sub(r'\s+', ' ', s)
    return s.strip().strip('"').strip()

def normalizar(s):
    s = unicodedata.normalize('NFKD', s or '')
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace('**', '').replace('`', '')
    return re.sub(r'\s+', ' ', s).strip()

registros = []
descartes = Counter()
exemplos_descarte = []

fim_anterior = 0
for m in TERM.finditer(raw):
    trecho = raw[fim_anterior:m.end()]
    fim_anterior = m.end()

    # pula tudo antes do inicio do registro (separador de tabela etc.)
    ini = re.search(r'Q(\d+),\s*', trecho)
    if not ini:
        descartes['sem_id'] += 1
        continue
    corpo = trecho[ini.start():]

    # junta as linhas quebradas e remove as celulas vazias da tabela markdown
    # (o pipe escapado "\\|" separa alternativas e deve ser preservado)
    corpo = re.sub(r'(?<!\\)\|', ' ', corpo)
    corpo = re.sub(r'\s+', ' ', corpo).strip()

    idq = ini.group(1)

    # separa gabarito/ano do fim
    tail = re.search(r',\s*(Certo|Errado|[a-eA-E])\s*,\s*(\d{4})\s*;+\s*$', corpo)
    if not tail:
        descartes['sem_tail'] += 1
        continue
    gab, ano = tail.group(1), int(tail.group(2))
    prefixo = corpo[:tail.start()]

    ident = re.match(r'Q\d+,\s*', prefixo)
    prefixo = prefixo[ident.end():]

    # enunciado x alternativas
    # formatos vistos:  enun,"alts"   |   "enun",alts   |   "enun","alts"
    if prefixo.startswith('"'):
        if '","' in prefixo and prefixo.endswith('"'):
            k = prefixo.rfind('","')
            enunciado, alts = prefixo[1:k], prefixo[k + 3:-1]
        else:
            k = prefixo.rfind('",')
            if k == -1:
                enunciado, alts = prefixo.strip('"'), ''
            else:
                enunciado, alts = prefixo[1:k], prefixo[k + 2:]
    else:
        k = prefixo.rfind(',"')
        if k == -1:
            enunciado, alts = prefixo, ''
        else:
            enunciado, alts = prefixo[:k], prefixo[k + 2:]
            if alts.endswith('"'):
                alts = alts[:-1]

    enunciado = limpar(enunciado).replace(MARCA, '"')
    alts = alts.strip().replace(MARCA, '"')

    # tipo
    tipo = None
    lista = []

    partes = [p for p in re.split(r'\\\|', alts) if p.strip()]
    textos = [re.sub(r'^([a-eA-E])\)\s*', '', limpar(p)) for p in partes]

    # CESPE: gabarito 'c'/'e' = Certo/Errado, independente de como vieram as opcoes
    if (len(partes) == 1 or len(partes) == 2) and gab.lower() in ('c', 'e') and \
            {normalizar(t) for t in textos} <= {'certo', 'errado'}:
        tipo = 'certo_errado'
        g = 'Certo' if gab.lower() == 'c' else 'Errado'
    else:
        expandidas = []
        for p in partes:
            if len(re.findall(r'(?<![A-Za-z0-9])[a-e]\)', p)) > 1:
                expandidas += [x for x in re.split(r'(?<![A-Za-z0-9])(?=[a-e]\))', p) if x.strip()]
            else:
                expandidas.append(p)
        for i, p in enumerate(expandidas):
            p = limpar(p)
            if not p:
                continue
            l = re.match(r'^([a-eA-E])\)\s*', p)
            letra = l.group(1).lower() if l else chr(97 + i)
            texto = p[l.end():].strip() if l else p
            lista.append({'letra': letra, 'texto': limpar(texto)})
        lista = [a for a in lista if len(a['texto']) > 1]
        if len(lista) < 2:
            descartes['sem_alternativas'] += 1
            if len(exemplos_descarte) < 8:
                exemplos_descarte.append(('sem_alternativas', idq, enunciado[:80], alts[:80]))
            continue
        tipo = 'multipla_escolha'
        g = gab.upper()
        if g not in {a['letra'].upper() for a in lista}:
            descartes['gabarito_fora'] += 1
            if len(exemplos_descarte) < 8:
                exemplos_descarte.append(('gabarito_fora', idq, g, str([a['letra'] for a in lista])))
            continue

    if len(enunciado) < 12:
        descartes['enunciado_curto'] += 1
        if len(exemplos_descarte) < 8:
            exemplos_descarte.append(('enunciado_curto', idq, repr(enunciado), alts[:80]))
        continue

    registros.append({
        'origem': 'Q' + idq,
        'disciplina': 'Língua Portuguesa',
        'enunciado': enunciado,
        'tipo': tipo,
        'gabarito': g,
        'alternativas': lista,
        'ano': ano,
    })

# ---------------- duplicados internos ----------------
def chave(r):
    return normalizar(r['enunciado']) + ' || ' + ' | '.join(
        a['letra'] + ')' + normalizar(a['texto']) for a in r['alternativas']
    )

vistos, unicos, dup_internos = {}, [], 0
for r in registros:
    k = chave(r)
    if k in vistos:
        dup_internos += 1
        continue
    vistos[k] = r
    unicos.append(r)

# ---------------- duplicados contra o banco ----------------
con = sqlite3.connect(f'file:{DB}?mode=ro', uri=True)
chaves_db = set()
for enun, alt in con.execute("""
    select q.enunciado, coalesce(group_concat(a.letra || ')' || a.texto, ' | '), '')
    from questoes q left join alternativas a on a.questao_id = q.id
    group by q.id
"""):
    chaves_db.add(normalizar(enun) + ' || ' + normalizar(alt))
con.close()

novos = [r for r in unicos if chave(r) not in chaves_db]
ja_existem = len(unicos) - len(novos)

json.dump(novos, open(SAIDA, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

print("=" * 60)
print("registros fechados por terminador :", sum(1 for _ in TERM.finditer(raw)))
print("parseados                         :", len(registros))
print("descartes                         :", dict(descartes))
print("duplicados dentro do arquivo      :", dup_internos)
print("unicos                            :", len(unicos))
print("ja existem no banco               :", ja_existem)
print("NOVOS a importar                  :", len(novos))
print("-" * 60)
print("por tipo (novos):", dict(Counter(r['tipo'] for r in novos)))
print("por ano  (novos):", dict(sorted(Counter(r['ano'] for r in novos).items())))
print("alternativas por questao:", dict(Counter(len(r['alternativas']) for r in novos)))
print("-" * 60)
semsuporte = sum(1 for r in novos if re.search(r'\b(texto|Texto)\s+\d?[A-Z]{0,3}\d?[A-Z]*\d', r['enunciado']))
print("citam texto de apoio numerado    :", semsuporte, "de", len(novos))
print("exemplos de descarte:")
for e in exemplos_descarte:
    print("   ", e)
print("\n3 primeiros novos:")
for r in novos[:3]:
    print(json.dumps(r, ensure_ascii=False)[:400])
