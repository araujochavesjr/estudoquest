const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const db = require('../database/database');
const projeto = path.resolve(__dirname, '..');
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_dlg_'));
const driveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_drive_'));
const exportsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_exports_'));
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
async function preencher(seletor, valor) {
    await avaliar(`(() => {
        const n = document.querySelector(${JSON.stringify(seletor)});
        if (!n) throw new Error('Campo ausente: ${seletor.replace(/'/g, "\\'")}');
        n.value = ${JSON.stringify(valor)};
        n.dispatchEvent(new Event('input', { bubbles: true }));
        n.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
}
async function aguardarArquivo(caminho, rotulo, tempo = 15000) {
    const limite = Date.now() + tempo;
    while (Date.now() < limite) {
        if (fs.existsSync(caminho) && fs.statSync(caminho).size > 0) return;
        await dormir(100);
    }
    throw new Error(`Arquivo não gerado: ${rotulo} (${caminho})`);
}
function lerCsv(caminho) {
    const conteudo = fs.readFileSync(caminho, 'utf8').replace(/^\uFEFF/, '');
    const linhas = conteudo.split(/\r?\n/);
    if (linhas.length && linhas[linhas.length - 1] === '') linhas.pop();
    return linhas.map(linha => {
        const campos = [];
        let atual = '';
        let dentro = false;
        for (let i = 0; i < linha.length; i++) {
            const c = linha[i];
            if (c === '"') {
                if (dentro && linha[i + 1] === '"') { atual += '"'; i++; }
                else dentro = !dentro;
            } else if (c === ';' && !dentro) {
                campos.push(atual);
                atual = '';
            } else {
                atual += c;
            }
        }
        campos.push(atual);
        return campos;
    });
}

async function principal() {
    db.initializeDatabase(userDataDir);
    const q = db.cadastrarQuestao({
        disciplina: 'Direito', assunto: 'Teste', enunciado: 'Questão de teste de diálogo.',
        tipo: 'multipla_escolha', gabarito: 'A',
        alternativas: [{ letra: 'A', texto: 'a' }, { letra: 'B', texto: 'b' }]
    });
    const sessao = db.iniciarSessao({ tipo: 'estudo', modo: 'todas', quantidade: 1, questaoIds: [q.id] });
    db.responderSessao({ sessaoId: sessao.sessaoId, questaoId: sessao.questoes[0].id, resposta: 'A' });
    db.finalizarSessao({ sessaoId: sessao.sessaoId, duracaoSegundos: 60 });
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

    // Exportações em PDF e para Anki.
    await clicar('[data-view=\"flashcards\"]');
    await aguardar('document.querySelector(\"#flashUsuarioFrente\")', 'tela de flashcards');
    await preencher('#flashUsuarioArea', 'Exportação');
    await preencher('#flashUsuarioTopico', 'CSV');
    await preencher('#flashUsuarioFrente', 'Qual é o "prazo"; em dias?');
    await preencher('#flashUsuarioVerso', '5 dias; regra "geral"');
    await preencher('#flashUsuarioCloze', '0');
    await clicar('#btnSalvarFlashUsuario');
    await aguardar('document.querySelector(\"#flashUsuarioLista\")?.innerText.includes(\"prazo\")', 'flashcard com aspas');
    await preencher('#flashUsuarioArea', 'Exportação');
    await preencher('#flashUsuarioTopico', 'Cloze');
    await preencher('#flashUsuarioFrente', 'A capital do Brasil é {{c1::Brasília}}.');
    await preencher('#flashUsuarioVerso', 'Brasília é a capital federal.');
    await preencher('#flashUsuarioCloze', '1');
    await clicar('#btnSalvarFlashUsuario');
    await aguardar('document.querySelector(\"#flashUsuarioLista\")?.innerText.includes(\"A capital do Brasil é [...].\")', 'flashcard cloze');

    const ankiPath = path.join(exportsDir, 'flashcards-anki.csv');
    definirFila([], [ankiPath]);
    await clicar('#btnExportarAnki');
    await aguardarArquivo(ankiPath, 'CSV do Anki');
    const csv = lerCsv(ankiPath);
    ok(csv.length > 50 && csv.every(campos => campos.length === 2), 'CSV do Anki tem duas colunas em todas as linhas.');
    ok(
        csv.some(campos => campos[0] === 'Qual é o "prazo"; em dias?' && campos[1] === '5 dias; regra "geral"'),
        'CSV do Anki preserva aspas e ponto e vírgula do flashcard próprio.'
    );
    ok(
        csv.some(campos => campos[0] === 'A capital do Brasil é {{c1::Brasília}}.' && campos[1] === 'Brasília é a capital federal.'),
        'CSV do Anki inclui o flashcard cloze próprio.'
    );
    const cartoesAnki = await avaliar('obterFlashcards().length');
    ok(csv.length === cartoesAnki + 1, 'CSV do Anki inclui todos os flashcards fixos e próprios.');

    await clicar('[data-view=\"plano\"]');
    await aguardar('document.querySelector(\"#planoResumo\")?.innerText.includes(\"Semana\")', 'plano de estudos');
    await preencher('#planoMetaSemanal', '120');
    await preencher('#planoDataProva', '2027-01-15');
    await clicar('#btnSalvarPlano');
    await aguardar('document.querySelector(\"#planoResumo\")?.innerText.includes(\"15/01/2027\")', 'plano salvo');
    const planoPath = path.join(exportsDir, 'plano.pdf');
    definirFila([], [planoPath]);
    await clicar('#btnExportarPlano');
    await aguardarArquivo(planoPath, 'PDF do plano');
    const planoPdf = fs.readFileSync(planoPath);
    ok(planoPdf.subarray(0, 5).toString() === '%PDF-' && planoPdf.length > 2000, 'PDF do plano foi gerado.');

    await clicar('[data-view=\"inicio\"]');
    await aguardar('document.querySelector(\"#relatorioSemanal\")?.innerText.includes(\"Questões respondidas\")', 'relatório semanal');
    const relatorioPath = path.join(exportsDir, 'relatorio-semanal.pdf');
    definirFila([], [relatorioPath]);
    await clicar('#btnExportarRelatorioSemanal');
    await aguardarArquivo(relatorioPath, 'PDF do relatório semanal');
    const relatorioPdf = fs.readFileSync(relatorioPath);
    ok(relatorioPdf.subarray(0, 5).toString() === '%PDF-' && relatorioPdf.length > 1000, 'PDF do relatório semanal foi gerado.');
    if (process.env.EQ_KEEP_EXPORTS) console.log('EXPORTS:', exportsDir);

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
        if (!process.env.EQ_KEEP_EXPORTS) {
            try { fs.rmSync(exportsDir, { recursive: true, force: true }); } catch (erro) {}
        }
        try { fs.unlinkSync(filaArquivo); } catch (erro) {}
    });
