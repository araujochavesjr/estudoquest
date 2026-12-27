// ------------------------------------------------------
// MONTAGEM DA SESSÃO DE ESTUDO
// ------------------------------------------------------

const OPCOES_DIFICULDADE_FILTRO = [
    ['facil', 'Fácil (1-2)'],
    ['media', 'Média (3)'],
    ['dificil', 'Difícil (4-5)'],
    ['sem', 'Sem avaliação']
];

function preencherSelectValores(id, valores, todosLabel) {
    const select = $(id);
    if (!select) return;
    const valor = select.value;
    const lista = [...valores];
    const fragmento = document.createDocumentFragment();
    fragmento.append(el('option', { value: '', text: todosLabel }));
    lista
        .sort((a, b) => String(a).localeCompare(String(b)))
        .forEach(v => fragmento.append(el('option', { value: v, text: v })));
    select.replaceChildren(fragmento);
    select.value = lista.includes(valor) ? valor : '';
}

function preencherSelectDificuldade(id) {
    const select = $(id);
    if (!select) return;
    const valor = select.value;
    select.replaceChildren(el('option', { value: '', text: 'Todas' }));
    OPCOES_DIFICULDADE_FILTRO.forEach(([value, text]) => {
        select.append(el('option', { value, text }));
    });
    select.value = OPCOES_DIFICULDADE_FILTRO.some(([v]) => v === valor)
        ? valor
        : '';
}

function preencherFiltrosCargoOrgao(prefixo, lista) {
    const cargos = new Set();
    const orgaos = new Set();

    const base = Array.isArray(lista) ? lista : null;

    if (base && base.length > 0) {
        base.forEach(item => {
            if (item.cargo) cargos.add(item.cargo);
            const orgao = item.instituicao || item.orgao;
            if (orgao) orgaos.add(orgao);
        });
    } else {
        (estado.filtrosBanco?.cargos || []).forEach(c => cargos.add(c));
        (estado.filtrosBanco?.orgaos || []).forEach(o => orgaos.add(o));
    }

    preencherSelectValores(`${prefixo}Cargo`, cargos, 'Todos');
    preencherSelectValores(`${prefixo}Orgao`, orgaos, 'Todos');
    preencherSelectDificuldade(`${prefixo}Dificuldade`);
}

function combinaDificuldadeFiltro(dificuldade, filtro) {
    if (!filtro) return true;
    const nivel = Number(dificuldade) || 0;
    if (filtro === 'sem') return nivel === 0;
    if (filtro === 'facil') return nivel >= 1 && nivel <= 2;
    if (filtro === 'media') return nivel === 3;
    if (filtro === 'dificil') return nivel >= 4 && nivel <= 5;
    return true;
}

function combinaFavoritaFiltro(favorita, filtro) {
    return !filtro || Boolean(Number(favorita));
}

function preencherDisciplinasEstudo() {
    const select = $('estudoDisciplina');
    const valorAtual = select.value;

    select.replaceChildren(el('option', { value: '', text: 'Todas as disciplinas' }));

    estado.filtros.forEach(item => {
        select.append(el('option', {
            value: item.disciplina,
            text: `${item.disciplina} (${item.total})`
        }));
    });

    select.value = estado.filtros.some(item => item.disciplina === valorAtual)
        ? valorAtual
        : '';
}

function preencherBancasEstudo() {
    const select = $('estudoBanca');
    if (!select) return;
    const valor = select.value;
    const bancas = new Set();
    (estado.filtrosBanco?.bancas || []).forEach(b => bancas.add(b));
    select.replaceChildren(el('option', { value: '', text: 'Todas' }));
    [...bancas].sort((a, b) => a.localeCompare(b)).forEach(b => {
        select.append(el('option', { value: b, text: b }));
    });
    select.value = [...bancas].includes(valor) ? valor : '';
}

function preencherAnosEstudo() {
    const select = $('estudoAno');
    if (!select) return;
    const valor = select.value;
    const anos = new Set();
    (estado.filtrosBanco?.anos || []).forEach(a => anos.add(String(a)));
    select.replaceChildren(el('option', { value: '', text: 'Todos' }));
    [...anos].sort().forEach(a => {
        select.append(el('option', { value: a, text: a }));
    });
    select.value = [...anos].includes(valor) ? valor : '';
}

function preencherSecoesEstudo() {
    const select = $('estudoSecao');
    if (!select) return;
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

function preencherAssuntosEstudo() {
    const select = $('estudoAssunto');
    const disciplina = opcoesDisciplinaSelecionada();
    const valorAtual = select.value;

    // Sem disciplina escolhida o select fica só com "Todos os assuntos":
    // listar os 90 mil assuntos do acervo travava a abertura do app.
    const fontes = disciplina
        ? estado.filtros.filter(item => item.disciplina === disciplina)
        : [];

    const assuntos = new Map();

    fontes.forEach(item => {
        item.assuntos.forEach(assunto => {
            assuntos.set(
                assunto.assunto,
                (assuntos.get(assunto.assunto) || 0) + assunto.total
            );
        });
    });

    const fragmento = document.createDocumentFragment();
    [...assuntos.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .forEach(([assunto, total]) => {
            fragmento.append(el('option', {
                value: assunto,
                text: `${assunto} (${total})`
            }));
        });
    select.replaceChildren(
        el('option', { value: '', text: 'Todos os assuntos' }),
        fragmento
    );

    if (valorAtual && assuntos.has(valorAtual)) {
        select.value = valorAtual;
    }
}

function filtrosEstudoAtuais() {
    const disciplina = $('estudoDisciplina').value;
    const assunto = $('estudoAssunto').value;
    const tipo = $('estudoTipo')?.value || '';
    const banca = $('estudoBanca')?.value || '';
    const ano = $('estudoAno')?.value || '';
    const secao = $('estudoSecao')?.value || '';
    const busca = ($('estudoBusca')?.value || '').trim();
    const cargo = $('estudoCargo')?.value || '';
    const orgao = $('estudoOrgao')?.value || '';
    const dificuldade = $('estudoDificuldade')?.value || '';
    const favoritas = $('estudoFavoritas')?.value === '1';

    return {
        modo: $('estudoModo').value,
        disciplinas: disciplina ? [disciplina] : [],
        assuntos: assunto ? [assunto] : [],
        tipo,
        banca,
        ano,
        secao,
        busca,
        cargo,
        orgao,
        dificuldade,
        favoritas
    };
}

async function atualizarContagemEstudo() {
    try {
        const total = await API.contarQuestoesEstudo(filtrosEstudoAtuais());

        $('estudoDisponiveis').textContent = total === 0
            ? 'Nenhuma questão disponível'
            : `${total} questões disponíveis`;
    } catch (erro) {
        console.error(erro);
    }
}

$('estudoDisciplina').addEventListener('change', () => {
    preencherAssuntosEstudo();
    atualizarContagemEstudo();
});

$('estudoAssunto').addEventListener('change', atualizarContagemEstudo);
$('estudoModo').addEventListener('change', atualizarContagemEstudo);
$('estudoTipo')?.addEventListener('change', atualizarContagemEstudo);
$('estudoBanca')?.addEventListener('change', atualizarContagemEstudo);
$('estudoAno')?.addEventListener('change', atualizarContagemEstudo);
$('estudoSecao')?.addEventListener('change', atualizarContagemEstudo);
$('estudoBusca')?.addEventListener('input', atualizarContagemEstudo);
$('estudoCargo')?.addEventListener('change', atualizarContagemEstudo);
$('estudoOrgao')?.addEventListener('change', atualizarContagemEstudo);
$('estudoDificuldade')?.addEventListener('change', atualizarContagemEstudo);
$('estudoFavoritas')?.addEventListener('change', atualizarContagemEstudo);

$('btnIniciarEstudo').addEventListener('click', () => {
    iniciarSessaoComFiltros({
        ...filtrosEstudoAtuais(),
        quantidade: Number($('estudoQuantidade').value)
    });
});

async function iniciarSessaoComFiltros(filtros) {
    const botao = $('btnIniciarEstudo');
    botao.disabled = true;
    definirMensagem($('estudoMensagem'), 'Preparando questões...');

    try {
        const { tipo: tipoQuestao, ...resto } = filtros;
        const dados = await API.iniciarSessao({
            tipo: 'estudo',
            ...resto,
            tipoQuestao: tipoQuestao || ''
        });

        definirMensagem($('estudoMensagem'), '');
        abrirSessaoEstudo(dados);
    } catch (erro) {
        definirMensagem($('estudoMensagem'), erro.message, 'erro');
    } finally {
        botao.disabled = false;
    }
}

function prepararViewEstudar() {
    const sessao = estado.sessao;
    const ativa = Boolean(sessao && !sessao.finalizada);

    $('estudoConfig').hidden = ativa;
    $('estudoSessao').hidden = !ativa;
    $('estudoResumo').hidden = !(sessao && sessao.finalizada);
    atualizarCartaoRetomarSessao();

    preencherAssuntosEstudo();
    preencherBancasEstudo();
    preencherAnosEstudo();
    preencherSecoesEstudo();
    preencherFiltrosCargoOrgao('estudo');
}

// ------------------------------------------------------
// SESSÃO DE ESTUDO ATIVA
// ------------------------------------------------------

function abrirSessaoEstudo(dados) {
    estado.sessao = {
        id: dados.sessaoId,
        tipo: dados.tipo,
        questoes: dados.questoes,
        indice: 0,
        respostas: new Map(),
        inicio: Date.now(),
        cronometro: null,
        finalizada: false
    };

    $('estudoConfig').hidden = true;
    $('estudoResumo').hidden = true;
    $('estudoSessao').hidden = false;
    atualizarCartaoRetomarSessao();

    renderizarQuestaoEstudo();
    salvarSessaoEstudoAtiva();
}

// ------------------------------------------------------
// RETOMAR SESSÃO DE ESTUDO
// ------------------------------------------------------

const CHAVE_SESSAO_ESTUDO = 'estudoSessaoAtiva';

function lerSessaoEstudoSalva() {
    try {
        const bruto = localStorage.getItem(CHAVE_SESSAO_ESTUDO);
        if (!bruto) return null;
        const dados = JSON.parse(bruto);
        if (!dados || !Array.isArray(dados.questaoIds) || !Number.isInteger(dados.sessaoId)) return null;
        return dados;
    } catch (erro) {
        return null;
    }
}

function salvarSessaoEstudoAtiva() {
    const sessao = estado.sessao;
    if (!sessao || sessao.finalizada) {
        localStorage.removeItem(CHAVE_SESSAO_ESTUDO);
        return;
    }
    try {
        localStorage.setItem(CHAVE_SESSAO_ESTUDO, JSON.stringify({
            sessaoId: sessao.id,
            tipo: sessao.tipo,
            questaoIds: sessao.questoes.map(q => q.id),
            indice: sessao.indice,
            respostas: [...sessao.respostas.entries()],
            inicio: sessao.inicio
        }));
    } catch (erro) {}
}

function limparSessaoEstudoAtiva() {
    try { localStorage.removeItem(CHAVE_SESSAO_ESTUDO); } catch (erro) {}
    atualizarCartaoRetomarSessao();
}

function atualizarCartaoRetomarSessao() {
    const cartao = $('cartaoRetomarSessao');
    if (!cartao) return;
    const salva = lerSessaoEstudoSalva();
    const temAtiva = estado.sessao && !estado.sessao.finalizada;
    cartao.hidden = !salva || temAtiva;
}

async function retomarSessaoEstudo() {
    const salva = lerSessaoEstudoSalva();
    if (!salva) return;

    let questoes = [];
    try {
        const ids = salva.questaoIds.filter(Number.isInteger).slice(0, 200);
        const detalhes = ids.length > 0 ? await API.questoesPorIds(ids) : [];
        const mapa = new Map(detalhes.map(q => [q.id, q]));
        questoes = salva.questaoIds.map(id => mapa.get(id)).filter(Boolean);
    } catch (erro) {
        const mapa = new Map(estado.questoes.map(q => [q.id, q]));
        questoes = salva.questaoIds.map(id => mapa.get(id)).filter(Boolean);
    }

    if (questoes.length === 0) {
        limparSessaoEstudoAtiva();
        return;
    }

    estado.sessao = {
        id: salva.sessaoId,
        tipo: salva.tipo || 'estudo',
        questoes,
        indice: Math.min(Number(salva.indice) || 0, questoes.length - 1),
        respostas: new Map(Array.isArray(salva.respostas) ? salva.respostas : []),
        inicio: salva.inicio || Date.now(),
        cronometro: null,
        finalizada: false
    };

    $('cartaoRetomarSessao').hidden = true;
    $('estudoConfig').hidden = true;
    $('estudoResumo').hidden = true;
    $('estudoSessao').hidden = false;
    renderizarQuestaoEstudo();
    salvarSessaoEstudoAtiva();
}

$('btnRetomarEstudo')?.addEventListener('click', retomarSessaoEstudo);
$('btnDescartarEstudo')?.addEventListener('click', () => {
    limparSessaoEstudoAtiva();
});

function iniciarCronometroQuestaoEstudo() {
    pararCronometroEstudo();

    const sessao = estado.sessao;
    if (!sessao) return;

    const atualizar = () => {
        if (!estado.sessao) return;

        const segundos = Math.floor((Date.now() - sessao.inicioQuestao) / 1000);
        $('estudoTimer').textContent = formatarTempo(segundos);
    };

    atualizar();
    sessao.cronometro = setInterval(atualizar, 1000);
}

function pararCronometroEstudo() {
    if (estado.sessao?.cronometro) {
        clearInterval(estado.sessao.cronometro);
        estado.sessao.cronometro = null;
    }
}

function atualizarBotaoFavoritoEstudo(questao) {
    const botao = $('btnFavoritarEstudo');
    if (!botao) return;
    botao.textContent = questao?.favorita ? '★ Favorita' : '☆ Favoritar';
}

$('btnFavoritarEstudo')?.addEventListener('click', async () => {
    const sessao = estado.sessao;
    const questao = sessao?.questoes[sessao.indice];
    if (!questao) return;

    try {
        const resultado = await API.favoritar(questao.id);
        questao.favorita = resultado.favorita;
        const leve = estado.questoes.find(q => q.id === questao.id);
        if (leve) leve.favorita = resultado.favorita;
        const detalhe = estado.questoesDetalhes.get(questao.id);
        if (detalhe) detalhe.favorita = resultado.favorita;
        atualizarBotaoFavoritoEstudo(questao);
    } catch (erro) {
        alert(erro.message);
    }
});

function renderizarQuestaoEstudo() {
    const sessao = estado.sessao;

    if (!sessao) return;

    const questao = sessao.questoes[sessao.indice];
    const respondida = sessao.respostas.get(questao.id);

    $('estudoContador').textContent =
        `Questão ${sessao.indice + 1} de ${sessao.questoes.length}`;

    $('estudoChip').textContent = questao.disciplina;
    atualizarBotaoFavoritoEstudo(questao);
    $('estudoAssuntoTitulo').textContent = questao.assunto || 'Geral';
    renderizarTextoFormatado($('estudoEnunciado'), questao.enunciado);
    renderizarImagensQuestao($('estudoImagens'), questao);
    anexarTextosBase($('estudoTextosBase'), questao);

    $('estudoProgresso').style.width =
        `${(sessao.indice / sessao.questoes.length) * 100}%`;

    const container = $('estudoAlternativas');
    container.replaceChildren();

    const retorno = $('estudoRetorno');
    const submissao = $('estudoSubmissao');

    retorno.hidden = true;
    retorno.replaceChildren();
    retorno.className = 'retorno';

    if (respondida) {
        submissao.hidden = true;
        renderizarAlternativasResolvidas(container, questao, respondida);
        exibirRetornoEstudo(questao, respondida);
        return;
    }

    submissao.hidden = false;
    $('btnConfirmarEstudo').disabled = true;
    sessao.inicioQuestao = Date.now();

    iniciarCronometroQuestaoEstudo();

    renderizarAlternativasSelecionaveis(container, questao);
}

function renderizarAlternativasSelecionaveis(container, questao) {
    const opcoes = questao.tipo === 'certo_errado'
        ? ['Certo', 'Errado']
        : (questao.alternativas || []).map(item => item.letra);

    opcoes.forEach(valor => {
        const texto = questao.tipo === 'certo_errado'
            ? valor
            : textoAlternativa(questao, valor);

        const linha = el('label', { class: 'opcao' },
            el('input', {
                type: 'radio',
                name: `estudo-${questao.id}`,
                value: valor,
                onchange: (evento) => {
                    container.querySelectorAll('.opcao')
                        .forEach(item => item.classList.remove('selecionada'));

                                        evento.target.closest('.opcao')?.classList.add('selecionada');
                    $('btnConfirmarEstudo').disabled = false;
                }
            }),
            questao.tipo === 'certo_errado'
                ? null
                : el('span', { class: 'letra', text: valor }),
            el('span', { html: formatarHtmlTexto(texto) })
        );

        container.append(linha);
    });
}

function renderizarAlternativasResolvidas(container, questao, resposta) {
    (questao.alternativas || []).forEach(alternativa => {
        const correta = alternativa.letra === resposta.gabarito;
        const escolhida = alternativa.letra === resposta.resposta;

        container.append(el('div', {
            class: `opcao desabilitada ${correta ? 'correta' : escolhida ? 'errada' : ''}`
        },
            el('span', { class: 'letra', text: alternativa.letra }),
            el('span', { html: formatarHtmlTexto(alternativa.texto) }),
            escolhida ? el('span', { class: 'etiqueta clara', text: 'sua resposta' }) : null
        ));
    });

    if (questao.tipo === 'certo_errado') {
        ['Certo', 'Errado'].forEach(valor => {
            const correta = valor === resposta.gabarito;
            const escolhida = valor === resposta.resposta;

            container.append(el('div', {
                class: `opcao desabilitada ${correta ? 'correta' : escolhida ? 'errada' : ''}`
            },
                el('span', { text: valor }),
                escolhida ? el('span', { class: 'etiqueta clara', text: 'sua resposta' }) : null
            ));
        });
    }
}

function criarAvaliacaoRevisao(questao) {
    const mensagem = el('p', { class: 'texto-apoio', text: 'Como foi esta questão? Ajuste a próxima revisão:' });
    const notas = [
        ['de_novo', 'De novo'],
        ['dificil', 'Difícil'],
        ['bom', 'Bom'],
        ['facil', 'Fácil']
    ];
    const botoes = notas.map(([nota, rotulo]) => el('button', {
        type: 'button',
        class: nota === 'bom' ? 'botao' : 'botao secundario',
        text: rotulo,
        onclick: async (evento) => {
            const botao = evento.currentTarget;
            botoes.forEach(b => { b.disabled = true; });
            try {
                const resultado = await API.avaliarRevisao({
                    questaoId: questao.id,
                    nota
                });
                mensagem.textContent = `Próxima revisão em ${formatarData(resultado.proximaRevisao)} `
                    + `(${resultado.intervalo} dia(s), facilidade ${resultado.facilidade}).`;
            } catch (erro) {
                botoes.forEach(b => { b.disabled = false; });
                mensagem.textContent = erro.message;
            }
        }
    }));

    return el('div', { class: 'campo', style: 'margin-top:8px' },
        el('label', { text: 'Revisão adaptativa' }),
        el('div', { class: 'acoes-cartao' }, ...botoes),
        mensagem
    );
}

function exibirRetornoEstudo(questao, resposta) {
    const sessao = estado.sessao;
    const ultima = sessao.indice === sessao.questoes.length - 1;

    const retorno = $('estudoRetorno');
    retorno.hidden = false;
    retorno.className = `retorno ${resposta.correta ? 'acerto' : 'erro'}`;

    const revisao = resposta.revisao;
    let textoRevisao = '';

    if (revisao) {
        const motivo = resposta.correta
            ? `Acertou: intervalo aumenta para ${revisao.intervalo} dia(s).`
            : 'Errou: a questão volta em 1 dia.';
        textoRevisao = `${motivo} Próxima revisão em ${formatarData(revisao.proximaRevisao)}.`;
    }

    const filhosRetorno = [
        el('div', {
            class: 'retorno-titulo',
            text: resposta.correta ? 'Resposta correta!' : 'Resposta incorreta'
        }),
        el('p', {
            text: resposta.correta
                ? `Você marcou ${resposta.resposta || '(em branco)'}.`
                : `Você marcou ${resposta.resposta || '(em branco)'}. A resposta correta é ${resposta.gabarito || '—'}.`
        }),
        String(questao.comentario || '').trim()
            ? el('div', { class: 'comentario-questao' },
                el('h3', { class: 'subtitulo', text: 'Comentário / explicação' }),
                el('div', {
                    class: 'comentario-texto',
                    html: formatarHtmlTexto(questao.comentario)
                })
            )
            : null,
        textoRevisao
            ? el('p', { class: 'texto-apoio', text: textoRevisao })
            : null,
        criarAvaliacaoRevisao(questao),
        (resposta.tempoSegundos != null)
            ? el('p', {
                class: 'texto-apoio',
                text: `Tempo: ${resposta.tempoSegundos}s`
                    + (resposta.tempoMedioBanca
                        ? ` (média da banca: ${resposta.tempoMedioBanca}s)`
                        : '')
            })
            : null,
        el('div', { class: 'campo', style: 'margin-top:8px' },
            el('label', { text: 'Dificuldade (1-5)' }),
            el('div', { class: 'acoes-cartao' },
                ...[1, 2, 3, 4, 5].map(n =>
                    el('button', {
                        class: questao.dificuldade_usuario === n
                            ? 'botao' : 'botao texto',
                        text: String(n),
                        onclick: () => {
                            API.avaliarDificuldade(questao.id, n);
                            questao.dificuldade_usuario = n;
                            alert(`Dificuldade ${n} registrada.`);
                        }
                    })
                )
            ),
            questao.dificuldade_usuario
                ? el('p', {
                    class: 'texto-apoio',
                    text: `Dificuldade atual: ${questao.dificuldade_usuario}`
                })
                : null
        ),
        el('button', {
            class: 'botao texto',
            text: 'Copiar para IA',
            onclick: () => {
                const prompt = `Explique o erro e a resposta correta desta questão:\n\n${questao.enunciado}\n\nAlternativas:\n${(questao.alternativas || []).map(a => `${a.letra}) ${a.texto}`).join('\n')}\n\nGabarito: ${questao.gabarito}`;
                navigator.clipboard.writeText(prompt).then(() => alert('Copiado. Cole no ChatGPT/Claude.'));
            }
        }),
        el('button', {
            class: 'botao texto',
            text: 'Questões parecidas',
            onclick: async () => {
                try {
                    const parecidas = await API.maisParecidas(questao.id);
                    if (!parecidas || parecidas.length === 0) {
                        alert('Nenhuma questão parecida encontrada.');
                        return;
                    }
                    const dados = await API.iniciarSessao({
                        tipo: 'estudo',
                        questaoIds: parecidas.map(q => q.id)
                    });
                    mostrarView('estudar');
                    abrirSessaoEstudo(dados);
                } catch (erro) {
                    alert(erro.message);
                }
            }
        }),
        !resposta.correta
            ? el('div', { class: 'campo', style: 'margin-top:8px' },
                el('label', { text: 'Tipo de erro' }),
                (() => {
                    const select = el('select', {
                        onchange: (e) => {
                            API.classificarErro(questao.id, e.target.value);
                        }
                    });
                    ['conceitual', 'calculo', 'leitura', 'atencao', 'outro'].forEach(tipo => {
                        select.append(el('option', { value: tipo, text: tipo }));
                    });
                    return select;
                })()
            )
            : null,
        (() => {
            const flashcards = window.FLASHCARDS || [];
            const relacionados = flashcards
                .filter(f => f.area === questao.disciplina)
                .map(f => f.topico);
            const topicos = [...new Set(relacionados)].slice(0, 3);

            if (topicos.length === 0) return null;

            return el('p', {
                class: 'texto-apoio',
                text: `Flashcards relacionados: ${topicos.join(', ')}.`
            });
        })(),
        (() => {
            const materiais = estado.materiais?.lista || [];
            const relacionados = materiais.filter(m =>
                m.disciplina === questao.disciplina
            );

            if (relacionados.length === 0) return null;

            return el('p', {
                class: 'texto-apoio',
                text: `Material de estudo sugerido: ${relacionados[0].titulo}.`
            });
        })(),
        (() => {
            const box = el('div', { class: 'sugestao-material' });
            setTimeout(async () => {
                try {
                    const sugestoes = await API.sugerirPaginaMaterial(questao.id);
                    if (!sugestoes || sugestoes.length === 0) return;
                    box.append(el('h3', { class: 'subtitulo', text: 'No seu material' }));
                    sugestoes.forEach(item => {
                        box.append(el('div', { class: 'linha-simples' },
                            el('div', {},
                                el('div', { class: 'titulo', text: item.titulo }),
                                el('div', {
                                    class: 'detalhe',
                                    text: `Página ${item.pagina}${item.trecho ? ' — ' + item.trecho : ''}`
                                })
                            ),
                            el('button', {
                                type: 'button',
                                class: 'botao secundario',
                                text: 'Abrir',
                                onclick: () => abrirMaterialNaPagina(item.materialId, item.pagina)
                            })
                        ));
                    });
                } catch (erro) {}
            }, 50);
            return box;
        })(),
        criarAnotacaoQuestao(questao),
        el('div', { class: 'acoes-cartao' },
            el('button', {
                type: 'button', class: 'botao secundario', text: 'Salvar em caderno',
                onclick: () => salvarQuestaoEmCaderno(questao.id)
            }),
            el('button', {
                type: 'button',
                class: 'botao',
                text: ultima ? 'Ver resultado da sessão' : 'Próxima questão',
                onclick: () => avancarEstudo()
            })
        )
    ];

    retorno.append(...filhosRetorno.filter(Boolean));
}

function criarAnotacaoQuestao(questao) {
    const status = el('span', { class: 'mensagem' });
    const campo = el('textarea', {
        id: `anotacao-${questao.id}`,
        rows: '2',
        placeholder: 'Regra, macete ou motivo do erro',
        value: questao.anotacao || ''
    });

    const salvar = el('button', {
        type: 'button',
        class: 'botao secundario',
        text: 'Salvar anotação',
        onclick: async (evento) => {
            const botao = evento.currentTarget;
            botao.disabled = true;
            status.className = 'mensagem';
            status.textContent = 'Salvando...';

            try {
                const resultado = await API.salvarAnotacao({
                    questaoId: questao.id,
                    texto: campo.value
                });

                questao.anotacao = resultado.texto;
                status.className = 'mensagem sucesso';
                status.textContent = 'Anotação salva.';
            } catch (erro) {
                status.className = 'mensagem erro';
                status.textContent = erro.message;
            } finally {
                botao.disabled = false;
            }
        }
    });

    return el('div', { class: 'anotacao-questao' },
        el('label', {
            for: `anotacao-${questao.id}`,
            text: 'Minha anotação'
        }),
        campo,
        el('div', { class: 'anotacao-acoes' }, salvar, status)
    );
}

function avancarEstudo() {
    const sessao = estado.sessao;

    if (!sessao) return;

    if (sessao.indice < sessao.questoes.length - 1) {
        sessao.indice++;
        salvarSessaoEstudoAtiva();
        renderizarQuestaoEstudo();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }

    finalizarEstudo();
}

$('btnConfirmarEstudo').addEventListener('click', async () => {
    const sessao = estado.sessao;

    if (!sessao || sessao.finalizada) return;

    const questao = sessao.questoes[sessao.indice];
    const selecionada = $('estudoAlternativas').querySelector('input:checked');

    if (!selecionada) return;

    const botao = $('btnConfirmarEstudo');
    botao.disabled = true;

    try {
        const tempoSegundos = sessao.inicioQuestao
            ? Math.round((Date.now() - sessao.inicioQuestao) / 1000)
            : null;

        const resultado = await API.responderSessao({
            sessaoId: sessao.id,
            questaoId: questao.id,
            resposta: selecionada.value,
            tempoSegundos
        });

        sessao.respostas.set(questao.id, {
            resposta: selecionada.value,
            correta: resultado.correta,
            gabarito: resultado.gabarito ?? questao.gabarito
        });
        salvarSessaoEstudoAtiva();

        $('estudoSubmissao').hidden = true;

        const container = $('estudoAlternativas');
        container.replaceChildren();

        renderizarAlternativasResolvidas(container, questao, {
            resposta: selecionada.value,
            gabarito: resultado.gabarito ?? questao.gabarito
        });

        const tempoMedioBanca = await API.tempoMedioBanca(questao.banca);

        exibirRetornoEstudo(questao, {
            resposta: selecionada.value,
            correta: resultado.correta,
            gabarito: resultado.gabarito ?? questao.gabarito,
            revisao: resultado.revisao,
            tempoSegundos: selecionada.value ? (sessao.inicioQuestao
                ? Math.round((Date.now() - sessao.inicioQuestao) / 1000)
                : null) : null,
            tempoMedioBanca
        });

        // O painel inicial é recarregado ao abrir a tela Início ou ao finalizar
        // a sessão. Recarregar aqui prendia a janela em consultas pesadas
        // a cada resposta, antes de mostrar a próxima questão.

    } catch (erro) {
        alert(erro.message);
        botao.disabled = false;
    }
});

$('btnEncerrarEstudo').addEventListener('click', () => {
    const sessao = estado.sessao;

    if (!sessao || sessao.finalizada) return;

    const respondidas = sessao.respostas.size;

    if (
        respondidas < sessao.questoes.length &&
        respondidas > 0 &&
        !window.confirm(
            `Encerrar com ${respondidas} de ${sessao.questoes.length} respondidas?`
        )
    ) {
        return;
    }

    finalizarEstudo();
});

async function finalizarEstudo() {
    const sessao = estado.sessao;

    if (!sessao || sessao.finalizada) return;

    sessao.finalizada = true;
    limparSessaoEstudoAtiva();
    pararCronometroEstudo();

    const duracao = Math.floor((Date.now() - sessao.inicio) / 1000);

    try {
        const resumo = await API.finalizarSessao({
            sessaoId: sessao.id,
            duracaoSegundos: duracao
        });

        const revisao = await API.revisarSessao(sessao.id);

        renderizarResumoEstudo(resumo, revisao || []);

        $('estudoSessao').hidden = true;
        $('estudoConfig').hidden = true;
        $('estudoResumo').hidden = false;

        await carregarPainel();

    } catch (erro) {
        alert(erro.message);
        sessao.finalizada = false;
    }
}

function renderizarResumoEstudo(resumo, revisao) {
    $('resumoAcertos').textContent = resumo.acertos;
    $('resumoErros').textContent = resumo.erros;
    $('resumoAproveitamento').textContent = `${resumo.aproveitamento}%`;
    $('resumoRespondidas').textContent = resumo.respondidas;
    $('resumoTempo').textContent = formatarTempo(resumo.duracaoSegundos || 0);

    const tempos = revisao
        .filter(item => Number.isFinite(item.tempo_segundos) && item.tempo_segundos > 0);
    const media = tempos.length > 0
        ? Math.round(
            tempos.reduce((soma, item) => soma + item.tempo_segundos, 0)
            / tempos.length
        )
        : 0;

    $('resumoRitmo').textContent = tempos.length > 0
        ? `Ritmo médio: ${media} s por questão. `
            + `Mais lenta: ${Math.max(...tempos.map(item => item.tempo_segundos))} s.`
        : '';

    const container = $('resumoErrosLista');
    container.replaceChildren();

    const erradas = revisao.filter(item => item.correta === 0);

    if (erradas.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: resumo.respondidas === 0
                ? 'Nenhuma questão foi respondida nesta sessão.'
                : 'Nenhum erro nesta sessão. Bom trabalho!'
        }));
    } else {
        container.append(el('h3', { class: 'subtitulo', text: 'Questões para revisar' }));

        erradas.forEach(item => {
            container.append(criarItemRevisao(item));
        });
    }

    const btnRefazer = $('btnRefazerErradas');

    btnRefazer.hidden = erradas.length === 0;
    btnRefazer.dataset.ids = JSON.stringify(
        erradas.map(item => item.questao_id)
    );
}

function criarItemRevisao(item) {
    const acertou = item.correta === 1;

    return el('div', { class: 'item-revisao' },
        el('div', { class: 'topo' },
            el('span', { text: `${item.disciplina} — ${item.assunto || 'Geral'}` }),
            el('span', {
                class: `selo-resultado ${acertou ? 'acerto' : 'erro'}`,
                text: acertou ? 'Acerto' : 'Erro'
            })
        ),
        el('p', { class: 'enunciado', html: formatarHtmlTexto(item.enunciado) }),
        el('p', {
            class: 'resposta-dada',
            text: `Sua resposta: ${item.resposta} · Gabarito: ${item.gabarito}`
        }),
        ((item.alternativas || []).length > 0 || item.tipo === 'certo_errado')
            ? el('p', {
                class: 'resposta-dada',
                text: (item.alternativas || []).length > 0
                    ? item.alternativas
                        .map(alternativa => `${alternativa.letra}) ${alternativa.texto}`)
                        .join('\n')
                    : 'Certo / Errado'
            })
            : null,
        Number.isFinite(item.tempo_segundos)
            ? el('p', {
                class: 'resposta-dada',
                text: `Tempo nesta questão: ${item.tempo_segundos} s`
            })
            : null,
        item.alternativa_mais_errada && item.alternativa_mais_errada !== item.resposta
            ? el('p', {
                class: 'resposta-dada',
                text: `Alternativa mais escolhida errada: ${item.alternativa_mais_errada}`
            })
            : null,
        String(item.comentario || '').trim()
            ? el('div', { class: 'comentario-questao' },
                el('strong', { text: 'Comentário / explicação' }),
                el('div', {
                    class: 'comentario-texto',
                    html: formatarHtmlTexto(item.comentario)
                })
            )
            : null,
        item.anotacao
            ? el('p', { class: 'anotacao-salva', text: item.anotacao })
            : null
    );
}

$('btnNovoEstudo').addEventListener('click', () => {
    estado.sessao = null;
    limparSessaoEstudoAtiva();
    $('estudoResumo').hidden = true;
    $('estudoConfig').hidden = false;
    atualizarContagemEstudo();
});

$('btnRefazerErradas').addEventListener('click', async (evento) => {
    const ids = JSON.parse(evento.currentTarget.dataset.ids || '[]');

    if (ids.length === 0) return;

    try {
        const dados = await API.iniciarSessao({
            tipo: 'estudo',
            modo: 'todas',
            quantidade: ids.length,
            questaoIds: ids
        });

        $('estudoResumo').hidden = true;
        abrirSessaoEstudo(dados);
    } catch (erro) {
        alert(erro.message);
    }
});


