// Worker thread que abre o SQLite (acervo.db + usuario.db) e executa as
// consultas fora do processo principal do Electron.
// Recebe { id, modulo, funcao, args } e responde { id, ok, valor | erro }.

const { parentPort } = require('worker_threads');
const banco = require('./database');
const editais = require('./editais');

const modulos = { banco, editais };

parentPort.on('message', async (mensagem) => {
    const { id, modulo, funcao, args } = mensagem || {};

    try {
        const alvo = modulos[modulo];

        if (!alvo || typeof alvo[funcao] !== 'function') {
            throw new Error(`Função do banco não encontrada: ${modulo}.${funcao}`);
        }

        const valor = await alvo[funcao](...(Array.isArray(args) ? args : []));
        parentPort.postMessage({ id, ok: true, valor });
    } catch (erro) {
        parentPort.postMessage({
            id,
            ok: false,
            erro: {
                message: erro && erro.message ? erro.message : String(erro),
                stack: erro && erro.stack ? erro.stack : ''
            }
        });
    }
});
