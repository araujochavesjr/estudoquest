// Handlers de questões, banco, estatísticas, simulado em PDF e arquivos.
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const {
    listarQuestoes,
    listarQuestoesLeves,
    listarQuestoesBanco,
    listarQuestoesDiscursivas,
    listarIdsQuestoesBanco,
    obterFiltrosBanco,
    cadastrarQuestao,
    cadastrarProva,
    verificarQuestaoExistente,
    responderQuestao,
    obterEstatisticas,
    obterTempoMedioBanca,
    buscarQuestoesTexto,
    exportarQuestoesParaCSV,
    obterTempoEstudo,
    obterErrosPorTipo,
    obterDificuldadeQuestoes,
    listarQuestoesParaSemantica,
    obterQuestoesPorIds,
    atualizarTagsQuestao,
    avaliarDificuldadeQuestao,
    obterAtividadeDiaria,
    classificarErro,
    importarProvaCompleta,
    obterOuCriarTextoBase,
    associarTextoBase,
    atualizarQuestao,
    excluirQuestao,
    salvarAnotacao,
    alternarFavorito
} = require('../database/banco_cliente');

const RAIZ = path.resolve(__dirname, '..');
const validacao = require('./validacao');

function registrarIpc() {
    ipcMain.handle('questoes:listar', () => {
        return listarQuestoes();
    });

    ipcMain.handle('questoes:listar-leves', () => {
        return listarQuestoesLeves();
    });

    ipcMain.handle('questoes:listar-banco', (event, filtros) => {
        return listarQuestoesBanco(
            validacao.objetoOpcional(filtros, 'Filtros inválidos.')
        );
    });

    ipcMain.handle('questoes:listar-discursivas', (event, filtros) => {
        return listarQuestoesDiscursivas(
            validacao.objetoOpcional(filtros, 'Filtros inválidos.')
        );
    });

    ipcMain.handle('questoes:ids-banco', (event, filtros) => {
        return listarIdsQuestoesBanco(
            validacao.objetoOpcional(filtros, 'Filtros inválidos.')
        );
    });

    ipcMain.handle('questoes:filtros-banco', () => {
        return obterFiltrosBanco();
    });

    ipcMain.handle('questoes:por-ids', (event, ids) => {
        if (!Array.isArray(ids)) return [];
        const validos = ids.filter(Number.isInteger).slice(0, 500);
        if (validos.length === 0) return [];
        return obterQuestoesPorIds(validos);
    });

    ipcMain.handle('questoes:cadastrar', (event, dados) => {
        if (
            !dados ||
            typeof dados.disciplina !== 'string' ||
            typeof dados.enunciado !== 'string' ||
            typeof dados.gabarito !== 'string' ||
            !dados.disciplina.trim() ||
            !dados.enunciado.trim()
        ) {
            throw new Error('Preencha os campos obrigatórios.');
        }

        const tipo = dados.tipo;

        if (!['multipla_escolha', 'certo_errado'].includes(tipo)) {
            throw new Error('Tipo de questão inválido.');
        }

        if (tipo === 'multipla_escolha') {
            if (!['A', 'B', 'C', 'D', 'E'].includes(dados.gabarito)) {
                throw new Error('Gabarito inválido.');
            }

            if (!Array.isArray(dados.alternativas) ||
                ![4, 5].includes(dados.alternativas.length) ||
                dados.alternativas.some(a =>
                    !a || typeof a.texto !== 'string' || !a.texto.trim()
                )) {
                throw new Error('Preencha ao menos quatro alternativas.');
            }

            dados.alternativas.forEach((a, i) => {
                a.letra = String.fromCharCode(65 + i);
                a.texto = a.texto.trim();
            });
        } else if (!['Certo', 'Errado'].includes(dados.gabarito)) {
            throw new Error('Gabarito inválido.');
        }

        return cadastrarQuestao({
            disciplina: dados.disciplina.trim(),
            assunto: typeof dados.assunto === 'string'
                ? dados.assunto.trim()
                : '',
            enunciado: dados.enunciado.trim(),
            tipo,
            gabarito: dados.gabarito,
            comentario: typeof dados.comentario === 'string'
                ? dados.comentario.trim()
                : '',
            alternativas: tipo === 'multipla_escolha'
                ? dados.alternativas
                : []
        });
    });

    
    ipcMain.handle('questoes:atualizar', (event, dados) => {
        if (
            !dados ||
            !Number.isInteger(dados.id) ||
            typeof dados.disciplina !== 'string' ||
            typeof dados.enunciado !== 'string' ||
            !dados.disciplina.trim() ||
            !dados.enunciado.trim()
        ) {
            throw new Error('Dados inválidos.');
        }

        const tipo = dados.tipo || 'multipla_escolha';

        if (!['multipla_escolha', 'certo_errado'].includes(tipo)) {
            throw new Error('Tipo de questão inválido.');
        }

        if (tipo === 'multipla_escolha') {
            if (!['A', 'B', 'C', 'D', 'E'].includes(dados.gabarito)) {
                throw new Error('Gabarito inválido.');
            }
        } else if (!['Certo', 'Errado'].includes(dados.gabarito)) {
            throw new Error('Gabarito inválido.');
        }

        let alternativas = [];

        if (tipo === 'multipla_escolha') {
            if (!Array.isArray(dados.alternativas) || dados.alternativas.length < 4) {
                throw new Error('Informe ao menos quatro alternativas.');
            }

            alternativas = dados.alternativas.map((a, i) => ({
                letra: String.fromCharCode(65 + i),
                texto: String(a?.texto ?? a ?? '').trim()
            }));

            if (alternativas.some(a => !a.texto)) {
                throw new Error('Todas as alternativas devem ter texto.');
            }
        }

        return atualizarQuestao(dados.id, {
            disciplina: dados.disciplina.trim(),
            assunto: typeof dados.assunto === 'string' ? dados.assunto.trim() : '',
            enunciado: dados.enunciado.trim(),
            tipo,
            gabarito: dados.gabarito,
            status: dados.status || 'valida',
            comentario: dados.comentario,
            alternativas,
            imagens: dados.imagens
        });
    });

    ipcMain.handle('questoes:excluir', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('ID inválido.');
        }

        return excluirQuestao(id);
    });

    ipcMain.handle('questoes:importar-lote', async (event, payload) => {
    const questoes = Array.isArray(payload) ? payload : payload?.questoes;
    const textosBase = Array.isArray(payload?.textos_base)
        ? payload.textos_base
        : [];

    if (!Array.isArray(questoes) || questoes.length === 0) {
        throw new Error('Nenhuma questão foi enviada para importação.');
    }

    // Instituição, banca e ano vêm dos campos da importação em massa e
    // identificam a prova que recebe as questões importadas.
    const dadosProva = payload?.prova && typeof payload.prova === 'object'
        ? payload.prova
        : {};
    const instituicaoProva = typeof dadosProva.instituicao === 'string'
        ? dadosProva.instituicao.trim()
        : '';
    const bancaProva = typeof dadosProva.banca === 'string'
        ? dadosProva.banca.trim()
        : '';
    const anoProva = Number.parseInt(dadosProva.ano, 10);

    // A prova só é criada quando a primeira questão é aceita, para não
    // deixar prova vazia no banco quando tudo for rejeitado.
    let provaId = null;
    let provaAvaliada = false;

    const obterProvaId = async () => {
        if (provaAvaliada) return provaId;

        provaAvaliada = true;

        if (instituicaoProva || bancaProva || Number.isFinite(anoProva)) {
            provaId = (await cadastrarProva({
                instituicao: instituicaoProva || null,
                banca: bancaProva || null,
                ano: Number.isFinite(anoProva) ? anoProva : null
            })).id;
        }

        return provaId;
    };

    const idsTextos = new Map();

    for (const texto of textosBase) {
        if (
            !texto ||
            typeof texto.identificador !== 'string' ||
            !texto.identificador.trim() ||
            typeof texto.conteudo !== 'string' ||
            !texto.conteudo.trim()
        ) {
            continue;
        }

        const resultado = await obterOuCriarTextoBase({
            identificador: texto.identificador.trim(),
            titulo: typeof texto.titulo === 'string'
                ? texto.titulo.trim()
                : null,
            conteudo: texto.conteudo.trim()
        });

        idsTextos.set(texto.identificador.trim(), resultado.id);
    }

    const resultados = [];
    let importadas = 0;
    let rejeitadas = 0;

    for (const questao of questoes) {
        try {
            if (!questao || typeof questao !== 'object') {
                throw new Error('Dados da questão inválidos.');
            }

            if (
                typeof questao.disciplina !== 'string' ||
                !questao.disciplina.trim()
            ) {
                throw new Error('Disciplina não informada.');
            }

            if (
                typeof questao.enunciado !== 'string' ||
                !questao.enunciado.trim()
            ) {
                throw new Error('Enunciado vazio.');
            }

            if (
                typeof questao.gabarito !== 'string' ||
                !questao.gabarito.trim()
            ) {
                throw new Error('Gabarito não informado.');
            }

            if (!['multipla_escolha', 'certo_errado'].includes(questao.tipo)) {
                throw new Error('Tipo de questão inválido.');
            }

            let alternativas = [];

            if (questao.tipo === 'multipla_escolha') {
                if (
                    !Array.isArray(questao.alternativas) ||
                    ![4, 5].includes(questao.alternativas.length)
                ) {
                    throw new Error('A questão deve ter quatro ou cinco alternativas.');
                }

                alternativas = questao.alternativas.map((alternativa, indice) => {
                    if (
                        !alternativa ||
                        typeof alternativa.texto !== 'string' ||
                        !alternativa.texto.trim()
                    ) {
                        throw new Error('Existe alternativa sem texto.');
                    }

                    return {
                        letra: String.fromCharCode(65 + indice),
                        texto: alternativa.texto.trim()
                    };
                });

                const letras = alternativas.map(a => a.letra);

                if (!letras.includes(questao.gabarito)) {
                    throw new Error('Gabarito incompatível com as alternativas.');
                }
            } else {
                if (!['Certo', 'Errado'].includes(questao.gabarito)) {
                    throw new Error('Gabarito inválido.');
                }
            }

            const existente = await verificarQuestaoExistente({
                disciplina: questao.disciplina.trim(),
                enunciado: questao.enunciado.trim(),
                gabarito: questao.gabarito,
                alternativas
            });

            if (existente) {
                throw new Error(
                    `Questão já cadastrada no banco (ID ${existente.id}).`
                );
            }
            
            const resultado = await cadastrarQuestao({
                disciplina: questao.disciplina.trim(),
                assunto: typeof questao.assunto === 'string'
                    ? questao.assunto.trim()
                    : '',
                enunciado: questao.enunciado.trim(),
                tipo: questao.tipo,
                gabarito: questao.gabarito,
                prova_id: await obterProvaId(),
                alternativas,
                numero_original: questao.numero != null
                    ? String(questao.numero)
                    : null,
                secao: typeof questao.secao === 'string' && questao.secao.trim()
                    ? questao.secao.trim()
                    : null,
                banca:
                    (typeof questao.banca === 'string' && questao.banca.trim())
                    || bancaProva
                    || null,
                ano: Number.isFinite(Number.parseInt(questao.ano, 10))
                    ? Number.parseInt(questao.ano, 10)
                    : (Number.isFinite(anoProva) ? anoProva : null),
                imagens: Array.isArray(questao.imagens)
                    ? questao.imagens
                    : (questao.imagens ? questao.imagens : undefined),
                comentario: typeof questao.comentario === 'string'
                    ? questao.comentario.trim()
                    : undefined
            });

            if (Array.isArray(questao.textos_base)) {
                for (const identificador of questao.textos_base) {
                    const textoId = idsTextos.get(identificador);

                    if (textoId) {
                        await associarTextoBase(resultado.id, textoId);
                    }
                }
            }

            importadas++;

            resultados.push({
                sucesso: true,
                numero: questao.numero,
                id: resultado.id
            });

        } catch (erro) {
            rejeitadas++;

            resultados.push({
                sucesso: false,
                numero: questao?.numero,
                erro: erro.message
            });
        }
    }

    return {
        importadas,
        rejeitadas,
        resultados
    };
});

    ipcMain.handle('provas:importar-completa', (event, dados) => {
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
        throw new Error('Dados da prova inválidos.');
    }

    return importarProvaCompleta(dados);
});

    ipcMain.handle('questoes:responder', (event, dados) => {
        if (
            !dados ||
            !Number.isInteger(dados.id) ||
            typeof dados.resposta !== 'string'
        ) {
            throw new Error('Resposta inválida.');
        }

        return responderQuestao(dados.id, dados.resposta);
    });

    ipcMain.handle('estatisticas:obter', () => {
        return obterEstatisticas();
    });

    ipcMain.handle('estatisticas:tempo-medio-banca', (event, banca) => {
        if (banca !== undefined && banca !== null) {
            validacao.texto(banca, { mensagem: 'Banca inválida.' });
        }
        return obterTempoMedioBanca(banca);
    });

    ipcMain.handle('banco:buscar-texto', (event, termo) => {
        const termoValido = termo === undefined || termo === null
            ? ''
            : validacao.texto(termo, { mensagem: 'Termo de busca inválido.' });
        return buscarQuestoesTexto(termoValido);
    });

    let cacheSemantico = null;

    function tokenizarSemantico(texto) {
        return String(texto || '')
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(t => t.length > 2);
    }

    async function obterCacheSemantico() {
        if (cacheSemantico) return cacheSemantico;

        const questoes = await listarQuestoesParaSemantica();

        const docs = questoes.map(q => {
            const tokens = tokenizarSemantico(q.enunciado);
            const freq = {};

            tokens.forEach(t => {
                freq[t] = (freq[t] || 0) + 1;
            });

            return { id: q.id, freq, total: tokens.length };
        });

        // IDF
        const df = {};
        docs.forEach(d => {
            Object.keys(d.freq).forEach(t => {
                df[t] = (df[t] || 0) + 1;
            });
        });

        const N = docs.length;
        const idf = {};
        Object.keys(df).forEach(t => {
            idf[t] = Math.log((N + 1) / (df[t] + 1)) + 1;
        });

        docs.forEach(d => {
            d.vec = {};
            Object.keys(d.freq).forEach(t => {
                d.vec[t] = (d.freq[t] / d.total) * idf[t];
            });
        });

        cacheSemantico = { docs, idf };
        return cacheSemantico;
    }

    ipcMain.handle('banco:mais-parecidas', async (event, id) => {
        validacao.inteiro(id, 'ID inválido.');
        const { docs } = await obterCacheSemantico();
        const alvo = docs.find(d => d.id === id);
        if (!alvo) return [];

        const resultados = docs
            .filter(d => d.id !== id)
            .map(d => {
                let dot = 0; let na = 0; let nb = 0;
                const termos = new Set([
                    ...Object.keys(alvo.vec),
                    ...Object.keys(d.vec)
                ]);
                termos.forEach(t => {
                    const a = alvo.vec[t] || 0;
                    const b = d.vec[t] || 0;
                    dot += a * b; na += a * a; nb += b * b;
                });
                const sim = (na && nb) ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
                return { id: d.id, similaridade: sim };
            });

        resultados.sort((a, b) => b.similaridade - a.similaridade);
        const top = resultados.slice(0, 5).map(r => r.id);
        if (top.length === 0) return [];
        return obterQuestoesPorIds(top);
    });

    ipcMain.handle('banco:busca-semantica', async (event, consulta) => {
        const { docs, idf } = await obterCacheSemantico();
        const tokens = tokenizarSemantico(consulta);

        if (tokens.length === 0) return [];

        const freq = {};
        tokens.forEach(t => { freq[t] = (freq[t] || 0) + 1; });
        const total = tokens.length;
        const qvec = {};
        Object.keys(freq).forEach(t => {
            const idfVal = idf[t] || 1;
            qvec[t] = (freq[t] / total) * idfVal;
        });

        const resultados = docs.map(d => {
            let dot = 0;
            let na = 0;
            let nb = 0;

            const termos = new Set([
                ...Object.keys(qvec),
                ...Object.keys(d.vec)
            ]);

            termos.forEach(t => {
                const a = qvec[t] || 0;
                const b = d.vec[t] || 0;
                dot += a * b;
                na += a * a;
                nb += b * b;
            });

            const sim = (na && nb)
                ? dot / (Math.sqrt(na) * Math.sqrt(nb))
                : 0;

            return { id: d.id, similaridade: sim };
        });

        resultados.sort((a, b) => b.similaridade - a.similaridade);

        const top = resultados.slice(0, 20).map(r => r.id);

        if (top.length === 0) return [];

        return obterQuestoesPorIds(top);
    });

    ipcMain.handle('simulado:exportar-pdf', async (event, html) => {
        validacao.texto(html, { mensagem: 'Conteúdo do PDF inválido.' });
        const resultado = await dialog.showSaveDialog({
            title: 'Exportar resultado em PDF',
            defaultPath: path.join(
                app.getPath('documents'),
                'resultado-simulado.pdf'
            ),
            filters: [{ name: 'PDF', extensions: ['pdf'] }]
        });

        if (resultado.canceled || !resultado.filePath) return false;

        const janela = new BrowserWindow({
            show: false,
            webPreferences: { sandbox: true }
        });

        try {
            await janela.loadURL(
                'data:text/html;charset=utf-8,' + encodeURIComponent(html)
            );

            const pdf = await janela.webContents.printToPDF({
                printBackground: true
            });

            fs.writeFileSync(resultado.filePath, pdf);
        } finally {
            if (!janela.isDestroyed()) janela.close();
        }

        return true;
    });

    ipcMain.handle('estatisticas:tempo-estudo', () => {
        return obterTempoEstudo();
    });

    ipcMain.handle('estatisticas:erros-por-tipo', () => {
        return obterErrosPorTipo();
    });

    ipcMain.handle('estatisticas:dificuldade', () => {
        return obterDificuldadeQuestoes();
    });

    ipcMain.handle('banco:atualizar-tags', (event, id, tags) => {
        validacao.inteiro(id, 'ID inválido.');
        validacao.texto(tags, { mensagem: 'Tags inválidas.' });
        return atualizarTagsQuestao(id, tags);
    });

    ipcMain.handle('banco:avaliar-dificuldade', (event, id, nivel) => {
        validacao.inteiro(id, 'ID inválido.');
        return avaliarDificuldadeQuestao(id, nivel);
    });

    ipcMain.handle('estatisticas:atividade', () => {
        return obterAtividadeDiaria(90);
    });

    ipcMain.handle('estudo:classificar-erro', (event, questaoId, tipoErro) => {
        validacao.inteiro(questaoId, 'Questão inválida.');
        return classificarErro(questaoId, tipoErro);
    });

    ipcMain.handle('arquivo:salvar-texto', async (event, nome, conteudo) => {
        const nomeValido = validacao.texto(nome, { mensagem: 'Nome de arquivo inválido.', obrigatorio: true });
        validacao.texto(conteudo, { mensagem: 'Conteúdo do arquivo inválido.' });
        const resultado = await dialog.showSaveDialog({
            title: 'Salvar arquivo',
            defaultPath: path.join(
                app.getPath('documents'),
                path.basename(nomeValido)
            ),
            filters: [{ name: 'CSV', extensions: ['csv'] }]
        });

        if (resultado.canceled || !resultado.filePath) return false;

        fs.writeFileSync(resultado.filePath, conteudo, 'utf8');

        return true;
    });

    ipcMain.handle('banco:exportar-selecionadas', async (event, ids) => {
        const csv = await exportarQuestoesParaCSV(ids);

        const resultado = await dialog.showSaveDialog({
            title: 'Exportar questões',
            defaultPath: path.join(
                app.getPath('documents'),
                'questoes.csv'
            ),
            filters: [{ name: 'CSV', extensions: ['csv'] }]
        });

        if (resultado.canceled || !resultado.filePath) return false;

        fs.writeFileSync(resultado.filePath, csv, 'utf8');

        return true;
    });

    ipcMain.handle('questoes:salvar-anotacao', (event, dados) => {
        if (!dados || !Number.isInteger(dados.questaoId)) {
            throw new Error('Questão inválida.');
        }

        validacao.texto(dados.texto, { mensagem: 'Anotação inválida.' });

        return salvarAnotacao(dados.questaoId, dados.texto);
    });

    ipcMain.handle('questoes:favoritar', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('ID inválido.');
        }

        return alternarFavorito(id);
    });

    ipcMain.handle('arquivo:abrir', async (event, nomeOuCaminho) => {
        if (typeof nomeOuCaminho !== 'string' || !nomeOuCaminho.trim()) {
            throw new Error('Arquivo inválido.');
        }

        const nome = nomeOuCaminho.trim();
        const baseDiretorio = app.isPackaged ? process.resourcesPath : RAIZ;
        let caminho = path.isAbsolute(nome) ? nome : path.join(baseDiretorio, nome);

        if (!fs.existsSync(caminho)) {
            const base = path.basename(nome);
            const alternativas = [path.join(RAIZ, base), path.join(process.resourcesPath || '', base)];
            for (const alternativo of alternativas) {
                if (alternativo && fs.existsSync(alternativo)) { caminho = alternativo; break; }
            }
        }

        if (!fs.existsSync(caminho)) {
            throw new Error('Arquivo não encontrado: ' + nome);
        }

        const resultado = await shell.openPath(caminho);
        if (resultado) {
            throw new Error(resultado);
        }
        return true;
    });

}

module.exports = { registrarIpc };
