// ------------------------------------------------------
// PAINEL INICIAL
// ------------------------------------------------------

async function carregarPainel() {
    try {
        const dados = await API.painelEstudo();
        estado.painel = dados;

        const estatisticas = dados.estatisticas;

        $('statTotal').textContent = estatisticas.totalQuestoes;
        $('statPendentes').textContent = estatisticas.pendentes;
        $('statAproveitamento').textContent = `${estatisticas.aproveitamento}%`;
        $('statRevisoes').textContent = dados.revisoes.hoje;
        $('statSequencia').replaceChildren(
            document.createTextNode(String(dados.sequencia)),
            el('small', { text: ' dias' })
        );

        $('sidebarResumo').textContent =
            `${estatisticas.totalQuestoes} questões no banco`;

        const selo = $('seloRevisoes');

        if (dados.revisoes.hoje > 0) {
            selo.hidden = false;
            selo.textContent = dados.revisoes.hoje;
        } else {
            selo.hidden = true;
        }

        const meta = Math.min(100, (dados.respondidasHoje / META_DIARIA) * 100);
        const faltam = Math.max(0, META_DIARIA - dados.respondidasHoje);

        $('metaBarra').style.width = `${meta}%`;
        $('metaTexto').textContent =
            `${dados.respondidasHoje} / ${META_DIARIA} questões`;

        const aviso = $('metaAviso');
        if (aviso) {
            if (faltam === 0) {
                aviso.textContent = 'Meta do dia concluída. Parabéns!';
            } else {
                aviso.textContent = `Faltam ${faltam} questões hoje.`;
            }
        }

        const hora = new Date().getHours();
        const saudacao = hora < 12
            ? 'Bom dia! Vamos treinar?'
            : hora < 18
                ? 'Boa tarde! Hora de revisar.'
                : 'Boa noite! Bora fechar o dia estudando.';

        $('saudacao').textContent = saudacao;

        $('btnRevisarHoje').disabled = dados.revisoes.hoje === 0;

        renderizarPontosFracos(dados.pontosFracos);
        renderizarConstancia(dados.constancia);
        renderizarDesempenho(estatisticas.porDisciplina);
        renderizarDesempenhoBanca(estatisticas.porBanca);
        renderizarDesempenhoAno(estatisticas.porAno);
        renderizarSessoes(dados.sessoes);

        try {
            const tempo = await API.tempoEstudo();
            renderizarTempoEstudo(tempo);
        } catch (erro) {}

        try {
            const erros = await API.errosPorTipo();
            renderizarErrosPorTipo(erros);
        } catch (erro) {}

        try {
            const diario = await API.diarioErros();
            renderizarDiarioErros(diario);
        } catch (erro) {}

        try {
            const ativ = await API.atividadeDiaria();
            renderizarHeatmap(ativ);
        } catch (erro) {}

        renderizarContagemProva();
        await carregarRevisoesFlashcards();
        renderizarAgendaHoje(dados);

        try {
            const relatorio = await API.relatorioSemanal();
            renderizarRelatorioSemanal(relatorio);
            renderizarGraficoEvolucao(relatorio);
        } catch (erro) {}

    } catch (erro) {
        console.error('Erro ao carregar painel:', erro);
    }
}

function escaparHtmlRelatorio(texto) {
    return String(texto ?? '').replace(/[&<>"']/g, caractere => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[caractere]));
}

function estiloRelatorioPdf() {
    return `<style>
        @page { margin: 16mm; }
        * { box-sizing: border-box; }
        body { font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #111; margin: 0; }
        h1 { font-size: 22px; margin: 0 0 12px; }
        h2 { font-size: 16px; margin: 18px 0 8px; }
        p { margin: 6px 0; line-height: 1.4; }
        table { width: 100%; border-collapse: collapse; margin-top: 10px; }
        th, td { border: 1px solid #999; padding: 5px 8px; text-align: left; vertical-align: top; }
        th { background: #eceff3; font-weight: bold; }
        thead { display: table-header-group; }
        tr { page-break-inside: avoid; break-inside: avoid; }
        th:nth-child(n+2), td:nth-child(n+2) { text-align: right; white-space: nowrap; }
    </style>`;
}

function renderizarRelatorioSemanal(relatorio) {
    estado.relatorioSemanal = relatorio;
    const container = $('relatorioSemanal');
    if (!container) return;
    container.replaceChildren();
    if (!relatorio) return;

    const linhas = [
        ['Período', `${formatarData(relatorio.inicio)} a ${formatarData(relatorio.fim)}`],
        ['Questões respondidas', String(relatorio.totalRespondidas)],
        ['Acertos', `${relatorio.acertos} (${relatorio.aproveitamento}%)`],
        ['Tempo de estudo', formatarTempo(relatorio.tempoSegundos || 0)],
        ['Sessões finalizadas', String(relatorio.sessoes)],
        ['Dias com estudo', `${relatorio.diasAtivos} de 7`]
    ];

    linhas.forEach(([rotulo, valor]) => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', { class: 'titulo', text: rotulo }),
            el('div', { class: 'detalhe', text: valor })
        ));
    });

    (relatorio.porDisciplina || []).forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: item.disciplina }),
                el('div', {
                    class: 'detalhe',
                    text: `${item.acertos} de ${item.respondidas} acerto(s) — ${item.aproveitamento}%`
                })
            )
        ));
    });

    const mensagem = $('relatorioSemanalMensagem');
    if (mensagem) {
        mensagem.textContent = relatorio.totalRespondidas === 0
            ? 'Sem respostas nos últimos 7 dias.'
            : '';
    }
}

$('btnExportarRelatorioSemanal')?.addEventListener('click', async () => {
    const relatorio = estado.relatorioSemanal;
    if (!relatorio) {
        alert('Relatório semanal ainda não carregado.');
        return;
    }

    const disciplinas = (relatorio.porDisciplina || []).map(item =>
        `<tr><td>${escaparHtmlRelatorio(item.disciplina)}</td>`
        + `<td>${item.respondidas}</td><td>${item.acertos}</td>`
        + `<td>${item.aproveitamento}%</td></tr>`
    ).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Relatório semanal</title>${estiloRelatorioPdf()}</head><body>
        <h1>Relatório semanal de estudos</h1>
        <p>Período: ${escaparHtmlRelatorio(formatarData(relatorio.inicio))} a ${escaparHtmlRelatorio(formatarData(relatorio.fim))}</p>
        <p>Questões respondidas: ${relatorio.totalRespondidas}</p>
        <p>Acertos: ${relatorio.acertos} (${relatorio.aproveitamento}%)</p>
        <p>Tempo de estudo: ${escaparHtmlRelatorio(formatarTempo(relatorio.tempoSegundos || 0))}</p>
        <p>Sessões finalizadas: ${relatorio.sessoes} | Dias com estudo: ${relatorio.diasAtivos} de 7</p>
        <h2>Por disciplina</h2>
        <table>
            <thead><tr><th>Disciplina</th><th>Respondidas</th><th>Acertos</th><th>Aproveitamento</th></tr></thead>
            <tbody>${disciplinas || '<tr><td colspan="4">Sem respostas no período.</td></tr>'}</tbody>
        </table>
    </body></html>`;

    try {
        const ok = await API.exportarPDF(html);
        if (ok) alert('Relatório exportado em PDF.');
    } catch (erro) {
        alert(erro.message);
    }
});

function renderizarAgendaHoje(dados) {
    const container = $('agendaHoje');
    if (!container) return;
    container.replaceChildren();

    const itens = [];
    const revisoes = dados?.revisoes?.hoje || 0;
    const respondidas = dados?.respondidasHoje || 0;
    const faltamMeta = Math.max(0, META_DIARIA - respondidas);

    if (revisoes > 0) {
        itens.push({
            titulo: `Revisar ${revisoes} questão(ões) pendente(s)`,
            detalhe: 'Revisão espaçada programada para hoje.',
            botao: 'Revisar',
            acao: () => mostrarView('revisoes')
        });
    }

    const flashHoje = flashcardsHoje();
    if (flashHoje.pendentes > 0) {
        itens.push({
            titulo: `Revisar ${flashHoje.pendentes} flashcard(s)`,
            detalhe: `${flashHoje.revisoes} revisão(ões) e ${flashHoje.novos} novo(s) para hoje.`,
            botao: 'Flashcards',
            acao: () => {
                mostrarView('flashcards');
                $('btnRevisarFlashcards')?.click();
            }
        });
    }

    if (faltamMeta > 0) {
        itens.push({
            titulo: `Faltam ${faltamMeta} questão(ões) para a meta diária`,
            detalhe: `Você respondeu ${respondidas} de ${META_DIARIA} hoje.`,
            botao: 'Estudar',
            acao: () => mostrarView('estudar')
        });
    } else {
        itens.push({
            titulo: 'Meta diária concluída',
            detalhe: `${respondidas} questões hoje. Parabéns!`,
            botao: 'Simulado',
            acao: () => mostrarView('simulado')
        });
    }

    const pontoFraco = (dados?.pontosFracos || [])[0];
    if (pontoFraco) {
        itens.push({
            titulo: `Reforçar ${pontoFraco.disciplina} — ${pontoFraco.assunto}`,
            detalhe: `${pontoFraco.aproveitamento}% de acerto em ${pontoFraco.respondidas} questão(ões).`,
            botao: 'Treinar',
            acao: () => iniciarSessaoRapida({
                disciplinas: [pontoFraco.disciplina],
                assuntos: [pontoFraco.assunto]
            })
        });
    }

    const dataProva = localStorage.getItem('dataProva');
    if (dataProva) {
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        const prova = new Date(dataProva + 'T00:00:00');
        const dias = Math.ceil((prova - hoje) / (1000 * 60 * 60 * 24));
        if (dias >= 0) {
            itens.push({
                titulo: dias === 0 ? 'A prova é hoje' : `Faltam ${dias} dia(s) para a prova`,
                detalhe: 'Ajuste o ritmo conforme o Plano até a prova.',
                botao: 'Flashcards',
                acao: () => mostrarView('flashcards')
            });
        }
    }

    itens.forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: item.titulo }),
                el('div', { class: 'detalhe', text: item.detalhe })
            ),
            el('button', {
                type: 'button',
                class: 'botao secundario',
                text: item.botao,
                onclick: item.acao
            })
        ));
    });
}

function renderizarPontosFracos(itens) {
    const container = $('pontosFracos');
    container.replaceChildren();

    if (!itens || itens.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhum ponto crítico identificado ainda. '
                + 'Responda pelo menos duas questões por assunto.'
        }));
        return;
    }

    const sugestao = itens[0];
    container.append(el('p', {
        class: 'texto-apoio',
        text: `Sugestão: revise ${sugestao.disciplina} — ${sugestao.assunto} `
            + `(${sugestao.aproveitamento}% de acerto).`
    }));

    itens.forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: `${item.disciplina} — ${item.assunto}` }),
                el('div', {
                    class: 'detalhe',
                    text: `${item.aproveitamento}% de acerto em ${item.respondidas} questões`
                })
            ),
            el('button', {
                type: 'button',
                class: 'botao secundario',
                text: 'Treinar',
                onclick: () => iniciarSessaoRapida({
                    disciplinas: [item.disciplina],
                    assuntos: [item.assunto]
                })
            })
        ));
    });
}

function renderizarConstancia(dias) {
    const container = $('gradeConstancia');

    if (!container) return;

    container.replaceChildren();

    const mapa = new Map(
        (dias || []).map(item => [item.dia, item.total])
    );

    const hoje = new Date();
    const inicio = new Date(hoje);
    inicio.setDate(inicio.getDate() - 83);
    inicio.setDate(inicio.getDate() - inicio.getDay());

    let ativos = 0;

    for (
        const cursor = new Date(inicio);
        cursor <= hoje;
        cursor.setDate(cursor.getDate() + 1)
    ) {
        const chave = [
            cursor.getFullYear(),
            String(cursor.getMonth() + 1).padStart(2, '0'),
            String(cursor.getDate()).padStart(2, '0')
        ].join('-');

        const total = mapa.get(chave) || 0;

        if (total > 0) ativos++;

        const nivel = total === 0
            ? 0
            : total < 5
                ? 1
                : total < 15
                    ? 2
                    : total < 30
                        ? 3
                        : 4;

        container.append(el('span', {
            class: `dia-constancia nivel-${nivel}`,
            title: `${chave}: ${total} questões`
        }));
    }

    $('constanciaResumo').textContent =
        `${ativos} dias com estudo em 12 semanas`;
}

async function iniciarSessaoRapida(filtros) {
    try {
        const dados = await API.iniciarSessao({
            tipo: 'estudo',
            modo: 'todas',
            quantidade: 10,
            ...filtros
        });

        mostrarView('estudar');
        abrirSessaoEstudo(dados);
    } catch (erro) {
        alert(erro.message);
    }
}

function renderizarDesempenho(lista) {
    const container = $('desempenhoDisciplinas');
    container.replaceChildren();

    if (!lista || lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma questão cadastrada ainda.'
        }));
        return;
    }

    lista.forEach(item => {
        container.append(criarIndicadorDesempenho(
            item.disciplina,
            item.aproveitamento,
            item.respondidas,
            item.acertos,
            item.erros
        ));
    });
}

function renderizarDesempenhoBanca(lista) {
    const container = $('desempenhoBancas');
    if (!container) return;
    container.replaceChildren();

    if (!lista || lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma questão cadastrada ainda.'
        }));
        return;
    }

    lista.forEach(item => {
        container.append(criarIndicadorDesempenho(
            item.banca,
            item.aproveitamento,
            item.respondidas,
            item.acertos,
            item.erros
        ));
    });
}

function renderizarDesempenhoAno(lista) {
    const container = $('desempenhoAnos');
    if (!container) return;
    container.replaceChildren();

    if (!lista || lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma questão cadastrada ainda.'
        }));
        return;
    }

    lista.forEach(item => {
        container.append(criarIndicadorDesempenho(
            item.ano === 0 ? 'Sem ano' : String(item.ano),
            item.aproveitamento,
            item.respondidas,
            item.acertos,
            item.erros
        ));
    });
}

function criarIndicadorDesempenho(titulo, aproveitamento, respondidas, acertos, erros) {
    return el('div', {},
        el('div', { class: 'indicador-cabecalho' },
            el('strong', { text: titulo }),
            el('span', { text: `${aproveitamento}%` })
        ),
        el('div', { class: 'barra' },
            el('div', {
                class: 'barra-preenchimento',
                style: `width:${Math.max(0, Math.min(100, aproveitamento))}%`
            })
        ),
        el('small', {
            text: `Respondidas: ${respondidas} | Acertos: ${acertos} | Erros: ${erros}`
        })
    );
}

function renderizarSessoes(sessoes) {
    const container = $('sessoesRecentes');
    container.replaceChildren();

    if (!sessoes || sessoes.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma sessão registrada. Comece a estudar para acompanhar seu histórico.'
        }));
        return;
    }

    sessoes.forEach(sessao => {
        const duracao = sessao.duracao_segundos
            ? ` · ${formatarTempo(sessao.duracao_segundos)}`
            : '';

        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', {
                    class: 'titulo',
                    text: `${ROTULOS_TIPO[sessao.tipo] || sessao.tipo} · ${sessao.respondidas} questões`
                }),
                el('div', {
                    class: 'detalhe',
                    text: `${formatarData(sessao.finalizada_em || sessao.iniciada_em)}${duracao}`
                })
            ),
            el('span', {
                class: `status-pill ${sessao.respondidas === 0
                    ? ''
                    : sessao.aproveitamento >= 60 ? 'acerto' : 'erro'}`,
                text: sessao.respondidas > 0
                    ? `${sessao.aproveitamento}%`
                    : 'sem respostas'
            })
        ));
    });
}

function renderizarDiarioErros(lista) {
    const container = $('diarioErros');
    if (!container) return;
    container.replaceChildren();

    if (!lista || lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhum erro registrado ainda.'
        }));
        return;
    }

    const agrupado = {};
    lista.forEach(q => {
        const chave = `${q.disciplina} — ${q.assunto}`;
        if (!agrupado[chave]) agrupado[chave] = 0;
        agrupado[chave]++;
    });

    Object.entries(agrupado).forEach(([chave, total]) => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: chave }),
                el('div', { class: 'detalhe', text: `${total} erro(s)` })
            )
        ));
    });
}

function renderizarHeatmap(lista) {
    const container = $('heatmapAtividade');
    if (!container) return;
    container.replaceChildren();

    const mapa = {};
    (lista || []).forEach(i => { mapa[i.dia] = i.total; });

    const hoje = new Date();
    for (let i = 89; i >= 0; i--) {
        const d = new Date(hoje);
        d.setDate(d.getDate() - i);
        const iso = d.toISOString().slice(0, 10);
        const total = mapa[iso] || 0;
        const intensidade = total === 0 ? 0
            : total < 5 ? 1 : total < 15 ? 2 : 3;
        const celula = el('div', {
            title: `${iso}: ${total} questões`,
            style: `width:12px;height:12px;border-radius:2px;background:var(--heat-${intensidade})`
        });
        container.append(celula);
    }
}

function renderizarContagemProva() {
    const container = $('contagemProva');
    if (!container) return;
    container.replaceChildren();

    const dataProva = localStorage.getItem('dataProva');
    if (!dataProva) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Defina a data da prova no plano de estudo.'
        }));
        return;
    }

    const hoje = new Date();
    const prova = new Date(dataProva + 'T00:00:00');
    const dias = Math.ceil((prova - hoje) / (1000 * 60 * 60 * 24));

    container.append(el('div', { class: 'linha-simples' },
        el('div', {},
            el('div', { class: 'titulo', text: dias >= 0 ? `${dias} dias restantes` : 'Prova passou' }),
            el('div', { class: 'detalhe', text: `Data: ${dataProva}` })
        )
    ));
}

function renderizarErrosPorTipo(lista) {
    const container = $('errosPorTipo');
    if (!container) return;
    container.replaceChildren();

    if (!lista || lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhum erro classificado ainda.'
        }));
        return;
    }

    lista.forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: item.tipo }),
                el('div', { class: 'detalhe', text: `${item.total} erro(s)` })
            )
        ));
    });
}

function renderizarTempoEstudo(lista) {
    const container = $('tempoEstudo');
    if (!container) return;
    container.replaceChildren();

    if (!lista || lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhum tempo registrado ainda.'
        }));
        return;
    }

    lista.forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: item.dia }),
                el('div', {
                    class: 'detalhe',
                    text: formatarTempo(item.segundos || 0)
                })
            )
        ));
    });
}

$('btnContinuarEstudo').addEventListener('click', () => mostrarView('estudar'));

document.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;

    const sessaoAtiva = estado.sessao && !estado.sessao.finalizada;
    if (!sessaoAtiva) return;

    const tecla = e.key.toLowerCase();

    if (['a', 'b', 'c', 'd', 'e'].includes(tecla)) {
        const idx = 'abcde'.indexOf(tecla);
        const opcoes = document.querySelectorAll('.sessao .opcao:not(.desabilitada)');
        if (opcoes[idx]) {
            opcoes[idx].click();
            e.preventDefault();
        }
    }

    if (tecla === 'enter') {
        const btn = document.querySelector('.sessao .botao.primario, .sessao button[data-acao="confirmar"]');
        if (btn) { btn.click(); e.preventDefault(); }
    }
});

$('btnExportarFicha')?.addEventListener('click', async () => {
    try {
        const diario = await API.diarioErros();
        const grupos = {};
        (diario || []).forEach(q => {
            const chave = `${q.disciplina} — ${q.assunto}`;
            if (!grupos[chave]) grupos[chave] = 0;
            grupos[chave]++;
        });

        const linhas = Object.entries(grupos)
            .sort((a, b) => b[1] - a[1])
            .map(([chave, total]) => `<li>${chave}: ${total} erro(s)</li>`)
            .join('');

        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ficha</title></head><body>
            <h1>Ficha de estudo — pontos fracos</h1>
            <ul>${linhas}</ul>
        </body></html>`;

        const ok = await API.exportarPDF(html);
        if (ok) alert('Ficha exportada.');
    } catch (erro) {
        alert(erro.message);
    }
});

$('btnRevisarHoje').addEventListener('click', () => {
    mostrarView('revisoes');
    iniciarRevisao();
});


// ------------------------------------------------------
// CARREGAMENTO GERAL
// ------------------------------------------------------

async function carregarQuestoes() {
    // A listagem completa fica no processo principal e é paginada por filtro.
    // Aqui só vêm as opções dos filtros e o total do banco.
    try {
        estado.filtrosBanco = await API.filtrosBanco();
    } catch (erro) {
        console.error('Erro ao carregar filtros do banco:', erro);
    }
    estado.questoes = [];
    estado.questoesDetalhes.clear();

    try {
        const difs = await API.dificuldadeQuestoes();
        estado.dificuldade = {};
        difs.forEach(d => {
            const taxa = d.total > 0 ? d.acertos / d.total : 1;
            estado.dificuldade[d.questao_id] = taxa >= 0.7
                ? 'facil'
                : taxa >= 0.4 ? 'media' : 'dificil';
        });
    } catch (erro) {
        estado.dificuldade = {};
    }

    $('sidebarResumo').textContent =
        `${estado.filtrosBanco?.total || 0} questões no banco`;
    preencherBancasBanco();
    preencherAnosBanco();
    preencherSecoesBanco();
    preencherFiltrosCargoOrgao('banco');
}

async function garantirDetalhesQuestoes(ids) {
    const faltam = [...new Set(ids)]
        .filter(id => Number.isInteger(id) && !estado.questoesDetalhes.has(id));
    if (faltam.length === 0) return;

    try {
        const lista = await API.questoesPorIds(faltam);
        for (const questao of lista) {
            estado.questoesDetalhes.set(questao.id, questao);
        }
    } catch (erro) {}
}

async function carregarFiltros() {
    estado.filtros = await API.filtrosEstudo();

    preencherDisciplinasEstudo();
    preencherDisciplinasSimulado();
    preencherDisciplinasBanco();
}

function atualizarPlanoProva() {
    const input = $('dataProva');
    const texto = $('planoProvaTexto');
    if (!input || !texto) return;

    const salvo = localStorage.getItem('dataProva');
    if (salvo && !input.value) input.value = salvo;

    const dataStr = input.value;
    if (!dataStr) {
        texto.textContent = 'Defina a data da prova para ver o plano.';
        return;
    }

    localStorage.setItem('dataProva', dataStr);

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const prova = new Date(dataStr + 'T00:00:00');
    const dias = Math.ceil((prova - hoje) / (1000 * 60 * 60 * 24));

    if (dias < 0) {
        texto.textContent = 'A data da prova já passou.';
        return;
    }

    const pendentes = Number($('statPendentes')?.textContent || 0);
    const porDia = dias > 0 ? Math.ceil(pendentes / dias) : pendentes;
    texto.textContent = `Faltam ${dias} dia(s). Sugestão: ${porDia} questões por dia para cobrir ${pendentes} pendentes.`;
}

async function recarregarTudo() {
    await Promise.all([carregarQuestoes(), carregarFiltros()]);
    preencherAssuntosBanco();
    await carregarPainel();
    atualizarPlanoProva();

    if (document.querySelector('.view.ativa')?.dataset.panel === 'banco') {
        renderizarBanco();
    }

    if (document.querySelector('.view.ativa')?.dataset.panel === 'admin') {
        renderizarAdmin();
    }
}


