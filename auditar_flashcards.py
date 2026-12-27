"""Confere se o topico de cada flashcard existe no conteudo dos materiais.

Uso:
    python auditar_flashcards.py             # apenas relatorio
    python auditar_flashcards.py --corrigir  # marca fonte: null nos suspeitos
    python auditar_flashcards.py --db copia.db
"""

import argparse
import re
import sqlite3
import unicodedata
from pathlib import Path

RAIZ = Path(__file__).resolve().parent
ARQUIVO_FLASHCARDS = RAIZ / 'src' / 'js' / 'flashcards-data.js'

FONTES = {
    'Língua Portuguesa': 'Fernando Pestana - A Gramática para Concursos.pdf',
    'Ética e Legislação': 'apostila_seduc_ce_2018.pdf',
    'Educação': 'apostila_seduc_ce_2018.pdf',
    'Linguística': 'apostila_seduc_ce_2018.pdf',
    'Literatura Brasileira': 'apostila_seduc_ce_2018.pdf',
}


def normalizar(texto):
    return unicodedata.normalize('NFKD', texto or '').encode(
        'ascii', 'ignore'
    ).decode().lower()


def caminho_banco():
    import os
    appdata = os.environ.get('APPDATA')
    if appdata:
        candidato = Path(appdata) / 'bancoquestoes' / 'database' / 'questoes.db'
        if candidato.exists():
            return candidato
    return RAIZ / 'database' / 'questoes.db'


def texto_do_pdf_local(nome):
    caminho = RAIZ / nome
    if not caminho.exists():
        return None

    import shutil
    import subprocess

    executavel = shutil.which('pdftotext')
    if executavel:
        try:
            resultado = subprocess.run(
                [executavel, '-layout', str(caminho), '-'],
                capture_output=True, timeout=120
            )
            if resultado.returncode == 0:
                texto = resultado.stdout.decode('utf-8', errors='replace')
                paginas = texto.split('\f')
                return normalizar(' '.join(paginas[3:]))
        except Exception:
            pass

    try:
        import pdfplumber
    except ImportError:
        return None
    partes = []
    with pdfplumber.open(str(caminho)) as pdf:
        for indice, pagina in enumerate(pdf.pages):
            if indice < 3:
                continue
            partes.append(pagina.extract_text() or '')
    return normalizar(' '.join(partes))


def ler_flashcards(texto):
    cartoes = []

    for encontrado in re.finditer(r"\{\s*id:'([^']*)'", texto):
        inicio = encontrado.start()
        profundidade = 0
        cursor = inicio
        while cursor < len(texto):
            if texto[cursor] == '{':
                profundidade += 1
            elif texto[cursor] == '}':
                profundidade -= 1
                if profundidade == 0:
                    break
            cursor += 1
        bloco = texto[inicio:cursor + 1]
        ident = re.search(r"id:'([^']*)'", bloco)
        area = re.search(r"area:'([^']*)'", bloco)
        topico = re.search(r"topico:'([^']*)'", bloco)
        if ident and area and topico:
            cartoes.append({
                'id': ident.group(1),
                'area': area.group(1),
                'topico': topico.group(1),
                'trecho': bloco,
            })

    return cartoes


def main():
    parser = argparse.ArgumentParser(
        description='Confere se o topico de cada flashcard existe no conteudo dos materiais.'
    )
    parser.add_argument('--corrigir', action='store_true', help='marca fonte: null nos suspeitos')
    parser.add_argument('--db', default=None, help='caminho do banco (padrao: banco real do app)')
    args = parser.parse_args()

    corrigir = args.corrigir

    if not ARQUIVO_FLASHCARDS.exists():
        print('Arquivo de flashcards nao encontrado.')
        sys.exit(1)

    texto = ARQUIVO_FLASHCARDS.read_text(encoding='utf-8')
    cartoes = ler_flashcards(texto)

    conexao = sqlite3.connect(str(args.db or caminho_banco()))

    suspeitos = []

    for cartao in cartoes:
        if "fonte: null" in cartao['trecho']:
            continue

        fonte = FONTES.get(cartao['area'])
        if not fonte:
            continue

        corpo = texto_do_pdf_local(fonte)

        if corpo is None:
            linhas = conexao.execute(
                'SELECT id, total_paginas FROM materiais WHERE nome_arquivo = ?',
                (fonte,)
            ).fetchall()

            if not linhas and fonte == 'apostila_seduc_ce_2018.pdf':
                linhas = conexao.execute(
                    "SELECT id, total_paginas FROM materiais "
                    "WHERE nome_arquivo LIKE '%SEDUC%' OR titulo LIKE '%SEDUC%' "
                    "ORDER BY id LIMIT 1"
                ).fetchall()

            if not linhas:
                suspeitos.append(cartao)
                continue

            material_id = linhas[0][0]
            paginas = conexao.execute(
                'SELECT numero, texto FROM material_paginas WHERE material_id = ?',
                (material_id,)
            ).fetchall()

            corpo = normalizar(' '.join(
                t for n, t in paginas if n >= 4
            ))

        palavras = [
            w for w in re.split(r'\W+', normalizar(cartao['topico']))
            if len(w) > 3
        ]

        no_corpo = all(w in corpo for w in palavras) if palavras else True

        if not no_corpo:
            suspeitos.append(cartao)
            print(f"SUSPEITO {cartao['id']}: {cartao['topico']}")

    conexao.close()

    print(f'{len(cartoes)} flashcards verificados, {len(suspeitos)} suspeito(s).')

    if corrigir and suspeitos:
        for cartao in suspeitos:
            novo = cartao['trecho'].replace(
                f"id:'{cartao['id']}'",
                f"id:'{cartao['id']}', fonte: null",
                1,
            )
            texto = texto.replace(cartao['trecho'], novo, 1)
        ARQUIVO_FLASHCARDS.write_text(texto, encoding='utf-8')
        print('Arquivo atualizado com fonte: null nos suspeitos.')


if __name__ == '__main__':
    main()
