#!/usr/bin/env node
/**
 * Revisa os vínculos entre questões e textos de apoio e remove os que não
 * correspondem à questão.
 *
 * Regras:
 *  1. Texto com itens no rótulo (ex.: "texto-33-e-34", "Texto 33 e 34") só
 *     pode ficar ligado às questões desses itens, salvo se o enunciado citar
 *     o texto pelo nome.
 *  2. Texto sem conteúdo real (ex.: "Pregunta 4") é removido.
 *  3. Texto de apoio sem nenhuma relação com a questão: não há palavra
 *     significativa em comum entre o texto e o enunciado/alternativas, e o
 *     enunciado não cita texto, excerto, trecho, autor etc.
 *
 * Uso: node revisar_textos_base.js <caminho-do-banco> [--dry]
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

const PALAVRAS_VAZIAS = new Set((
    'a o e de da do das dos em no na nos nas um uma uns umas para por com sem ' +
    'que se nao mais como mas seu sua seus suas ao aos as os the of and to in ' +
    'is it on for with as by at from or an be this that'
).split(' '));

const RE_REFERENCIA = /\b(texto|excerto|trecho|passagem|tirinha|charge|tira|reportagem|artigo|cr[oô]nica|poema|poesia|obra|autor|autora|escritor|escritora|narrador|personagem|protagonista|eu-l[ií]rico|entrevista|not[ií]cia|quadrinho|cartum)\b/i;

const RE_TEXTO_LIXO = /^\s*(pregunta|quest[ãa]o|question|item)\s+\d+[.:]?\s*$/i;

function normalizar(texto) {
    return String(texto ?? '')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ');
}

function palavras(texto) {
    return new Set(
        normalizar(texto).split(/\s+/)
            .filter(palavra => palavra.length >= 5 && !PALAVRAS_VAZIAS.has(palavra))
    );
}

function itensDoTexto(texto) {
    const fontes = [texto.identificador, texto.titulo];
    for (const fonte of fontes) {
        const m = /(\d{1,3})\s*(?:-|\s)\s*e\s*(?:-|\s)?\s*(\d{1,3})/i
            .exec(String(fonte || '').trim());
        if (m) return new Set([Number(m[1]), Number(m[2])]);
    }
    return null;
}

function linkSemRelacao(texto, questao) {
    const titulo = String(texto.titulo || '').toLowerCase();
    const identificador = String(texto.identificador || '').toLowerCase();
    const enunciado = String(questao.enunciado || '');
    const citacao = [titulo, identificador.replace(/-/g, ' ')]
        .filter(Boolean)
        .some(nome => nome.length >= 6 && enunciado.toLowerCase().includes(nome));

    if (citacao) return false;
    if (RE_REFERENCIA.test(enunciado)) return false;

    const textoQuestao = `${enunciado} ${questao.alternativas || ''}`;
    const palavrasTexto = palavras(texto.conteudo);
    const palavrasQuestao = palavras(textoQuestao);
    const proprios = new Set(
        (textoQuestao.match(/\b[A-ZÀ-Ý][A-Za-zÀ-ÿ]{4,}\b/g) || [])
            .map(palavra => normalizar(palavra).trim())
    );

    let comuns = 0;

    for (const palavra of palavrasQuestao) {
        if (!palavrasTexto.has(palavra)) continue;
        comuns++;
        // Nome próprio em comum (personagem, autor, obra) é evidência forte.
        if (proprios.has(palavra)) return false;
    }

    // Questões que citam o texto nas alternativas compartilham várias palavras.
    return comuns < 4;
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const linhas = db.prepare(`
    SELECT
        tb.id AS texto_id,
        tb.identificador,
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
`).all();

const remover = [];
const porTexto = new Map();

for (const linha of linhas) {
    const conteudo = String(linha.conteudo || '').trim();
    const itens = itensDoTexto(linha);
    let motivo = null;

    if (RE_TEXTO_LIXO.test(conteudo) || conteudo.length < 40) {
        motivo = 'texto sem conteúdo';
    } else if (itens) {
        const numero = Number.parseInt(linha.numero_original, 10);
        const en = normalizar(linha.enunciado);
        const cita = [...itens].every(n => en.includes(String(n))) &&
            /texto/i.test(linha.enunciado || '');
        if (!itens.has(numero) && !cita) motivo = 'item fora do rótulo do texto';
    } else if (linkSemRelacao({ ...linha, conteudo }, linha)) {
        motivo = 'texto sem relação com a questão';
    }

    if (!motivo) continue;

    remover.push({
        textoId: linha.texto_id,
        questaoId: linha.questao_id,
        motivo
    });

    const chave = linha.texto_id;
    if (!porTexto.has(chave)) {
        porTexto.set(chave, {
            identificador: linha.identificador || '(sem identificador)',
            titulo: linha.titulo || '',
            motivo,
            total: 0,
            questoes: []
        });
    }
    const grupo = porTexto.get(chave);
    grupo.total++;
    if (grupo.questoes.length < 8) grupo.questoes.push(linha.numero_original);
}

const resumoPorMotivo = {};
for (const item of remover) {
    resumoPorMotivo[item.motivo] = (resumoPorMotivo[item.motivo] || 0) + 1;
}

console.log(`Vínculos verificados: ${linhas.length}`);
console.log(`Vínculos a remover: ${remover.length}`);
console.log(resumoPorMotivo);
for (const grupo of porTexto.values()) {
    console.log(
        `- texto ${grupo.identificador} (${grupo.titulo}): ${grupo.total} `
        + `questão(ões) — ${grupo.motivo} — ex.: ${grupo.questoes.join(', ')}`
    );
}

if (dry) {
    console.log('DRY-RUN: nada foi gravado.');
    db.close();
    process.exit(0);
}

if (remover.length === 0) {
    console.log('Nada a corrigir.');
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

    const excluirVinculo = db.prepare(
        'DELETE FROM questoes_textos_base WHERE questao_id = ? AND texto_base_id = ?'
    );
    const excluirTexto = db.prepare(
        'DELETE FROM textos_base WHERE id = ? AND NOT EXISTS (' +
        'SELECT 1 FROM questoes_textos_base qtb WHERE qtb.texto_base_id = textos_base.id)'
    );

    const transacao = db.transaction(() => {
        for (const item of remover) {
            excluirVinculo.run(item.questaoId, item.textoId);
        }
        for (const textoId of porTexto.keys()) {
            excluirTexto.run(textoId);
        }
    });

    transacao();

    const restantes = db.prepare(
        'SELECT COUNT(*) AS total FROM questoes_textos_base'
    ).get().total;
    console.log(`Vínculos restantes: ${restantes}`);
    db.close();
})().catch(erro => {
    console.error(erro);
    try { db.close(); } catch (_) {}
    process.exit(1);
});
