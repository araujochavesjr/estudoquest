#!/usr/bin/env node
/**
 * Completa os vínculos de questões CEBRASPE que citam texto e estão sem texto
 * de apoio. Usa apenas textos que já existem em `textos_base`.
 *
 * Critérios (conservadores):
 *  1. A questão cita um código de texto (ex.: "texto CB1A1AAA") que existe em
 *     um único texto do banco.
 *  2. Ou a questão cita entre aspas um trecho longo (>= 22 caracteres) que
 *     aparece em um único texto.
 *  3. O trecho citado precisa estar no texto de apoio, não no bloco de
 *     questões que alguns textos antigos trazem no fim.
 *  4. As referências de linha (l./R./linha N) não podem passar do total de
 *     linhas do texto (+2).
 *
 * Uso: node completar_textos_cebraspe.js <caminho-do-banco> [--dry]
 *
 * Antes de gravar, cria um backup do banco na mesma pasta.
 */
const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.argv[2];
const dry = process.argv.includes('--dry');

if (!dbPath) {
    console.error('Informe o caminho do banco.');
    process.exit(1);
}

function norm(s) {
    return String(s ?? '')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[“”„‟"''`´]/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}
function semNumeros(conteudo) {
    return norm(String(conteudo ?? '')
        .replace(/(^|\n)\s*\d{1,3}\s+/g, '$1')
        .replace(/-\n/g, ''));
}
function maxLinha(conteudo) {
    const nums = [...String(conteudo).matchAll(/^\s*(\d{1,3})\b/gm)].map(m => Number(m[1]));
    if (nums.length) return Math.max(...nums);
    return String(conteudo).split(/\n+/).filter(l => l.trim()).length;
}
function extrairCitacoes(raw) {
    const cits = [];
    for (const m of String(raw).matchAll(/[“"]([^“”"]{8,160})[”"]/g)) {
        const c = norm(m[1]);
        if (c.length >= 14 && c.split(' ').filter(Boolean).length >= 2) cits.push(c);
    }
    return [...new Set(cits)];
}
function extrairLinhas(texto) {
    const refs = [];
    for (const m of texto.matchAll(/\b(?:l\.|r\.|linhas?|linha|l)\s*(\d{1,3})(?:\s*e\s*(\d{1,3}))?/gi)) {
        refs.push(Number(m[1]));
        if (m[2]) refs.push(Number(m[2]));
    }
    return refs;
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const pool = db.prepare('SELECT id, identificador, titulo, conteudo FROM textos_base').all()
    .map(t => ({
        id: t.id,
        titulo: t.titulo,
        conteudo: t.conteudo,
        ano: null,
        codes: new Set([
            ...(t.identificador ? [t.identificador.toUpperCase()] : []),
            ...[...String(t.titulo || '').matchAll(/\b[A-Z]{1,3}\d+[A-Z]\d+[A-Z]{2,}\b/gi)].map(m => m[0].toUpperCase())
        ])
    }));
for (const t of pool) {
    t.nc = semNumeros(t.conteudo);
    t.maxLinha = maxLinha(t.conteudo);
    const m = /(?:\.\s*)?(?:!fimdotexto!\s*)?(?:questao\s*\d+|\(c ou e\)|julgue (?:o|os|a|as)\b|assinale a (?:opcao|alternativa)\b)/i.exec(t.nc);
    const comecaRuido = /^\s*(?:\.\s*)?(?:!fimdotexto!\s*)?(?:questao\s*\d+|cargo:|conhecimentos basicos|texto para as questoes)/i.test(t.nc);
    t.posRuido = comecaRuido ? 0 : (m ? (m.index < 250 ? 0 : m.index) : Infinity);
}
const byCode = new Map();
for (const t of pool) {
    for (const c of t.codes) {
        if (!byCode.has(c)) byCode.set(c, []);
        byCode.get(c).push(t);
    }
}

const missing = db.prepare(`
    SELECT q.id, q.numero_original, q.enunciado,
           (SELECT GROUP_CONCAT(a.texto, ' ') FROM alternativas a WHERE a.questao_id = q.id) AS alts
    FROM questoes q
    WHERE q.secao LIKE '%CEBRASPE/CEPRASPE%'
      AND (q.enunciado LIKE '%texto%' OR q.enunciado LIKE '%Texto%' OR q.enunciado LIKE '%excerto%' OR q.enunciado LIKE '%trecho%')
      AND NOT EXISTS (SELECT 1 FROM questoes_textos_base x WHERE x.questao_id = q.id)
`).all();

const aceitos = [];
let ambiguos = 0;

for (const q of missing) {
    const raw = `${q.enunciado} ${q.alts || ''}`;
    const txt = norm(raw);
    const codes = new Set();
    const up = txt.toUpperCase().replace(/([A-Z]{1,3}\d[A-Z])\s+(\d[A-Z]{3})/g, '$1$2');
    for (const m of up.matchAll(/\b[A-Z]{0,3}\d+[A-Z]\d+[A-Z]{2,}\b/g)) {
        if (byCode.has(m[0])) codes.add(m[0]);
    }
    const cits = extrairCitacoes(raw);
    const linhas = extrairLinhas(txt);

    let cands = codes.size
        ? [...new Set([...codes].flatMap(c => byCode.get(c) || []))]
        : pool.filter(t => /^Texto\b/i.test(String(t.titulo || '')));
    if (cands.length === 0) continue;
    const baseCands = cands.length;

    const hits = new Map();
    const maiorCit = new Map();
    for (const t of cands) {
        let n = 0;
        let maior = 0;
        for (const c of cits) {
            const idx = t.nc.indexOf(c);
            if (idx >= 0 && idx < t.posRuido) { n++; if (c.length > maior) maior = c.length; }
        }
        if (n > 0) { hits.set(t, n); maiorCit.set(t, maior); }
    }
    if (hits.size === 0 && cits.length === 0) {
        cands = cands.filter(t => t.posRuido > 0 || t.posRuido === Infinity);
        if (cands.length === 0) continue;
    }

    let candidatos;
    if (hits.size > 0) {
        const max = Math.max(...hits.values());
        candidatos = [...hits.entries()].filter(([, n]) => n === max).map(([t]) => t);
    } else if (cits.length > 0) {
        continue;
    } else {
        candidatos = cands;
    }

    if (linhas.length) {
        const ok = candidatos.filter(t => Math.max(...linhas) <= t.maxLinha + 2);
        if (ok.length === 0) continue;
        candidatos = ok;
    }

    if (candidatos.length > 1 && codes.size > 1) {
        const comCit = candidatos.filter(t => hits.has(t));
        if (comCit.length >= 1) candidatos = comCit;
    }
    if (candidatos.length !== 1) { ambiguos++; continue; }

    const alvo = candidatos[0];
    const temCit = hits.has(alvo);
    if (!temCit) {
        // só aceita por código quando o código aponta para um único texto
        if (codes.size === 0 || baseCands !== 1) continue;
    }
    if (codes.size === 0 && !(temCit && (maiorCit.get(alvo) || 0) >= 22)) continue;

    aceitos.push({
        questaoId: q.id,
        numero: q.numero_original,
        textoId: alvo.id,
        tipo: temCit ? (codes.size ? 'codigo+citacao' : 'citacao') : 'codigo-unico'
    });
}

console.log(`Questões CEBRASPE sem texto (citando texto): ${missing.length}`);
console.log(`Vínculos a criar: ${aceitos.length} (ambíguos ignorados: ${ambiguos})`);
for (const a of aceitos) console.log(`+ ${a.numero} (id ${a.questaoId}) -> texto ${a.textoId} [${a.tipo}]`);

if (dry) {
    console.log('DRY-RUN: nada foi gravado.');
    db.close();
    process.exit(0);
}
if (aceitos.length === 0) {
    console.log('Nada a fazer.');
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

    const associar = db.prepare(
        'INSERT OR IGNORE INTO questoes_textos_base (questao_id, texto_base_id) VALUES (?, ?)'
    );
    const transacao = db.transaction(() => {
        let criados = 0;
        for (const a of aceitos) criados += associar.run(a.questaoId, a.textoId).changes;
        return criados;
    });
    const criados = transacao();
    const restantes = db.prepare('SELECT COUNT(*) AS total FROM questoes_textos_base').get().total;
    console.log(`Vínculos criados: ${criados}`);
    console.log(`Vínculos restantes: ${restantes}`);
    db.close();
})().catch(erro => {
    console.error(erro);
    try { db.close(); } catch (_) {}
    process.exit(1);
});
