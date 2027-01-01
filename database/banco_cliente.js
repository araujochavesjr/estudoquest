// Cliente do banco para o processo principal do Electron.
// Cada função exportada aqui é assíncrona e roda na worker thread
// (database/banco_worker.js), para que nenhuma consulta trave a janela.
// O uso é o mesmo de database.js, com await.
// Arquivo gerado por tools/gerar_cliente_banco.js.

const path = require('path');
const { Worker } = require('worker_threads');

let worker = null;
let proximoId = 0;
const pendentes = new Map();

function rejeitarPendentes(erro) {
    for (const pendente of pendentes.values()) {
        pendente.reject(erro);
    }
    pendentes.clear();
}

function iniciarWorker() {
    if (worker) return worker;

    worker = new Worker(path.join(__dirname, 'banco_worker.js'));

    worker.on('message', (mensagem) => {
        const pendente = pendentes.get(mensagem.id);
        if (!pendente) return;
        pendentes.delete(mensagem.id);

        if (mensagem.ok) {
            pendente.resolve(mensagem.valor);
        } else {
            const erro = new Error(
                (mensagem.erro && mensagem.erro.message) || 'Erro no banco.'
            );
            if (mensagem.erro && mensagem.erro.stack) erro.stack = mensagem.erro.stack;
            pendente.reject(erro);
        }
    });

    worker.on('error', (erro) => {
        rejeitarPendentes(erro instanceof Error ? erro : new Error(String(erro)));
        worker = null;
    });

    worker.on('exit', (codigo) => {
        if (pendentes.size > 0) {
            rejeitarPendentes(new Error(
                `A thread do banco terminou (código ${codigo}).`
            ));
        }
        worker = null;
    });

    return worker;
}

function chamar(modulo, funcao, args) {
    const thread = iniciarWorker();

    return new Promise((resolve, reject) => {
        const id = ++proximoId;
        pendentes.set(id, { resolve, reject });
        thread.postMessage({ id, modulo, funcao, args });
    });
}

const FUNCOES_BANCO = [
    'initializeDatabase',
    'normalizarDisciplina',
    'listarQuestoes',
    'listarQuestoesLeves',
    'listarQuestoesBanco',
    'listarQuestoesDiscursivas',
    'listarIdsQuestoesBanco',
    'obterFiltrosBanco',
    'cadastrarQuestao',
    'verificarQuestaoExistente',
    'responderQuestao',
    'obterEstatisticas',
    'obterTempoMedioBanca',
    'normalizarDisciplinasExistentes',
    'buscarQuestoesTexto',
    'exportarQuestoesParaCSV',
    'obterTempoEstudo',
    'obterErrosPorTipo',
    'obterDificuldadeQuestoes',
    'listarQuestoesParaSemantica',
    'obterQuestoesPorIds',
    'atualizarTagsQuestao',
    'avaliarDificuldadeQuestao',
    'obterAtividadeDiaria',
    'classificarErro',
    'cadastrarProva',
    'cadastrarArquivoProva',
    'cadastrarTextoBase',
    'obterOuCriarTextoBase',
    'associarTextoBase',
    'importarProvaCompleta',
    'obterPainelEstudo',
    'contarRevisoesPendentesHoje',
    'listarFiltrosEstudo',
    'contarQuestoesEstudo',
    'iniciarSessao',
    'responderSessao',
    'finalizarSessao',
    'obterRevisaoSessao',
    'listarRevisoesPendentes',
    'atualizarQuestao',
    'excluirQuestao',
    'cadastrarMaterial',
    'listarMateriais',
    'obterMaterial',
    'obterPaginaMaterial',
    'buscarNoMaterial',
    'extrairQuestoesMaterial',
    'mapearDisciplinasMaterial',
    'atualizarMaterial',
    'excluirMaterial',
    'dividirBancoLegado',
    'restaurarBancoDeArquivo',
    'substituirPaginasMaterial',
    'salvarAnotacao',
    'listarQuestoesComErro',
    'alternarFavorito',
    'criarBackup',
    'criarBackupUsuario',
    'encerrarBanco',
    'checkpointBanco',
    'auditarBanco',
    'repararBanco',
    'listarProblemasQualidade',
    'encontrarDuplicadas',
    'deduplicarQuestoes',
    'listarRevisoesFlashcards',
    'responderFlashcard',
    'listarCadernos',
    'criarCaderno',
    'excluirCaderno',
    'renomearCaderno',
    'removerQuestaoCaderno',
    'adicionarQuestoesCaderno',
    'listarQuestoesCaderno',
    'listarQuestoesCadernoDetalhes',
    'obterRelatorioSemanal',
    'listarHistoricoSimulados',
    'sugerirPaginaMaterial',
    'obterPlanoEstudo',
    'salvarPlanoEstudo',
    'obterRaioX',
    'avaliarRevisaoQuestao',
    'listarProvasSimulado',
    'listarFlashcardsUsuario',
    'salvarFlashcardUsuario',
    'excluirFlashcardUsuario'
];

const FUNCOES_EDITAIS = [
    'inicializarEditais',
    'listarEditais',
    'atualizarEditais',
    'salvarSincronizacao',
    'obterDetalheEdital',
    'obterVerticalizado',
    'salvarVerticalizado',
    'importarVerticalizadoTexto',
    'marcarTopico',
    'adicionarTopico',
    'excluirTopico',
    'limparVerticalizado',
    'extrairVerticalizado',
    'parsearConteudoProgramatico',
    'escolherPdfConteudo'
];

const exportacoes = {};

for (const nome of FUNCOES_BANCO) {
    exportacoes[nome] = (...args) => chamar('banco', nome, args);
}

// Fecha o banco e encerra a thread (libera os arquivos para restauração).
// A próxima chamada cria uma thread nova.
exportacoes.encerrarBanco = async () => {
    if (!worker) return;
    const thread = worker;
    try {
        await chamar('banco', 'encerrarBanco', []);
    } finally {
        worker = null;
        try { await thread.terminate(); } catch (erro) {}
    }
};

exportacoes.editais = {};

for (const nome of FUNCOES_EDITAIS) {
    exportacoes.editais[nome] = (...args) => chamar('editais', nome, args);
}

module.exports = exportacoes;
