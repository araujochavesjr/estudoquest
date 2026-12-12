"""Revisa o assunto "Literatura": separa em grupos e tira o que nao e literatura.

O assunto "Literatura" juntava tres coisas: escolas literarias, autores e
obras, e teoria do texto. Este script divide o assunto e devolve ao
classificador de lingua portuguesa as questoes que nao tem sinal literario.

Uso:
    .venv/Scripts/python.exe revisar_assunto_literatura.py --simular
    .venv/Scripts/python.exe revisar_assunto_literatura.py
"""

import argparse
import csv
import os
import re
import sqlite3
from datetime import datetime

from classificar_portugues import classificar

BANCO = os.path.join(
    os.environ['APPDATA'], 'bancoquestoes', 'database', 'questoes.db'
)

GRUPOS = [
    ('Literatura - Afro-brasileira e Indígena', [
        r'afro-brasileir', r'literatura negra', r'literatura indígena',
        r'escritor(?:a)? indígena', r'escritor(?:a)? negro',
        r'poesia negra', r'oralidade indígena',
    ]),
    ('Literatura - Escolas Literárias', [
        r'\bbarroco\b', r'\barcadismo\b', r'\bromantismo\b', r'\brealismo\b',
        r'\bnaturalismo\b', r'\bparnasianismo\b', r'\bsimbolismo\b',
        r'\bmodernismo\b', r'\bpré-modernismo\b', r'\bescola literária\b',
        r'\bgeração de 45\b', r'\bconcretismo\b', r'\btrovadorismo\b',
        r'\bhumanismo\b', r'\bclassicismo\b', r'\bquinhentismo\b',
    ]),
    ('Literatura - Autores e Obras', [
        r'machado de assis', r'gregório de matos', r'cruz e souza',
        r'olavo bilac', r'drummond', r'guimarães rosa', r'clarice lispector',
        r'cecilia meireles', r'cecília meireles', r'coelho neto',
        r'euclides da cunha', r'josé de alencar', r'aurélia\b',
        r'obras representativas', r'prosa literária',
        r'josé de alencar', r'aluísio azevedo', r'graciliano ramos',
        r'jorge amado', r'fernando pessoa', r'lima barreto', r'mário de andrade',
        r'oswald de andrade', r'manuel bandeira', r'cecília meireles',
        r'joão cabral', r'vinicius de moraes', r'raquel de queiroz',
        r'iracema\b', r'marília de dirceu', r'quincas borba', r'dom casmurro',
        r'grande sertão', r'vidas secas', r'a hora da estrela',
        r'memórias póstumas', r'o cortiço\b', r'capitães da areia',
        r'canção do exílio', r'viagens na minha terra',
    ]),
    ('Literatura - Teoria Literária', [
        r'\bnarrador\b', r'\bfoco narrativo\b', r'\beu lírico\b', r'\bverso\b',
        r'\bestrofe\b', r'\brima\b', r'\bgênero literário\b',
        r'\bliterariedade\b', r'\bintertextualidade\b', r'\bcarnavalizaç',
        r'\bpoema\b', r'\bpoesia\b', r'\bpoeta\b', r'\bconto\b',
        r'\bcrônica\b', r'\bromance\b', r'\benredo\b', r'\bprotagonista\b',
        r'\bpersonage', r'\bsoneto\b', r'\bobra literária\b',
        r'\bprosa\b', r'\bleitura literária\b', r'\bletramento literário\b',
        r'\bformação de leitores\b',
        r'\btexto literário\b', r'\bliteratura brasileira\b',
        r'\bliteratura portuguesa\b', r'\bliteratura africana\b',
        r'\banálise literária\b',
    ]),
]

# Marcas de prova de lingua portuguesa. Sem sinal literario no
# enunciado, essas questoes saem de Literatura.
MARCA_LINGUA = [
    r'\baspectos linguísticos\b', r'\bestruturas linguísticas\b',
    r'\bsentidos do texto\b', r'\breescrita\b', r'\bconcordância\b',
    r'\bregência\b', r'\bcrase\b', r'\bpontuação\b', r'\bcoesão\b',
    r'\bcoerência\b', r'\bfunção da linguagem\b', r'\bfiguras? de linguagem\b',
    r'\btipologia textual\b', r'\btipo textual\b', r'\binferência\b',
    r'\bpressuposto\b', r'\bambiguidade\b', r'\bsemântica\b',
]


def grupo_do_enunciado(enunciado):
    texto = (enunciado or '').lower()

    # Escolas e autores valem sempre.
    for grupo, termos in GRUPOS[:3]:
        if any(re.search(termo, texto) for termo in termos):
            return grupo, 'sinal literario no enunciado'

    grupo, termos = GRUPOS[3]
    tem_sinal = any(re.search(termo, texto) for termo in termos)

    if tem_sinal:
        return grupo, 'teoria ou texto literario'

    # Sem sinal literario, so sai de Literatura se o enunciado pede algo
    # de prova de lingua portuguesa. O resto fica, para nao perder texto
    # literario sem marcador.
    if any(re.search(termo, texto) for termo in MARCA_LINGUA):
        if re.search(r'\btipologia textual\b|\btipo textual\b', texto):
            return 'Gêneros e Tipologia Textual', 'tema de lingua portuguesa'

        resultado = classificar(enunciado)

        if resultado == 'Literatura':
            resultado = 'Interpretação de Texto'

        return resultado, 'tema de lingua portuguesa'

    return grupo, 'texto literario sem marcador'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--simular', action='store_true')
    parser.add_argument('--relatorio', default='revisao_assunto_literatura.csv')
    args = parser.parse_args()

    con = sqlite3.connect(BANCO, timeout=15)
    c = con.cursor()

    linhas = c.execute("""
        SELECT id, disciplina, assunto, enunciado
        FROM questoes WHERE assunto = 'Literatura'
    """).fetchall()

    mudancas = []
    for qid, disciplina, assunto, enunciado in linhas:
        depois, motivo = grupo_do_enunciado(enunciado)
        if depois != assunto:
            mudancas.append({
                'id': qid,
                'disciplina': disciplina,
                'antes': assunto,
                'depois': depois,
                'motivo': motivo,
            })

    resumo = {}
    for item in mudancas:
        resumo[item['depois']] = resumo.get(item['depois'], 0) + 1

    print(f'Questoes com assunto Literatura: {len(linhas)}')
    print(f'Alteracoes propostas: {len(mudancas)}\n')
    for depois, total in sorted(resumo.items(), key=lambda item: -item[1]):
        print(f'{total:5d}  {depois}')

    if args.simular:
        print('\nSimulacao: nada foi gravado.')
        con.close()
        return

    marca = datetime.now().strftime('%Y-%m-%dT%H-%M-%S')
    backup = os.path.join(
        os.path.dirname(BANCO), f'questoes_backup_literatura_{marca}.db'
    )
    destino = sqlite3.connect(backup)
    con.backup(destino)
    destino.close()
    print(f'\nBackup: {backup}')

    with open(args.relatorio, 'w', newline='', encoding='utf-8-sig') as arquivo:
        escritor = csv.DictWriter(
            arquivo, fieldnames=['id', 'disciplina', 'antes', 'depois', 'motivo']
        )
        escritor.writeheader()
        escritor.writerows(mudancas)
    print('Relatorio:', os.path.abspath(args.relatorio))

    with con:
        for item in mudancas:
            c.execute(
                'UPDATE questoes SET assunto = ? WHERE id = ?',
                (item['depois'], item['id'])
            )

    print(f'Assuntos atualizados: {len(mudancas)}')
    print('\nAssuntos de literatura depois da revisao:')
    for nome, total in c.execute("""
        SELECT assunto, COUNT(*) FROM questoes
        WHERE assunto LIKE 'Literatura%'
        GROUP BY assunto ORDER BY 2 DESC
    """):
        print(f'{total:5d}  {nome}')

    con.close()


if __name__ == '__main__':
    main()
