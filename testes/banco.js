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
    const simulado = db.iniciarSessao({ tipo: 'simulado', modo: 'todas', quantidade: 1, questaoIds: [q1] });
    const primeira = simulado.questoes[0];
    db.responderSessao({
        sessaoId: simulado.sessaoId,
        questaoId: primeira.id,
        resposta: 'A'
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

    // Fase 1: comentário, favoritos, filtros e caderno de erros automático.
    const qFase1 = cadastrar('Direito Administrativo', 'Licitações', 'Questão com comentário e metadados para filtros.', {
        alternativas: alternativas(),
        comentario: 'A alternativa A está correta porque a lei exige licitação.',
        banca: 'Banca Teste',
        ano: 2025,
        cargo: 'Analista Judiciário',
        orgao: 'Tribunal Teste'
    });
    db.avaliarDificuldadeQuestao(qFase1, 5);

    const completaFase1 = db.obterQuestoesPorIds([qFase1])[0];
    ok(completaFase1.comentario.includes('licitação'), 'O comentário da questão deve ser salvo e retornado.');
    ok(db.listarQuestoesLeves().find(q => q.id === qFase1).comentario.includes('licitação'), 'A listagem leve deve trazer o comentário.');

    let favorito = db.alternarFavorito(qFase1);
    ok(favorito.favorita === 1, 'Favoritar deve marcar a questão.');
    ok(db.listarQuestoesLeves().find(q => q.id === qFase1).favorita === 1, 'A listagem deve informar a questão favorita.');
    ok(db.contarQuestoesEstudo({ favoritas: true }) === 1, 'O filtro de favoritas deve contar apenas a favorita.');
    ok(db.contarQuestoesEstudo({ cargo: 'Analista Judiciário' }) === 1, 'O filtro de cargo deve funcionar.');
    ok(db.contarQuestoesEstudo({ orgao: 'Tribunal Teste' }) === 1, 'O filtro de órgão deve funcionar.');
    ok(db.contarQuestoesEstudo({ dificuldade: 'dificil' }) === 1, 'O filtro de dificuldade difícil deve funcionar.');
    ok(db.contarQuestoesEstudo({ dificuldade: 'facil' }) === 0, 'O filtro de dificuldade fácil deve excluir a questão difícil.');

    const sessaoFiltrada = db.iniciarSessao({
        tipo: 'estudo', modo: 'todas', quantidade: 5,
        cargo: 'Analista Judiciário', favoritas: true
    });
    ok(sessaoFiltrada.questoes.length === 1 && sessaoFiltrada.questoes[0].id === qFase1, 'A sessão deve aplicar os filtros de cargo e favoritas.');
    ok(sessaoFiltrada.questoes[0].comentario.includes('licitação'), 'A sessão deve trazer o comentário da questão.');
    ok(db.responderSessao({
        sessaoId: sessaoFiltrada.sessaoId,
        questaoId: qFase1,
        resposta: 'A'
    }).correta === true, 'A questão filtrada deve aceitar resposta.');
    db.finalizarSessao({ sessaoId: sessaoFiltrada.sessaoId, duracaoSegundos: 10 });

    const revisaoFase1 = db.listarRevisoesPendentes({ incluirFuturas: true }).find(r => r.id === qFase1);
    ok(
        revisaoFase1
        && revisaoFase1.cargo === 'Analista Judiciário'
        && revisaoFase1.instituicao === 'Tribunal Teste'
        && revisaoFase1.comentario.includes('licitação'),
        'A revisão deve trazer cargo, órgão e comentário para os filtros.'
    );

    const sessaoComentada = db.iniciarSessao({
        tipo: 'simulado', modo: 'todas', quantidade: 1, questaoIds: [qFase1]
    });
    db.responderSessao({ sessaoId: sessaoComentada.sessaoId, questaoId: qFase1, resposta: 'A' });
    const revisaoSessao = db.obterRevisaoSessao(sessaoComentada.sessaoId);
    ok(revisaoSessao[0]?.comentario?.includes('licitação'), 'A revisão do simulado deve trazer o comentário.');
    db.finalizarSessao({ sessaoId: sessaoComentada.sessaoId, duracaoSegundos: 10 });

    favorito = db.alternarFavorito(qFase1);
    ok(favorito.favorita === 0 && db.contarQuestoesEstudo({ favoritas: true }) === 0, 'Desfavoritar deve remover a questão do filtro.');

    const cadernoErros = db.listarCadernos().find(c => c.automatico === 1);
    ok(Boolean(cadernoErros), 'O caderno de erros automático deve existir.');
    const totalErrosAntes = cadernoErros.total;
    const qErro = cadastrar('Informática', 'Redes', 'Questão para o caderno de erros.', {
        alternativas: alternativas()
    });
    const sessaoErro = db.iniciarSessao({ tipo: 'estudo', modo: 'todas', quantidade: 1, questaoIds: [qErro] });
    ok(db.responderSessao({ sessaoId: sessaoErro.sessaoId, questaoId: qErro, resposta: 'B' }).correta === false, 'A resposta errada deve ser registrada.');
    db.finalizarSessao({ sessaoId: sessaoErro.sessaoId, duracaoSegundos: 10 });
    ok(db.listarQuestoesCaderno(cadernoErros.id).includes(qErro), 'Questão errada deve entrar no caderno de erros.');
    ok(db.listarCadernos().find(c => c.id === cadernoErros.id).total === totalErrosAntes + 1, 'O contador do caderno de erros deve acompanhar as erradas.');
    const detalhesErro = db.listarQuestoesCadernoDetalhes(cadernoErros.id);
    ok(detalhesErro.automatico === 1 && detalhesErro.questoes.some(q => q.id === qErro), 'Os detalhes do caderno de erros devem listar a questão.');

    let bloqueouExclusao = false;
    try { db.excluirCaderno(cadernoErros.id); } catch (erro) {
        bloqueouExclusao = /automático/.test(erro.message);
    }
    ok(bloqueouExclusao, 'O caderno de erros não pode ser excluído.');

    let bloqueouRenomear = false;
    try { db.renomearCaderno(cadernoErros.id, 'Outro nome'); } catch (erro) {
        bloqueouRenomear = /automático/.test(erro.message);
    }
    ok(bloqueouRenomear, 'O caderno de erros não pode ser renomeado.');

    const sessaoAcerto = db.iniciarSessao({ tipo: 'estudo', modo: 'todas', quantidade: 1, questaoIds: [qErro] });
    ok(db.responderSessao({ sessaoId: sessaoAcerto.sessaoId, questaoId: qErro, resposta: 'A' }).correta === true, 'Acertar a questão deve ser registrado.');
    db.finalizarSessao({ sessaoId: sessaoAcerto.sessaoId, duracaoSegundos: 10 });
    ok(!db.listarQuestoesCaderno(cadernoErros.id).includes(qErro), 'Questão acertada deve sair do caderno de erros.');

    // Fase 2: plano de estudos, Raio-X, revisão adaptativa, prova no simulado e penalidade C/E.
    const planoSalvo = db.salvarPlanoEstudo({
        metaSemanal: 80,
        dataProva: '2027-01-15',
        pesos: { 'Direito Administrativo': 3 }
    });
    ok(planoSalvo.metaSemanal === 80, 'O plano deve salvar a meta semanal.');
    ok(planoSalvo.dataProva === '2027-01-15', 'O plano deve salvar a data da prova.');
    const disciplinaPlano = planoSalvo.disciplinas.find(d => d.disciplina === 'Direito Administrativo');
    ok(disciplinaPlano && disciplinaPlano.peso === 3, 'O plano deve aplicar o peso da disciplina.');
    ok(planoSalvo.totalRespondidas >= 1 && Array.isArray(planoSalvo.disciplinas), 'O plano deve trazer progresso semanal.');
    const somaMetasPlano = planoSalvo.disciplinas.reduce((soma, d) => soma + d.metaSemanal, 0);
    ok(somaMetasPlano === planoSalvo.metaSemanal, 'A soma das metas por disciplina deve igualar a meta semanal.');

    const relatorioFase2 = db.obterRelatorioSemanal();
    ok(relatorioFase2.dias.length === 7, 'O relatório semanal deve trazer os 7 dias, inclusive os sem atividade.');
    ok(
        relatorioFase2.dias.filter(d => d.respondidas > 0).length === relatorioFase2.diasAtivos,
        'Os dias ativos devem contar apenas os dias com respostas.'
    );

    const raiox = db.obterRaioX({});
    ok(raiox.totalQuestoes >= 3, 'O Raio-X deve contar as questões válidas.');
    ok(Array.isArray(raiox.porBanca) && Array.isArray(raiox.porDisciplina) && Array.isArray(raiox.porAssunto), 'O Raio-X deve agrupar por banca, disciplina e assunto.');
    ok(raiox.porDisciplina.some(d => d.rotulo === 'Direito Administrativo'), 'O Raio-X deve listar a disciplina.');
    const raioxFiltrado = db.obterRaioX({ banca: 'Banca Teste' });
    ok(raioxFiltrado.porDisciplina.length === 1 && raioxFiltrado.porDisciplina[0].rotulo === 'Direito Administrativo', 'O Raio-X deve filtrar por banca.');
    ok(
        raiox.totalQuestoes === raiox.porDisciplina.reduce((soma, d) => soma + d.total, 0),
        'O total do Raio-X deve ser a soma das disciplinas.'
    );
    const raioxVazio = db.obterRaioX({ banca: 'Banca Inexistente' });
    ok(
        raioxVazio.totalQuestoes === 0 && raioxVazio.porDisciplina.length === 0,
        'O Raio-X deve retornar zero questões quando o filtro não encontra nada.'
    );

    const revisaoAdaptativa = db.avaliarRevisaoQuestao(qFase1, 'facil');
    ok(revisaoAdaptativa.intervalo >= 2 && revisaoAdaptativa.facilidade > 2.5, 'A nota fácil deve aumentar o intervalo e a facilidade.');
    const revisaoReiniciada = db.avaliarRevisaoQuestao(qFase1, 'de_novo');
    ok(revisaoReiniciada.intervalo === 1 && revisaoReiniciada.facilidade < revisaoAdaptativa.facilidade, 'A nota de novo deve reiniciar o intervalo e reduzir a facilidade.');
    let notaInexistente = false;
    try { db.avaliarRevisaoQuestao(qFase1, 'invalida'); } catch (erro) {
        notaInexistente = /Nota de revisão inválida/.test(erro.message);
    }
    ok(notaInexistente, 'Nota de revisão inválida deve ser rejeitada.');

    const provaSimulado = db.cadastrarProva({ instituicao: 'Órgão Teste', banca: 'Banca Prova', cargo: 'Analista', ano: 2026 });
    const qProva = cadastrar('Direito Administrativo', 'Licitações', 'Questão vinculada à prova cadastrada para simulado.', {
        alternativas: alternativas(), prova_id: provaSimulado.id
    });
    const provasSimulado = db.listarProvasSimulado();
    ok(provasSimulado.some(p => p.id === provaSimulado.id && p.total >= 1), 'A prova cadastrada deve aparecer no simulado.');
    const sessaoProva = db.iniciarSessao({ tipo: 'simulado', modo: 'todas', quantidade: 5, provaId: provaSimulado.id });
    ok(sessaoProva.questoes.length === 1 && sessaoProva.questoes[0].id === qProva, 'O simulado deve filtrar pela prova cadastrada.');

    const qCeCerta = cadastrar('Legislação', 'CE', 'Questão certo/errado com gabarito certo.', {
        tipo: 'certo_errado', gabarito: 'Certo', alternativas: []
    });
    const qCeErrada = cadastrar('Legislação', 'CE', 'Questão certo/errado para erro.', {
        tipo: 'certo_errado', gabarito: 'Certo', alternativas: []
    });
    const sessaoCe = db.iniciarSessao({
        tipo: 'simulado', modo: 'todas', quantidade: 2, questaoIds: [qCeCerta, qCeErrada], ordem: 'original'
    });
    db.responderSessao({ sessaoId: sessaoCe.sessaoId, questaoId: qCeCerta, resposta: 'Certo' });
    db.responderSessao({ sessaoId: sessaoCe.sessaoId, questaoId: qCeErrada, resposta: 'Errado' });
    const resumoCe = db.finalizarSessao({ sessaoId: sessaoCe.sessaoId, duracaoSegundos: 30 });
    ok(resumoCe.penalidade.errosCertoErrado === 1 && resumoCe.penalidade.liquido === 0, 'A penalidade C/E deve anular o acerto com o erro.');
    ok(resumoCe.penalidade.aproveitamentoAjustado === 0, 'O aproveitamento ajustado deve refletir a penalidade.');

    const fcUsuario = db.salvarFlashcardUsuario({
        area: 'Meus testes', topico: 'Cloze', frente: 'A capital do Brasil é {{c1::Brasília}}.', verso: 'Brasília é a capital federal.', cloze: true
    });
    ok(db.listarFlashcardsUsuario().some(f => f.id === fcUsuario.id), 'O flashcard do usuário deve ser listado.');
    let clozeInvalido = false;
    try { db.salvarFlashcardUsuario({ frente: 'Sem cloze', verso: 'Resposta', cloze: true }); } catch (erro) {
        clozeInvalido = /c1::/.test(erro.message);
    }
    ok(clozeInvalido, 'Flashcard cloze sem marcação deve ser rejeitado.');
    db.excluirFlashcardUsuario(fcUsuario.id);
    ok(!db.listarFlashcardsUsuario().some(f => f.id === fcUsuario.id), 'O flashcard do usuário deve ser excluído.');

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
