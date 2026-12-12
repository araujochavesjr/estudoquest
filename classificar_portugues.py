"""Classifica por assunto as questoes de Portugues e Literatura do banco.

Muitas questoes importadas ficaram com assunto vazio, 'Diversos' ou 'Diverso'.
Este script le o enunciado e grava um assunto ligado aos blocos dos editais:
literatura, leitura, analise linguistica, semiotica, letramento e ensino.

Nao apaga assunto que ja tenha valor util. So muda vazio/Diversos/Diverso.

Uso:
    .venv/Scripts/python.exe classificar_portugues.py --simular
    .venv/Scripts/python.exe classificar_portugues.py
"""

import argparse
import os
import random
import re
import sqlite3
from datetime import datetime

DB_PATH = os.path.join(
    os.environ['APPDATA'], 'bancoquestoes', 'database', 'questoes.db'
)

DISCIPLINAS = (
    "disciplina LIKE '%Portugu%' OR disciplina LIKE '%Literat%' "
    "OR disciplina LIKE '%Linguística%'"
)

SUBSTITUIVEIS = ('', 'Diversos', 'Diverso')

# (categoria, [(expressao regular, peso), ...])
REGRAS = [
    ('Literatura', [
        (r'\bliteratur', 1), (r'\bliterári', 1), (r'\bpoema\b', 2),
        (r'\bpoesia\b', 2), (r'\bpoeta\b', 2), (r'\bconto\b', 1),
        (r'\bromance\b', 1), (r'\bcrônica\b', 1), (r'\bnarrador\b', 2),
        (r'\bpersonage', 1), (r'\bintertextualidade\b', 2),
        (r'\bbarroco\b', 3), (r'\barcadismo\b', 3), (r'\bromantismo\b', 3),
        (r'\brealismo\b', 3), (r'\bnaturalismo\b', 3),
        (r'\bparnasianismo\b', 3), (r'\bsimbolismo\b', 3),
        (r'\bmodernismo\b', 3), (r'\bpré-modernismo\b', 3),
        (r'\bmachado de assis\b', 3), (r'\bgregório de matos\b', 3),
        (r'\bcruz e souza\b', 3), (r'\balphonsus\b', 3),
        (r'\bdrummond\b', 3), (r'\bguimarães rosa\b', 3),
        (r'\bclarice lispector\b', 3), (r'\bjosé de alencar\b', 3),
        (r'\baluísio azevedo\b', 3), (r'\bmanoel de barros\b', 3),
        (r'\bcecilia meireles\b', 3), (r'\bcecília meireles\b', 3),
        (r'\bfernando pessoa\b', 3), (r'\blima barreto\b', 3),
        (r'\bgraciliano ramos\b', 3), (r'\bjorge amado\b', 3),
        (r'\bjoão cabral\b', 3), (r'\bvinicius de moraes\b', 3),
        (r'\bverso\b', 1), (r'\bestrofe\b', 1), (r'\brima\b', 1),
        (r'\bfoco narrativo\b', 2), (r'\btempo narrativo\b', 2),
    ]),
    ('Semiótica e Multimodalidade', [
        (r'\bsemiótica\b', 3), (r'\bsemiótic', 2), (r'\bmultimodal', 3),
        (r'\bhipertexto\b', 3), (r'\btirinha\b', 2), (r'\bcharge\b', 2),
        (r'\bcartum\b', 2), (r'\bgêneros digitais\b', 3),
        (r'\blinguagem não verbal\b', 2),
    ]),
    ('Letramento e Ensino', [
        (r'\bletramento\b', 3), (r'\bbncc\b', 3),
        (r'\bmediação de leitura\b', 3), (r'\bprática de ensino\b', 2),
        (r'\bcurrículo\b', 2), (r'\bdocumento curricular\b', 3),
        (r'\bsala de aula\b', 1), (r'\bdidátic', 1),
    ]),
    ('Variação Linguística', [
        (r'\bvariação linguística\b', 3), (r'\bvariaç(ão|ões) (de|da) língua\b', 2),
        (r'\bpreconceito linguístico\b', 3), (r'\bnorma culta\b', 2),
        (r'\bregistro (formal|informal|coloquial)\b', 2),
        (r'\blíngua falada\b', 1), (r'\blíngua escrita\b', 1),
        (r'\bsociolingu', 3),
    ]),
    ('Gêneros e Tipologia Textual', [
        (r'\bgênero', 2), (r'\btipologia textual\b', 3),
        (r'\bdissertativo', 2), (r'\bnarrativo\b', 2),
        (r'\bdescrição\b', 1), (r'\binjuntiv', 2),
        (r'\btextualidade\b', 2), (r'\bfunções da linguagem\b', 3),
    ]),
    ('Linguística', [
        (r'\banálise linguística\b', 3), (r'\bciência da linguagem\b', 3),
        (r'\bgramática gerativa\b', 3), (r'\bfonologi', 3), (r'\bfonétic', 3),
        (r'\bmorfossintaxe\b', 3), (r'\bpragmátic', 3),
        (r'\banálise do discurso\b', 3), (r'\baquisição da linguagem\b', 3),
        (r'\bsintaxe gerativa\b', 3), (r'\bgerativismo\b', 3),
        (r'\bsemântica formal\b', 3), (r'\blinguística textual\b', 3),
        (r'\bimplicatura\b', 3), (r'\bdeixis\b', 3),
        (r'\bfuncionalismo\b', 3), (r'\bestruturalismo\b', 3),
    ]),
    ('Coesão e Coerência', [
        (r'\bcoesão\b', 3), (r'\bcoerência\b', 3),
        (r'\breferenciação\b', 3), (r'\bconector', 2),
        (r'\belemento anafórico\b', 3), (r'\bretomada\b', 2),
        (r'\bretoma', 2), (r'\breferência\b', 2),
    ]),
    ('Semântica', [
        (r'\bsemântic', 2), (r'\bsinônim', 3), (r'\bantônim', 3),
        (r'\bhiperônim', 3), (r'\bhipônim', 3), (r'\bpolissem', 3),
        (r'\bconotação\b', 3), (r'\bdenotação\b', 3),
        (r'\bambiguidade\b', 2), (r'\bsentido figurado\b', 2),
        (r'\bsignificação das palavras\b', 3),
    ]),
    ('Sintaxe', [
        (r'\bsintaxe\b', 3), (r'\banálise sintática\b', 3),
        (r'\bsujeito\b', 2), (r'\bpredicado\b', 2),
        (r'\boração\b', 2), (r'\bperíodo compost', 3),
        (r'\bsubordina', 2), (r'\bcoordena', 2),
        (r'\btermos (da|essenciais da) oração\b', 3),
        (r'\badjunto adnominal\b', 3), (r'\bcomplemento nominal\b', 3),
        (r'\bobjeto (direto|indireto)\b', 2),
    ]),
    ('Concordância e Regência', [
        (r'\bconcordância\b', 3), (r'\bregência\b', 3),
        (r'\bcrase\b', 3), (r'\bcolocação (pronominal|dos pronomes)\b', 3),
        (r'\bpróclise\b', 3), (r'\bênclise\b', 3), (r'\bmesóclise\b', 3),
    ]),
    ('Morfologia', [
        (r'\bmorfologi', 3), (r'\bclasse (de palavras|gramatical)\b', 3),
        (r'\bsubstantivo\b', 2), (r'\badjetivo\b', 2), (r'\badvérbio\b', 2),
        (r'\bverbo\b', 1), (r'\bpronome\b', 2), (r'\bconjunção\b', 2),
        (r'\bpreposição\b', 2),         (r'\bformação (de|das) palavras\b', 3),
        (r'\bderivação\b', 2), (r'\bparassintétic', 3),
        (r'\bafixo', 2), (r'\bradical\b', 1),
        (r'\bprefixo\b', 2), (r'\bsufixo\b', 2),
    ]),
    ('Ortografia e Acentuação', [
        (r'\bortografia\b', 3), (r'\bacentuação\b', 3),
        (r'\bacento', 2), (r'\bhífen\b', 3), (r'\bgrafia\b', 2),
        (r'\bacordo ortográfico\b', 3),
    ]),
    ('Pontuação', [
        (r'\bpontuação\b', 3), (r'\bvírgula\b', 3), (r'\bponto e vírgula\b', 3),
        (r'\bdois-pontos\b', 2),
    ]),
]

PADRAO = 'Interpretação de Texto'


def classificar(enunciado):
    texto = (enunciado or '').lower()
    melhor = PADRAO
    melhor_ponto = 0

    for categoria, termos in REGRAS:
        ponto = 0
        for expressao, peso in termos:
            if re.search(expressao, texto):
                ponto += peso
        if ponto > melhor_ponto:
            melhor = categoria
            melhor_ponto = ponto

    return melhor


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--simular', action='store_true')
    parser.add_argument('--amostra', type=int, default=3)
    args = parser.parse_args()

    if not os.path.exists(DB_PATH):
        raise SystemExit(f'Banco nao encontrado: {DB_PATH}')

    con = sqlite3.connect(DB_PATH, timeout=15)
    con.row_factory = sqlite3.Row
    c = con.cursor()

    linhas = c.execute(f"""
        SELECT id, disciplina, assunto, enunciado
        FROM questoes
        WHERE ({DISCIPLINAS})
          AND COALESCE(TRIM(assunto), '') IN ('', 'Diversos', 'Diverso')
    """).fetchall()

    print(f'Questoes sem assunto util: {len(linhas)}')

    por_categoria = {}
    novos = []
    for linha in linhas:
        categoria = classificar(linha['enunciado'])
        por_categoria.setdefault(categoria, []).append(linha['id'])
        novos.append((categoria, linha['id']))

    print('\nDistribuicao calculada:')
    for categoria, ids in sorted(por_categoria.items(), key=lambda x: -len(x[1])):
        print(f'  {len(ids):6d}  {categoria}')

    random.seed(7)
    print('\nAmostra para conferencia:')
    for categoria, ids in sorted(por_categoria.items()):
        for qid in random.sample(ids, min(args.amostra, len(ids))):
            texto = c.execute(
                'SELECT enunciado FROM questoes WHERE id = ?', (qid,)
            ).fetchone()[0]
            resumo = ' '.join((texto or '').split())[:160]
            print(f'  [{categoria}] {qid}: {resumo}')

    if args.simular:
        print('\nSimulacao: nada foi gravado.')
        con.close()
        return

    marca = datetime.now().strftime('%Y-%m-%dT%H-%M-%S')
    backup = os.path.join(
        os.path.dirname(DB_PATH), f'questoes_backup_assuntos_{marca}.db'
    )
    destino = sqlite3.connect(backup)
    con.backup(destino)
    destino.close()
    print(f'\nBackup criado: {backup}')

    with con:
        c.executemany(
            'UPDATE questoes SET assunto = ? WHERE id = ?', novos
        )

    print(f'Assuntos gravados: {len(novos)}')

    print('\nConferencia depois da gravacao:')
    for categoria, total in c.execute(f"""
        SELECT assunto, COUNT(*) FROM questoes
        WHERE ({DISCIPLINAS})
        GROUP BY assunto ORDER BY 2 DESC
    """):
        print(f'  {total:6d}  {categoria}')

    con.close()


if __name__ == '__main__':
    main()
