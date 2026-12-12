#!/usr/bin/env node
/**
 * Importa questoes_cespe_portugues.json no banco do BancoQuestoes.
 * Uso: node importar_cespe_json.js <caminho-do-banco> [--dry]
 *
 * Segue as convencoes de database/database.js:
 *   - gabarito em maiuscula para multipla escolha ("C") e "Certo"/"Errado" para C/E
 *   - questoes de certo/errado nao recebem linhas em `alternativas`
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

const questoes = JSON.parse(fs.readFileSync('questoes_cespe_portugues.json', 'utf8'));
const db = new Database(dbPath);

function normalizar(s) {
    return (s || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\*\*/g, '').replace(/`/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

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
        numero_original, secao, status, pagina_inicio, pagina_fim, ordem, imagens
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'valida', NULL, NULL, ?, NULL)
`);
const inserirAlternativa = db.prepare(
    'INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)'
);

const stats = { inseridas: 0, duplicadas: 0, erro: 0 };

const executar = db.transaction(() => {
    let ordem = 1;
    for (const q of questoes) {
        const chave = normalizar(q.enunciado) + ' || ' +
            normalizar(q.alternativas.map(a => a.letra + ')' + a.texto).join(' | '));

        if (existentes.has(chave)) { stats.duplicadas++; continue; }
        existentes.add(chave);

        try {
            const r = inserirQuestao.run(
                q.disciplina || 'Língua Portuguesa',
                null,
                q.enunciado,
                q.gabarito,
                q.tipo,
                q.origem,
                'CEBRASPE/CEPRASPE — Português (CSV importado)',
                ordem++
            );
            const id = Number(r.lastInsertRowid);
            for (const a of q.alternativas) {
                inserirAlternativa.run(id, a.letra, a.texto);
            }
            stats.inseridas++;
        } catch (e) {
            stats.erro++;
            if (stats.erro <= 5) console.error('erro em', q.origem, e.message);
        }
    }
});

if (dry) {
    console.log('DRY-RUN: nada seria gravado.');
    const jaTem = questoes.filter(q => existentes.has(
        normalizar(q.enunciado) + ' || ' + normalizar(q.alternativas.map(a => a.letra + ')' + a.texto).join(' | '))
    )).length;
    console.log('registros no JSON:', questoes.length, '| ja no banco:', jaTem);
} else {
    executar();
    console.log(stats);
}

const total = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
const alts = db.prepare('SELECT COUNT(*) c FROM alternativas').get().c;
const orfas = db.prepare(
    'SELECT COUNT(*) c FROM alternativas a LEFT JOIN questoes q ON q.id = a.questao_id WHERE q.id IS NULL'
).get().c;
const porTipo = db.prepare('SELECT tipo, COUNT(*) c FROM questoes GROUP BY tipo').all();
console.log({ total, alts, orfas, porTipo });
db.close();
