#!/usr/bin/env node
/**
 * Importa _coleta/livro11k.json (extraido do OCR de "11.000 questoes
 * comentadas", Saraiva, 2013) no banco do BancoQuestoes.
 *
 * Uso: node importar_livro11k.js <caminho-do-banco> [--dry]
 *
 * Segue as convencoes de importar_cespe_json.js:
 *   - gabarito em maiuscula para multipla escolha ("C") e "Certo"/"Errado" para C/E
 *   - questoes de certo/errado nao recebem linhas em `alternativas`
 *   - prova_id NULL, numero_original com a origem, secao fixa do livro
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.argv[2];
const dry = process.argv.includes('--dry');

if (!dbPath) {
    console.error('informe o caminho do banco');
    process.exit(1);
}

const raiz = __dirname;
const questoes = JSON.parse(
    fs.readFileSync(path.join(raiz, '_coleta', 'livro11k.json'), 'utf8')
);

const SECAO = '11.000 Questões Comentadas (Saraiva, 2013) — OCR';
const PREFIXO = 'L11K';

function normalizar(s) {
    return (s || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function chaveDe(q) {
    const alts = (q.alternativas || [])
        .map(a => a.letra + ')' + a.texto)
        .join(' | ');
    return normalizar(q.enunciado) + ' || ' + normalizar(alts);
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const existentes = new Set(
    db.prepare(`
        SELECT q.enunciado, COALESCE(GROUP_CONCAT(a.letra || ')' || a.texto, ' | '), '') AS alts
        FROM questoes q LEFT JOIN alternativas a ON a.questao_id = q.id
        GROUP BY q.id
    `).all().map(r => normalizar(r.enunciado) + ' || ' + normalizar(r.alts))
);

const inserirQuestao = db.prepare(`
    INSERT INTO questoes (
        disciplina, assunto, enunciado, gabarito, tipo, prova_id,
        numero_original, secao, status, pagina_inicio, pagina_fim, ordem,
        banca, orgao, ano, cargo
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'valida', NULL, NULL, ?, ?, ?, ?, ?)
`);
const inserirAlternativa = db.prepare(
    'INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)'
);

const stats = {
    lidas: questoes.length,
    inseridas: 0,
    duplicadas: 0,
    sem_gabarito: 0,
    erro: 0
};

const vistos = new Set();
const ordemBase = db.prepare('SELECT COALESCE(MAX(ordem), 0) m FROM questoes').get().m;

const executar = db.transaction(() => {
    let ordem = ordemBase + 1;

    for (let i = 0; i < questoes.length; i++) {
        const q = questoes[i];

        if (!q.gabarito || !q.enunciado) {
            stats.sem_gabarito++;
            continue;
        }

        const alternativas = (q.alternativas || []).map((a, k) => ({
            letra: String(a.letra || String.fromCharCode(65 + k)).toUpperCase(),
            texto: String(a.texto || '').trim()
        }));

        const chave = normalizar(q.enunciado) + ' || ' +
            normalizar(alternativas.map(a => a.letra + ')' + a.texto).join(' | '));

        if (vistos.has(chave) || existentes.has(chave)) {
            stats.duplicadas++;
            continue;
        }
        vistos.add(chave);

        try {
            const resultado = inserirQuestao.run(
                q.disciplina || 'Direito',
                q.assunto || null,
                q.enunciado,
                q.gabarito,
                q.tipo,
                `${PREFIXO}-${String(i + 1).padStart(4, '0')}`,
                SECAO,
                ordem++,
                q.banca || null,
                q.orgao || null,
                q.ano || null,
                q.cargo || null
            );

            const id = Number(resultado.lastInsertRowid);

            for (const a of alternativas) {
                inserirAlternativa.run(id, a.letra, a.texto);
            }

            stats.inseridas++;
        } catch (e) {
            stats.erro++;
            if (stats.erro <= 5) console.error('erro no item', i + 1, e.message);
        }
    }
});

if (dry) {
    const jaNoBanco = questoes.filter(q => {
        const alts = (q.alternativas || []).map(a => a.letra + ')' + a.texto).join(' | ');
        return existentes.has(normalizar(q.enunciado) + ' || ' + normalizar(alts));
    }).length;

    console.log('DRY-RUN: nada seria gravado.');
    console.log('questoes no JSON:', questoes.length, '| ja no banco:', jaNoBanco);
} else {
    executar();
    console.log(stats);
}

const total = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
const alts = db.prepare('SELECT COUNT(*) c FROM alternativas').get().c;
const orfas = db.prepare(
    'SELECT COUNT(*) c FROM alternativas a LEFT JOIN questoes q ON q.id = a.questao_id WHERE q.id IS NULL'
).get().c;
const doLivro = db.prepare(
    `SELECT COUNT(*) c FROM questoes WHERE numero_original LIKE '${PREFIXO}-%'`
).get().c;

console.log({ total, alts, orfas, questoes_do_livro: doLivro });
db.close();
