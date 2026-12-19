# -*- coding: utf-8 -*-
"""
Extrai questões do dataset Hugging Face bsvaz/banco-de-questoes.

Fonte: https://huggingface.co/datasets/bsvaz/banco-de-questoes
Subset usado: "texto" (Parquet de ~22 MB, sem imagens).

Uso:
    .venv/Scripts/python.exe extrair_hf_questoes.py
    .venv/Scripts/python.exe extrair_hf_questoes.py --parquet caminho.parquet --saida pasta
    .venv/Scripts/python.exe extrair_hf_questoes.py --min-confianca 80

O script lê o Parquet, separa questões objetivas (múltipla escolha e
certo/errado) com gabarito oficial, sem duplicatas, e grava CSVs no
formato aceito pelo botão "Importar CSV" do EstudoQuest:
    enunciado, a, b, c, d, e, gabarito, tipo, disciplina, assunto,
    banca, ano, secao, numero_original, numero
"""
import argparse
import collections
import csv
import os
import re
import sys
import unicodedata
import urllib.request

URL_PARQUET = (
    'https://huggingface.co/datasets/bsvaz/banco-de-questoes/resolve/main/'
    'texto/train-00000-of-00001.parquet'
)

MATERIAS = {
    'matematica': 'Matemática',
    'fisica': 'Física',
    'quimica': 'Química',
    'portugues': 'Língua Portuguesa',
    'biologia': 'Biologia',
    'historia': 'História',
    'geografia': 'Geografia',
    'ingles': 'Inglês',
    'espanhol': 'Espanhol',
    'literatura': 'Literatura',
    'filosofia': 'Filosofia',
    'sociologia': 'Sociologia',
    'frances': 'Francês',
    'artes': 'Artes',
    'educacao_fisica': 'Educação Física',
    'alemao': 'Alemão',
}

PREFIXO_NUMERO = re.compile(
    r'^\s*(?:QUEST[ÃA]O\s*)?\d{1,3}\s*(?:[-–—.)]\s*|\s+)',
    re.I
)

CABECALHO = [
    'enunciado', 'a', 'b', 'c', 'd', 'e', 'gabarito', 'tipo',
    'disciplina', 'assunto', 'banca', 'ano', 'secao', 'numero_original',
    'numero'
]


def limpar(texto):
    return re.sub(r'[ \t]+', ' ', texto or '').strip()


def limpar_alternativa(texto):
    return re.sub(r'\s+', ' ', texto or '').strip()


def marcadores(texto, letra):
    marcas = list(re.finditer(
        r'(?m)^[ \t]*\(?' + letra + r'\)[ \t]*', texto, re.I
    ))
    if not marcas:
        marcas = list(re.finditer(
            r'(?:^|\s)\(?' + letra + r'\)\s+', texto, re.I
        ))
    return marcas


def detectar_letras(texto):
    for padrao in (
        r'(?m)^[ \t]*\(?([A-Ea-e])\)[ \t]*',
        r'(?:^|\s)\(?([A-Ea-e])\)\s+'
    ):
        letras = {m.upper() for m in re.findall(padrao, texto)}
        if letras == set('ABCD'):
            return list('ABCD')
        if letras == set('ABCDE'):
            return list('ABCDE')
    return None


def extrair_multipla_escolha(texto, letras_coluna, gabarito):
    texto = (texto or '').replace('\r\n', '\n').replace('\r', '\n')
    if not texto.strip():
        return None

    letras = [str(l).strip().upper() for l in (letras_coluna or []) if str(l).strip()]
    if set(letras) not in (set('ABCD'), set('ABCDE')):
        letras = detectar_letras(texto)

    if not letras:
        return None

    gabarito = str(gabarito or '').strip().upper()
    if gabarito not in letras:
        return None

    posicoes = {}
    for letra in letras:
        marcas = marcadores(texto, letra)
        if not marcas:
            return None
        posicoes[letra] = marcas[-1]

    ordenadas = sorted(posicoes.items(), key=lambda item: item[1].start())
    inicios = [marca.start() for _, marca in ordenadas]

    enunciado = PREFIXO_NUMERO.sub('', texto[:inicios[0]], count=1)
    enunciado = limpar(enunciado)

    if len(enunciado) < 10:
        return None

    alternativas = []
    for indice, (letra, marca) in enumerate(ordenadas):
        fim = inicios[indice + 1] if indice + 1 < len(inicios) else len(texto)
        conteudo = limpar_alternativa(texto[marca.end():fim])
        if len(conteudo) < 2:
            return None
        alternativas.append([letra, conteudo])

    return enunciado, alternativas


def extrair_certo_errado(texto, gabarito):
    texto = limpar((texto or '').replace('\r\n', '\n'))
    gabarito = str(gabarito or '').strip().upper()

    if gabarito not in ('C', 'E'):
        return None

    texto = PREFIXO_NUMERO.sub('', texto, count=1).strip()
    if len(texto) < 20:
        return None

    return texto, 'Certo' if gabarito == 'C' else 'Errado'


def nome_disciplina(materias, banca_nome):
    for materia in materias or []:
        nome = MATERIAS.get(str(materia).lower())
        if nome:
            return nome
    return 'Geral'


def baixar_parquet(destino):
    os.makedirs(os.path.dirname(destino) or '.', exist_ok=True)
    print(f'Baixando {URL_PARQUET} ...')
    urllib.request.urlretrieve(URL_PARQUET, destino)
    print(f'Salvo em {destino}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--parquet', default=None, help='Parquet já baixado')
    parser.add_argument('--saida', default='_coleta/hf_questoes_csv',
                        help='Pasta dos CSVs gerados')
    parser.add_argument('--min-confianca', type=int, default=80,
                        help='Confiança mínima do texto extraído (0-100)')
    args = parser.parse_args()

    try:
        import pyarrow.parquet as pq
    except ImportError:
        print('Falta o pyarrow. Instale com: .venv/Scripts/python.exe -m pip install pyarrow')
        sys.exit(1)

    parquet = args.parquet
    if not parquet:
        parquet = os.path.join(args.saida, 'texto.parquet')
        if not os.path.exists(parquet):
            baixar_parquet(parquet)

    tabela = pq.read_table(parquet)
    dados = tabela.to_pydict()
    col = lambda nome: dados[nome]

    por_disciplina = collections.defaultdict(list)
    contagem = collections.Counter()
    ignoradas = collections.Counter()

    for i in range(tabela.num_rows):
        formato = col('formato')[i]
        if formato not in ('multipla_escolha', 'certo_errado'):
            ignoradas['formato'] += 1
            continue
        if col('duplicata_de')[i]:
            ignoradas['duplicata'] += 1
            continue
        if (
            col('gabarito_situacao')[i] != 'oficial'
            or not col('gabarito')[i]
            or not col('tem_gabarito')[i]
        ):
            ignoradas['sem_gabarito'] += 1
            continue
        if (col('confianca_texto')[i] or 0) < args.min_confianca:
            ignoradas['confianca'] += 1
            continue
        if 'fim_cortado' in (col('flags')[i] or []):
            ignoradas['fim_cortado'] += 1
            continue

        texto = col('curadoria')[i] or col('texto')[i]
        material = col('materias')[i]
        banca_nome = col('banca_nome')[i] or col('banca')[i] or ''
        disciplina = nome_disciplina(material, banca_nome)
        ano = col('ano')[i]
        identificador = col('id')[i]
        nivel = col('nivel')[i] or ''

        questao = None

        if formato == 'multipla_escolha':
            resultado = extrair_multipla_escolha(
                texto, col('alternativas')[i], col('gabarito')[i]
            )
            if not resultado:
                ignoradas['texto_mc'] += 1
                continue
            enunciado, alternativas = resultado
            letras = {letra: conteudo for letra, conteudo in alternativas}
            questao = {
                'enunciado': enunciado,
                'a': letras.get('A', ''),
                'b': letras.get('B', ''),
                'c': letras.get('C', ''),
                'd': letras.get('D', ''),
                'e': letras.get('E', ''),
                'gabarito': str(col('gabarito')[i]).strip().upper(),
                'tipo': 'multipla_escolha'
            }
        else:
            resultado = extrair_certo_errado(texto, col('gabarito')[i])
            if not resultado:
                ignoradas['texto_ce'] += 1
                continue
            enunciado, gabarito = resultado
            questao = {
                'enunciado': enunciado,
                'a': '', 'b': '', 'c': '', 'd': '', 'e': '',
                'gabarito': gabarito,
                'tipo': 'certo_errado'
            }

        questao.update({
            'disciplina': disciplina,
            'assunto': '',
            'banca': banca_nome,
            'ano': ano if ano else '',
            'secao': f'Banco HF (bsvaz) — {nivel} — {identificador}',
            'numero_original': identificador,
        })

        por_disciplina[disciplina].append(questao)
        contagem[formato] += 1

    os.makedirs(args.saida, exist_ok=True)

    total_gerado = 0
    for disciplina, questoes in sorted(
        por_disciplina.items(), key=lambda item: (-len(item[1]), item[0])
    ):
        sem_acento = ''.join(
            c for c in unicodedata.normalize('NFKD', disciplina.lower())
            if not unicodedata.combining(c)
        )
        slug = re.sub(r'[^a-z0-9]+', '_', sem_acento).strip('_')
        nome = f'hf_{slug}.csv'
        caminho = os.path.join(args.saida, nome)

        with open(caminho, 'w', encoding='utf-8-sig', newline='') as arquivo:
            escritor = csv.DictWriter(arquivo, fieldnames=CABECALHO)
            escritor.writeheader()
            for numero, questao in enumerate(questoes, start=1):
                linha = dict(questao)
                linha['numero'] = numero
                escritor.writerow(linha)

        total_gerado += len(questoes)
        print(f'{nome}: {len(questoes)} questões')

    print()
    print('Questões geradas:', total_gerado)
    print('Por formato:', dict(contagem))
    print('Ignoradas:', dict(ignoradas))
    print(f'CSVs em: {os.path.abspath(args.saida)}')


if __name__ == '__main__':
    main()
