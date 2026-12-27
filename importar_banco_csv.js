#!/usr/bin/env node
/**
 * Importa uma pasta de arquivos CSV de questões no banco do EstudoQuest.
 *
 * Uso: node importar_banco_csv.js <pasta-com-csvs> <caminho-do-banco> [--dry]
 *
 * Aceita os formatos descritos em importador/csv_questoes.js:
 *  - padrão do app (enunciado, a..e, gabarito);
 *  - banco Cespe/FCC (Perguntas, Alternativas, Resposta, Ano);
 *  - banco Cespe/FCC sem cabeçalho (Q<id>, Pergunta, Alternativas, Resposta, Ano).
 *
 * Regras:
 *  - aceita também o formato padrão do app (enunciado, a..e, gabarito,
 *    disciplina, banca, ano, secao, numero_original...), usado pelos CSVs do Hugging Face;
 *  - quando o CSV não traz banca/disciplina, elas são inferidas do nome do arquivo;
 *  - quando o CSV traz a coluna `secao`, ela é preservada; senão usa "Banco Cespe/FCC (CSV) — <arquivo>";
 *  - certo/errado não recebe linhas em `alternativas`;
 *  - duplicatas são detectadas por disciplina + enunciado + alternativas + gabarito;
 *  - antes de gravar, cria um backup do banco na mesma pasta.
 */
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { lerArquivoCSV } = require(path.join(__dirname, 'importador', 'csv_questoes'));

const pastaCSV = process.argv[2];
const dbPath = process.argv[3];
const dry = process.argv.includes('--dry');

if (!pastaCSV || !dbPath) {
    console.error('uso: node importar_banco_csv.js <pasta-com-csvs> <caminho-do-banco> [--dry]');
    process.exit(1);
}

function normalizarTexto(texto) {
    return String(texto ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function chaveQuestao(q) {
    const alts = (q.alternativas || [])
        .map(alternativa => normalizarTexto(alternativa.texto))
        .join(' | ');

    return [
        normalizarTexto(q.disciplina),
        normalizarTexto(q.enunciado),
        alts,
        normalizarTexto(q.gabarito)
    ].join(' || ');
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const alternativasPorQuestao = new Map();

for (const linha of db.prepare(
    'SELECT questao_id, texto FROM alternativas ORDER BY questao_id, letra'
).all()) {
    if (!alternativasPorQuestao.has(linha.questao_id)) {
        alternativasPorQuestao.set(linha.questao_id, []);
    }
    alternativasPorQuestao.get(linha.questao_id).push({ texto: linha.texto });
}

const existentes = new Set();

for (const linha of db.prepare(
    'SELECT id, disciplina, enunciado, gabarito FROM questoes'
).all()) {
    existentes.add(chaveQuestao({
        disciplina: linha.disciplina,
        enunciado: linha.enunciado,
        gabarito: linha.gabarito,
        alternativas: alternativasPorQuestao.get(linha.id) || []
    }));
}

const arquivos = fs.readdirSync(pastaCSV)
    .filter(nome => nome.toLowerCase().endsWith('.csv'))
    .sort();

if (arquivos.length === 0) {
    console.error('Nenhum arquivo CSV encontrado na pasta.');
    process.exit(1);
}

const inserirQuestao = db.prepare(`
    INSERT INTO questoes (
        disciplina, assunto, enunciado, gabarito, tipo, prova_id,
        numero_original, secao, status, ordem, banca, ano
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'valida', ?, ?, ?)
`);

const inserirAlternativa = db.prepare(
    'INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)'
);

const resumo = [];
const totais = { lidas: 0, validas: 0, ignoradas: 0, duplicadas: 0, inseridas: 0 };

const executar = db.transaction(() => {
    for (const arquivo of arquivos) {
        const resultado = lerArquivoCSV(path.join(pastaCSV, arquivo));

        if (resultado.erro) {
            console.error(`${arquivo}: ${resultado.erro}`);
            continue;
        }

        let inseridas = 0;
        let duplicadas = 0;

        resultado.questoes.forEach((questao, indice) => {
            const chave = chaveQuestao(questao);

            if (existentes.has(chave)) {
                duplicadas++;
                return;
            }

            existentes.add(chave);

            const numeroOriginal = questao.numero_original || String(questao.numero);

            const r = inserirQuestao.run(
                questao.disciplina,
                questao.assunto || '',
                questao.enunciado,
                questao.gabarito,
                questao.tipo,
                numeroOriginal,
                questao.secao || `Banco Cespe/FCC (CSV) — ${arquivo}`,
                indice + 1,
                questao.banca || null,
                questao.ano ?? null
            );

            const id = Number(r.lastInsertRowid);

            for (const alternativa of questao.alternativas || []) {
                inserirAlternativa.run(id, alternativa.letra, alternativa.texto);
            }

            inseridas++;
        });

        resumo.push({
            arquivo,
            banca: resultado.banca,
            disciplina: resultado.disciplina,
            validas: resultado.total_questoes,
            ignoradas: resultado.ignoradas,
            duplicadas,
            inseridas
        });

        totais.lidas += resultado.questoes.length + resultado.ignoradas;
        totais.validas += resultado.total_questoes;
        totais.ignoradas += resultado.ignoradas;
        totais.duplicadas += duplicadas;
        totais.inseridas += inseridas;
    }
});

(async () => {
    if (dry) {
        // Simula a contagem de duplicadas sem gravar.
        for (const arquivo of arquivos) {
            const resultado = lerArquivoCSV(path.join(pastaCSV, arquivo));
            if (resultado.erro) continue;

            let duplicadas = 0;
            for (const questao of resultado.questoes) {
                const chave = chaveQuestao(questao);
                if (existentes.has(chave)) duplicadas++;
                else existentes.add(chave);
            }

            totais.duplicadas += duplicadas;
            totais.inseridas += resultado.total_questoes - duplicadas;
            totais.validas += resultado.total_questoes;
            totais.ignoradas += resultado.ignoradas;
            totais.lidas += resultado.total_questoes + resultado.ignoradas;

            console.log(
                `${arquivo}: validas=${resultado.total_questoes} ignoradas=${resultado.ignoradas}`
                + ` duplicadas=${duplicadas} a_inserir=${resultado.total_questoes - duplicadas}`
            );
        }

        console.log('DRY-RUN: nada foi gravado.');
        console.log(totais);
        db.close();
        return;
    }

    const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
    const backupPath = path.join(
        path.dirname(path.resolve(dbPath)),
        `questoes_backup_csv_${carimbo}.db`
    );

    await db.backup(backupPath);
    console.log(`Backup criado: ${backupPath}`);

    executar();

    for (const item of resumo) {
        console.log(
            `${item.arquivo}: validas=${item.validas} ignoradas=${item.ignoradas}`
            + ` duplicadas=${item.duplicadas} inseridas=${item.inseridas}`
            + ` (${item.disciplina || 'sem disciplina'} / ${item.banca || 'sem banca'})`
        );
    }

    console.log(totais);

    const totalBanco = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
    const totalAlternativas = db.prepare('SELECT COUNT(*) c FROM alternativas').get().c;
    console.log({ total_questoes_no_banco: totalBanco, total_alternativas: totalAlternativas });

    db.close();
})();
