// Limpa NODE_OPTIONS para evitar flags herdadas (ex.: --require/--inspect de outros
// ambientes Node) que impedem o processo principal do Electron de iniciar.
process.env.NODE_OPTIONS = '';
const { app, BrowserWindow, Notification, protocol, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { initializeDatabase, encerrarBanco, contarRevisoesPendentesHoje } = require('./database/banco_cliente');
const { criarJanela } = require('./main/janela');
const { protegerIpc } = require('./main/seguranca');
const { fazerBackupDiario, registrarIpc: registrarIpcBackup } = require('./main/backup');
const { registrarIpc: registrarIpcAdmin } = require('./main/admin');
const { registrarIpc: registrarIpcDados } = require('./main/dados');
const { registrarIpc: registrarIpcImportacao } = require('./main/importacao');
const { registrarIpc: registrarIpcAcervo } = require('./main/acervo');
const { registrarIpc: registrarIpcEstudo } = require('./main/estudo');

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

let bancoEncerrado = false;
app.on('before-quit', (evento) => {
    if (bancoEncerrado) return;
    evento.preventDefault();
    encerrarBanco()
        .catch(erro => console.error(erro))
        .finally(() => {
            bancoEncerrado = true;
            app.quit();
        });
});

protocol.registerSchemesAsPrivileged([
    { scheme: 'local-file', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

app.whenReady().then(async () => {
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
    await initializeDatabase(app.getPath('userData'));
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

    protegerIpc(ipcMain);
    registrarIpcAdmin();
    registrarIpcDados();
    registrarIpcImportacao();
    registrarIpcAcervo();
    registrarIpcEstudo();
    registrarIpcBackup();

    criarJanela();

    try {
        const pendentes = await contarRevisoesPendentesHoje();

        if (pendentes > 0 && Notification.isSupported()) {
            new Notification({
                title: 'EstudoQuest',
                body: `Você tem ${pendentes} revisão(ões) pendente(s) hoje.`
            }).show();
        }
    } catch (erro) {}

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            criarJanela();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
