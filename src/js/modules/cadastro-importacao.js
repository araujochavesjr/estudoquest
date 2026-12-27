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


