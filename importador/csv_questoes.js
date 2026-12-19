/**
 * Leitura de arquivos CSV de questões.
 *
 * Formatos aceitos:
 *  1. Padrão do app: enunciado, a, b, c, d, e, gabarito, disciplina...
 *  2. Banco Cespe/FCC: Perguntas, Alternativas, Resposta, Ano
 *     (alternativas separadas por " | ", no formato "a) texto").
 *  3. Banco Cespe/FCC sem cabeçalho: Q<id>, Pergunta, Alternativas,
 *     Resposta, Ano.
 *
 * Questões de certo/errado vêm com duas alternativas (Certo/Errado) e
 * resposta "c" (Certo) ou "e" (Errado).
 */
const fs = require('fs');
const path = require('path');

function parseCSV(texto) {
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
        } else if (c === ',') {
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

    return linhas.filter(l => l.some(v => String(v).trim() !== ''));
}

function normalizarChave(texto) {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

const DISCIPLINAS_POR_ARQUIVO = [
    ['processualcivil', 'Direito Processual Civil'],
    ['processualpenal', 'Direito Processual Penal'],
    ['administrativo', 'Direito Administrativo'],
    ['constitucional', 'Direito Constitucional'],
    ['portugues', 'Língua Portuguesa'],
    ['tributario', 'Direito Tributário'],
    ['trabalhista', 'Direito do Trabalho'],
    ['penal', 'Direito Penal'],
    ['civil', 'Direito Civil']
];

function inferirDaProva(caminhoCSV) {
    const base = normalizarChave(
        path.basename(String(caminhoCSV || ''), path.extname(String(caminhoCSV || '')))
    ).replace(/[^a-z0-9]/g, '');

    let banca = '';
    if (base.includes('cespe') || base.includes('cebraspe')) banca = 'CESPE';
    else if (base.includes('fcc')) banca = 'FCC';

    let disciplina = '';
    for (const [chave, nome] of DISCIPLINAS_POR_ARQUIVO) {
        if (base.includes(chave)) {
            disciplina = nome;
            break;
        }
    }

    return { banca, disciplina };
}

function expandirAlternativasColadas(parte) {
    const marcador = /(^|\s)([a-eA-E])\)\s/g;
    const posicoes = [];
    let m;

    while ((m = marcador.exec(parte))) {
        posicoes.push(m.index + m[1].length);
    }

    if (posicoes.length <= 1) return [parte];

    const pedacos = [];

    for (let i = 0; i < posicoes.length; i++) {
        const fim = i + 1 < posicoes.length ? posicoes[i + 1] : parte.length;
        const pedaco = parte.slice(posicoes[i], fim).trim();
        if (pedaco) pedacos.push(pedaco);
    }

    return pedacos;
}

function dividirAlternativas(texto) {
    const bruto = String(texto ?? '').trim();
    if (!bruto) return [];

    let partes = bruto
        .split(/\s*\|\s*(?=[a-eA-E][)\].-]\s)/)
        .map(p => p.trim())
        .filter(Boolean);

    if (partes.length <= 1) {
        partes = bruto.split(/\s*\|\s*/).map(p => p.trim()).filter(Boolean);
    }

    const saida = [];
    for (const parte of partes) {
        expandirAlternativasColadas(parte).forEach(p => saida.push(p));
    }

    return saida;
}

function limparTextoAlternativa(parte) {
    return String(parte ?? '')
        .replace(/^[a-eA-E][)\]]\s*/, '')
        .replace(/^[a-eA-E][.-]\s+/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function interpretarAlternativas(alternativasTexto, respostaTexto) {
    const partes = dividirAlternativas(alternativasTexto);
    const resposta = String(respostaTexto ?? '').trim().toLowerCase();

    if (partes.length === 0) return null;

    const textos = partes.map(limparTextoAlternativa);

    // Certo/Errado: duas opções Certo e Errado, resposta c/e.
    const ehCertoErrado = partes.length === 2
        && textos.every(t => ['certo', 'errado'].includes(normalizarChave(t)))
        && ['c', 'e'].includes(resposta);

    if (ehCertoErrado) {
        return {
            tipo: 'certo_errado',
            alternativas: [],
            gabarito: resposta === 'c' ? 'Certo' : 'Errado'
        };
    }

    if (partes.length < 4 || partes.length > 5) return null;

    const letras = partes.map(parte => {
        const m = String(parte).trim().match(/^([a-eA-E])[)\].-]/);
        return m ? m[1].toUpperCase() : null;
    });

    const esperadas = ['A', 'B', 'C', 'D', 'E'].slice(0, partes.length);

    if (letras.some((letra, indice) => letra !== esperadas[indice])) return null;
    if (textos.some(t => !t)) return null;

    const gabarito = resposta.toUpperCase();
    if (!esperadas.includes(gabarito)) return null;

    return {
        tipo: 'multipla_escolha',
        alternativas: partes.map((parte, indice) => ({
            letra: esperadas[indice],
            texto: textos[indice]
        })),
        gabarito
    };
}

function processarLinhasPadrao(linhas, inferencia) {
    const cabecalho = linhas[0].map(v => String(v).trim().toLowerCase());
    const indice = nome => cabecalho.indexOf(nome);
    const questoes = [];
    let ignoradas = 0;

    for (let i = 1; i < linhas.length; i++) {
        const linha = linhas[i];
        const get = nome => {
            const idx = indice(nome);
            return idx >= 0 ? String(linha[idx] ?? '').trim() : '';
        };

        const enunciado = get('enunciado');
        if (!enunciado) continue;

        const alternativas = [];
        ['a', 'b', 'c', 'd', 'e'].forEach(letra => {
            let texto = get(letra);
            if (texto) {
                texto = texto
                    .replace(/^[a-eA-E][)\]]\s*/, '')
                    .replace(/^[a-eA-E][.-]\s+/, '')
                    .trim();
                alternativas.push({ letra: letra.toUpperCase(), texto });
            }
        });

        let gabarito = get('gabarito');
        if (gabarito && alternativas.length > 0) gabarito = gabarito.toUpperCase();

        const tipo = get('tipo') || 'multipla_escolha';

        if (
            tipo === 'multipla_escolha'
            && (alternativas.length < 4 || alternativas.length > 5)
        ) {
            ignoradas++;
            continue;
        }

        const numeroInformado = Number.parseInt(get('numero'), 10);
        const numero = Number.isFinite(numeroInformado) && numeroInformado > 0
            ? numeroInformado
            : questoes.length + 1;

        questoes.push({
            numero,
            numero_original: get('numero_original') || null,
            disciplina: get('disciplina') || inferencia.disciplina,
            assunto: get('assunto') || '',
            enunciado,
            alternativas,
            gabarito: gabarito || null,
            tipo,
            banca: get('banca') || inferencia.banca,
            ano: get('ano') ? Number(get('ano')) : null,
            secao: get('secao') || ''
        });
    }

    return { questoes, ignoradas };
}

function processarLinhasBanco(linhas, inferencia) {
    // Formato com cabeçalho Perguntas, Alternativas, Resposta, Ano ou
    // sem cabeçalho com Q<id>, Pergunta, Alternativas, Resposta, Ano.
    const primeira = linhas[0].map(v => String(v).trim().toLowerCase());
    const temCabecalho = primeira.includes('perguntas')
        && primeira.includes('alternativas')
        && primeira.includes('resposta');

    let indicePergunta = 0;
    let indiceAlternativas = 1;
    let indiceResposta = 2;
    let indiceAno = 3;
    let indiceId = -1;
    let inicio = 0;

    if (temCabecalho) {
        indicePergunta = primeira.indexOf('perguntas');
        indiceAlternativas = primeira.indexOf('alternativas');
        indiceResposta = primeira.indexOf('resposta');
        indiceAno = primeira.indexOf('ano');
        indiceId = primeira.indexOf('id');
        inicio = 1;
    } else if (/^Q\d+$/i.test(String(linhas[0][0] ?? '').trim())) {
        indiceId = 0;
        indicePergunta = 1;
        indiceAlternativas = 2;
        indiceResposta = 3;
        indiceAno = 4;
    } else {
        return null;
    }

    const questoes = [];
    let ignoradas = 0;

    for (let i = inicio; i < linhas.length; i++) {
        const linha = linhas[i];
        const enunciado = String(linha[indicePergunta] ?? '').trim();
        const alternativaTexto = String(linha[indiceAlternativas] ?? '');
        const respostaTexto = String(linha[indiceResposta] ?? '');
        const anoTexto = indiceAno >= 0 ? String(linha[indiceAno] ?? '').trim() : '';
        const idTexto = indiceId >= 0 ? String(linha[indiceId] ?? '').trim() : '';

        if (!enunciado) {
            ignoradas++;
            continue;
        }

        const interpretadas = interpretarAlternativas(alternativaTexto, respostaTexto);

        if (!interpretadas) {
            ignoradas++;
            continue;
        }

        const ano = Number.parseInt(anoTexto, 10);

        questoes.push({
            numero: questoes.length + 1,
            numero_original: /^Q\d+$/i.test(idTexto) ? idTexto.toUpperCase() : null,
            disciplina: inferencia.disciplina,
            assunto: '',
            enunciado,
            alternativas: interpretadas.alternativas,
            gabarito: interpretadas.gabarito,
            tipo: interpretadas.tipo,
            banca: inferencia.banca,
            ano: Number.isFinite(ano) && ano > 0 ? ano : null,
            secao: ''
        });
    }

    return { questoes, ignoradas };
}

function processarCSV(texto, caminhoCSV = '') {
    const conteudo = String(texto ?? '').replace(/^\uFEFF/, '');
    const linhas = parseCSV(conteudo);

    if (linhas.length === 0) {
        return { erro: 'CSV vazio ou sem cabeçalho.' };
    }

    const inferencia = inferirDaProva(caminhoCSV);
    const cabecalho = linhas[0].map(v => String(v).trim().toLowerCase());

    let resultado;
    let formato;

    if (cabecalho.includes('enunciado')) {
        resultado = processarLinhasPadrao(linhas, inferencia);
        formato = 'padrao';
    } else {
        resultado = processarLinhasBanco(linhas, inferencia);
        formato = 'banco';
    }

    if (!resultado) {
        return {
            erro: 'Formato de CSV não reconhecido. Use as colunas enunciado, a, b, c, d, e, gabarito ou Perguntas, Alternativas, Resposta, Ano.'
        };
    }

    return {
        questoes: resultado.questoes,
        ignoradas: resultado.ignoradas,
        total_questoes: resultado.questoes.length,
        total_paginas: 1,
        ocr: false,
        formato,
        banca: inferencia.banca,
        disciplina: inferencia.disciplina
    };
}

function lerArquivoCSV(caminhoCSV) {
    const resolvido = path.resolve(String(caminhoCSV || ''));
    const texto = fs.readFileSync(resolvido, 'utf8');
    return processarCSV(texto, resolvido);
}

module.exports = {
    parseCSV,
    processarCSV,
    lerArquivoCSV,
    inferirDaProva
};
