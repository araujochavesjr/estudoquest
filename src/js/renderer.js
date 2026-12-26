// ======================================================
// ESTUDOQUEST — PLATAFORMA LOCAL DE ESTUDOS
// ======================================================

const $ = (id) => document.getElementById(id);

const API = window.bancoQuestoes;

function solicitarTexto(titulo, valorInicial = '', rotulo = 'Nome') {
    const dialogo = $('dialogoTexto');
    const form = $('formDialogoTexto');
    const input = $('dialogoTextoInput');
    const btnCancelar = $('btnDialogoTextoCancelar');
    if (!dialogo || !form || !input || !btnCancelar) return Promise.resolve(null);

    $('dialogoTextoTitle').textContent = titulo;
    $('dialogoTextoRotulo').textContent = rotulo;
    input.value = valorInicial || '';

    return new Promise(resolve => {
        const finalizar = valor => {
            form.removeEventListener('submit', onSubmit);
            btnCancelar.removeEventListener('click', onCancel);
            dialogo.removeEventListener('cancel', onCancel);
            if (dialogo.open) dialogo.close();
            resolve(valor);
        };
        const onSubmit = evento => {
            evento.preventDefault();
            finalizar(input.value);
        };
        const onCancel = evento => {
            if (evento) evento.preventDefault();
            finalizar(null);
        };
        form.addEventListener('submit', onSubmit);
        btnCancelar.addEventListener('click', onCancel);
        dialogo.addEventListener('cancel', onCancel);
        dialogo.showModal();
        try { input.focus(); input.select(); } catch (erro) {}
    });
}

let META_DIARIA = Number(localStorage.getItem('metaDiaria')) || 20;

const ROTULOS_TIPO = {
    estudo: 'Estudo',
    simulado: 'Simulado',
    revisao: 'Revisão'
};

const estado = {
    questoes: [],
    filtrosBanco: { total: 0, bancas: [], anos: [], secoes: [], cargos: [], orgaos: [] },
    questoesDetalhes: new Map(),
    relatorioSemanal: null,
    plano: null,
    raiox: null,
    editais: { aba: 'previstos', itens: [], previstos: [], meta: null, carregado: false, carregando: false, busca: '', uf: '', aberto: null, detalhe: null, verticalizado: null, verticalizadoAbertos: {} },
    filtros: [],
    painel: null,
    sessao: null,
    simulado: null,
    revisoes: { hoje: [], futuras: [] },
    banco: { limite: 30, modo: (localStorage.getItem('bancoModo') || 'detalhado'), ordenacao: (localStorage.getItem('bancoOrdenacao') || 'recente') },
    admin: { limite: 30, desbloqueado: false, senhaDefinida: false, aba: 'questoes' },
    flashcards: { lista: [], indice: 0, virado: false, area: '', topico: '', busca: '', revisoes: [], filaRevisao: [], revisaoIndice: 0, revisaoRevelada: false, usuario: [] },
    cadernos: [],
    importadas: [],
    textosBase: new Map(),
    importacao: { caminhoPDF: null, paginasFalhas: [] },
    buscaTexto: [],
    buscaTextoTermo: '',
    materiais: {
        lista: [],
        atual: null,
        pagina: 1,
        busca: [],
        questoes: [],
        requisicao: 0,
        blobUrl: null,
        blobMaterialId: null
    }
};


// ------------------------------------------------------
// UTILITÁRIOS
// ------------------------------------------------------

function el(tag, atributos = {}, ...filhos) {
    const no = document.createElement(tag);

    for (const [chave, valor] of Object.entries(atributos || {})) {
        if (valor === null || valor === undefined || valor === false) continue;

        if (chave === 'class') {
            no.className = valor;
        } else if (chave === 'text') {
            no.textContent = valor;
        } else if (chave === 'html') {
            no.innerHTML = valor;
        } else if (chave === 'value' && tag === 'textarea') {
            // O conteudo de um textarea nao vem do atributo "value".
            no.value = valor;
        } else if (chave.startsWith('on') && typeof valor === 'function') {
            no.addEventListener(chave.slice(2), valor);
        } else {
            no.setAttribute(chave, valor === true ? '' : valor);
        }
    }

    for (const filho of filhos.flat(2)) {
        if (filho === null || filho === undefined || filho === false) continue;
        no.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
    }

    return no;
}

function formatarTempo(totalSegundos) {
    const segundos = Math.max(0, Math.round(totalSegundos));
    const minutos = Math.floor(segundos / 60);
    const resto = String(segundos % 60).padStart(2, '0');

    return `${String(minutos).padStart(2, '0')}:${resto}`;
}

function formatarData(valor) {
    if (!valor) return '—';

    const texto = String(valor).trim();
    const data = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(texto)
            ? `${texto}T00:00:00`
            : texto.replace(' ', 'T')
    );

    if (Number.isNaN(data.getTime())) return valor;

    return data.toLocaleDateString('pt-BR');
}

function definirMensagem(elemento, texto, tipo = '') {
    elemento.textContent = texto;
    elemento.className = `mensagem ${tipo}`.trim();
}

function opcoesDisciplinaSelecionada() {
    return $('estudoDisciplina').value;
}

function textoAlternativa(questao, letra) {
    const alternativa = (questao.alternativas || [])
        .find(item => item.letra === letra);

    return alternativa ? alternativa.texto : '';
}

// Renderiza texto simples com suporte a negrito (**texto**) e lacunas
// (____) extraídas de PDFs com sublinhados, permitindo correção manual.
function escaparHtml(texto) {
    return String(texto ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function formatarHtmlTexto(texto) {
    const seguro = escaparHtml(texto);

    // Lacunas: quatro ou mais underscores -> span sublinhado (extraídas de PDFs)
    let html = seguro.replace(/_{4,}/g, '<span class="lacuna">&nbsp;&nbsp;&nbsp;&nbsp;</span>');

    // Sublinhado manual: __texto__
    html = html.replace(/__(.+?)__/g, '<u>$1</u>');

    // Negrito: **texto**
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    return html;
}

function renderizarTextoFormatado(elemento, texto) {
    if (!elemento) return;

    elemento.innerHTML = formatarHtmlTexto(texto);
}

function obterImagensQuestao(questao) {
    if (!questao) return [];

    let imagens = questao.imagens;

    if (typeof imagens === 'string') {
        try {
            imagens = JSON.parse(imagens);
        } catch (erro) {
            imagens = [];
        }
    }

    return Array.isArray(imagens) ? imagens.filter(Boolean) : [];
}

function renderizarImagensQuestao(container, questao) {
    if (!container) return;

    const imagens = obterImagensQuestao(questao);

    container.replaceChildren();

    if (imagens.length === 0) {
        container.hidden = true;
        return;
    }

    container.hidden = false;

    imagens.forEach((src, indice) => {
        const imagem = document.createElement('img');
        imagem.src = src;
        imagem.alt = `Imagem ${indice + 1} da questão`;
        imagem.loading = 'lazy';
        imagem.style.maxWidth = '100%';
        imagem.style.height = 'auto';
        imagem.style.display = 'block';
        imagem.style.margin = '8px 0';
        imagem.style.borderRadius = '8px';
        container.append(imagem);
    });
}

// Barra de correção manual de formatação (sublinhado e negrito)
// aplicada a um campo de texto (textarea/input).
function criarBarraFormatacao(campo) {
    const aplicar = (prefixo, sufixo) => {
        const inicio = campo.selectionStart ?? 0;
        const fim = campo.selectionEnd ?? 0;
        const valor = campo.value;
        if (fim <= inicio) {
            // Sem seleção: insere marcadores vazios no cursor.
            const novo = valor.slice(0, inicio) + prefixo + sufixo + valor.slice(fim);
            campo.value = novo;
            campo.focus();
            campo.setSelectionRange(inicio + prefixo.length, inicio + prefixo.length);
            campo.dispatchEvent(new Event('input'));
            return;
        }
        const selecionado = valor.slice(inicio, fim);
        const novo = valor.slice(0, inicio) + prefixo + selecionado + sufixo + valor.slice(fim);
        campo.value = novo;
        campo.focus();
        campo.setSelectionRange(inicio + prefixo.length, fim + prefixo.length);
        campo.dispatchEvent(new Event('input'));
    };

    return el('div', { class: 'barra-formatacao' },
        el('button', {
            type: 'button', class: 'botao secundario', text: 'Sublinhado',
            onclick: () => aplicar('__', '__')
        }),
        el('button', {
            type: 'button', class: 'botao secundario', text: 'Negrito',
            onclick: () => aplicar('**', '**')
        })
    );
}

// ------------------------------------------------------
// TEXTOS DE APOIO (texto lido antes de responder)
// ------------------------------------------------------

function anexarTextosBase(container, questao) {
    if (!container) return;

    container.replaceChildren();

    const textos = Array.isArray(questao.textos_base)
        ? questao.textos_base.filter(texto => texto && texto.conteudo)
        : [];

    textos.forEach((texto, indice) => {
        const rotulo = texto.titulo || `Texto ${indice + 1}`;

        const corpo = el('div', { class: 'texto-base-conteudo', hidden: true },
            el('p', { text: texto.conteudo })
        );

        const botao = el('button', {
            type: 'button',
            class: 'link-texto-base',
            text: `📄 ${rotulo} — ver texto de apoio`
        });

        botao.addEventListener('click', () => {
            corpo.hidden = !corpo.hidden;
            botao.textContent = corpo.hidden
                ? `📄 ${rotulo} — ver texto de apoio`
                : `📄 ${rotulo} — ocultar texto`;
        });

        container.append(el('div', { class: 'texto-base-item' }, botao, corpo));
    });
}


// ------------------------------------------------------
// NAVEGAÇÃO
// ------------------------------------------------------

function mostrarView(nome) {
    try { localStorage.setItem('ultimaView', nome); } catch (erro) {}

    document.querySelectorAll('.nav-item').forEach(botao => {
        botao.classList.toggle('ativo', botao.dataset.view === nome);
    });

    document.querySelectorAll('.view').forEach(view => {
        view.classList.toggle('ativa', view.dataset.panel === nome);
    });

    if (nome === 'inicio') carregarPainel();
    if (nome === 'estudar') {
        prepararViewEstudar();
        atualizarContagemEstudo();
    }
    if (nome === 'simulado') prepararViewSimulado();
    if (nome === 'revisoes') carregarRevisoes();
    if (nome === 'banco') {
        carregarCadernos();
        const det = $('btnModoDetalhado');
        const comp = $('btnModoCompacto');
        if (det) det.classList.toggle('ativo', estado.banco.modo === 'detalhado');
        if (comp) comp.classList.toggle('ativo', estado.banco.modo === 'compacto');
        const ord = $('bancoOrdenacao');
        if (ord) ord.value = estado.banco.ordenacao;
        preencherAssuntosBanco();
        preencherBancasBanco();
        preencherAnosBanco();
        preencherSecoesBanco();
        preencherFiltrosCargoOrgao('banco');
        renderizarBanco();
    }
    if (nome === 'materiais') carregarMateriais();
    if (nome === 'admin') abrirAdmin();
    if (nome === 'flashcards') prepararViewFlashcards();
    if (nome === 'plano') carregarPlano();
    if (nome === 'raiox') carregarRaioX();
    if (nome === 'editais') carregarEditais();
}

document.querySelectorAll('.nav-item').forEach(botao => {
    botao.addEventListener('click', () => mostrarView(botao.dataset.view));
});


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


// ------------------------------------------------------
// MATERIAIS DE ESTUDO
// ------------------------------------------------------

const ROTULOS_MATERIAL = {
    livro: 'Livro',
    dicionario: 'Dicionário',
    manual: 'Manual',
    outro: 'Outro'
};

async function carregarMateriais() {
    const container = $('materiaisLista');

    if (!container) return;

    try {
        estado.materiais.lista = await API.listarMateriais();
        preencherFiltroMateriais();
        renderizarMateriais();
    } catch (erro) {
        container.replaceChildren(
            el('p', { class: 'texto-apoio', text: erro.message })
        );
    }
}

function preencherFiltroMateriais() {
    const select = $('materialFiltroDisciplina');
    const atual = select.value;
    const disciplinas = [...new Set(
        estado.materiais.lista
            .map(material => material.disciplina)
            .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    select.replaceChildren(
        el('option', { value: '', text: 'Todas' }),
        ...disciplinas.map(disciplina =>
            el('option', { value: disciplina, text: disciplina })
        )
    );

    if (disciplinas.includes(atual)) select.value = atual;
}

function renderizarMateriais() {
    const container = $('materiaisLista');
    const filtro = $('materialFiltroDisciplina').value;
    const lista = estado.materiais.lista.filter(material =>
        !filtro || material.disciplina === filtro
    );

    container.replaceChildren();

    if (lista.length === 0) {
        container.append(el('p', { class: 'texto-apoio', text: 'Nenhum material anexado ainda.' }));
        return;
    }

    lista.forEach(material => {
        const card = el('article', { class: 'material-card' });

        card.append(
            el('h3', { text: material.titulo }),
            el('div', { class: 'material-card-meta' },
                el('span', {
                    class: 'etiqueta',
                    text: ROTULOS_MATERIAL[material.tipo] || 'Material'
                }),
                material.disciplina
                    ? el('span', { class: 'etiqueta clara', text: material.disciplina })
                    : null,
                el('span', {
                    class: 'etiqueta clara',
                    text: `${material.total_paginas} páginas`
                })
            ),
            el('p', {
                class: 'texto-apoio',
                text: `${material.nome_arquivo} · ${material.paginas_com_texto} páginas com texto`
            }),
            el('div', { class: 'material-card-acoes' },
                el('button', {
                    type: 'button', class: 'botao', text: 'Abrir',
                    onclick: () => abrirMaterial(material.id)
                }),
                el('button', {
                    type: 'button', class: 'botao secundario', text: 'Excluir',
                    onclick: () => excluirMaterialBiblioteca(material)
                })
            )
        );

        container.append(card);
    });
}

async function selecionarArquivoMaterial() {
    try {
        const arquivo = await API.selecionarArquivoMaterial();

        if (!arquivo) return;

        $('materialCaminho').value = arquivo.caminho;
        $('materialArquivoNome').textContent = arquivo.nome_arquivo;
        $('btnAnexarMaterial').disabled = false;

        if (!$('materialTitulo').value.trim()) {
            $('materialTitulo').value = arquivo.titulo;
        }

        definirMensagem(
            $('materialMensagem'),
            'Arquivo selecionado. Confira os dados e clique em Anexar material.',
            ''
        );
    } catch (erro) {
        definirMensagem($('materialMensagem'), erro.message, 'erro');
    }
}

async function anexarMaterial() {
    const caminho = $('materialCaminho').value;

    if (!caminho) {
        definirMensagem($('materialMensagem'), 'Selecione um arquivo primeiro.', 'erro');
        return;
    }

    const botao = $('btnAnexarMaterial');
    const rotulo = botao.textContent;

    botao.disabled = true;
    botao.textContent = 'Processando material...';

    try {
        const resultado = await API.importarMaterial({
            caminho,
            titulo: $('materialTitulo').value,
            tipo: $('materialTipo').value,
            disciplina: $('materialDisciplina').value
        });

        definirMensagem($('materialMensagem'), 'Material anexado com sucesso!', 'sucesso');

        $('materialCaminho').value = '';
        $('materialArquivoNome').textContent = 'Nenhum arquivo selecionado';
        $('materialTitulo').value = '';
        $('materialDisciplina').value = '';

        await carregarMateriais();
        await abrirMaterial(resultado.id);

    } catch (erro) {
        definirMensagem($('materialMensagem'), erro.message, 'erro');
    } finally {
        botao.textContent = rotulo;
        botao.disabled = !$('materialCaminho').value;
    }
}

function renderizarSumarioMaterial(material) {
    const container = $('materialSumario');

    if (!container) return;

    const itens = Array.isArray(material?.sumario) ? material.sumario : [];

    container.replaceChildren();

    if (itens.length === 0) {
        container.hidden = true;
        return;
    }

    container.hidden = false;

    container.append(
        el('h3', { class: 'subtitulo', text: `Sumário (${itens.length} tópicos)` }),
        el('p', {
            class: 'texto-apoio',
            text: 'Clique em um tópico para abrir a página correspondente do PDF.'
        })
    );

    const lista = el('div', { class: 'material-sumario-lista' });

    itens.forEach(item => {
        const nivel = Math.min(Math.max(Number(item.nivel) || 0, 0), 4);

        const botao = el('button', {
            type: 'button',
            class: 'material-sumario-item'
        },
            el('span', {
                class: 'material-sumario-titulo',
                style: `padding-left:${nivel * 16}px`,
                text: item.titulo
            }),
            el('span', {
                class: 'material-sumario-pagina',
                text: `p. ${item.pagina}`
            })
        );

        botao.addEventListener('click', async () => {
            await carregarPaginaMaterial(item.pagina);
            $('materialConteudo').scrollIntoView({
                behavior: 'smooth',
                block: 'start'
            });
        });

        lista.append(botao);
    });

    container.append(lista);
}

async function abrirMaterialNaPagina(id, pagina) {
    mostrarView('materiais');
    await carregarMateriais();
    await abrirMaterial(id, pagina);
}

async function abrirMaterial(id, paginaInicial = 1) {
    try {
        const material = await API.obterMaterial(id);

        estado.materiais.atual = material;
        estado.materiais.pagina = Math.max(1, Number(paginaInicial) || 1);
        estado.materiais.busca = [];
        estado.materiais.questoes = [];

        renderizarSumarioMaterial(material);

        $('materialLeitor').hidden = false;
        $('materialLeitorTitulo').textContent = material.titulo;
        $('materialLeitorInfo').textContent = [
            ROTULOS_MATERIAL[material.tipo] || 'Material',
            material.disciplina,
            `${material.total_paginas} páginas`
        ].filter(Boolean).join(' · ');

        $('materialBusca').value = '';
        $('materialBuscaMensagem').textContent = '';
        $('materialBuscaMensagem').className = 'mensagem';
        $('materialBuscaResultados').hidden = true;
        $('materialBuscaResultados').replaceChildren();
        $('materialQuestoesExtraidas').hidden = true;
        $('materialQuestoesExtraidas').replaceChildren();

        await carregarPaginaMaterial(estado.materiais.pagina);

        $('materialLeitor').scrollIntoView({ behavior: 'smooth', block: 'start' });

    } catch (erro) {
        alert(erro.message);
    }
}

function fecharMaterial() {
    estado.materiais.atual = null;
    estado.materiais.busca = [];
    estado.materiais.questoes = [];
    estado.materiais.requisicao++;

    $('materialLeitor').hidden = true;
    $('materialConteudo').replaceChildren();
    $('materialBuscaResultados').replaceChildren();
    $('materialQuestoesExtraidas').replaceChildren();
    $('materialSumario').replaceChildren();
    $('materialSumario').hidden = true;
}

function materialEhPdf(material) {
    return Boolean(material?.caminho) &&
        /\.pdf$/i.test(material.nome_arquivo || material.caminho);
}

function urlPdfNaPagina(material, pagina) {
    const caminho = String(material.caminho).replace(/\\/g, '/').replace(/^\/+/, '');

    return `local-file:///${encodeURI(caminho)}#page=${pagina}`;
}

async function relocalizarPdfMaterial(material, pagina) {
    const arquivo = await API.selecionarArquivoMaterial();
    if (!arquivo) return;

    const atualizado = await API.atualizarMaterial({
        id: material.id,
        caminho: arquivo.caminho,
        nome_arquivo: arquivo.nome_arquivo,
        titulo: material.titulo
    });

    if (estado.materiais.atual && estado.materiais.atual.id === material.id) {
        estado.materiais.atual = atualizado;
    }

    if (estado.materiais.blobUrl) {
        URL.revokeObjectURL(estado.materiais.blobUrl);
        estado.materiais.blobUrl = null;
        estado.materiais.blobMaterialId = null;
    }

    await carregarPaginaMaterial(pagina);
}

async function carregarPaginaMaterial(numero) {
    const material = estado.materiais.atual;

    if (!material) return;

    const total = Math.max(1, material.total_paginas || 1);
    const pagina = Math.min(Math.max(1, Number(numero) || 1), total);

    estado.materiais.pagina = pagina;
    const requisicao = ++estado.materiais.requisicao;

    $('materialPaginaAtual').textContent = `Página ${pagina} de ${total}`;
    $('btnMaterialAnterior').disabled = pagina <= 1;
    $('btnMaterialProxima').disabled = pagina >= total;
    $('materialIrPagina').value = pagina;

    const container = $('materialConteudo');
    const ehPdf = materialEhPdf(material);

    container.classList.toggle('material-conteudo-pdf', ehPdf);

    if (ehPdf) {
        let blobUrl = estado.materiais.blobUrl;

        if (!blobUrl || estado.materiais.blobMaterialId !== material.id) {
            if (blobUrl) URL.revokeObjectURL(blobUrl);
            blobUrl = null;

            try {
                const resposta = await fetch(urlPdfNaPagina(material, 1).split('#')[0]);
                if (!resposta.ok) throw new Error('Falha ao carregar o PDF.');
                const blob = await resposta.blob();
                blobUrl = URL.createObjectURL(blob);
                estado.materiais.blobUrl = blobUrl;
                estado.materiais.blobMaterialId = material.id;
            } catch (erro) {
                // Tenta localizar o arquivo automaticamente por nome.
                try {
                    const caminhoEncontrado = await API.localizarPorNomeMaterial(material.nome_arquivo);
                    if (caminhoEncontrado) {
                        const atualizado = await API.atualizarMaterial({
                            id: material.id,
                            caminho: caminhoEncontrado,
                            nome_arquivo: material.nome_arquivo,
                            titulo: material.titulo
                        });
                        if (estado.materiais.atual && estado.materiais.atual.id === material.id) {
                            estado.materiais.atual = atualizado;
                        }
                        if (estado.materiais.blobUrl) {
                            URL.revokeObjectURL(estado.materiais.blobUrl);
                            estado.materiais.blobUrl = null;
                            estado.materiais.blobMaterialId = null;
                        }
                        await carregarPaginaMaterial(pagina);
                        return;
                    }
                } catch (erroBusca) {}

                const mensagem = el('p', { class: 'texto-apoio', text: `Não foi possível abrir o PDF: ${erro.message}` });
                const botaoLocalizar = el('button', {
                    type: 'button', class: 'botao', text: 'Localizar arquivo',
                    onclick: async () => {
                        try {
                            await relocalizarPdfMaterial(material, pagina);
                        } catch (erroLocalizar) {
                            definirMensagem(
                                $('materialMensagem'),
                                erroLocalizar.message || 'Não foi possível localizar o arquivo.',
                                'erro'
                            );
                        }
                    }
                });
                container.replaceChildren(mensagem, botaoLocalizar);
                return;
            }
        }

        container.replaceChildren(
            el('iframe', {
                class: 'material-pdf-frame',
                title: `${material.titulo} — página ${pagina}`,
                src: `${blobUrl}#page=${pagina}`
            })
        );
        return;
    }

    container.replaceChildren(
        el('p', { class: 'texto-apoio', text: 'Carregando página...' })
    );

    try {
        const dados = await API.obterPaginaMaterial({
            id: material.id,
            numero: pagina
        });

        if (requisicao !== estado.materiais.requisicao) return;

        if (String(dados.texto || '').trim()) {
            container.replaceChildren(
                el('div', { class: 'material-texto', text: dados.texto })
            );
            return;
        }

        container.replaceChildren(
            el('p', {
                class: 'texto-apoio',
                text: 'Esta página não possui texto extraído do PDF.'
            })
        );

    } catch (erro) {
        container.replaceChildren(
            el('p', { class: 'texto-apoio', text: erro.message })
        );
    }
}

function criarTrechoBusca(texto, termo) {
    const conteudo = String(texto || '');
    const indice = conteudo.toLowerCase().indexOf(String(termo || '').toLowerCase());

    if (indice < 0) return conteudo.slice(0, 240).replace(/\s+/g, ' ').trim();

    const inicio = Math.max(0, indice - 110);
    const fim = Math.min(conteudo.length, indice + String(termo).length + 150);

    return `${inicio > 0 ? '…' : ''}${conteudo.slice(inicio, fim).replace(/\s+/g, ' ').trim()}${fim < conteudo.length ? '…' : ''}`;
}

async function buscarNoMaterialAtual() {
    const material = estado.materiais.atual;

    if (!material) return;

    const termo = $('materialBusca').value.trim();

    if (termo.length < 2) {
        definirMensagem(
            $('materialBuscaMensagem'),
            'Digite pelo menos dois caracteres para buscar.',
            'erro'
        );
        return;
    }

    definirMensagem($('materialBuscaMensagem'), 'Buscando...', '');

    try {
        const resultados = await API.buscarNoMaterial({
            id: material.id,
            termo
        });

        estado.materiais.busca = resultados;

        const container = $('materialBuscaResultados');
        container.replaceChildren();
        container.hidden = false;

        if (resultados.length === 0) {
            definirMensagem(
                $('materialBuscaMensagem'),
                'Nenhum trecho encontrado neste material.',
                ''
            );
            return;
        }

        resultados.forEach(resultado => {
            const botao = el('button', { type: 'button', class: 'material-resultado' },
                el('strong', { text: `Página ${resultado.numero}` }),
                el('span', { text: criarTrechoBusca(resultado.texto, termo) })
            );

            botao.addEventListener('click', async () => {
                await carregarPaginaMaterial(resultado.numero);
                $('materialConteudo').scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            });

            container.append(botao);
        });

        definirMensagem(
            $('materialBuscaMensagem'),
            `${resultados.length} página(s) com o termo buscado.`,
            'sucesso'
        );

    } catch (erro) {
        definirMensagem($('materialBuscaMensagem'), erro.message, 'erro');
    }
}

async function extrairQuestoesDoMaterialAtual() {
    const material = estado.materiais.atual;

    if (!material) return;

    const botao = $('btnMaterialExtrairQuestoes');
    const rotulo = botao.textContent;

    botao.disabled = true;
    botao.textContent = 'Extraindo...';

    try {
        const dados = await API.extrairQuestoesMaterial(material.id);
        estado.materiais.questoes = dados.questoes || [];
        renderizarQuestoesExtraidas(dados);
    } catch (erro) {
        definirMensagem($('materialBuscaMensagem'), erro.message, 'erro');
    } finally {
        botao.disabled = false;
        botao.textContent = rotulo;
    }
}

async function mapearDisciplinasDoMaterialAtual() {
    const material = estado.materiais.atual;

    if (!material) return;

    const disciplinas = [...new Set([
        material.disciplina,
        ...estado.filtros.map(item => item.disciplina),
        ...estado.materiais.lista.map(item => item.disciplina)
    ].filter(Boolean))];

    if (disciplinas.length === 0) {
        definirMensagem(
            $('materialBuscaMensagem'),
            'Cadastre questões ou informe a disciplina do material para mapear conteúdos.',
            'erro'
        );
        return;
    }

    const botao = $('btnMaterialMapearDisciplinas');
    const rotulo = botao.textContent;

    botao.disabled = true;
    botao.textContent = 'Mapeando...';

    try {
        const grupos = await API.mapearDisciplinasMaterial({
            id: material.id,
            disciplinas
        });

        renderizarDisciplinasExtraidas(grupos);
    } catch (erro) {
        definirMensagem($('materialBuscaMensagem'), erro.message, 'erro');
    } finally {
        botao.disabled = false;
        botao.textContent = rotulo;
    }
}

async function reprocessarMaterialAtual() {
    const material = estado.materiais.atual;

    if (!material) return;

    const botao = $('btnMaterialReprocessar');
    const rotulo = botao.textContent;

    botao.disabled = true;
    botao.textContent = 'Reprocessando...';

    definirMensagem(
        $('materialBuscaMensagem'),
        'Extraindo novamente o texto do arquivo original...',
        ''
    );

    try {
        const atualizado = await API.reprocessarMaterial(material.id);

        estado.materiais.atual = atualizado;

        renderizarSumarioMaterial(atualizado);

        $('materialLeitorInfo').textContent = [
            ROTULOS_MATERIAL[atualizado.tipo] || 'Material',
            atualizado.disciplina,
            `${atualizado.total_paginas} páginas`
        ].filter(Boolean).join(' · ');

        await carregarMateriais();
        await carregarPaginaMaterial(estado.materiais.pagina);

        definirMensagem(
            $('materialBuscaMensagem'),
            'Texto reprocessado com sucesso.',
            'sucesso'
        );
    } catch (erro) {
        definirMensagem($('materialBuscaMensagem'), erro.message, 'erro');
    } finally {
        botao.disabled = false;
        botao.textContent = rotulo;
    }
}

function renderizarDisciplinasExtraidas(grupos) {
    const container = $('materialQuestoesExtraidas');

    container.replaceChildren();
    container.hidden = false;

    container.append(
        el('h3', { class: 'subtitulo', text: `Conteúdos por disciplina (${grupos.length})` }),
        el('p', {
            class: 'texto-apoio',
            text: 'Páginas do material relacionadas às disciplinas cadastradas.'
        })
    );

    if (grupos.length === 0) {
        container.append(
            el('p', {
                class: 'texto-apoio',
                text: 'Nenhuma página corresponde às disciplinas cadastradas.'
            })
        );
        return;
    }

    grupos.forEach(grupo => {
        const card = el('article', { class: 'material-questao' },
            el('h4', { text: grupo.disciplina }),
            el('p', {
                class: 'texto-apoio',
                text: `${grupo.paginas.length} página(s) encontrada(s)`
            })
        );

        const lista = el('div', { class: 'material-resultados' });

        grupo.paginas.forEach(pagina => {
            const botao = el('button', { type: 'button', class: 'material-resultado' },
                el('strong', { text: `Página ${pagina.numero}` }),
                el('span', { text: pagina.trecho })
            );

            botao.addEventListener('click', async () => {
                await carregarPaginaMaterial(pagina.numero);
                $('materialConteudo').scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            });

            lista.append(botao);
        });

        card.append(lista);
        container.append(card);
    });
}

function renderizarQuestoesExtraidas(dados) {
    const container = $('materialQuestoesExtraidas');
    const questoes = dados.questoes || [];

    container.replaceChildren();
    container.hidden = false;

    container.append(
        el('h3', { class: 'subtitulo', text: `Questões encontradas (${questoes.length})` }),
        el('p', {
            class: 'texto-apoio',
            text: 'Confira o enunciado e as alternativas antes de usar no cadastro.'
        })
    );

    if (questoes.length === 0) {
        container.append(
            el('p', {
                class: 'texto-apoio',
                text: 'Nenhuma questão com alternativas foi identificada automaticamente.'
            })
        );
        return;
    }

    questoes.forEach(questao => {
        const card = el('article', { class: 'material-questao' });

        card.append(
            el('p', {
                class: 'texto-apoio',
                text: `Questão ${questao.numero} — página ${questao.pagina}`
            }),
            el('p', { text: questao.enunciado }),
            el('ol', {},
                ...questao.alternativas.map(alternativa =>
                    el('li', { text: `${alternativa.letra}) ${alternativa.texto}` })
                )
            ),
            el('button', {
                type: 'button', class: 'botao secundario', text: 'Usar no cadastro',
                onclick: () => usarQuestaoExtraida(questao)
            })
        );

        container.append(card);
    });
}

function usarQuestaoExtraida(questao) {
    const material = estado.materiais.atual;

    irParaAdminAba('cadastrar');

    $('disciplina').value = material?.disciplina || '';
    $('assunto').value = material ? `Material: ${material.titulo}` : '';
    $('enunciado').value = questao.enunciado;
    tipo.value = 'multipla_escolha';
    atualizarTipo();

    ['A', 'B', 'C', 'D', 'E'].forEach(letra => {
        const alternativa = questao.alternativas.find(item => item.letra === letra);
        $(`alt${letra}`).value = alternativa ? alternativa.texto : '';
    });

    gabarito.value = 'A';

    const aviso = questao.alternativas.length < 5
        ? ' Esta questão tem quatro alternativas; a letra E pode ficar vazia.'
        : '';

    definirMensagem($('mensagem'), `Questão extraída do material. Revise e salve.${aviso}`, '');

    $('formQuestao').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('disciplina').focus();
}

async function excluirMaterialBiblioteca(material) {
    if (!window.confirm(`Excluir o material "${material.titulo}"?`)) return;

    try {
        await API.excluirMaterial(material.id);

        if (estado.materiais.atual?.id === material.id) {
            fecharMaterial();
        }

        await carregarMateriais();
    } catch (erro) {
        alert(erro.message);
    }
}

$('btnSelecionarMaterial')?.addEventListener('click', selecionarArquivoMaterial);
$('btnAnexarMaterial')?.addEventListener('click', anexarMaterial);
$('materialFiltroDisciplina')?.addEventListener('change', renderizarMateriais);
$('btnFecharMaterial')?.addEventListener('click', fecharMaterial);
$('btnMaterialAnterior')?.addEventListener('click', () => {
    carregarPaginaMaterial(estado.materiais.pagina - 1);
});
$('btnMaterialProxima')?.addEventListener('click', () => {
    carregarPaginaMaterial(estado.materiais.pagina + 1);
});
$('btnMaterialIr')?.addEventListener('click', () => {
    carregarPaginaMaterial($('materialIrPagina').value);
});
$('materialIrPagina')?.addEventListener('keydown', evento => {
    if (evento.key === 'Enter') {
        evento.preventDefault();
        carregarPaginaMaterial($('materialIrPagina').value);
    }
});
$('btnMaterialBuscar')?.addEventListener('click', buscarNoMaterialAtual);
$('materialBusca')?.addEventListener('keydown', evento => {
    if (evento.key === 'Enter') {
        evento.preventDefault();
        buscarNoMaterialAtual();
    }
});
$('btnMaterialReprocessar')?.addEventListener('click', reprocessarMaterialAtual);
$('btnMaterialMapearDisciplinas')?.addEventListener('click', mapearDisciplinasDoMaterialAtual);
$('btnMaterialExtrairQuestoes')?.addEventListener('click', extrairQuestoesDoMaterialAtual);


// ------------------------------------------------------
// CADASTRO DE QUESTÃO
// ------------------------------------------------------

const form = $('formQuestao');
const tipo = $('tipo');
const gabarito = $('gabarito');
const grupoAlternativas = $('grupoAlternativas');
const mensagem = $('mensagem');

function atualizarTipo() {
    const multipla = tipo.value === 'multipla_escolha';

    grupoAlternativas.hidden = !multipla;

    const opcoes = multipla
        ? ['A', 'B', 'C', 'D', 'E']
        : ['Certo', 'Errado'];

    gabarito.replaceChildren();

    opcoes.forEach(opcao => {
        gabarito.append(el('option', {
            value: opcao,
            text: multipla ? `Alternativa ${opcao}` : opcao
        }));
    });
}

tipo.addEventListener('change', atualizarTipo);

form.addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const multipla = tipo.value === 'multipla_escolha';

    const alternativas = ['A', 'B', 'C', 'D', 'E'].map(letra => ({
        letra,
        texto: $(`alt${letra}`).value
    }));

    // Permite questões com quatro alternativas (comuns em algumas provas
    // e em conteúdos extraídos de materiais).
    while (alternativas.length > 4 && !alternativas[alternativas.length - 1].texto.trim()) {
        alternativas.pop();
    }

    const dados = {
        disciplina: $('disciplina').value,
        assunto: $('assunto').value,
        enunciado: $('enunciado').value,
        comentario: $('comentario')?.value || '',
        tipo: tipo.value,
        gabarito: gabarito.value,
        alternativas: multipla ? alternativas : []
    };

    try {
        await API.cadastrar(dados);

        form.reset();
        atualizarTipo();

        definirMensagem(mensagem, 'Questão cadastrada com sucesso!', 'sucesso');

        await recarregarTudo();

    } catch (erro) {
        definirMensagem(mensagem, erro.message, 'erro');
    }
});


// ------------------------------------------------------
// IMPORTAÇÃO DE PDF
// ------------------------------------------------------

function validarQuestaoImportada(questao) {
    const erros = [];

    if (!questao.revisada) {
        erros.push('Confirme a revisão desta questão.');
    }

    if (!String(questao.disciplina || '').trim()) {
        erros.push('Informe a disciplina.');
    }

    if (!String(questao.enunciado || '').trim()) {
        erros.push('O enunciado está vazio.');
    }

    const numeroQuestao = Number.parseInt(String(questao.numero ?? '').trim(), 10);

    if (!Number.isFinite(numeroQuestao) || numeroQuestao <= 0) {
        erros.push('Informe um número de questão válido.');
    }

    if (!['multipla_escolha', 'certo_errado'].includes(questao.tipo)) {
        erros.push('Tipo de questão inválido.');
        return erros;
    }

    if (questao.tipo === 'multipla_escolha') {
        const alternativas = Array.isArray(questao.alternativas)
            ? questao.alternativas
            : [];

        if (alternativas.length < 4 || alternativas.length > 5) {
            erros.push('A questão deve possuir quatro ou cinco alternativas.');
        }

        const letras = alternativas.map(alternativa =>
            String(alternativa.letra || '').trim().toUpperCase()
        );

        if (new Set(letras).size !== letras.length) {
            erros.push('Existem letras de alternativas repetidas.');
        }

        if (letras.some(letra => !['A', 'B', 'C', 'D', 'E'].includes(letra))) {
            erros.push('Existe uma letra de alternativa inválida.');
        }

        if (alternativas.some(alternativa => !String(alternativa.texto || '').trim())) {
            erros.push('Existe alternativa sem texto.');
        }

        const resposta = String(questao.gabarito || '').trim().toUpperCase();

        if (!letras.includes(resposta)) {
            erros.push('O gabarito não corresponde a uma alternativa.');
        }
    }

    if (questao.tipo === 'certo_errado') {
        if (!['Certo', 'Errado'].includes(questao.gabarito)) {
            erros.push('O gabarito deve ser Certo ou Errado.');
        }
    }

    return erros;
}

window.validarQuestaoImportada = validarQuestaoImportada;

function exibirQuestaoImportada(questao) {
    const detalhe = $('detalheQuestaoImportada');
    detalhe.replaceChildren();

    function criarCampo(rotulo, valor, aoAlterar, multiline = false) {
        const campo = el(multiline ? 'textarea' : 'input', multiline
            ? { rows: 5, value: valor ?? '' }
            : { value: valor ?? '' });

        campo.addEventListener('input', () => {
            aoAlterar(campo.value);
            atualizarValidacao();
        });

        detalhe.append(el('div', { class: 'campo' },
            el('label', { text: rotulo }),
            campo
        ));

        return campo;
    }

    const tituloQuestaoImportada = el('h3', { text: `Questão ${questao.numero}` });
    detalhe.append(tituloQuestaoImportada);

    const campoNumeroQuestao = criarCampo('Número', questao.numero, valor => {
        const numero = Number.parseInt(String(valor).trim(), 10);
        questao.numero = Number.isFinite(numero) ? numero : valor;
        tituloQuestaoImportada.textContent = `Questão ${questao.numero}`;
        renderizarListaImportadas();
    });
    campoNumeroQuestao.type = 'number';
    campoNumeroQuestao.min = '1';
    campoNumeroQuestao.step = '1';

    criarCampo('Instituição', questao.instituicao, valor => {
        questao.instituicao = valor;
    });

    criarCampo('Banca', questao.banca, valor => {
        questao.banca = valor;
    });

    criarCampo('Ano', questao.ano, valor => {
        questao.ano = valor;
    });

    criarCampo('Disciplina', questao.disciplina, valor => {
        questao.disciplina = valor;
    });

    criarCampo('Assunto', questao.assunto, valor => {
        questao.assunto = valor;
    });

    const campoEnunciado = criarCampo('Enunciado', questao.enunciado, valor => {
        questao.enunciado = valor;
    }, true);

    // Barra de correção manual de formatação (sublinhado e negrito).
    detalhe.append(criarBarraFormatacao(campoEnunciado));

    const imagensImportadas = el('div', { class: 'imagens-questao' });
    renderizarImagensQuestao(imagensImportadas, questao);
    detalhe.append(imagensImportadas);

    const textosBase = (questao.textos_base || [])
        .map(identificador => estado.textosBase.get(identificador))
        .filter(Boolean);

    if (textosBase.length > 0) {
        detalhe.append(el('h4', { text: 'Texto de apoio' }));

        textosBase.forEach(texto => {
            const conteudo = el('textarea', {
                rows: 7,
                value: texto.conteudo
            });

            conteudo.addEventListener('input', () => {
                texto.conteudo = conteudo.value;
            });

            detalhe.append(el('div', { class: 'campo' },
                el('label', { text: texto.titulo || 'Texto' }),
                conteudo
            ));
        });
    }

    detalhe.append(el('h4', { text: 'Alternativas' }));

    const containerAlternativas = el('div', { class: 'alternativas-importadas' });

    // Barra de formatação aplicada ao campo de alternativa em foco.
    const barraAlt = el('div', { class: 'barra-formatacao' });
    let ultimoCampoAlternativa = null;
    containerAlternativas.addEventListener('focusin', evento => {
        if (evento.target.matches('input, textarea')) {
            ultimoCampoAlternativa = evento.target;
        }
    });
    const aplicarAlt = (prefixo, sufixo) => {
        const ativo = document.activeElement;
        const campo = (ativo && containerAlternativas.contains(ativo))
            ? ativo
            : (ultimoCampoAlternativa || containerAlternativas.querySelector('input, textarea'));
        if (!campo) return;
        const inicio = campo.selectionStart ?? 0;
        const fim = campo.selectionEnd ?? 0;
        const valor = campo.value;
        let novo;
        if (fim <= inicio) {
            novo = valor.slice(0, inicio) + prefixo + sufixo + valor.slice(fim);
            campo.value = novo;
            campo.focus();
            campo.setSelectionRange(inicio + prefixo.length, inicio + prefixo.length);
        } else {
            const selecionado = valor.slice(inicio, fim);
            novo = valor.slice(0, inicio) + prefixo + selecionado + sufixo + valor.slice(fim);
            campo.value = novo;
            campo.focus();
            campo.setSelectionRange(inicio + prefixo.length, fim + prefixo.length);
        }
        campo.dispatchEvent(new Event('input'));
    };
    barraAlt.append(
        el('button', {
            type: 'button', class: 'botao secundario', text: 'Sublinhado',
            onmousedown: evento => evento.preventDefault(),
            onclick: () => aplicarAlt('__', '__')
        }),
        el('button', {
            type: 'button', class: 'botao secundario', text: 'Negrito',
            onmousedown: evento => evento.preventDefault(),
            onclick: () => aplicarAlt('**', '**')
        })
    );
    detalhe.append(barraAlt);
    detalhe.append(containerAlternativas);

    const labelGabarito = el('label', { text: 'Gabarito' });
    detalhe.append(labelGabarito);

    const selectGabarito = el('select');
    detalhe.append(selectGabarito);

    function atualizarOpcoesGabarito() {
        const valorAtual = selectGabarito.value || questao.gabarito || '';

        selectGabarito.replaceChildren();

        const opcoesGabarito = questao.tipo === 'certo_errado'
            ? ['Certo', 'Errado']
            : (questao.alternativas || []).map(alternativa => alternativa.letra);

        opcoesGabarito.forEach(opcao => {
            selectGabarito.append(el('option', { value: opcao, text: opcao }));
        });

        if (opcoesGabarito.includes(valorAtual)) {
            selectGabarito.value = valorAtual;
        } else if (questao.gabarito && opcoesGabarito.includes(questao.gabarito)) {
            selectGabarito.value = questao.gabarito;
        } else {
            selectGabarito.value = '';
        }

        if (selectGabarito.value) {
            questao.gabarito = selectGabarito.value;
        }
    }

    function renderizarAlternativas() {
        containerAlternativas.replaceChildren();

        (questao.alternativas || []).forEach((alternativa, indice) => {
            const linha = el('div', { class: 'campo campo-alternativa' });

            const rotulo = el('label', {
                text: `Alternativa ${alternativa.letra || String.fromCharCode(65 + indice)}`
            });

            const campo = el('input', { value: alternativa.texto ?? '' });

            campo.addEventListener('input', () => {
                alternativa.texto = campo.value;
                atualizarValidacao();
            });

            const botaoRemover = el('button', {
                type: 'button',
                class: 'botao secundario',
                text: 'Remover'
            });

            botaoRemover.addEventListener('click', () => {
                (questao.alternativas || []).splice(indice, 1);
                (questao.alternativas || []).forEach((item, posicao) => {
                    item.letra = String.fromCharCode(65 + posicao);
                });

                renderizarAlternativas();
                atualizarOpcoesGabarito();
                atualizarValidacao();
                renderizarListaImportadas();
            });

            linha.append(rotulo, campo, botaoRemover);
            containerAlternativas.append(linha);
        });

        const letrasUsadas = new Set(
            (questao.alternativas || []).map(alternativa => alternativa.letra)
        );
        const proximaLetra = ['A', 'B', 'C', 'D', 'E']
            .find(letra => !letrasUsadas.has(letra));

        const botaoAdicionar = el('button', {
            type: 'button',
            class: 'botao secundario',
            text: 'Adicionar alternativa'
        });

        if (!proximaLetra) {
            botaoAdicionar.disabled = true;
        }

        botaoAdicionar.addEventListener('click', () => {
            if (!proximaLetra) return;

            questao.alternativas = questao.alternativas || [];
            questao.alternativas.push({
                letra: proximaLetra,
                texto: ''
            });

            renderizarAlternativas();
            atualizarOpcoesGabarito();
            atualizarValidacao();
            renderizarListaImportadas();
        });

        containerAlternativas.append(botaoAdicionar);
    }

    renderizarAlternativas();
    atualizarOpcoesGabarito();

    selectGabarito.addEventListener('change', () => {
        questao.gabarito = selectGabarito.value;
        atualizarValidacao();
    });


    detalhe.append(el('h4', { text: 'Avisos da extração' }));
    detalhe.append(el('p', {
        class: 'texto-apoio',
        text: questao.avisos?.length
            ? questao.avisos.join(' | ')
            : 'Nenhum aviso identificado.'
    }));

    const areaValidacao = el('div');
    detalhe.append(areaValidacao);

    function atualizarValidacao() {
        const erros = validarQuestaoImportada(questao);

        areaValidacao.replaceChildren();

        if (erros.length > 0) {
            areaValidacao.append(
                el('h4', { text: 'Questão necessita de revisão' }),
                el('ul', { class: 'lista-erros' },
                    ...erros.map(erro => el('li', { text: erro }))
                )
            );
        } else {
            areaValidacao.append(
                el('h4', { text: 'Questão apta para importação' }),
                el('p', {
                    class: 'texto-apoio',
                    text: 'Nenhum problema de validação identificado.'
                })
            );
        }
    }

    const checkboxRevisao = el('input', { type: 'checkbox' });

    checkboxRevisao.checked = Boolean(questao.revisada);

    checkboxRevisao.addEventListener('change', () => {
        questao.revisada = checkboxRevisao.checked;
        atualizarValidacao();
    });

    detalhe.append(el('label', { class: 'opcao-disciplina' },
        checkboxRevisao,
        ' Conferi esta questão e seus dados.'
    ));

    detalhe.append(el('p', {
        class: 'texto-apoio',
        text: `Situação da extração: ${questao.status}`
    }));

    atualizarValidacao();
}

function interpretarGabaritoEmLote(texto, questoes) {
    const mapa = new Map();

    if (!texto || questoes.length === 0) return mapa;

    // Tabela de gabarito: números em uma linha/sequência e letras em outra,
    // com a mesma quantidade (ex.: "1 2 3 ... 20" seguido de "D A E ... B").
    const numsTabela = [...texto.matchAll(/\b(\d{1,3})\b/g)].map(m => Number(m[1]));
    const letsTabela = [...texto.matchAll(/\b([A-E])\b/gi)].map(m => m[1].toUpperCase());

    if (numsTabela.length >= 2 && numsTabela.length === letsTabela.length) {
        numsTabela.forEach((numero, indice) => {
            mapa.set(numero, letsTabela[indice]);
        });

        return mapa;
    }

    const pares = [...texto.matchAll(/(\d{1,3})\s*[-–—:.)]?\s*([A-E])\b/gi)];

    if (pares.length >= 2) {
        pares.forEach(item => {
            mapa.set(Number(item[1]), item[2].toUpperCase());
        });

        return mapa;
    }

    const letras = texto.replace(/[^A-Ea-e]/g, '').toUpperCase();

    if (letras.length >= questoes.length) {
        questoes.forEach((questao, indice) => {
            mapa.set(questao.numero, letras[indice]);
        });
    }

    return mapa;
}

function anoInformado(valor) {
    const numero = Number.parseInt(String(valor ?? '').trim(), 10);

    return Number.isFinite(numero) ? numero : null;
}

function aplicarPadroesImportacao() {
    const disciplina = $('importDisciplina').value.trim();
    const assunto = $('importAssunto').value.trim();
    const instituicao = $('importInstituicao').value.trim();
    const banca = $('importBanca').value.trim();
    const ano = anoInformado($('importAno').value);

    estado.importadas.forEach(questao => {
        if (disciplina && !String(questao.disciplina || '').trim()) {
            questao.disciplina = disciplina;
        }

        if (assunto && !String(questao.assunto || '').trim()) {
            questao.assunto = assunto;
        }

        // Instituição, banca e ano são deliberados na importação em massa:
        // quando preenchidos, valem para todas as questões, porque o
        // cabeçalho do PDF costuma trazer esses dados de forma imprecisa.
        if (instituicao) {
            questao.instituicao = instituicao;
        }

        if (banca) {
            questao.banca = banca;
        }

        if (ano !== null) {
            questao.ano = ano;
        }
    });

    const gabarito = interpretarGabaritoEmLote(
        $('importGabarito').value,
        estado.importadas
    );

    if (gabarito.size === 0) return;

    estado.importadas.forEach(questao => {
        const resposta = gabarito.get(questao.numero);

        if (!resposta) return;

        const letras = (questao.alternativas || [])
            .map(alternativa => alternativa.letra);

        if (letras.includes(resposta)) {
            questao.gabarito = resposta;
        }
    });
}

[
    'importDisciplina',
    'importAssunto',
    'importInstituicao',
    'importBanca',
    'importAno'
].forEach(id => {
    $(id).addEventListener('change', () => {
        if (estado.importadas.length === 0) return;

        aplicarPadroesImportacao();
        renderizarListaImportadas();
    });
});

let blocosGabaritoPDF = [];

function aplicarBlocoGabarito(bloco) {
    const respostas = new Map(
        (bloco.respostas || []).map(item => [Number(item.numero), item.letra])
    );

    let aplicados = 0;
    let semAlternativa = 0;

    estado.importadas.forEach(questao => {
        const letra = respostas.get(Number(questao.numero));

        if (!letra) return;

        const letras = (questao.alternativas || [])
            .map(alternativa => alternativa.letra);

        if (!letras.includes(letra)) {
            semAlternativa++;
            return;
        }

        if (questao.gabarito !== letra) {
            questao.gabarito = letra;
            aplicados++;
        }
    });

    renderizarListaImportadas();

    definirMensagem(
        $('mensagemGabaritoPDF'),
        `${bloco.titulo}: ${bloco.total} respostas lidas, ${aplicados} aplicadas.`
        + (semAlternativa > 0
            ? ` ${semAlternativa} sem alternativa correspondente.`
            : ''),
        aplicados > 0 ? 'sucesso' : 'erro'
    );
}

$('btnGabaritoPDF').addEventListener('click', async () => {
    const botao = $('btnGabaritoPDF');
    const mensagemGabarito = $('mensagemGabaritoPDF');

    if (estado.importadas.length === 0) {
        definirMensagem(
            mensagemGabarito,
            'Processe a prova antes de carregar o gabarito.',
            'erro'
        );
        return;
    }

    botao.disabled = true;
    definirMensagem(mensagemGabarito, 'Abrindo arquivo do gabarito...');

    try {
        const caminhoPDF = await API.selecionarPDF();

        if (!caminhoPDF) {
            definirMensagem(mensagemGabarito, 'Seleção cancelada.');
            return;
        }

        const resultado = await API.processarGabaritoPDF(caminhoPDF);

        if (resultado.erro) {
            throw new Error(resultado.erro);
        }

        blocosGabaritoPDF = resultado.blocos || [];

        const select = $('gabaritoPDFSelect');

        select.replaceChildren(...blocosGabaritoPDF.map((bloco, indice) =>
            el('option', {
                value: String(indice),
                text: `${bloco.titulo} (${bloco.total} respostas)`
            })
        ));

        $('gabaritoPDFOpcoes').hidden = blocosGabaritoPDF.length === 0;

        if (blocosGabaritoPDF.length === 1) {
            aplicarBlocoGabarito(blocosGabaritoPDF[0]);
        } else {
            definirMensagem(
                mensagemGabarito,
                `${blocosGabaritoPDF.length} blocos de gabarito encontrados. `
                + 'Escolha o cargo da prova e clique em "Aplicar gabarito".',
                'sucesso'
            );
        }

    } catch (erro) {
        definirMensagem(mensagemGabarito, erro.message, 'erro');
    } finally {
        botao.disabled = false;
    }
});

$('btnAplicarGabaritoPDF').addEventListener('click', () => {
    const bloco = blocosGabaritoPDF[Number($('gabaritoPDFSelect').value)];

    if (!bloco) {
        definirMensagem(
            $('mensagemGabaritoPDF'),
            'Carregue um arquivo de gabarito primeiro.',
            'erro'
        );
        return;
    }

    aplicarBlocoGabarito(bloco);
});

function atualizarContadorSelecao() {
    const quantidade = estado.importadas.filter(
        questao => questao.selecionada
    ).length;

    $('contadorSelecao').textContent = `${quantidade} selecionadas`;
}

const LIMITE_LISTA_IMPORTADAS = 200;

function renderizarListaImportadas() {
    const lista = $('listaQuestoesImportadas');
    lista.replaceChildren();

    const totalImportadas = estado.importadas.length;
    const exibidas = estado.importadas.slice(0, LIMITE_LISTA_IMPORTADAS);

    exibidas.forEach(questao => {
        const checkbox = el('input', { type: 'checkbox' });
        checkbox.checked = Boolean(questao.selecionada);

        checkbox.addEventListener('change', () => {
            questao.selecionada = checkbox.checked;
            atualizarContadorSelecao();
        });

        const enunciado = String(questao.enunciado || '')
            .replace(/\s+/g, ' ')
            .trim();

        const resumo = enunciado.length > 220
            ? `${enunciado.slice(0, 220)}…`
            : enunciado;

        const quantidadeAlternativas = (questao.alternativas || []).length;

        lista.append(el('div', { class: 'linha-importada' },
            el('div', { class: 'linha-importada-topo' },
                el('label', {}, checkbox, ` Questão ${questao.numero}`),
                el('button', {
                    type: 'button',
                    class: 'botao secundario',
                    text: 'Revisar',
                    onclick: () => exibirQuestaoImportada(questao)
                })
            ),
            el('p', {
                class: 'linha-importada-enunciado',
                text: resumo || 'Enunciado não extraído deste PDF.'
            }),
            el('span', {
                class: 'linha-importada-meta',
                text: `${quantidadeAlternativas} alternativas · gabarito ${questao.gabarito || 'não identificado'} · `
                    + (String(questao.disciplina || '').trim()
                        ? questao.disciplina
                        : 'sem disciplina')
            })
        ));
    });

    if (totalImportadas > exibidas.length) {
        lista.append(el('p', {
            class: 'texto-apoio',
            text: `Mostrando as primeiras ${exibidas.length} de ${totalImportadas} questões. `
                + 'Use "Marcar todas" e "Confirmar revisão de todas" para importar o lote inteiro.'
        }));
    }
}

$('btnMarcarTodas').addEventListener('click', () => {
    const todasMarcadas = estado.importadas.length > 0
        && estado.importadas.every(questao => questao.selecionada);

    estado.importadas.forEach(questao => {
        questao.selecionada = !todasMarcadas;
    });

    renderizarListaImportadas();
    atualizarContadorSelecao();
});

$('btnRevisarTodas').addEventListener('click', () => {
    aplicarPadroesImportacao();

    estado.importadas.forEach(questao => {
        questao.revisada = true;
    });

    renderizarListaImportadas();

    definirMensagem(
        $('mensagemLote'),
        `Revisão confirmada para ${estado.importadas.length} questões.`,
        'sucesso'
    );
});

const btnSelecionarPDF = $('btnSelecionarPDF');
const mensagemImportacao = $('mensagemImportacao');

btnSelecionarPDF.addEventListener('click', async () => {
    btnSelecionarPDF.disabled = true;
    definirMensagem(mensagemImportacao, 'Aguardando seleção do arquivo...');

    try {
        const caminhoPDF = await API.selecionarPDF();

        if (!caminhoPDF) {
            definirMensagem(mensagemImportacao, 'Seleção cancelada.');
            return;
        }

        estado.importacao.caminhoPDF = caminhoPDF;

        definirMensagem(mensagemImportacao, 'Processando arquivo. Aguarde...');

        const resultado = await API.processarPDF(caminhoPDF);

        if (resultado.erro) {
            throw new Error(resultado.erro);
        }

        estado.importadas = resultado.questoes || [];
        estado.textosBase = new Map(
            (resultado.textos_base || []).map(texto => [
                texto.identificador,
                texto
            ])
        );

        const painelPrevia = $('painelPrevia');

        if (estado.importadas.length === 0) {
            painelPrevia.hidden = true;
            const detalheOcr = resultado.ocr
                ? ' O OCR foi aplicado, mas não encontrou questões neste layout.'
                : ' Ele pode ser uma digitalização (sem texto) ou usar um formato não suportado.';

            definirMensagem(
                mensagemImportacao,
                'Nenhuma questão foi reconhecida neste arquivo.'
                + detalheOcr
                + ' Tente outro arquivo ou cadastre manualmente.',
                'erro'
            );
            return;
        }

        estado.importadas.forEach(questao => {
            questao.selecionada = false;
        });

        aplicarPadroesImportacao();

        const semGabarito = estado.importadas.filter(
            questao => !questao.gabarito
        ).length;

        const semDisciplina = estado.importadas.filter(
            questao => !String(questao.disciplina || '').trim()
        ).length;

        definirMensagem(
            mensagemImportacao,
            `Processamento concluído: ${resultado.total_questoes} questões em ${resultado.total_paginas} páginas.`,
            'sucesso'
        );

        painelPrevia.hidden = false;

        blocosGabaritoPDF = [];
        $('gabaritoPDFOpcoes').hidden = true;
        $('mensagemGabaritoPDF').textContent = '';

        const identificacao = resultado.identificacao || {};
        const dadosProva = [
            identificacao.instituicao,
            identificacao.banca,
            identificacao.ano
        ].filter(Boolean).join(' · ');

        $('resumoPrevia').textContent =
            `${resultado.total_questoes} questões identificadas em ${resultado.total_paginas} páginas. `
            + `${resultado.total_gabaritos} gabaritos encontrados.`
            + (resultado.total_textos_base
                ? ` ${resultado.total_textos_base} textos de apoio.`
                : '')
            + (dadosProva ? ` Prova: ${dadosProva}.` : '')
            + (semDisciplina > 0
                ? ` ${semDisciplina} sem disciplina: preencha "Disciplina padrão" antes de importar.`
                : '')
            + (semGabarito > 0
                ? ` ${semGabarito} sem gabarito: use o campo "Gabarito em lote" ou revise cada uma.`
                : '');

        renderizarListaImportadas();
        atualizarContadorSelecao();

        estado.importacao.paginasFalhas = resultado.paginas_falhas || [];
        const painelFalhas = $('paginasFalhasPainel');
        const listaFalhas = $('paginasFalhasLista');

        if (painelFalhas && listaFalhas) {
            if (estado.importacao.paginasFalhas.length > 0) {
                listaFalhas.innerHTML = '';

                estado.importacao.paginasFalhas.forEach(falha => {
                    const item = document.createElement('li');
                    item.textContent = `Página ${falha.pagina}: ${falha.motivo}`;
                    listaFalhas.appendChild(item);
                });

                painelFalhas.hidden = false;
            } else {
                painelFalhas.hidden = true;
            }
        }

    } catch (erro) {
        console.error(erro);
        definirMensagem(mensagemImportacao, `Erro no processamento: ${erro.message}`, 'erro');
    } finally {
        btnSelecionarPDF.disabled = false;
    }
});

const btnReprocessarPaginas = $('btnReprocessarPaginas');

const btnTema = $('btnTema');

function aplicarTema(escuro) {
    document.body.classList.toggle('tema-escuro', escuro);
    localStorage.setItem('temaEscuro', escuro ? '1' : '0');
}

aplicarTema(localStorage.getItem('temaEscuro') === '1');

btnTema?.addEventListener('click', () => {
    aplicarTema(!document.body.classList.contains('tema-escuro'));
});

const metaDiariaInput = $('metaDiariaInput');
if (metaDiariaInput) {
    metaDiariaInput.value = META_DIARIA;
    metaDiariaInput.addEventListener('change', () => {
        const valor = Number(metaDiariaInput.value);

        if (Number.isFinite(valor) && valor > 0) {
            META_DIARIA = valor;
            localStorage.setItem('metaDiaria', String(valor));
            carregarPainel();
        }
    });
}

btnReprocessarPaginas?.addEventListener('click', async () => {
    const caminhoPDF = estado.importacao.caminhoPDF;
    const paginas = (estado.importacao.paginasFalhas || []).map(
        falha => falha.pagina
    );

    if (!caminhoPDF || paginas.length === 0) {
        definirMensagem(
            mensagemImportacao,
            'Nenhuma página para reprocessar.',
            'erro'
        );
        return;
    }

    btnReprocessarPaginas.disabled = true;
    definirMensagem(mensagemImportacao, 'Reprocessando páginas...');

    try {
        const resultado = await API.processarPDF(caminhoPDF, paginas);

        if (resultado.erro) {
            throw new Error(resultado.erro);
        }

        const novas = resultado.questoes || [];

        if (novas.length > 0) {
            novas.forEach(questao => {
                questao.selecionada = false;
            });

            estado.importadas = estado.importadas.concat(novas);
            renderizarListaImportadas();
            atualizarContadorSelecao();
        }

        estado.importacao.paginasFalhas = resultado.paginas_falhas || [];
        const painelFalhas = $('paginasFalhasPainel');
        const listaFalhas = $('paginasFalhasLista');

        if (painelFalhas && listaFalhas) {
            if (estado.importacao.paginasFalhas.length > 0) {
                listaFalhas.innerHTML = '';

                estado.importacao.paginasFalhas.forEach(falha => {
                    const item = document.createElement('li');
                    item.textContent = `Página ${falha.pagina}: ${falha.motivo}`;
                    listaFalhas.appendChild(item);
                });

                painelFalhas.hidden = false;
            } else {
                painelFalhas.hidden = true;
            }
        }

        definirMensagem(
            mensagemImportacao,
            `Reprocessamento concluído: ${novas.length} questões recuperadas.`,
            'sucesso'
        );
    } catch (erro) {
        console.error(erro);
        definirMensagem(
            mensagemImportacao,
            `Erro no reprocessamento: ${erro.message}`,
            'erro'
        );
    } finally {
        btnReprocessarPaginas.disabled = false;
    }
});

const btnImportarSelecionadas = $('btnImportarSelecionadas');
const mensagemLote = $('mensagemLote');

btnImportarSelecionadas.addEventListener('click', async () => {
    aplicarPadroesImportacao();

    const selecionadas = estado.importadas.filter(questao => questao.selecionada);

    if (selecionadas.length === 0) {
        definirMensagem(mensagemLote, 'Selecione pelo menos uma questão.', 'erro');
        return;
    }

    const validas = [];
    const invalidas = [];

    selecionadas.forEach(questao => {
        const erros = validarQuestaoImportada(questao);

        if (erros.length > 0) {
            invalidas.push({ numero: questao.numero, erros });
        } else {
            validas.push(questao);
        }
    });

    if (invalidas.length > 0) {
        const semDisciplina = invalidas.filter(item =>
            item.erros.some(erro => erro.toLowerCase().includes('disciplina'))
        ).length;

        const semGabarito = invalidas.filter(item =>
            item.erros.some(erro => erro.toLowerCase().includes('gabarito'))
        ).length;

        const dicas = [];

        if (semDisciplina > 0) {
            dicas.push(
                `${semDisciplina} estão sem disciplina: preencha o campo `
                + '"Disciplina padrão" e importe novamente.'
            );
        }

        if (semGabarito > 0) {
            dicas.push(
                `${semGabarito} estão sem gabarito: preencha o campo `
                + '"Gabarito em lote" ou revise cada uma.'
            );
        }

        definirMensagem(
            mensagemLote,
            `${invalidas.length} questão(ões) precisam de revisão. `
            + (dicas.length > 0
                ? dicas.join(' ')
                : 'Confira a revisão de cada questão e corrija antes de importar.'),
            'erro'
        );
        console.log('Questões que precisam de revisão:', invalidas);
        return;
    }

    btnImportarSelecionadas.disabled = true;
    definirMensagem(mensagemLote, 'Importando questões...');

    const textos = [];
    const textosVistos = new Set();

    validas.forEach(questao => {
        (questao.textos_base || []).forEach(identificador => {
            if (textosVistos.has(identificador)) return;

            const texto = estado.textosBase.get(identificador);

            if (!texto) return;

            textosVistos.add(identificador);
            textos.push(texto);
        });
    });

    try {
        const resultado = await API.importarQuestoes({
            questoes: validas,
            textos_base: textos,
            prova: {
                instituicao: $('importInstituicao').value.trim(),
                banca: $('importBanca').value.trim(),
                ano: $('importAno').value.trim()
            }
        });

        const falhas = (resultado.resultados || [])
            .filter(item => !item.sucesso)
            .map(item => `Questão ${item.numero}: ${item.erro}`);

        definirMensagem(
            mensagemLote,
            `Importadas: ${resultado.importadas}. Rejeitadas: ${resultado.rejeitadas}.`
            + (falhas.length > 0 ? ` ${falhas.slice(0, 3).join(' | ')}` : ''),
            resultado.rejeitadas > 0 ? 'erro' : 'sucesso'
        );

        if (resultado.importadas > 0) {
            await recarregarTudo();
        }

    } catch (erro) {
        console.error('Erro na importação:', erro);
        definirMensagem(mensagemLote, `Erro na importação: ${erro.message}`, 'erro');
    } finally {
        btnImportarSelecionadas.disabled = false;
    }
});


// ------------------------------------------------------
// ADMINISTRAÇÃO DE QUESTÕES
// ------------------------------------------------------

let adminEditandoId = null;
let editandoDaQualidade = false;

async function carregarBackupsAdmin() {
    const select = $('adminBackupSelect');
    if (!select) return;

    try {
        const backups = await API.listarBackups();
        select.innerHTML = '';

        for (const backup of backups) {
            const option = document.createElement('option');
            option.value = backup.caminho;
            option.textContent = backup.nome;
            select.appendChild(option);
        }
    } catch (erro) {
        definirMensagem($('adminBackupMensagem'), erro.message, 'erro');
    }
}

async function carregarSnapshotsAdmin() {
    const container = $('listaSnapshots');
    if (!container) return;

    container.replaceChildren();

    try {
        const snapshots = await API.listarSnapshots();

        if (snapshots.length === 0) {
            container.append(el('p', {
                class: 'texto-apoio',
                text: 'Nenhum snapshot criado ainda.'
            }));
            return;
        }

        snapshots.forEach(s => {
            const linha = el('div', { class: 'linha-simples' },
                el('div', {},
                    el('div', { class: 'titulo', text: s.nome }),
                    el('div', { class: 'detalhe', text: new Date(s.criadoEm).toLocaleString() })
                ),
                el('button', {
                    class: 'botao secundario',
                    text: 'Restaurar',
                    onclick: async () => {
                        if (!confirm('Restaurar este snapshot? O app reiniciará.')) return;
                        try {
                            await API.restaurarSnapshot(s.nome);
                            alert('Snapshot restaurado. Recarregando...');
                            location.reload();
                        } catch (erro) {
                            alert(erro.message);
                        }
                    }
                })
            );
            container.append(linha);
        });
    } catch (erro) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: erro.message
        }));
    }
}

function exibirAdminConteudo() {
    $('adminPortao').hidden = true;
    $('adminConteudo').hidden = false;
    trocarAbaAdmin(estado.admin.aba || 'questoes');
    renderizarAdmin();
    carregarBackupsAdmin();
    carregarSnapshotsAdmin();
    carregarInfoApp();
}

function trocarSubabaAdmin(subaba) {
    document.querySelectorAll('[data-admin-subaba]').forEach(botao => {
        botao.classList.toggle('ativa', botao.dataset.adminSubaba === subaba);
    });

    document.querySelectorAll('[data-admin-subsecao]').forEach(secao => {
        secao.hidden = secao.dataset.adminSubsecao !== subaba;
    });
}

function trocarAbaAdmin(aba) {
    estado.admin.aba = aba;

    document.querySelectorAll('[data-admin-aba]').forEach(botao => {
        botao.classList.toggle('ativa', botao.dataset.adminAba === aba);
    });

    document.querySelectorAll('[data-admin-painel]').forEach(painel => {
        painel.hidden = painel.dataset.adminPainel !== aba;
    });

    if (aba === 'sistema') {
        const ativa = document.querySelector('[data-admin-subaba].ativa');
        trocarSubabaAdmin(ativa ? ativa.dataset.adminSubaba : 'saude');
    }
}

function irParaAdminAba(aba) {
    estado.admin.aba = aba;
    mostrarView('admin');

    if (estado.admin.desbloqueado) trocarAbaAdmin(aba);
}

async function abrirAdmin() {
    if (estado.admin.desbloqueado) {
        exibirAdminConteudo();
        return;
    }

    $('adminConteudo').hidden = true;
    $('adminPortao').hidden = false;

    try {
        estado.admin.senhaDefinida = await API.statusSenhaAdmin();
    } catch (erro) {
        estado.admin.senhaDefinida = false;
    }

    $('adminCriarSenha').hidden = estado.admin.senhaDefinida;
    $('adminEntrar').hidden = !estado.admin.senhaDefinida;

    $('adminPortaoTitulo').textContent = estado.admin.senhaDefinida
        ? 'Entrar na Administração'
        : 'Criar senha da Administração';

    definirMensagem($('adminPortaoMensagem'), '');

    try {
        if (estado.admin.senhaDefinida) {
            $('adminSenha').focus();
        } else {
            $('adminSenhaNova').focus();
        }
    } catch (erro) {}
}

$('btnAdminCriarSenha')?.addEventListener('click', async () => {
    const senha = $('adminSenhaNova').value;
    const confirma = $('adminSenhaConfirma').value;

    if (senha.trim().length < 4) {
        definirMensagem($('adminPortaoMensagem'), 'A senha deve ter pelo menos 4 caracteres.', 'erro');
        return;
    }

    if (senha !== confirma) {
        definirMensagem($('adminPortaoMensagem'), 'As senhas não são iguais.', 'erro');
        return;
    }

    try {
        await API.definirSenhaAdmin(senha);
        estado.admin.senhaDefinida = true;
        estado.admin.desbloqueado = true;
        $('adminSenhaNova').value = '';
        $('adminSenhaConfirma').value = '';
        exibirAdminConteudo();
    } catch (erro) {
        definirMensagem($('adminPortaoMensagem'), erro.message, 'erro');
    }
});

async function entrarNaAdmin() {
    const senha = $('adminSenha').value;

    if (!senha) {
        definirMensagem($('adminPortaoMensagem'), 'Digite a senha.', 'erro');
        return;
    }

    try {
        const valida = await API.verificarSenhaAdmin(senha);

        if (!valida) {
            definirMensagem($('adminPortaoMensagem'), 'Senha incorreta.', 'erro');
            $('adminSenha').select();
            return;
        }

        estado.admin.desbloqueado = true;
        $('adminSenha').value = '';
        exibirAdminConteudo();
    } catch (erro) {
        definirMensagem($('adminPortaoMensagem'), erro.message, 'erro');
    }
}

$('btnAdminEntrar')?.addEventListener('click', entrarNaAdmin);

$('adminSenha')?.addEventListener('keydown', evento => {
    if (evento.key === 'Enter') {
        evento.preventDefault();
        entrarNaAdmin();
    }
});

$('adminSenhaConfirma')?.addEventListener('keydown', evento => {
    if (evento.key === 'Enter') {
        evento.preventDefault();
        $('btnAdminCriarSenha')?.click();
    }
});

$('btnAdminBloquear')?.addEventListener('click', () => {
    estado.admin.desbloqueado = false;
    abrirAdmin();
});

document.querySelectorAll('[data-admin-aba]').forEach(botao => {
    botao.addEventListener('click', () => trocarAbaAdmin(botao.dataset.adminAba));
});

document.querySelectorAll('[data-admin-subaba]').forEach(botao => {
    botao.addEventListener('click', () => trocarSubabaAdmin(botao.dataset.adminSubaba));
});

function preencherDisciplinasAdmin() {
    const select = $('adminDisciplina');
    const valor = select.value;

    select.replaceChildren(el('option', { value: '', text: 'Todas' }));

    (estado.filtros || [])
        .map(item => item.disciplina)
        .sort((a, b) => a.localeCompare(b))
        .forEach(disciplina => {
            select.append(el('option', { value: disciplina, text: disciplina }));
        });

    select.value = valor;
}

function preencherAssuntosAdmin() {
    const select = $('adminAssunto');
    const valor = select.value;
    const disciplina = $('adminDisciplina').value;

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

function preencherBancasAdmin() {
    const select = $('adminBanca');
    const valor = select.value;
    const bancas = new Set();
    (estado.filtrosBanco?.bancas || []).forEach(b => bancas.add(b));
    select.replaceChildren(el('option', { value: '', text: 'Todas' }));
    [...bancas].sort((a, b) => a.localeCompare(b)).forEach(b => {
        select.append(el('option', { value: b, text: b }));
    });
    select.value = [...bancas].includes(valor) ? valor : '';
}

function preencherAnosAdmin() {
    const select = $('adminAno');
    const valor = select.value;
    const anos = new Set();
    (estado.filtrosBanco?.anos || []).forEach(a => anos.add(String(a)));
    select.replaceChildren(el('option', { value: '', text: 'Todos' }));
    [...anos].sort().forEach(a => {
        select.append(el('option', { value: a, text: a }));
    });
    select.value = [...anos].includes(valor) ? valor : '';
}

function preencherSecoesAdmin() {
    const select = $('adminSecao');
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

function filtrosAdminAtuais() {
    return {
        busca: ($('adminBusca')?.value || '').trim().toLowerCase(),
        disciplina: $('adminDisciplina')?.value || '',
        assunto: $('adminAssunto')?.value || '',
        tipo: $('adminTipo')?.value || '',
        banca: $('adminBanca')?.value || '',
        ano: $('adminAno')?.value || '',
        secao: $('adminSecao')?.value || '',
        status: $('adminStatus')?.value || 'todas',
        ordenacao: ($('adminOrdenacao')?.value) || 'recente'
    };
}

let adminRenderSeq = 0;

async function renderizarAdmin() {
    preencherDisciplinasAdmin();
    preencherAssuntosAdmin();
    preencherBancasAdmin();
    preencherAnosAdmin();
    preencherSecoesAdmin();

    const container = $('adminLista');
    const seq = ++adminRenderSeq;

    let resultado;
    try {
        resultado = await API.listarBanco({
            ...filtrosAdminAtuais(),
            limite: estado.admin.limite
        });
    } catch (erro) {
        console.error('Erro ao listar questões do admin:', erro);
        return;
    }

    if (seq !== adminRenderSeq) return;

    container.replaceChildren();

    const total = resultado?.total ?? 0;
    const visiveis = resultado?.itens || [];

    if ($('adminContagem')) {
        $('adminContagem').textContent = `${total} questões encontradas · exibindo ${visiveis.length}`;
    }

    if (visiveis.length === 0) {
        container.append(el('article', { class: 'cartao' },
            el('p', { class: 'texto-apoio', text: 'Nenhuma questão cadastrada.' })
        ));
        const btnMais = $('btnAdminCarregarMais');
        if (btnMais) btnMais.hidden = true;
        return;
    }

    visiveis.forEach(questao => {
        const detalhe = estado.questoesDetalhes.get(questao.id);
        if (detalhe) Object.assign(questao, detalhe);

        const alternativas = el('div', { class: 'alternativas' });

        const altsExibirAdmin = questao.tipo === 'certo_errado'
            ? ((questao.alternativas && questao.alternativas.length)
                ? questao.alternativas
                : [{ letra: 'Certo', texto: 'Certo' }, { letra: 'Errado', texto: 'Errado' }])
            : (questao.alternativas || []);

        altsExibirAdmin.forEach(alternativa => {
            const ehCE = questao.tipo === 'certo_errado' && !/^[A-E]$/.test(alternativa.letra);
            alternativas.append(el('div', { class: 'opcao desabilitada' },
                ehCE
                    ? el('span', { text: alternativa.letra })
                    : el('span', { class: 'letra', text: alternativa.letra }),
                ehCE ? null : el('span', { html: formatarHtmlTexto(alternativa.texto) })
            ));
        });

        const imagensContainer = el('div', { class: 'imagens-questao' });
        renderizarImagensQuestao(imagensContainer, questao);

        container.append(el('article', { class: 'questao' },
            el('div', { class: 'questao-topo' },
                el('span', { text: `${questao.disciplina} — ${questao.assunto || 'Geral'}` }),
                el('span', {},
                    el('button', {
                        type: 'button', class: 'botao secundario', text: 'Editar',
                        onclick: () => abrirFormularioAdmin(questao)
                    }),
                    ' ',
                    el('button', {
                        type: 'button', class: 'botao secundario', text: 'Excluir',
                        onclick: () => excluirQuestaoAdmin(questao.id)
                    })
                )
            ),
            el('p', { class: 'enunciado', html: formatarHtmlTexto(questao.enunciado) }),
            imagensContainer,
            alternativas
        ));
    });

    const btnMais = $('btnAdminCarregarMais');
    if (btnMais) btnMais.hidden = total <= visiveis.length;
}

function atualizarGabaritoAdmin() {
    const tipo = $('adminTipoForm').value;
    const select = $('adminGabaritoForm');
    const valorAtual = select.value;

    const opcoes = tipo === 'multipla_escolha'
        ? ['A', 'B', 'C', 'D', 'E']
        : ['Certo', 'Errado'];

    select.replaceChildren();
    opcoes.forEach(opcao => {
        select.append(el('option', { value: opcao, text: opcao }));
    });

    if (opcoes.includes(valorAtual)) select.value = valorAtual;
}

async function abrirFormularioAdmin(questao) {
    if (questao) {
        await garantirDetalhesQuestoes([questao.id]);
        const detalhe = estado.questoesDetalhes.get(questao.id);
        if (detalhe) questao = { ...questao, ...detalhe };
    }

    adminEditandoId = questao ? questao.id : null;

    $('adminFormulario').hidden = false;
    $('adminFormTitulo').textContent = questao ? 'Editar questão' : 'Nova questão';

    $('adminDisciplinaForm').value = questao?.disciplina || '';
    $('adminAssuntoForm').value = questao?.assunto || '';
    $('adminTipoForm').value = questao?.tipo || 'multipla_escolha';
    atualizarGabaritoAdmin();
    $('adminGabaritoForm').value = questao?.gabarito || '';
    $('adminEnunciadoForm').value = questao?.enunciado || '';
    $('adminComentarioForm').value = questao?.comentario || '';

    const container = $('adminAlternativasContainer');
    container.replaceChildren();

    const multipla = $('adminTipoForm').value === 'multipla_escolha';
    $('adminGrupoAlternativas').hidden = !multipla;

    if (multipla) {
        const alternativas = (questao?.alternativas && questao.alternativas.length)
            ? questao.alternativas
            : ['A', 'B', 'C', 'D', 'E'].map(letra => ({ letra, texto: '' }));

        alternativas.forEach((alt, indice) => {
            const letra = alt.letra || String.fromCharCode(65 + indice);
            const linha = el('div', { class: 'campo' });
            const input = el('input', { value: alt.texto ?? '' });
            linha.append(el('label', { text: `Alternativa ${letra}` }), input);
            container.append(linha);
        });

        const barraAlt = el('div', { class: 'barra-formatacao' });
        let ultimoCampoAlternativa = null;
        container.addEventListener('focusin', evento => {
            if (evento.target.matches('input')) {
                ultimoCampoAlternativa = evento.target;
            }
        });
        const aplicarAlt = (prefixo, sufixo) => {
            const ativo = document.activeElement;
            const campo = (ativo && container.contains(ativo))
                ? ativo
                : (ultimoCampoAlternativa || container.querySelector('input'));
            if (!campo) return;
            const inicio = campo.selectionStart ?? 0;
            const fim = campo.selectionEnd ?? 0;
            const valor = campo.value;
            if (fim <= inicio) {
                campo.value = valor.slice(0, inicio) + prefixo + sufixo + valor.slice(fim);
                campo.focus();
                campo.setSelectionRange(inicio + prefixo.length, inicio + prefixo.length);
            } else {
                const selecionado = valor.slice(inicio, fim);
                campo.value = valor.slice(0, inicio) + prefixo + selecionado + sufixo + valor.slice(fim);
                campo.focus();
                campo.setSelectionRange(inicio + prefixo.length, fim + prefixo.length);
            }
            campo.dispatchEvent(new Event('input'));
        };
        barraAlt.append(
            el('button', {
                type: 'button', class: 'botao secundario', text: 'Sublinhado',
                onmousedown: evento => evento.preventDefault(),
                onclick: () => aplicarAlt('__', '__')
            }),
            el('button', {
                type: 'button', class: 'botao secundario', text: 'Negrito',
                onmousedown: evento => evento.preventDefault(),
                onclick: () => aplicarAlt('**', '**')
            })
        );
        container.append(barraAlt);
    }

    // Barra de formatação no enunciado.
    const campoEnunciado = $('adminEnunciadoForm');
    // Remove barras antigas.
    const barraAntiga = $('adminBarraEnunciado');
    if (barraAntiga) {
        barraAntiga.replaceChildren();
        barraAntiga.append(
            ...criarBarraFormatacao(campoEnunciado).childNodes
        );
    }
    $('adminFormulario').scrollIntoView({ behavior: 'smooth', block: 'start' });
    try { $('adminDisciplinaForm')?.focus(); } catch (e) {}
}

async function excluirQuestaoAdmin(id) {
    if (!window.confirm('Excluir esta questão do banco?')) return;

    try {
        await API.excluir(id);
        await recarregarTudo();
        renderizarAdmin();
    } catch (erro) {
        alert(erro.message);
    }
}

$('adminTipoForm')?.addEventListener('change', () => {
    atualizarGabaritoAdmin();
    const multipla = $('adminTipoForm').value === 'multipla_escolha';
    $('adminGrupoAlternativas').hidden = !multipla;
});



$('adminCancelar')?.addEventListener('click', () => {
    $('adminFormulario').hidden = true;
    adminEditandoId = null;
    if (editandoDaQualidade) {
        editandoDaQualidade = false;
        trocarAbaAdmin('sistema');
        trocarSubabaAdmin('qualidade');
    }
});

$('adminBusca')?.addEventListener('input', () => {
    estado.admin.limite = 30;
    renderizarAdmin();
});

$('adminDisciplina')?.addEventListener('change', () => {
    preencherAssuntosAdmin();
    estado.admin.limite = 30;
    renderizarAdmin();
});

['adminAssunto', 'adminTipo', 'adminBanca', 'adminAno', 'adminSecao', 'adminStatus', 'adminOrdenacao'].forEach(id => {
    $(id)?.addEventListener('change', () => {
        estado.admin.limite = 30;
        renderizarAdmin();
    });
});

$('adminBusca')?.addEventListener('input', () => {
    estado.admin.limite = 30;
    renderizarAdmin();
});

$('btnAdminLimparFiltros')?.addEventListener('click', () => {
    ['adminBusca'].forEach(id => { if ($(id)) $(id).value = ''; });
    ['adminDisciplina', 'adminAssunto', 'adminTipo', 'adminBanca', 'adminAno', 'adminSecao', 'adminStatus'].forEach(id => { if ($(id)) $(id).value = ''; });
    if ($('adminOrdenacao')) $('adminOrdenacao').value = 'recente';
    if ($('adminStatus')) $('adminStatus').value = 'todas';
    estado.admin.limite = 30;
    renderizarAdmin();
});

$('btnAdminCarregarMais')?.addEventListener('click', () => {
    estado.admin.limite += 30;
    renderizarAdmin();
});

$('formAdmin')?.addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const tipo = $('adminTipoForm').value;
    const multipla = tipo === 'multipla_escolha';

    let alternativas = [];
    if (multipla) {
        const inputs = [...$('adminAlternativasContainer').querySelectorAll('input')];
        alternativas = inputs.map((input, indice) => ({
            letra: String.fromCharCode(65 + indice),
            texto: input.value
        }));
    }

    const dados = {
        id: adminEditandoId,
        disciplina: $('adminDisciplinaForm').value,
        assunto: $('adminAssuntoForm').value,
        tipo,
        gabarito: $('adminGabaritoForm').value,
        enunciado: $('adminEnunciadoForm').value,
        comentario: $('adminComentarioForm')?.value || '',
        alternativas
    };

    try {
        if (adminEditandoId) {
            await API.atualizar(dados);
        } else {
            await API.cadastrar(dados);
        }

        $('adminFormulario').hidden = true;
        adminEditandoId = null;
        definirMensagem($('adminMensagem'), 'Questão salva com sucesso!', 'sucesso');
        await recarregarTudo();
        await renderizarAdmin();
        if (typeof carregarFilaQualidade === 'function') {
            await carregarFilaQualidade();
        }
        if (editandoDaQualidade) {
            editandoDaQualidade = false;
            trocarAbaAdmin('sistema');
            trocarSubabaAdmin('qualidade');
        }
    } catch (erro) {
        definirMensagem($('adminMensagem'), erro.message, 'erro');
    }
});

// ------------------------------------------------------
// CADERNOS PERSONALIZADOS
// ------------------------------------------------------

async function salvarQuestaoEmCaderno(questaoId) {
    try {
        const todosCadernos = await API.listarCadernos();
        const cadernos = todosCadernos.filter(c => !c.automatico);
        const nome = await solicitarTexto(
            'Salvar questão em caderno',
            cadernos[0]?.nome || 'Revisão',
            'Nome do caderno (existente ou novo)'
        );
        if (!nome || !nome.trim()) return;
        const limpo = nome.trim();
        let caderno = cadernos.find(c => String(c.nome).toLowerCase() === limpo.toLowerCase());
        if (!caderno) caderno = await API.criarCaderno(limpo);
        const res = await API.adicionarAoCaderno({ id: caderno.id, questaoIds: [questaoId] });
        alert(res.adicionadas > 0
            ? `Questão adicionada ao caderno "${caderno.nome}".`
            : `A questão já está no caderno "${caderno.nome}".`);
        await carregarCadernos();
    } catch (erro) {
        alert(erro.message);
    }
}

async function obterQuestoesCompletas(ids) {
    const resultado = [];
    for (let i = 0; i < ids.length; i += 500) {
        const parte = await API.questoesPorIds(ids.slice(i, i + 500));
        resultado.push(...parte);
    }
    const mapa = new Map(resultado.map(q => [q.id, q]));
    return ids.map(id => mapa.get(id)).filter(Boolean);
}

function escaparCsv(texto) {
    return '"' + String(texto ?? '').replace(/"/g, '""').replace(/\s+/g, ' ') + '"';
}

function slugArquivo(texto) {
    return String(texto || 'caderno')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'caderno';
}

async function exportarCadernoPdf(caderno) {
    const ids = await API.questoesDoCaderno(caderno.id);
    if (!ids || ids.length === 0) {
        alert('Este caderno está vazio.');
        return;
    }
    const idsExportar = ids.slice(0, 500);
    const questoes = await obterQuestoesCompletas(idsExportar);
    const blocos = questoes.map((questao, indice) => {
        const alternativas = (questao.alternativas || []).map(alt =>
            `<p style="margin:4px 0">${escaparHtmlRelatorio(alt.letra)}) ${escaparHtmlRelatorio(alt.texto)}</p>`
        ).join('');
        return `<div style="margin-bottom:18px">`
            + `<strong>${indice + 1}. ${escaparHtmlRelatorio(questao.disciplina)} — ${escaparHtmlRelatorio(questao.assunto || 'Geral')}</strong>`
            + `<p>${escaparHtmlRelatorio(questao.enunciado).replace(/\n/g, '<br>')}</p>`
            + alternativas
            + `<p><strong>Gabarito:</strong> ${escaparHtmlRelatorio(questao.gabarito || '—')}</p>`
            + `</div>`;
    }).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escaparHtmlRelatorio(caderno.nome)}</title></head><body>
        <h1>${escaparHtmlRelatorio(caderno.nome)}</h1>
        <p>${questoes.length} questão(ões)${ids.length > idsExportar.length ? ' (primeiras 500)' : ''}</p>
        ${blocos}
    </body></html>`;

    try {
        const ok = await API.exportarPDF(html);
        if (ok) alert('Caderno exportado em PDF.');
    } catch (erro) {
        alert(erro.message);
    }
}

async function exportarCadernoAnki(caderno) {
    const ids = await API.questoesDoCaderno(caderno.id);
    if (!ids || ids.length === 0) {
        alert('Este caderno está vazio.');
        return;
    }
    const questoes = await obterQuestoesCompletas(ids.slice(0, 5000));
    const linhas = ['id;disciplina;assunto;enunciado;gabarito;alternativas'];
    questoes.forEach(questao => {
        const alternativas = (questao.alternativas || [])
            .map(alt => `${alt.letra}) ${alt.texto}`)
            .join(' | ');
        linhas.push([
            questao.id,
            questao.disciplina,
            questao.assunto || 'Geral',
            questao.enunciado,
            questao.gabarito || '',
            alternativas
        ].map(escaparCsv).join(';'));
    });

    try {
        const ok = await API.salvarTexto(
            `caderno-${slugArquivo(caderno.nome)}.csv`,
            linhas.join('\n')
        );
        if (ok) alert('Caderno exportado para CSV.');
    } catch (erro) {
        alert(erro.message);
    }
}

async function renderizarQuestoesDoCaderno(caderno, container) {
    if (!container.hidden) {
        container.hidden = true;
        return;
    }
    container.hidden = false;
    container.replaceChildren(el('p', { class: 'texto-apoio', text: 'Carregando questões...' }));
    try {
        const resultado = await API.detalhesCaderno(caderno.id);
        container.replaceChildren();
        if (!resultado || resultado.questoes.length === 0) {
            container.append(el('p', { class: 'texto-apoio', text: 'Este caderno está vazio.' }));
            return;
        }
        if (resultado.total > resultado.questoes.length) {
            container.append(el('p', {
                class: 'texto-apoio',
                text: `Exibindo ${resultado.questoes.length} de ${resultado.total} questões.`
            }));
        }
        resultado.questoes.forEach(questao => {
            const curto = String(questao.enunciado || '').replace(/\s+/g, ' ').trim();
            container.append(el('div', { class: 'linha-simples' },
                el('div', {},
                    el('div', { class: 'titulo', text: `${questao.disciplina} — ${questao.assunto || 'Geral'}` }),
                    el('div', { class: 'detalhe', text: curto.slice(0, 180) + (curto.length > 180 ? '...' : '') }),
                    questao.anotacao
                        ? el('div', { class: 'detalhe', text: `Anotação: ${questao.anotacao}` })
                        : null
                ),
                caderno.automatico ? null : el('button', {
                    type: 'button', class: 'botao secundario', text: 'Remover',
                    onclick: async () => {
                        try {
                            await API.removerQuestaoCaderno({ id: caderno.id, questaoId: questao.id });
                            definirMensagem($('cadernoMensagem'), 'Questão removida do caderno.', 'sucesso');
                            await carregarCadernos();
                        } catch (erro) {
                            definirMensagem($('cadernoMensagem'), erro.message, 'erro');
                        }
                    }
                })
            ));
        });
    } catch (erro) {
        container.replaceChildren(el('p', { class: 'texto-apoio', text: erro.message }));
    }
}

async function carregarCadernos() {
    const container = $('cadernosLista');
    if (!container) return;

    try {
        estado.cadernos = await API.listarCadernos();
    } catch (erro) {
        estado.cadernos = [];
    }

    container.replaceChildren();

    if (estado.cadernos.length === 0) {
        container.append(el('p', {
            class: 'texto-apoio',
            text: 'Nenhum caderno criado ainda.'
        }));
        return;
    }

    estado.cadernos.forEach(caderno => {
        const questoesContainer = el('div', {
            class: 'lista-desempenho', hidden: true, style: 'margin-top:8px'
        });
        const qtdInput = el('input', {
            type: 'number', min: '1', max: '200', value: '50',
            title: 'Quantidade de questões para estudar', style: 'width:72px'
        });
        const ordemSelect = el('select', { title: 'Ordem das questões' },
            el('option', { value: 'aleatoria', text: 'Aleatória' }),
            el('option', { value: 'original', text: 'Original' })
        );

        container.append(el('div', { style: 'margin-bottom:12px' },
            el('div', { class: 'linha-simples' },
                el('div', {},
                    el('div', { class: 'titulo', text: caderno.nome }),
                    el('div', {
                        class: 'detalhe',
                        text: `${caderno.total} questão(ões)`
                            + (caderno.automatico ? ' · automático (últimas erradas)' : '')
                    })
                ),
                el('div', { class: 'acoes-cartao' },
                    qtdInput,
                    ordemSelect,
                    el('button', {
                        type: 'button', class: 'botao', text: 'Estudar',
                        onclick: async () => {
                            try {
                                const ids = await API.questoesDoCaderno(caderno.id);
                                if (!ids || ids.length === 0) {
                                    alert('Este caderno está vazio.');
                                    return;
                                }
                                const quantidade = Math.max(1, Math.min(200, Number(qtdInput.value) || 50));
                                const dados = await API.iniciarSessao({
                                    tipo: 'estudo',
                                    modo: 'todas',
                                    ordem: ordemSelect.value,
                                    quantidade: Math.min(ids.length, quantidade),
                                    questaoIds: ids
                                });
                                mostrarView('estudar');
                                abrirSessaoEstudo(dados);
                            } catch (erro) {
                                alert(erro.message);
                            }
                        }
                    }),
                    el('button', {
                        type: 'button', class: 'botao secundario', text: 'Ver questões',
                        onclick: () => renderizarQuestoesDoCaderno(caderno, questoesContainer)
                    }),
                    caderno.automatico ? null : el('button', {
                        type: 'button', class: 'botao secundario', text: 'Renomear',
                        onclick: async () => {
                            const novoNome = await solicitarTexto('Renomear caderno', caderno.nome, 'Nome do caderno');
                            if (!novoNome || !novoNome.trim()) return;
                            try {
                                await API.renomearCaderno({ id: caderno.id, nome: novoNome.trim() });
                                definirMensagem($('cadernoMensagem'), 'Caderno renomeado.', 'sucesso');
                                await carregarCadernos();
                            } catch (erro) {
                                definirMensagem($('cadernoMensagem'), erro.message, 'erro');
                            }
                        }
                    }),
                    el('button', {
                        type: 'button', class: 'botao secundario', text: 'Exportar PDF',
                        onclick: async () => {
                            try { await exportarCadernoPdf(caderno); } catch (erro) { alert(erro.message); }
                        }
                    }),
                    el('button', {
                        type: 'button', class: 'botao secundario', text: 'Exportar CSV',
                        onclick: async () => {
                            try { await exportarCadernoAnki(caderno); } catch (erro) { alert(erro.message); }
                        }
                    }),
                    caderno.automatico ? null : el('button', {
                        type: 'button', class: 'botao secundario', text: 'Adicionar filtradas',
                        onclick: async () => {
                            try {
                                const ids = await API.idsBanco(filtrosBancoAtuais());
                                if (ids.length === 0) {
                                    alert('Nenhuma questão filtrada.');
                                    return;
                                }
                                const res = await API.adicionarAoCaderno({ id: caderno.id, questaoIds: ids });
                                definirMensagem($('cadernoMensagem'), `${res.adicionadas} questão(ões) adicionada(s).`, 'sucesso');
                                await carregarCadernos();
                            } catch (erro) {
                                definirMensagem($('cadernoMensagem'), erro.message, 'erro');
                            }
                        }
                    }),
                    caderno.automatico ? null : el('button', {
                        type: 'button', class: 'botao secundario', text: 'Excluir',
                        onclick: async () => {
                            if (!confirm(`Excluir o caderno "${caderno.nome}"?`)) return;
                            try {
                                await API.excluirCaderno(caderno.id);
                                await carregarCadernos();
                            } catch (erro) {
                                definirMensagem($('cadernoMensagem'), erro.message, 'erro');
                            }
                        }
                    })
                )
            ),
            questoesContainer
        ));
    });
}

$('btnCriarCaderno')?.addEventListener('click', async () => {
    const input = $('cadernoNome');
    const nome = input ? input.value.trim() : '';
    if (!nome) {
        definirMensagem($('cadernoMensagem'), 'Informe um nome para o caderno.', 'erro');
        return;
    }
    try {
        await API.criarCaderno(nome);
        if (input) input.value = '';
        definirMensagem($('cadernoMensagem'), 'Caderno criado.', 'sucesso');
        await carregarCadernos();
    } catch (erro) {
        definirMensagem($('cadernoMensagem'), erro.message, 'erro');
    }
});

$('btnAuditarBanco')?.addEventListener('click', async () => {
    const container = $('adminSaudeResultado');
    const mensagem = $('adminSaudeMensagem');
    if (mensagem) definirMensagem(mensagem, 'Verificando...');
    try {
        const r = await API.auditarBanco();
        if (container) {
            container.replaceChildren();
            const itens = [
                ['Total de questões', r.total],
                ['Sem gabarito', r.semGabarito],
                ['Sem alternativas', r.semAlternativas],
                ['Duplicadas', r.duplicadas],
                ['Índice de busca', r.ftsOk ? 'OK' : 'corrompido'],
                ['Integridade', r.integridadeOk ? 'OK' : 'falha']
            ];
            itens.forEach(([rotulo, valor]) => {
                container.append(el('div', { class: 'linha-simples' },
                    el('div', { class: 'titulo', text: rotulo }),
                    el('div', { class: 'detalhe', text: String(valor) })
                ));
            });
        }
        if (mensagem) definirMensagem(mensagem, 'Verificação concluída.', 'sucesso');
    } catch (erro) {
        if (mensagem) definirMensagem(mensagem, erro.message, 'erro');
    }
});

$('btnRepararBanco')?.addEventListener('click', async () => {
    const mensagem = $('adminSaudeMensagem');
    try {
        const r = await API.repararBanco();
        definirMensagem(
            mensagem,
            `Corrigido: ${r.disciplinasNormalizadas} disciplina(s), `
            + `${r.semGabaritoMarcadas} sem gabarito marcada(s), `
            + `índice ${r.ftsReconstruido ? 'reconstruído' : 'não reconstruído'}.`
            + (r.backup ? ` Backup criado: ${r.backup}.` : ''),
            'sucesso'
        );
        await recarregarTudo();
    } catch (erro) {
        definirMensagem(mensagem, erro.message, 'erro');
    }
});

$('btnDeduplicar')?.addEventListener('click', async () => {
    if (!confirm('Remover questões duplicadas? A versão com mais respostas é mantida.')) return;
    const mensagem = $('adminSaudeMensagem');
    try {
        const r = await API.deduplicarQuestoes();
        const avisoBackup = r.backup ? ` Backup criado: ${r.backup}.` : '';
        definirMensagem(
            mensagem,
            `${r.removidas} duplicada(s) removida(s) em ${r.grupos} grupo(s).${avisoBackup}`,
            'sucesso'
        );
        await recarregarTudo();
    } catch (erro) {
        definirMensagem(mensagem, erro.message, 'erro');
    }
});

async function abrirEdicaoQualidade(id) {
    try {
        const [questao] = await API.questoesPorIds([id]);
        if (!questao) {
            alert('Questão não encontrada.');
            return;
        }
        editandoDaQualidade = true;
        trocarAbaAdmin('questoes');
        await abrirFormularioAdmin(questao);
        $('adminFormulario')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (erro) {
        definirMensagem($('adminQualidadeMensagem'), erro.message, 'erro');
    }
}

async function aprovarQuestaoQualidade(id) {
    try {
        const [questao] = await API.questoesPorIds([id]);
        if (!questao) return;
        await API.atualizar({
            id: questao.id,
            disciplina: questao.disciplina,
            assunto: questao.assunto || '',
            tipo: questao.tipo,
            gabarito: questao.gabarito,
            enunciado: questao.enunciado,
            alternativas: (questao.alternativas || []).map(alt => ({
                letra: alt.letra,
                texto: alt.texto
            }))
        });
        await carregarFilaQualidade(null);
        await recarregarTudo();
        definirMensagem($('adminQualidadeMensagem'), 'Questão aprovada como válida.', 'sucesso');
    } catch (erro) {
        definirMensagem($('adminQualidadeMensagem'), erro.message, 'erro');
    }
}

function renderizarFilaQualidade(dados) {
    const container = $('adminQualidadeLista');
    const resumo = $('adminQualidadeResumo');
    if (!container) return;
    container.replaceChildren();

    const contagens = dados?.contagens || {};
    if (resumo) {
        resumo.textContent = `${contagens.semGabarito || 0} sem gabarito · `
            + `${contagens.semAlternativas || 0} sem alternativas · `
            + `${contagens.semTexto || 0} sem texto · `
            + `${contagens.semFormatacao || 0} sem marcação tipográfica · `
            + `${contagens.paraRevisar || 0} na fila de revisão · `
            + `${(dados?.duplicadasAproximadas || []).length} grupo(s) com possível duplicidade.`;
    }

    const adicionarSecao = (titulo, itens, opcoes = {}) => {
        if (!itens || itens.length === 0) return;
        container.append(el('h3', { class: 'subtitulo', text: titulo }));
        itens.forEach(questao => {
            const curto = String(questao.enunciado || '').replace(/\s+/g, ' ').trim();
            const motivo = questao.motivo ? `${questao.motivo} ` : '';
            const podeAprovar = opcoes.aprovar
                && Boolean(questao.gabarito)
                && (questao.tipo !== 'multipla_escolha' || Number(questao.alternativas) >= 4);
            container.append(el('div', { class: 'linha-simples' },
                el('div', {},
                    el('div', { class: 'titulo', text: `${questao.disciplina} — ${questao.assunto || 'Geral'} [${questao.status || 'sem status'}]` }),
                    el('div', { class: 'detalhe', text: `#${questao.id} — ${motivo}${curto.slice(0, 160)}${curto.length > 160 ? '...' : ''}` })
                ),
                el('div', { class: 'acoes-cartao' },
                    el('button', {
                        type: 'button', class: 'botao secundario', text: 'Editar',
                        onclick: () => abrirEdicaoQualidade(questao.id)
                    }),
                    podeAprovar ? el('button', {
                        type: 'button', class: 'botao', text: 'Aprovar',
                        onclick: () => aprovarQuestaoQualidade(questao.id)
                    }) : null
                )
            ));
        });
    };

    adicionarSecao(`Fila de revisão da importação (${dados?.paraRevisar?.length || 0} exibida(s))`, dados?.paraRevisar || [], { aprovar: true });
    adicionarSecao(`Sem gabarito (${dados?.semGabarito?.length || 0} exibida(s))`, dados?.semGabarito || []);
    adicionarSecao(`Sem alternativas (${dados?.semAlternativas?.length || 0} exibida(s))`, dados?.semAlternativas || []);
    adicionarSecao(`Sem texto no enunciado (${dados?.semTexto?.length || 0} exibida(s))`, dados?.semTexto || []);
    adicionarSecao(`Alternativas sem texto (${dados?.alternativasSemTexto?.length || 0} exibida(s))`, dados?.alternativasSemTexto || []);
    adicionarSecao(`Possível falta de marcação tipográfica (${dados?.semFormatacao?.length || 0} exibida(s))`, dados?.semFormatacao || []);

    const duplicadas = dados?.duplicadasAproximadas || [];
    if (duplicadas.length > 0) {
        container.append(el('h3', { class: 'subtitulo', text: `Possíveis duplicadas (${duplicadas.length} grupo(s))` }));
        duplicadas.forEach(grupo => {
            container.append(el('div', { class: 'linha-simples' },
                el('div', {},
                    el('div', { class: 'titulo', text: `${grupo.total} questões com enunciado igual` }),
                    el('div', { class: 'detalhe', text: `IDs ${grupo.ids.join(', ')} — ${grupo.motivo} ${grupo.enunciado}` })
                ),
                el('button', {
                    type: 'button', class: 'botao secundario', text: 'Editar',
                    onclick: () => abrirEdicaoQualidade(grupo.ids[0])
                })
            ));
        });
    }

    if (container.childElementCount === 0) {
        container.append(el('p', { class: 'texto-apoio', text: 'Nenhum problema encontrado.' }));
    }
}

async function carregarFilaQualidade(mensagemFinal = 'Fila carregada.') {
    const mensagem = $('adminQualidadeMensagem');
    if (mensagem) definirMensagem(mensagem, 'Carregando fila de revisão...');
    try {
        const dados = await API.filaQualidade();
        renderizarFilaQualidade(dados);
        if (mensagem) {
            if (mensagemFinal === null) {
                definirMensagem(mensagem, '');
            } else if (typeof mensagemFinal === 'string') {
                definirMensagem(mensagem, mensagemFinal, 'sucesso');
            }
        }
    } catch (erro) {
        if (mensagem) definirMensagem(mensagem, erro.message, 'erro');
    }
}

$('btnCarregarQualidade')?.addEventListener('click', () => carregarFilaQualidade());

let linkAtualizacaoAtual = '';
let baixandoAtualizacao = false;

async function carregarInfoApp() {
    try {
        const info = await API.infoApp();
        const alvo = $('adminVersao');
        if (alvo) alvo.textContent = `EstudoQuest ${info.versao}`;
    } catch (erro) {}
}

API.onProgressoAtualizacao((dados) => {
    if (!baixandoAtualizacao) return;
    const mensagem = $('adminAtualizacaoMensagem');
    const percentual = Math.max(0, Math.min(100, Math.round(Number(dados?.percentual) || 0)));
    definirMensagem(mensagem, `Baixando atualização... ${percentual}%`);
});

$('btnVerificarAtualizacao')?.addEventListener('click', async () => {
    const mensagem = $('adminAtualizacaoMensagem');
    const btnAbrir = $('btnAbrirAtualizacao');
    const btnBaixar = $('btnBaixarAtualizacao');
    const btnInstalar = $('btnInstalarAtualizacao');
    const btnVerificar = $('btnVerificarAtualizacao');
    if (btnAbrir) btnAbrir.hidden = true;
    if (btnBaixar) btnBaixar.hidden = true;
    if (btnInstalar) btnInstalar.hidden = true;
    if (btnVerificar) btnVerificar.disabled = true;
    linkAtualizacaoAtual = '';
    definirMensagem(mensagem, 'Verificando atualização...');
    try {
        const r = await API.verificarAtualizacao();
        if (!r.ok) {
            definirMensagem(mensagem, `Não foi possível verificar: ${r.motivo}`, 'erro');
            return;
        }
        if (r.disponivel) {
            linkAtualizacaoAtual = r.url || '';
            if (r.baixada) {
                definirMensagem(mensagem, `A atualização ${r.versaoNova} já foi baixada. Reinicie o aplicativo para instalar.`, 'sucesso');
                if (btnInstalar) btnInstalar.hidden = false;
            } else {
                definirMensagem(mensagem, `Nova versão ${r.versaoNova} disponível. Você está na ${r.versaoAtual}.`, 'sucesso');
                if (btnBaixar) btnBaixar.hidden = false;
            }
            if (btnAbrir) btnAbrir.hidden = !linkAtualizacaoAtual;
        } else {
            definirMensagem(mensagem, `Você já está na versão mais recente (${r.versaoAtual}).`, 'sucesso');
        }
    } catch (erro) {
        definirMensagem(mensagem, erro.message, 'erro');
    } finally {
        if (btnVerificar) btnVerificar.disabled = false;
    }
});

$('btnBaixarAtualizacao')?.addEventListener('click', async () => {
    if (baixandoAtualizacao) return;
    const mensagem = $('adminAtualizacaoMensagem');
    const btnBaixar = $('btnBaixarAtualizacao');
    const btnInstalar = $('btnInstalarAtualizacao');
    const btnVerificar = $('btnVerificarAtualizacao');
    baixandoAtualizacao = true;
    if (btnBaixar) btnBaixar.disabled = true;
    if (btnVerificar) btnVerificar.disabled = true;
    definirMensagem(mensagem, 'Baixando atualização... 0%');
    try {
        const r = await API.baixarAtualizacao();
        if (!r.ok) {
            definirMensagem(mensagem, `Não foi possível baixar: ${r.motivo}`, 'erro');
            return;
        }
        if (btnBaixar) btnBaixar.hidden = true;
        if (btnInstalar) btnInstalar.hidden = false;
        definirMensagem(mensagem, 'Atualização baixada. Reinicie o aplicativo para instalar.', 'sucesso');
    } catch (erro) {
        definirMensagem(mensagem, `Não foi possível baixar: ${erro.message}`, 'erro');
    } finally {
        baixandoAtualizacao = false;
        if (btnBaixar) btnBaixar.disabled = false;
        if (btnVerificar) btnVerificar.disabled = false;
    }
});

$('btnInstalarAtualizacao')?.addEventListener('click', async () => {
    const mensagem = $('adminAtualizacaoMensagem');
    const btnInstalar = $('btnInstalarAtualizacao');
    if (btnInstalar) btnInstalar.disabled = true;
    definirMensagem(mensagem, 'Fechando o aplicativo e instalando a atualização...');
    try {
        const r = await API.instalarAtualizacao();
        if (!r?.ok) {
            definirMensagem(mensagem, `Não foi possível instalar: ${r?.motivo || 'erro desconhecido.'}`, 'erro');
            if (btnInstalar) btnInstalar.disabled = false;
        }
    } catch (erro) {
        definirMensagem(mensagem, `Não foi possível instalar: ${erro.message}`, 'erro');
        if (btnInstalar) btnInstalar.disabled = false;
    }
});

$('btnAbrirAtualizacao')?.addEventListener('click', async () => {
    if (!linkAtualizacaoAtual) return;
    try {
        await API.abrirLinkExterno(linkAtualizacaoAtual);
    } catch (erro) {
        alert(erro.message);
    }
});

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
        await API.criarSnapshot();
        await carregarSnapshotsAdmin();
        alert('Snapshot criado.');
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

// ------------------------------------------------------
// EDITAIS DE CONCURSOS
// ------------------------------------------------------

const ROTULOS_STATUS_EDITAL = {
    inscricoes_abertas: 'Inscrições abertas',
    previsto: 'Inscrições em breve',
    em_andamento: 'Em andamento',
    indefinido: 'Situação a confirmar',
    encerrado: 'Encerrado'
};

const ALIAS_DISCIPLINAS_EDITAL = {
    'lingua portuguesa': ['portugues', 'lingua portuguesa', 'portugues e literatura'],
    'portugues': ['lingua portuguesa'],
    'raciocinio logico': ['raciocinio logico', 'raciocinio logico matematico', 'raciocinio logico e quantitativo'],
    'informatica': ['informatica', 'nocoes de informatica', 'informatica basica'],
    'conhecimentos gerais': ['conhecimentos gerais', 'atualidades'],
    'legislacao': ['legislacao', 'legislacao aplicada', 'nocoes de legislacao']
};

function semAcentoEditais(texto) {
    return String(texto || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function formatarDataHoraEditais(valor) {
    if (!valor) return '';
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return String(valor);
    return `${data.toLocaleDateString('pt-BR')} às ${data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

function classeStatusEdital(status) {
    if (status === 'inscricoes_abertas') return 'aberta';
    if (status === 'previsto') return 'breve';
    if (status === 'em_andamento' || status === 'indefinido') return 'andamento';
    return '';
}

function encontrarDisciplinaEstudo(nome) {
    const alvo = semAcentoEditais(nome);
    if (!alvo) return null;
    const disponiveis = (estado.filtros || []).map(item => ({
        original: item.disciplina,
        chave: semAcentoEditais(item.disciplina)
    }));
    const tentativas = [alvo, ...(ALIAS_DISCIPLINAS_EDITAL[alvo] || []).map(semAcentoEditais)];
    for (const tentativa of tentativas) {
        const exato = disponiveis.find(item => item.chave === tentativa);
        if (exato) return exato.original;
    }
    for (const tentativa of tentativas) {
        if (tentativa.length < 4) continue;
        const parcial = disponiveis.find(item =>
            item.chave.includes(tentativa) || tentativa.includes(item.chave)
        );
        if (parcial) return parcial.original;
    }
    return null;
}

function preencherUfEditais() {
    const select = $('editaisUf');
    if (!select) return;
    const valor = estado.editais.uf;
    const ufs = [...new Set((estado.editais.itens || []).map(item => item.uf).filter(Boolean))].sort();
    select.replaceChildren(el('option', { value: '', text: 'Todos' }));
    ufs.forEach(uf => select.append(el('option', { value: uf, text: uf })));
    select.value = ufs.includes(valor) ? valor : '';
    estado.editais.uf = select.value;
}

function atualizarResumoEditais() {
    const meta = estado.editais.meta || {};
    const partes = [];
    if (meta.atualizadoEm) partes.push(`Atualizado em ${formatarDataHoraEditais(meta.atualizadoEm)}`);
    if (meta.verificadoEm) partes.push(`Fonte conferida em ${formatarDataHoraEditais(meta.verificadoEm)}`);
    partes.push('Editais: concursor.com.br · Previstos: notícias (Google Notícias / Bing)');
    const resumo = $('editaisAtualizacao');
    if (resumo) resumo.textContent = partes.join(' · ');

    const abrir = (estado.editais.itens || []).filter(item => item.status === 'previsto').length;
    const andamento = (estado.editais.itens || []).length - abrir;
    if ($('contagemPrevistos')) $('contagemPrevistos').textContent = (estado.editais.previstos || []).length;
    if ($('contagemAbrir')) $('contagemAbrir').textContent = abrir;
    if ($('contagemAndamento')) $('contagemAndamento').textContent = andamento;
}

function aplicarDadosEditais(dados) {
    estado.editais.itens = Array.isArray(dados.itens) ? dados.itens : [];
    estado.editais.previstos = Array.isArray(dados.previstos) ? dados.previstos : [];
    estado.editais.meta = dados.meta || {};
    estado.editais.carregado = true;
    preencherUfEditais();
    atualizarResumoEditais();
    renderizarEditais();
}

async function carregarEditais() {
    if (estado.editais.carregando || estado.editais.carregado) return;
    estado.editais.carregando = true;

    try {
        let dados = await API.listarEditais();
        const vazio = (dados.itens || []).length === 0 && (dados.previstos || []).length === 0;
        if (vazio || !dados.meta || !dados.meta.atualizadoEm) {
            definirMensagem($('editaisMensagem'), 'Buscando editais na internet...');
            dados = await API.atualizarEditais();
            definirMensagem($('editaisMensagem'), '');
        }
        aplicarDadosEditais(dados);
    } catch (erro) {
        definirMensagem($('editaisMensagem'), erro.message || 'Erro ao carregar editais.', 'erro');
        if ($('editaisAtualizacao')) {
            $('editaisAtualizacao').textContent = 'Não foi possível carregar os editais. Verifique a conexão e use "Atualizar editais".';
        }
    } finally {
        estado.editais.carregando = false;
    }
}

function mostrarVazioEditais(texto) {
    const vazio = $('editaisVazio');
    if (!vazio) return;
    vazio.textContent = texto;
    vazio.hidden = false;
}

function textoSemHtml(texto) {
    const div = document.createElement('div');
    div.innerHTML = String(texto || '');
    return (div.textContent || '').replace(/\s+/g, ' ').trim();
}

function criarCartaoPrevisto(noticia) {
    const cartao = el('article', { class: 'edital-cartao' });

    cartao.append(el('div', { class: 'edital-topo' },
        el('span', { class: 'etiqueta breve', text: 'Previsto' }),
        noticia.publicadoEm
            ? el('span', { class: 'edital-prazo', text: formatarData(noticia.publicadoEm) })
            : null
    ));

    cartao.append(el('h3', { text: textoSemHtml(noticia.titulo) }));

    if (noticia.fonte) {
        cartao.append(el('p', { class: 'edital-meta', text: textoSemHtml(noticia.fonte) }));
    }
    if (noticia.descricao) {
        cartao.append(el('p', { class: 'edital-noticia-desc', text: textoSemHtml(noticia.descricao) }));
    }

    const acoes = el('div', { class: 'edital-acoes' });
    acoes.append(el('button', {
        type: 'button', class: 'botao', 'data-acao': 'noticia',
        'data-link': noticia.link, text: 'Ler notícia'
    }));
    cartao.append(acoes);
    return cartao;
}

function criarCartaoEdital(item) {
    const cartao = el('article', { class: 'edital-cartao' });

    const prazo = item.inscricoes && item.inscricoes.fim
        ? `Inscrições até ${formatarData(item.inscricoes.fim)}`
        : (item.prova && item.prova.texto ? `Prova: ${item.prova.texto}` : '');

    cartao.append(el('div', { class: 'edital-topo' },
        el('span', {
            class: `etiqueta ${classeStatusEdital(item.status)}`.trim(),
            text: item.statusRotulo || ROTULOS_STATUS_EDITAL[item.status] || 'Edital'
        }),
        prazo ? el('span', { class: 'edital-prazo', text: prazo }) : null
    ));

    cartao.append(el('h3', { text: item.nome }));

    const meta = [item.banca, item.uf, item.vagas].filter(Boolean).join(' · ');
    if (meta) cartao.append(el('p', { class: 'edital-meta', text: meta }));

    if (item.inscricoes && item.inscricoes.texto) {
        cartao.append(el('p', { class: 'edital-info', text: `Inscrições: ${item.inscricoes.texto}` }));
    }
    if (item.prova && item.prova.texto) {
        cartao.append(el('p', { class: 'edital-info', text: `Prova: ${item.prova.texto}` }));
    }

    const acoes = el('div', { class: 'edital-acoes' });

    if (item.temEdital) {
        const progresso = item.verticalizado && item.verticalizado.total > 0
            ? `Edital verticalizado (${item.verticalizado.estudados}/${item.verticalizado.total})`
            : 'Edital verticalizado';
        acoes.append(el('button', {
            type: 'button', class: 'botao', 'data-acao': 'verticalizado',
            'data-slug': item.slug, text: progresso
        }));
    }

    acoes.append(el('button', {
        type: 'button', class: 'botao secundario', 'data-acao': 'detalhes',
        'data-slug': item.slug, text: item.temEdital ? 'Ver edital' : 'Ver detalhes'
    }));

    cartao.append(acoes);
    return cartao;
}

function renderizarEditais() {
    const lista = $('editaisLista');
    if (!lista) return;
    lista.replaceChildren();
    const vazio = $('editaisVazio');
    if (vazio) vazio.hidden = true;

    const aba = estado.editais.aba;
    const busca = semAcentoEditais(estado.editais.busca);
    const uf = estado.editais.uf;

    if (aba === 'previstos') {
        const noticias = (estado.editais.previstos || []).filter(noticia => {
            if (!busca) return true;
            return semAcentoEditais(`${noticia.titulo} ${noticia.descricao} ${noticia.fonte}`).includes(busca);
        });
        if (noticias.length === 0) {
            mostrarVazioEditais('Nenhum concurso previsto encontrado. Use "Atualizar editais" para buscar notícias recentes.');
            return;
        }
        noticias.forEach(noticia => lista.append(criarCartaoPrevisto(noticia)));
        return;
    }

    let itens = (estado.editais.itens || []).filter(item =>
        aba === 'abrir' ? item.status === 'previsto' : item.status !== 'previsto'
    );

    if (uf) itens = itens.filter(item => item.uf === uf);
    if (busca) {
        itens = itens.filter(item =>
            semAcentoEditais(`${item.nome} ${item.titulo} ${item.orgao} ${item.banca} ${item.uf}`).includes(busca)
        );
    }

    if (aba === 'abrir') {
        itens.sort((a, b) => (a.inscricoes.inicio || '9999-99-99').localeCompare(b.inscricoes.inicio || '9999-99-99'));
    } else {
        const peso = { inscricoes_abertas: 0, em_andamento: 1, indefinido: 2 };
        itens.sort((a, b) => {
            const diferenca = (peso[a.status] ?? 3) - (peso[b.status] ?? 3);
            if (diferenca !== 0) return diferenca;
            const dataA = a.prova.data || a.inscricoes.fim || '9999-99-99';
            const dataB = b.prova.data || b.inscricoes.fim || '9999-99-99';
            return dataA.localeCompare(dataB);
        });
    }

    if (itens.length === 0) {
        mostrarVazioEditais('Nenhum edital nesta situação com os filtros atuais.');
        return;
    }

    itens.forEach(item => lista.append(criarCartaoEdital(item)));
}

async function abrirEdital(slug, focarVerticalizado) {
    estado.editais.aberto = slug;
    estado.editais.detalhe = null;
    estado.editais.verticalizado = null;
    estado.editais.verticalizadoAbertos = {};

    const dialogo = $('dialogoEdital');
    const conteudo = $('editalConteudo');
    if (!dialogo || !conteudo) return;

    conteudo.replaceChildren(el('p', { class: 'texto-apoio', text: 'Carregando edital...' }));
    if (!dialogo.open) dialogo.showModal();

    try {
        const [detalhe, verticalizado] = await Promise.all([
            API.detalhesEdital(slug),
            API.verticalizadoEdital(slug).catch(() => null)
        ]);
        if (estado.editais.aberto !== slug) return;
        estado.editais.detalhe = detalhe;
        estado.editais.verticalizado = verticalizado;
        renderizarDialogoEdital();
        if (focarVerticalizado) {
            const alvo = conteudo.querySelector('[data-verticalizado]');
            if (alvo) alvo.scrollIntoView({ block: 'start' });
        }
    } catch (erro) {
        if (estado.editais.aberto !== slug) return;
        conteudo.replaceChildren(el('p', {
            class: 'mensagem erro',
            text: erro.message || 'Não foi possível abrir o edital.'
        }));
    }
}

function criarFormAdicionarTopico(verticalizado) {
    const area = el('div', { id: 'verticalizadoAdicionar', class: 'verticalizado-adicionar', hidden: true });
    const select = el('select', { id: 'verticalizadoDisciplinaSelect' });
    (verticalizado && verticalizado.disciplinas ? verticalizado.disciplinas : []).forEach(disciplina => {
        select.append(el('option', { value: disciplina.nome, text: disciplina.nome }));
    });
    select.append(el('option', { value: '__nova__', text: 'Nova disciplina' }));

    area.append(
        el('div', { class: 'form-grade' },
            el('div', { class: 'campo' },
                el('label', { for: 'verticalizadoDisciplinaSelect', text: 'Disciplina' }),
                select
            ),
            el('div', { class: 'campo' },
                el('label', { for: 'verticalizadoNovaDisciplina', text: 'Nome da nova disciplina' }),
                el('input', { id: 'verticalizadoNovaDisciplina', placeholder: 'Ex.: Direito Administrativo' })
            )
        ),
        el('div', { class: 'campo', style: 'margin-top:10px' },
            el('label', { for: 'verticalizadoNovoTopico', text: 'Tópico' }),
            el('input', { id: 'verticalizadoNovoTopico', placeholder: 'Ex.: Atos administrativos' })
        ),
        el('div', { class: 'acoes-cartao' },
            el('button', { type: 'button', class: 'botao', 'data-v-acao': 'salvar-topico', text: 'Adicionar tópico' })
        )
    );

    return area;
}

function criarAreaColar() {
    return el('div', { id: 'verticalizadoColar', hidden: true },
        el('div', { class: 'campo', style: 'margin-top:10px' },
            el('label', { for: 'verticalizadoTexto', text: 'Cole o conteúdo programático (disciplinas e tópicos)' }),
            el('textarea', {
                id: 'verticalizadoTexto', rows: '10',
                placeholder: 'EXEMPLO:\nLÍNGUA PORTUGUESA\nCompreensão e interpretação de textos. Concordância verbal e nominal.\n\nDIREITO CONSTITUCIONAL\nDireitos fundamentais. Organização do Estado.'
            })
        ),
        el('div', { class: 'acoes-cartao' },
            el('button', { type: 'button', class: 'botao', 'data-v-acao': 'salvar-texto', text: 'Importar texto' })
        )
    );
}

function criarBlocoVerticalizado(verticalizado) {
    const bloco = el('article', { class: 'edital-bloco', 'data-verticalizado': '1' });
    const temConteudo = Boolean(verticalizado && verticalizado.total > 0);

    bloco.append(el('div', { class: 'cartao-cabecalho' },
        el('h3', { text: 'Edital verticalizado' }),
        el('span', {
            class: 'etiqueta', id: 'verticalizadoResumo',
            text: temConteudo ? `${verticalizado.estudados}/${verticalizado.total} estudados` : 'Não montado'
        })
    ));

    if (!temConteudo) {
        bloco.append(el('p', {
            class: 'texto-apoio',
            text: 'Monte o edital verticalizado para acompanhar cada tópico do conteúdo programático. O app tenta ler o PDF do edital automaticamente.'
        }));
        bloco.append(el('div', { class: 'edital-acoes' },
            el('button', { type: 'button', class: 'botao', 'data-v-acao': 'extrair', text: 'Extrair do PDF do edital' }),
            el('button', { type: 'button', class: 'botao secundario', 'data-v-acao': 'colar', text: 'Colar conteúdo programático' }),
            el('button', { type: 'button', class: 'botao secundario', 'data-v-acao': 'adicionar', text: 'Adicionar tópico' })
        ));
        bloco.append(el('p', { class: 'mensagem', id: 'verticalizadoMensagem', role: 'status' }));
        bloco.append(criarAreaColar());
        bloco.append(criarFormAdicionarTopico(null));
        return bloco;
    }

    const percentual = verticalizado.percentual || 0;
    const totalTopicos = verticalizado.total || 0;
    const estudados = verticalizado.estudados || 0;
    const totalDisciplinas = verticalizado.disciplinas.length;
    bloco.append(
        el('div', { class: 'verticalizado-estatisticas' },
            el('div', { class: 'verticalizado-estatistica' },
                el('strong', { text: String(totalDisciplinas) }),
                el('span', { text: totalDisciplinas === 1 ? 'Matéria' : 'Matérias' })
            ),
            el('div', { class: 'verticalizado-estatistica' },
                el('strong', { text: String(totalTopicos) }),
                el('span', { text: totalTopicos === 1 ? 'Tópico' : 'Tópicos' })
            ),
            el('div', { class: 'verticalizado-estatistica' },
                el('strong', { text: String(estudados) }),
                el('span', { text: 'Estudados' })
            ),
            el('div', { class: 'verticalizado-estatistica' },
                el('strong', { text: `${percentual}%` }),
                el('span', { text: 'Concluído' })
            )
        ),
        el('div', { class: 'barra' },
            el('div', { class: 'barra-preenchimento', id: 'verticalizadoBarra', style: `width:${percentual}%` })
        ),
        el('p', {
            class: 'texto-apoio', id: 'verticalizadoResumoTexto',
            text: `${estudados} de ${totalTopicos} tópicos estudados (${percentual}%).`
        })
    );

    const acordeao = el('div', { class: 'verticalizado-acordeao' });
    verticalizado.disciplinas.forEach((disciplina, indice) => {
        const aberta = Boolean(estado.editais.verticalizadoAbertos && estado.editais.verticalizadoAbertos[disciplina.nome]);
        const blocoDisciplina = el('div', { class: `verticalizado-disciplina${aberta ? ' aberta' : ''}`.trim() });
        const titulo = el('button', {
            type: 'button', class: 'verticalizado-disciplina-toggle', 'data-v-acao': 'toggle-disciplina',
            'aria-expanded': aberta ? 'true' : 'false'
        },
            el('span', { class: 'verticalizado-disciplina-seta', 'aria-hidden': 'true', text: '▶' }),
            el('span', { class: 'verticalizado-disciplina-nome', text: disciplina.nome }),
            el('span', {
                class: 'verticalizado-disciplina-contagem',
                text: `(${disciplina.total} ${disciplina.total === 1 ? 'tópico' : 'tópicos'})`
            }),
            el('span', {
                class: 'verticalizado-disciplina-progresso', 'data-disc-resumo': String(indice),
                text: `${disciplina.estudados}/${disciplina.total}`
            })
        );
        blocoDisciplina.append(titulo);

        const corpo = el('div', { class: 'verticalizado-disciplina-corpo', 'data-disc-corpo': String(indice), hidden: !aberta });
        corpo.append(el('div', { class: 'barra barra-fina' },
            el('div', {
                class: 'barra-preenchimento', 'data-disc-barra': String(indice),
                style: `width:${disciplina.percentual || 0}%`
            })
        ));

        const disciplinaBanco = encontrarDisciplinaEstudo(disciplina.nome);
        if (disciplinaBanco) {
            corpo.append(el('div', { class: 'verticalizado-disciplina-acoes' },
                el('button', {
                    type: 'button', class: 'botao secundario botao-mini', 'data-v-acao': 'estudar',
                    'data-disciplina': disciplinaBanco, text: 'Estudar questões'
                })
            ));
        }

        const lista = el('div', { class: 'verticalizado-topicos' });
        disciplina.topicos.forEach(topico => {
            const caixa = el('input', { type: 'checkbox', 'data-topico-id': String(topico.id) });
            caixa.checked = Boolean(topico.estudado);
            lista.append(el('label', {
                class: `verticalizado-topico${topico.estudado ? ' estudado' : ''}`.trim()
            },
                caixa,
                el('span', { text: topico.texto }),
                el('button', {
                    type: 'button', class: 'botao texto botao-mini', title: 'Remover tópico',
                    'data-v-acao': 'excluir-topico', 'data-topico-id': String(topico.id), text: '×'
                })
            ));
        });
        corpo.append(lista);
        blocoDisciplina.append(corpo);
        acordeao.append(blocoDisciplina);
    });
    bloco.append(acordeao);

    bloco.append(el('div', { class: 'edital-acoes' },
        el('button', { type: 'button', class: 'botao secundario', 'data-v-acao': 'adicionar', text: 'Adicionar tópico' }),
        el('button', { type: 'button', class: 'botao secundario', 'data-v-acao': 'extrair', text: 'Reler PDF do edital' }),
        el('button', { type: 'button', class: 'botao secundario', 'data-v-acao': 'colar', text: 'Colar conteúdo programático' }),
        el('button', { type: 'button', class: 'botao texto', 'data-v-acao': 'limpar', text: 'Limpar' })
    ));
    bloco.append(el('p', { class: 'mensagem', id: 'verticalizadoMensagem', role: 'status' }));
    bloco.append(criarAreaColar());
    bloco.append(criarFormAdicionarTopico(verticalizado));
    return bloco;
}

function renderizarDialogoEdital() {
    const conteudo = $('editalConteudo');
    const detalhe = estado.editais.detalhe;
    if (!conteudo || !detalhe) return;
    const verticalizado = estado.editais.verticalizado;
    conteudo.replaceChildren();

    conteudo.append(el('div', { class: 'edital-dialogo-cabecalho' },
        el('div', {},
            el('h2', { text: detalhe.nome || detalhe.titulo || 'Edital' }),
            el('p', {
                class: 'edital-meta',
                text: [
                    detalhe.banca, detalhe.uf, detalhe.vagas,
                    detalhe.tipo === 'processo_seletivo' ? 'Processo seletivo' : 'Concurso público'
                ].filter(Boolean).join(' · ')
            })
        ),
        el('button', {
            type: 'button', class: 'botao secundario', text: 'Fechar',
            onclick: () => $('dialogoEdital').close()
        })
    ));

    if (detalhe.titulo && detalhe.titulo !== detalhe.nome) {
        conteudo.append(el('p', { class: 'texto-apoio', text: detalhe.titulo }));
    }

    const chips = el('div', { class: 'chips-meta edital-chips' });
    chips.append(el('span', {
        class: `etiqueta ${classeStatusEdital(detalhe.status)}`.trim(),
        text: detalhe.statusRotulo || ROTULOS_STATUS_EDITAL[detalhe.status] || 'Edital'
    }));
    if (detalhe.inscricoes && detalhe.inscricoes.texto) {
        chips.append(el('span', { class: 'chip-meta destaque', text: `Inscrições: ${detalhe.inscricoes.texto}` }));
    }
    if (detalhe.prova && detalhe.prova.texto) {
        chips.append(el('span', { class: 'chip-meta', text: `Prova: ${detalhe.prova.texto}` }));
    }
    if (detalhe.atualizadoOficial) {
        chips.append(el('span', { class: 'chip-meta', text: `Última publicação: ${formatarData(detalhe.atualizadoOficial)}` }));
    }
    conteudo.append(chips);

    const acoes = el('div', { class: 'edital-acoes' });
    if (detalhe.pdfConteudo && detalhe.pdfConteudo.url) {
        const ehPdf = /\.pdf(\?|#|$)/i.test(detalhe.pdfConteudo.url);
        acoes.append(el('button', {
            type: 'button', class: 'botao', text: ehPdf ? 'Abrir PDF do edital' : 'Abrir edital',
            onclick: () => API.abrirLinkExterno(detalhe.pdfConteudo.url)
        }));
    }
    if (detalhe.urlOficial) {
        acoes.append(el('button', {
            type: 'button', class: 'botao secundario', text: 'Página oficial',
            onclick: () => API.abrirLinkExterno(detalhe.urlOficial)
        }));
    }
    if (detalhe.urlFonte) {
        acoes.append(el('button', {
            type: 'button', class: 'botao secundario', text: 'Ver no Concursor',
            onclick: () => API.abrirLinkExterno(detalhe.urlFonte)
        }));
    }
    if (acoes.children.length > 0) conteudo.append(acoes);

    if ((detalhe.fatos || []).length > 0) {
        const blocoFatos = el('article', { class: 'edital-bloco' }, el('h3', { text: 'O que o edital diz' }));
        detalhe.fatos.forEach(fato => {
            blocoFatos.append(el('div', { class: 'edital-fato' },
                el('span', { class: 'edital-fato-rotulo', text: fato.rotulo }),
                el('strong', { text: fato.valor })
            ));
            if (fato.citacao) {
                const citacao = fato.citacao.length > 280 ? fato.citacao.slice(0, 280).trim() + '...' : fato.citacao;
                const origem = fato.documento
                    ? ` — ${fato.documento}${fato.pagina ? `, p. ${fato.pagina}` : ''}`
                    : '';
                blocoFatos.append(el('p', { class: 'edital-citacao', text: `“${citacao}”${origem}` }));
            }
        });
        conteudo.append(blocoFatos);
    }

    if ((detalhe.documentos || []).length > 0) {
        const blocoDocs = el('article', { class: 'edital-bloco' }, el('h3', { text: `Documentos oficiais (${detalhe.documentos.length})` }));
        const listaDocs = el('div', { class: 'edital-documentos' });
        detalhe.documentos.forEach(documento => {
            listaDocs.append(el('div', { class: 'edital-documento' },
                el('div', {},
                    el('strong', { text: documento.rotulo }),
                    documento.data ? el('span', { class: 'texto-apoio', text: ` · ${formatarData(documento.data)}` }) : null
                ),
                el('button', {
                    type: 'button', class: 'botao secundario', text: 'Abrir',
                    onclick: () => API.abrirLinkExterno(documento.url)
                })
            ));
        });
        blocoDocs.append(listaDocs);
        conteudo.append(blocoDocs);
    } else {
        conteudo.append(el('p', { class: 'texto-apoio', text: 'Este edital ainda não tem documentos publicados.' }));
    }

    conteudo.append(criarBlocoVerticalizado(verticalizado));
}

function atualizarResumoVerticalizadoNoDialogo() {
    const verticalizado = estado.editais.verticalizado;
    if (!verticalizado) return;

    if ($('verticalizadoResumo')) {
        $('verticalizadoResumo').textContent = `${verticalizado.estudados}/${verticalizado.total} estudados`;
    }
    if ($('verticalizadoBarra')) {
        $('verticalizadoBarra').style.width = `${verticalizado.percentual || 0}%`;
    }
    if ($('verticalizadoResumoTexto')) {
        $('verticalizadoResumoTexto').textContent =
            `${verticalizado.estudados} de ${verticalizado.total} tópicos estudados (${verticalizado.percentual || 0}%).`;
    }

    (verticalizado.disciplinas || []).forEach((disciplina, indice) => {
        const resumo = document.querySelector(`[data-disc-resumo="${indice}"]`);
        if (resumo) resumo.textContent = `${disciplina.estudados}/${disciplina.total}`;
        const barra = document.querySelector(`[data-disc-barra="${indice}"]`);
        if (barra) barra.style.width = `${disciplina.percentual || 0}%`;
    });
}

function atualizarProgressoEditalNoCache(slug) {
    const verticalizado = estado.editais.verticalizado;
    const item = (estado.editais.itens || []).find(edital => edital.slug === slug);
    if (!item || !verticalizado) return;
    item.verticalizado = { total: verticalizado.total, estudados: verticalizado.estudados };
    renderizarEditais();
}

function irEstudarDisciplinaEdital(disciplina) {
    mostrarView('estudar');
    const select = $('estudoDisciplina');
    if (!select) return;
    const existe = [...select.options].some(opcao => opcao.value === disciplina);
    select.value = existe ? disciplina : '';
    select.dispatchEvent(new Event('change'));
    definirMensagem(
        $('estudoMensagem'),
        existe
            ? `Filtro aplicado: ${disciplina}.`
            : 'Esta disciplina não tem questões no banco. Escolha outra disciplina.',
        existe ? 'sucesso' : ''
    );
}

document.querySelectorAll('[data-editais-aba]').forEach(botao => {
    botao.addEventListener('click', () => {
        estado.editais.aba = botao.dataset.editaisAba;
        document.querySelectorAll('[data-editais-aba]').forEach(item => {
            item.classList.toggle('ativa', item === botao);
        });
        renderizarEditais();
    });
});

$('editaisBusca')?.addEventListener('input', () => {
    estado.editais.busca = $('editaisBusca').value || '';
    renderizarEditais();
});

$('editaisUf')?.addEventListener('change', () => {
    estado.editais.uf = $('editaisUf').value || '';
    renderizarEditais();
});

$('btnAtualizarEditais')?.addEventListener('click', async () => {
    const botao = $('btnAtualizarEditais');
    if (botao) botao.disabled = true;
    definirMensagem($('editaisMensagem'), 'Atualizando editais...');
    try {
        const dados = await API.atualizarEditais();
        aplicarDadosEditais(dados);
        definirMensagem(
            $('editaisMensagem'),
            `Editais atualizados: ${estado.editais.itens.length} editais e ${estado.editais.previstos.length} notícias de previstos.`,
            'sucesso'
        );
    } catch (erro) {
        definirMensagem($('editaisMensagem'), erro.message || 'Falha ao atualizar os editais.', 'erro');
    } finally {
        if (botao) botao.disabled = false;
    }
});

$('editaisLista')?.addEventListener('click', evento => {
    const botao = evento.target.closest('button[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'verticalizado') {
        abrirEdital(botao.dataset.slug, true);
    } else if (acao === 'detalhes') {
        abrirEdital(botao.dataset.slug, false);
    } else if (acao === 'noticia') {
        API.abrirLinkExterno(botao.dataset.link);
    }
});

$('dialogoEdital')?.addEventListener('close', () => {
    estado.editais.aberto = null;
});

$('dialogoEdital')?.addEventListener('click', evento => {
    if (evento.target === $('dialogoEdital')) $('dialogoEdital').close();
});

$('editalConteudo')?.addEventListener('change', async evento => {
    const caixa = evento.target.closest('input[type="checkbox"][data-topico-id]');
    if (!caixa) return;
    const slug = estado.editais.aberto;
    const id = Number(caixa.dataset.topicoId);
    if (!slug || !Number.isInteger(id)) return;

    try {
        estado.editais.verticalizado = await API.marcarTopicoEdital({ id, estudado: caixa.checked });
        const rotulo = caixa.closest('label');
        if (rotulo) rotulo.classList.toggle('estudado', caixa.checked);
        atualizarResumoVerticalizadoNoDialogo();
        atualizarProgressoEditalNoCache(slug);
    } catch (erro) {
        caixa.checked = !caixa.checked;
        alert(erro.message || 'Não foi possível salvar o tópico.');
    }
});

$('editalConteudo')?.addEventListener('click', async evento => {
    const botao = evento.target.closest('button[data-v-acao]');
    if (!botao) return;
    const acao = botao.dataset.vAcao;
    const slug = estado.editais.aberto;
    if (!slug) return;

    const mensagem = () => $('verticalizadoMensagem');

    try {
        if (acao === 'toggle-disciplina') {
            const blocoDisciplina = botao.closest('.verticalizado-disciplina');
            const corpo = blocoDisciplina && blocoDisciplina.querySelector('[data-disc-corpo]');
            if (!corpo) return;
            const abrir = corpo.hidden;
            corpo.hidden = !abrir;
            blocoDisciplina.classList.toggle('aberta', abrir);
            botao.setAttribute('aria-expanded', abrir ? 'true' : 'false');
            const nomeEl = blocoDisciplina.querySelector('.verticalizado-disciplina-nome');
            const nome = nomeEl ? nomeEl.textContent.trim() : '';
            if (nome) {
                if (abrir) estado.editais.verticalizadoAbertos[nome] = true;
                else delete estado.editais.verticalizadoAbertos[nome];
            }
            return;
        }

        if (acao === 'colar') {
            const area = $('verticalizadoColar');
            if (area) area.hidden = !area.hidden;
            return;
        }

        if (acao === 'adicionar') {
            const area = $('verticalizadoAdicionar');
            if (area) area.hidden = !area.hidden;
            return;
        }

        if (acao === 'salvar-texto') {
            const texto = ($('verticalizadoTexto') && $('verticalizadoTexto').value) || '';
            if (!texto.trim()) {
                if (mensagem()) definirMensagem(mensagem(), 'Cole o conteúdo programático antes de importar.', 'erro');
                return;
            }
            estado.editais.verticalizado = await API.importarVerticalizadoTexto(slug, texto);
            renderizarDialogoEdital();
            atualizarProgressoEditalNoCache(slug);
            if (mensagem()) {
                definirMensagem(mensagem(), 'Conteúdo programático importado. Marque os tópicos já estudados.', 'sucesso');
            }
            return;
        }

        if (acao === 'salvar-topico') {
            const nova = ($('verticalizadoNovaDisciplina') && $('verticalizadoNovaDisciplina').value || '').trim();
            const selecionada = ($('verticalizadoDisciplinaSelect') && $('verticalizadoDisciplinaSelect').value) || '';
            const disciplina = nova || (selecionada === '__nova__' ? '' : selecionada);
            const topico = ($('verticalizadoNovoTopico') && $('verticalizadoNovoTopico').value || '').trim();
            if (!disciplina || !topico) {
                if (mensagem()) definirMensagem(mensagem(), 'Informe a disciplina e o tópico.', 'erro');
                return;
            }
            estado.editais.verticalizado = await API.adicionarTopicoEdital({ slug, disciplina, topico });
            renderizarDialogoEdital();
            atualizarProgressoEditalNoCache(slug);
            return;
        }

        if (acao === 'excluir-topico') {
            const id = Number(botao.dataset.topicoId);
            if (!Number.isInteger(id)) return;
            estado.editais.verticalizado = await API.excluirTopicoEdital(id);
            renderizarDialogoEdital();
            atualizarProgressoEditalNoCache(slug);
            return;
        }

        if (acao === 'limpar') {
            if (!confirm('Remover todo o edital verticalizado deste edital?')) return;
            estado.editais.verticalizado = await API.limparVerticalizadoEdital(slug);
            renderizarDialogoEdital();
            atualizarProgressoEditalNoCache(slug);
            return;
        }

        if (acao === 'estudar') {
            const disciplina = botao.dataset.disciplina;
            if ($('dialogoEdital')) $('dialogoEdital').close();
            irEstudarDisciplinaEdital(disciplina);
            return;
        }

        if (acao === 'extrair') {
            if (mensagem()) {
                definirMensagem(mensagem(), 'Lendo o PDF do edital... Isso pode levar alguns segundos.');
            }
            botao.disabled = true;
            const resultado = await API.extrairVerticalizadoEdital(slug);
            if (resultado && resultado.ok) {
                estado.editais.verticalizado = resultado.verticalizado;
                renderizarDialogoEdital();
                atualizarProgressoEditalNoCache(slug);
                if (mensagem()) {
                    definirMensagem(
                        mensagem(),
                        `Conteúdo programático extraído de "${resultado.fonte || 'PDF do edital'}". Revise os tópicos e marque o que já estudou.`,
                        'sucesso'
                    );
                }
            } else if (mensagem()) {
                definirMensagem(mensagem(), (resultado && resultado.motivo) || 'Não foi possível extrair o conteúdo programático.', 'erro');
            }
            return;
        }
    } catch (erro) {
        const alvo = mensagem();
        if (alvo) definirMensagem(alvo, erro.message || 'Erro ao processar o edital.', 'erro');
        else alert(erro.message || 'Erro ao processar o edital.');
    } finally {
        if (botao && document.body.contains(botao)) botao.disabled = false;
    }
});


// Carga inicial dos dados ao abrir o app.
recarregarTudo().catch(erro => console.error('Erro na inicialização:', erro));

// Restaura a última view visitada.
try {
    const ultima = localStorage.getItem('ultimaView');
    if (ultima && ultima !== 'inicio') {
        mostrarView(ultima);
    }
} catch (erro) {}
