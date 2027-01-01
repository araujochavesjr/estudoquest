const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const projeto = path.resolve(__dirname, '..');
const exe = path.join(projeto, 'dist', 'win-unpacked', 'EstudoQuest.exe');
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_pkg_'));
const porta = 9343;
let filho = null;
let ws = null;

const dormir = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
    assert.ok(fs.existsSync(exe), 'Executável empacotado não encontrado. Rode npm run dist antes.');
    filho = spawn(exe, [`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${porta}`], {
        cwd: projeto, stdio: ['ignore', 'pipe', 'pipe']
    });
    let saida = '';
    filho.stdout.on('data', parte => { saida += parte.toString(); });
    filho.stderr.on('data', parte => { saida += parte.toString(); });

    let alvo = null;
    const limite = Date.now() + 25000;
    while (Date.now() < limite) {
        try {
            const lista = await (await fetch(`http://127.0.0.1:${porta}/json/list`)).json();
            alvo = lista.find(item => item.type === 'page' && /index\.html/i.test(item.url));
            if (alvo) break;
        } catch (erro) {}
        await dormir(250);
    }
    assert.ok(alvo, 'App empacotado não abriu a janela.\n' + saida.slice(-1500));

    ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = () => reject(new Error('Falha no WebSocket do app empacotado.'));
    });

    let proximoId = 0;
    const pendentes = new Map();
    ws.onmessage = evento => {
        const mensagem = JSON.parse(evento.data);
        if (mensagem.id && pendentes.has(mensagem.id)) {
            const p = pendentes.get(mensagem.id);
            pendentes.delete(mensagem.id);
            if (mensagem.error) p.reject(new Error(mensagem.error.message));
            else p.resolve(mensagem.result || {});
        }
    };
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
        const id = ++proximoId;
        pendentes.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
    });
    const avaliar = async expressao => {
        const r = await cdp('Runtime.evaluate', { expression: expressao, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result?.value;
    };

    let pronto = false;
    while (Date.now() < limite) {
        try {
            pronto = await avaliar('Boolean(document.querySelector("#statTotal") && window.bancoQuestoes)');
            if (pronto) break;
        } catch (erro) {}
        await dormir(200);
    }
    assert.ok(pronto, 'A interface do app empacotado não carregou.\n' + saida.slice(-1500));

    const info = await avaliar('window.bancoQuestoes.infoApp()');
    assert.strictEqual(info.versao, '1.0.0-beta.4', 'Versão do app empacotado deve ser 1.0.0-beta.4.');
    const banco = path.join(userDataDir, 'database', 'acervo.db');
    const bancoUsuario = path.join(userDataDir, 'database', 'usuario.db');
    assert.ok(fs.existsSync(banco), 'O app empacotado deve criar o banco na pasta temporária.');
    assert.ok(fs.existsSync(bancoUsuario), 'O app empacotado deve criar o banco do usuário na pasta temporária.');
    const total = await avaliar('window.bancoQuestoes.listarLeves().then(q => q.length)');
    assert.strictEqual(total, 0, 'Banco temporário novo deve iniciar vazio.');
    const js = await avaliar('typeof window.bancoQuestoes.painelEstudo');
    assert.strictEqual(js, 'function');

    console.log('OK: app empacotado iniciou, carregou a interface e criou o banco vazio. Versão', info.versao);
})().catch(erro => {
    console.error('FALHA:', erro.message);
    process.exitCode = 1;
}).finally(async () => {
    try { if (ws) ws.close(); } catch (erro) {}
    if (filho && filho.pid) {
        try {
            if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(filho.pid), '/T', '/F'], { stdio: 'ignore' });
            else filho.kill('SIGTERM');
        } catch (erro) {
            try { filho.kill(); } catch (e) {}
        }
    }
    await dormir(300);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (erro) {}
});
