"""Recalcula as revisoes antigas de 1 dia para o novo esquema de intervalos.

Regra:
- acertos_seguidos >= 1 recebem o intervalo novo (3, 7, 15, 30, 60 dias);
- acertos_seguidos = 0 (erro) continua em 1 dia, que ja e o valor do esquema novo;
- acertos_seguidos, total_revisoes e ultima_revisao nao mudam (historico preservado);
- a nova data e calculada a partir da ultima revisao, nao de hoje.

Uso:
    .venv/Scripts/python.exe recalcular_revisoes.py            # aplica no banco real
    .venv/Scripts/python.exe recalcular_revisoes.py --simular  # so mostra o que mudaria
    .venv/Scripts/python.exe recalcular_revisoes.py --db copia.db --simular

As revisoes ficam em usuario.db. Use --db para apontar para outra copia.
"""

import argparse
import os
import sqlite3
import tempfile
from datetime import datetime

INTERVALOS = [3, 7, 15, 30, 60]

DB_PATH = os.path.join(
    os.environ.get('APPDATA', ''), 'bancoquestoes', 'database', 'usuario.db'
)
SNAPSHOT_DIR = os.path.join(tempfile.gettempdir(), 'revisoes_verificacao', 'database')


def intervalo_para(acertos):
    if acertos <= 0:
        return 1
    return INTERVALOS[min(acertos - 1, len(INTERVALOS) - 1)]


def main():
    parser = argparse.ArgumentParser(
        description='Recalcula revisoes com intervalo de 1 dia para o novo esquema (3, 7, 15, 30, 60 dias).'
    )
    parser.add_argument('--db', default=DB_PATH, help='caminho do banco de revisoes (padrao: usuario.db do app)')
    parser.add_argument('--simular', action='store_true', help='apenas mostra as mudancas, sem gravar')
    args = parser.parse_args()

    db_path = args.db
    simular = args.simular

    if not os.path.exists(db_path):
        raise SystemExit(f'Banco nao encontrado: {db_path}')

    if not simular:
        marca = datetime.now().strftime('%Y-%m-%dT%H-%M-%S')
        backup_path = os.path.join(
            os.path.dirname(db_path), f'usuario_backup_revisoes_{marca}.db'
        )

        origem = sqlite3.connect(db_path, timeout=15)
        destino = sqlite3.connect(backup_path)
        origem.backup(destino)
        destino.close()
        print(f'Backup criado: {backup_path}')

    con = sqlite3.connect(db_path, timeout=15)
    con.row_factory = sqlite3.Row
    c = con.cursor()

    alvos = c.execute("""
        SELECT questao_id, proxima_revisao, intervalo_dias,
               acertos_seguidos, total_revisoes, ultima_revisao
        FROM revisoes
        WHERE intervalo_dias = 1
        ORDER BY questao_id
    """).fetchall()

    mudancas = []
    mantidas = []

    for linha in alvos:
        novo = intervalo_para(linha['acertos_seguidos'])

        if novo == linha['intervalo_dias']:
            mantidas.append((linha['questao_id'], novo))
            continue

        if linha['ultima_revisao']:
            nova_data = c.execute(
                "SELECT date(?, 'localtime', ?)",
                (linha['ultima_revisao'], f'+{novo} days')
            ).fetchone()[0]
        else:
            nova_data = c.execute(
                "SELECT date('now', 'localtime', ?)", (f'+{novo} days',)
            ).fetchone()[0]

        if not simular:
            c.execute("""
                UPDATE revisoes
                SET proxima_revisao = ?, intervalo_dias = ?
                WHERE questao_id = ?
            """, (nova_data, novo, linha['questao_id']))

        mudancas.append({
            'questao_id': linha['questao_id'],
            'intervalo_antes': linha['intervalo_dias'],
            'intervalo_depois': novo,
            'data_antes': linha['proxima_revisao'],
            'data_depois': nova_data,
            'acertos_seguidos': linha['acertos_seguidos'],
            'total_revisoes': linha['total_revisoes'],
            'ultima_revisao': linha['ultima_revisao'],
        })

    if not simular:
        con.commit()

    print(f'\nRevisoes com intervalo 1 dia: {len(alvos)}')
    print(f'{"Recalculadas" if not simular else "Recalculariam"}: {len(mudancas)}')
    print(f'Mantidas em 1 dia (erro): {len(mantidas)}')

    for item in mudancas:
        print(
            f"  questao {item['questao_id']}: "
            f"{item['data_antes']} ({item['intervalo_antes']} dia) -> "
            f"{item['data_depois']} ({item['intervalo_depois']} dias) | "
            f"acertos seguidos {item['acertos_seguidos']}, "
            f"total de revisoes {item['total_revisoes']}, "
            f"ultima revisao {item['ultima_revisao']}"
        )

    if simular:
        print('\nModo simular: nada foi gravado.')
    else:
        # Snapshot consistente para a verificacao com o codigo do app.
        os.makedirs(SNAPSHOT_DIR, exist_ok=True)
        copia = sqlite3.connect(os.path.join(SNAPSHOT_DIR, 'usuario.db'))
        con.backup(copia)
        copia.close()
        print(f'\nSnapshot para verificacao: {SNAPSHOT_DIR}')

    con.close()


if __name__ == '__main__':
    main()
