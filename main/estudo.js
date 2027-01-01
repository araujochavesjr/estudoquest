// Handlers de sessão de estudo, revisões e exportação da lista de erros.
const { app, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const {
    obterPainelEstudo,
    listarFiltrosEstudo,
    contarQuestoesEstudo,
    iniciarSessao,
    responderSessao,
    finalizarSessao,
    obterRevisaoSessao,
    listarRevisoesPendentes,
    listarQuestoesComErro
} = require('../database/banco_cliente');
const validacao = require('./validacao');

function formatarExportacaoErros(questoes) {
    const linhas = [
        'LISTA DE ERROS - EstudoQuest',
        `Gerada em ${new Date().toLocaleString('pt-BR')}`,
        `${questoes.length} questões com a última resposta errada`,
        ''
    ];

    for (const questao of questoes) {
        linhas.push('='.repeat(72));
        linhas.push(
            `[${questao.id}] ${questao.disciplina} - ${questao.assunto}`
        );

        const meta = [questao.banca, questao.ano, questao.secao]
            .filter(Boolean)
            .join(' · ');

        if (meta) linhas.push(meta);
        linhas.push('');
        linhas.push(String(questao.enunciado || '').trim());
        linhas.push('');

        if (questao.alternativas.length > 0) {
            for (const alternativa of questao.alternativas) {
                linhas.push(`${alternativa.letra}) ${alternativa.texto}`);
            }
        } else {
            linhas.push('Certo / Errado');
        }

        linhas.push('');
        linhas.push(
            `Gabarito: ${questao.gabarito}   `
            + `Sua última resposta: ${questao.ultima_resposta ?? '-'}   `
            + `Erros: ${questao.erros}`
        );

        if (questao.anotacao) {
            linhas.push('');
            linhas.push(`Anotação: ${questao.anotacao}`);
        }

        linhas.push('');
    }

    return linhas.join('\r\n');
}


function registrarIpc() {
    ipcMain.handle('estudo:painel', () => {
        return obterPainelEstudo();
    });

    ipcMain.handle('estudo:filtros', () => {
        return listarFiltrosEstudo();
    });

    ipcMain.handle('estudo:contar', (event, filtros) => {
        return contarQuestoesEstudo(filtros || {});
    });

    ipcMain.handle('estudo:iniciar', (event, dados) => {
        validacao.objeto(dados, 'Dados da sessão inválidos.');
        return iniciarSessao(dados);
    });

    ipcMain.handle('estudo:responder', (event, dados) => {
        validacao.objeto(dados, 'Resposta inválida.');
        return responderSessao(dados);
    });

    ipcMain.handle('estudo:finalizar', (event, dados) => {
        validacao.objeto(dados, 'Dados da sessão inválidos.');
        return finalizarSessao(dados);
    });

    ipcMain.handle('estudo:revisar-sessao', (event, sessaoId) => {
        return obterRevisaoSessao(validacao.inteiro(sessaoId, 'Sessão inválida.'));
    });

    ipcMain.handle('estudo:revisoes', (event, opcoes) => {
        return listarRevisoesPendentes(opcoes || {});
    });

    ipcMain.handle('estudo:diario-erros', () => {
        return listarQuestoesComErro(100);
    });

    ipcMain.handle('estudo:exportar-erros', async () => {
        const questoes = await listarQuestoesComErro();

        if (questoes.length === 0) {
            throw new Error('Nenhuma questão com erro para exportar.');
        }

        const resultado = await dialog.showSaveDialog({
            title: 'Exportar lista de erros',
            defaultPath: path.join(
                app.getPath('documents'),
                `erros-${new Date().toISOString().slice(0, 10)}.txt`
            ),
            filters: [{ name: 'Texto', extensions: ['txt'] }]
        });

        if (resultado.canceled || !resultado.filePath) {
            return { cancelado: true };
        }

        fs.writeFileSync(
            resultado.filePath,
            formatarExportacaoErros(questoes),
            'utf8'
        );

        return {
            caminho: resultado.filePath,
            total: questoes.length
        };
    });

}

module.exports = {
    formatarExportacaoErros,
    registrarIpc
};
