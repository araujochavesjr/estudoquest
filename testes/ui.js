const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const db = require('../database/database');

const projeto = path.resolve(__dirname, '..');
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_ui_'));
const porta = 9341;
let verificacoes = 0;
let electron = null;
let ws = null;

function ok(condicao, mensagem) {
    assert.ok(condicao, mensagem);
    verificacoes++;
    console.log('  ok -', mensagem);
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
        disciplina, assunto, enunciado, tipo: 'multipla_escolha',
        gabarito: 'A', alternativas: alternativas(), ...extras
    });
    return resultado.id ?? resultado.lastInsertRowid ?? resultado;
}

function semear() {
    db.initializeDatabase(userDataDir);

    const q1 = cadastrar('Direito Constitucional', 'Direitos fundamentais', 'Sobre os direitos fundamentais, assinale a alternativa correta.', { alternativas: alternativas() });
    const q2 = cadastrar('Português', 'Crase', 'Assinale a alternativa em que o uso da crase está correto.', {
        alternativas: alternativas(),
        comentario: 'A crase ocorre diante de palavra feminina que admite o artigo a.',
        cargo: 'Professor',
        orgao: 'Secretaria Teste'
    });
    const q3 = cadastrar('Raciocínio Lógico', 'Proposições', 'Qual é a negação lógica da proposição composta apresentada?', {
        alternativas: alternativas(),
        comentario: 'A negação de uma proposição composta inverte o quantificador.'
    });

    // Duplicata exata para testar o backup e a remoção pela administração.
    cadastrar('História', 'República', 'Enunciado duplicado para o teste de interface.', { alternativas: alternativas() });
    cadastrar('História', 'República', 'Enunciado duplicado para o teste de interface.', { alternativas: alternativas() });

    // Fila de revisão da importação e questão sem gabarito.
    cadastrar('Física', 'Cinemática', 'Questão marcada para revisão na importação.', { status: 'revisar', alternativas: alternativas() });
    cadastrar('Matemática', 'Porcentagem', 'Questão sem gabarito para a fila de qualidade.', { gabarito: null, status: 'sem_gabarito', alternativas: alternativas() });

    // Material para a sugestão de página.
    db.cadastrarMaterial({
        titulo: 'Material de Filosofia',
        tipo: 'pdf',
        disciplina: 'Filosofia',
        paginas: [{ numero: 1, texto: 'A ÉTICA e a moral na filosofia antiga orientam a conduta humana.' }]
    });
    const qFilo = cadastrar('Filosofia', 'Ética', 'A ética e a moral na filosofia antiga orientam a conduta humana?', { alternativas: alternativas() });

    const caderno = db.criarCaderno('Caderno UI');
    db.adicionarQuestoesCaderno(caderno.id, [q1, q2, q3]);

    // Um simulado já finalizado para o histórico.
    const simulado = db.iniciarSessao({ tipo: 'simulado', modo: 'todas', quantidade: 1, questaoIds: [q1] });
    const q = simulado.questoes[0];
    const resposta = q.tipo === 'certo_errado' ? 'Certo' : (q.alternativas?.[0]?.letra || 'A');
    db.responderSessao({ sessaoId: simulado.sessaoId, questaoId: q.id, resposta });
    db.finalizarSessao({ sessaoId: simulado.sessaoId, duracaoSegundos: 120 });

    db.encerrarBanco();
    return { qFilo };
}

function dormir(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
        const id = ++cdp.proximoId;
        cdp.pendentes.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
    });
}
cdp.proximoId = 0;
cdp.pendentes = new Map();

async function avaliar(expression) {
    const r = await cdp('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true
    });
    if (r.exceptionDetails) {
        const detalhe = r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'erro na avaliação';
        throw new Error(detalhe);
    }
    return r.result?.value;
}

async function aguardar(expressao, rotulo, tempo = 10000) {
    const limite = Date.now() + tempo;
    let ultimoErro = null;
    while (Date.now() < limite) {
        try {
            const valor = await avaliar(`Boolean(${expressao})`);
            if (valor) return;
        } catch (erro) {
            ultimoErro = erro;
        }
        await dormir(100);
    }
    throw new Error(`Tempo esgotado aguardando: ${rotulo}${ultimoErro ? ' — ' + ultimoErro.message : ''}`);
}

async function clicarTexto(containerSeletor, texto) {
    const okClique = await avaliar(`(() => {
        const raiz = document.querySelector(${JSON.stringify(containerSeletor)});
        if (!raiz) return false;
        const botao = [...raiz.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(texto)});
        if (!botao) return false;
        botao.click();
        return true;
    })()`);
    if (!okClique) throw new Error(`Botão "${texto}" não encontrado em ${containerSeletor}.`);
}

async function texto(seletor) {
    return avaliar(`document.querySelector(${JSON.stringify(seletor)})?.innerText || ''`);
}

async function clicar(seletor) {
    await avaliar(`(() => { const n = document.querySelector(${JSON.stringify(seletor)}); if (!n) throw new Error('Elemento ausente: ${seletor.replace(/'/g, "\\'")}'); n.click(); })()`);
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

const errosConsole = [];
const excecoes = [];
const dialogos = [];

async function principal() {
    const { qFilo } = semear();

    const moduloElectron = require('electron');
    const caminhoElectron = typeof moduloElectron === 'string'
        ? moduloElectron
        : path.join(projeto, 'node_modules', 'electron', 'dist', 'electron.exe');

    let saida = '';
    electron = spawn(caminhoElectron, [
        '.',
        `--user-data-dir=${userDataDir}`,
        `--remote-debugging-port=${porta}`
    ], {
        cwd: projeto,
        env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    electron.stdout.on('data', parte => { saida += parte.toString(); });
    electron.stderr.on('data', parte => { saida += parte.toString(); });

    let alvo = null;
    const limite = Date.now() + 20000;
    while (Date.now() < limite) {
        try {
            const resposta = await fetch(`http://127.0.0.1:${porta}/json/list`);
            const lista = await resposta.json();
            alvo = lista.find(item => item.type === 'page' && /index\.html/i.test(item.url));
            if (alvo) break;
        } catch (erro) {}
        await dormir(200);
    }
    if (!alvo) throw new Error('Não foi possível conectar ao Electron.\n' + saida.slice(-2000));

    ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = () => reject(new Error('Falha no WebSocket do Electron.'));
    });
    ws.onmessage = evento => {
        const mensagem = JSON.parse(evento.data);
        if (mensagem.id && cdp.pendentes.has(mensagem.id)) {
            const pendente = cdp.pendentes.get(mensagem.id);
            cdp.pendentes.delete(mensagem.id);
            if (mensagem.error) pendente.reject(new Error(mensagem.error.message));
            else pendente.resolve(mensagem.result || {});
            return;
        }
        if (mensagem.method === 'Page.javascriptDialogOpening') {
            const params = mensagem.params;
            dialogos.push(params);
            const promptText = params.type === 'prompt' ? 'Caderno UI Renomeado' : undefined;
            ws.send(JSON.stringify({
                id: ++cdp.proximoId,
                method: 'Page.handleJavaScriptDialog',
                params: { accept: true, ...(promptText ? { promptText } : {}) }
            }));
        }
        if (mensagem.method === 'Runtime.exceptionThrown') {
            excecoes.push(mensagem.params.exceptionDetails?.exception?.description || mensagem.params.exceptionDetails?.text || 'exceção');
        }
        if (mensagem.method === 'Runtime.consoleAPICalled' && mensagem.params.type === 'error') {
            errosConsole.push((mensagem.params.args || []).map(a => a.value || a.description || '').join(' '));
        }
    };

    await cdp('Page.enable');
    await cdp('Runtime.enable');

    // 1. Painel: agenda unificada, flashcards diários e relatório semanal.
    await aguardar('document.querySelector("#statTotal")?.textContent.trim() !== "0"', 'painel carregar');
    await aguardar('document.querySelector("#relatorioSemanal .linha-simples")', 'relatório semanal');
    await aguardar('document.querySelectorAll("#graficoEvolucao .grafico-dia").length === 7', 'gráfico de evolução com 7 dias');
    ok(true, 'O gráfico de evolução mostra os 7 dias do período.');
    const agenda = await texto('#agendaHoje');
    ok(agenda.includes('flashcard'), 'Agenda mostra a revisão diária de flashcards.');
    const relatorio = await texto('#relatorioSemanal');
    ok(relatorio.includes('Questões respondidas') && relatorio.includes('Acertos'), 'Relatório semanal mostra respostas e acertos.');
    ok((await texto('#sidebarResumo')).includes('questões no banco'), 'Painel carregou a listagem leve de questões.');

    // 2. Banco: detalhes carregados sob demanda.
    await clicar('[data-view="banco"]');
    await aguardar('document.querySelectorAll("#bancoLista .questao").length > 0', 'lista do banco');
    await aguardar('document.querySelectorAll("#bancoLista .questao .alternativas .opcao").length >= 4', 'alternativas sob demanda');
    ok(true, 'Banco renderiza alternativas carregadas sob demanda.');
    await aguardar('document.querySelector("#cadernosLista")?.innerText.includes("Caderno UI")', 'caderno semeado');
    await aguardar('document.querySelector("#cadernosLista")?.innerText.includes("Caderno de erros")', 'caderno de erros');
    ok((await texto('#cadernosLista')).includes('automático'), 'Caderno de erros automático aparece na lista.');

    // Filtros de cargo e favoritos no banco.
    await avaliar(`(() => { const s = document.querySelector('#bancoCargo'); s.value = 'Professor'; s.dispatchEvent(new Event('change')); })()`);
    await aguardar('document.querySelector("#bancoContagem")?.innerText.startsWith("1 questões encontradas")', 'filtro de cargo no banco');
    ok(true, 'O filtro de cargo reduz a lista do banco.');
    await clicar('#btnLimparFiltros');
    await aguardar('!document.querySelector("#bancoContagem")?.innerText.startsWith("1 questões")', 'limpar filtro de cargo');
    await clicarTexto('#bancoLista', '☆ Favoritar');
    await aguardar('document.querySelector("#bancoLista")?.innerText.includes("★ Favorita")', 'favoritar questão');
    ok(true, 'Favoritar questão atualiza o botão.');
    await avaliar(`(() => { const s = document.querySelector('#bancoFavoritas'); s.value = '1'; s.dispatchEvent(new Event('change')); })()`);
    await aguardar('document.querySelector("#bancoContagem")?.innerText.startsWith("1 questões encontradas")', 'filtro de favoritas');
    ok(true, 'O filtro de favoritas mostra só a questão favoritada.');
    await clicar('#btnLimparFiltros');
    await dormir(200);

    // Caderno: ver questões, renomear, remover e estudar.
    await clicarTexto('#cadernosLista', 'Ver questões');
    await aguardar('document.querySelectorAll("#cadernosLista button").length && [...document.querySelectorAll("#cadernosLista button")].filter(b => b.textContent.trim() === "Remover").length === 3', 'questões do caderno');
    ok(true, 'Caderno lista as questões para remoção.');
    await clicarTexto('#cadernosLista', 'Renomear');
    await aguardar('document.querySelector("#dialogoTexto")?.open', 'diálogo de renomear');
    await avaliar('document.querySelector("#dialogoTextoInput").value = "Caderno UI Renomeado"; document.querySelector("#btnDialogoTextoConfirmar").click();');
    await aguardar('document.querySelector("#cadernosLista")?.innerText.includes("Caderno UI Renomeado")', 'renomear caderno');
    ok(true, 'Caderno foi renomeado.');
    await clicarTexto('#cadernosLista', 'Ver questões');
    await aguardar('[...document.querySelectorAll("#cadernosLista button")].filter(b => b.textContent.trim() === "Remover").length === 3', 'reabrir questões');
    await clicarTexto('#cadernosLista', 'Remover');
    await aguardar('document.querySelector("#cadernoMensagem")?.innerText.includes("Questão removida")', 'remover questão');
    await aguardar('document.querySelector("#cadernosLista .detalhe")?.innerText.includes("2 questão")', 'total do caderno atualizado');
    ok(true, 'Questão removida do caderno e total atualizado.');

    await avaliar('document.querySelector("#cadernosLista input[type=number]").value = "2"');
    await clicarTexto('#cadernosLista', 'Estudar');
    await aguardar('!document.querySelector("#estudoSessao").hidden && document.querySelector("#estudoContador")?.innerText === "Questão 1 de 2"', 'sessão de estudo do caderno');
    await aguardar('document.querySelectorAll("#estudoAlternativas .opcao").length >= 4', 'alternativas da sessão');
    ok(true, 'Caderno inicia sessão com a quantidade escolhida e alternativas.');

    // 3. Retomar sessão após recarregar.
    await cdp('Page.reload', { ignoreCache: true });
    await aguardar('document.readyState === "complete" && window.bancoQuestoes && document.querySelector("#statTotal")', 'recarregar app');
    await aguardar('!document.querySelector("#cartaoRetomarSessao").hidden', 'cartão de retomar sessão');
    ok((await texto('#cartaoRetomarSessao')).includes('Sessão de estudo em andamento'), 'Cartão de retomar sessão aparece após recarregar.');
    await clicar('#btnRetomarEstudo');
    await aguardar('!document.querySelector("#estudoSessao").hidden && document.querySelector("#estudoContador")?.innerText === "Questão 1 de 2"', 'retomar sessão');
    await aguardar('document.querySelectorAll("#estudoAlternativas .opcao").length >= 4', 'alternativas ao retomar');
    ok(true, 'Sessão retomada com questões completas.');

    // Retorno do estudo mostra o comentário da questão.
    await avaliar(`document.querySelector('#estudoAlternativas input[type=radio]')?.click()`);
    await aguardar('document.querySelector("#btnConfirmarEstudo") && !document.querySelector("#btnConfirmarEstudo").disabled', 'confirmar habilitado');
    await clicar('#btnConfirmarEstudo');
    await aguardar('!document.querySelector("#estudoRetorno").hidden', 'retorno do estudo visível');
    const retornoEstudo = await texto('#estudoRetorno');
    ok(
        retornoEstudo.toLowerCase().includes('comentário / explicação'),
        'O retorno do estudo mostra o comentário da questão.'
    );
    ok(!retornoEstudo.toLowerCase().includes('null'), 'O retorno do estudo não deve mostrar "null".');
    ok(
        ['De novo', 'Difícil', 'Bom', 'Fácil'].every(rotulo => retornoEstudo.includes(rotulo)),
        'O retorno do estudo mostra as notas da revisão adaptativa.'
    );
    await clicarTexto('#estudoRetorno', 'Bom');
    await aguardar('document.querySelector("#estudoRetorno")?.innerText.includes("facilidade")', 'avaliação da revisão adaptativa');
    ok(true, 'A revisão adaptativa informa a próxima revisão.');

    // 4. Flashcards: limite diário de novos e atualização do contador.
    await clicar('[data-view="flashcards"]');
    await aguardar('document.querySelector("#flashRevisaoPendentes")?.innerText === "10"', 'flashcards diários limitados a 10');
    ok(true, 'Flashcards pendentes limitados a 10 novos no dia.');
    await clicar('#btnRevisarFlashcards');
    await aguardar('document.querySelector("#flashRevisaoContagem")?.innerText === "1 de 10"', 'fila de flashcards');
    await clicarTexto('#flashRevisaoArea', 'Mostrar resposta');
    await clicarTexto('#flashRevisaoArea', 'Acertei');
    await aguardar('document.querySelector("#flashRevisaoPendentes")?.innerText === "9"', 'contador de flashcards');
    ok(true, 'Responder flashcard reduz o contador diário.');

    // 4b. Meus flashcards: criar cloze, entrar na fila diária e revelar no verso.
    await preencher('#flashUsuarioArea', 'Meus testes UI');
    await preencher('#flashUsuarioTopico', 'Cloze');
    await preencher('#flashUsuarioFrente', 'A capital do Brasil é {{c1::Brasília}}.');
    await preencher('#flashUsuarioVerso', 'Brasília é a capital federal.');
    await preencher('#flashUsuarioCloze', '1');
    await clicar('#btnSalvarFlashUsuario');
    await aguardar('document.querySelector("#flashUsuarioLista")?.innerText.includes("A capital do Brasil é [...].")', 'flashcard do usuário listado');
    ok((await texto('#flashUsuarioLista')).includes('cloze'), 'Meus flashcards lista o card cloze criado.');
    const filaComUsuario = await avaliar('flashcardsHoje().fila.some(f => String(f.id).startsWith("u-"))');
    ok(filaComUsuario, 'Flashcard do usuário entra na fila diária de revisão.');
    await preencher('#flashArea', 'Meus testes UI');
    await aguardar('document.querySelectorAll("#flashGrid .flashcard-item").length === 1', 'filtro de área do flashcard do usuário');
    await avaliar('document.querySelector("#flashGrid .flashcard-item")?.click()');
    await dormir(500);
    ok((await texto('#flashGrid')).includes('Brasília'), 'O verso do flashcard cloze revela a resposta.');

    // 4c. Plano de estudos e Raio-X.
    await clicar('[data-view="plano"]');
    await aguardar('document.querySelectorAll("#planoDisciplinas .linha-simples").length > 0', 'plano de estudos');
    const somaMetas = await avaliar(`[...document.querySelectorAll('#planoDisciplinas .linha-simples .detalhe')]
        .reduce((soma, item) => soma + Number((item.textContent.match(/meta (\\d+)/) || [])[1] || 0), 0)`);
    const metaSemanal = Number(await avaliar('document.querySelector("#planoMetaSemanal")?.value'));
    ok(metaSemanal > 0 && somaMetas === metaSemanal, 'As metas por disciplina somam a meta semanal.');
    ok((await texto('#planoResumo')).includes('Semana'), 'O plano de estudos mostra o resumo da semana.');

    await clicar('[data-view="raiox"]');
    await aguardar('document.querySelectorAll("#raioxPorDisciplina .linha-simples").length > 0', 'raio-x');
    ok((await texto('#raioxPorDisciplina')).includes('Direito Constitucional'), 'O Raio-X lista as disciplinas do banco.');

    // 5. Administração: senha, qualidade, aprovação, deduplicação com backup e auditoria.
    await clicar('[data-view="admin"]');
    await aguardar('!document.querySelector("#adminPortao").hidden', 'portão da administração');
    await avaliar('document.querySelector("#adminSenhaNova").value = "teste123"; document.querySelector("#adminSenhaConfirma").value = "teste123";');
    await clicar('#btnAdminCriarSenha');
    await aguardar('!document.querySelector("#adminConteudo").hidden', 'conteúdo da administração');
    await clicar('[data-admin-aba="sistema"]');
    await dormir(300);
    await aguardar('(document.querySelector("#adminVersao")?.innerText || "").includes("EstudoQuest")', 'versão do app');
    ok(true, 'Administração exibe a versão do app.');

    await clicar('[data-admin-subaba="qualidade"]');
    await clicar('#btnCarregarQualidade');
    await aguardar('document.querySelector("#adminQualidadeResumo")?.innerText.includes("1 na fila de revisão")', 'fila de revisão');
    ok((await texto('#adminQualidadeLista')).includes('Aprovar'), 'Fila de revisão mostra ação Aprovar.');
    await clicarTexto('#adminQualidadeLista', 'Aprovar');
    await aguardar('document.querySelector("#adminQualidadeMensagem")?.innerText.includes("aprovada")', 'aprovar questão');
    await aguardar('document.querySelector("#adminQualidadeResumo")?.innerText.includes("0 na fila de revisão")', 'fila atualizada');
    ok(true, 'Questão da fila de revisão foi aprovada.');

    await clicar('[data-admin-subaba="saude"]');
    await clicar('#btnDeduplicar');
    await aguardar('document.querySelector("#adminSaudeMensagem")?.innerText.includes("duplicada(s) removida(s)")', 'deduplicar');
    const mensagemDedup = await texto('#adminSaudeMensagem');
    ok(mensagemDedup.includes('Backup criado'), 'Deduplicação informa o backup criado.');
    const pastaBackups = path.join(userDataDir, 'backups');
    const arquivosBackup = fs.existsSync(pastaBackups) ? fs.readdirSync(pastaBackups) : [];
    ok(arquivosBackup.some(nome => nome.endsWith('-antes-dedup.db')), 'Backup antes da deduplicação existe na pasta de backups.');

    await clicar('[data-admin-subaba="saude"]');
    await clicar('#btnAuditarBanco');
    await aguardar('[...document.querySelectorAll("#adminSaudeResultado .linha-simples")].some(r => r.querySelector(".titulo")?.textContent === "Duplicadas" && r.querySelector(".detalhe")?.textContent === "0")', 'auditoria sem duplicadas');
    ok(true, 'Auditoria confirma zero duplicadas após a remoção.');

    // 6. Histórico de simulados.
    await clicar('[data-view="simulado"]');
    await aguardar('document.querySelector("#simuladoHistorico")?.innerText.includes("acerto(s)")', 'histórico de simulados');
    const historico = await texto('#simuladoHistorico');
    ok(historico.includes('100%'), 'Histórico de simulados mostra aproveitamento.');

    await avaliar(`renderizarResultadoSimulado({
        aproveitamento: 60, respondidas: 10, acertos: 6, erros: 4, emBranco: 0, duracaoSegundos: 37,
        penalidade: { acertosCertoErrado: 6, errosCertoErrado: 4, liquido: 2, aproveitamentoAjustado: 20 },
        porDisciplina: []
    }, [])`);
    ok((await texto('#simuladoNota')).includes('60%'), 'O resultado do simulado mantém o aproveitamento bruto.');
    ok(
        (await texto('#simuladoNotaTexto')).includes('Reprovado') && (await texto('#simuladoNotaTexto')).includes('20%'),
        'O veredito do simulado considera a nota com penalidade C/E.'
    );
    ok((await texto('#simuladoPenalidadeTexto')).includes('líquido 2'), 'O resultado detalha a penalidade C/E.');

    // 7. Ponte de sugestão de página com o índice de materiais.
    const sugestoes = await avaliar(`window.bancoQuestoes.sugerirPaginaMaterial(${qFilo})`);
    ok(Array.isArray(sugestoes) && sugestoes.length >= 1 && sugestoes[0].pagina === 1, 'Sugestão de página funciona pela ponte do Electron.');

    // 8. Acessibilidade: atalho de pulo, aria-current e paleta por teclado.
    ok(
        await avaliar(`Boolean(document.querySelector('.pular-conteudo[href="#conteudoPrincipal"]') && document.getElementById('conteudoPrincipal'))`),
        'A interface oferece atalho para pular ao conteúdo.'
    );
    ok(
        await avaliar('document.querySelector(".nav-item.ativo")?.getAttribute("aria-current") === "page"'),
        'O item ativo da navegação tem aria-current="page".'
    );
    await avaliar(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
    await aguardar('document.querySelector("#paletaComandos")?.open', 'paleta abrir por Ctrl+K');
    await preencher('#paletaInput', 'banco');
    await aguardar('document.querySelectorAll("#paletaResultados [role=option][data-view]").length >= 1', 'resultados da paleta');
    ok(
        await avaliar('document.querySelector("#paletaInput").getAttribute("aria-activedescendant") === document.querySelector("#paletaResultados [role=option].ativa")?.id'),
        'A paleta marca a primeira opção como ativa para leitores de tela.'
    );
    await avaliar(`document.querySelector('#paletaInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`);
    ok(
        await avaliar(`Boolean(document.querySelector('#paletaResultados [role=option][aria-selected="true"]'))`),
        'As setas selecionam uma opção da paleta.'
    );
    await avaliar(`document.querySelector('#paletaInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await aguardar('!document.querySelector("#paletaComandos").open && document.querySelector(".view.ativa")?.id === "view-banco"', 'Enter abre a opção da paleta');
    ok(
        await avaliar('document.activeElement === document.querySelector("#view-banco h1")'),
        'Ao trocar de tela pelo teclado, o foco vai para o título da tela.'
    );

    // 8b. A paleta trata HTML vindo das questões como texto.
    await avaliar(`window.bancoQuestoes.cadastrar({
        disciplina: 'Teste',
        enunciado: '<b>chavepaleta</b> <img src=x onerror="window.__xss=1">',
        tipo: 'certo_errado',
        gabarito: 'Certo'
    })`);
    await avaliar(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
    await aguardar('document.querySelector("#paletaComandos")?.open', 'paleta reabrir');
    await preencher('#paletaInput', 'chavepaleta');
    await aguardar('document.querySelector("#paletaResultados .paleta-item")?.textContent.includes("chavepaleta")', 'resultado da paleta com HTML');
    ok(
        await avaliar(`(() => {
            const r = document.querySelector('#paletaResultados');
            return Boolean(r.querySelector('.paleta-item'))
                && !r.querySelector('.paleta-item b')
                && !r.querySelector('img')
                && r.textContent.includes('<b>chavepaleta</b>')
                && !window.__xss;
        })()`),
        'A paleta mostra texto com HTML como texto, não como marcação.'
    );
    await avaliar(`document.querySelector('#paletaInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);

    ok(errosConsole.length === 0, 'Sem erros no console: ' + errosConsole.join(' | '));
    ok(excecoes.length === 0, 'Sem exceções não tratadas: ' + excecoes.join(' | '));

    console.log(`OK: ${verificacoes} verificações de interface passaram.`);
}

principal()
    .catch(erro => {
        console.error('FALHA:', erro.message);
        if (errosConsole.length) console.error('Erros no console:', errosConsole);
        if (excecoes.length) console.error('Exceções:', excecoes);
        process.exitCode = 1;
    })
    .finally(async () => {
        try { if (ws) ws.close(); } catch (erro) {}
        if (electron && electron.pid) {
            try {
                if (process.platform === 'win32') {
                    execFileSync('taskkill', ['/pid', String(electron.pid), '/T', '/F'], { stdio: 'ignore' });
                } else {
                    electron.kill('SIGTERM');
                }
            } catch (erro) {
                try { electron.kill(); } catch (e) {}
            }
        }
        await dormir(300);
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (erro) {}
    });
