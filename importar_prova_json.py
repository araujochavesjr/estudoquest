"""Importa para o banco do app um JSON gerado pelo importador de PDF.

O JSON vem de importador/importador_pdf.py e traz instituicao, banca, ano
e disciplina na chave "identificacao", mais a lista "questoes".

Uso:
    .venv/Scripts/python.exe importar_prova_json.py --json prova.json --simular
    .venv/Scripts/python.exe importar_prova_json.py --json prova.json \
        --cargo "Professor EBTT - Lingua Portuguesa e Literatura Brasileira"
"""

import argparse
import json
import os
import sqlite3
from datetime import datetime

BANCO = os.path.join(
    os.environ['APPDATA'], 'bancoquestoes', 'database', 'questoes.db'
)
LETRAS = 'ABCDE'


def normalizar(texto):
    return ' '.join(str(texto or '').split()).strip().lower()


def obter_prova(cur, instituicao, banca, ano, cargo):
    achada = cur.execute("""
        SELECT id FROM provas
        WHERE instituicao = ? AND banca = ? AND ano = ?
    """, (instituicao, banca, ano)).fetchone()
    if achada:
        return achada[0]

    cur.execute("""
        INSERT INTO provas (instituicao, banca, ano, cargo)
        VALUES (?, ?, ?, ?)
    """, (instituicao, banca, ano, cargo))
    return cur.lastrowid


def ler_gabarito(caminho, indice=None, filtro=''):
    """Le um JSON de gabarito e devolve {numero: letra}.

    O JSON vem de importador_pdf.py --gabarito. O bloco pode ser
    escolhido pelo indice ou por partes do titulo separadas por "|".
    """

    dados = json.load(open(caminho, encoding='utf-8'))
    blocos = dados.get('blocos') or []
    if not blocos:
        return {}

    if filtro:
        partes = [
            parte.strip().lower()
            for parte in filtro.split('|') if parte.strip()
        ]
        achados = [
            bloco for bloco in blocos
            if all(
                parte in (bloco.get('titulo') or '').lower()
                for parte in partes
            )
        ]
        if len(achados) != 1:
            raise SystemExit(
                'O filtro %r achou %d blocos. Use --gabarito-bloco.'
                % (filtro, len(achados))
            )
        bloco = achados[0]
    elif indice is None:
        bloco = max(blocos, key=lambda item: item.get('total') or 0)
    else:
        bloco = blocos[indice]

    return {
        item['numero']: item['letra'].upper()[:1]
        for item in bloco.get('respostas') or []
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--json', required=True)
    parser.add_argument('--gabarito-json', default='')
    parser.add_argument('--gabarito-bloco', type=int, default=None)
    parser.add_argument('--gabarito-titulo', default='')
    parser.add_argument('--cargo', default='')
    parser.add_argument('--db', default=BANCO)
    parser.add_argument('--simular', action='store_true')
    args = parser.parse_args()

    dados = json.load(open(args.json, encoding='utf-8'))
    ident = dados.get('identificacao') or {}
    instituicao = (ident.get('instituicao') or '').strip()
    banca = (ident.get('banca') or '').strip()
    ano = int(ident.get('ano') or 0)
    disciplina = (ident.get('disciplina') or '').strip() or 'Língua Portuguesa'
    cargo = args.cargo or disciplina

    externo = (
        ler_gabarito(
            args.gabarito_json, args.gabarito_bloco, args.gabarito_titulo
        )
        if args.gabarito_json else {}
    )

    validas = []
    for questao in dados['questoes']:
        enunciado = (questao.get('enunciado') or '').strip()
        alternativas = questao.get('alternativas') or []
        letras = {(item.get('letra') or '').upper() for item in alternativas}
        gabarito = (questao.get('gabarito') or '').strip().upper()[:1]
        if gabarito not in letras:
            gabarito = externo.get(questao.get('numero'), '')
        if not enunciado or len(alternativas) < 4 or gabarito not in LETRAS:
            continue
        # A disciplina pode mudar dentro do caderno (secoes de legislacao
        # e conhecimentos pedagogicos, por exemplo).
        disciplina_questao = (questao.get('disciplina') or '').strip() or disciplina
        validas.append(
            (questao, enunciado, alternativas, gabarito, disciplina_questao)
        )

    con = sqlite3.connect(args.db, timeout=15)
    cur = con.cursor()

    existentes = {}
    for qid, disc, enun in cur.execute(
        'SELECT id, disciplina, enunciado FROM questoes'
    ):
        existentes.setdefault(
            (normalizar(disc), normalizar(enun)), []
        ).append(qid)

    importadas = 0
    duplicadas = 0

    def gravar():
        nonlocal importadas, duplicadas
        prova_id = obter_prova(cur, instituicao, banca, ano, cargo)
        for questao, enunciado, alternativas, gabarito, disciplina_item in validas:
            chave = (normalizar(disciplina_item), normalizar(enunciado))
            if chave in existentes:
                duplicadas += 1
                continue

            cur.execute("""
                INSERT INTO questoes (
                    disciplina, assunto, enunciado, gabarito, tipo,
                    prova_id, numero_original, status, ordem,
                    banca, orgao, ano, cargo
                ) VALUES (?, '', ?, ?, 'multipla_escolha', ?, ?,
                          'valida', ?, ?, ?, ?, ?)
            """, (
                disciplina_item, enunciado, gabarito, prova_id,
                str(questao.get('numero') or ''),
                questao.get('numero'),
                banca, instituicao, ano, cargo,
            ))
            questao_id = cur.lastrowid

            for index, alternativa in enumerate(alternativas):
                letra = (alternativa.get('letra') or LETRAS[index]).upper()
                texto = (alternativa.get('texto') or '').strip()
                cur.execute(
                    'INSERT INTO alternativas (questao_id, letra, texto)'
                    ' VALUES (?, ?, ?)', (questao_id, letra, texto)
                )

            existentes.setdefault(chave, []).append(questao_id)
            importadas += 1

    print(f'Questoes no JSON: {len(dados["questoes"])}')
    print(f'Validas: {len(validas)}')

    if args.simular:
        con.close()
        print('SIMULACAO: nada gravado.')
        return

    marca = datetime.now().strftime('%Y-%m-%dT%H-%M-%S')
    backup = os.path.join(
        os.path.dirname(args.db), f'questoes_backup_prova_{marca}.db'
    )
    destino = sqlite3.connect(backup)
    con.backup(destino)
    destino.close()
    print(f'Backup: {backup}')

    con.execute('BEGIN')
    try:
        gravar()
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()

    print(f'Importadas: {importadas}')
    print(f'Duplicadas: {duplicadas}')


if __name__ == '__main__':
    main()
