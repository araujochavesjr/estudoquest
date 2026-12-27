// ------------------------------------------------------
// REVISÕES
// ------------------------------------------------------

async function carregarRevisoes() {
    try {
        const [hoje, todas] = await Promise.all([
            API.listarRevisoes({}),
            API.listarRevisoes({ incluirFuturas: true })
        ]);

        estado.revisoes.hoje = hoje;
        estado.revisoes.futuras = todas;

        preencherFiltrosRevisoes();

        $('revisoesHojeContagem').textContent = hoje.length;
        $('revisoesAgendadasContagem').textContent = todas.length;

        const selo = $('seloRevisoes');
        selo.hidden = hoje.length === 0;
        selo.textContent = hoje.length;

        renderizarRevisoesHoje(hoje);
        renderizarRevisoesFuturas(todas);

        $('btnRevisarAgora').disabled = hoje.length === 0;

    } catch (erro) {
        console.error('Erro ao carregar revisões:', erro);
    }
}

function todasRevisoes() {
    return [...(estado.revisoes.hoje || []), ...(estado.revisoes.futuras || [])];
}

function preencherFiltrosRevisoes() {
    const todas = todasRevisoes();
    const disciplinas = new Set(todas.map(r => r.disciplina));
    const assuntos = new Set(todas.map(r => r.assunto || 'Geral'));
    const bancas = new Set(todas.map(r => r.banca).filter(Boolean));
    const anos = new Set(todas.map(r => r.ano).filter(Boolean).map(String));
    const secoes = new Set(todas.map(r => r.secao || 'Sem origem'));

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

    setOpts('revisoesDisciplina', disciplinas, 'Todas');
    setOpts('revisoesAssunto', assuntos, 'Todos');
    setOpts('revisoesBanca', bancas, 'Todas');
    setOpts('revisoesAno', anos, 'Todos');
    setOpts('revisoesSecao', secoes, 'Todas');
    preencherFiltrosCargoOrgao('revisoes', todas);
}

function revisoesFiltradas(lista) {
    const busca = ($('revisoesBusca')?.value || '').trim().toLowerCase();
    const disciplina = $('revisoesDisciplina')?.value || '';
    const assunto = $('revisoesAssunto')?.value || '';
    const tipo = $('revisoesTipo')?.value || '';
    const banca = $('revisoesBanca')?.value || '';
    const ano = $('revisoesAno')?.value || '';
    const secao = $('revisoesSecao')?.value || '';
    const cargo = $('revisoesCargo')?.value || '';
    const orgao = $('revisoesOrgao')?.value || '';
    const dificuldade = $('revisoesDificuldade')?.value || '';
    const favoritas = $('revisoesFavoritas')?.value === '1';
    const status = $('revisoesStatus')?.value || 'todas';

    return (lista || []).filter(item => {
        if (disciplina && item.disciplina !== disciplina) return false;
        if (assunto && (item.assunto || 'Geral') !== assunto) return false;
        if (tipo && item.tipo !== tipo) return false;
        if (banca && item.banca !== banca) return false;
        if (ano && String(item.ano || '') !== ano) return false;
        if (secao && (item.secao || 'Sem origem') !== secao) return false;
        if (cargo && item.cargo !== cargo) return false;
        if (orgao && (item.instituicao || item.orgao) !== orgao) return false;
        if (!combinaDificuldadeFiltro(item.dificuldade_usuario, dificuldade)) return false;
        if (!combinaFavoritaFiltro(item.favorita, favoritas)) return false;
        if (busca && !String(item.enunciado || '').toLowerCase().includes(busca)) return false;
        if (status === 'acertos' && item.ultimo_resultado !== 1) return false;
        if (status === 'erros' && item.ultimo_resultado !== 0) return false;
        return true;
    });
}

function renderizarRevisoesHoje(lista) {
    const container = $('listaRevisoes');
    container.replaceChildren();

    const filtrada = revisoesFiltradas(lista);

    if (filtrada.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma revisão pendente para hoje. '
                + 'Responda questões novas para alimentar o ciclo.'
        }));
        return;
    }

        filtrada.forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', {
                    class: 'titulo',
                    text: `${item.disciplina} — ${item.assunto}`
                }),
                el('div', {
                    class: 'detalhe',
                    text: `${item.ultimo_resultado === 1 ? 'Último resultado: acerto' : 'Último resultado: erro'} · `
                        + `${item.total_revisoes} revisões`
                })
            ),
            el('span', {
                class: `status-pill ${item.ultimo_resultado === 1 ? 'acerto' : 'erro'}`,
                text: `vencida em ${formatarData(item.proxima_revisao)}`
            })
        ));
    });
}

function renderizarRevisoesFuturas(lista) {
    const container = $('revisoesAgendadas');
    container.replaceChildren();

    const filtrada = revisoesFiltradas(lista);

    if (filtrada.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhuma revisão agendada ainda.'
        }));
        return;
    }

    filtrada.slice(0, 40).forEach(item => {
        container.append(el('div', { class: 'linha-simples' },
            el('div', {},
                el('div', {
                    class: 'titulo',
                    text: `${item.disciplina} — ${item.assunto}`
                }),
                el('div', {
                    class: 'detalhe',
                    text: `Intervalo atual: ${item.intervalo_dias} dia(s)`
                })
            ),
            el('span', { class: 'status-pill', text: formatarData(item.proxima_revisao) })
        ));
    });
}

async function iniciarRevisao() {
    try {
        const dados = await API.iniciarSessao({
            tipo: 'revisao',
            modo: 'revisao',
            quantidade: 20
        });

        mostrarView('estudar');
        abrirSessaoEstudo(dados);
    } catch (erro) {
        alert(erro.message);
    }
}

$('btnRevisarAgora').addEventListener('click', iniciarRevisao);

['revisoesBusca'].forEach(id => {
    $(id)?.addEventListener('input', () => {
        renderizarRevisoesHoje(estado.revisoes.hoje || []);
        renderizarRevisoesFuturas(estado.revisoes.futuras || []);
    });
});

['revisoesDisciplina', 'revisoesAssunto', 'revisoesTipo', 'revisoesBanca', 'revisoesAno', 'revisoesSecao', 'revisoesCargo', 'revisoesOrgao', 'revisoesDificuldade', 'revisoesFavoritas', 'revisoesStatus'].forEach(id => {
    $(id)?.addEventListener('change', () => {
        renderizarRevisoesHoje(estado.revisoes.hoje || []);
        renderizarRevisoesFuturas(estado.revisoes.futuras || []);
    });
});

$('btnRevisoesLimparFiltros')?.addEventListener('click', () => {
    if ($('revisoesBusca')) $('revisoesBusca').value = '';
    ['revisoesDisciplina', 'revisoesAssunto', 'revisoesTipo', 'revisoesBanca', 'revisoesAno', 'revisoesSecao', 'revisoesCargo', 'revisoesOrgao', 'revisoesDificuldade', 'revisoesFavoritas', 'revisoesStatus'].forEach(id => {
        if ($(id)) $(id).value = '';
    });
    if ($('revisoesStatus')) $('revisoesStatus').value = 'todas';
    renderizarRevisoesHoje(estado.revisoes.hoje || []);
    renderizarRevisoesFuturas(estado.revisoes.futuras || []);
});


// ------------------------------------------------------
// BANCO DE QUESTÕES
// ------------------------------------------------------

function preencherDisciplinasBanco() {
    const select = $('bancoDisciplina');
    const valor = select.value;

    select.replaceChildren(el('option', { value: '', text: 'Todas' }));

    estado.filtros
        .map(item => item.disciplina)
        .sort((a, b) => a.localeCompare(b))
        .forEach(disciplina => {
            select.append(el('option', { value: disciplina, text: disciplina }));
        });

    select.value = valor;
}

function preencherAssuntosBanco() {
    const select = $('bancoAssunto');
    const valor = select.value;
    const disciplina = $('bancoDisciplina').value;

    const assuntos = new Set();
    if (disciplina) {
        (estado.filtros || []).forEach(item => {
            if (item.disciplina !== disciplina) return;
            (item.assuntos || []).forEach(a => assuntos.add(a.assunto || 'Geral'));
        });
    }

    const fragmento = document.createDocumentFragment();
    fragmento.append(el('option', { value: '', text: 'Todos' }));
    [...assuntos].sort((a, b) => a.localeCompare(b)).forEach(a => {
        fragmento.append(el('option', { value: a, text: a }));
    });
    select.replaceChildren(fragmento);
    select.value = [...assuntos].includes(valor) ? valor : '';
}

function preencherBancasBanco() {
    const select = $('bancoBanca');
    const valor = select.value;
    const bancas = new Set();
    (estado.filtrosBanco?.bancas || []).forEach(b => bancas.add(b));
    select.replaceChildren(el('option', { value: '', text: 'Todas' }));
    [...bancas].sort((a, b) => a.localeCompare(b)).forEach(b => {
        select.append(el('option', { value: b, text: b }));
    });
    select.value = [...bancas].includes(valor) ? valor : '';
}

function preencherAnosBanco() {
    const select = $('bancoAno');
    const valor = select.value;
    const anos = new Set();
    (estado.filtrosBanco?.anos || []).forEach(a => anos.add(String(a)));
    select.replaceChildren(el('option', { value: '', text: 'Todos' }));
    [...anos].sort().forEach(a => {
        select.append(el('option', { value: a, text: a }));
    });
    select.value = [...anos].includes(valor) ? valor : '';
}

function preencherSecoesBanco() {
    const select = $('bancoSecao');
    const valor = select.value;
    const secoes = new Set();
    (estado.filtrosBanco?.secoes || []).forEach(s => secoes.add(s));
    const fragmento = document.createDocumentFragment();
    fragmento.append(el('option', { value: '', text: 'Todas' }));
    [...secoes].sort((a, b) => a.localeCompare(b)).forEach(s => {
        fragmento.append(el('option', { value: s, text: s }));
    });
    select.replaceChildren(fragmento);
    select.value = [...secoes].includes(valor) ? valor : '';
}

function filtrosBancoAtuais() {
    const busca = $('bancoBusca').value.trim().toLowerCase();
    const filtros = {
        busca,
        tags: $('bancoTags')?.value.trim().toLowerCase() || '',
        disciplina: $('bancoDisciplina').value,
        assunto: $('bancoAssunto').value,
        tipo: $('bancoTipo').value,
        banca: $('bancoBanca').value,
        ano: $('bancoAno').value,
        secao: $('bancoSecao').value,
        cargo: $('bancoCargo')?.value || '',
        orgao: $('bancoOrgao')?.value || '',
        dificuldade: $('bancoDificuldade')?.value || '',
        favoritas: $('bancoFavoritas')?.value === '1',
        status: $('bancoStatus').value,
        ordenacao: estado.banco.ordenacao
    };

    if (busca && estado.buscaTextoTermo === busca) {
        filtros.ids = estado.buscaTexto.map(q => q.id);
    }

    return filtros;
}

function definirModoBanco(modo) {
    estado.banco.modo = modo;
    localStorage.setItem('bancoModo', modo);
    const det = $('btnModoDetalhado');
    const comp = $('btnModoCompacto');
    if (det) det.classList.toggle('ativo', modo === 'detalhado');
    if (comp) comp.classList.toggle('ativo', modo === 'compacto');
    estado.banco.limite = 30;
    renderizarBanco();
}

let bancoRenderSeq = 0;

async function renderizarBanco() {
    const container = $('bancoLista');
    const seq = ++bancoRenderSeq;

    let resultado;
    try {
        resultado = await API.listarBanco({
            ...filtrosBancoAtuais(),
            limite: estado.banco.limite
        });
    } catch (erro) {
        console.error('Erro ao listar questões do banco:', erro);
        return;
    }

    if (seq !== bancoRenderSeq) return;

    container.replaceChildren();

    const total = resultado?.total ?? 0;
    const visiveis = resultado?.itens || [];

    $('bancoContagem').textContent =
        `${total} questões encontradas · exibindo ${visiveis.length}`;

    if (visiveis.length === 0) {
        container.append(el('article', { class: 'cartao' },
            el('p', {
                class: 'texto-apoio',
                text: (estado.filtrosBanco?.total || 0) === 0
                    ? 'Nenhuma questão cadastrada. Importe um PDF ou cadastre manualmente.'
                    : 'Nenhuma questão corresponde aos filtros.'
            })
        ));
    }

    const compacto = estado.banco.modo === 'compacto';

    visiveis.forEach(questao => {
        const detalhe = estado.questoesDetalhes.get(questao.id);
        if (detalhe) Object.assign(questao, detalhe);

        const respondida = questao.ultima_resposta !== null;

        let selo = el('span', { class: 'status-pill pendente', text: 'pendente' });

        if (respondida) {
            selo = el('span', {
                class: `status-pill ${questao.ultimo_resultado === 1 ? 'acerto' : 'erro'}`,
                text: questao.ultimo_resultado === 1 ? 'acertei' : 'errei'
            });
        }

        const dificuldade = estado.dificuldade?.[questao.id];
        const seloDificuldade = dificuldade
            ? el('span', {
                class: `status-pill ${dificuldade === 'facil' ? 'acerto' : dificuldade === 'dificil' ? 'erro' : ''}`,
                text: dificuldade
            })
            : null;

        const alternativas = el('div', { class: 'alternativas' });

        const altsExibir = questao.tipo === 'certo_errado'
            ? ((questao.alternativas && questao.alternativas.length)
                ? questao.alternativas
                : [{ letra: 'Certo', texto: 'Certo' }, { letra: 'Errado', texto: 'Errado' }])
            : (questao.alternativas || []);

        altsExibir.forEach(alternativa => {
            const correta = respondida && questao.gabarito === alternativa.letra;
            const ehCE = questao.tipo === 'certo_errado' && !alternativa.letra.match(/^[A-E]$/);
            alternativas.append(el('div', {
                class: `opcao desabilitada${correta ? ' correta' : ''}`
            },
                ehCE
                    ? el('span', { text: alternativa.letra })
                    : el('span', { class: 'letra', text: alternativa.letra }),
                ehCE ? null : el('span', { html: formatarHtmlTexto(alternativa.texto) })
            ));
        });


        const textosBase = el('div', { class: 'textos-base' });
        anexarTextosBase(textosBase, questao);

        const imagensContainer = el('div', { class: 'imagens-questao' });
        renderizarImagensQuestao(imagensContainer, questao);

        const chips = el('div', { class: 'chips-meta' });
        if (questao.banca) chips.append(el('span', { class: 'chip-meta destaque', text: questao.banca }));
        if (questao.ano) chips.append(el('span', { class: 'chip-meta', text: String(questao.ano) }));
        if (questao.instituicao) chips.append(el('span', { class: 'chip-meta', text: questao.instituicao }));
        if (questao.secao) chips.append(el('span', { class: 'chip-meta', text: questao.secao }));
        if (questao.numero_original) chips.append(el('span', { class: 'chip-meta', text: questao.numero_original }));

        const artigo = el('article', { class: `questao${compacto ? ' compacto' : ''}` });
        artigo.append(
            el('div', { class: 'questao-topo' },
                el('span', { text: `${questao.disciplina} — ${questao.assunto || 'Geral'}` }),
                el('span', {},
                    selo,
                    seloDificuldade ? ' ' : null,
                    seloDificuldade,
                    ' ',
                    el('span', { class: 'status-pill', text: 'dif:' },
                        ...[1, 2, 3, 4, 5].map(n =>
                            el('button', {
                                class: questao.dificuldade_usuario === n
                                    ? 'botao' : 'botao texto',
                                style: 'padding:0 4px;min-width:auto',
                                text: String(n),
                                onclick: async (e) => {
                                    e.stopPropagation();
                                    await API.avaliarDificuldade(questao.id, n);
                                    questao.dificuldade_usuario = n;
                                    if (!estado.dificuldade) estado.dificuldade = {};
                                    const taxa = n >= 4 ? 0.2 : n >= 3 ? 0.5 : 0.8;
                                    estado.dificuldade[questao.id] = taxa >= 0.7 ? 'facil' : taxa >= 0.4 ? 'media' : 'dificil';
                                    renderizarBanco();
                                }
                            })
                        )
                    ),
                    el('span', {
                        class: 'status-pill',
                        text: respondida ? `resposta: ${questao.ultima_resposta}` : 'sem tentativa'
                    }),
                    ' ',
                    el('button', {
                        type: 'button',
                        class: 'botao texto botao-favorito',
                        text: questao.favorita ? '★ Favorita' : '☆ Favoritar',
                        title: 'Marcar como favorita',
                        onclick: async (e) => {
                            e.stopPropagation();
                            try {
                                const resultado = await API.favoritar(questao.id);
                                questao.favorita = resultado.favorita;
                                const leve = estado.questoes.find(q => q.id === questao.id);
                                if (leve) leve.favorita = resultado.favorita;
                                const detalheAtual = estado.questoesDetalhes.get(questao.id);
                                if (detalheAtual) detalheAtual.favorita = resultado.favorita;
                                renderizarBanco();
                            } catch (erro) {
                                alert(erro.message);
                            }
                        }
                    })
                )
            ),
            chips.childElementCount ? chips : null,
            el('p', { class: 'enunciado', html: formatarHtmlTexto(questao.enunciado) }),
            imagensContainer,
            textosBase,
            alternativas
        );

        if (compacto) {
            artigo.addEventListener('click', (e) => {
                if (e.target.closest('.opcao, button, a')) return;
                artigo.classList.toggle('expandida');
            });
        }

        container.append(artigo);
    });

    $('btnCarregarMais').hidden = total <= visiveis.length;
}

let buscaTextoTimer = null;

$('bancoTags')?.addEventListener('input', () => {
    estado.banco.limite = 30;
    renderizarBanco();
});

$('bancoBuscaSemantica')?.addEventListener('change', () => {
    const termo = $('bancoBusca').value.trim();
    if (termo.length >= 3) {
        estado.buscaTextoTermo = '';
        $('bancoBusca').dispatchEvent(new Event('input'));
    }
});

$('bancoBusca').addEventListener('input', () => {
    const termo = $('bancoBusca').value.trim();

    estado.banco.limite = 30;

    if (buscaTextoTimer) clearTimeout(buscaTextoTimer);

    if (termo.length >= 3) {
        buscaTextoTimer = setTimeout(async () => {
            try {
                const semantica = $('bancoBuscaSemantica')?.checked;
                const resultados = semantica
                    ? await API.buscaSemantica(termo)
                    : await API.buscarTexto(termo);
                estado.buscaTexto = resultados || [];
                estado.buscaTextoTermo = termo;
            } catch (erro) {
                estado.buscaTexto = [];
                estado.buscaTextoTermo = '';
            }

            renderizarBanco();
        }, 300);
    } else {
        estado.buscaTexto = [];
        estado.buscaTextoTermo = '';
        renderizarBanco();
    }
});

const filtrosBanco = ['bancoDisciplina', 'bancoAssunto', 'bancoTipo', 'bancoBanca', 'bancoAno', 'bancoSecao', 'bancoCargo', 'bancoOrgao', 'bancoDificuldade', 'bancoFavoritas', 'bancoStatus', 'bancoOrdenacao', 'bancoTags'];
filtrosBanco.forEach(id => {
    const elNode = $(id);
    if (!elNode) return;
    elNode.addEventListener('change', () => {
        if (id === 'bancoDisciplina') preencherAssuntosBanco();
        if (id === 'bancoOrdenacao') {
            estado.banco.ordenacao = elNode.value;
            localStorage.setItem('bancoOrdenacao', elNode.value);
        }
        estado.banco.limite = 30;
        renderizarBanco();
    });
});

$('btnModoDetalhado').addEventListener('click', () => definirModoBanco('detalhado'));
$('btnModoCompacto').addEventListener('click', () => definirModoBanco('compacto'));

$('btnExportarFiltradas')?.addEventListener('click', async () => {
    let ids = [];
    try {
        ids = await API.idsBanco(filtrosBancoAtuais());
    } catch (erro) {
        alert(erro.message);
        return;
    }

    if (ids.length === 0) {
        alert('Nenhuma questão filtrada.');
        return;
    }

    try {
        const ok = await API.exportarSelecionadas(ids);
        if (ok) alert('Questões exportadas.');
    } catch (erro) {
        alert(erro.message);
    }
});

$('btnLimparFiltros').addEventListener('click', () => {
    ['bancoBusca', 'bancoDisciplina', 'bancoAssunto', 'bancoTipo', 'bancoBanca', 'bancoAno', 'bancoSecao', 'bancoCargo', 'bancoOrgao', 'bancoDificuldade', 'bancoFavoritas'].forEach(id => {
        const n = $(id);
        if (n) n.value = '';
    });
    $('bancoStatus').value = 'todas';
    preencherAssuntosBanco();
    estado.banco.limite = 30;
    renderizarBanco();
});

$('btnCarregarMais').addEventListener('click', () => {
    estado.banco.limite += 30;
    renderizarBanco();
});


