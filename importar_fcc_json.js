#!/usr/bin/env node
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
const questoes = JSON.parse(fs.readFileSync(path.join(raiz, '_coleta', 'fcc_questoes.json'), 'utf8'));

function normalizar(s) { return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }

function chaveDe(q) {
    const alts = (q.alternativas || []).map(a => a.letra + ')' + a.texto).join(' | ');
    return normalizar(q.disciplina) + ' || ' + normalizar(q.enunciado) + ' || ' + normalizar(alts) + ' || ' + normalizar(q.gabarito);
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const existentes = new Set(
    db.prepare(`
        SELECT q.id, q.disciplina, q.enunciado, q.gabarito,
               COALESCE(GROUP_CONCAT(a.letra || ')' || a.texto, ' | '), '') AS alts
        FROM questoes q LEFT JOIN alternativas a ON a.questao_id = q.id
        GROUP BY q.id
    `).all().map(r => normalizar(r.disciplina) + ' || ' + normalizar(r.enunciado) + ' || ' + normalizar(r.alts) + ' || ' + normalizar(r.gabarito))
);

function parseFonte(fonte) {
    // "FONTE: FUNDAÇÃO CARLOS CHAGAS - FCC 2022 / ORGAO / CARGO / QUESTÃO: N"
    let banca = null, ano = null, orgao = null, cargo = null;
    const f = String(fonte || '');
    const mBanca = f.match(/FCC\s*(\d{4})/i);
    if (mBanca) { banca = 'FCC'; ano = Number(mBanca[1]); }
    else if (/FCC/i.test(f)) { banca = 'FCC'; }
    const partes = f.split('/').map(s => s.trim());
    // partes: [FONTE: ... FCC 2022, ORGAO, CARGO, QUESTÃO: N]
    if (partes.length >= 2) orgao = partes[1].replace(/^QUESTÃO:.*$/i, '').trim() || null;
    if (partes.length >= 3) cargo = partes[2].replace(/^QUESTÃO:.*$/i, '').trim() || null;
    // limpar orgao/cargo de "QUESTÃO:"
    if (orgao && /QUESTÃO/i.test(orgao)) orgao = null;
    if (cargo && /QUESTÃO/i.test(cargo)) cargo = null;
    return { banca, ano, orgao, cargo };
}

const inserirQuestao = db.prepare(`
    INSERT INTO questoes (
        disciplina, assunto, enunciado, gabarito, tipo, prova_id,
        numero_original, secao, status, pagina_inicio, pagina_fim, ordem,
        banca, orgao, ano, cargo
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
`);
const inserirAlternativa = db.prepare('INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)');

const stats = { lidas: questoes.length, inseridas: 0, duplicadas: 0, erro: 0, sem_gabarito: 0 };
const vistos = new Set();
const ordemBase = db.prepare('SELECT COALESCE(MAX(ordem), 0) m FROM questoes').get().m;

const executar = db.transaction(() => {
    let ordem = ordemBase + 1;
    for (let i = 0; i < questoes.length; i++) {
        const q = questoes[i];
        if (!q.gabarito) stats.sem_gabarito++;
        const alternativas = (q.alternativas || []).map((a, k) => ({
            letra: String(a.letra || String.fromCharCode(65 + k)).toUpperCase(),
            texto: String(a.texto || '').trim()
        }));
        const chave = chaveDe({ disciplina: q.disciplina, enunciado: q.enunciado, alternativas, gabarito: q.gabarito });
        if (vistos.has(chave) || existentes.has(chave)) { stats.duplicadas++; continue; }
        vistos.add(chave);
        const { banca, ano, orgao, cargo } = parseFonte(q.fonte);
        const status = q.gabarito ? 'valida' : 'sem_gabarito';
        try {
            const r = inserirQuestao.run(
                q.disciplina,
                q.assunto || '',
                q.enunciado,
                q.gabarito || null,
                'multipla_escolha',
                `FCC-${String(q.numero).padStart(3, '0')}`,
                'Caderno de Questões FCC — Mais de 2000 questões gabaritadas',
                status,
                ordem++,
                banca || q.banca || 'FCC',
                orgao || null,
                ano || null,
                cargo || null
            );
            const id = Number(r.lastInsertRowid);
            for (const a of alternativas) {
                inserirAlternativa.run(id, a.letra, a.texto);
            }
            stats.inseridas++;
        } catch (e) {
            stats.erro++;
            if (stats.erro <= 5) console.error('erro item', q.numero, e.message);
        }
    }
});

if (dry) {
    const jaNoBanco = questoes.filter(q => existentes.has(chaveDe(q))).length;
    console.log('DRY-RUN: nada seria gravado.');
    console.log('questoes no JSON:', questoes.length, '| ja no banco:', jaNoBanco);
    console.log('sem gabarito:', stats.sem_gabarito);
} else {
    const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
    const backupPath = path.join(path.dirname(path.resolve(dbPath)), `questoes_backup_fcc_${carimbo}.db`);
    db.backup(backupPath).then(() => {
        console.log('Backup criado:', backupPath);
        executar();
        console.log(stats);
        const total = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
        const alts = db.prepare('SELECT COUNT(*) c FROM alternativas').get().c;
        const doFcc = db.prepare("SELECT COUNT(*) c FROM questoes WHERE numero_original LIKE 'FCC-%'").get().c;
        console.log({ total, alts, questoes_fcc: doFcc });
        db.close();
    });
}
