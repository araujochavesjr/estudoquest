// ------------------------------------------------------
// SIMULADO
// ------------------------------------------------------

function preencherDisciplinasSimulado() {
    const container = $('simuladoDisciplinas');
    container.replaceChildren();

    if (estado.filtros.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Cadastre ou importe questões para montar um simulado.'
        }));
        return;
    }

    estado.filtros.forEach(item => {
        container.append(el('label', { class: 'opcao-disciplina' },
            el('input', {
                type: 'checkbox',
                value: item.disciplina,
                'data-simulado': 'disciplina'
            }),
            `${item.disciplina} (${item.total})`
        ));
    });
}

function preencherFiltrosSimulado() {
    const bancas = new Set();
    const anos = new Set();
    const secoes = new Set();
    (estado.filtrosBanco?.bancas || []).forEach(b => bancas.add(b));
    (estado.filtrosBanco?.anos || []).forEach(a => anos.add(String(a)));
    (estado.filtrosBanco?.secoes || []).forEach(s => secoes.add(s));
    const setOpts = (id, valores, todosLabel) => {
        const select = $(id);
        if (!select) return;
        const valor = select.value;
        const lista = [...valores];
        const fragmento = document.createDocumentFragment();
        fragmento.append(el('option', { value: '', text: todosLabel }));
        lista.sort((a, b) => String(a).localeCompare(String(b))).forEach(v => {
            fragmento.append(el('option', { value: v, text: v }));
        });
        select.replaceChildren(fragmento);
        select.value = lista.includes(valor) ? valor : '';
    };
    setOpts('simuladoBanca', bancas, 'Todas');
    setOpts('simuladoAno', anos, 'Todos');
    setOpts('simuladoSecao', secoes, 'Todas');
    preencherFiltrosCargoOrgao('simulado');
    carregarProvasSimulado();
}

async function carregarProvasSimulado() {
    const select = $('simuladoProva');
    if (!select) return;
    const atual = select.value;
    try {
        const provas = await API.provasSimulado();
        select.replaceChildren(el('option', { value: '', text: 'Todas as provas' }));
        (provas || []).forEach(prova => {
            select.append(el('option', {
                value: String(prova.id),
                text: `${prova.rotulo} (${prova.total} questões)`
            }));
        });
        select.value = [...select.options].some(o => o.value === atual) ? atual : '';
    } catch (erro) {}
}

$('btnIniciarSimulado').addEventListener('click', () => {
    iniciarSimulado();
});

$('btnContinuarSimulado')?.addEventListener('click', () => {
    const salvo = carregarSimuladoLocal();

    if (!salvo) return;

    pararCronometroSimulado();

    estado.simulado = {
        id: salvo.id,
        questoes: salvo.questoes,
        indice: salvo.indice || 0,
        respostas: new Map(salvo.respostas || []),
        inicio: Date.now() - (salvo.duracaoSegundos - (salvo.restante || 0)) * 1000,
        duracaoSegundos: salvo.duracaoSegundos,
        restante: salvo.restante || 0,
        cronometro: null,
        finalizado: false,
        finalizando: false,
        resumo: null
    };

    $('simuladoConfig').hidden = true;
    $('simuladoResultado').hidden = true;
    $('simuladoSessao').hidden = false;
    $('btnFinalizarSimulado').disabled = false;

    iniciarCronometroSimulado();
    renderizarQuestaoSimulado();
    salvarSimuladoLocal();
});

async function iniciarSimulado() {
    const disciplinas = [...document.querySelectorAll('[data-simulado="disciplina"]:checked')]
        .map(input => input.value);

    const quantidade = Number($('simuladoQuantidade').value);
    const minutos = Number($('simuladoDuracao').value);
    const botao = $('btnIniciarSimulado');

    botao.disabled = true;
    definirMensagem($('simuladoMensagem'), 'Montando simulado...');

    try {
        const dados = await API.iniciarSessao({
            tipo: 'simulado',
            modo: 'todas',
            disciplinas,
            quantidade,
            tipoQuestao: $('simuladoTipo')?.value || '',
            provaId: $('simuladoProva')?.value || '',
            banca: $('simuladoBanca')?.value || '',
            ano: $('simuladoAno')?.value || '',
            secao: $('simuladoSecao')?.value || '',
            busca: ($('simuladoBusca')?.value || '').trim(),
            cargo: $('simuladoCargo')?.value || '',
            orgao: $('simuladoOrgao')?.value || '',
            dificuldade: $('simuladoDificuldade')?.value || '',
            favoritas: $('simuladoFavoritas')?.value === '1'
        });

        definirMensagem($('simuladoMensagem'), '');
        abrirSimulado(dados, minutos);

    } catch (erro) {
        definirMensagem($('simuladoMensagem'), erro.message, 'erro');
    } finally {
        botao.disabled = false;
    }
}

function abrirSimulado(dados, minutos) {
    const duracaoSegundos = minutos > 0 ? minutos * 60 : 0;

    estado.simulado = {
        id: dados.sessaoId,
        questoes: dados.questoes,
        indice: 0,
        respostas: new Map(),
        inicio: Date.now(),
        duracaoSegundos,
        restante: duracaoSegundos,
        cronometro: null,
        finalizado: false,
        finalizando: false,
        resumo: null
    };

    $('simuladoConfig').hidden = true;
    $('simuladoResultado').hidden = true;
    $('simuladoSessao').hidden = false;
    $('btnFinalizarSimulado').disabled = false;

    iniciarCronometroSimulado();
    renderizarQuestaoSimulado();
    salvarSimuladoLocal();
}

function iniciarCronometroSimulado() {
    pararCronometroSimulado();

    const simulado = estado.simulado;

    if (!simulado || simulado.duracaoSegundos === 0) {
        $('simuladoTimer').textContent = 'livre';
        return;
    }

    const atualizar = () => {
        const decorrido = Math.floor((Date.now() - simulado.inicio) / 1000);
        simulado.restante = Math.max(0, simulado.duracaoSegundos - decorrido);

        const timer = $('simuladoTimer');
        timer.textContent = formatarTempo(simulado.restante);
        timer.classList.toggle('urgente', simulado.restante <= 300);

        if (simulado.restante === 0) {
            finalizarSimulado(true);
        }
    };

    atualizar();
    simulado.cronometro = setInterval(atualizar, 1000);
}

function pararCronometroSimulado() {
    if (estado.simulado?.cronometro) {
        clearInterval(estado.simulado.cronometro);
        estado.simulado.cronometro = null;
    }
}

function salvarSimuladoLocal() {
    const simulado = estado.simulado;

    if (!simulado || simulado.finalizado) return;

    const dados = {
        id: simulado.id,
        questoes: simulado.questoes,
        indice: simulado.indice,
        respostas: Array.from(simulado.respostas.entries()),
        inicio: simulado.inicio,
        duracaoSegundos: simulado.duracaoSegundos,
        restante: simulado.restante
    };

    try {
        localStorage.setItem('simuladoSalvo', JSON.stringify(dados));
    } catch (erro) {}
}

function carregarSimuladoLocal() {
    try {
        const texto = localStorage.getItem('simuladoSalvo');
        return texto ? JSON.parse(texto) : null;
    } catch (erro) {
        return null;
    }
}

function limparSimuladoLocal() {
    try {
        localStorage.removeItem('simuladoSalvo');
    } catch (erro) {}
}

async function carregarHistoricoSimulados() {
    const container = $('simuladoHistorico');
    if (!container) return;
    container.replaceChildren(el('p', { class: 'texto-apoio', text: 'Carregando histórico...' }));
    try {
        const lista = await API.historicoSimulados();
        container.replaceChildren();
        if (!lista || lista.length === 0) {
            container.append(el('p', { class: 'texto-apoio', text: 'Nenhum simulado finalizado ainda.' }));
            return;
        }
        lista.forEach(item => {
            const data = item.iniciada_em
                ? formatarData(String(item.iniciada_em).slice(0, 10))
                : '—';
            container.append(el('div', { class: 'linha-simples' },
                el('div', {},
                    el('div', { class: 'titulo', text: `${data} — ${item.acertos}/${item.respondidas} acerto(s) (${item.aproveitamento}%)` }),
                    el('div', { class: 'detalhe', text: `${item.total_questoes} questão(ões) · tempo ${formatarTempo(item.duracao_segundos || 0)}` })
                )
            ));
        });
    } catch (erro) {
        container.replaceChildren(el('p', { class: 'texto-apoio', text: erro.message }));
    }
}

function prepararViewSimulado() {
    const simulado = estado.simulado;

    $('simuladoConfig').hidden = Boolean(simulado && !simulado.finalizado);
    $('simuladoSessao').hidden = !(simulado && !simulado.finalizado);
    $('simuladoResultado').hidden = !(simulado && simulado.finalizado);

    const btnContinuar = $('btnContinuarSimulado');
    if (btnContinuar) {
        btnContinuar.hidden = !carregarSimuladoLocal() || Boolean(simulado && !simulado.finalizado);
    }

    preencherFiltrosSimulado();
    carregarHistoricoSimulados();
}

function renderizarQuestaoSimulado() {
    const simulado = estado.simulado;

    if (!simulado) return;

    const questao = simulado.questoes[simulado.indice];

    $('simuladoContador').textContent =
        `Questão ${simulado.indice + 1} de ${simulado.questoes.length}`;

    $('simuladoTitulo').textContent =
        `${questao.disciplina} — ${questao.assunto || 'Geral'}`;

    renderizarTextoFormatado($('simuladoEnunciado'), questao.enunciado);
    renderizarImagensQuestao($('simuladoImagens'), questao);
    anexarTextosBase($('simuladoTextosBase'), questao);

    const container = $('simuladoAlternativas');
    container.replaceChildren();

    const marcada = simulado.respostas.get(questao.id);

    const opcoes = questao.tipo === 'certo_errado'
        ? ['Certo', 'Errado']
        : (questao.alternativas || []).map(item => item.letra);

    opcoes.forEach(valor => {
        const texto = questao.tipo === 'certo_errado'
            ? valor
            : textoAlternativa(questao, valor);

        const input = el('input', {
            type: 'radio',
            name: `simulado-${questao.id}`,
            value: valor,
            onchange: () => {
                simulado.respostas.set(questao.id, valor);
                atualizarGradeSimulado();
                salvarSimuladoLocal();
            }
        });

        if (marcada === valor) input.checked = true;

        container.append(el('label', {
            class: `opcao ${marcada === valor ? 'selecionada' : ''}`
        },
            input,
            questao.tipo === 'certo_errado'
                ? null
                : el('span', { class: 'letra', text: valor }),
            el('span', { html: formatarHtmlTexto(texto) })
        ));
    });

    $('btnSimuladoAnterior').disabled = simulado.indice === 0;
    $('btnSimuladoProxima').textContent =
        simulado.indice === simulado.questoes.length - 1
            ? 'Ir para o fim'
            : 'Próxima';

    atualizarGradeSimulado();
}

function atualizarGradeSimulado() {
    const simulado = estado.simulado;
    const grade = $('simuladoGrade');

    if (!simulado) return;

    grade.replaceChildren();

    simulado.questoes.forEach((questao, indice) => {
        grade.append(el('button', {
            type: 'button',
            class: [
                simulado.respostas.has(questao.id) ? 'marcada' : '',
                indice === simulado.indice ? 'atual' : ''
            ].filter(Boolean).join(' '),
            text: String(indice + 1),
            onclick: () => {
                simulado.indice = indice;
                renderizarQuestaoSimulado();
            }
        }));
    });

    const respondidas = simulado.respostas.size;
    $('simuladoRespondidas').textContent =
        `${respondidas} de ${simulado.questoes.length} respondidas`;
}

$('btnSimuladoAnterior').addEventListener('click', () => {
    const simulado = estado.simulado;

    if (!simulado || simulado.indice === 0) return;

    simulado.indice--;
    renderizarQuestaoSimulado();
});

$('btnSimuladoProxima').addEventListener('click', () => {
    const simulado = estado.simulado;

    if (!simulado) return;

    if (simulado.indice < simulado.questoes.length - 1) {
        simulado.indice++;
        renderizarQuestaoSimulado();
        return;
    }

    const emBranco = simulado.questoes.length - simulado.respostas.size;

    if (
        emBranco > 0 &&
        !window.confirm(`Há ${emBranco} questões em branco. Finalizar o simulado?`)
    ) return;

    finalizarSimulado(false);
});

$('btnFinalizarSimulado').addEventListener('click', () => {
    const simulado = estado.simulado;

    if (!simulado) return;

    const emBranco = simulado.questoes.length - simulado.respostas.size;

    if (
        emBranco > 0 &&
        !window.confirm(`Há ${emBranco} questões em branco. Finalizar o simulado?`)
    ) return;

    finalizarSimulado(false);
});

async function finalizarSimulado(automatico) {
    const simulado = estado.simulado;

    if (!simulado || simulado.finalizando || simulado.finalizado) return;

    simulado.finalizando = true;
    pararCronometroSimulado();
    limparSimuladoLocal();
    $('btnFinalizarSimulado').disabled = true;

    try {
        for (const [questaoId, resposta] of simulado.respostas.entries()) {
            await API.responderSessao({
                sessaoId: simulado.id,
                questaoId,
                resposta
            });
        }

        const duracao = Math.floor((Date.now() - simulado.inicio) / 1000);

        const resumo = await API.finalizarSessao({
            sessaoId: simulado.id,
            duracaoSegundos: duracao
        });

        const revisao = await API.revisarSessao(simulado.id);

        simulado.finalizado = true;
        simulado.resumo = resumo;

        renderizarResultadoSimulado(resumo, revisao || []);

        $('simuladoSessao').hidden = true;
        $('simuladoConfig').hidden = true;
        $('simuladoResultado').hidden = false;

        if (automatico) {
            alert('O tempo do simulado terminou. Confira seu resultado.');
        }

        await carregarPainel();

    } catch (erro) {
        alert(erro.message);
        simulado.finalizando = false;
        $('btnFinalizarSimulado').disabled = false;
        iniciarCronometroSimulado();
    }
}

function renderizarResultadoSimulado(resumo, revisao) {
    const nota = $('simuladoNota');

    const corte = Number($('simuladoNotaCorte')?.value) || 60;
    const pen = resumo.penalidade;
    const penalizado = Boolean(pen && pen.errosCertoErrado > 0);
    const notaCorte = penalizado ? pen.aproveitamentoAjustado : resumo.aproveitamento;
    const detalheNota = penalizado
        ? `nota com penalidade C/E: ${notaCorte}%`
        : `acertos em ${resumo.respondidas} questões`;

    nota.textContent = `${resumo.aproveitamento}%`;
    nota.className = resumo.respondidas === 0
        ? ''
        : notaCorte >= corte ? 'positivo' : 'negativo';

    $('simuladoNotaTexto').textContent =
        resumo.respondidas === 0
            ? 'nenhuma questão respondida'
            : `${notaCorte >= corte ? 'Aprovado' : 'Reprovado'} (corte ${corte}%) — ${detalheNota}`;

    $('simuladoAcertos').textContent = resumo.acertos;
    $('simuladoErros').textContent = resumo.erros;
    $('simuladoBranco').textContent = resumo.emBranco;
    $('simuladoTempoTotal').textContent =
        formatarTempo(resumo.duracaoSegundos || 0);

    const penEl = $('simuladoPenalidade');
    const penTexto = $('simuladoPenalidadeTexto');
    if (penEl) {
        penEl.textContent = pen ? `${pen.aproveitamentoAjustado}%` : '—';
        penEl.className = penalizado ? 'negativo' : '';
    }
    if (penTexto) {
        penTexto.textContent = penalizado
            ? `C/E: ${pen.acertosCertoErrado} acerto(s) e ${pen.errosCertoErrado} erro(s). `
                + `Cada erro anula um acerto: líquido ${pen.liquido} ponto(s).`
            : 'Sem erros em questões Certo/Errado para penalizar.';
    }

    const porDisciplina = $('simuladoPorDisciplina');
    porDisciplina.replaceChildren();

    (resumo.porDisciplina || []).forEach(item => {
        porDisciplina.append(criarIndicadorDesempenho(
            item.disciplina,
            item.aproveitamento,
            item.respondidas,
            item.acertos,
            item.respondidas - item.acertos
        ));
    });

    const container = $('simuladoRevisao');
    container.replaceChildren();

    if (revisao.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma questão foi respondida neste simulado.'
        }));
    } else {
        revisao.forEach(item => container.append(criarItemRevisao(item)));
    }

    const erradas = revisao
        .filter(item => item.correta === 0)
        .map(item => item.questao_id);

    const btn = $('btnRefazerSimuladoErros');
    btn.hidden = erradas.length === 0;
    btn.dataset.ids = JSON.stringify(erradas);
}

$('btnRefazerSimuladoErros').addEventListener('click', async (evento) => {
    const ids = JSON.parse(evento.currentTarget.dataset.ids || '[]');

    if (ids.length === 0) return;

    try {
        const dados = await API.iniciarSessao({
            tipo: 'estudo',
            modo: 'todas',
            quantidade: ids.length,
            questaoIds: ids
        });

        mostrarView('estudar');
        abrirSessaoEstudo(dados);
    } catch (erro) {
        alert(erro.message);
    }
});

$('btnNovoSimulado').addEventListener('click', () => {
    estado.simulado = null;
    $('simuladoResultado').hidden = true;
    $('simuladoConfig').hidden = false;
    preencherDisciplinasSimulado();
    carregarHistoricoSimulados();
});

$('btnExportarPDFSimulado')?.addEventListener('click', async () => {
    const nota = $('simuladoNota')?.textContent || '';
    const acertos = $('simuladoAcertos')?.textContent || '';
    const erros = $('simuladoErros')?.textContent || '';
    const branco = $('simuladoBranco')?.textContent || '';
    const tempo = $('simuladoTempoTotal')?.textContent || '';

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Resultado</title></head><body>
        <h1>Resultado do Simulado</h1>
        <p>Nota: ${nota}</p>
        <p>Acertos: ${acertos} | Erros: ${erros} | Em branco: ${branco}</p>
        <p>Tempo total: ${tempo}</p>
    </body></html>`;

    try {
        const ok = await API.exportarPDF(html);
        if (ok) alert('PDF exportado.');
    } catch (erro) {
        alert(erro.message);
    }
});


