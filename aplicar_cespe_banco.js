#!/usr/bin/env node
/**
 * Aplica ao banco do BancoQuestoes as questoes CEBRASPE de
 * questoes_cespe_portugues.json e os textos de apoio recuperados em
 * _coleta/casados.json.
 *
 * Uso: node aplicar_cespe_banco.js <caminho-do-banco> [--dry]
 *
 * Segue as convencoes de importar_cespe_json.js:
 *   - gabarito em maiuscula para multipla escolha ("C") e "Certo"/"Errado" para C/E
 *   - questoes de certo/errado nao recebem linhas em `alternativas`
 *   - numero_original recebe o codigo de origem (Q1234)
 * Textos de apoio entram em `textos_base` e sao ligados por
 * `questoes_textos_base`, que e o que o renderer ja sabe exibir.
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
    fs.readFileSync(path.join(raiz, 'questoes_cespe_portugues.json'), 'utf8')
);
const casados = JSON.parse(
    fs.readFileSync(path.join(raiz, '_coleta', 'casados.json'), 'utf8')
);

const SECAO = 'CEBRASPE/CEPRASPE — Português (CSV importado)';

function normalizar(s) {
    return (s || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\*\*/g, '').replace(/`/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizarConteudo(s) {
    return String(s || '').replace(/\s+/g, ' ').trim();
}

// ------------------------------------------------------------------
// TEXTOS DE APOIO: agrupa por conteudo, para um texto servir a todas
// as questoes que o citam (o mesmo codigo se repete em provas
// diferentes, mas com textos diferentes; o conteudo e a chave segura).
// ------------------------------------------------------------------

const anoPorOrigem = new Map(
    questoes.map(q => [q.origem, q.ano])
);

const textosPorConteudo = new Map();

for (const [origem, dados] of Object.entries(casados)) {
    if (!dados || typeof dados.texto !== 'string') continue;

    const conteudo = dados.texto.trim();
    if (!conteudo) continue;

    const chave = normalizarConteudo(conteudo);
    const bruto = typeof dados.cod === 'string' ? dados.cod.trim() : '';
    const cod = bruto && !/^[([{]?\s*sem/i.test(bruto)
        ? bruto.replace(/[()]/g, '').trim()
        : null;

    if (!textosPorConteudo.has(chave)) {
        textosPorConteudo.set(chave, {
            cod,
            conteudo,
            origens: [],
            anos: new Map()
        });
    }

    const item = textosPorConteudo.get(chave);

    item.origens.push(origem);

    const ano = anoPorOrigem.get(origem);

    if (ano) item.anos.set(ano, (item.anos.get(ano) || 0) + 1);
}

// Rotulo do texto: o codigo quando existe (o enunciado cita "texto
// CB1A1AAA"), senao o ano mais frequente entre as questoes que o usam.
for (const item of textosPorConteudo.values()) {
    if (item.cod) {
        item.titulo = `Texto ${item.cod}`;
        item.identificador = item.cod;
        continue;
    }

    const anos = [...item.anos.entries()].sort((a, b) => b[1] - a[1]);
    const ano = anos.length ? anos[0][0] : null;

    item.titulo = ano
        ? `Texto de apoio — CEBRASPE ${ano}`
        : 'Texto de apoio';
    item.identificador = null;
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
        numero_original, secao, status, pagina_inicio, pagina_fim, ordem
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'valida', NULL, NULL, ?)
`);
const inserirAlternativa = db.prepare(
    'INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)'
);
const buscarTextoBase = db.prepare(
    `SELECT id FROM textos_base
     WHERE conteudo = ? AND IFNULL(titulo, '') = IFNULL(?, '') LIMIT 1`
);
const inserirTextoBase = db.prepare(
    'INSERT INTO textos_base (identificador, titulo, conteudo) VALUES (?, ?, ?)'
);
const associar = db.prepare(
    `INSERT OR IGNORE INTO questoes_textos_base (questao_id, texto_base_id)
     VALUES (?, ?)`
);

// Mantem os titulos em dia quando o script roda de novo sobre um banco
// que ja recebeu os textos (as questoes viram duplicadas e sao puladas).
const atualizarTitulo = db.prepare(
    'UPDATE textos_base SET titulo = ?, identificador = ? WHERE conteudo = ?'
);

const stats = {
    questoes_inseridas: 0,
    questoes_duplicadas: 0,
    textos_inseridos: 0,
    textos_reaproveitados: 0,
    associacoes: 0,
    origem_sem_casamento: 0,
    erro: 0
};

const idsTextos = new Map();

function obterTextoBaseId(chave, dados) {
    if (idsTextos.has(chave)) return idsTextos.get(chave);

    const existente = buscarTextoBase.get(dados.conteudo, dados.titulo);

    if (existente) {
        stats.textos_reaproveitados++;
        idsTextos.set(chave, existente.id);
        return existente.id;
    }

    const resultado = inserirTextoBase.run(
        dados.identificador,
        dados.titulo,
        dados.conteudo
    );
    const id = Number(resultado.lastInsertRowid);

    stats.textos_inseridos++;
    idsTextos.set(chave, id);
    return id;
}

const executar = db.transaction(() => {
    let ordem = 1;

    for (const info of textosPorConteudo.values()) {
        atualizarTitulo.run(info.titulo, info.identificador, info.conteudo);
    }

    for (const q of questoes) {
        const alternativas = (q.alternativas || []).map((a, i) => ({
            letra: String(a.letra || String.fromCharCode(65 + i)).toUpperCase(),
            texto: String(a.texto || '').trim()
        }));

        const chave = normalizar(q.enunciado) + ' || ' +
            normalizar(alternativas.map(a => a.letra + ')' + a.texto).join(' | '));

        if (existentes.has(chave)) {
            stats.questoes_duplicadas++;
            continue;
        }

        existentes.add(chave);

        try {
            const resultado = inserirQuestao.run(
                q.disciplina || 'Língua Portuguesa',
                '',
                q.enunciado,
                q.gabarito,
                q.tipo,
                q.origem,
                SECAO,
                ordem++
            );

            const id = Number(resultado.lastInsertRowid);

            for (const a of alternativas) {
                inserirAlternativa.run(id, a.letra, a.texto);
            }

            stats.questoes_inseridas++;

            const dados = casados[q.origem];

            if (dados && typeof dados.texto === 'string' && dados.texto.trim()) {
                const conteudo = dados.texto.trim();
                const chaveTexto = normalizarConteudo(conteudo);
                const info = textosPorConteudo.get(chaveTexto);

                if (info) {
                    associar.run(id, obterTextoBaseId(chaveTexto, info));
                    stats.associacoes++;
                }
            }
        } catch (e) {
            stats.erro++;
            if (stats.erro <= 5) console.error('erro em', q.origem, e.message);
        }
    }
});

const comTexto = questoes.filter(q => casados[q.origem]).length;

if (dry) {
    const jaNoBanco = questoes.filter(q =>
        existentes.has(
            normalizar(q.enunciado) + ' || ' +
            normalizar((q.alternativas || []).map(a => a.letra + ')' + a.texto).join(' | '))
        )
    ).length;

    console.log('DRY-RUN: nada seria gravado.');
    console.log('questoes no JSON:', questoes.length, '| ja no banco:', jaNoBanco);
    console.log('questoes com texto de apoio:', comTexto);
    console.log('textos distintos:', textosPorConteudo.size);
} else {
    executar();
    console.log(stats);
}

const total = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
const textos = db.prepare('SELECT COUNT(*) c FROM textos_base').get().c;
const assoc = db.prepare('SELECT COUNT(*) c FROM questoes_textos_base').get().c;
const orfas = db.prepare(
    'SELECT COUNT(*) c FROM alternativas a LEFT JOIN questoes q ON q.id = a.questao_id WHERE q.id IS NULL'
).get().c;
const comTextoNoBanco = db.prepare(`
    SELECT COUNT(DISTINCT q.id) c
    FROM questoes q JOIN questoes_textos_base qtb ON qtb.questao_id = q.id
    WHERE q.numero_original LIKE 'Q%'
`).get().c;

console.log({ total, textos, assoc, orfas, questoes_cespe_com_texto: comTextoNoBanco });

db.close();
