// Senha da Administração, saúde do banco e padronização de disciplinas.
const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const {
    auditarBanco,
    repararBanco,
    encontrarDuplicadas,
    deduplicarQuestoes,
    listarProblemasQualidade,
    normalizarDisciplinasExistentes
} = require('../database/banco_cliente');
const { criarBackupProtegido } = require('./backup');

function arquivoSenhaAdmin() {
    return path.join(app.getPath('userData'), 'admin-senha.json');
}

function hashSenhaAdmin(senha, sal) {
    return crypto.scryptSync(String(senha), sal, 32).toString('hex');
}


function registrarIpc() {
    ipcMain.handle('admin:auditar-banco', () => auditarBanco());
    ipcMain.handle('admin:reparar-banco', async () => {
        const backup = await criarBackupProtegido('antes-reparo');
        return { ...(await repararBanco()), backup };
    });
    ipcMain.handle('admin:deduplicar', async () => {
        if ((await encontrarDuplicadas()).length === 0) {
            return { removidas: 0, grupos: 0, backup: null };
        }

        const backup = await criarBackupProtegido('antes-dedup');
        return { ...(await deduplicarQuestoes()), backup };
    });
    ipcMain.handle('admin:qualidade', () => listarProblemasQualidade());

    ipcMain.handle('admin:normalizar-disciplinas', () => {
        return normalizarDisciplinasExistentes();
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

}

module.exports = {
    hashSenhaAdmin,
    registrarIpc
};
