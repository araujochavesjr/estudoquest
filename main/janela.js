// Criação da janela principal e memória de tamanho/posição.
const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { urlPermitida } = require('./seguranca');

const RAIZ = path.resolve(__dirname, '..');
const PERMISSOES_PERMITIDAS = new Set(['clipboard-sanitized-write', 'clipboard-read']);

// Nega permissões sensíveis (câmera, microfone, notificações etc.);
// só a área de transferência continua liberada.
function restringirPermissoes() {
    const sessao = session.defaultSession;
    const permitida = permissao => PERMISSOES_PERMITIDAS.has(permissao);

    sessao.setPermissionRequestHandler((_conteudo, permissao, responder) => {
        responder(permitida(permissao));
    });
    sessao.setPermissionCheckHandler((_conteudo, permissao) => permitida(permissao));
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
    restringirPermissoes();
    const bounds = carregarBoundsJanela();

    const janela = new BrowserWindow({
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y,
        minWidth: 900,
        minHeight: 650,
        title: 'Banco Pessoal de Questões',
        icon: path.join(RAIZ, 'src', 'assets', 'icon.ico'),
        autoHideMenuBar: app.isPackaged,
        webPreferences: {
            preload: path.join(RAIZ, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            webviewTag: false,
            plugins: true
        }
    });

    // Bloqueia novas janelas e navegação para fora do renderer do app.
    janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    janela.webContents.on('will-navigate', (evento, url) => {
        if (!urlPermitida(url)) evento.preventDefault();
    });
    janela.webContents.on('will-attach-webview', (evento) => evento.preventDefault());

    if (app.isPackaged) janela.setMenuBarVisibility(false);
    // Renderer gerado pelo Vite (npm run build) a partir de src/.
    janela.loadFile(path.join(RAIZ, 'dist-renderer', 'index.html'));

    janela.on('close', () => salvarBoundsJanela(janela));
}


module.exports = { criarJanela };
