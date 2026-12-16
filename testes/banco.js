const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const db = require('../database/database');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_banco_'));
let verificacoes = 0;

function ok(condicao, mensagem) {
    assert.ok(condicao, mensagem);
    verificacoes++;
}

function alternativas() {
    return [
        { letra: 'A', texto: 'Alternativa correta' },
        { letra: 'B', texto: 'Alternativa errada' },
        { letra: 'C', texto: 'Outra errada' },
        { letra: 'D', texto: 'Mais uma errada' }
    ];
}

function cadastrar(disciplina, assunto, enunciado, extras = {}) {
    const resultado = db.cadastrarQuestao({
        disciplina,
        assunto,
        enunciado,
        tipo: 'multipla_escolha',
        gabarito: 'A',
        ...extras
    });
    return resultado.id ?? resultado.lastInsertRowid ?? resultado;
}

function encerrar() {
    try { db.encerrarBanco(); } catch (erro) {}
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (erro) {}
}

try {
    db.initializeDatabase(tempDir);

    // Deduplicação exata.
    const dupA = cadastrar('História', 'República', 'Enunciado duplicado para teste de remoção.', { alternativas: alternativas() });
    const dupB = cadastrar('História', 'República', 'Enunciado duplicado para teste de remoção.', { alternativas: alternativas() });
    ok(dupA !== dupB, 'As duas questões duplicadas devem ter IDs diferentes.');
    ok(db.encontrarDuplicadas().length === 1, 'Deve detectar um grupo duplicado.');
    const dedup = db.deduplicarQuestoes();
    ok(dedup.removidas === 1, 'Deve remover uma questão duplicada.');
    ok(db.encontrarDuplicadas().length === 0, 'Não deve restar duplicada exata.');

    // Questões base.
    const q1 = cadastrar('Direito Constitucional', 'Direitos fundamentais', 'Sobre os direitos fundamentais, assinale a alternativa correta.', { alternativas: alternativas() });
    const q2 = cadastrar('Português', 'Crase', 'Assinale a alternativa em que o uso da crase está correto.', { alternativas: alternativas() });
    const q3 = cadastrar('Raciocínio Lógico', 'Proposições', 'Qual é a negação lógica da proposição composta apresentada?', { alternativas: alternativas() });

    const leves = db.listarQuestoesLeves();
    ok(leves.length >= 3, 'A listagem leve deve trazer as questões.');
    ok(!('alternativas' in leves[0]), 'A listagem leve não deve carregar alternativas.');
    const completas = db.obterQuestoesPorIds([q1]);
    ok(completas.length === 1 && completas[0].alternativas.length === 4, 'A busca por IDs deve trazer alternativas.');

    // Fila de qualidade.
    const semGabarito = cadastrar('Matemática', 'Porcentagem', 'Questão sem gabarito para a fila de revisão.', {
        gabarito: null, status: 'sem_gabarito', alternativas: alternativas()
    });
    const semAlternativas = cadastrar('Geografia', 'Clima', 'Questão de múltipla escolha sem alternativas.', {
        alternativas: []
    });
    const revisar = cadastrar('Física', 'Cinemática', 'Questão marcada para revisão na importação.', {
        status: 'revisar', alternativas: alternativas()
    });
    cadastrar('Biologia', 'Célula', 'Mesmo enunciado com gabarito diferente para teste.', { gabarito: 'A', alternativas: alternativas() });
    cadastrar('Biologia', 'Célula', 'Mesmo enunciado com gabarito diferente para teste.', { gabarito: 'B', alternativas: alternativas() });

    const qualidade = db.listarProblemasQualidade();
    ok(qualidade.contagens.semGabarito >= 1, 'A fila deve contar questão sem gabarito.');
    ok(qualidade.contagens.semAlternativas >= 1, 'A fila deve contar questão sem alternativas.');
    ok(qualidade.contagens.paraRevisar >= 1, 'A fila deve contar questão para revisar.');
    ok(qualidade.semGabarito.some(q => q.id === semGabarito), 'A questão sem gabarito deve aparecer na lista.');
    ok(qualidade.semAlternativas.some(q => q.id === semAlternativas), 'A questão sem alternativas deve aparecer na lista.');
    ok(qualidade.paraRevisar.some(q => q.id === revisar), 'A questão em revisão deve aparecer na lista.');
    ok(qualidade.duplicadasAproximadas.length >= 1, 'Deve detectar possível duplicada aproximada.');

    // Cadernos completos.
    const caderno = db.criarCaderno('Caderno Teste');
    const cadernoId = caderno.id;
    ok(Boolean(cadernoId), 'Deve criar caderno.');
    db.adicionarQuestoesCaderno(cadernoId, [q1, q2]);
    let detalhes = db.listarQuestoesCadernoDetalhes(cadernoId);
    ok(detalhes.total === 2 && detalhes.questoes.length === 2, 'O caderno deve listar duas questões.');
    db.renomearCaderno(cadernoId, 'Caderno Renomeado');
    ok(db.listarCadernos().some(c => c.id === cadernoId && c.nome === 'Caderno Renomeado'), 'Deve renomear o caderno.');
    db.removerQuestaoCaderno(cadernoId, q2);
    detalhes = db.listarQuestoesCadernoDetalhes(cadernoId);
    ok(detalhes.total === 1 && detalhes.questoes[0].id === q1, 'Deve remover questão do caderno.');

    // Sessão de estudo em ordem original, resposta e finalização.
    const sessao = db.iniciarSessao({
        tipo: 'estudo', modo: 'todas', quantidade: 1,
        questaoIds: [q1, q2], ordem: 'original'
    });
    ok(sessao.questoes.length === 1 && sessao.questoes[0].id === q1, 'A ordem original deve escolher a primeira questão.');
    ok(Array.isArray(sessao.questoes[0].alternativas) && sessao.questoes[0].alternativas.length === 4, 'A sessão deve receber alternativas.');
    const resposta = db.responderSessao({
        sessaoId: sessao.sessaoId,
        questaoId: sessao.questoes[0].id,
        resposta: sessao.questoes[0].alternativas[0].letra
    });
    ok(resposta.correta === true, 'A resposta correta deve ser aceita.');
    db.finalizarSessao({ sessaoId: sessao.sessaoId, duracaoSegundos: 90 });

    // Relatório semanal.
    const relatorio = db.obterRelatorioSemanal();
    ok(relatorio.totalRespondidas >= 1, 'O relatório deve contar respostas da semana.');
    ok(relatorio.acertos >= 1, 'O relatório deve contar acertos.');
    ok(relatorio.tempoSegundos >= 90, 'O relatório deve somar o tempo de estudo.');
    ok(relatorio.porDisciplina.length >= 1, 'O relatório deve agrupar por disciplina.');

    // Histórico de simulado.
    const simulado = db.iniciarSessao({ tipo: 'simulado', modo: 'todas', quantidade: 1 });
    const primeira = simulado.questoes[0];
    const respostaSimulado = primeira.tipo === 'certo_errado'
        ? (primeira.gabarito || 'Certo')
        : (primeira.alternativas[0]?.letra || 'A');
    db.responderSessao({
        sessaoId: simulado.sessaoId,
        questaoId: primeira.id,
        resposta: respostaSimulado
    });
    db.finalizarSessao({ sessaoId: simulado.sessaoId, duracaoSegundos: 60 });
    const historico = db.listarHistoricoSimulados();
    ok(historico.length >= 1, 'O histórico deve listar o simulado finalizado.');
    ok(historico[0].acertos >= 1 && historico[0].aproveitamento === 100, 'O histórico deve calcular o aproveitamento.');

    // Flashcards com data local para a revisão diária.
    db.responderFlashcard('teste-fc-1', true);
    const revisoes = db.listarRevisoesFlashcards();
    const revisao = revisoes.find(item => item.flashcard_id === 'teste-fc-1');
    ok(Boolean(revisao), 'O flashcard respondido deve aparecer nas revisões.');
    ok(typeof revisao.ultima_revisao_local === 'string' && revisao.ultima_revisao_local.length === 10, 'A revisão deve trazer a data local.');

    // Sugestão de página sem depender de acentos.
    db.cadastrarMaterial({
        titulo: 'Material Teste',
        tipo: 'pdf',
        disciplina: 'Filosofia',
        paginas: [{ numero: 1, texto: 'A ÉTICA e a moral na filosofia antiga orientam a conduta humana.' }]
    });
    const qFilosofia = cadastrar('Filosofia', 'Ética', 'A ética e a moral na filosofia antiga orientam a conduta humana?', {
        alternativas: alternativas()
    });
    const sugestoes = db.sugerirPaginaMaterial(qFilosofia);
    ok(sugestoes.length >= 1 && sugestoes[0].pagina === 1, 'A sugestão de página deve encontrar texto com acentos e maiúsculas.');

    // Exclusão do caderno.
    db.excluirCaderno(cadernoId);
    ok(!db.listarCadernos().some(c => c.id === cadernoId), 'Deve excluir o caderno.');

    // Reparo mantém o banco íntegro.
    const reparo = db.repararBanco();
    ok(reparo.ftsReconstruido === true, 'O reparo deve reconstruído o índice.');

    console.log(`OK: ${verificacoes} verificações do banco passaram.`);
    encerrar();
} catch (erro) {
    console.error('FALHA:', erro);
    encerrar();
    process.exit(1);
}
