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


