// Proteções do renderer: origem permitida para navegação e canais IPC.
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const ARQUIVO_RENDERER = path.join(RAIZ, 'dist-renderer', 'index.html');

function normalizarCaminho(caminho) {
    let resultado = decodeURIComponent(caminho || '');
    if (process.platform === 'win32') resultado = resultado.replace(/^\/+/, '');
    return path.resolve(resultado).toLowerCase();
}

// Só aceita o arquivo HTML gerado pelo build do renderer.
function urlPermitida(url) {
    try {
        const alvo = new URL(String(url));
        if (alvo.protocol !== 'file:') return false;
        return normalizarCaminho(alvo.pathname) === ARQUIVO_RENDERER.toLowerCase();
    } catch (erro) {
        return false;
    }
}

function remetentePermitido(evento) {
    try {
        const quadro = evento && evento.senderFrame;
        return Boolean(quadro) && urlPermitida(quadro.url);
    } catch (erro) {
        return false;
    }
}

// Envolve ipcMain.handle para recusar chamadas que não venham da janela do app.
function protegerIpc(ipcMain) {
    const registrar = ipcMain.handle.bind(ipcMain);

    ipcMain.handle = (canal, ouvinte) => registrar(canal, async (evento, ...argumentos) => {
        if (!remetentePermitido(evento)) throw new Error('Origem não autorizada.');
        return ouvinte(evento, ...argumentos);
    });
}

module.exports = { ARQUIVO_RENDERER, urlPermitida, remetentePermitido, protegerIpc };
