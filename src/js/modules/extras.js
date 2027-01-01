// ------------------------------------------------------
// INICIALIZAÇÃO
// ------------------------------------------------------

async function iniciar() {
    atualizarTipo();

    try {
        await carregarFlashcardsUsuario();
        await recarregarTudo();
        // As listas de estudo e do banco são montadas ao abrir cada tela
        // (mostrarView); montar todas na abertura atrasava o início.
        atualizarCartaoRetomarSessao();
        carregarCadernos();
    } catch (erro) {
        console.error('Erro na inicialização:', erro);
    }
}

iniciar();


// ------------------------------------------------------
// GRÁFICO DE EVOLUÇÃO
// ------------------------------------------------------

function renderizarGraficoEvolucao(relatorio) {
    const container = $('graficoEvolucao');
    if (!container) return;
    container.replaceChildren();
    const dias = relatorio?.dias || [];
    if (dias.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Sem respostas nos últimos 7 dias.'
        }));
        return;
    }
    const maximo = Math.max(1, ...dias.map(d => d.respondidas));
    dias.forEach(dia => {
        const temRespostas = dia.respondidas > 0;
        const altura = temRespostas
            ? Math.max(4, Math.round((80 * dia.respondidas) / maximo))
            : 0;
        const acertoAltura = temRespostas
            ? Math.round((80 * dia.acertos) / maximo)
            : 0;
        const coluna = el('div', { class: 'grafico-dia', title: `${dia.dia}: ${dia.respondidas} respondidas, ${dia.acertos} acertos` },
            el('div', { class: 'grafico-barra' },
                el('div', { class: 'grafico-preenchimento', style: `height:${altura}px` }),
                el('div', { class: 'grafico-acertos', style: `height:${acertoAltura}px` })
            ),
            el('span', { class: 'grafico-rotulo', text: String(dia.dia).slice(8, 10) + '/' + String(dia.dia).slice(5, 7) })
        );
        container.append(coluna);
    });
}

// ------------------------------------------------------
// PLANO DE ESTUDOS
// ------------------------------------------------------

function renderizarPlano(plano) {
    estado.plano = plano;
    const meta = $('planoMetaSemanal');
    const data = $('planoDataProva');
    if (meta) meta.value = plano.metaSemanal;
    if (data) data.value = plano.dataProva || '';

    const resumo = $('planoResumo');
    if (resumo) {
        resumo.textContent = `Semana ${formatarData(plano.inicio)} a ${formatarData(plano.fim)}: `
            + `${plano.totalRespondidas} de ${plano.metaSemanal} questões (${plano.progresso}%).`
            + (plano.dataProva ? ` Prova em ${formatarData(plano.dataProva)}.` : '');
    }
    const barra = $('planoBarra');
    if (barra) barra.style.width = `${plano.progresso}%`;

    const container = $('planoDisciplinas');
    if (!container) return;
    container.replaceChildren();
    if (!plano.disciplinas || plano.disciplinas.length === 0) {
        container.append(el('p', { class: 'texto-apoio', text: 'Nenhuma disciplina disponível.' }));
        return;
    }
    plano.disciplinas.forEach(item => {
        const pesoInput = el('input', {
            type: 'number',
            min: '1',
            max: '10',
            value: String(item.peso),
            'data-peso-disciplina': item.disciplina,
            style: 'max-width:80px'
        });
        container.append(el('div', { class: 'linha-simples' },
            el('div', { style: 'flex:1' },
                el('div', { class: 'titulo', text: item.disciplina }),
                el('div', {
                    class: 'detalhe',
                    text: `${item.total} questões · meta ${item.metaSemanal} · `
                        + `${item.respondidasSemana} respondidas · `
                        + `${item.aproveitamento}% de acerto`
                }),
                el('div', { class: 'barra barra-fina' },
                    el('div', { class: 'barra-preenchimento', style: `width:${item.progresso}%` })
                )
            ),
            el('label', { class: 'campo', style: 'margin:0' },
                el('span', { text: 'Peso' }),
                pesoInput
            )
        ));
    });
}

async function carregarPlano() {
    try {
        const plano = await API.obterPlanoEstudo();
        renderizarPlano(plano);
    } catch (erro) {
        console.error('Erro ao carregar plano:', erro);
    }
}

$('btnSalvarPlano')?.addEventListener('click', async () => {
    const pesos = {};
    document.querySelectorAll('[data-peso-disciplina]').forEach(input => {
        pesos[input.dataset.pesoDisciplina] = input.value;
    });
    try {
        const plano = await API.salvarPlanoEstudo({
            metaSemanal: Number($('planoMetaSemanal')?.value) || 100,
            dataProva: $('planoDataProva')?.value || '',
            pesos
        });
        renderizarPlano(plano);
        alert('Plano salvo.');
    } catch (erro) {
        alert(erro.message);
    }
});

$('btnExportarPlano')?.addEventListener('click', async () => {
    const plano = estado.plano || await API.obterPlanoEstudo();
    const linhas = (plano.disciplinas || []).map(item =>
        `<tr><td>${escaparHtmlRelatorio(item.disciplina)}</td>`
        + `<td>${item.peso}</td><td>${item.metaSemanal}</td>`
        + `<td>${item.respondidasSemana}</td><td>${item.aproveitamento}%</td></tr>`
    ).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Plano de estudos</title>${estiloRelatorioPdf()}</head><body>
        <h1>Plano de estudos</h1>
        <p>Semana: ${escaparHtmlRelatorio(formatarData(plano.inicio))} a ${escaparHtmlRelatorio(formatarData(plano.fim))}</p>
        <p>Meta semanal: ${plano.metaSemanal} questões — progresso ${plano.progresso}% (${plano.totalRespondidas} respondidas)</p>
        ${plano.dataProva ? `<p>Data da prova: ${escaparHtmlRelatorio(formatarData(plano.dataProva))}</p>` : ''}
        <table>
            <thead><tr><th>Disciplina</th><th>Peso</th><th>Meta semanal</th><th>Respondidas</th><th>Aproveitamento</th></tr></thead>
            <tbody>${linhas || '<tr><td colspan="5">Sem disciplinas.</td></tr>'}</tbody>
        </table>
    </body></html>`;
    try {
        const ok = await API.exportarPDF(html);
        if (ok) alert('Plano exportado em PDF.');
    } catch (erro) {
        alert(erro.message);
    }
});

// ------------------------------------------------------
// RAIO-X
// ------------------------------------------------------

function renderizarListaRaioX(containerId, itens) {
    const container = $(containerId);
    if (!container) return;
    container.replaceChildren();
    if (!itens || itens.length === 0) {
        container.append(el('p', { class: 'texto-apoio', text: 'Sem dados para o filtro.' }));
        return;
    }
    itens.forEach(item => {
        const barra = el('div', { class: 'barra barra-fina' },
            el('div', { class: 'barra-preenchimento', style: `width:${Math.min(100, item.frequencia)}%` })
        );
        container.append(el('div', { class: 'linha-simples' },
            el('div', { style: 'flex:1' },
                el('div', { class: 'titulo', text: item.rotulo }),
                el('div', {
                    class: 'detalhe',
                    text: `${item.total} questão(ões) · ${item.frequencia}% do total · `
                        + `${item.respondidas} respondida(s) · `
                        + `${item.aproveitamento}% de acerto`
                }),
                barra
            )
        ));
    });
}

let raioxEventosLigados = false;

async function carregarRaioX() {
    try {
        const filtros = {
            banca: $('raioxBanca')?.value || '',
            disciplina: $('raioxDisciplina')?.value || ''
        };
        const dados = await API.obterRaioX(filtros);
        estado.raiox = dados;

        const selBanca = $('raioxBanca');
        const selDisciplina = $('raioxDisciplina');
        if (selBanca && selBanca.options.length <= 1 && dados.bancas) {
            dados.bancas.forEach(banca => selBanca.append(el('option', { value: banca, text: banca })));
        }
        if (selDisciplina && selDisciplina.options.length <= 1 && dados.disciplinas) {
            dados.disciplinas.forEach(d => selDisciplina.append(el('option', { value: d, text: d })));
        }
        if (!raioxEventosLigados) {
            raioxEventosLigados = true;
            $('raioxBanca')?.addEventListener('change', carregarRaioX);
            $('raioxDisciplina')?.addEventListener('change', carregarRaioX);
        }

        const resumo = $('raioxResumo');
        if (resumo) resumo.textContent = `${dados.totalQuestoes} questão(ões) analisada(s).`;
        renderizarListaRaioX('raioxPorBanca', dados.porBanca);
        renderizarListaRaioX('raioxPorDisciplina', dados.porDisciplina);
        renderizarListaRaioX('raioxPorAssunto', dados.porAssunto);
    } catch (erro) {
        console.error('Erro ao carregar Raio-X:', erro);
    }
}

// ------------------------------------------------------
// FLASHCARDS (grade)
// ------------------------------------------------------

function textoCloze(texto, revelar) {
    return String(texto || '').replace(/\{\{c\d*::([^}]+)\}\}/g, (_, resposta) =>
        revelar ? resposta : '[...]'
    );
}

function obterFlashcards() {
    const fixos = Array.isArray(window.FLASHCARDS) ? window.FLASHCARDS : [];
    const usuario = (estado.flashcards.usuario || []).map(item => ({
        id: `u-${item.id}`,
        usuarioId: item.id,
        area: item.area || 'Meus flashcards',
        topico: item.topico || 'Geral',
        frente: item.frente,
        cloze: Boolean(item.cloze),
        fonte: 'Meus flashcards',
        verso: { resumo: item.verso }
    }));
    return [...fixos, ...usuario];
}

async function carregarFlashcardsUsuario() {
    try {
        estado.flashcards.usuario = await API.listarFlashcardsUsuario();
    } catch (erro) {
        estado.flashcards.usuario = estado.flashcards.usuario || [];
    }
    renderizarFlashcardsUsuario();
}

function renderizarFlashcardsUsuario() {
    const container = $('flashUsuarioLista');
    if (!container) return;
    const lista = estado.flashcards.usuario || [];
    container.replaceChildren();
    if (lista.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhum flashcard próprio ainda. Crie um acima.'
        }));
        return;
    }
    lista.forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', { class: 'titulo', text: textoCloze(item.frente, false) }),
                el('div', {
                    class: 'detalhe',
                    text: `${item.area || 'Meus flashcards'} · ${item.topico || 'Geral'}${item.cloze ? ' · cloze' : ''}`
                })
            ),
            el('button', {
                type: 'button',
                class: 'botao secundario',
                text: 'Excluir',
                onclick: async () => {
                    if (!window.confirm('Excluir este flashcard?')) return;
                    try {
                        await API.excluirFlashcardUsuario(item.id);
                        await carregarFlashcardsUsuario();
                        await carregarRevisoesFlashcards();
                        preencherFiltrosFlashcards();
                        renderizarGradeFlashcards();
                    } catch (erro) {
                        alert(erro.message);
                    }
                }
            })
        ));
    });
}

$('btnSalvarFlashUsuario')?.addEventListener('click', async () => {
    const frente = ($('flashUsuarioFrente')?.value || '').trim();
    const verso = ($('flashUsuarioVerso')?.value || '').trim();
    if (!frente || !verso) {
        alert('Preencha a frente e o verso do flashcard.');
        return;
    }
    try {
        await API.salvarFlashcardUsuario({
            area: $('flashUsuarioArea')?.value || '',
            topico: $('flashUsuarioTopico')?.value || '',
            frente,
            verso,
            cloze: $('flashUsuarioCloze')?.value === '1'
        });
        $('flashUsuarioFrente').value = '';
        $('flashUsuarioVerso').value = '';
        await carregarFlashcardsUsuario();
        await carregarRevisoesFlashcards();
        preencherFiltrosFlashcards();
        renderizarGradeFlashcards();
    } catch (erro) {
        alert(erro.message);
    }
});

function flashcardsFiltrados() {
    const fc = estado.flashcards;
    const termo = (fc.busca || '').trim().toLowerCase();
    return obterFlashcards().filter(item => {
        if (fc.area && item.area !== fc.area) return false;
        if (fc.topico && item.topico !== fc.topico) return false;
        if (termo) {
            const haystack = `${item.frente} ${item.area} ${item.topico} ${item.verso?.resumo || ''} ${(item.verso?.associacoes || []).join(' ')} ${(item.verso?.contrapontos || []).join(' ')} ${item.verso?.exemplo || ''}`.toLowerCase();
            if (!haystack.includes(termo)) return false;
        }
        return true;
    });
}

function preencherFiltrosFlashcards() {
    const fc = estado.flashcards;
    const areas = new Set(obterFlashcards().map(f => f.area));
    const topicos = new Set(obterFlashcards()
        .filter(f => !fc.area || f.area === fc.area)
        .map(f => f.topico));

    const areaSel = $('flashArea');
    const topicoSel = $('flashTopico');

    const areaAtual = areaSel.value;
    areaSel.replaceChildren(el('option', { value: '', text: 'Todas as áreas' }));
    [...areas].sort((a, b) => a.localeCompare(b)).forEach(a => {
        areaSel.append(el('option', { value: a, text: a }));
    });
    areaSel.value = [...areas].includes(areaAtual) ? areaAtual : '';

    const topicoAtual = topicoSel.value;
    topicoSel.replaceChildren(el('option', { value: '', text: 'Todos os tópicos' }));
    [...topicos].sort((a, b) => a.localeCompare(b)).forEach(t => {
        topicoSel.append(el('option', { value: t, text: t }));
    });
    topicoSel.value = [...topicos].includes(topicoAtual) ? topicoAtual : '';

    fc.area = areaSel.value;
    fc.topico = topicoSel.value;
}

const FONTES_FLASHCARD = {
    'Língua Portuguesa': 'Fernando Pestana - A Gramática para Concursos.pdf',
    'Ética e Legislação': 'apostila_seduc_ce_2018.pdf',
    'Educação': 'apostila_seduc_ce_2018.pdf',
    'Linguística': 'apostila_seduc_ce_2018.pdf',
    'Literatura Brasileira': 'apostila_seduc_ce_2018.pdf'
};

function fonteDoFlashcard(item) {
    if (item && Object.prototype.hasOwnProperty.call(item, 'fonte')) {
        return item.fonte; // pode ser null (sem fonte confiável)
    }
    return FONTES_FLASHCARD[item.area] || 'material de estudo';
}

function criarFonteFlashcard(texto, bloco) {
    if (texto === null || texto === undefined || texto === '') {
        return el('span', { class: 'texto-apoio', text: 'Fonte: material de estudo' });
    }
    const container = el(bloco ? 'div' : 'div', { class: bloco ? 'flash-fonte' : 'flashcard-fonte' });
    const nomes = String(texto || '').split(';').map(s => s.trim()).filter(Boolean);
    nomes.forEach((nome, idx) => {
        const link = el('span', { class: 'fonte-link', text: nome });
        link.style.cursor = 'pointer';
        link.style.textDecoration = 'underline';
                link.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            try {
                if (window.bancoQuestoes && window.bancoQuestoes.abrirArquivo) {
                    await window.bancoQuestoes.abrirArquivo(nome);
                } else {
                    console.log('NO bancoQuestoes');
                    alert('Abertura de arquivo não disponível.');
                }
                        } catch (err) {
                alert('Não foi possível abrir o arquivo: ' + (err?.message || err));
            }
        });
        container.append(link);
        if (idx < nomes.length - 1) container.append(document.createTextNode(' ; '));
    });
    if (!bloco) {
        const prefixo = el('span', { text: 'Fonte: ' });
        container.insertBefore(prefixo, container.firstChild);
    }
    return container;
}

function criarCardFlashcard(item) {
    const card = el('div', { class: 'flashcard-item' });

    const frente = el('div', { class: 'flashcard-face flashcard-frente' });
    frente.append(
        el('span', { class: 'flashcard-area', text: item.area }),
        el('div', {
            class: 'flashcard-conceito',
            text: item.cloze ? textoCloze(item.frente, false) : item.frente
        }),
        criarFonteFlashcard(fonteDoFlashcard(item))
    );

    const verso = el('div', { class: 'flashcard-face flashcard-verso' });
    const v = item.verso || {};
    if (item.cloze) {
        verso.append(el('div', { class: 'flash-bloco' },
            el('h3', { text: 'Resposta' }),
            el('p', { text: textoCloze(item.frente, true) })
        ));
    }
    if (v.resumo) verso.append(el('div', { class: 'flash-bloco' }, el('h3', { text: 'Resumo' }), el('p', { text: item.cloze ? textoCloze(v.resumo, true) : v.resumo })));
    if (Array.isArray(v.associacoes) && v.associacoes.length) {
        const ul = el('ul', { class: 'flash-lista' });
        v.associacoes.forEach(a => ul.append(el('li', { text: a })));
        verso.append(el('div', { class: 'flash-bloco' }, el('h3', { text: 'Associações' }), ul));
    }
    if (Array.isArray(v.contrapontos) && v.contrapontos.length) {
        const ul = el('ul', { class: 'flash-lista' });
        v.contrapontos.forEach(c => ul.append(el('li', { text: c })));
        verso.append(el('div', { class: 'flash-bloco' }, el('h3', { text: 'Contrapontos' }), ul));
    }
    if (v.exemplo) {
        verso.append(el('div', { class: 'flash-bloco' }, el('h3', { text: 'Exemplo' }), el('p', { class: 'flash-exemplo', text: v.exemplo })));
    }
    verso.append(el('div', { class: 'flash-bloco' }, el('h3', { text: 'Fonte (arquivo)' }), criarFonteFlashcard(fonteDoFlashcard(item), true)));


        card.append(frente, verso);
    card.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('.fonte-link')) return;
        card.classList.toggle('virado');
    });
    return card;
}

function renderizarGradeFlashcards() {
    const fc = estado.flashcards;
    const grid = $('flashGrid');
    const contagem = $('flashContagem');
    if (!grid) return;
    grid.replaceChildren();

    const lista = flashcardsFiltrados();
    fc.lista = lista;

    if (lista.length === 0) {
        grid.append(el('div', { class: 'flash-vazio', text: 'Nenhum flashcard encontrado para os filtros selecionados.' }));
        if (contagem) contagem.textContent = '0 flashcards';
        return;
    }

    lista.forEach(item => grid.append(criarCardFlashcard(item)));
    if (contagem) contagem.textContent = `${lista.length} flashcards`;
}

async function prepararViewFlashcards() {
    const fc = estado.flashcards;
    await carregarFlashcardsUsuario();
    await carregarRevisoesFlashcards();
    const areaSel = $('flashArea');
    const topicoSel = $('flashTopico');
    const buscaInput = $('flashBusca');

    if (areaSel) areaSel.value = fc.area || '';
    if (topicoSel) topicoSel.value = fc.topico || '';
    if (buscaInput) buscaInput.value = fc.busca || '';

    preencherFiltrosFlashcards();

    fc.area = areaSel ? areaSel.value : '';
    fc.topico = topicoSel ? topicoSel.value : '';
    fc.busca = buscaInput ? buscaInput.value : '';

    renderizarGradeFlashcards();
}



const flashAreaEl = $('flashArea');
if (flashAreaEl) {
    flashAreaEl.addEventListener('change', () => {
        const fc = estado.flashcards;
        fc.area = flashAreaEl.value;
        fc.topico = '';
        preencherFiltrosFlashcards();
        const ts = $('flashTopico');
        if (ts) ts.value = '';
        fc.topico = ts ? ts.value : '';
        fc.busca = $('flashBusca') ? $('flashBusca').value : fc.busca;
        renderizarGradeFlashcards();
    });
}

const flashTopicoEl = $('flashTopico');
if (flashTopicoEl) {
    flashTopicoEl.addEventListener('change', () => {
        const fc = estado.flashcards;
        fc.topico = flashTopicoEl.value;
        renderizarGradeFlashcards();
    });
}

const flashBuscaEl = $('flashBusca');
if (flashBuscaEl) {
    flashBuscaEl.addEventListener('input', () => {
        const fc = estado.flashcards;
        fc.busca = flashBuscaEl.value;
        renderizarGradeFlashcards();
    });
}

// ------------------------------------------------------
// REVISÃO ESPAÇADA DE FLASHCARDS
// ------------------------------------------------------

function dataLocalHoje() {
    const agora = new Date();
    return [
        agora.getFullYear(),
        String(agora.getMonth() + 1).padStart(2, '0'),
        String(agora.getDate()).padStart(2, '0')
    ].join('-');
}

const LIMITE_NOVOS_FLASHCARDS_DIA = 10;

async function carregarRevisoesFlashcards() {
    const fc = estado.flashcards;
    try {
        fc.revisoes = await API.revisoesFlashcards();
    } catch (erro) {
        fc.revisoes = [];
    }
    const resumo = flashcardsHoje();
    const span = $('flashRevisaoPendentes');
    if (span) span.textContent = String(resumo.pendentes);
    return resumo;
}

function flashcardsHoje() {
    const fc = estado.flashcards;
    const hoje = dataLocalHoje();
    const mapa = new Map(fc.revisoes.map(r => [r.flashcard_id, r]));
    const revisoes = [];
    const novos = [];

    for (const item of obterFlashcards()) {
        const rev = mapa.get(item.id);
        if (!rev) {
            novos.push(item);
            continue;
        }
        if (!rev.proxima_revisao || rev.proxima_revisao <= hoje) {
            revisoes.push(item);
        }
    }

    // Flashcards próprios entram antes dos fixos na fila de novos.
    novos.sort((a, b) =>
        Number(String(b.id).startsWith('u-')) - Number(String(a.id).startsWith('u-'))
    );

    const novosHoje = fc.revisoes.filter(rev =>
        Number(rev.total_revisoes) === 1 && rev.ultima_revisao_local === hoje
    ).length;
    const vagasNovos = Math.max(0, LIMITE_NOVOS_FLASHCARDS_DIA - novosHoje);
    const novosDoDia = novos.slice(0, vagasNovos);

    return {
        revisoes: revisoes.length,
        novos: novosDoDia.length,
        pendentes: revisoes.length + novosDoDia.length,
        fila: [...revisoes, ...novosDoDia]
    };
}

function flashcardsParaRevisarHoje() {
    return flashcardsHoje().fila;
}

function renderizarRevisaoFlashcard() {
    const fc = estado.flashcards;
    const area = $('flashRevisaoArea');
    const cartao = $('flashRevisaoCartao');
    const contagem = $('flashRevisaoContagem');
    if (!area || !cartao) return;

    if (fc.filaRevisao.length === 0 || fc.revisaoIndice >= fc.filaRevisao.length) {
        area.replaceChildren(el('p', {
            class: 'texto-apoio',
            text: 'Revisão de hoje concluída!'
        }));
        if (contagem) contagem.textContent = 'Concluído';
        carregarRevisoesFlashcards();
        return;
    }

    const item = fc.filaRevisao[fc.revisaoIndice];
    if (contagem) {
        contagem.textContent = `${fc.revisaoIndice + 1} de ${fc.filaRevisao.length}`;
    }

    const verso = item.verso || {};
    const conteudo = el('div', { class: 'flash-revisao-item' },
        el('span', { class: 'flashcard-area', text: item.area }),
        el('div', {
            class: 'flashcard-conceito',
            text: item.cloze ? textoCloze(item.frente, fc.revisaoRevelada) : item.frente
        })
    );

    if (fc.revisaoRevelada) {
        if (verso.resumo) {
            conteudo.append(el('div', { class: 'flash-bloco' },
                el('h3', { text: 'Resumo' }),
                el('p', { text: item.cloze ? textoCloze(verso.resumo, true) : verso.resumo })
            ));
        }
        conteudo.append(el('div', { class: 'acoes-cartao' },
            el('button', {
                type: 'button', class: 'botao', text: 'Acertei',
                onclick: () => responderRevisaoFlashcard(true)
            }),
            el('button', {
                type: 'button', class: 'botao secundario', text: 'Errei',
                onclick: () => responderRevisaoFlashcard(false)
            })
        ));
    } else {
        conteudo.append(el('div', { class: 'acoes-cartao' },
            el('button', {
                type: 'button', class: 'botao', text: 'Mostrar resposta',
                onclick: () => {
                    fc.revisaoRevelada = true;
                    renderizarRevisaoFlashcard();
                }
            })
        ));
    }

    area.replaceChildren(conteudo);
}

async function responderRevisaoFlashcard(acertou) {
    const fc = estado.flashcards;
    const item = fc.filaRevisao[fc.revisaoIndice];
    if (!item) return;

    try {
        await API.responderFlashcard({ id: item.id, acertou });
    } catch (erro) {
        alert(erro.message);
        return;
    }

    fc.revisaoIndice++;
    fc.revisaoRevelada = false;
    await carregarRevisoesFlashcards();
    renderizarRevisaoFlashcard();
}

$('btnRevisarFlashcards')?.addEventListener('click', async () => {
    const fc = estado.flashcards;
    await carregarFlashcardsUsuario();
    await carregarRevisoesFlashcards();
    fc.filaRevisao = flashcardsHoje().fila;
    fc.revisaoIndice = 0;
    fc.revisaoRevelada = false;
    $('flashRevisaoCartao').hidden = false;
    renderizarRevisaoFlashcard();
});

// ------------------------------------------------------
// EXPORTAR LISTA DE ERROS
// ------------------------------------------------------

const btnExportarErros = $('btnExportarErros');

if (btnExportarErros) {
    btnExportarErros.addEventListener('click', async () => {
        const rotulo = btnExportarErros.textContent;
        btnExportarErros.disabled = true;
        btnExportarErros.textContent = 'Exportando...';

        try {
            const resultado = await API.exportarErros();

            if (!resultado.cancelado) {
                alert(
                    `Lista exportada com ${resultado.total} questões.\n`
                    + resultado.caminho
                );
            }
        } catch (erro) {
            alert(erro.message);
        } finally {
            btnExportarErros.disabled = false;
            btnExportarErros.textContent = rotulo;
        }
    });
}

// ------------------------------------------------------
// ATALHOS DE TECLADO NA SESSÃO DE ESTUDO
// ------------------------------------------------------

document.addEventListener('keydown', (evento) => {
    if (evento.ctrlKey || evento.metaKey || evento.altKey) return;

    const viewEstudar = $('view-estudar');

    if (!viewEstudar || !viewEstudar.classList.contains('ativa')) return;

    const sessao = estado.sessao;

    if (!sessao || sessao.finalizada) return;

    const alvo = evento.target;

    if (alvo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) {
        if (!(alvo.type === 'radio' || alvo.type === 'checkbox')) return;
    }

    const questao = sessao.questoes[sessao.indice];

    if (!questao) return;

    const respondida = sessao.respostas.get(questao.id);

    if (!respondida) {
        const tecla = evento.key.toUpperCase();
        const numero = Number(evento.key);

        let valor = null;

        if (questao.tipo === 'certo_errado') {
            if (numero === 1) valor = 'Certo';
            if (numero === 2) valor = 'Errado';
        } else if (/^[A-E]$/.test(tecla)) {
            valor = tecla;
        } else if (numero >= 1 && numero <= 5) {
            valor = String.fromCharCode(64 + numero);
        }

        if (valor) {
            const input = document.querySelector(
                `#estudoAlternativas input[value="${valor}"]`
            );

            if (input) {
                evento.preventDefault();
                input.checked = true;
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }

            return;
        }

        if (evento.key === 'Enter') {
            evento.preventDefault();
            const confirmar = $('btnConfirmarEstudo');

            if (confirmar && !confirmar.disabled) confirmar.click();
        }

        return;
    }

    if (evento.key === 'Enter' || evento.key === 'ArrowRight') {
        evento.preventDefault();
        avancarEstudo();
    }
});

$('dataProva')?.addEventListener('change', atualizarPlanoProva);

$('btnExportarAnki')?.addEventListener('click', async () => {
    const flashcards = obterFlashcards();
    const linhas = ['"Frente";"Verso"'];

    flashcards.forEach(fc => {
        const frente = String(fc.frente || '').replace(/"/g, '""');
        const verso = String(fc.verso?.resumo || '').replace(/"/g, '""');
        linhas.push(`"${frente}";"${verso}"`);
    });

    try {
        const ok = await API.salvarTexto('flashcards-anki.csv', linhas.join('\n') + '\n');
        if (ok) alert('Exportado para Anki.');
    } catch (erro) {
        alert(erro.message);
    }
});

$('btnProvaReal')?.addEventListener('click', () => {
    document.body.classList.toggle('prova-real');
    localStorage.setItem(
        'provaReal',
        document.body.classList.contains('prova-real') ? '1' : '0'
    );
});

if (localStorage.getItem('provaReal') === '1') {
    document.body.classList.add('prova-real');
}

let pomodoroIntervalo = null;
let pomodoroSegundos = 25 * 60;
let pomodoroModo = 'estudo';

$('btnPomodoro')?.addEventListener('click', () => {
    const span = $('pomodoroTimer');
    if (pomodoroIntervalo) {
        clearInterval(pomodoroIntervalo);
        pomodoroIntervalo = null;
        span.hidden = true;
        return;
    }

    span.hidden = false;
    pomodoroSegundos = 25 * 60;
    pomodoroModo = 'estudo';

    pomodoroIntervalo = setInterval(() => {
        pomodoroSegundos--;
        const m = String(Math.floor(pomodoroSegundos / 60)).padStart(2, '0');
        const s = String(pomodoroSegundos % 60).padStart(2, '0');
        span.textContent = `${m}:${s}`;

        if (pomodoroSegundos <= 0) {
            if (pomodoroModo === 'estudo') {
                alert('Hora da pausa de 5 minutos!');
                pomodoroModo = 'pausa';
                pomodoroSegundos = 5 * 60;
            } else {
                alert('Pausa encerrada. Volte a estudar!');
                pomodoroModo = 'estudo';
                pomodoroSegundos = 25 * 60;
            }
        }
    }, 1000);
});

$('btnFocoEstudo')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
    } else {
        document.exitFullscreen?.();
    }
});

$('btnSelecionarCSV')?.addEventListener('click', async () => {
    btnSelecionarCSV.disabled = true;
    definirMensagem(mensagemImportacao, 'Aguardando seleção do arquivo...');

    try {
        const caminho = await API.selecionarCSV();

        if (!caminho) {
            definirMensagem(mensagemImportacao, 'Seleção cancelada.');
            return;
        }

        definirMensagem(mensagemImportacao, 'Processando CSV. Aguarde...');

        const resultado = await API.processarCSV(caminho);

        if (resultado.erro) {
            throw new Error(resultado.erro);
        }

        estado.importadas = resultado.questoes || [];
        estado.importadas.forEach(q => { q.selecionada = false; });
        aplicarPadroesImportacao();

        const ignoradas = Number(resultado.ignoradas || 0);

        definirMensagem(
            mensagemImportacao,
            `CSV processado: ${resultado.total_questoes} questões.`
            + (ignoradas > 0
                ? ` ${ignoradas} linha(s) ignorada(s) por formato inválido.`
                : ''),
            'sucesso'
        );

        const painelPrevia = $('painelPrevia');
        if (estado.importadas.length > 0) {
            painelPrevia.hidden = false;
            renderizarListaImportadas();
            atualizarContadorSelecao();
        } else {
            painelPrevia.hidden = true;
        }
    } catch (erro) {
        console.error(erro);
        definirMensagem(mensagemImportacao, `Erro no processamento: ${erro.message}`, 'erro');
    } finally {
        btnSelecionarCSV.disabled = false;
    }
});

$('btnSincronizarGoogleDrive')?.addEventListener('click', async () => {
    try {
        const res = await API.sincronizarGoogleDrive();
        if (res.ok) {
            definirMensagem(
                $('adminBackupMensagem'),
                `${res.copiados} backup(s) sincronizado(s) no Google Drive: ${res.destino}`,
                'sucesso'
            );
        } else {
            definirMensagem(
                $('adminBackupMensagem'),
                res.motivo,
                'erro'
            );
        }
    } catch (erro) {
        definirMensagem($('adminBackupMensagem'), erro.message, 'erro');
    }
});

$('btnRestaurarBackupArquivo')?.addEventListener('click', async () => {
    if (!confirm('Restaurar um backup substitui o banco atual. Continuar?')) {
        return;
    }

    try {
        const res = await API.restaurarBackupArquivo();
        if (res && res.ok) {
            definirMensagem($('adminBackupMensagem'), 'Backup restaurado. Recarregando...', 'sucesso');
            await recarregarTudo();
        } else {
            definirMensagem($('adminBackupMensagem'), 'Restauração cancelada.', 'erro');
        }
    } catch (erro) {
        definirMensagem($('adminBackupMensagem'), erro.message, 'erro');
    }
});

$('btnRestaurarBackup')?.addEventListener('click', async () => {
    const caminho = $('adminBackupSelect')?.value;

    if (!caminho) {
        definirMensagem($('adminBackupMensagem'), 'Selecione um backup.', 'erro');
        return;
    }

    if (!confirm('Restaurar este backup? O banco atual será substituído.')) {
        return;
    }

    try {
        await API.restaurarBackup(caminho);
        definirMensagem($('adminBackupMensagem'), 'Backup restaurado. Recarregando...', 'sucesso');
        await recarregarTudo();
    } catch (erro) {
        definirMensagem($('adminBackupMensagem'), erro.message, 'erro');
    }
});

$('btnNormalizarDisciplinas')?.addEventListener('click', async () => {
    try {
        await API.normalizarDisciplinas();
        definirMensagem(
            $('adminNormalizarMensagem'),
            'Disciplinas padronizadas.',
            'sucesso'
        );
        await recarregarTudo();
    } catch (erro) {
        definirMensagem($('adminNormalizarMensagem'), erro.message, 'erro');
    }
});

$('btnGerarTags')?.addEventListener('click', async () => {
    const stop = new Set([
        'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na',
        'nos', 'nas', 'para', 'por', 'com', 'sem', 'que', 'qual', 'quais',
        'como', 'sobre', 'entre', 'ate', 'apos', 'ante', 'perante',
        'uma', 'um', 'umas', 'uns', 'ao', 'aos', 'pela', 'pelo',
        'esta', 'este', 'estas', 'estes', 'essa', 'esse', 'essas', 'esses',
        'ser', 'ter', 'estar', 'foi', 'sao', 'era', 'sua', 'seu',
        'mais', 'menos', 'muito', 'pouco', 'todo', 'toda', 'todos',
        'todas', 'qualquer', 'cada', 'outro', 'outra', 'outros', 'outras'
    ]);

    let processadas = 0;
    const todasQuestoes = await API.listarLeves();
    for (const q of todasQuestoes) {
        if (q.tags) continue;

        const texto = `${q.enunciado || ''} ${q.disciplina || ''} ${q.assunto || ''}`
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9\s]/g, ' ');

        const contagem = {};
        texto.split(/\s+/).forEach(p => {
            if (p.length < 4) return;
            if (stop.has(p)) return;
            contagem[p] = (contagem[p] || 0) + 1;
        });

        const tags = Object.entries(contagem)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([p]) => p)
            .join(', ');

        if (tags) {
            await API.atualizarTags(q.id, tags);
            q.tags = tags;
            processadas++;
        }
    }

    definirMensagem(
        $('adminTagsMensagem'),
        `${processadas} questão(ões) taggeada(s).`,
        'sucesso'
    );
});

$('btnCriarSnapshot')?.addEventListener('click', async () => {
    try {
        const resultado = await API.criarSnapshot();
        await carregarSnapshotsAdmin();
        alert(resultado && resultado.criado === false
            ? 'Já existe um snapshot atualizado. Nada foi criado.'
            : 'Snapshot criado.');
    } catch (erro) {
        alert(erro.message);
    }
});

$('btnExportarBanco')?.addEventListener('click', async () => {
    try {
        const ok = await API.exportarBanco();
        definirMensagem(
            $('adminBancoMensagem'),
            ok ? 'Banco exportado com sucesso.' : 'Exportação cancelada.',
            ok ? 'sucesso' : 'erro'
        );
    } catch (erro) {
        definirMensagem($('adminBancoMensagem'), erro.message, 'erro');
    }
});

$('btnImportarBanco')?.addEventListener('click', async () => {
    if (!confirm('Importar um banco substitui o atual. Continuar?')) {
        return;
    }

    try {
        const ok = await API.importarBanco();
        if (ok) {
            definirMensagem($('adminBancoMensagem'), 'Banco importado. Reiniciando...', 'sucesso');
        } else {
            definirMensagem($('adminBancoMensagem'), 'Importação cancelada.', 'erro');
        }
    } catch (erro) {
        definirMensagem($('adminBancoMensagem'), erro.message, 'erro');
    }
});

