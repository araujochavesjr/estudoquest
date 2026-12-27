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

