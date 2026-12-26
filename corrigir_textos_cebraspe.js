#!/usr/bin/env node
/**
 * Corrige os textos de apoio da CEBRASPE que não correspondem à questão.
 *
 * 1. Reassocia questões aos textos recuperados do caderno oficial
 *    (textos_recuperados_cebraspe.json): a questão deixa de apontar para o
 *    texto errado e passa a apontar para o texto certo.
 * 2. Remove os vínculos restantes quando o texto não tem as citações feitas
 *    na questão (trechos entre aspas) ou quando a questão cita uma linha que
 *    não existe no texto.
 *
 * Uso: node corrigir_textos_cebraspe.js <caminho-do-banco> [--dry]
 *
 * Antes de gravar, cria um backup do banco na mesma pasta.
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.argv[2];
const dry = process.argv.includes('--dry');

if (!dbPath) {
    console.error('Informe o caminho do banco.');
    process.exit(1);
}

const TITULO_CEBRASPE = 'Texto de apoio — CEBRASPE%';

const recuperados = JSON.parse(
    fs.readFileSync(path.join(__dirname, 'textos_recuperados_cebraspe.json'), 'utf8')
);

function normalizar(texto) {
    return String(texto ?? '')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[“”„‟"''`´]/g, '"')
        .replace(/\s+/g, ' ');
}

function linkSemCorrespondencia(linha) {
    const texto = normalizar(linha.conteudo);
    const questao = normalizar(`${linha.enunciado} ${linha.alternativas || ''}`);

    const citacoes = [...questao.matchAll(/"([^"]{3,60})"/g)]
        .map(m => m[1].trim())
        .filter(c => c.length >= 3);

    if (citacoes.length > 0 && !citacoes.some(c => texto.includes(c))) {
        return true;
    }

    const refs = [];
    for (const m of questao.matchAll(/\b(?:l\.|r\.|linhas?|linha)\s*(\d{1,3})(?:\s*e\s*(\d{1,3}))?/g)) {
        refs.push(Number(m[1]));
        if (m[2]) refs.push(Number(m[2]));
    }
    if (refs.length === 0) return false;

    const numeradas = [...linha.conteudo.matchAll(/^\s*(\d{1,3})\b/gm)].map(m => Number(m[1]));
    const maxLinha = numeradas.length
        ? Math.max(...numeradas)
        : linha.conteudo.split(/\n+/).filter(l => l.trim()).length;

    return Math.max(...refs) > maxLinha + 2;
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const linhas = db.prepare(`
    SELECT
        tb.id AS texto_id,
        tb.titulo,
        tb.conteudo,
        q.id AS questao_id,
        q.numero_original,
        q.enunciado,
        (
            SELECT GROUP_CONCAT(a.texto, ' ')
            FROM alternativas a
            WHERE a.questao_id = q.id
        ) AS alternativas
    FROM questoes_textos_base qtb
    INNER JOIN textos_base tb ON tb.id = qtb.texto_base_id
    INNER JOIN questoes q ON q.id = qtb.questao_id
    WHERE tb.titulo LIKE ?
`).all(TITULO_CEBRASPE);

const remover = [];
const textosAfetados = new Set();
const porTexto = new Map();

for (const linha of linhas) {
    if (!linkSemCorrespondencia(linha)) continue;
    remover.push({ textoId: linha.texto_id, questaoId: linha.questao_id });
    textosAfetados.add(linha.texto_id);
    if (!porTexto.has(linha.texto_id)) {
        porTexto.set(linha.texto_id, { titulo: linha.titulo, questoes: [] });
    }
    porTexto.get(linha.texto_id).questoes.push(linha.numero_original);
}

const questoesRecuperadas = new Set();
for (const item of recuperados) {
    for (const numero of item.questoes) {
        const q = db.prepare('SELECT id FROM questoes WHERE numero_original = ?').get(numero);
        if (q) questoesRecuperadas.add(q.id);
    }
}

console.log(`Vínculos CEBRASPE verificados: ${linhas.length}`);
console.log(`Vínculos a reassociar (texto recuperado): ${recuperados.map(r => r.questoes.length).reduce((a, b) => a + b, 0)}`);
for (const item of recuperados) {
    console.log(`+ ${item.questoes.join(', ')} -> ${item.titulo}`);
}
console.log(`Vínculos a remover (sem correspondência): ${remover.filter(r => !questoesRecuperadas.has(r.questaoId)).length}`);
for (const [id, grupo] of porTexto) {
    console.log(`- texto ${id} (${grupo.titulo}): ${grupo.questoes.length} questão(ões) — ex.: ${grupo.questoes.slice(0, 8).join(', ')}`);
}

if (dry) {
    console.log('DRY-RUN: nada foi gravado.');
    db.close();
    process.exit(0);
}

(async () => {
    const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
    const backupPath = path.join(
        path.dirname(path.resolve(dbPath)),
        `questoes_backup_textos_${carimbo}.db`
    );
    await db.backup(backupPath);
    console.log('Backup criado:', backupPath);

    const buscarTexto = db.prepare(
        'SELECT id FROM textos_base WHERE conteudo = ? AND IFNULL(titulo, \'\') = ? LIMIT 1'
    );
    const inserirTexto = db.prepare(
        'INSERT INTO textos_base (identificador, titulo, conteudo) VALUES (?, ?, ?)'
    );
    const buscarQuestao = db.prepare(
        'SELECT id FROM questoes WHERE numero_original = ?'
    );
    const excluirVinculosCebraspe = db.prepare(`
        DELETE FROM questoes_textos_base
        WHERE questao_id = ?
          AND texto_base_id IN (
              SELECT id FROM textos_base WHERE titulo LIKE ?
          )
    `);
    const excluirVinculo = db.prepare(
        'DELETE FROM questoes_textos_base WHERE questao_id = ? AND texto_base_id = ?'
    );
    const associar = db.prepare(
        'INSERT OR IGNORE INTO questoes_textos_base (questao_id, texto_base_id) VALUES (?, ?)'
    );
    const excluirTextoOrfao = db.prepare(
        'DELETE FROM textos_base WHERE id = ? AND NOT EXISTS (' +
        'SELECT 1 FROM questoes_textos_base qtb WHERE qtb.texto_base_id = textos_base.id)'
    );

    const transacao = db.transaction(() => {
        let reassociados = 0;

        for (const item of recuperados) {
            const existente = buscarTexto.get(item.conteudo, item.titulo);
            const textoId = existente
                ? existente.id
                : Number(inserirTexto.run(item.identificador || null, item.titulo, item.conteudo).lastInsertRowid);

            for (const numero of item.questoes) {
                const q = buscarQuestao.get(numero);
                if (!q) continue;

                const antigos = db.prepare(`
                    SELECT tb.id FROM questoes_textos_base qtb
                    INNER JOIN textos_base tb ON tb.id = qtb.texto_base_id
                    WHERE qtb.questao_id = ? AND tb.titulo LIKE ?
                `).all(q.id, TITULO_CEBRASPE);
                for (const antigo of antigos) textosAfetados.add(antigo.id);

                excluirVinculosCebraspe.run(q.id, TITULO_CEBRASPE);
                associar.run(q.id, textoId);
                reassociados++;
            }
        }

        let removidos = 0;
        for (const item of remover) {
            if (questoesRecuperadas.has(item.questaoId)) continue;
            const info = excluirVinculo.run(item.questaoId, item.textoId);
            removidos += info.changes;
        }

        for (const textoId of textosAfetados) {
            excluirTextoOrfao.run(textoId);
        }

        return { reassociados, removidos };
    });

    const resultado = transacao();

    const restantes = db.prepare(
        'SELECT COUNT(*) AS total FROM questoes_textos_base'
    ).get().total;
    console.log(`Questões reassociadas: ${resultado.reassociados}`);
    console.log(`Vínculos removidos: ${resultado.removidos}`);
    console.log(`Vínculos restantes: ${restantes}`);
    db.close();
})().catch(erro => {
    console.error(erro);
    try { db.close(); } catch (_) {}
    process.exit(1);
});
