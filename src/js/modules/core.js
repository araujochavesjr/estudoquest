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

function mostrarView(nome, opcoes) {
    try { localStorage.setItem('ultimaView', nome); } catch (erro) {}

    document.querySelectorAll('.nav-item').forEach(botao => {
        const ativo = botao.dataset.view === nome;
        botao.classList.toggle('ativo', ativo);
        if (ativo) botao.setAttribute('aria-current', 'page');
        else botao.removeAttribute('aria-current');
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
    if (nome === 'discursivas' && typeof carregarDiscursivas === 'function') carregarDiscursivas();

    if (opcoes && opcoes.focar) {
        const titulo = document.querySelector('.view.ativa h1');
        if (titulo) {
            if (!titulo.hasAttribute('tabindex')) titulo.setAttribute('tabindex', '-1');
            titulo.focus();
        }
    }
}

document.querySelectorAll('.nav-item').forEach(botao => {
    botao.addEventListener('click', () => mostrarView(botao.dataset.view, { focar: true }));
});

// Expor para navigation-ui.js e outros modulos
window.mostrarView = mostrarView;


