# -*- coding: utf-8 -*-
"""
Extrai questões do dataset Hugging Face Larxel/healthqa-br.

Fonte: https://huggingface.co/datasets/Larxel/healthqa-br
Licença: CC BY 4.0. Citação: D'addario AMV. HealthQA-BR (arXiv:2506.21578).
O Parquet tem 5.632 questões de Revalida, Enare Residência Médica e
Enare Multiprofissional.

O campo `question` guarda o enunciado e as alternativas no formato
    'A': 'texto'
    'B': 'texto'
e o campo `answer` traz a letra correta. Há questões com 4 ou 5 alternativas.

Uso:
    .venv/Scripts/python.exe extrair_healthqa.py
    .venv/Scripts/python.exe extrair_healthqa.py --parquet caminho.parquet --saida pasta

Gera um CSV por fonte, no formato aceito pelo botão "Importar CSV" do
EstudoQuest:
    enunciado, a, b, c, d, e, gabarito, tipo, disciplina, assunto,
    banca, ano, secao, numero_original, numero
"""
import argparse
import collections
import csv
import os
import re
import unicodedata
import urllib.request

URL_PARQUET = (
    'https://huggingface.co/datasets/Larxel/healthqa-br/resolve/main/'
    'healthqa-br.parquet'
)
PARQUET_PADRAO = os.path.join('_coleta', 'healthqa', 'healthqa-br.parquet')
SAIDA_PADRAO = os.path.join('_coleta', 'healthqa_csv')

CABECALHO = [
    'enunciado', 'a', 'b', 'c', 'd', 'e', 'gabarito', 'tipo',
    'disciplina', 'assunto', 'banca', 'ano', 'secao', 'numero_original',
    'numero'
]

MARCA = re.compile(r"(?m)^[ \t]*'([A-E])'[ \t]*:[ \t]*'")
MENCAO_FIGURA = re.compile(r'[Ff]igura|[Ii]magem|[Gg]ráfico|[Tt]abela')


def baixar_se_nao_existir(caminho):
    if os.path.exists(caminho) and os.path.getsize(caminho) > 0:
        return
    os.makedirs(os.path.dirname(os.path.abspath(caminho)), exist_ok=True)
    print('Baixando', URL_PARQUET)
    urllib.request.urlretrieve(URL_PARQUET, caminho)


def limpar_enunciado(texto):
    texto = (texto or '').replace('\r\n', '\n').replace('\r', '\n')
    linhas = [re.sub(r'[ \t]+', ' ', linha).strip() for linha in texto.split('\n')]
    texto = '\n'.join(linhas)
    texto = re.sub(r'\n{3,}', '\n\n', texto)
    return texto.strip()


def limpar_alternativa(texto):
    return re.sub(r'\s+', ' ', texto or '').strip()


def separar_question(question):
    texto = (question or '').replace('\r\n', '\n').replace('\r', '\n')
    marcas = list(MARCA.finditer(texto))
    if not marcas:
        return None, None, 'sem_alternativas'
    enunciado = limpar_enunciado(texto[:marcas[0].start()])
    alternativas = {}
    for i, marca in enumerate(marcas):
        letra = marca.group(1)
        inicio = marca.end()
        fim = marcas[i + 1].start() if i + 1 < len(marcas) else len(texto)
        bruto = texto[inicio:fim].strip()
        if not bruto.endswith("'"):
            return None, None, 'alternativa_sem_fechamento'
        alternativas[letra] = limpar_alternativa(bruto[:-1])
    return enunciado, alternativas, None


def montar_questao(linha):
    enunciado, alternativas, motivo = separar_question(linha.get('question'))
    if motivo:
        return None, motivo
    if not enunciado:
        return None, 'enunciado_vazio'

    letras = ''.join(sorted(alternativas))
    if letras not in ('ABCD', 'ABCDE'):
        return None, 'alternativas_fora_do_padrao'
    if any(not alternativas[letra] for letra in letras):
        return None, 'alternativa_vazia'

    gabarito = str(linha.get('answer') or '').strip().upper()
    if gabarito not in letras:
        return None, 'gabarito_invalido'

    fonte = str(linha.get('source') or '').strip()
    identificador = str(linha.get('id') or '').strip()
    ano = linha.get('year')
    group = str(linha.get('group') or '').strip()

    questao = {
        'enunciado': enunciado,
        'a': alternativas.get('A', ''),
        'b': alternativas.get('B', ''),
        'c': alternativas.get('C', ''),
        'd': alternativas.get('D', ''),
        'e': alternativas.get('E', ''),
        'gabarito': gabarito,
        'tipo': 'multipla_escolha',
        'disciplina': 'Saúde',
        'assunto': group or 'Geral',
        'banca': fonte,
        'ano': int(ano) if ano else '',
        'secao': f'Banco HealthQA-BR — {fonte} — {identificador}',
        'numero_original': identificador
    }
    return questao, None


def slug(texto):
    sem_acento = ''.join(
        c for c in unicodedata.normalize('NFKD', texto.lower())
        if not unicodedata.combining(c)
    )
    return re.sub(r'[^a-z0-9]+', '_', sem_acento).strip('_')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--parquet', default=PARQUET_PADRAO)
    parser.add_argument('--saida', default=SAIDA_PADRAO)
    args = parser.parse_args()

    baixar_se_nao_existir(args.parquet)

    import pyarrow.parquet as pq
    linhas = pq.read_table(args.parquet).to_pylist()

    por_fonte = collections.defaultdict(list)
    ignoradas = collections.Counter()
    por_ano = collections.Counter()
    por_assunto = collections.Counter()
    quatro_alternativas = 0
    mencionam_figura = 0
    duplicadas = {}
    conflitos = []

    for linha in linhas:
        questao, motivo = montar_questao(linha)
        if motivo:
            ignoradas[motivo] += 1
            continue

        chave = (
            questao['enunciado'],
            questao['a'], questao['b'], questao['c'], questao['d'], questao['e']
        )
        if chave in duplicadas:
            anterior = duplicadas[chave]
            ignoradas['duplicada'] += 1
            if anterior['gabarito'] != questao['gabarito']:
                conflitos.append((
                    anterior['numero_original'],
                    questao['numero_original'],
                    anterior['gabarito'],
                    questao['gabarito']
                ))
            continue
        duplicadas[chave] = questao

        if not questao['e']:
            quatro_alternativas += 1
        if MENCAO_FIGURA.search(questao['enunciado'] + ' ' + ' '.join(
            questao[letra] for letra in 'abcde'
        )):
            mencionam_figura += 1
        por_ano[questao['ano']] += 1
        por_assunto[questao['assunto']] += 1
        por_fonte[questao['banca']].append(questao)

    os.makedirs(args.saida, exist_ok=True)

    total = 0
    for fonte, questoes in sorted(por_fonte.items()):
        questoes.sort(key=lambda q: (q['ano'] or 0, q['assunto'], q['numero_original']))
        nome = f"healthqa_{slug(fonte)}.csv"
        caminho = os.path.join(args.saida, nome)
        with open(caminho, 'w', encoding='utf-8-sig', newline='') as arquivo:
            escritor = csv.DictWriter(arquivo, fieldnames=CABECALHO)
            escritor.writeheader()
            for numero, questao in enumerate(questoes, start=1):
                linha = dict(questao)
                linha['numero'] = numero
                escritor.writerow(linha)
        total += len(questoes)
        print(f'{nome}: {len(questoes)} questões')

    print()
    print('Linhas lidas:', len(linhas))
    print('Questões geradas:', total)
    print('Ignoradas:', dict(ignoradas))
    print('Com 4 alternativas:', quatro_alternativas)
    print('Citam figura/imagem/gráfico/tabela:', mencionam_figura)
    print('Por ano:', dict(sorted(por_ano.items())))
    print('Assuntos:', len(por_assunto))
    print('Conflitos de gabarito em duplicadas:', conflitos)
    print('CSVs em:', os.path.abspath(args.saida))


if __name__ == '__main__':
    main()
