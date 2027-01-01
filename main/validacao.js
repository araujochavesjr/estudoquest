// Validações de entrada usadas pelos handlers IPC.
// Cada função devolve o valor recebido ou lança um erro com mensagem amigável.
const path = require('path');

function objeto(valor, mensagem = 'Dados inválidos.') {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
        throw new Error(mensagem);
    }
    return valor;
}

// Aceita objeto ou ausência de valor (vira objeto vazio).
function objetoOpcional(valor, mensagem = 'Dados inválidos.') {
    if (valor === undefined || valor === null) return {};
    return objeto(valor, mensagem);
}

function inteiro(valor, mensagem = 'Valor inválido.') {
    if (!Number.isInteger(valor)) {
        throw new Error(mensagem);
    }
    return valor;
}

function texto(valor, opcoes = {}) {
    const { mensagem = 'Texto inválido.', obrigatorio = false } = opcoes;
    if (typeof valor !== 'string' || (obrigatorio && !valor.trim())) {
        throw new Error(mensagem);
    }
    return valor;
}

function listaInteiros(valor, opcoes = {}) {
    const { mensagem = 'Lista inválida.', max = 1000 } = opcoes;
    if (!Array.isArray(valor)) {
        throw new Error(mensagem);
    }
    return valor.filter(Number.isInteger).slice(0, Math.max(0, max));
}

// Nome simples de arquivo (sem pastas, sem "..") com extensão opcional.
function nomeArquivo(valor, opcoes = {}) {
    const { mensagem = 'Arquivo inválido.', extensoes = null } = opcoes;
    if (typeof valor !== 'string') {
        throw new Error(mensagem);
    }
    const nome = valor.trim();
    if (
        !nome ||
        nome !== valor ||
        /[\\/\0]/.test(nome) ||
        nome === '.' ||
        nome === '..' ||
        nome !== path.basename(nome)
    ) {
        throw new Error(mensagem);
    }
    if (extensoes && !extensoes.includes(path.extname(nome).toLowerCase())) {
        throw new Error(mensagem);
    }
    return nome;
}

module.exports = {
    objeto,
    objetoOpcional,
    inteiro,
    texto,
    listaInteiros,
    nomeArquivo
};
