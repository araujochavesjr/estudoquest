// ======================================================
// EDITAIS DE CONCURSOS
// Fonte principal: API pública do Concursor
// (https://concursor.com.br/api/v1/public/editais).
// Previstos sem edital: busca em notícias (Google Notícias,
// Bing, G1 Concursos e Concursos no Brasil).
// Guarda tudo no SQLite local e mantém o edital verticalizado.
// ======================================================

const https = require('https');
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const API_BASE = (process.env.EQ_EDITAIS_API || 'https://concursor.com.br/api/v1/public').replace(/\/+$/, '');
const SITE_BASE = (process.env.EQ_EDITAIS_SITE || 'https://concursor.com.br').replace(/\/+$/, '');
const POR_PAGINA = 200;
const LIMITE_NOTICIAS = 150;
const STATUS_BUSCADOS = ['inscricoes_abertas', 'previsto', 'em_andamento'];

const ROTULOS_STATUS = {
    inscricoes_abertas: 'Inscrições abertas',
    previsto: 'Inscrições em breve',
    em_andamento: 'Em andamento',
    indefinido: 'Situação a confirmar',
    encerrado: 'Encerrado'
};

let db = null;

// ------------------------------------------------------
// BANCO DE DADOS
// ------------------------------------------------------

function inicializarEditais(conexao) {
    db = conexao;
    if (!db) return;

    db.exec(`
        CREATE TABLE IF NOT EXISTS editais (
            slug TEXT PRIMARY KEY,
            nome TEXT NOT NULL,
            titulo TEXT,
            orgao TEXT,
            banca TEXT,
            uf TEXT,
            ano INTEGER,
            tipo TEXT,
            status TEXT NOT NULL DEFAULT 'indefinido',
            status_rotulo TEXT,
            fase_declarada TEXT,
            inscricao_inicio TEXT,
            inscricao_fim TEXT,
            inscricao_texto TEXT,
            prova_data TEXT,
            prova_texto TEXT,
            vagas TEXT,
            documentos INTEGER NOT NULL DEFAULT 0,
            atualizado_oficial TEXT,
            verificado_em TEXT,
            url_oficial TEXT,
            detalhe_json TEXT,
            detalhe_em TEXT,
            atualizado_em TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS editais_previstos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            titulo TEXT NOT NULL,
            link TEXT UNIQUE,
            fonte TEXT,
            descricao TEXT,
            publicado_em TEXT,
            consulta TEXT,
            buscado_em TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS editais_meta (
            chave TEXT PRIMARY KEY,
            valor TEXT
        );

        CREATE TABLE IF NOT EXISTS edital_topicos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            slug TEXT NOT NULL,
            disciplina TEXT NOT NULL,
            ordem INTEGER NOT NULL DEFAULT 0,
            topico TEXT NOT NULL,
            estudado INTEGER NOT NULL DEFAULT 0,
            estudado_em TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_edital_topicos_slug
            ON edital_topicos(slug);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_edital_topicos_unico
            ON edital_topicos(slug, disciplina, topico);
    `);
}

function garantirBanco() {
    if (!db) throw new Error('Banco de editais não inicializado.');
}

function definirMeta(chave, valor) {
    db.prepare(`
        INSERT INTO editais_meta (chave, valor) VALUES (?, ?)
        ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor
    `).run(chave, String(valor == null ? '' : valor));
}

function obterMeta() {
    const linhas = db.prepare('SELECT chave, valor FROM editais_meta').all();
    const meta = {};
    for (const linha of linhas) meta[linha.chave] = linha.valor;
    return meta;
}

// ------------------------------------------------------
// REDE
// ------------------------------------------------------

function requisitar(urlTexto, redirecionamentos = 5, opcoes = {}) {
    const ignorarCertificado = Boolean(opcoes && opcoes.ignorarCertificado);
    return new Promise((resolve, reject) => {
        let url;
        try {
            url = new URL(urlTexto);
        } catch (erro) {
            reject(new Error('Endereço inválido.'));
            return;
        }

        const transporte = url.protocol === 'http:' ? http : https;
        const requisicao = transporte.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
                'Accept': 'application/json, application/xml, text/xml, application/pdf, */*',
                'Accept-Language': 'pt-BR,pt;q=0.9'
            },
            timeout: 30000,
            rejectUnauthorized: !ignorarCertificado
        }, resposta => {
            const codigo = resposta.statusCode || 0;

            if ([301, 302, 303, 307, 308].includes(codigo) && resposta.headers.location && redirecionamentos > 0) {
                resposta.resume();
                const proxima = new URL(resposta.headers.location, url).toString();
                requisitar(proxima, redirecionamentos - 1).then(resolve, reject);
                return;
            }

            const partes = [];
            resposta.on('data', parte => partes.push(parte));
            resposta.on('end', () => {
                if (codigo !== 200) {
                    const erro = new Error(`Resposta ${codigo} do servidor.`);
                    erro.status = codigo;
                    reject(erro);
                    return;
                }
                let buffer = Buffer.concat(partes);
                const encoding = String(resposta.headers['content-encoding'] || '').toLowerCase();
                try {
                    if (encoding.includes('gzip')) buffer = zlib.gunzipSync(buffer);
                    else if (encoding.includes('deflate')) buffer = zlib.inflateSync(buffer);
                    else if (encoding.includes('br')) buffer = zlib.brotliDecompressSync(buffer);
                } catch (erro) {}
                resolve(buffer);
            });
            resposta.on('error', reject);
        });

        requisicao.on('timeout', () => {
            requisicao.destroy();
            const erro = new Error('Tempo esgotado.');
            erro.code = 'ETIMEDOUT';
            reject(erro);
        });
        requisicao.on('error', reject);
    });
}

async function requisitarJson(url) {
    const buffer = await requisitar(url);
    try {
        return JSON.parse(buffer.toString('utf8'));
    } catch (erro) {
        throw new Error('Resposta inválida do serviço de editais.');
    }
}

function traduzirErro(erro) {
    const codigo = String((erro && erro.code) || '');
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(codigo)) {
        return 'Sem conexão com o serviço de editais.';
    }
    if (erro && erro.status) return `O serviço de editais respondeu ${erro.status}. Tente novamente.`;
    return (erro && erro.message) || 'Erro desconhecido.';
}

async function buscarListaStatus(status) {
    const itens = [];
    let total = null;
    let verificado = '';
    let offset = 0;

    for (let pagina = 0; pagina < 15; pagina++) {
        const url = `${API_BASE}/editais?status=${encodeURIComponent(status)}&limit=${POR_PAGINA}&offset=${offset}`;
        const dados = await requisitarJson(url);
        const lote = Array.isArray(dados.items) ? dados.items : [];

        if (total === null) total = Number(dados.total) || lote.length;
        if (dados.checked_at) verificado = dados.checked_at;

        itens.push(...lote);
        offset += lote.length;

        if (lote.length === 0 || itens.length >= total) break;
    }

    return { itens, total: total || 0, verificado };
}

// ------------------------------------------------------
// BUSCA NA WEB (previstos e anunciados)
// ------------------------------------------------------

function decodificarXml(texto) {
    return String(texto || '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, numero) => String.fromCharCode(Number(numero)))
        .replace(/&nbsp;/g, ' ')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

function limparHtml(texto) {
    return decodificarXml(String(texto || ''))
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function primeiro(texto, regex) {
    const encontrado = regex.exec(texto);
    return encontrado ? encontrado[1] : '';
}

function parsearRss(xml, consulta) {
    const itens = [];
    const blocos = String(xml || '').match(/<item>[\s\S]*?<\/item>/g) || [];

    for (const bloco of blocos) {
        const tituloBruto = limparHtml(primeiro(bloco, /<title>([\s\S]*?)<\/title>/));
        const link = decodificarXml(primeiro(bloco, /<link>([\s\S]*?)<\/link>/)).trim();
        const dataBruta = limparHtml(primeiro(bloco, /<pubDate>([\s\S]*?)<\/pubDate>/));
        const descricao = limparHtml(primeiro(bloco, /<description>([\s\S]*?)<\/description>/)).slice(0, 420);
        const blocoFonte = /<source[^>]*>([\s\S]*?)<\/source>/.exec(bloco);
        let fonte = blocoFonte ? limparHtml(blocoFonte[1]) : '';

        if (!tituloBruto || !link || !/^https?:\/\//i.test(link)) continue;

        let titulo = tituloBruto;
        if (fonte && titulo.endsWith(' - ' + fonte)) {
            titulo = titulo.slice(0, -(fonte.length + 3)).trim();
        }

        if (!fonte) {
            try { fonte = new URL(link).hostname.replace(/^www\./i, ''); } catch (erro) { fonte = ''; }
        }

        const data = new Date(dataBruta);
        itens.push({
            titulo,
            link,
            fonte,
            descricao,
            publicadoEm: Number.isNaN(data.getTime()) ? '' : data.toISOString(),
            consulta
        });
    }

    const vistos = new Set();
    return itens
        .filter(item => {
            if (vistos.has(item.link)) return false;
            vistos.add(item.link);
            return true;
        })
        .slice(0, 60);
}

function ehNoticiaConcurso(item) {
    const texto = semAcento(`${(item && item.titulo) || ''} ${(item && item.descricao) || ''}`);
    return /concurso|edital|previsto|selecao|vaga/.test(texto);
}

async function buscarNoticiasPrevistos() {
    const proximo = new Date().getFullYear() + 1;

    const consultasGoogle = [
        `concursos públicos previstos editais ${proximo}`,
        `novos concursos públicos edital ${proximo}`,
        `concursos públicos anunciados ${proximo}`
    ];
    const consultasBing = [
        `concursos previstos editais ${proximo}`,
        `concursos públicos ${proximo} edital previsto`
    ];
    const feedsDiretos = [
        { url: 'https://g1.globo.com/rss/g1/trabalho-e-carreira/concursos/', consulta: 'G1 Concursos' },
        { url: 'https://concursosnobrasil.com/feed/', consulta: 'Concursos no Brasil' }
    ];

    const tarefas = [];

    for (const consulta of consultasGoogle) {
        const url = `https://news.google.com/rss/search?q=${encodeURIComponent(consulta)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
        tarefas.push((async () => {
            try {
                const xml = (await requisitar(url)).toString('utf8');
                return parsearRss(xml, consulta).filter(ehNoticiaConcurso);
            } catch (erro) {
                return [];
            }
        })());
    }

    for (const consulta of consultasBing) {
        const url = `https://www.bing.com/search?q=${encodeURIComponent(consulta)}&format=rss&cc=BR&setlang=pt-BR`;
        tarefas.push((async () => {
            try {
                const xml = (await requisitar(url)).toString('utf8');
                return parsearRss(xml, consulta).filter(ehNoticiaConcurso);
            } catch (erro) {
                return [];
            }
        })());
    }

    for (const feed of feedsDiretos) {
        tarefas.push((async () => {
            try {
                const xml = (await requisitar(feed.url)).toString('utf8');
                return parsearRss(xml, feed.consulta).filter(ehNoticiaConcurso);
            } catch (erro) {
                return [];
            }
        })());
    }

    const resultados = await Promise.all(tarefas);
    const vistos = new Set();
    const agregados = [];

    for (const lista of resultados) {
        for (const item of (lista || [])) {
            if (!item || !item.link || vistos.has(item.link)) continue;
            vistos.add(item.link);
            agregados.push(item);
            if (agregados.length >= LIMITE_NOTICIAS) break;
        }
        if (agregados.length >= LIMITE_NOTICIAS) break;
    }

    return agregados;
}

// ------------------------------------------------------
// LISTAGEM E SINCRONIZAÇÃO
// ------------------------------------------------------

function mapearItemApi(item) {
    const inscricoes = item.inscricoes || null;
    const prova = item.prova || null;

    return {
        slug: String(item.slug || '').trim(),
        nome: String(item.name || item.title || item.slug || '').trim(),
        titulo: item.title || item.name || '',
        orgao: item.organ || '',
        banca: item.board || '',
        uf: item.uf || '',
        ano: Number(item.year) || null,
        tipo: item.kind || '',
        status: item.status || 'indefinido',
        status_rotulo: item.status_label || ROTULOS_STATUS[item.status] || '',
        fase_declarada: item.declared_phase || '',
        inscricao_inicio: (inscricoes && inscricoes.start) || '',
        inscricao_fim: (inscricoes && inscricoes.end) || '',
        inscricao_texto: (inscricoes && inscricoes.display) || '',
        prova_data: (prova && prova.start) || '',
        prova_texto: (prova && prova.display) || '',
        vagas: item.vagas || '',
        documentos: Number(item.documents_count) || 0,
        atualizado_oficial: item.last_official_update || '',
        verificado_em: item.last_checked_at || ''
    };
}

function hojeIso() {
    const agora = new Date();
    return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
}

// A API do Concursor demora para mudar o status. Aqui o status é
// corrigido pelas datas de inscrição e de prova.
function statusAtivo(status, inscricaoInicio, inscricaoFim, provaData, hoje = hojeIso()) {
    if (status === 'encerrado') return 'encerrado';
    if (provaData && provaData < hoje) return 'encerrado';
    if (!provaData && inscricaoFim && inscricaoFim < hoje) return 'encerrado';
    if (status === 'previsto') {
        if (inscricaoInicio && inscricaoInicio <= hoje && (!inscricaoFim || inscricaoFim >= hoje)) {
            return 'inscricoes_abertas';
        }
        return 'previsto';
    }
    if (inscricaoInicio && inscricaoInicio <= hoje && inscricaoFim && inscricaoFim >= hoje) {
        return 'inscricoes_abertas';
    }
    if (status === 'inscricoes_abertas' && inscricaoFim && inscricaoFim < hoje) {
        return 'em_andamento';
    }
    return status;
}

function formatarEdital(linha, hoje = hojeIso()) {
    if (!linha) return null;

    const status = statusAtivo(linha.status, linha.inscricao_inicio, linha.inscricao_fim, linha.prova_data, hoje);

    return {
        slug: linha.slug,
        nome: linha.nome,
        titulo: linha.titulo || linha.nome,
        orgao: linha.orgao || '',
        banca: linha.banca || '',
        uf: linha.uf || '',
        ano: linha.ano || null,
        tipo: linha.tipo || '',
        status,
        statusRotulo: status === linha.status
            ? (linha.status_rotulo || ROTULOS_STATUS[status] || '')
            : (ROTULOS_STATUS[status] || linha.status_rotulo || ''),
        fase: linha.fase_declarada || '',
        inscricoes: {
            inicio: linha.inscricao_inicio || '',
            fim: linha.inscricao_fim || '',
            texto: linha.inscricao_texto || ''
        },
        prova: {
            data: linha.prova_data || '',
            texto: linha.prova_texto || ''
        },
        vagas: linha.vagas || '',
        documentos: linha.documentos || 0,
        temEdital: (linha.documentos || 0) > 0,
        atualizadoOficial: linha.atualizado_oficial || '',
        verificadoEm: linha.verificado_em || '',
        urlOficial: linha.url_oficial || '',
        urlFonte: `${SITE_BASE}/editais/${linha.slug}`,
        verticalizado: {
            total: linha.vert_total || 0,
            estudados: linha.vert_estudados || 0
        }
    };
}

function listarPrevistos() {
    return db.prepare(`
        SELECT titulo, link, fonte, descricao, publicado_em, consulta, buscado_em
        FROM editais_previstos
        ORDER BY id ASC
    `).all().map(linha => ({
        titulo: limparHtml(linha.titulo),
        link: linha.link,
        fonte: limparHtml(linha.fonte || ''),
        descricao: limparHtml(linha.descricao || ''),
        publicadoEm: linha.publicado_em || '',
        consulta: linha.consulta || '',
        buscadoEm: linha.buscado_em || ''
    }));
}

function listarEditais() {
    garantirBanco();

    const linhas = db.prepare(`
        SELECT e.*,
            (SELECT COUNT(*) FROM edital_topicos t WHERE t.slug = e.slug) AS vert_total,
            (SELECT COUNT(*) FROM edital_topicos t WHERE t.slug = e.slug AND t.estudado = 1) AS vert_estudados
        FROM editais e
        ORDER BY
            CASE e.status
                WHEN 'inscricoes_abertas' THEN 0
                WHEN 'previsto' THEN 1
                WHEN 'em_andamento' THEN 2
                ELSE 3
            END,
            e.nome COLLATE NOCASE
    `).all();

    const hoje = hojeIso();
    const itens = linhas
        .map(linha => formatarEdital(linha, hoje))
        .filter(item => item && item.status !== 'encerrado')
        .sort((a, b) => {
            const peso = { inscricoes_abertas: 0, previsto: 1, em_andamento: 2 };
            const diferenca = (peso[a.status] ?? 3) - (peso[b.status] ?? 3);
            if (diferenca !== 0) return diferenca;
            return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR');
        });
    const previstos = listarPrevistos();
    const meta = obterMeta();

    return {
        itens,
        previstos,
        meta: {
            atualizadoEm: meta.atualizado_em || '',
            verificadoEm: meta.verificado_em || '',
            noticiasEm: meta.noticias_em || '',
            totalAbrir: itens.filter(item => item.status === 'previsto').length,
            totalAndamento: itens.filter(item => item.status !== 'previsto').length,
            totalPrevistos: previstos.length
        }
    };
}

function salvarSincronizacao({ itens = [], previstos = [], verificadoEm = '', removerAusentes = true }) {
    garantirBanco();

    const agora = new Date().toISOString();

    const upsert = db.prepare(`
        INSERT INTO editais (
            slug, nome, titulo, orgao, banca, uf, ano, tipo, status, status_rotulo,
            fase_declarada, inscricao_inicio, inscricao_fim, inscricao_texto,
            prova_data, prova_texto, vagas, documentos, atualizado_oficial,
            verificado_em, atualizado_em
        ) VALUES (
            @slug, @nome, @titulo, @orgao, @banca, @uf, @ano, @tipo, @status, @status_rotulo,
            @fase_declarada, @inscricao_inicio, @inscricao_fim, @inscricao_texto,
            @prova_data, @prova_texto, @vagas, @documentos, @atualizado_oficial,
            @verificado_em, @atualizado_em
        )
        ON CONFLICT(slug) DO UPDATE SET
            nome = excluded.nome,
            titulo = excluded.titulo,
            orgao = excluded.orgao,
            banca = excluded.banca,
            uf = excluded.uf,
            ano = excluded.ano,
            tipo = excluded.tipo,
            status = excluded.status,
            status_rotulo = excluded.status_rotulo,
            fase_declarada = excluded.fase_declarada,
            inscricao_inicio = excluded.inscricao_inicio,
            inscricao_fim = excluded.inscricao_fim,
            inscricao_texto = excluded.inscricao_texto,
            prova_data = excluded.prova_data,
            prova_texto = excluded.prova_texto,
            vagas = excluded.vagas,
            documentos = excluded.documentos,
            atualizado_oficial = excluded.atualizado_oficial,
            verificado_em = excluded.verificado_em,
            atualizado_em = excluded.atualizado_em
    `);

    const transacao = db.transaction(() => {
        const slugs = new Set();

        for (const item of itens) {
            const mapeado = mapearItemApi(item);
            if (!mapeado.slug || !mapeado.nome) continue;
            slugs.add(mapeado.slug);
            upsert.run({ ...mapeado, atualizado_em: agora });
        }

        if (removerAusentes) {
            const existentes = db.prepare('SELECT slug FROM editais').all();
            const remover = db.prepare('DELETE FROM editais WHERE slug = ?');
            for (const existente of existentes) {
                if (!slugs.has(existente.slug)) remover.run(existente.slug);
            }
        }

        if (Array.isArray(previstos) && previstos.length > 0) {
            db.prepare('DELETE FROM editais_previstos').run();
            const inserir = db.prepare(`
                INSERT OR IGNORE INTO editais_previstos
                    (titulo, link, fonte, descricao, publicado_em, consulta, buscado_em)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `);
            for (const noticia of previstos) {
                if (!noticia || !noticia.titulo || !noticia.link) continue;
                inserir.run(
                    limparHtml(noticia.titulo),
                    noticia.link,
                    limparHtml(noticia.fonte || ''),
                    limparHtml(noticia.descricao || ''),
                    noticia.publicadoEm || '',
                    noticia.consulta || '',
                    agora
                );
            }
        }
    });

    transacao();

    definirMeta('atualizado_em', agora);
    if (verificadoEm) definirMeta('verificado_em', verificadoEm);
    if (previstos.length > 0) definirMeta('noticias_em', agora);

    return listarEditais();
}

async function atualizarEditais() {
    garantirBanco();

    const resultados = await Promise.all(
        STATUS_BUSCADOS.map(status =>
            buscarListaStatus(status).catch(erro => ({ itens: [], total: 0, verificado: '', erro }))
        )
    );

    const itens = [];
    const falhas = [];
    let verificadoEm = '';

    resultados.forEach((resultado, indice) => {
        if (resultado.erro) {
            falhas.push(STATUS_BUSCADOS[indice]);
            return;
        }
        itens.push(...resultado.itens);
        if (resultado.verificado) verificadoEm = resultado.verificado;
    });

    if (itens.length === 0 && falhas.length === STATUS_BUSCADOS.length) {
        throw new Error('Não foi possível conectar ao serviço de editais. Verifique sua internet e tente novamente.');
    }

    const previstos = await buscarNoticiasPrevistos();

    return salvarSincronizacao({
        itens,
        previstos,
        verificadoEm,
        removerAusentes: falhas.length === 0
    });
}

// ------------------------------------------------------
// DETALHE DO EDITAL
// ------------------------------------------------------

function semAcento(texto) {
    return String(texto || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function tituloLimpo(texto) {
    return String(texto || '').replace(/\s+/g, ' ').trim();
}

function listarCandidatosPdf(documentos) {
    const ignorar = /retificacao|gabarito|resultado|cronograma|homologacao|impugnacao|convocacao|convocado|recurso|resposta|complementar|aditivo|retificad|classificacao|nomeacao|chamamento|edital de convocacao/i;
    const candidatos = [];

    for (const documento of documentos || []) {
        if (!documento || !documento.url) continue;
        if (!/^https?:\/\//i.test(documento.url)) continue;
        let urlLegivel = documento.url;
        try { urlLegivel = decodeURIComponent(documento.url); } catch (erro) {}
        const texto = semAcento(`${documento.rotulo} ${documento.tipo} ${urlLegivel}`);

        if (ignorar.test(texto)) continue;

        let pontos = 0;
        if (/conteudo|programatic|programa/.test(texto)) pontos += 12;
        if (/edital de abertura|edital de abertura de inscricoes|abertura/.test(texto)) pontos += 8;
        if (/edital/.test(texto)) pontos += 3;
        if (['consolidado', 'abertura', 'edital', 'edital_abertura'].includes(documento.tipo)) pontos += 4;
        if (/\.pdf(\?|#|$)/i.test(documento.url)) pontos += 8;
        if (/anexo/.test(texto)) pontos += 1;

        candidatos.push({ documento, pontos });
    }

    if (candidatos.length === 0) {
        // Último recurso: qualquer PDF que não seja claramente secundário.
        for (const documento of documentos || []) {
            if (!documento || !documento.url) continue;
            if (!/^https?:\/\//i.test(documento.url)) continue;
            let urlLegivel = documento.url;
            try { urlLegivel = decodeURIComponent(documento.url); } catch (erro) {}
            const texto = semAcento(`${documento.rotulo} ${documento.tipo} ${urlLegivel}`);
            if (ignorar.test(texto)) continue;
            candidatos.push({ documento, pontos: 1 });
        }
    }

    candidatos.sort((a, b) => b.pontos - a.pontos);
    return candidatos.map(item => item.documento);
}

function escolherPdfConteudo(documentos) {
    const lista = listarCandidatosPdf(documentos);
    return lista.length ? lista[0] : null;
}

function normalizarDetalhe(bruto, linha) {
    const slug = bruto.slug || (linha && linha.slug) || '';

    const documentos = (Array.isArray(bruto.documents) ? bruto.documents : [])
        .filter(documento => documento && !documento.is_void)
        .map(documento => ({
            id: documento.id ? String(documento.id) : '',
            rotulo: documento.label || 'Documento',
            tipo: documento.doc_type || '',
            tipoRotulo: documento.doc_type_label || '',
            data: documento.official_date || '',
            url: documento.open_url || documento.url || ''
        }))
        .filter(documento => /^https?:\/\//i.test(documento.url));

    const fatos = (Array.isArray(bruto.facts) ? bruto.facts : []).map(fato => ({
        chave: fato.key || '',
        rotulo: fato.label || '',
        valor: fato.display || '',
        citacao: fato.quote || '',
        pagina: fato.page || null,
        documento: fato.document_label || ''
    }));

    const inscricoes = bruto.inscricoes || {};
    const prova = bruto.prova || {};

    return {
        slug,
        nome: bruto.name || (linha && linha.nome) || '',
        titulo: bruto.title || '',
        orgao: bruto.organ || '',
        banca: bruto.board || '',
        uf: bruto.uf || '',
        ano: Number(bruto.year) || null,
        tipo: bruto.kind || '',
        status: bruto.status || (linha && linha.status) || '',
        statusRotulo: bruto.status_label || ROTULOS_STATUS[bruto.status] || '',
        fase: bruto.declared_phase || '',
        inscricoes: {
            inicio: inscricoes.start || '',
            fim: inscricoes.end || '',
            texto: inscricoes.display || ''
        },
        prova: {
            data: prova.start || '',
            texto: prova.display || ''
        },
        vagas: bruto.vagas || '',
        urlOficial: bruto.official_url || '',
        urlFonte: `${SITE_BASE}/editais/${slug}`,
        urlResumo: `${API_BASE}/editais/${encodeURIComponent(slug)}/resumo.pdf`,
        fatos,
        documentos,
        pdfConteudo: escolherPdfConteudo(documentos),
        verificadoEm: bruto.last_checked_at || '',
        atualizadoOficial: bruto.last_official_update || ''
    };
}

function aplicarStatusAtivoDetalhe(detalhe) {
    if (!detalhe) return detalhe;
    const inscricoes = detalhe.inscricoes || {};
    const prova = detalhe.prova || {};
    const status = statusAtivo(detalhe.status, inscricoes.inicio, inscricoes.fim, prova.data);
    if (status !== detalhe.status) {
        detalhe.status = status;
        detalhe.statusRotulo = ROTULOS_STATUS[status] || detalhe.statusRotulo || '';
    }
    return detalhe;
}

async function obterDetalheEdital(slug, forcar = false) {
    garantirBanco();

    const alvo = String(slug || '').trim();
    if (!alvo) throw new Error('Edital inválido.');

    const linha = db.prepare('SELECT * FROM editais WHERE slug = ?').get(alvo);

    if (linha && linha.detalhe_json && !forcar) {
        try {
            return aplicarStatusAtivoDetalhe(JSON.parse(linha.detalhe_json));
        } catch (erro) {}
    }

    let bruto;
    try {
        bruto = await requisitarJson(`${API_BASE}/editais/${encodeURIComponent(alvo)}`);
    } catch (erro) {
        if (linha && linha.detalhe_json) {
            try { return JSON.parse(linha.detalhe_json); } catch (erroCache) {}
        }
        throw new Error(traduzirErro(erro));
    }

    const detalhe = aplicarStatusAtivoDetalhe(normalizarDetalhe(bruto, linha));

    if (linha) {
        db.prepare(`
            UPDATE editais
            SET detalhe_json = ?,
                detalhe_em = CURRENT_TIMESTAMP,
                url_oficial = COALESCE(NULLIF(?, ''), url_oficial),
                documentos = CASE WHEN ? > 0 THEN ? ELSE documentos END
            WHERE slug = ?
        `).run(
            JSON.stringify(detalhe),
            detalhe.urlOficial || '',
            detalhe.documentos.length,
            detalhe.documentos.length,
            alvo
        );
    }

    return detalhe;
}

// ------------------------------------------------------
// EDIAL VERTICALIZADO (conteúdo programático)
// ------------------------------------------------------

const GRUPOS_CONTEUDO = /^(ensino|nivel|niveis|cargo|cargos|escolaridade|funcao|emprego|requisitos|quadro|tabela|anexo|edital|concurso|governo|prefeitura|camara|estado|municipio|secretaria|observacao|nota|disposicoes|orientacoes|instrucoes)/;

function formatarNomeDisciplina(nome) {
    const limpo = tituloLimpo(nome).replace(/[:;]+$/, '');
    if (!limpo) return '';
    if (limpo !== limpo.toUpperCase()) return limpo;

    const conectores = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'com', 'no', 'na', 'nos', 'nas', 'a', 'o', 'as', 'os', 'ou']);
    return limpo.toLowerCase().split(' ').map((palavra, indice) => {
        if (indice > 0 && conectores.has(palavra)) return palavra;
        return palavra.charAt(0).toUpperCase() + palavra.slice(1);
    }).join(' ');
}

function ehCabecalhoDisciplina(linha) {
    if (!linha || linha.length < 3 || linha.length > 70) return false;

    const soMaiusculas = /^[A-ZÀ-Ý0-9\s\-–—:()ºª\/.,&]+$/.test(linha);
    const terminaDoisPontos = /:\s*$/.test(linha) && linha.length <= 60 && linha.split(/\s+/).length <= 7;

    if (!soMaiusculas && !terminaDoisPontos) return false;

    const letras = linha.replace(/[^A-Za-zÀ-Ýà-ÿ]/g, '');
    if (letras.length < 3) return false;

    const palavras = linha.split(/\s+/).filter(Boolean);
    if (palavras.length > 8) return false;
    if (/[.;,]$/.test(linha)) return false;
    if (/^\d/.test(linha)) return false;
    if (/^[A-Za-z]\s*[-–—)]/.test(linha)) return false;
    if (GRUPOS_CONTEUDO.test(semAcento(linha))) return false;

    return true;
}

function extrairTopicosDaLinhas(linhas) {
    const texto = tituloLimpo(linhas.join(' '));
    if (!texto) return [];

    const partes = texto.split(/(?<=[.;:])\s+(?=[A-ZÀ-Ý0-9“"])/);
    const vistos = new Set();
    const topicos = [];

    for (const parte of partes) {
        let topico = parte
            .replace(/^[\-–—•*·]+\s*/, '')
            .replace(/^\(?[a-z0-9]{1,2}\)\s+/i, '')
            .trim();

        if (!topico || topico.length < 4) continue;
        if (topico.length > 420) topico = topico.slice(0, 420).trim() + '...';

        const chave = semAcento(topico);
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        topicos.push(topico);

        if (topicos.length >= 150) break;
    }

    return topicos;
}

function ehLinhaDeGrupo(linha) {
    if (!linha || linha.length > 70) return false;
    if (!/^[A-ZÀ-Ý0-9\s\-–—:()ºª\/.,&]+$/.test(linha)) return false;
    return GRUPOS_CONTEUDO.test(semAcento(linha));
}

function parsearSecaoConteudo(linhas) {
    const disciplinas = [];
    let atual = null;
    const soltas = [];

    for (const linha of linhas) {
        if (ehLinhaDeGrupo(linha)) continue;
        if (ehCabecalhoDisciplina(linha)) {
            atual = { nome: formatarNomeDisciplina(linha), linhas: [] };
            disciplinas.push(atual);
            continue;
        }
        if (atual) atual.linhas.push(linha);
        else soltas.push(linha);
    }

    const resultado = disciplinas
        .map(item => ({ nome: item.nome, topicos: extrairTopicosDaLinhas(item.linhas) }))
        .filter(item => item.nome && item.topicos.length > 0);

    if (resultado.length === 0 && soltas.length > 0) {
        const topicos = extrairTopicosDaLinhas(soltas);
        if (topicos.length > 0) {
            resultado.push({ nome: 'Conteúdo programático', topicos });
        }
    }

    return resultado;
}

function contarTopicos(disciplinas) {
    return (disciplinas || []).reduce((soma, item) => soma + (item.topicos ? item.topicos.length : 0), 0);
}

// Recebe o texto do PDF ou o texto colado pelo usuário e devolve
// [{ nome, topicos: [] }]. Usa o título "Conteúdo programático"
// como marca do início da seção.
function parsearConteudoProgramatico(texto) {
    const linhas = String(texto || '')
        .replace(/\r/g, '')
        .split('\n')
        .map(tituloLimpo)
        .filter(Boolean)
        .filter(linha => !/^p[áa]gina\s+\d+/i.test(linha))
        .filter(linha => !/^\d+\s*\/\s*\d+$/.test(linha));

    if (linhas.length === 0) return [];

    const candidatos = [];
    linhas.forEach((linha, indice) => {
        const chave = semAcento(linha);
        if (
            linha.length <= 120
            && /^(anexo\s+[ivxlcdm0-9]+\s*[-–—.:]?\s*)?conteudos?\s+programaticos?\b/.test(chave)
        ) {
            candidatos.push(indice);
        }
    });

    let melhor = [];

    for (const indice of candidatos) {
        const bloco = [];
        for (let i = indice + 1; i < linhas.length; i++) {
            const linha = linhas[i];
            if (/^anexo\s+[ivxlcdm0-9]+\b/i.test(linha)) break;
            if (/^(gabarito|resultado|quadro de provas|anexo)\b/i.test(semAcento(linha)) && bloco.length > 25) break;
            bloco.push(linha);
        }

        const disciplinas = parsearSecaoConteudo(bloco);
        if (contarTopicos(disciplinas) > contarTopicos(melhor)) {
            melhor = disciplinas;
        }
    }

    // Texto colado sem o título "Conteúdo programático": tenta ler direto.
    if (contarTopicos(melhor) === 0) {
        const direto = parsearSecaoConteudo(linhas);
        if (contarTopicos(direto) > 0) melhor = direto;
    }

    return melhor;
}

function obterVerticalizado(slug) {
    garantirBanco();

    const alvo = String(slug || '').trim();
    if (!alvo) throw new Error('Edital inválido.');

    const linhas = db.prepare(`
        SELECT id, disciplina, topico, estudado
        FROM edital_topicos
        WHERE slug = ?
        ORDER BY id
    `).all(alvo);

    const disciplinas = [];
    const mapa = new Map();

    for (const linha of linhas) {
        let grupo = mapa.get(linha.disciplina);
        if (!grupo) {
            grupo = { nome: linha.disciplina, topicos: [] };
            mapa.set(linha.disciplina, grupo);
            disciplinas.push(grupo);
        }
        grupo.topicos.push({
            id: linha.id,
            texto: linha.topico,
            estudado: Boolean(linha.estudado)
        });
    }

    let total = 0;
    let estudados = 0;

    for (const grupo of disciplinas) {
        grupo.total = grupo.topicos.length;
        grupo.estudados = grupo.topicos.filter(topico => topico.estudado).length;
        grupo.percentual = grupo.total > 0 ? Math.round((grupo.estudados / grupo.total) * 100) : 0;
        total += grupo.total;
        estudados += grupo.estudados;
    }

    return {
        slug: alvo,
        disciplinas,
        total,
        estudados,
        percentual: total > 0 ? Math.round((estudados / total) * 100) : 0,
        temConteudo: total > 0
    };
}

function salvarVerticalizado(slug, disciplinas, substituir = true) {
    garantirBanco();

    const alvo = String(slug || '').trim();
    if (!alvo) throw new Error('Edital inválido.');

    const lista = (disciplinas || [])
        .map(item => ({
            nome: formatarNomeDisciplina(item.nome || item.disciplina || ''),
            topicos: (item.topicos || [])
                .map(topico => tituloLimpo(typeof topico === 'string' ? topico : (topico && topico.topico) || ''))
                .filter(Boolean)
        }))
        .filter(item => item.nome && item.topicos.length > 0);

    if (lista.length === 0) {
        throw new Error('Nenhum tópico encontrado. Verifique o conteúdo programático.');
    }

    const transacao = db.transaction(() => {
        const estudados = new Map();
        if (substituir) {
            const anteriores = db.prepare('SELECT disciplina, topico, estudado FROM edital_topicos WHERE slug = ?').all(alvo);
            for (const anterior of anteriores) {
                if (anterior.estudado) estudados.set(semAcento(anterior.disciplina) + '|' + semAcento(anterior.topico), true);
            }
            db.prepare('DELETE FROM edital_topicos WHERE slug = ?').run(alvo);
        }

        const maximo = db.prepare('SELECT COALESCE(MAX(ordem), 0) AS n FROM edital_topicos WHERE slug = ?').get(alvo).n;
        let ordem = maximo;
        const inserir = db.prepare(`
            INSERT OR IGNORE INTO edital_topicos (slug, disciplina, ordem, topico, estudado, estudado_em)
            VALUES (?, ?, ?, ?, ?, CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END)
        `);

        for (const grupo of lista) {
            for (const topico of grupo.topicos) {
                ordem += 1;
                const chave = semAcento(grupo.nome) + '|' + semAcento(topico);
                const jaEstudado = estudados.has(chave) ? 1 : 0;
                inserir.run(alvo, grupo.nome, ordem, topico, jaEstudado, jaEstudado);
            }
        }
    });

    transacao();
    return obterVerticalizado(alvo);
}

function importarVerticalizadoTexto(slug, texto) {
    const disciplinas = parsearConteudoProgramatico(texto);
    if (disciplinas.length === 0) {
        throw new Error('Não encontrei disciplinas e tópicos no texto. Use uma disciplina por linha e os tópicos separados por ponto ou linha.');
    }
    return salvarVerticalizado(slug, disciplinas, true);
}

function marcarTopico(id, estudado) {
    garantirBanco();
    if (!Number.isInteger(id)) throw new Error('Tópico inválido.');
    const valor = estudado ? 1 : 0;
    const resultado = db.prepare(`
        UPDATE edital_topicos
        SET estudado = ?, estudado_em = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END
        WHERE id = ?
    `).run(valor, valor, id);
    if (resultado.changes === 0) throw new Error('Tópico não encontrado.');
    const linha = db.prepare('SELECT slug FROM edital_topicos WHERE id = ?').get(id);
    return obterVerticalizado(linha ? linha.slug : '');
}

function adicionarTopico(dados) {
    garantirBanco();

    const slug = String((dados && dados.slug) || '').trim();
    const disciplina = formatarNomeDisciplina((dados && dados.disciplina) || '');
    const topico = tituloLimpo((dados && dados.topico) || '');

    if (!slug) throw new Error('Edital inválido.');
    if (!disciplina) throw new Error('Informe a disciplina.');
    if (!topico) throw new Error('Informe o tópico.');

    const maximo = db.prepare('SELECT COALESCE(MAX(ordem), 0) AS n FROM edital_topicos WHERE slug = ?').get(slug).n;
    db.prepare(`
        INSERT OR IGNORE INTO edital_topicos (slug, disciplina, ordem, topico, estudado)
        VALUES (?, ?, ?, ?, 0)
    `).run(slug, disciplina, maximo + 1, topico);

    return obterVerticalizado(slug);
}

function excluirTopico(id) {
    garantirBanco();
    if (!Number.isInteger(id)) throw new Error('Tópico inválido.');
    const linha = db.prepare('SELECT slug FROM edital_topicos WHERE id = ?').get(id);
    if (!linha) throw new Error('Tópico não encontrado.');
    db.prepare('DELETE FROM edital_topicos WHERE id = ?').run(id);
    return obterVerticalizado(linha.slug);
}

function limparVerticalizado(slug) {
    garantirBanco();
    db.prepare('DELETE FROM edital_topicos WHERE slug = ?').run(String(slug || ''));
    return obterVerticalizado(slug);
}

// ------------------------------------------------------
// EXTRAÇÃO DO PDF DO EDITAL (Python + pdfplumber)
// ------------------------------------------------------

function obterCaminhoPython() {
    const raizVenv = path.join(__dirname, '..', '.venv');

    if (process.platform === 'win32') {
        const candidato = path.join(raizVenv, 'Scripts', 'python.exe');
        if (fs.existsSync(candidato)) return candidato;
        return 'python';
    }

    const candidatoUnix = path.join(raizVenv, 'bin', 'python');
    if (fs.existsSync(candidatoUnix)) return candidatoUnix;

    const candidatoUnix3 = path.join(raizVenv, 'bin', 'python3');
    if (fs.existsSync(candidatoUnix3)) return candidatoUnix3;

    return 'python3';
}

function caminhoScriptVerticalizado() {
    return path.join(__dirname, '..', 'importador', 'extrair_verticalizado.py');
}

function extrairTextoDoPdf(caminhoPdf) {
    return new Promise((resolve, reject) => {
        execFile(
            obterCaminhoPython(),
            [caminhoScriptVerticalizado(), caminhoPdf],
            {
                maxBuffer: 64 * 1024 * 1024,
                timeout: 120000,
                env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
            },
            (erro, stdout, stderr) => {
                if (erro && !stdout) {
                    reject(new Error('Não foi possível ler o PDF do edital. Verifique se o ambiente Python está instalado.'));
                    return;
                }
                const texto = String(stdout || '').trim();
                let dados = null;
                try {
                    dados = JSON.parse(texto);
                } catch (erroJson) {
                    const ultimaLinha = texto.split('\n').pop() || '';
                    try { dados = JSON.parse(ultimaLinha); } catch (erroLinha) {}
                }
                if (!dados || !dados.ok) {
                    reject(new Error((dados && dados.erro) || (stderr ? String(stderr).trim().slice(0, 200) : 'Falha ao ler o PDF do edital.')));
                    return;
                }
                resolve(dados);
            }
        );
    });
}

async function extrairVerticalizado(slug) {
    const detalhe = await obterDetalheEdital(slug, false);

    const candidatos = listarCandidatosPdf(detalhe.documentos || []);
    // Garante o pdfConteudo escolhido como primeiro, se existir.
    if (detalhe.pdfConteudo && !candidatos.includes(detalhe.pdfConteudo)) {
        candidatos.unshift(detalhe.pdfConteudo);
    }

    if (candidatos.length === 0) {
        return {
            ok: false,
            motivo: 'Este edital não tem um PDF de conteúdo programático disponível. Use "Colar conteúdo programático" ou "Adicionar tópico".'
        };
    }

    let ultimoMotivo = 'Não foi possível extrair o conteúdo programático.';
    let ultimoRotulo = candidatos[0].rotulo || 'PDF do edital';

    for (const documento of candidatos) {
        if (!documento || !documento.url) continue;
        let buffer;
        try {
            buffer = await requisitar(documento.url);
        } catch (erro) {
            const mensagemErro = String((erro && erro.message) || '');
            if (/cert|certificate|self.signed|unable to verify/i.test(mensagemErro)) {
                try {
                    buffer = await requisitar(documento.url, 5, { ignorarCertificado: true });
                } catch (erro2) {
                    ultimoMotivo = 'Não foi possível baixar o PDF do edital. ' + traduzirErro(erro2);
                    continue;
                }
            } else {
                ultimoMotivo = 'Não foi possível baixar o PDF do edital. ' + traduzirErro(erro);
                continue;
            }
        }

        const temporario = path.join(
            os.tmpdir(),
            `eq-edital-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`
        );
        fs.writeFileSync(temporario, buffer);

        // Ignora respostas que não são PDF (páginas HTML, etc.).
        if (!buffer || buffer.length < 5 || buffer.toString('ascii', 0, 5) !== '%PDF-') {
            ultimoMotivo = `O documento selecionado (${documento.rotulo}) não é um PDF.`;
            try { fs.rmSync(temporario, { force: true }); } catch (erro) {}
            continue;
        }

        try {
            const dados = await extrairTextoDoPdf(temporario);
            const disciplinas = parsearConteudoProgramatico(dados.texto || '');

            if (contarTopicos(disciplinas) > 0) {
                salvarVerticalizado(slug, disciplinas, true);
                return {
                    ok: true,
                    fonte: documento.rotulo || 'PDF do edital',
                    paginas: dados.paginas || 0,
                    verticalizado: obterVerticalizado(slug)
                };
            }
            ultimoMotivo = `Não encontrei o conteúdo programático no PDF selecionado (${documento.rotulo}).`;
            ultimoRotulo = documento.rotulo || ultimoRotulo;
        } catch (erro) {
            ultimoMotivo = (erro && erro.message) ? erro.message : ultimoMotivo;
        } finally {
            try { fs.rmSync(temporario, { force: true }); } catch (erro) {}
        }
    }

    return {
        ok: false,
        motivo: `${ultimoMotivo} Cole o conteúdo programático manualmente.`
    };
}

module.exports = {
    inicializarEditais,
    listarEditais,
    atualizarEditais,
    salvarSincronizacao,
    obterDetalheEdital,
    obterVerticalizado,
    salvarVerticalizado,
    importarVerticalizadoTexto,
    marcarTopico,
    adicionarTopico,
    excluirTopico,
    limparVerticalizado,
    extrairVerticalizado,
    parsearConteudoProgramatico,
    escolherPdfConteudo
};
