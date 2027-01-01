// Backups locais, snapshots, sincronização com Google Drive e handlers de backup.
const { app, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const {
    criarBackup,
    criarBackupUsuario,
    restaurarBancoDeArquivo,
    encerrarBanco,
    initializeDatabase
} = require('../database/banco_cliente');
const validacao = require('./validacao');

// Confere se o caminho aponta para um arquivo .db com cabeçalho SQLite.
function validarArquivoBackup(caminho, opcoes = {}) {
    const {
        mensagem = 'Backup inválido.',
        mensagemFormato = 'O arquivo selecionado não é um banco SQLite válido.'
    } = opcoes;

    if (typeof caminho !== 'string' || !caminho.trim()) {
        throw new Error(mensagem);
    }

    const resolvido = path.resolve(caminho);

    if (path.extname(resolvido).toLowerCase() !== '.db') {
        throw new Error(mensagem);
    }

    let status;
    try {
        status = fs.statSync(resolvido);
    } catch (erro) {
        throw new Error(mensagem);
    }

    if (!status.isFile()) {
        throw new Error(mensagem);
    }

    let cabecalho = '';
    const descritor = fs.openSync(resolvido, 'r');
    try {
        const buffer = Buffer.alloc(16);
        const lidos = fs.readSync(descritor, buffer, 0, 16, 0);
        cabecalho = buffer.subarray(0, lidos).toString('utf8');
    } finally {
        fs.closeSync(descritor);
    }

    if (!cabecalho.startsWith('SQLite format 3')) {
        throw new Error(mensagemFormato);
    }

    return resolvido;
}

function podarBackups(pasta, limite = 7) {
    const arquivos = fs.readdirSync(pasta)
        .filter(arquivo => arquivo.endsWith('.db'))
        .sort();

    while (arquivos.length > limite) {
        fs.unlinkSync(path.join(pasta, arquivos.shift()));
    }
}

// Assinatura do estado atual do banco (tamanho e data de modificação).
// Serve para saber se o banco mudou desde o último backup.
function assinaturaBanco(userDataPath) {
    const pasta = path.join(userDataPath, 'database');
    return ['acervo.db', 'usuario.db'].map(nome => {
        try {
            const status = fs.statSync(path.join(pasta, nome));
            return `${nome}:${status.size}:${Math.trunc(status.mtimeMs)}`;
        } catch (erro) {
            return `${nome}:indisponivel`;
        }
    }).join('|');
}

function lerEstadoBackup(pasta) {
    const arquivo = path.join(pasta, '.backup-state.json');
    try {
        if (!fs.existsSync(arquivo)) return null;
        return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    } catch (erro) {
        return null;
    }
}

function salvarEstadoBackup(pasta, estado) {
    const arquivo = path.join(pasta, '.backup-state.json');
    try {
        fs.writeFileSync(arquivo, JSON.stringify(estado), 'utf8');
    } catch (erro) {}
}

async function criarBackupProtegido(sufixo) {
    const pasta = path.join(app.getPath('userData'), 'backups');
    fs.mkdirSync(pasta, { recursive: true });

    const agora = new Date();
    const dois = valor => String(valor).padStart(2, '0');
    const dia = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
    const hora = `${dois(agora.getHours())}${dois(agora.getMinutes())}${dois(agora.getSeconds())}`;
    const nome = `usuario-${dia}-${hora}-${sufixo}.db`;

    await criarBackupUsuario(path.join(pasta, nome));
    podarBackups(pasta);
    return nome;
}

// Copia o banco uma vez por dia e mantém os 7 backups mais recentes.
async function fazerBackupDiario() {
    try {
        const pasta = path.join(app.getPath('userData'), 'backups');
        fs.mkdirSync(pasta, { recursive: true });

        const agora = new Date();
        const nome = [
            'usuario',
            agora.getFullYear(),
            String(agora.getMonth() + 1).padStart(2, '0'),
            String(agora.getDate()).padStart(2, '0')
        ].join('-') + '.db';

        const destino = path.join(pasta, nome);
        const arquivoUsuario = path.join(
            app.getPath('userData'), 'database', 'usuario.db'
        );
        let assinatura = '';
        try {
            const status = fs.statSync(arquivoUsuario);
            assinatura = `${status.size}:${Math.trunc(status.mtimeMs)}`;
        } catch (erro) {}
        const estado = lerEstadoBackup(pasta);

        // Backup inteligente: se o banco não mudou desde o último backup,
        // não cria uma cópia nova.
        if (estado && estado.assinatura === assinatura && fs.existsSync(estado.arquivo)) {
            podarBackups(pasta);
            return;
        }

        if (!fs.existsSync(destino)) {
            await criarBackupUsuario(destino);
            salvarEstadoBackup(pasta, {
                assinatura,
                arquivo: destino,
                criadoEm: new Date().toISOString()
            });
        }

        podarBackups(pasta);
    } catch (erro) {
        console.error('Falha no backup diário:', erro);
    }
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


function registrarIpc() {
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
        const pasta = path.join(userDataPath, 'versoes');

        if (!fs.existsSync(pasta)) {
            fs.mkdirSync(pasta, { recursive: true });
        }

        const arquivoUsuario = path.join(
            userDataPath, 'database', 'usuario.db'
        );
        let assinatura = '';
        try {
            const status = fs.statSync(arquivoUsuario);
            assinatura = `${status.size}:${Math.trunc(status.mtimeMs)}`;
        } catch (erro) {}
        const estado = lerEstadoBackup(pasta);

        // Snapshot inteligente: se o banco não mudou, reutiliza o último snapshot.
        if (
            estado &&
            estado.assinatura === assinatura &&
            estado.arquivo &&
            fs.existsSync(estado.arquivo)
        ) {
            return { nome: path.basename(estado.arquivo), criado: false };
        }

        const nome = `snapshot-usuario-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
        const destino = path.join(pasta, nome);

        await criarBackupUsuario(destino);
        salvarEstadoBackup(pasta, {
            assinatura,
            arquivo: destino,
            criadoEm: new Date().toISOString()
        });

        const arquivos = fs.readdirSync(pasta)
            .filter(arquivo => arquivo.endsWith('.db'))
            .sort();
        while (arquivos.length > 7) {
            const antigo = arquivos.shift();
            try { fs.unlinkSync(path.join(pasta, antigo)); } catch (erro) {}
        }

        return { nome, criado: true };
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

        const caminho = validarArquivoBackup(resultado.filePaths[0]);

        const userDataPath = app.getPath('userData');

        await criarBackupProtegido('antes-restaurar');
        await encerrarBanco();

        try {
            await restaurarBancoDeArquivo(caminho, userDataPath);
        } finally {
            await initializeDatabase(userDataPath);
        }

        return { ok: true };
    });

    ipcMain.handle('banco:restaurar-snapshot', async (event, nome) => {
        const nomeValido = validacao.nomeArquivo(nome, {
            mensagem: 'Snapshot inválido.',
            extensoes: ['.db']
        });

        const userDataPath = app.getPath('userData');
        const pasta = path.join(userDataPath, 'versoes');
        const origem = path.resolve(pasta, nomeValido);

        if (path.dirname(origem) !== path.resolve(pasta)) {
            throw new Error('Snapshot inválido.');
        }

        if (!fs.existsSync(origem)) {
            throw new Error('Snapshot não encontrado.');
        }

        validarArquivoBackup(origem, { mensagem: 'Snapshot inválido.' });

        await encerrarBanco();

        try {
            await restaurarBancoDeArquivo(origem, userDataPath);
        } finally {
            await initializeDatabase(userDataPath);
        }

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

        await criarBackup(resultado.filePath);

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

        // Valida o arquivo selecionado antes de substituir o banco.
        const origem = validarArquivoBackup(resultado.filePaths[0], {
            mensagem: 'O arquivo selecionado não é um banco SQLite válido.'
        });

        await criarBackupProtegido('antes-importar');

        try {
            await encerrarBanco();
        } catch (erro) {}

        try {
            await restaurarBancoDeArquivo(origem, app.getPath('userData'));
        } catch (erro) {
            await initializeDatabase(app.getPath('userData'));
            throw erro;
        }

        if (process.env.EQ_TEST_NO_RELAUNCH === '1') {
            await initializeDatabase(app.getPath('userData'));
            return true;
        }

        app.relaunch();
        app.quit();

        return true;
    });

    ipcMain.handle('backup:restaurar', async (event, caminho) => {
        const origem = validarArquivoBackup(caminho);

        const userDataPath = app.getPath('userData');

        await criarBackupProtegido('antes-restaurar');
        await encerrarBanco();

        try {
            await restaurarBancoDeArquivo(origem, userDataPath);
        } finally {
            await initializeDatabase(userDataPath);
        }

        return true;
    });

}

module.exports = {
    validarArquivoBackup,
    podarBackups,
    criarBackupProtegido,
    fazerBackupDiario,
    sincronizarGoogleDrive,
    registrarIpc
};
