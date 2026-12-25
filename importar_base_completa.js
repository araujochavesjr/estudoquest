#!/usr/bin/env node
/**
 * Importa base_completa.csv no banco do BancoQuestoes.
 *
 * Uso: node importar_base_completa.js <caminho-do-banco> [--dry]
 *
 * O arquivo vem com uma camada extra de aspas: cada registro inteiro está
 * entre aspas e as aspas internas foram duplicadas. Além disso, alguns campos
 * têm aspas soltas no meio do texto, então o parser abaixo é tolerante:
 * ancora nos campos fixos (ano/banca) e no campo resposta.
 *
 * Colunas: id;area;disciplina;assunto;subtitulo;ano;banca;enunciado;
 *          alt_a;alt_b;alt_c;alt_d;alt_e;resposta;explicacao
 *
 * Regras:
 *  - explicacao vai para `comentario`;
 *  - questões com apenas Certo/Errado entram como `certo_errado` (sem linhas
 *    em `alternativas`), com gabarito "Certo"/"Errado";
 *  - alternativas vazias são ignoradas mantendo a letra original;
 *  - linhas sem gabarito válido são contadas como ignoradas;
 *  - duplicatas são detectadas por disciplina + enunciado + alternativas + gabarito;
 *  - antes de gravar, cria um backup do banco na mesma pasta.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const Database = require('better-sqlite3');

const dbPath = process.argv[2];
const dry = process.argv.includes('--dry');

if (!dbPath) {
    console.error('informe o caminho do banco');
    process.exit(1);
}

const CSV_PATH = path.join(__dirname, 'base_completa.csv');

const START_RE = /^"(CAT\d+K-M\d+-Q\d+|q-[0-9a-z-]+|volume\d+-[a-z0-9-]+);""/;
const ANCHOR_RE = /;"(\d{4})?";"";"/g;

function normalizar(s) {
    return String(s ?? '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function decodificar(rec) {
    let s = rec;
    if (s.startsWith('"')) s = s.slice(1);
    if (s.endsWith('"""')) s = s.slice(0, -3) + '"';
    else if (s.endsWith('"')) s = s.slice(0, -1);
    return s.replace(/""/g, '"');
}

function tiraAspas(s) {
    let x = String(s ?? '').trim();
    if (x.startsWith('"')) x = x.slice(1);
    if (x.endsWith('"')) x = x.slice(0, -1);
    return x.trim();
}

function limparTaxonomia(s) {
    return String(s ?? '')
        .replace(/"/g, '')
        .replace(/\s+/g, ' ')
        .replace(/\s*,\s*/g, ', ')
        .replace(/;\s*/g, '; ')
        .trim();
}

function parseResto(R) {
    const partes = R.split(';');
    for (let k = partes.length - 1; k >= 6; k--) {
        const resp = tiraAspas(partes[k]).trim();
        if (/^[A-E]$/.test(resp)) {
            const alts = partes.slice(k - 5, k).map(tiraAspas);
            const enun = tiraAspas(partes.slice(0, k - 5).join(';'));
            const expl = tiraAspas(partes.slice(k + 1).join(';'));
            return [enun, ...alts, resp, expl];
        }
    }
    for (let k = partes.length - 1; k >= 6; k--) {
        const m = partes[k].trim().match(/^"?([A-E])";([\s\S]*)$/);
        if (m) {
            const alts = partes.slice(k - 5, k).map(tiraAspas);
            const enun = tiraAspas(partes.slice(0, k - 5).join(';'));
            const cauda = partes.slice(k + 1).join(';');
            const expl = tiraAspas(m[2] + (cauda ? ';' + cauda : ''));
            return [enun, ...alts, m[1], expl];
        }
    }
    return null;
}

function parseRegistro(rec) {
    const inner = decodificar(rec);
    let escolhido = null;
    ANCHOR_RE.lastIndex = 0;
    let m;
    while ((m = ANCHOR_RE.exec(inner)) !== null) {
        const prefixo = inner.slice(0, m.index);
        const partes = prefixo.split(';');
        ANCHOR_RE.lastIndex = m.index + 1;
        if (partes.length < 5) continue;
        const resto = parseResto(inner.slice(m.index + m[0].length));
        if (!resto) continue;
        escolhido = { m, partes, resto };
        if (partes.length === 5) break;
    }
    if (!escolhido) return null;

    const { m: match, partes, resto } = escolhido;
    const id = tiraAspas(partes[0]);
    const area = limparTaxonomia(partes[1]);
    const disciplina = limparTaxonomia(partes[2]);
    const meio = partes.slice(3).map(tiraAspas);
    let assunto;
    let subtitulo;
    if (meio.length === 1) {
        assunto = meio[0];
        subtitulo = '';
    } else if (meio.length % 2 === 0) {
        const metade = meio.length / 2;
        assunto = meio.slice(0, metade).join(';');
        subtitulo = meio.slice(metade).join(';');
    } else {
        assunto = meio[0];
        subtitulo = meio.slice(1).join(';');
    }
    const ano = match[1] ? Number(match[1]) : null;

    const [enunciado, alt_a, alt_b, alt_c, alt_d, alt_e, resposta, explicacao] = resto;

    return {
        id,
        area,
        disciplina,
        assunto: limparTaxonomia(subtitulo || assunto),
        subtitulo: limparTaxonomia(subtitulo),
        ano,
        enunciado,
        alternativasBrutas: [
            ['A', alt_a], ['B', alt_b], ['C', alt_c], ['D', alt_d], ['E', alt_e]
        ],
        resposta,
        explicacao
    };
}

function chaveDaQuestao(disciplina, enunciado, alternativas, gabarito) {
    const alts = alternativas.map(a => a.letra + ')' + a.texto).join(' | ');
    return normalizar(disciplina) + ' || ' + normalizar(enunciado) + ' || ' +
        normalizar(alts) + ' || ' + normalizar(gabarito);
}

(async () => {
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
            banca, orgao, ano, cargo, comentario
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, NULL, ?)
    `);
    const inserirAlternativa = db.prepare(
        'INSERT INTO alternativas (questao_id, letra, texto) VALUES (?, ?, ?)'
    );

    const stats = {
        lidas: 0,
        inseridas: 0,
        duplicadas: 0,
        ignoradas: 0,
        sem_resposta: 0,
        gabarito_fora: 0,
        invalidas: 0,
        erros: 0,
        certo_errado: 0
    };

    const motivosIgnoradas = {};
    const vistos = new Set();
    let ordem = 0;

    function processar(item, inserir) {
        stats.lidas++;

        const alts = item.alternativasBrutas
            .filter(([, texto]) => String(texto || '').trim())
            .map(([letra, texto]) => ({ letra, texto: String(texto).trim() }));

        let tipo = 'multipla_escolha';
        let gabarito = item.resposta;
        let alternativas = alts;

        const ehCertoErrado = alts.length === 2 &&
            alts[0].letra === 'A' && alts[1].letra === 'B' &&
            normalizar(alts[0].texto) === 'certo' &&
            normalizar(alts[1].texto) === 'errado' &&
            (item.resposta === 'C' || item.resposta === 'E');

        if (ehCertoErrado) {
            tipo = 'certo_errado';
            gabarito = item.resposta === 'C' ? 'Certo' : 'Errado';
            alternativas = [];
        }

        if (!item.resposta || !/^[A-E]$/.test(item.resposta)) {
            stats.sem_resposta++;
            stats.ignoradas++;
            return;
        }
        if (!ehCertoErrado && !alternativas.some(a => a.letra === item.resposta)) {
            stats.gabarito_fora++;
            stats.ignoradas++;
            return;
        }
        if (!item.enunciado.trim() || !item.disciplina) {
            stats.invalidas++;
            stats.ignoradas++;
            return;
        }

        const chave = chaveDaQuestao(item.disciplina, item.enunciado, alternativas, gabarito);
        if (vistos.has(chave) || existentes.has(chave)) {
            stats.duplicadas++;
            return;
        }
        vistos.add(chave);

        if (!inserir) {
            if (ehCertoErrado) stats.certo_errado++;
            stats.inseridas++;
            return;
        }

        try {
            ordem++;
            const r = inserirQuestao.run(
                item.disciplina,
                item.assunto || '',
                item.enunciado,
                gabarito,
                tipo,
                'BC-' + item.id,
                'Base Completa — ' + (item.area || 'Geral'),
                'valida',
                ordem,
                item.ano,
                item.explicacao || null
            );
            const id = Number(r.lastInsertRowid);
            for (const a of alternativas) {
                inserirAlternativa.run(id, a.letra, a.texto);
            }
            if (ehCertoErrado) stats.certo_errado++;
            stats.inseridas++;
        } catch (e) {
            stats.erros++;
            if (stats.erros <= 5) console.error('erro em', item.id, e.message);
        }
    }

    const executarLote = db.transaction((lote) => {
        for (const item of lote) processar(item, true);
    });

    if (!dry) {
        const carimbo = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
        const backupPath = path.join(
            path.dirname(path.resolve(dbPath)),
            `questoes_backup_base_completa_${carimbo}.db`
        );
        await db.backup(backupPath);
        console.log('Backup criado:', backupPath);
        ordem = db.prepare('SELECT COALESCE(MAX(ordem), 0) m FROM questoes').get().m;
    }

    const rl = readline.createInterface({
        input: fs.createReadStream(CSV_PATH, { encoding: 'utf8' }),
        crlfDelay: Infinity
    });

    let linhasAtuais = [];
    let lote = [];
    let primeira = true;
    let parseFalhas = 0;

    const finalizar = (rec) => {
        const item = parseRegistro(rec);
        if (!item) {
            parseFalhas++;
            stats.ignoradas++;
            return;
        }
        if (dry) {
            processar(item, false);
        } else {
            lote.push(item);
            if (lote.length >= 1000) {
                executarLote(lote);
                lote = [];
            }
        }
    };

    for await (let linha of rl) {
        if (primeira) {
            primeira = false;
            linha = linha.replace(/^\uFEFF/, '');
            continue;
        }
        if (START_RE.test(linha)) {
            if (linhasAtuais.length > 0) {
                finalizar(linhasAtuais.join('\n'));
            }
            linhasAtuais = [linha];
        } else {
            linhasAtuais.push(linha);
        }
    }
    if (linhasAtuais.length > 0) finalizar(linhasAtuais.join('\n'));
    if (!dry && lote.length > 0) executarLote(lote);
    rl.close();

    if (parseFalhas) stats.parse_falhas = parseFalhas;

    console.log(dry ? 'DRY-RUN: nada foi gravado.' : 'Importação concluída.');
    console.log(stats);

    const total = db.prepare('SELECT COUNT(*) c FROM questoes').get().c;
    const alts = db.prepare('SELECT COUNT(*) c FROM alternativas').get().c;
    const doCsv = db.prepare("SELECT COUNT(*) c FROM questoes WHERE numero_original LIKE 'BC-%'").get().c;
    console.log({ total, alts, questoes_base_completa: doCsv });
    db.close();
})();
