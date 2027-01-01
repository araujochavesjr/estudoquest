// Verificação, download e instalação de atualizações (releases do GitHub).
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');
const yaml = require('js-yaml');

const REPOSITORIO_ATUALIZACOES = process.env.EQ_REPOSITORIO_ATUALIZACOES || 'araujochavesjr/estudoquest';
const API_ATUALIZACOES = process.env.EQ_API_ATUALIZACOES || 'https://api.github.com';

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


module.exports = {
    verificarAtualizacaoApp,
    baixarAtualizacaoApp,
    instalarAtualizacaoApp,
    mensagemErroAtualizacao,
    compararVersoes,
    normalizarVersaoSemantica,
    normalizarNomeAsset,
    escolherAssetInstalador,
    lerLatestYml
};
