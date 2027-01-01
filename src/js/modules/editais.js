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
    return `${data.toLocaleDateString('pt-BR')} às ${data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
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
    partes.push('Editais: concursor.com.br · Previstos: notícias (Google Notícias, Bing, G1 Concursos, Concursos no Brasil)');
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
    const html = String(texto || '');
    if (!html) return '';

    // DOMParser cria um documento inerte: o HTML externo (notícias) não
    // carrega imagens nem scripts. Só o texto é aproveitado.
    try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
    } catch (erro) {
        return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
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
        const antesItens = (estado.editais.itens || []).length;
        const antesPrevistos = (estado.editais.previstos || []).length;
        const dados = await API.atualizarEditais();
        aplicarDadosEditais(dados);
        const total = estado.editais.itens.length;
        const noticias = estado.editais.previstos.length;
        const abrir = estado.editais.itens.filter(item => item.status === 'previsto').length;
        const andamento = total - abrir;
        const hora = formatarDataHoraEditais(estado.editais.meta.atualizadoEm);
        const resumo = `${total} editais (${abrir} para abrir inscrição, ${andamento} em andamento) e ${noticias} notícias de previstos`;
        const mudou = total !== antesItens || noticias !== antesPrevistos;
        definirMensagem(
            $('editaisMensagem'),
            mudou
                ? `Editais atualizados: ${resumo}. Atualizado em ${hora}.`
                : `Atualização concluída. A fonte não mudou: ${resumo}. Atualizado em ${hora}.`,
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
