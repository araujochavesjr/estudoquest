"""Importa as questoes do conjunto Alvorada-bench para o banco do app.

Fonte: HenriqueGodoy/Alvorada-bench (Hugging Face, licenca MIT).
Arquivo: questions_data.csv com enunciado, alternativas A-E, gabarito,
materia, prova e ano.

Uso:
    .venv/Scripts/python.exe importar_alvorada_bench.py --simular
    .venv/Scripts/python.exe importar_alvorada_bench.py

O modo --simular nao grava nada. Nas duas execucoes o banco e lido do
caminho padrao do app (%APPDATA%/bancoquestoes/database/questoes.db).
"""

import argparse
import csv
import os
import sqlite3

CAMPOS = ['alternative_a', 'alternative_b', 'alternative_c',
          'alternative_d', 'alternative_e']
LETRAS = ['A', 'B', 'C', 'D', 'E']

DISCIPLINAS = {
    'português': 'Língua Portuguesa',
    'ciências humanas': 'Ciências Humanas',
    'ciências humanas e suas tecnologias': 'Ciências Humanas',
    'ciências da natureza': 'Ciências da Natureza',
    'ciências da natureza e suas tecnologias': 'Ciências da Natureza',
    'linguagens, códigos e suas tecnologias': 'Linguagens',
    'tecnologias da informação': 'Tecnologia da Informação',
}

BANCO = os.path.join(os.environ['APPDATA'], 'bancoquestoes',
                     'database', 'questoes.db')
CSV_PADRAO = os.path.join(os.environ.get('TEMP', ''), 'alvorada_questions.csv')


def normalizar(texto):
    return ' '.join(str(texto or '').split()).strip().lower()


def disciplina_de(materia):
    chave = normalizar(materia)
    return DISCIPLINAS.get(chave, str(materia).strip())


def ler_linhas(caminho):
    with open(caminho, newline='', encoding='utf-8') as arquivo:
        return list(csv.DictReader(arquivo))


def preparar(linhas):
    """Remove linhas invalidas e repeticoes do proprio conjunto."""
    validas = []
    vistas = set()
    ignoradas = {'sem_alternativa': 0, 'sem_gabarito': 0, 'repetida_no_csv': 0}

    for linha in linhas:
        if any(not linha[campo].strip() for campo in CAMPOS):
            ignoradas['sem_alternativa'] += 1
            continue
        if linha['correct_answer'].strip().lower() not in 'abcde':
            ignoradas['sem_gabarito'] += 1
            continue

        chave = normalizar(linha['question_statement'])
        if chave in vistas:
            ignoradas['repetida_no_csv'] += 1
            continue
        vistas.add(chave)

        validas.append(linha)

    return validas, ignoradas


def obter_prova(cursor, linha):
    exam_name = linha['exam_name'].strip()
    banca = linha['exam_type'].strip().upper()
    ano = int(linha['exam_year'])

    achada = cursor.execute("""
        SELECT id FROM provas
        WHERE instituicao = ? AND banca = ? AND ano = ?
    """, (exam_name, banca, ano)).fetchone()

    if achada:
        return achada[0]

    cursor.execute("""
        INSERT INTO provas (instituicao, banca, ano)
        VALUES (?, ?, ?)
    """, (exam_name, banca, ano))

    return cursor.lastrowid


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--csv', default=CSV_PADRAO)
    parser.add_argument('--db', default=BANCO)
    parser.add_argument('--simular', action='store_true')
    args = parser.parse_args()

    linhas = ler_linhas(args.csv)
    validas, ignoradas = preparar(linhas)

    con = sqlite3.connect(args.db)
    cur = con.cursor()

    existentes = {}
    for questao_id, disciplina, enunciado in cur.execute(
        "SELECT id, disciplina, enunciado FROM questoes"
    ):
        existentes.setdefault(
            (normalizar(disciplina), normalizar(enunciado)), []
        ).append(questao_id)

    alternativas_conhecidas = {}
    for questao_id, texto in cur.execute(
        "SELECT questao_id, texto FROM alternativas ORDER BY letra"
    ):
        alternativas_conhecidas.setdefault(questao_id, []).append(
            normalizar(texto)
        )

    importadas = 0
    duplicadas = 0
    por_disciplina = {}

    def gravar():
        nonlocal importadas, duplicadas
        for linha in validas:
            disciplina = disciplina_de(linha['subject'])
            enunciado = linha['question_statement'].strip()
            alternativas = [
                linha[campo].strip() for campo in CAMPOS
            ]
            gabarito = linha['correct_answer'].strip().upper()

            chave = (normalizar(disciplina), normalizar(enunciado))
            candidatas = existentes.get(chave, [])
            assinatura = [normalizar(a) for a in alternativas]
            repetida = any(
                alternativas_conhecidas.get(questao_id) == assinatura
                for questao_id in candidatas
            )
            if repetida:
                duplicadas += 1
                continue

            prova_id = obter_prova(cur, linha)

            cur.execute("""
                INSERT INTO questoes (
                    disciplina, assunto, enunciado, gabarito, tipo,
                    prova_id, numero_original, status, ordem,
                    banca, orgao, ano
                ) VALUES (?, ?, ?, ?, 'multipla_escolha', ?, ?,
                          'valida', ?, ?, ?, ?)
            """, (
                disciplina,
                '',
                enunciado,
                gabarito,
                prova_id,
                linha['question_number'].strip(),
                int(linha['question_number']) if linha['question_number'].isdigit() else None,
                linha['exam_type'].strip().upper(),
                linha['exam_name'].strip(),
                int(linha['exam_year']),
            ))
            questao_id = cur.lastrowid

            for letra, texto in zip(LETRAS, alternativas):
                cur.execute(
                    "INSERT INTO alternativas (questao_id, letra, texto)"
                    " VALUES (?, ?, ?)",
                    (questao_id, letra, texto)
                )

            existentes.setdefault(chave, []).append(questao_id)
            alternativas_conhecidas[questao_id] = assinatura
            importadas += 1
            por_disciplina[disciplina] = por_disciplina.get(disciplina, 0) + 1

    if args.simular:
        con.close()
        print('SIMULACAO (nada gravado)')
    else:
        con.execute("BEGIN")
        try:
            gravar()
            con.commit()
        except Exception:
            con.rollback()
            raise
        con.close()
        print(f'Banco: {args.db}')

    print(f'Linhas no CSV: {len(linhas)}')
    print(f'Linhas validas: {len(validas)}')
    print(f'Ignoradas: {ignoradas}')
    print(f'Importadas: {importadas}')
    print(f'Duplicadas no banco: {duplicadas}')
    for disciplina, total in sorted(por_disciplina.items(),
                                    key=lambda item: -item[1]):
        print(f'  {disciplina}: {total}')


if __name__ == '__main__':
    main()
