// ------------------------------------------------------
// QUESTÕES DISCURSIVAS
// ------------------------------------------------------

const estadoDiscursivas = { limite: 20, carregado: false, seq: 0 };

async function carregarDiscursivas(recarregar = false) {
    if (estadoDiscursivas.carregado && !recarregar) return;
    estadoDiscursivas.carregado = true;
    await renderizarDiscursivas();
}

function preencherSelectDiscursivas(id, valores, rotuloTodos) {
    const select = $(id);
    if (!select) return;

    const atual = select.value;
    select.replaceChildren(
        el('option', { value: '', text: rotuloTodos }),
        ...(valores || []).map(valor => el('option', { value: valor, text: valor }))
    );
    select.value = (valores || []).includes(atual) ? atual : '';
}

async function renderizarDiscursivas() {
    const container = $('discursivasLista');
    if (!container) return;

    const seq = ++estadoDiscursivas.seq;
    const filtros = {
        busca: $('discursivasBusca')?.value || '',
        disciplina: $('discursivasDisciplina')?.value || '',
        banca: $('discursivasBanca')?.value || '',
        limite: estadoDiscursivas.limite
    };

    let resultado;
    try {
        resultado = await API.listarDiscursivas(filtros);
    } catch (erro) {
        console.error('Erro ao listar questões discursivas:', erro);
        container.replaceChildren(el('article', { class: 'cartao' },
            el('p', {
                class: 'texto-apoio',
                text: 'Não foi possível carregar as questões discursivas.'
            })
        ));
        return;
    }

    if (seq !== estadoDiscursivas.seq) return;

    preencherSelectDiscursivas('discursivasDisciplina', resultado.disciplinas || [], 'Todas');
    preencherSelectDiscursivas('discursivasBanca', resultado.bancas || [], 'Todas');

    const total = resultado.total ?? 0;
    const visiveis = resultado.itens || [];

    $('discursivasContagem').textContent = total === 0
        ? 'Nenhuma questão discursiva encontrada'
        : `${total} questão(ões) discursiva(s) · exibindo ${visiveis.length}`;

    container.replaceChildren();

    if (visiveis.length === 0) {
        container.append(el('article', { class: 'cartao' },
            el('p', {
                class: 'texto-apoio',
                text: 'Nenhuma questão discursiva corresponde aos filtros.'
            })
        ));
    }

    // Agrupa a lista visível por disciplina. A primeira questão de cada
    // disciplina define a ordem dos grupos (do banco: maior quantidade primeiro).
    const grupos = new Map();

    visiveis.forEach(questao => {
        const disciplina = questao.disciplina || 'Sem disciplina';
        let grupo = grupos.get(disciplina);

        if (!grupo) {
            const totalDisciplina = questao.disciplina_total ?? visiveis.filter(
                item => (item.disciplina || 'Sem disciplina') === disciplina
            ).length;

            grupo = el('section', { class: 'discursivas-grupo' },
                el('div', { class: 'discursivas-grupo-topo' },
                    el('h2', { text: disciplina }),
                    el('span', {
                        class: 'chip-meta',
                        text: `${totalDisciplina} ${totalDisciplina === 1 ? 'questão' : 'questões'}`
                    })
                )
            );
            grupos.set(disciplina, grupo);
            container.append(grupo);
        }

        const chips = el('div', { class: 'chips-meta' });
        if (questao.banca) chips.append(el('span', { class: 'chip-meta destaque', text: questao.banca }));
        if (questao.ano) chips.append(el('span', { class: 'chip-meta', text: String(questao.ano) }));
        if (questao.instituicao) chips.append(el('span', { class: 'chip-meta', text: questao.instituicao }));
        if (questao.cargo) chips.append(el('span', { class: 'chip-meta', text: questao.cargo }));
        if (questao.numero_original) chips.append(el('span', { class: 'chip-meta', text: `Questão ${questao.numero_original}` }));

        const temAssunto = questao.assunto && questao.assunto !== 'Geral';

        grupo.append(el('article', { class: 'questao' },
            el('div', { class: 'questao-topo' },
                el('span', { text: temAssunto ? questao.assunto : (questao.secao || 'Acervo') }),
                el('span', { text: 'discursiva' })
            ),
            el('div', { class: 'enunciado', html: formatarHtmlTexto(questao.enunciado || '') }),
            chips
        ));
    });

    const btnMais = $('btnCarregarMaisDiscursivas');
    if (btnMais) btnMais.hidden = visiveis.length >= total;
}

document.addEventListener('DOMContentLoaded', () => {
    const busca = $('discursivasBusca');
    let tempo = null;

    if (busca) {
        busca.addEventListener('input', () => {
            clearTimeout(tempo);
            tempo = setTimeout(() => {
                estadoDiscursivas.limite = 20;
                renderizarDiscursivas();
            }, 250);
        });
    }

    ['discursivasDisciplina', 'discursivasBanca'].forEach(id => {
        const campo = $(id);
        if (campo) {
            campo.addEventListener('change', () => {
                estadoDiscursivas.limite = 20;
                renderizarDiscursivas();
            });
        }
    });

    const btnLimpar = $('btnLimparFiltrosDiscursivas');
    if (btnLimpar) {
        btnLimpar.addEventListener('click', () => {
            if (busca) busca.value = '';
            ['discursivasDisciplina', 'discursivasBanca'].forEach(id => {
                const campo = $(id);
                if (campo) campo.value = '';
            });
            estadoDiscursivas.limite = 20;
            renderizarDiscursivas();
        });
    }

    const btnMais = $('btnCarregarMaisDiscursivas');
    if (btnMais) {
        btnMais.addEventListener('click', () => {
            estadoDiscursivas.limite += 20;
            renderizarDiscursivas();
        });
    }
});
