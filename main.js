
// Limpa NODE_OPTIONS para evitar flags herdadas (ex.: --require/--inspect de outros
// ambientes Node) que impedem o processo principal do Electron de iniciar.
process.env.NODE_OPTIONS = '';
const { app, BrowserWindow, ipcMain, dialog, shell, Notification, protocol, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const yaml = require('js-yaml');
const { lerArquivoCSV } = require('./importador/csv_questoes');
const editais = require('./database/editais');

const { execFile, spawn } = require('child_process');
const { promisify } = require('util');

const executarArquivo = promisify(execFile);

function obterCaminhoPython() {
    const raizVenv = path.join(__dirname, '.venv');

    if (process.platform === 'win32') {
        const candidato = path.join(raizVenv, 'Scripts', 'python.exe');

        if (fs.existsSync(candidato)) {
            return candidato;
        }

        return 'python';
    }

    const candidatoUnix = path.join(raizVenv, 'bin', 'python');

    if (fs.existsSync(candidatoUnix)) {
        return candidatoUnix;
    }

    const candidatoUnix3 = path.join(raizVenv, 'bin', 'python3');

    if (fs.existsSync(candidatoUnix3)) {
        return candidatoUnix3;
    }

    return 'python3';
}

const {
    initializeDatabase,
    listarQuestoes,
    listarQuestoesLeves,
    listarQuestoesBanco,
    listarIdsQuestoesBanco,
    obterFiltrosBanco,
    cadastrarQuestao,
    cadastrarProva,
    verificarQuestaoExistente,
    responderQuestao,
    obterEstatisticas,
    obterTempoMedioBanca,
    normalizarDisciplinasExistentes,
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
    obterPainelEstudo,
    contarRevisoesPendentesHoje,
    listarFiltrosEstudo,
    contarQuestoesEstudo,
    iniciarSessao,
    responderSessao,
    finalizarSessao,
    obterRevisaoSessao,
    listarRevisoesPendentes,
    obterOuCriarTextoBase,
    associarTextoBase,
    atualizarQuestao,
    excluirQuestao,
    cadastrarMaterial,
    listarMateriais,
    obterMaterial,
    obterPaginaMaterial,
    buscarNoMaterial,
    extrairQuestoesMaterial,
    mapearDisciplinasMaterial,
    atualizarMaterial,
    excluirMaterial,
    salvarAnotacao,
    listarQuestoesComErro,
    alternarFavorito,
    criarBackup,
    substituirPaginasMaterial,
    encerrarBanco,
    checkpointBanco,
    auditarBanco,
    repararBanco,
    listarProblemasQualidade,
    encontrarDuplicadas,
    deduplicarQuestoes,
    listarRevisoesFlashcards,
    responderFlashcard,
    listarCadernos,
    criarCaderno,
    excluirCaderno,
    renomearCaderno,
    removerQuestaoCaderno,
    adicionarQuestoesCaderno,
    listarQuestoesCaderno,
    listarQuestoesCadernoDetalhes,
    obterRelatorioSemanal,
    listarHistoricoSimulados,
    sugerirPaginaMaterial,
    obterPlanoEstudo,
    salvarPlanoEstudo,
    obterRaioX,
    avaliarRevisaoQuestao,
    listarProvasSimulado,
    listarFlashcardsUsuario,
    salvarFlashcardUsuario,
    excluirFlashcardUsuario
} = require('./database/database');

const REPOSITORIO_ATUALIZACOES = process.env.EQ_REPOSITORIO_ATUALIZACOES || 'araujochavesjr/estudoquest';
const API_ATUALIZACOES = process.env.EQ_API_ATUALIZACOES || 'https://api.github.com';

// Evita várias instâncias abertas ao mesmo tempo, que travam o cache
// do Chromium (erro "Unable to move the cache: Acesso negado").
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

const instanciaUnica = app.requestSingleInstanceLock();
if (!instanciaUnica) {
    app.quit();
} else {
    app.on('second-instance', () => {
        const janelas = BrowserWindow.getAllWindows();
        if (janelas.length > 0) {
            const janela = janelas[0];
            if (janela.isMinimized()) janela.restore();
            janela.focus();
        }
    });
}

function aplicarSimuladorDialogos() {
    const arquivo = process.env.EQ_TEST_DIALOGOS;
    if (!arquivo) return;

    function ler() {
        try { return JSON.parse(require('fs').readFileSync(arquivo, 'utf8')); }
        catch (erro) { return { open: [], save: [] }; }
    }

    const fs = require('fs');
    const { dialog } = require('electron');

    dialog.showOpenDialog = async () => {
        const fila = ler();
        const item = Array.isArray(fila.open) ? fila.open.shift() : null;
        fs.writeFileSync(arquivo, JSON.stringify(fila));
        if (!item) return { canceled: true, filePaths: [] };
        return { canceled: false, filePaths: [item] };
    };

    dialog.showSaveDialog = async () => {
        const fila = ler();
        const item = Array.isArray(fila.save) ? fila.save.shift() : null;
        fs.writeFileSync(arquivo, JSON.stringify(fila));
        if (!item) return { canceled: true, filePath: null };
        return { canceled: false, filePath: item };
    };
}

aplicarSimuladorDialogos();

function arquivoSenhaAdmin() {
    return path.join(app.getPath('userData'), 'admin-senha.json');
}

function hashSenhaAdmin(senha, sal) {
    return crypto.scryptSync(String(senha), sal, 32).toString('hex');
}

function arquivoJanela() {
    return path.join(app.getPath('userData'), 'janela.json');
}

function carregarBoundsJanela() {
    try {
        const dados = JSON.parse(fs.readFileSync(arquivoJanela(), 'utf8'));

        if (dados && Number.isFinite(dados.width) && Number.isFinite(dados.height)) {
            return dados;
        }
    } catch (erro) {}

    return { width: 1280, height: 800 };
}

function salvarBoundsJanela(janela) {
    try {
        const bounds = janela.getBounds();
        fs.writeFileSync(
            arquivoJanela(),
            JSON.stringify(bounds),
            'utf8'
        );
    } catch (erro) {}
}

function criarJanela() {
    const bounds = carregarBoundsJanela();

    const janela = new BrowserWindow({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        minWidth: 900,
        minHeight: 650,
        title: 'Banco Pessoal de Questões',
        icon: path.join(__dirname, 'src', 'assets', 'icon.ico'),
        autoHideMenuBar: app.isPackaged,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            plugins: true
        }
    });

    if (app.isPackaged) janela.setMenuBarVisibility(false);
    janela.loadFile(path.join(__dirname, 'src', 'index.html'));

    janela.on('close', () => salvarBoundsJanela(janela));
}

function podarBackups(pasta, limite = 7) {
    const arquivos = fs.readdirSync(pasta)
        .filter(arquivo => arquivo.endsWith('.db'))
        .sort();

    while (arquivos.length > limite) {
        fs.unlinkSync(path.join(pasta, arquivos.shift()));
    }
}

async function criarBackupProtegido(sufixo) {
    const pasta = path.join(app.getPath('userData'), 'backups');
    fs.mkdirSync(pasta, { recursive: true });

    const agora = new Date();
    const dois = valor => String(valor).padStart(2, '0');
    const dia = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
    const hora = `${dois(agora.getHours())}${dois(agora.getMinutes())}${dois(agora.getSeconds())}`;
    const nome = `questoes-${dia}-${hora}-${sufixo}.db`;

    await criarBackup(path.join(pasta, nome));
    podarBackups(pasta);
    return nome;
}

function normalizarVersaoSemantica(valor) {
    const texto = String(valor || '').trim().replace(/^v/i, '');
    const [principal, preLancamento] = texto.split('-', 2);
    const partes = principal.split('.').map(parte => Number(parte) || 0);
    return { partes, preLancamento: preLancamento || null };
}

function compararVersoes(a, b) {
    const va = normalizarVersaoSemantica(a);
    const vb = normalizarVersaoSemantica(b);
    const tamanho = Math.max(va.partes.length, vb.partes.length);
    for (let i = 0; i < tamanho; i++) {
        const diferenca = (va.partes[i] || 0) - (vb.partes[i] || 0);
        if (diferenca !== 0) return diferenca;
    }
    if (va.preLancamento && !vb.preLancamento) return -1;
    if (!va.preLancamento && vb.preLancamento) return 1;
    if (va.preLancamento && vb.preLancamento) {
        return va.preLancamento.localeCompare(vb.preLancamento, undefined, { numeric: true });
    }
    return 0;
}

function mensagemErroAtualizacao(erro) {
    const codigo = String((erro && erro.code) || '');
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(codigo)) {
        return 'Sem conexão com o servidor.';
    }
    if (erro && erro.status === 404) return 'Nenhuma versão publicada.';
    return erro && erro.message ? erro.message : 'Erro desconhecido.';
}

function requisitarTexto(urlTexto, redirecionamentos = 5) {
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
                'User-Agent': 'EstudoQuest',
                'Accept': 'application/vnd.github+json, application/octet-stream, */*'
            },
            timeout: 15000
        }, resposta => {
            const codigo = resposta.statusCode || 0;
            if ([301, 302, 303, 307, 308].includes(codigo) && resposta.headers.location && redirecionamentos > 0) {
                resposta.resume();
                const proxima = new URL(resposta.headers.location, url).toString();
                requisitarTexto(proxima, redirecionamentos - 1).then(resolve, reject);
                return;
            }
            let corpo = '';
            resposta.setEncoding('utf8');
            resposta.on('data', parte => { corpo += parte; });
            resposta.on('end', () => {
                if (codigo !== 200) {
                    const erro = new Error(`Resposta ${codigo} do servidor.`);
                    erro.status = codigo;
                    reject(erro);
                    return;
                }
                resolve(corpo);
            });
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

function baixarArquivoAtualizacao(urlTexto, destino, aoProgresso, redirecionamentos = 5) {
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
                'User-Agent': 'EstudoQuest',
                'Accept': 'application/octet-stream, */*'
            },
            timeout: 30000
        }, resposta => {
            const codigo = resposta.statusCode || 0;
            if ([301, 302, 303, 307, 308].includes(codigo) && resposta.headers.location && redirecionamentos > 0) {
                resposta.resume();
                const proxima = new URL(resposta.headers.location, url).toString();
                baixarArquivoAtualizacao(proxima, destino, aoProgresso, redirecionamentos - 1).then(resolve, reject);
                return;
            }
            if (codigo !== 200) {
                resposta.resume();
                const erro = new Error(`Resposta ${codigo} do servidor.`);
                erro.status = codigo;
                reject(erro);
                return;
            }
            const total = Number(resposta.headers['content-length'] || 0);
            let transferido = 0;
            let terminado = false;
            const arquivo = fs.createWriteStream(destino);
            const falhar = erro => {
                if (terminado) return;
                terminado = true;
                arquivo.destroy();
                reject(erro);
            };
            resposta.on('data', parte => {
                transferido += parte.length;
                if (aoProgresso) {
                    aoProgresso({
                        percentual: total > 0 ? (transferido / total) * 100 : 0,
                        transferido,
                        total
                    });
                }
            });
            resposta.on('error', falhar);
            arquivo.on('error', falhar);
            arquivo.on('finish', () => {
                if (terminado) return;
                terminado = true;
                arquivo.close(() => resolve({ transferido, total }));
            });
            resposta.pipe(arquivo);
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

function calcularSha512(caminho) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha512');
        const fluxo = fs.createReadStream(caminho);
        fluxo.on('data', parte => hash.update(parte));
        fluxo.on('end', () => resolve(hash.digest('base64')));
        fluxo.on('error', reject);
    });
}

function buscarUltimaVersao() {
    const url = `${API_ATUALIZACOES.replace(/\/+$/, '')}/repos/${REPOSITORIO_ATUALIZACOES}/releases?per_page=100`;
    return requisitarTexto(url).then(corpo => {
        let lista;
        try {
            lista = JSON.parse(corpo);
        } catch (erro) {
            return { ok: false, motivo: 'Resposta inválida do servidor.' };
        }
        if (!Array.isArray(lista)) {
            return { ok: false, motivo: 'Resposta inválida do servidor.' };
        }
        if (lista.length === 0) {
            return { ok: false, motivo: 'Nenhuma versão publicada.' };
        }
        const publicadas = lista.filter(item => item && !item.draft);
        if (publicadas.length === 0) {
            return { ok: false, motivo: 'Nenhuma versão publicada.' };
        }
        const maisRecente = publicadas.reduce((melhor, atual) => {
            const versaoMelhor = String(melhor.tag_name || '').replace(/^v/, '');
            const versaoAtual = String(atual.tag_name || '').replace(/^v/, '');
            return compararVersoes(versaoAtual, versaoMelhor) > 0 ? atual : melhor;
        }, publicadas[0]);
        const versao = String(maisRecente.tag_name || '').replace(/^v/, '');
        if (!versao) {
            return { ok: false, motivo: 'Nenhuma versão publicada.' };
        }
        const assets = (Array.isArray(maisRecente.assets) ? maisRecente.assets : [])
            .filter(asset => asset && asset.name && asset.browser_download_url)
            .map(asset => ({
                nome: String(asset.name),
                url: String(asset.browser_download_url),
                tamanho: Number(asset.size) || 0
            }));
        return {
            ok: true,
            versaoNova: versao,
            url: maisRecente.html_url || `https://github.com/${REPOSITORIO_ATUALIZACOES}/releases`,
            assets
        };
    }).catch(erro => ({ ok: false, motivo: mensagemErroAtualizacao(erro) }));
}

let atualizacaoPendente = null;
let atualizacaoBaixada = null;
let downloadAtualizacaoEmAndamento = null;

function enviarProgressoAtualizacao(dados) {
    for (const janela of BrowserWindow.getAllWindows()) {
        if (!janela.isDestroyed()) {
            janela.webContents.send('atualizacao:progresso', dados);
        }
    }
}

function normalizarNomeAsset(nome) {
    return String(nome || '')
        .replace(/[^a-zA-Z0-9\-_+@.]+/g, '.')
        .replace(/\.{2,}/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .toLowerCase();
}

function escolherAssetInstalador(assets, nomeArquivo) {
    const original = String(nomeArquivo || '').trim();
    if (!original) return null;
    const alvos = new Set([
        original.toLowerCase(),
        original.replace(/ /g, '-').toLowerCase(),
        normalizarNomeAsset(original)
    ]);
    return assets.find(asset => {
        const nome = String(asset.nome || '');
        if (!/\.exe$/i.test(nome)) return false;
        return alvos.has(nome.toLowerCase()) || alvos.has(normalizarNomeAsset(nome));
    }) || null;
}

function lerLatestYml(texto) {
    const dados = yaml.load(texto);
    if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
        throw new Error('O latest.yml está inválido.');
    }
    const arquivo = Array.isArray(dados.files) && dados.files[0] ? dados.files[0] : {};
    const versao = String(dados.version || '').trim();
    const nomeArquivo = String(dados.path || arquivo.url || '').trim();
    const sha512 = String(dados.sha512 || arquivo.sha512 || '').trim();
    const tamanho = Number(arquivo.size || dados.size || 0);
    if (!versao) throw new Error('O latest.yml não informa a versão.');
    return {
        versao,
        nomeArquivo,
        sha512,
        tamanho: Number.isFinite(tamanho) ? tamanho : 0
    };
}

function pastaAtualizacao() {
    const pasta = path.join(app.getPath('temp'), 'estudoquest-update');
    fs.mkdirSync(pasta, { recursive: true });
    return pasta;
}

async function verificarAtualizacaoApp() {
    const versaoAtual = app.getVersion();
    const resultado = await buscarUltimaVersao();
    if (!resultado.ok) {
        return { ok: false, versaoAtual, motivo: resultado.motivo };
    }
    if (compararVersoes(resultado.versaoNova, versaoAtual) <= 0) {
        return {
            ok: true,
            versaoAtual,
            versaoNova: resultado.versaoNova,
            disponivel: false,
            url: resultado.url
        };
    }
    const assetYml = resultado.assets.find(asset => /^latest\.yml$/i.test(asset.nome));
    if (!assetYml) {
        return { ok: false, versaoAtual, motivo: 'A versão publicada não tem o arquivo latest.yml.' };
    }
    let dados;
    try {
        const texto = await requisitarTexto(assetYml.url);
        dados = lerLatestYml(texto);
    } catch (erro) {
        return { ok: false, versaoAtual, motivo: mensagemErroAtualizacao(erro) };
    }
    if (compararVersoes(dados.versao, versaoAtual) <= 0) {
        return {
            ok: true,
            versaoAtual,
            versaoNova: dados.versao,
            disponivel: false,
            url: resultado.url
        };
    }
    if (!dados.nomeArquivo || !dados.sha512) {
        return { ok: false, versaoAtual, motivo: 'O latest.yml não informa o instalador ou o hash.' };
    }
    const asset = escolherAssetInstalador(resultado.assets, dados.nomeArquivo);
    if (!asset) {
        return {
            ok: false,
            versaoAtual,
            motivo: `O instalador ${dados.nomeArquivo} não foi encontrado na versão publicada.`
        };
    }
    atualizacaoPendente = {
        versaoNova: dados.versao,
        nomeArquivo: dados.nomeArquivo,
        sha512: dados.sha512,
        tamanho: dados.tamanho,
        assetNome: asset.nome,
        assetUrl: asset.url
    };
    const jaBaixada = Boolean(
        atualizacaoBaixada
        && atualizacaoBaixada.versaoNova === dados.versao
        && atualizacaoBaixada.sha512 === dados.sha512
        && fs.existsSync(atualizacaoBaixada.caminho)
    );
    return {
        ok: true,
        versaoAtual,
        versaoNova: dados.versao,
        disponivel: true,
        baixada: jaBaixada,
        url: resultado.url
    };
}

function baixarAtualizacaoApp() {
    if (!atualizacaoPendente) {
        return Promise.resolve({ ok: false, motivo: 'Verifique a atualização antes de baixar.' });
    }
    if (downloadAtualizacaoEmAndamento) return downloadAtualizacaoEmAndamento;
    const info = atualizacaoPendente;
    downloadAtualizacaoEmAndamento = (async () => {
        let temporario = '';
        try {
            const pasta = pastaAtualizacao();
            const nomeSeguro = path.basename(info.nomeArquivo).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
            const destino = path.join(pasta, nomeSeguro);
            temporario = destino + '.part';
            let valido = false;
            if (fs.existsSync(destino) && (!info.tamanho || fs.statSync(destino).size === info.tamanho)) {
                valido = (await calcularSha512(destino)) === info.sha512;
            }
            if (!valido) {
                try { fs.rmSync(temporario, { force: true }); } catch (erro) {}
                let ultimoPercentual = -1;
                await baixarArquivoAtualizacao(info.assetUrl, temporario, progresso => {
                    const percentual = Math.max(0, Math.min(100, Math.floor(progresso.percentual)));
                    if (percentual !== ultimoPercentual) {
                        ultimoPercentual = percentual;
                        enviarProgressoAtualizacao({
                            percentual,
                            transferido: progresso.transferido,
                            total: progresso.total
                        });
                    }
                });
                if (info.tamanho && fs.statSync(temporario).size !== info.tamanho) {
                    throw new Error('O instalador baixado tem tamanho diferente do esperado.');
                }
                const hash = await calcularSha512(temporario);
                if (hash !== info.sha512) {
                    throw new Error('O instalador baixado não confere com o hash do latest.yml.');
                }
                fs.renameSync(temporario, destino);
                temporario = '';
            }
            atualizacaoBaixada = { ...info, caminho: destino };
            return { ok: true, versao: info.versaoNova };
        } catch (erro) {
            if (temporario) {
                try { fs.rmSync(temporario, { force: true }); } catch (e) {}
            }
            return { ok: false, motivo: mensagemErroAtualizacao(erro) };
        }
    })().finally(() => {
        downloadAtualizacaoEmAndamento = null;
    });
    return downloadAtualizacaoEmAndamento;
}

async function instalarAtualizacaoApp() {
    if (!atualizacaoBaixada) {
        return { ok: false, motivo: 'Nenhuma atualização baixada.' };
    }
    const caminho = atualizacaoBaixada.caminho;
    if (!fs.existsSync(caminho)) {
        atualizacaoBaixada = null;
        return { ok: false, motivo: 'O instalador baixado não foi encontrado. Baixe de novo.' };
    }
    try {
        await new Promise((resolve, reject) => {
            const filho = spawn(caminho, ['--updated'], { detached: true, stdio: 'ignore' });
            filho.once('error', reject);
            filho.once('spawn', () => {
                filho.unref();
                resolve();
            });
        });
    } catch (erro) {
        return { ok: false, motivo: `Não foi possível abrir o instalador: ${erro.message}` };
    }
    setTimeout(() => app.quit(), 500);
    return { ok: true };
}

// Copia o banco uma vez por dia e mantém os 7 backups mais recentes.
async function fazerBackupDiario() {
    try {
        const pasta = path.join(app.getPath('userData'), 'backups');
        fs.mkdirSync(pasta, { recursive: true });

        const agora = new Date();
        const nome = [
            'questoes',
            agora.getFullYear(),
            String(agora.getMonth() + 1).padStart(2, '0'),
            String(agora.getDate()).padStart(2, '0')
        ].join('-') + '.db';

        const destino = path.join(pasta, nome);

        if (!fs.existsSync(destino)) {
            await criarBackup(destino);
        }

        podarBackups(pasta);
    } catch (erro) {
        console.error('Falha no backup diário:', erro);
    }
}

function formatarExportacaoErros(questoes) {
    const linhas = [
        'LISTA DE ERROS - EstudoQuest',
        `Gerada em ${new Date().toLocaleString('pt-BR')}`,
        `${questoes.length} questões com a última resposta errada`,
        ''
    ];

    for (const questao of questoes) {
        linhas.push('='.repeat(72));
        linhas.push(
            `[${questao.id}] ${questao.disciplina} - ${questao.assunto}`
        );

        const meta = [questao.banca, questao.ano, questao.secao]
            .filter(Boolean)
            .join(' · ');

        if (meta) linhas.push(meta);
        linhas.push('');
        linhas.push(String(questao.enunciado || '').trim());
        linhas.push('');

        if (questao.alternativas.length > 0) {
            for (const alternativa of questao.alternativas) {
                linhas.push(`${alternativa.letra}) ${alternativa.texto}`);
            }
        } else {
            linhas.push('Certo / Errado');
        }

        linhas.push('');
        linhas.push(
            `Gabarito: ${questao.gabarito}   `
            + `Sua última resposta: ${questao.ultima_resposta ?? '-'}   `
            + `Erros: ${questao.erros}`
        );

        if (questao.anotacao) {
            linhas.push('');
            linhas.push(`Anotação: ${questao.anotacao}`);
        }

        linhas.push('');
    }

    return linhas.join('\r\n');
}

function detectarPastaGoogleDrive() {
    const fs = require('fs');
    const home = app.getPath('home');
    const candidatos = [];
    const adicionar = caminho => {
        if (caminho && !candidatos.includes(caminho)) candidatos.push(caminho);
    };

    // Caminho salvo pelo usuário.
    try {
        const arquivo = path.join(app.getPath('userData'), 'google-drive.json');
        if (fs.existsSync(arquivo)) {
            const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
            if (dados && typeof dados.pasta === 'string') adicionar(dados.pasta);
        }
    } catch (erro) {}

    // Substituição do caminho por variável de ambiente (testes).
    if (process.env.EQ_GOOGLE_DRIVE_DIR) {
        adicionar(process.env.EQ_GOOGLE_DRIVE_DIR);
    }

    // Nomes comuns da pasta do Google Drive no Windows.
    adicionar(path.join(home, 'Google Drive'));
    adicionar(path.join(home, 'Google Drive File Stream'));
    adicionar(path.join(home, 'My Drive'));
    adicionar(path.join(home, 'Meu Drive'));
    adicionar(path.join(home, 'GoogleDrive'));

    // Google Drive para desktop usa uma letra de unidade virtual.
    const letras = 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    for (const letra of letras) {
        adicionar(path.join(letra + ':\\', 'My Drive'));
        adicionar(path.join(letra + ':\\', 'Meu Drive'));
        adicionar(path.join(letra + ':\\', 'Google Drive'));
    }

    return candidatos.find(caminho => {
        try { return fs.existsSync(caminho) && fs.statSync(caminho).isDirectory(); }
        catch (erro) { return false; }
    }) || null;
}

async function sincronizarGoogleDrive() {
    const fs = require('fs');
    const pastaOrigem = path.join(app.getPath('userData'), 'backups');
    if (!fs.existsSync(pastaOrigem)) {
        return { ok: false, motivo: 'Sem backups para sincronizar.' };
    }

    let pastaDrive = detectarPastaGoogleDrive();
    if (!pastaDrive) {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecione a pasta do Google Drive',
            properties: ['openDirectory', 'createDirectory']
        });

        if (resultado.canceled || !resultado.filePaths || resultado.filePaths.length === 0) {
            return { ok: false, motivo: 'Pasta do Google Drive não selecionada.' };
        }

        pastaDrive = resultado.filePaths[0];
        try {
            const arquivo = path.join(app.getPath('userData'), 'google-drive.json');
            fs.writeFileSync(arquivo, JSON.stringify({ pasta: pastaDrive }), 'utf8');
        } catch (erro) {}
    }

    const destino = path.join(pastaDrive, 'EstudoQuest-Backups');
    if (!fs.existsSync(destino)) {
        fs.mkdirSync(destino, { recursive: true });
    }

    const arquivos = fs.readdirSync(pastaOrigem).filter(f => f.endsWith('.db'));
    for (const arquivo of arquivos) {
        fs.copyFileSync(path.join(pastaOrigem, arquivo), path.join(destino, arquivo));
    }

    return { ok: true, destino, copiados: arquivos.length };
}

app.on('will-quit', () => {
    try { encerrarBanco(); } catch (erro) { console.error(erro); }
});

protocol.registerSchemesAsPrivileged([
    { scheme: 'local-file', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

app.whenReady().then(() => {
    // Limpa cache antigo do Chromium que pode estar travado/corrompido.
    try {
        const pastaUserData = app.getPath('userData');
        for (const nome of ['Cache', 'GPUCache', 'Code Cache']) {
            const caminho = path.join(pastaUserData, nome);
            if (fs.existsSync(caminho)) {
                fs.rmSync(caminho, { recursive: true, force: true });
            }
        }
    } catch (erro) {}

    if (app.isPackaged) Menu.setApplicationMenu(null);
    initializeDatabase(app.getPath('userData'));
    fazerBackupDiario();

    protocol.handle('local-file', async (request) => {
        try {
            const url = new URL(request.url);
            let caminho = decodeURIComponent(url.pathname || '');
            // No Windows, o Chromium normaliza local-file:///C:/... para
            // local-file://c/..., colocando a letra da unidade no host.
            if (process.platform === 'win32' && /^[a-zA-Z]$/.test(url.host)) {
                caminho = `${url.host}:${caminho}`;
            }
            if (process.platform === 'win32') {
                caminho = caminho.replace(/^\/+/, '');
            }
            caminho = caminho.replace(/\//g, path.sep);
            const dados = await fs.promises.readFile(caminho);
            const extensao = path.extname(caminho).toLowerCase();
            const tipo = extensao === '.pdf' ? 'application/pdf' : 'application/octet-stream';
            return new Response(dados, { headers: { 'Content-Type': tipo } });
        } catch (erro) {
            return new Response('Arquivo não encontrado.', { status: 404 });
        }
    });

    ipcMain.handle('admin:auditar-banco', () => auditarBanco());
    ipcMain.handle('admin:reparar-banco', async () => {
        const backup = await criarBackupProtegido('antes-reparo');
        return { ...repararBanco(), backup };
    });
    ipcMain.handle('admin:deduplicar', async () => {
        if (encontrarDuplicadas().length === 0) {
            return { removidas: 0, grupos: 0, backup: null };
        }

        const backup = await criarBackupProtegido('antes-dedup');
        return { ...deduplicarQuestoes(), backup };
    });
    ipcMain.handle('admin:qualidade', () => listarProblemasQualidade());

    ipcMain.handle('flashcards:revisoes', () => listarRevisoesFlashcards());
    ipcMain.handle('flashcards:responder', (event, { id, acertou }) => {
        if (typeof id !== 'string' || !id.trim()) {
            throw new Error('Flashcard inválido.');
        }
        return responderFlashcard(id, Boolean(acertou));
    });

    ipcMain.handle('cadernos:listar', () => listarCadernos());
    ipcMain.handle('cadernos:criar', (event, nome) => criarCaderno(nome));
    ipcMain.handle('cadernos:excluir', (event, id) => excluirCaderno(id));
    ipcMain.handle('cadernos:renomear', (event, dados) => {
        return renomearCaderno(dados?.id, dados?.nome);
    });
    ipcMain.handle('cadernos:remover', (event, dados) => {
        return removerQuestaoCaderno(dados?.id, dados?.questaoId);
    });
    ipcMain.handle('cadernos:adicionar', (event, { id, questaoIds }) => {
        return adicionarQuestoesCaderno(id, questaoIds);
    });
    ipcMain.handle('cadernos:questoes', (event, id) => listarQuestoesCaderno(id));
    ipcMain.handle('cadernos:detalhes', (event, id) => {
        if (!Number.isInteger(id)) throw new Error('Caderno inválido.');
        return listarQuestoesCadernoDetalhes(id);
    });

    ipcMain.handle('relatorio:semanal', () => obterRelatorioSemanal());
    ipcMain.handle('simulados:historico', () => listarHistoricoSimulados());
    ipcMain.handle('simulados:provas', () => listarProvasSimulado());

    ipcMain.handle('plano:obter', () => obterPlanoEstudo());
    ipcMain.handle('plano:salvar', (event, dados) => salvarPlanoEstudo(dados || {}));
    ipcMain.handle('raiox:obter', (event, filtros) => obterRaioX(filtros || {}));
    ipcMain.handle('revisoes:avaliar', (event, dados) => {
        return avaliarRevisaoQuestao(dados?.questaoId, dados?.nota);
    });

    ipcMain.handle('flashcards:usuario-listar', () => listarFlashcardsUsuario());
    ipcMain.handle('flashcards:usuario-salvar', (event, dados) => salvarFlashcardUsuario(dados || {}));
    ipcMain.handle('flashcards:usuario-excluir', (event, id) => excluirFlashcardUsuario(id));

    ipcMain.handle('editais:listar', () => editais.listarEditais());
    ipcMain.handle('editais:atualizar', () => editais.atualizarEditais());
    ipcMain.handle('editais:detalhes', (event, slug) => editais.obterDetalheEdital(slug, false));
    ipcMain.handle('editais:verticalizado', (event, slug) => editais.obterVerticalizado(slug));
    ipcMain.handle('editais:extrair-verticalizado', (event, slug) => editais.extrairVerticalizado(slug));
    ipcMain.handle('editais:importar-texto', (event, slug, texto) => editais.importarVerticalizadoTexto(slug, texto));
    ipcMain.handle('editais:marcar-topico', (event, dados) => editais.marcarTopico(dados?.id, Boolean(dados?.estudado)));
    ipcMain.handle('editais:adicionar-topico', (event, dados) => editais.adicionarTopico(dados || {}));
    ipcMain.handle('editais:excluir-topico', (event, id) => editais.excluirTopico(id));
    ipcMain.handle('editais:limpar-verticalizado', (event, slug) => editais.limparVerticalizado(slug));

    ipcMain.handle('app:info', () => ({
        nome: app.getName(),
        versao: app.getVersion()
    }));
    ipcMain.handle('app:verificar-atualizacao', async () => {
        try {
            return await verificarAtualizacaoApp();
        } catch (erro) {
            return {
                ok: false,
                versaoAtual: app.getVersion(),
                motivo: mensagemErroAtualizacao(erro)
            };
        }
    });
    ipcMain.handle('app:baixar-atualizacao', () => baixarAtualizacaoApp());
    ipcMain.handle('app:instalar-atualizacao', () => instalarAtualizacaoApp());
    ipcMain.handle('arquivo:abrir-externo', async (event, url) => {
        if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
            throw new Error('Link inválido.');
        }
        await shell.openExternal(url);
        return true;
    });

    ipcMain.handle('materiais:sugerir-pagina', (event, questaoId) => {
        if (!Number.isInteger(questaoId)) return [];
        return sugerirPaginaMaterial(questaoId);
    });

        ipcMain.handle('importacao:selecionar-pdf', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecionar arquivo da prova',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Provas (PDF, TXT, MD, DOCX, ODT)',
                    extensions: ['pdf', 'txt', 'md', 'markdown', 'docx', 'odt']
                },
                {
                    name: 'Todos os arquivos',
                    extensions: ['*']
                }
            ]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return null;
        }

        return resultado.filePaths[0];
    });

    ipcMain.handle('importacao:selecionar-csv', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecionar arquivo CSV de questões',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Planilha CSV',
                    extensions: ['csv']
                },
                {
                    name: 'Todos os arquivos',
                    extensions: ['*']
                }
            ]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return null;
        }

        return resultado.filePaths[0];
    });

    async function executarImportadorPython(argumentos) {
        const python = obterCaminhoPython();

        const script = path.join(
            __dirname,
            'importador',
            'servico_importacao.py'
        );

        try {
            const resultado = await executarArquivo(
                python,
                [script, ...argumentos],
                {
                    cwd: __dirname,
                    windowsHide: true,
                    maxBuffer: 50 * 1024 * 1024,
                    encoding: 'utf8',
                    env: {
                        ...process.env,
                        PYTHONIOENCODING: 'utf-8'
                    }
                }
            );

            return JSON.parse(resultado.stdout);

        } catch (erro) {
            console.error('Erro na importação:', erro);

            if (erro.stdout) {
                try {
                    const resposta = JSON.parse(erro.stdout);

                    if (resposta.erro) {
                        throw new Error(resposta.erro);
                    }
                } catch (erroJSON) {
                    if (erroJSON.message !== erro.message) {
                        throw erroJSON;
                    }
                }
            }

            throw new Error(
                erro.stderr?.trim() ||
                erro.message ||
                'Não foi possível processar o arquivo.'
            );
        }
    }

    async function executarServicoMateriais(argumentos) {
        const python = obterCaminhoPython();

        const script = path.join(
            __dirname,
            'importador',
            'servico_materiais.py'
        );

        try {
            const resultado = await executarArquivo(
                python,
                [script, ...argumentos],
                {
                    cwd: __dirname,
                    windowsHide: true,
                    maxBuffer: 80 * 1024 * 1024,
                    encoding: 'utf8',
                    env: {
                        ...process.env,
                        PYTHONIOENCODING: 'utf-8'
                    }
                }
            );

            return JSON.parse(resultado.stdout);

        } catch (erro) {
            if (erro.stdout) {
                try {
                    const resposta = JSON.parse(erro.stdout);

                    if (resposta.erro) {
                        throw new Error(resposta.erro);
                    }
                } catch (erroJSON) {
                    if (erroJSON.message && erroJSON.message !== erro.message) {
                        throw erroJSON;
                    }
                }
            }

            throw new Error(
                erro.stderr?.trim() ||
                erro.message ||
                'Não foi possível processar o material.'
            );
        }
    }

    function validarCaminhoMaterial(caminho) {
        if (typeof caminho !== 'string' || !caminho.trim()) {
            throw new Error('Selecione um arquivo válido.');
        }

        const resolvido = path.resolve(caminho);
        const extensao = path.extname(resolvido).toLowerCase();

        if (!['.pdf', '.txt', '.md', '.markdown'].includes(extensao)) {
            throw new Error(
                'Formato não suportado. Use PDF, TXT, MD ou Markdown.'
            );
        }

        if (!fs.existsSync(resolvido)) {
            throw new Error('Arquivo não encontrado no computador.');
        }

        return { caminho: resolvido, extensao };
    }

    function dividirTextoEmPaginas(conteudo) {
        const texto = String(conteudo || '')
            .replace(/\r\n/g, '\n')
            .replace(/\r/g, '\n');

        const partes = texto
            .split('\f')
            .map(parte => parte.trim())
            .filter(Boolean);

        const paginas = [];

        for (const parte of partes.length ? partes : [texto]) {
            let restante = parte;

            while (restante.length > 4500) {
                let corte = restante.lastIndexOf('\n', 4500);

                if (corte < 2000) corte = 4500;

                paginas.push(restante.slice(0, corte).trim());
                restante = restante.slice(corte).trimStart();
            }

            if (restante.trim()) paginas.push(restante.trim());
        }

        return paginas.map((pagina, indice) => ({
            numero: indice + 1,
            texto: pagina
        }));
    }

    const EXTENSOES_PROVA = ['.pdf', '.txt', '.md', '.markdown', '.docx', '.odt'];

    function validarCaminhoPDF(caminhoPDF) {
        if (typeof caminhoPDF !== 'string' || !caminhoPDF.trim()) {
            throw new Error('Arquivo da prova inválido.');
        }

        const resolvido = path.resolve(caminhoPDF);
        const extensao = path.extname(resolvido).toLowerCase();

        if (!EXTENSOES_PROVA.includes(extensao)) {
            throw new Error(
                'Formato não suportado. Use PDF, TXT, MD, DOCX ou ODT.'
            );
        }

        if (!fs.existsSync(resolvido)) {
            throw new Error('Arquivo não encontrado no computador.');
        }

        return resolvido;
    }

    ipcMain.handle('importacao:processar-csv', async (event, caminhoCSV) => {
        if (
            typeof caminhoCSV !== 'string' ||
            !fs.existsSync(path.resolve(caminhoCSV))
        ) {
            throw new Error('Arquivo CSV inválido.');
        }

        return lerArquivoCSV(caminhoCSV);
    });

    ipcMain.handle('importacao:processar-pdf', async (event, caminhoPDF, paginas) => {
        const caminho = validarCaminhoPDF(caminhoPDF);
        const argumentos = [caminho];

        if (Array.isArray(paginas) && paginas.length > 0) {
            argumentos.push(
                '--paginas',
                paginas.map(numero => String(numero)).join(',')
            );
        }

        return executarImportadorPython(argumentos);
    });

    ipcMain.handle('importacao:processar-gabarito', async (event, caminhoPDF) => {
        if (
            typeof caminhoPDF !== 'string' ||
            path.extname(caminhoPDF).toLowerCase() !== '.pdf' ||
            !fs.existsSync(path.resolve(caminhoPDF))
        ) {
            throw new Error('O gabarito em arquivo separado só pode ser um PDF.');
        }

        return executarImportadorPython([path.resolve(caminhoPDF), '--gabarito']);
    });

    ipcMain.handle('materiais:selecionar-arquivo', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecionar material de estudo',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Materiais (PDF, TXT, MD)',
                    extensions: ['pdf', 'txt', 'md', 'markdown']
                }
            ]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return null;
        }

        const caminho = resultado.filePaths[0];

        return {
            caminho,
            nome_arquivo: path.basename(caminho),
            titulo: path.parse(caminho).name
        };
    });

    ipcMain.handle('materiais:importar', async (event, dados) => {
        const { caminho, extensao } = validarCaminhoMaterial(dados?.caminho);
        const nomeArquivo = path.basename(caminho);
        let paginas = [];
        let sumario = [];

        if (extensao === '.pdf') {
            const extraido = await executarServicoMateriais([caminho]);

            if (!Array.isArray(extraido.paginas)) {
                throw new Error('Não foi possível extrair o conteúdo do PDF.');
            }

            paginas = extraido.paginas;
            sumario = Array.isArray(extraido.sumario) ? extraido.sumario : [];
        } else {
            const conteudo = await fs.promises.readFile(caminho, 'utf8');
            paginas = dividirTextoEmPaginas(conteudo);
        }

        if (paginas.length === 0) {
            throw new Error('O material não possui páginas para importar.');
        }

        const titulo = typeof dados?.titulo === 'string' && dados.titulo.trim()
            ? dados.titulo.trim()
            : path.parse(nomeArquivo).name;

        return cadastrarMaterial({
            titulo,
            tipo: dados?.tipo,
            disciplina: dados?.disciplina,
            nome_arquivo: nomeArquivo,
            caminho,
            paginas,
            sumario
        });
    });

    ipcMain.handle('materiais:reprocessar', async (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('Material inválido.');
        }

        const material = obterMaterial(id);

        if (!material.caminho) {
            throw new Error(
                'O arquivo original deste material não está mais registrado.'
            );
        }

        const { caminho, extensao } = validarCaminhoMaterial(material.caminho);
        let paginas = [];
        let sumario = [];

        if (extensao === '.pdf') {
            const extraido = await executarServicoMateriais([caminho]);

            if (!Array.isArray(extraido.paginas)) {
                throw new Error('Não foi possível extrair o conteúdo do PDF.');
            }

            paginas = extraido.paginas;
            sumario = Array.isArray(extraido.sumario) ? extraido.sumario : [];
        } else {
            const conteudo = await fs.promises.readFile(caminho, 'utf8');
            paginas = dividirTextoEmPaginas(conteudo);
        }

        if (paginas.length === 0) {
            throw new Error('O material não possui páginas para importar.');
        }

        return substituirPaginasMaterial(id, paginas, sumario);
    });

    ipcMain.handle('materiais:listar', () => {
        return listarMateriais();
    });

    ipcMain.handle('materiais:obter', (event, id) => {
        return obterMaterial(id);
    });

    ipcMain.handle('materiais:pagina', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id) || !Number.isInteger(dados.numero)) {
            throw new Error('Página inválida.');
        }

        return obterPaginaMaterial(dados.id, dados.numero);
    });

    ipcMain.handle('materiais:buscar', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id)) {
            throw new Error('Material inválido.');
        }

        return buscarNoMaterial(dados.id, dados.termo);
    });

    ipcMain.handle('materiais:extrair-questoes', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('Material inválido.');
        }

        return extrairQuestoesMaterial(id);
    });

    ipcMain.handle('materiais:mapear-disciplinas', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id)) {
            throw new Error('Material inválido.');
        }

        return mapearDisciplinasMaterial(dados.id, dados.disciplinas);
    });

    ipcMain.handle('materiais:atualizar', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id)) {
            throw new Error('Material inválido.');
        }

        return atualizarMaterial(dados.id, dados);
    });

    ipcMain.handle('materiais:localizar-por-nome', async (event, nomeArquivo) => {
        if (typeof nomeArquivo !== 'string' || !nomeArquivo.trim()) return null;

        const nome = nomeArquivo.trim().toLowerCase();
        const raizes = [
            path.join(app.getPath('home'), 'Downloads'),
            path.join(app.getPath('home'), 'Documents'),
            path.join(app.getPath('home'), 'Desktop'),
            path.join(app.getPath('home'), 'OneDrive'),
            path.join(app.getPath('home'), 'Dropbox'),
            'C:\\BancoQuestoes'
        ];

        for (const raiz of raizes) {
            if (!fs.existsSync(raiz)) continue;
            let encontrado = null;
            const buscar = (pasta) => {
                if (encontrado) return;
                let itens;
                try { itens = fs.readdirSync(pasta, { withFileTypes: true }); }
                catch (erro) { return; }
                for (const item of itens) {
                    const caminhoItem = path.join(pasta, item.name);
                    if (item.isDirectory()) {
                        buscar(caminhoItem);
                    } else if (item.isFile() && item.name.toLowerCase() === nome) {
                        encontrado = caminhoItem;
                        return;
                    }
                }
            };
            buscar(raiz);
            if (encontrado) return encontrado;
        }
        return null;
    });

    ipcMain.handle('materiais:excluir', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('Material inválido.');
        }

        return excluirMaterial(id);
    });

    ipcMain.handle('questoes:listar', () => {
        return listarQuestoes();
    });

    ipcMain.handle('questoes:listar-leves', () => {
        return listarQuestoesLeves();
    });

    ipcMain.handle('questoes:listar-banco', (event, filtros) => {
        return listarQuestoesBanco(filtros || {});
    });

    ipcMain.handle('questoes:ids-banco', (event, filtros) => {
        return listarIdsQuestoesBanco(filtros || {});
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

    ipcMain.handle('questoes:importar-lote', (event, payload) => {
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

    const obterProvaId = () => {
        if (provaAvaliada) return provaId;

        provaAvaliada = true;

        if (instituicaoProva || bancaProva || Number.isFinite(anoProva)) {
            provaId = cadastrarProva({
                instituicao: instituicaoProva || null,
                banca: bancaProva || null,
                ano: Number.isFinite(anoProva) ? anoProva : null
            }).id;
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

        const resultado = obterOuCriarTextoBase({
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

            const existente = verificarQuestaoExistente({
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
            
            const resultado = cadastrarQuestao({
                disciplina: questao.disciplina.trim(),
                assunto: typeof questao.assunto === 'string'
                    ? questao.assunto.trim()
                    : '',
                enunciado: questao.enunciado.trim(),
                tipo: questao.tipo,
                gabarito: questao.gabarito,
                prova_id: obterProvaId(),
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
                questao.textos_base.forEach(identificador => {
                    const textoId = idsTextos.get(identificador);

                    if (textoId) {
                        associarTextoBase(resultado.id, textoId);
                    }
                });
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
        return obterTempoMedioBanca(banca);
    });

    ipcMain.handle('admin:normalizar-disciplinas', () => {
        return normalizarDisciplinasExistentes();
    });

    ipcMain.handle('banco:buscar-texto', (event, termo) => {
        return buscarQuestoesTexto(termo);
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

    function obterCacheSemantico() {
        if (cacheSemantico) return cacheSemantico;

        const questoes = listarQuestoesParaSemantica();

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

    ipcMain.handle('banco:mais-parecidas', (event, id) => {
        const { docs } = obterCacheSemantico();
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

    ipcMain.handle('banco:busca-semantica', (event, consulta) => {
        const { docs, idf } = obterCacheSemantico();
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
        return atualizarTagsQuestao(id, tags);
    });

    ipcMain.handle('banco:avaliar-dificuldade', (event, id, nivel) => {
        return avaliarDificuldadeQuestao(id, nivel);
    });

    ipcMain.handle('estatisticas:atividade', () => {
        return obterAtividadeDiaria(90);
    });

    ipcMain.handle('estudo:classificar-erro', (event, questaoId, tipoErro) => {
        return classificarErro(questaoId, tipoErro);
    });

    ipcMain.handle('arquivo:salvar-texto', async (event, nome, conteudo) => {
        const resultado = await dialog.showSaveDialog({
            title: 'Salvar arquivo',
            defaultPath: path.join(
                app.getPath('documents'),
                nome || 'arquivo.txt'
            ),
            filters: [{ name: 'CSV', extensions: ['csv'] }]
        });

        if (resultado.canceled || !resultado.filePath) return false;

        fs.writeFileSync(resultado.filePath, conteudo, 'utf8');

        return true;
    });

    ipcMain.handle('banco:exportar-selecionadas', async (event, ids) => {
        const csv = exportarQuestoesParaCSV(ids);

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

    ipcMain.handle('estudo:painel', () => {
        return obterPainelEstudo();
    });

    ipcMain.handle('estudo:filtros', () => {
        return listarFiltrosEstudo();
    });

    ipcMain.handle('estudo:contar', (event, filtros) => {
        return contarQuestoesEstudo(filtros || {});
    });

    ipcMain.handle('estudo:iniciar', (event, dados) => {
        if (!dados || typeof dados !== 'object' || Array.isArray(dados)) {
            throw new Error('Dados da sessão inválidos.');
        }

        return iniciarSessao(dados);
    });

    ipcMain.handle('estudo:responder', (event, dados) => {
        if (!dados || typeof dados !== 'object') {
            throw new Error('Resposta inválida.');
        }

        return responderSessao(dados);
    });

    ipcMain.handle('estudo:finalizar', (event, dados) => {
        if (!dados || typeof dados !== 'object') {
            throw new Error('Dados da sessão inválidos.');
        }

        return finalizarSessao(dados);
    });

    ipcMain.handle('estudo:revisar-sessao', (event, sessaoId) => {
        return obterRevisaoSessao(sessaoId);
    });

    ipcMain.handle('estudo:revisoes', (event, opcoes) => {
        return listarRevisoesPendentes(opcoes || {});
    });

    ipcMain.handle('questoes:salvar-anotacao', (event, dados) => {
        if (!dados || !Number.isInteger(dados.questaoId)) {
            throw new Error('Questão inválida.');
        }

        return salvarAnotacao(dados.questaoId, dados.texto);
    });

    ipcMain.handle('questoes:favoritar', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('ID inválido.');
        }

        return alternarFavorito(id);
    });

    ipcMain.handle('admin:senha-status', () => {
        const arquivo = arquivoSenhaAdmin();

        if (!fs.existsSync(arquivo)) return false;

        try {
            const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));

            if (!dados ||
                typeof dados.sal !== 'string' ||
                typeof dados.hash !== 'string') {
                throw new Error('invalido');
            }

            return true;
        } catch (erro) {
            try { fs.unlinkSync(arquivo); } catch (erroLimpeza) {}
            return false;
        }
    });

    ipcMain.handle('admin:definir-senha', (event, senha) => {
        if (typeof senha !== 'string' || senha.trim().length < 4) {
            throw new Error('A senha deve ter pelo menos 4 caracteres.');
        }

        const arquivo = arquivoSenhaAdmin();

        if (fs.existsSync(arquivo)) {
            try {
                const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));

                if (dados && typeof dados.hash === 'string') {
                    throw new Error(
                        'A senha já foi definida. Apague admin-senha.json para redefinir.'
                    );
                }
            } catch (erro) {
                if (erro.message && erro.message.includes('já foi definida')) {
                    throw erro;
                }
            }
        }

        const sal = crypto.randomBytes(16).toString('hex');
        const temporario = arquivo + '.tmp';

        fs.writeFileSync(
            temporario,
            JSON.stringify({ sal, hash: hashSenhaAdmin(senha, sal) }),
            'utf8'
        );

        fs.renameSync(temporario, arquivo);

        return true;
    });

    function arquivoTentativasAdmin() {
        return path.join(app.getPath('userData'), 'admin-tentativas.json');
    }

    function lerTentativasAdmin() {
        try {
            return JSON.parse(
                fs.readFileSync(arquivoTentativasAdmin(), 'utf8')
            );
        } catch (erro) {
            return { falhas: 0, bloqueadoAte: null, historico: [] };
        }
    }

    function salvarTentativasAdmin(dados) {
        try {
            fs.writeFileSync(
                arquivoTentativasAdmin(),
                JSON.stringify(dados),
                'utf8'
            );
        } catch (erro) {}
    }

    ipcMain.handle('admin:verificar-senha', (event, senha) => {
        const estadoTentativas = lerTentativasAdmin();
        const agora = Date.now();

        if (estadoTentativas.bloqueadoAte &&
            agora < estadoTentativas.bloqueadoAte) {
            return false;
        }

        let valido = false;

        try {
            const dados = JSON.parse(
                fs.readFileSync(arquivoSenhaAdmin(), 'utf8')
            );

            valido = typeof senha === 'string'
                && dados.hash === hashSenhaAdmin(senha, dados.sal);
        } catch (erro) {
            valido = false;
        }

        estadoTentativas.historico = estadoTentativas.historico || [];
        estadoTentativas.historico.push({
            em: new Date(agora).toISOString(),
            sucesso: valido
        });

        if (estadoTentativas.historico.length > 50) {
            estadoTentativas.historico =
                estadoTentativas.historico.slice(-50);
        }

        if (valido) {
            estadoTentativas.falhas = 0;
            estadoTentativas.bloqueadoAte = null;
        } else {
            estadoTentativas.falhas = (estadoTentativas.falhas || 0) + 1;

            if (estadoTentativas.falhas >= 5) {
                estadoTentativas.bloqueadoAte = agora + 5 * 60 * 1000;
            }
        }

        salvarTentativasAdmin(estadoTentativas);

        return valido;
    });

    ipcMain.handle('backup:listar', () => {
        const pasta = path.join(app.getPath('userData'), 'backups');

        if (!fs.existsSync(pasta)) return [];

        return fs.readdirSync(pasta)
            .filter(arquivo => arquivo.endsWith('.db'))
            .sort()
            .reverse()
            .map(arquivo => ({
                nome: arquivo,
                caminho: path.join(pasta, arquivo),
                tamanho: fs.statSync(path.join(pasta, arquivo)).size
            }));
    });

    ipcMain.handle('banco:criar-snapshot', async () => {
        const userDataPath = app.getPath('userData');
        const banco = path.join(
            userDataPath, 'database', 'questoes.db'
        );
        const pasta = path.join(userDataPath, 'versoes');

        if (!fs.existsSync(pasta)) {
            fs.mkdirSync(pasta, { recursive: true });
        }

        try {
            db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        } catch (erro) {}

        const nome = `snapshot-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
        const destino = path.join(pasta, nome);

        fs.copyFileSync(banco, destino);

        return nome;
    });

    ipcMain.handle('banco:listar-snapshots', async () => {
        const pasta = path.join(app.getPath('userData'), 'versoes');

        if (!fs.existsSync(pasta)) return [];

        return fs.readdirSync(pasta)
            .filter(f => f.endsWith('.db'))
            .map(f => {
                const stat = fs.statSync(path.join(pasta, f));
                return {
                    nome: f,
                    tamanho: stat.size,
                    criadoEm: stat.mtime.toISOString()
                };
            })
            .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
    });

    ipcMain.handle('backup:sincronizar-nuvem', async () => sincronizarGoogleDrive());
    ipcMain.handle('backup:sincronizar-google-drive', async () => sincronizarGoogleDrive());

    ipcMain.handle('backup:restaurar-arquivo', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Restaurar backup do banco',
            properties: ['openFile'],
            filters: [{ name: 'Banco SQLite', extensions: ['db'] }]
        });

        if (resultado.canceled || !resultado.filePaths || resultado.filePaths.length === 0) {
            return { ok: false };
        }

        const caminho = resultado.filePaths[0];
        if (!fs.existsSync(caminho)) {
            throw new Error('Backup inválido.');
        }

        const userDataPath = app.getPath('userData');
        const banco = path.join(userDataPath, 'database', 'questoes.db');

        await criarBackupProtegido('antes-restaurar');
        encerrarBanco();

        try {
            try { fs.rmSync(banco + '-wal', { force: true }); } catch (erro) {}
            try { fs.rmSync(banco + '-shm', { force: true }); } catch (erro) {}
            fs.copyFileSync(caminho, banco);
        } catch (erro) {
            initializeDatabase(userDataPath);
            throw erro;
        }

        initializeDatabase(userDataPath);

        return { ok: true };
    });

    ipcMain.handle('banco:restaurar-snapshot', async (event, nome) => {
        if (typeof nome !== 'string' || !nome.endsWith('.db')) {
            throw new Error('Snapshot inválido.');
        }

        const userDataPath = app.getPath('userData');
        const pasta = path.join(userDataPath, 'versoes');
        const origem = path.join(pasta, nome);

        if (!fs.existsSync(origem)) {
            throw new Error('Snapshot não encontrado.');
        }

        const banco = path.join(
            userDataPath, 'database', 'questoes.db'
        );

        encerrarBanco();

        try {
            try { fs.rmSync(banco + '-wal', { force: true }); } catch (erro) {}
            try { fs.rmSync(banco + '-shm', { force: true }); } catch (erro) {}
            fs.copyFileSync(origem, banco);
        } catch (erro) {
            initializeDatabase(userDataPath);
            throw erro;
        }

        initializeDatabase(userDataPath);

        return true;
    });

    ipcMain.handle('banco:exportar', async (event) => {
        const resultado = await dialog.showSaveDialog({
            title: 'Exportar banco de questões',
            defaultPath: path.join(
                app.getPath('documents'),
                'bancoquestoes.db'
            ),
            filters: [{ name: 'Banco SQLite', extensions: ['db'] }]
        });

        if (resultado.canceled || !resultado.filePath) return false;

        try { checkpointBanco(); } catch (erro) {}

        const origem = path.join(
            app.getPath('userData'), 'database', 'questoes.db'
        );
        fs.copyFileSync(origem, resultado.filePath);

        return true;
    });

    ipcMain.handle('banco:importar', async (event) => {
        const resultado = await dialog.showOpenDialog({
            title: 'Importar banco de questões',
            properties: ['openFile'],
            filters: [{ name: 'Banco SQLite', extensions: ['db'] }]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return false;
        }

        const origem = resultado.filePaths[0];
        const destino = path.join(
            app.getPath('userData'), 'database', 'questoes.db'
        );

        // Valida o arquivo selecionado antes de substituir o banco.
        const cabecalho = fs.readFileSync(origem, { encoding: null }).subarray(0, 16).toString('utf8');
        if (!cabecalho.startsWith('SQLite format 3')) {
            throw new Error('O arquivo selecionado não é um banco SQLite válido.');
        }

        await criarBackupProtegido('antes-importar');

        try {
            encerrarBanco();
        } catch (erro) {}

        try { fs.rmSync(destino + '-wal', { force: true }); } catch (erro) {}
        try { fs.rmSync(destino + '-shm', { force: true }); } catch (erro) {}
        fs.copyFileSync(origem, destino);

        if (process.env.EQ_TEST_NO_RELAUNCH === '1') {
            initializeDatabase(app.getPath('userData'));
            return true;
        }

        app.relaunch();
        app.quit();

        return true;
    });

    ipcMain.handle('backup:restaurar', async (event, caminho) => {
        if (typeof caminho !== 'string' || !fs.existsSync(caminho)) {
            throw new Error('Backup inválido.');
        }

        const userDataPath = app.getPath('userData');
        const banco = path.join(userDataPath, 'database', 'questoes.db');

        await criarBackupProtegido('antes-restaurar');
        encerrarBanco();

        try {
            try { fs.rmSync(banco + '-wal', { force: true }); } catch (erro) {}
            try { fs.rmSync(banco + '-shm', { force: true }); } catch (erro) {}
            fs.copyFileSync(caminho, banco);
        } catch (erro) {
            initializeDatabase(userDataPath);
            throw erro;
        }

        initializeDatabase(userDataPath);

        return true;
    });

    ipcMain.handle('estudo:diario-erros', () => {
        return listarQuestoesComErro(100);
    });

    ipcMain.handle('estudo:exportar-erros', async () => {
        const questoes = listarQuestoesComErro();

        if (questoes.length === 0) {
            throw new Error('Nenhuma questão com erro para exportar.');
        }

        const resultado = await dialog.showSaveDialog({
            title: 'Exportar lista de erros',
            defaultPath: path.join(
                app.getPath('documents'),
                `erros-${new Date().toISOString().slice(0, 10)}.txt`
            ),
            filters: [{ name: 'Texto', extensions: ['txt'] }]
        });

        if (resultado.canceled || !resultado.filePath) {
            return { cancelado: true };
        }

        fs.writeFileSync(
            resultado.filePath,
            formatarExportacaoErros(questoes),
            'utf8'
        );

        return {
            caminho: resultado.filePath,
            total: questoes.length
        };
    });

    criarJanela();

    try {
        const pendentes = contarRevisoesPendentesHoje();

        if (pendentes > 0 && Notification.isSupported()) {
            new Notification({
                title: 'EstudoQuest',
                body: `Você tem ${pendentes} revisão(ões) pendente(s) hoje.`
            }).show();
        }
    } catch (erro) {}

    ipcMain.handle('arquivo:abrir', async (event, nomeOuCaminho) => {
        if (typeof nomeOuCaminho !== 'string' || !nomeOuCaminho.trim()) {
            throw new Error('Arquivo inválido.');
        }

        const nome = nomeOuCaminho.trim();
        const baseDiretorio = app.isPackaged ? process.resourcesPath : __dirname;
        let caminho = path.isAbsolute(nome) ? nome : path.join(baseDiretorio, nome);

        if (!fs.existsSync(caminho)) {
            const base = path.basename(nome);
            const alternativas = [path.join(__dirname, base), path.join(process.resourcesPath || '', base)];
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

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            criarJanela();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
