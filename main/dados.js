// Handlers de editais, flashcards, cadernos, plano, raio-X, relatório, app e links.
const { app, ipcMain, shell } = require('electron');
const banco = require('../database/banco_cliente');
const editais = banco.editais;
const {
    listarRevisoesFlashcards,
    responderFlashcard,
    listarCadernos,
    criarCaderno,
    excluirCaderno,
    renomearCaderno,
    removerQuestaoCaderno,
    adicionarQuestoesCaderno,
    listarQuestoesCaderno,
    listarQuestoesCadernoDetalhes,
    obterRelatorioSemanal,
    listarHistoricoSimulados,
    listarProvasSimulado,
    obterPlanoEstudo,
    salvarPlanoEstudo,
    obterRaioX,
    avaliarRevisaoQuestao,
    listarFlashcardsUsuario,
    salvarFlashcardUsuario,
    excluirFlashcardUsuario
} = banco;
const validacao = require('./validacao');
const {
    verificarAtualizacaoApp,
    baixarAtualizacaoApp,
    instalarAtualizacaoApp,
    mensagemErroAtualizacao
} = require('./atualizacao');

function validarSlug(slug) {
    return validacao.texto(slug, { mensagem: 'Edital inválido.', obrigatorio: true });
}

function registrarIpc() {
    ipcMain.handle('flashcards:revisoes', () => listarRevisoesFlashcards());
    ipcMain.handle('flashcards:responder', (event, dados) => {
        validacao.objeto(dados, 'Flashcard inválido.');
        validacao.texto(dados.id, { mensagem: 'Flashcard inválido.', obrigatorio: true });
        return responderFlashcard(dados.id, Boolean(dados.acertou));
    });

    ipcMain.handle('cadernos:listar', () => listarCadernos());
    ipcMain.handle('cadernos:criar', (event, nome) => {
        validacao.texto(nome, { mensagem: 'Informe um nome para o caderno.', obrigatorio: true });
        return criarCaderno(nome);
    });
    ipcMain.handle('cadernos:excluir', (event, id) => {
        return excluirCaderno(validacao.inteiro(id, 'Caderno inválido.'));
    });
    ipcMain.handle('cadernos:renomear', (event, dados) => {
        validacao.objeto(dados, 'Dados do caderno inválidos.');
        validacao.inteiro(dados.id, 'Caderno inválido.');
        validacao.texto(dados.nome, { mensagem: 'Informe um nome para o caderno.', obrigatorio: true });
        return renomearCaderno(dados.id, dados.nome);
    });
    ipcMain.handle('cadernos:remover', (event, dados) => {
        validacao.objeto(dados, 'Dados do caderno inválidos.');
        validacao.inteiro(dados.id, 'Caderno inválido.');
        validacao.inteiro(dados.questaoId, 'Questão inválida.');
        return removerQuestaoCaderno(dados.id, dados.questaoId);
    });
    ipcMain.handle('cadernos:adicionar', (event, dados) => {
        validacao.objeto(dados, 'Dados do caderno inválidos.');
        validacao.inteiro(dados.id, 'Caderno inválido.');
        return adicionarQuestoesCaderno(dados.id, dados.questaoIds);
    });
    ipcMain.handle('cadernos:questoes', (event, id) => {
        return listarQuestoesCaderno(validacao.inteiro(id, 'Caderno inválido.'));
    });
    ipcMain.handle('cadernos:detalhes', (event, id) => {
        return listarQuestoesCadernoDetalhes(validacao.inteiro(id, 'Caderno inválido.'));
    });

    ipcMain.handle('relatorio:semanal', () => obterRelatorioSemanal());
    ipcMain.handle('simulados:historico', () => listarHistoricoSimulados());
    ipcMain.handle('simulados:provas', () => listarProvasSimulado());

    ipcMain.handle('plano:obter', () => obterPlanoEstudo());
    ipcMain.handle('plano:salvar', (event, dados) => {
        return salvarPlanoEstudo(
            validacao.objetoOpcional(dados, 'Dados do plano inválidos.')
        );
    });
    ipcMain.handle('raiox:obter', (event, filtros) => {
        return obterRaioX(
            validacao.objetoOpcional(filtros, 'Filtros inválidos.')
        );
    });
    ipcMain.handle('revisoes:avaliar', (event, dados) => {
        validacao.objeto(dados, 'Dados da revisão inválidos.');
        validacao.inteiro(dados.questaoId, 'Questão inválida.');
        validacao.texto(dados.nota, { mensagem: 'Nota de revisão inválida.', obrigatorio: true });
        return avaliarRevisaoQuestao(dados.questaoId, dados.nota);
    });

    ipcMain.handle('flashcards:usuario-listar', () => listarFlashcardsUsuario());
    ipcMain.handle('flashcards:usuario-salvar', (event, dados) => {
        const flashcard = validacao.objetoOpcional(dados, 'Flashcard inválido.');
        validacao.texto(flashcard.frente, { mensagem: 'Preencha a frente e o verso do flashcard.', obrigatorio: true });
        validacao.texto(flashcard.verso, { mensagem: 'Preencha a frente e o verso do flashcard.', obrigatorio: true });
        if (flashcard.area !== undefined && flashcard.area !== null) {
            validacao.texto(flashcard.area, { mensagem: 'Flashcard inválido.' });
        }
        if (flashcard.topico !== undefined && flashcard.topico !== null) {
            validacao.texto(flashcard.topico, { mensagem: 'Flashcard inválido.' });
        }
        return salvarFlashcardUsuario(flashcard);
    });
    ipcMain.handle('flashcards:usuario-excluir', (event, id) => {
        return excluirFlashcardUsuario(validacao.inteiro(id, 'Flashcard inválido.'));
    });

    ipcMain.handle('editais:listar', () => editais.listarEditais());
    ipcMain.handle('editais:atualizar', () => editais.atualizarEditais());
    ipcMain.handle('editais:detalhes', (event, slug) => {
        return editais.obterDetalheEdital(validarSlug(slug), false);
    });
    ipcMain.handle('editais:verticalizado', (event, slug) => editais.obterVerticalizado(validarSlug(slug)));
    ipcMain.handle('editais:extrair-verticalizado', (event, slug) => editais.extrairVerticalizado(validarSlug(slug)));
    ipcMain.handle('editais:importar-texto', (event, slug, texto) => {
        validacao.texto(texto, { mensagem: 'Texto inválido.' });
        return editais.importarVerticalizadoTexto(validarSlug(slug), texto);
    });
    ipcMain.handle('editais:marcar-topico', (event, dados) => {
        validacao.objeto(dados, 'Dados do tópico inválidos.');
        validacao.inteiro(dados.id, 'Tópico inválido.');
        return editais.marcarTopico(dados.id, Boolean(dados.estudado));
    });
    ipcMain.handle('editais:adicionar-topico', (event, dados) => {
        validacao.objeto(dados, 'Dados do tópico inválidos.');
        validarSlug(dados.slug);
        validacao.texto(dados.disciplina, { mensagem: 'Informe a disciplina.', obrigatorio: true });
        validacao.texto(dados.topico, { mensagem: 'Informe o tópico.', obrigatorio: true });
        return editais.adicionarTopico(dados);
    });
    ipcMain.handle('editais:excluir-topico', (event, id) => {
        return editais.excluirTopico(validacao.inteiro(id, 'Tópico inválido.'));
    });
    ipcMain.handle('editais:limpar-verticalizado', (event, slug) => editais.limparVerticalizado(validarSlug(slug)));

    ipcMain.handle('app:info', () => ({
        nome: app.getName(),
        versao: app.getVersion()
    }));
    ipcMain.handle('app:verificar-atualizacao', async () => {
        try {
            return await verificarAtualizacaoApp();
        } catch (erro) {
            return {
                ok: false,
                versaoAtual: app.getVersion(),
                motivo: mensagemErroAtualizacao(erro)
            };
        }
    });
    ipcMain.handle('app:baixar-atualizacao', () => baixarAtualizacaoApp());
    ipcMain.handle('app:instalar-atualizacao', () => instalarAtualizacaoApp());
    ipcMain.handle('arquivo:abrir-externo', async (event, url) => {
        if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
            throw new Error('Link inválido.');
        }
        await shell.openExternal(url);
        return true;
    });

}

module.exports = { registrarIpc };
