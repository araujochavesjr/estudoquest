"""Recalcula as revisoes antigas de 1 dia para o novo esquema de intervalos.

Regra:
- acertos_seguidos >= 1 recebem o intervalo novo (3, 7, 15, 30, 60 dias);
- acertos_seguidos = 0 (erro) continua em 1 dia, que ja e o valor do esquema novo;
- acertos_seguidos, total_revisoes e ultima_revisao nao mudam (historico preservado);
- a nova data e calculada a partir da ultima revisao, nao de hoje.

Uso: .venv/Scripts/python.exe recalcular_revisoes.py
"""

import os
import sqlite3
import tempfile
from datetime import datetime

INTERVALOS = [3, 7, 15, 30, 60]

DB_PATH = os.path.join(
    os.environ['APPDATA'], 'bancoquestoes', 'database', 'questoes.db'
)
SNAPSHOT_DIR = os.path.join(tempfile.gettempdir(), 'revisoes_verificacao', 'database')


def intervalo_para(acertos):
    if acertos <= 0:
        return 1
    return INTERVALOS[min(acertos - 1, len(INTERVALOS) - 1)]


def main():
    if not os.path.exists(DB_PATH):
        raise SystemExit(f'Banco nao encontrado: {DB_PATH}')

    marca = datetime.now().strftime('%Y-%m-%dT%H-%M-%S')
    backup_path = os.path.join(
        os.path.dirname(DB_PATH), f'questoes_backup_revisoes_{marca}.db'
    )

    origem = sqlite3.connect(DB_PATH, timeout=15)
    destino = sqlite3.connect(backup_path)
    origem.backup(destino)
    destino.close()
    print(f'Backup criado: {backup_path}')

    con = sqlite3.connect(DB_PATH, timeout=15)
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

    with con:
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

    print(f'\nRevisoes com intervalo 1 dia: {len(alvos)}')
    print(f'Recalculadas: {len(mudancas)}')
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

    # Snapshot consistente para a verificacao com o codigo do app.
    os.makedirs(SNAPSHOT_DIR, exist_ok=True)
    copia = sqlite3.connect(os.path.join(SNAPSHOT_DIR, 'questoes.db'))
    con.backup(copia)
    copia.close()

    con.close()
    print(f'\nSnapshot para verificacao: {SNAPSHOT_DIR}')


if __name__ == '__main__':
    main()
