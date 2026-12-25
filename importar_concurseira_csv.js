#!/usr/bin/env node
/**
 * Importa concurseira_pobre_questoes.csv no banco do BancoQuestoes.
 *
 * Uso: node importar_concurseira_csv.js <caminho-do-banco> [--dry]
 *
 * CSV separado por ';' com colunas:
 *   id;arquivo_origem;id_concurso;cargo;disciplina;questao_num;
 *   texto_apoio;enunciado;alt_a;alt_b;alt_c;alt_d;alt_e;resposta
 *
 * Regras:
 *  - alternativas vazias são ignoradas (mantém a letra original);
 *  - linhas sem alternativas ou sem enunciado (e sem texto de apoio) são
 *    contadas como ignoradas;
 *  - textos de apoio vão para `textos_base` (reaproveitados por conteúdo);
 *  - duplicatas são detectadas por disciplina + enunciado + alternativas + gabarito;
 *  - antes de gravar, cria um backup do banco na mesma pasta.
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

const CSV_PATH = path.join(__dirname, 'concurseira_pobre_questoes.csv');

function parseCSV(texto, delimitador) {
    const linhas = [];
    let campo = '';
    let linha = [];
    let entreAspas = false;

    for (let i = 0; i < texto.length; i++) {
        const c = texto[i];

        if (entreAspas) {
            if (c === '"' && texto[i + 1] === '"') {
                campo += '"';
                i++;
            } else if (c === '"') {
                entreAspas = false;
            } else {
                campo += c;
            }
        } else if (c === '"') {
            entreAspas = true;
        } else if (c === delimitador) {
            linha.push(campo);
            campo = '';
        } else if (c === '\n') {
            linha.push(campo);
            linhas.push(linha);
            linha = [];
            campo = '';
        } else if (c === '\r') {
            // ignora
        } else {
            campo += c;
        }
    }

    if (campo !== '' || linha.length > 0) {
        linha.push(campo);
        linhas.push(linha);
    }

    return linhas;
}

function normalizar(s) {
    return String(s ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

const MAPA_DISCIPLINAS = {
    'lingua portuguesa': 'Língua Portuguesa',
    'conhecimentos especificos': 'Conhecimentos Específicos',
    'nocoes de informatica': 'Noções de Informática',
    'matematica e raciocinio logico': 'Matemática e Raciocínio Lógico',
    'atualidades': 'Atualidades',
    'medicina': 'Medicina',
    '': 'Geral',
    'disciplina desconhecida': 'Geral'
};

function normalizarDisciplina(bruta) {
    const chave = normalizar(bruta);
    if (Object.prototype.hasOwnProperty.call(MAPA_DISCIPLINAS, chave)) {
        return MAPA_DISCIPLINAS[chave];
    }
    const texto = String(bruta ?? '').trim();
    if (!texto) return 'Geral';
    return texto.charAt(0).toUpperCase() + texto.slice(1).toLowerCase();
}

function extrairAno(row) {
    const fontes = [row.id_concurso, row.cargo, row.arquivo_origem];
    for (const fonte of fontes) {
        const m = String(fonte || '').match(/\b(19\d{2}|20\d{2})\b/);
        if (m) return Number(m[1]);
    }
    return null;
}

function extrairBanca(row) {
    const texto = [row.id_concurso, row.cargo, row.arquivo_origem].join(' ');
    if (/vunesp/i.test(texto)) return 'VUNESP';
    return null;
}

function limparCargo(cargo) {
    return String(cargo || '')
        .replace(/^\d{4}\s+/, '')
        .replace(/\s+/g, ' ')
        .trim() || null;
}

function chaveDaQuestao(disciplina, enunciado, alternativas, gabarito) {
    const alts = alternativas.map(a => a.letra + ')' + a.texto).join(' | ');
    return normalizar(disciplina) + ' || ' + normalizar(enunciado) + ' || ' +
        normalizar(alts) + ' || ' + normalizar(gabarito);
}

const bruto = fs.readFileSync(CSV_PATH, 'utf8').replace(/^\uFEFF/, '');
const linhas = parseCSV(bruto, ';').filter(l => l.some(v => String(v).trim() !== ''));
const cabecalho = linhas[0].map(v => String(v).trim().toLowerCase());

function lerLinha(linha) {
    const row = {};
    for (let i = 0; i < cabecalho.length; i++) {
        row[cabecalho[i]] = String(linha[i] ?? '').trim();
    }
    return row;
}

const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

const existentes = new Set(
    db.prepare(`
        SELECT q.id, q.disciplina, q.enunciado, q.gabarito,
               COALESCE(GROUP_CONCAT(a.letra || ')' || a.texto, ' | '), '') AS alts
        FROM questoes q LEFT JOIN alternativas a ON a.questao_id = q.id
        GROUP BY q.id
    `).all().map(r => normalizar(r.disciplina) + ' || ' + normalizar(r.enunciado) + ' || ' +
        normalizar(r.alts) + ' || ' + normalizar(r.gabarito))
);

const inserirQuestao = db.prepare(`
    INSERT INTO questoes (
        disciplina, assunto, enunciado, gabarito, tipo, prova_id,
        numero_original, secao, status, pagina_inicio, pagina_fim, ordem,
        banca, orgao, ano, cargo
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?)
`);
const inserirAlternativa = db.prepare(
    'INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)'
);
const buscarTextoBase = db.prepare(
    'SELECT id FROM textos_base WHERE conteudo = ? LIMIT 1'
);
const inserirTextoBase = db.prepare(
    'INSERT INTO textos_base (identificador, titulo, conteudo) VALUES (?, ?, ?)'
);
const associarTexto = db.prepare(
    'INSERT OR IGNORE INTO questoes_textos_base (questao_id, texto_base_id) VALUES (?, ?)'
);

const stats = {
    lidas: linhas.length - 1,
    inseridas: 0,
    duplicadas: 0,
    ignoradas: 0,
    erros: 0,
    textos_base: 0
};

const vistos = new Set();
const textosBasePorConteudo = new Map();

function obterTextoBaseId(conteudo) {
    const chave = normalizar(conteudo);
    if (textosBasePorConteudo.has(chave)) return textosBasePorConteudo.get(chave);

    const existente = buscarTextoBase.get(conteudo);
    if (existente) {
        textosBasePorConteudo.set(chave, existente.id);
        return existente.id;
    }

    const r = inserirTextoBase.run(null, 'Texto de apoio', conteudo);
    const id = Number(r.lastInsertRowid);
    textosBasePorConteudo.set(chave, id);
    stats.textos_base++;
    return id;
}

const executar = db.transaction(() => {
    let ordem = db.prepare('SELECT COALESCE(MAX(ordem), 0) m FROM questoes').get().m + 1;

    for (let i = 1; i < linhas.length; i++) {
        const row = lerLinha(linhas[i]);
        const resposta = String(row.resposta || '').toUpperCase();
        const textoApoio = row.texto_apoio;

        let enunciado = row.enunciado;
        let usarTextoBase = Boolean(textoApoio);
        if (!enunciado && textoApoio) {
            enunciado = textoApoio;
            usarTextoBase = false;
        }

        const letras = ['a', 'b', 'c', 'd', 'e'];
        const alternativas = [];
        let invalida = false;

        letras.forEach((letra, indice) => {
            const texto = row['alt_' + letra];
            if (texto) {
                alternativas.push({ letra: letra.toUpperCase(), texto });
            }
        });

        const maiorIndice = letras.reduce((max, letra, indice) => row['alt_' + letra] ? indice : max, -1);

        // Alternativa vazia no meio invalida a sequência (gabarito ambíguo).
        for (let j = 0; j <= maiorIndice; j++) {
            if (!row['alt_' + letras[j]]) invalida = true;
        }

        if (!resposta || !/^[A-E]$/.test(resposta) || alternativas.length === 0 || invalida) {
            stats.ignoradas++;
            continue;
        }

        if (!alternativas.some(a => a.letra === resposta)) {
            stats.ignoradas++;
            continue;
        }

        if (!enunciado.trim()) {
            stats.ignoradas++;
            continue;
        }

        const disciplina = normalizarDisciplina(row.disciplina);
        const chave = chaveDaQuestao(disciplina, enunciado, alternativas, resposta);

        if (vistos.has(chave) || existentes.has(chave)) {
            stats.duplicadas++;
            continue;
        }
        vistos.add(chave);

        try {
            const r = inserirQuestao.run(
                disciplina,
                '',
                enunciado,
                resposta,
                'multipla_escolha',
                'CP-' + row.id,
                'Concurseira Pobre — ' + String(row.arquivo_origem || '').replace(/\.json$/i, ''),
                'valida',
                ordem++,
                extrairBanca(row),
                null,
                extrairAno(row),
                limparCargo(row.cargo)
            );
            const id = Number(r.lastInsertRowid);

            for (const a of alternativas) {
                inserirAlternativa.run(id, a.letra, a.texto);
            }

            if (usarTextoBase && textoApoio) {
                associarTexto.run(id, obterTextoBaseId(textoApoio));
            }

            stats.inseridas++;
        } catch (e) {
            stats.erros++;
            if (stats.erros <= 5) console.error('erro em', row.id, e.message);
        }
    }
});

(async () => {
    if (dry) {
        // Simulação sem gravar: conta o que seria inserido/duplicado.
        let aInserir = 0;
        const simulados = new Set();
        for (let i = 1; i < linhas.length; i++) {
            const row = lerLinha(linhas[i]);
            const resposta = String(row.resposta || '').toUpperCase();
            let enunciado = row.enunciado;
            if (!enunciado && row.texto_apoio) enunciado = row.texto_apoio;
            const letras = ['a', 'b', 'c', 'd', 'e'];
            const alternativas = [];
            let invalida = false;
            let maiorIndice = -1;
            letras.forEach((letra, indice) => {
                if (row['alt_' + letra]) {
                    alternativas.push({ letra: letra.toUpperCase(), texto: row['alt_' + letra] });
                    maiorIndice = indice;
                }
            });
            for (let j = 0; j <= maiorIndice; j++) {
                if (!row['alt_' + letras[j]]) invalida = true;
            }
            if (!resposta || !/^[A-E]$/.test(resposta) || alternativas.length === 0 || invalida) {
                stats.ignoradas++;
                continue;
            }
            if (!alternativas.some(a => a.letra === resposta)) { stats.ignoradas++; continue; }
            if (!enunciado.trim()) { stats.ignoradas++; continue; }
            const disciplina = normalizarDisciplina(row.disciplina);
            const chave = chaveDaQuestao(disciplina, enunciado, alternativas, resposta);
            if (simulados.has(chave) || existentes.has(chave)) { stats.duplicadas++; continue; }
            simulados.add(chave);
            aInserir++;
        }
        stats.inseridas = aInserir;
        console.log('DRY-RUN: nada foi gravado.');
        console.log(stats);
        db.close();
        return;
    }

    const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
    const backupPath = path.join(
        path.dirname(path.resolve(dbPath)),
        `questoes_backup_concurseira_${carimbo}.db`
    );
    await db.backup(backupPath);
    console.log('Backup criado:', backupPath);

    executar();
    console.log(stats);

    const total = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
    const alts = db.prepare('SELECT COUNT(*) c FROM alternativas').get().c;
    const doCsv = db.prepare("SELECT COUNT(*) c FROM questoes WHERE numero_original LIKE 'CP-%'").get().c;
    const textos = db.prepare('SELECT COUNT(*) c FROM textos_base').get().c;
    console.log({ total, alts, questoes_concurseira: doCsv, textos_base: textos });
    db.close();
})();
