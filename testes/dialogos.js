const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const db = require('../database/database');
const projeto = path.resolve(__dirname, '..');
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_dlg_'));
const driveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_drive_'));
const filaArquivo = path.join(os.tmpdir(), `eq_dialogos_${Date.now()}.json`);
const porta = 9347;
let electron = null;
let ws = null;

function ok(condicao, mensagem) {
    assert.ok(condicao, mensagem);
    console.log('  ok -', mensagem);
}

function dormir(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function definirFila(open, save) {
    fs.writeFileSync(filaArquivo, JSON.stringify({ open, save }), 'utf8');
}

const cdpState = { proximoId: 0, pendentes: new Map() };
function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
        const id = ++cdpState.proximoId;
        cdpState.pendentes.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
    });
}
async function avaliar(expression) {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
}
async function aguardar(expressao, rotulo, tempo = 10000) {
    const limite = Date.now() + tempo;
    while (Date.now() < limite) {
        try {
            if (await avaliar(`Boolean(${expressao})`)) return;
        } catch (erro) {}
        await dormir(100);
    }
    throw new Error(`Tempo esgotado: ${rotulo}`);
}
async function clicar(seletor) {
    await avaliar(`(() => { const n = document.querySelector(${JSON.stringify(seletor)}); if (!n) throw new Error('Elemento ausente: ${seletor}'); n.click(); })()`);
}
async function texto(seletor) {
    return avaliar(`document.querySelector(${JSON.stringify(seletor)})?.innerText || ''`);
}

async function principal() {
    db.initializeDatabase(userDataDir);
    const q = db.cadastrarQuestao({
        disciplina: 'Direito', assunto: 'Teste', enunciado: 'Questão de teste de diálogo.',
        tipo: 'multipla_escolha', gabarito: 'A',
        alternativas: [{ letra: 'A', texto: 'a' }, { letra: 'B', texto: 'b' }]
    });
    db.encerrarBanco();

    const caminhoExportado = path.join(os.tmpdir(), `eq_exportado_${Date.now()}.db`);
    const moduloElectron = require('electron');
    const caminhoElectron = typeof moduloElectron === 'string'
        ? moduloElectron
        : path.join(projeto, 'node_modules', 'electron', 'dist', 'electron.exe');

    electron = spawn(caminhoElectron, ['.', `--user-data-dir=${userDataDir}`, `--remote-debugging-port=${porta}`], {
        cwd: projeto,
        env: {
            ...process.env,
            ELECTRON_ENABLE_LOGGING: '1',
            EQ_TEST_DIALOGOS: filaArquivo,
            EQ_TEST_NO_RELAUNCH: '1',
            EQ_GOOGLE_DRIVE_DIR: driveDir
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let saida = '';
    electron.stdout.on('data', p => { saida += p.toString(); });
    electron.stderr.on('data', p => { saida += p.toString(); });

    let alvo = null;
    const limite = Date.now() + 20000;
    while (Date.now() < limite) {
        try {
            const lista = await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json();
            alvo = lista.find(item => item.type === 'page' && /index\.html/i.test(item.url));
            if (alvo) break;
        } catch (erro) {}
        await dormir(200);
    }
    assert.ok(alvo, 'App não abriu.\\n' + saida.slice(-1500));

    ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = () => reject(new Error('Falha no WebSocket.'));
    });
    ws.onmessage = evento => {
        const mensagem = JSON.parse(evento.data);
        if (mensagem.id && cdpState.pendentes.has(mensagem.id)) {
            const p = cdpState.pendentes.get(mensagem.id);
            cdpState.pendentes.delete(mensagem.id);
            if (mensagem.error) p.reject(new Error(mensagem.error.message));
            else p.resolve(mensagem.result || {});
            return;
        }
        if (mensagem.method === 'Page.javascriptDialogOpening') {
            const params = mensagem.params;
            const promptText = params.type === 'prompt' ? 'Caderno UI Renomeado' : undefined;
            ws.send(JSON.stringify({
                id: ++cdpState.proximoId,
                method: 'Page.handleJavaScriptDialog',
                params: { accept: true, ...(promptText ? { promptText } : {}) }
            }));
        }
    };

    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await aguardar('document.querySelector(\"#statTotal\")?.textContent.trim() !== \"0\"', 'painel');

    // Abre a aba do sistema e a subaba de transferência.
    await clicar('[data-view=\"admin\"]');
    await aguardar('!document.querySelector(\"#adminPortao\").hidden', 'portão admin');
    await avaliar('document.querySelector(\"#adminSenhaNova\") && (document.querySelector(\"#adminSenhaNova\").value = \"teste123\"); document.querySelector(\"#adminSenhaConfirma\").value = \"teste123\";');
    await clicar('#btnAdminCriarSenha');
    await aguardar('!document.querySelector(\"#adminConteudo\").hidden', 'conteúdo admin');
    await clicar('[data-admin-aba=\"sistema\"]');
    await dormir(300);
    await clicar('[data-admin-subaba=\"transferir\"]');

    // Exportar banco.
    definirFila([], [caminhoExportado]);
    await clicar('#btnExportarBanco');
    await aguardar('document.querySelector(\"#adminBancoMensagem\")?.innerText.includes(\"exportado\")', 'exportar banco');
    ok(fs.existsSync(caminhoExportado), 'Arquivo do banco exportado existe.');

    // Importar banco.
    definirFila([caminhoExportado], []);
    await clicar('#btnImportarBanco');
    await aguardar('document.querySelector("#adminBancoMensagem")?.innerText.includes("importado")', "importar banco", 15000);
    ok(true, 'Fluxo de importação executado.');

    // Restaurar backup de arquivo.
    await clicar('[data-admin-subaba=\"backups\"]');
    await dormir(200);
    definirFila([caminhoExportado], []);
    await clicar('#btnRestaurarBackupArquivo');
    await aguardar('document.querySelector(\"#adminBackupMensagem\")?.innerText.includes(\"restaurado\") || document.querySelector(\"#adminBackupMensagem\")?.innerText.includes(\"Restauração\")', 'restaurar backup de arquivo', 15000);
    ok(true, 'Fluxo de restauração por arquivo executado.');

    // Sincronizar com Google Drive.
    definirFila([], []);
    await clicar('#btnSincronizarGoogleDrive');
    await aguardar('document.querySelector(\"#adminBackupMensagem\")?.innerText.includes(\"sincronizado\")', 'sincronizar google drive', 15000);
    const arquivosDrive = fs.readdirSync(path.join(driveDir, 'EstudoQuest-Backups'));
    ok(arquivosDrive.some(nome => nome.endsWith('.db')), 'Backup sincronizado no Google Drive.');

    ok(true, 'Diálogos nativos de exportação, importação, restauração e Google Drive validados.');
    console.log('OK: fluxos de diálogo validados.');
}

principal()
    .catch(erro => {
        console.error('FALHA:', erro.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        try { if (ws) ws.close(); } catch (erro) {}
        if (electron && electron.pid) {
            try {
                if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(electron.pid), '/T', '/F'], { stdio: 'ignore' });
                else electron.kill('SIGTERM');
            } catch (erro) {
                try { electron.kill(); } catch (e) {}
            }
        }
        await dormir(300);
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (erro) {}
        try { fs.rmSync(driveDir, { recursive: true, force: true }); } catch (erro) {}
        try { fs.unlinkSync(filaArquivo); } catch (erro) {}
    });
