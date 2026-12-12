"""Revisa as disciplinas que ficaram com nome errado nas importacoes.

O problema: em varias importacoes o titulo da secao ou da capa virou
disciplina. Exemplos: "Conhecimentos", "Pedagogicos", "Ministerio da
Educacao...", ou uma frase inteira do cabecalho da prova.

Este script olha o enunciado de cada questao desses grupos e grava uma
disciplina util. Tambem corrige nomes que so mudam de caixa.

Uso:
    .venv/Scripts/python.exe revisar_disciplinas.py --simular
    .venv/Scripts/python.exe revisar_disciplinas.py
"""

import argparse
import csv
import os
import re
import sqlite3
from datetime import datetime

BANCO = os.path.join(
    os.environ['APPDATA'], 'bancoquestoes', 'database', 'questoes.db'
)

# Disciplinas que hoje nao servem para filtrar nada.
ALVOS = [
    'Conhecimentos',
    '-- Conhecimentos',
    'Pedagógicos',
    'Educação',
    'Fundamentos da Educação',
    'LEGISLAÇÃO',
    'ADMINISTRAÇÃO PÚBLICA',
    'Conhecimentos Específicos',
    'Conhecimentos Gerais',
    'Ministério da Educação Secretaria de Educação Profissional e Tecnológica',
    'Língua Portuguesa C da Rede Estadual de Ensino do Ceará – Realizada em 22 de Novembro',
]

# Nomes que existem em duplicidade com outra grafia.
RENOMEAR = {
    'Português': 'Língua Portuguesa',
    'ADMINISTRAÇÃO PÚBLICA': 'Administração Pública',
    'LEGISLAÇÃO': 'Legislação',
}

LITERATURA = [
    r'\bliteratur', r'\bpoema\b', r'\bpoesia\b', r'\bpoeta\b', r'\bconto\b',
    r'\bromance\b', r'\bcrônica\b', r'\bnarrador\b', r'\bverso\b',
    r'\bestrofe\b', r'\bromantismo\b', r'\brealismo\b', r'\bnaturalismo\b',
    r'\bparnasianismo\b', r'\bsimbolismo\b', r'\bmodernismo\b',
    r'\bbarroco\b', r'\barcadismo\b', r'\bmachado de assis\b',
    r'\bgregório de matos\b', r'\bcruz e souza\b', r'\bdrummond\b',
    r'\bguimarães rosa\b', r'\bclarice lispector\b', r'\bsoneto\b',
]

DADOS = [
    r'\bindicador', r'\binep\b', r'\bsaeb\b', r'\bspaece\b', r'\bpisa\b',
    r'\benem\b', r'\bidhm', r'\bcenso escolar\b', r'\btaxa de',
]

EDUCACAO = [
    r'\bbncc\b', r'\bpcn\b', r'\bldb\b', r'\bcurrículo\b', r'\bdidátic',
    r'\bescola\b', r'\bprofessor', r'\baluno', r'\bensino\b',
    r'\baprendizagem\b', r'\bavaliação\b', r'\bpedagógic', r'\bgestão escolar',
    r'\bprojeto político', r'\beducação inclusiva\b', r'\beja\b',
]

LEGISLACAO = [
    r'\blei n', r'\bdecreto', r'\bestatuto', r'\bconstituição\b',
    r'\bcódigo de ética\b', r'\bart\.\s*\d', r'\bservidor público\b',
]

EXPRESSOES = [
    ('Literatura', LITERATURA),
    ('Leitura e Interpretação de Dados e Indicadores Educacionais', DADOS),
    ('Legislação Educacional', LEGISLACAO),
    ('Educação Brasileira: Temas Educacionais e Pedagógicos', EDUCACAO),
    ('Língua Portuguesa', [
        r'\boração\b', r'\bconcordância\b', r'\bregência\b', r'\bcrase\b',
        r'\bsintaxe\b', r'\bcoesão\b', r'\bcoerência\b', r'\bverbo\b',
        r'\bpronome\b', r'\bpontuação\b', r'\bsemântica\b', r'\btexto\b',
        r'\bgênero', r'\bfunção da linguagem\b', r'\bvariação linguística\b',
    ]),
]

# Faixas da prova da SEDUC-CE 2026 (P1: 1-30, P2: 31-80).
FAIXAS_SEDUC = [
    ((1, 8), 'Educação Brasileira: Temas Educacionais e Pedagógicos'),
    ((9, 16), 'Administração Pública'),
    ((17, 24), 'Língua Portuguesa'),
    ((25, 30), 'Leitura e Interpretação de Dados e Indicadores Educacionais'),
    ((31, 80), 'Língua Portuguesa'),
]

# O livro importado virou uma disciplina unica, "Lingua Portuguesa/
# Linguistica". O assunto de cada questao ja separa o conteudo; aqui a
# disciplina passa a seguir esse assunto.
LIVRO = 'Língua Portuguesa/Linguística'

# So a teoria da linguagem vira disciplina propria. O assunto
# "Literatura" do livro e fraco (pega intertextualidade e tipos de
# discurso), entao essas questoes ficam em Lingua Portuguesa.
LIVRO_POR_ASSUNTO = {
    'Linguística': 'Linguística',
}

DISCIPLINA_SEDUC = (
    'Língua Portuguesa C da Rede Estadual de Ensino do Ceará – '
    'Realizada em 22 de Novembro'
)


def disciplina_por_conteudo(enunciado):
    texto = (enunciado or '').lower()
    melhor = 'Língua Portuguesa'
    melhor_ponto = 0

    for disciplina, termos in EXPRESSOES:
        ponto = sum(1 for termo in termos if re.search(termo, texto))
        if ponto > melhor_ponto:
            melhor = disciplina
            melhor_ponto = ponto

    return melhor


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--simular', action='store_true')
    parser.add_argument('--relatorio', default='revisao_disciplinas.csv')
    args = parser.parse_args()

    con = sqlite3.connect(BANCO, timeout=15)
    con.row_factory = sqlite3.Row
    c = con.cursor()

    mudancas = []

    for linha in c.execute(
        'SELECT id, disciplina, assunto, enunciado, numero_original, '
        'orgao, ano FROM questoes'
    ):
        antes = linha['disciplina'] or ''

        if antes == LIVRO:
            assunto = (linha['assunto'] or '').strip()
            depois = LIVRO_POR_ASSUNTO.get(assunto, 'Língua Portuguesa')
            motivo = f'assunto {assunto or "vazio"}'
        elif antes == DISCIPLINA_SEDUC:
            numero = int(linha['numero_original'] or 0)
            depois = 'Língua Portuguesa'
            for (inicio, fim), nome in FAIXAS_SEDUC:
                if inicio <= numero <= fim:
                    depois = nome
                    break
            motivo = f'faixa da questao {numero}'
        elif antes in RENOMEAR:
            depois = RENOMEAR[antes]
            motivo = 'nome padronizado'
        elif antes in ALVOS:
            depois = disciplina_por_conteudo(linha['enunciado'])
            motivo = 'conteudo do enunciado'
        else:
            continue

        if depois != antes:
            mudancas.append({
                'id': linha['id'],
                'antes': antes,
                'depois': depois,
                'motivo': motivo,
            })

    resumo = {}
    for item in mudancas:
        chave = (item['antes'], item['depois'])
        resumo[chave] = resumo.get(chave, 0) + 1

    print(f'Alteracoes propostas: {len(mudancas)}\n')
    for (antes, depois), total in sorted(
        resumo.items(), key=lambda item: -item[1]
    ):
        print(f'{total:6d}  {antes[:52]!r} -> {depois!r}')

    if args.simular:
        print('\nSimulacao: nada foi gravado.')
        con.close()
        return

    marca = datetime.now().strftime('%Y-%m-%dT%H-%M-%S')
    backup = os.path.join(
        os.path.dirname(BANCO), f'questoes_backup_disciplinas_{marca}.db'
    )
    destino = sqlite3.connect(backup)
    con.backup(destino)
    destino.close()
    print(f'\nBackup: {backup}')

    with open(args.relatorio, 'w', newline='', encoding='utf-8-sig') as arquivo:
        escritor = csv.DictWriter(arquivo, fieldnames=['id', 'antes', 'depois', 'motivo'])
        escritor.writeheader()
        escritor.writerows(mudancas)
    print(f'Relatorio: {os.path.abspath(args.relatorio)}')

    with con:
        for item in mudancas:
            c.execute(
                'UPDATE questoes SET disciplina = ? WHERE id = ?',
                (item['depois'], item['id'])
            )

    print(f'Questoes atualizadas: {len(mudancas)}')

    print('\nDisciplinas depois da revisao:')
    for nome, total in c.execute(
        'SELECT disciplina, COUNT(*) FROM questoes GROUP BY disciplina ORDER BY 2 DESC'
    ):
        print(f'{total:6d}  {nome}')

    con.close()


if __name__ == '__main__':
    main()
