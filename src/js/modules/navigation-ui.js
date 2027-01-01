// navigation-ui.js — Barra lateral recolhível, paleta Ctrl+K e navegação entre views

(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // ---------- Paleta: opções e seleção por teclado ----------
    function opcoesPaleta(resultados) {
        return Array.from(resultados.querySelectorAll('[role="option"]'));
    }

    function opcoesNavegaveis(resultados) {
        return Array.from(resultados.querySelectorAll('[role="option"][data-view]'));
    }

    function definirOpcaoAtiva(resultados, opcaoAtiva) {
        opcoesPaleta(resultados).forEach((opcao, indice) => {
            const ativa = opcao === opcaoAtiva;
            opcao.classList.toggle('ativa', ativa);
            opcao.setAttribute('aria-selected', ativa ? 'true' : 'false');
            if (!opcao.id) opcao.id = 'paleta-opcao-' + indice;
        });

        const paletaInput = $('#paletaInput');
        if (paletaInput) {
            if (opcaoAtiva && opcaoAtiva.id) paletaInput.setAttribute('aria-activedescendant', opcaoAtiva.id);
            else paletaInput.removeAttribute('aria-activedescendant');
        }
        if (opcaoAtiva) opcaoAtiva.scrollIntoView({ block: 'nearest' });
    }

    function escaparTexto(texto) {
        return String(texto ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function definirResultadosPaleta(resultados, html) {
        resultados.innerHTML = html;
        opcoesPaleta(resultados).forEach((opcao, indice) => {
            opcao.id = 'paleta-opcao-' + indice;
            opcao.setAttribute('aria-selected', 'false');
        });
        definirOpcaoAtiva(resultados, opcoesNavegaveis(resultados)[0] || null);
    }

    function moverSelecaoPaleta(resultados, passo) {
        const opcoes = opcoesNavegaveis(resultados);
        if (opcoes.length === 0) return;
        const atual = opcoes.findIndex(opcao => opcao.classList.contains('ativa'));
        let proximo;
        if (atual < 0) proximo = passo > 0 ? 0 : opcoes.length - 1;
        else proximo = (atual + passo + opcoes.length) % opcoes.length;
        definirOpcaoAtiva(resultados, opcoes[proximo]);
    }

    // ---------- Sidebar recolhível persistente ----------
    function initSidebarCollapse() {
        const btnRecolher = $('#btnRecolherMenu');
        const sidebar = document.querySelector('.sidebar');
        if (!btnRecolher || !sidebar) return;

        const isCollapsed = localStorage.getItem('sidebarCollapsed') === '1';
        if (isCollapsed) sidebar.classList.add('recolhida');

        function atualizarBotao() {
            const colapsada = sidebar.classList.contains('recolhida');
            const rotulo = colapsada ? 'Expandir barra lateral' : 'Recolher barra lateral';
            btnRecolher.setAttribute('aria-expanded', String(!colapsada));
            btnRecolher.setAttribute('aria-label', rotulo);
            btnRecolher.title = rotulo;
        }
        atualizarBotao();

        btnRecolher.addEventListener('click', () => {
            sidebar.classList.toggle('recolhida');
            localStorage.setItem('sidebarCollapsed', sidebar.classList.contains('recolhida') ? '1' : '0');
            atualizarBotao();
        });
    }

    // ---------- Paleta Ctrl+K / Cmd+K ----------
    function initPaleta() {
        const paleta = $('#paletaComandos');
        const paletaInput = $('#paletaInput');
        const paletaResultados = $('#paletaResultados');
        if (!paleta || !paletaInput) return;

        function togglePaleta() {
            if (paleta.open) {
                paleta.close();
            } else {
                paleta.showModal();
                paletaInput.focus();
            }
        }

        function onKeyDown(e) {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                togglePaleta();
            }
        }
        document.addEventListener('keydown', onKeyDown);

        paleta.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                paleta.close();
                paletaInput.value = '';
                paletaResultados.innerHTML = '';
            }
        });

        paleta.addEventListener('click', (e) => {
            if (e.target === paleta) paleta.close();
        });

        paletaInput.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                moverSelecaoPaleta(paletaResultados, e.key === 'ArrowDown' ? 1 : -1);
                return;
            }
            if (e.key === 'Enter') {
                const opcoes = opcoesNavegaveis(paletaResultados);
                if (opcoes.length === 0) return;
                e.preventDefault();
                const ativa = opcoes.find(opcao => opcao.classList.contains('ativa')) || opcoes[0];
                ativa.click();
            }
        });

        paletaResultados.addEventListener('mousemove', (e) => {
            const opcao = e.target.closest('[role="option"][data-view]');
            if (!opcao || opcao.classList.contains('ativa')) return;
            definirOpcaoAtiva(paletaResultados, opcao);
        });

        const btnAbrirBusca = $('#btnAbrirBusca');
        if (btnAbrirBusca) {
            btnAbrirBusca.addEventListener('click', (e) => {
                e.stopPropagation();
                togglePaleta();
            });
        }
    }

    // ---------- Navegação entre views via paleta ----------
    function initPaletaNavigation() {
        const paleta = $('#paletaComandos');
        const paletaInput = $('#paletaInput');
        const paletaResultados = $('#paletaResultados');
        if (!paleta || !paletaInput || !paletaResultados) return;

        const viewsMap = {
            'início': 'inicio',
            'estudar': 'estudar',
            'simulado': 'simulado',
            'revisões': 'revisoes',
            'banco': 'banco',
            'materiais': 'materiais',
            'flashcards': 'flashcards',
            'admin': 'admin',
            'plano': 'plano',
            'editais': 'editais',
            'raio-x': 'raiox',
            'discursivas': 'discursivas'
        };

        function filtraResultados(termo) {
            termo = (termo || '').toLowerCase().trim();
            if (!termo) {
                definirResultadosPaleta(paletaResultados, '');
                return;
            }
            const itens = [];
            for (const [label, view] of Object.entries(viewsMap)) {
                if (label.includes(termo) || view.includes(termo)) {
                    itens.push('<div role="option" data-view="' + view + '" class="paleta-item">' + label + '</div>');
                }
            }
            definirResultadosPaleta(paletaResultados, itens.join('') || '<div role="option" class="paleta-vazio">Nenhum resultado</div>');
        }

        paletaInput.addEventListener('input', (e) => {
            filtraResultados(e.target.value);
        });

        paletaResultados.addEventListener('click', (e) => {
            const el = e.target.closest('[data-view]');
            if (el) {
                const view = el.dataset.view;
                // Fecha antes de navegar para o foco ir ao título da nova tela,
                // e não ao elemento que abriu a paleta.
                paleta.close();
                paletaInput.value = '';
                paletaResultados.innerHTML = '';
                const evt = new CustomEvent('navigate-view', { detail: { view: view } });
                document.dispatchEvent(evt);
            }
        });
    }

    // ---------- Tema toggle (compat com btnTema existente) ----------
    function initTemaToggle() {
        const btnTema = $('#btnTema');
        if (!btnTema) return;

        btnTema.addEventListener('click', () => {
            document.body.classList.toggle('tema-escuro');
            const escuro = document.body.classList.contains('tema-escuro');
            localStorage.setItem('temaEscuro', escuro ? '1' : '0');
        });
    }

    // ---------- Question search via API ----------
    function initBuscaQuestoes() {
        const paletaInput = $('#paletaInput');
        const paletaResultados = $('#paletaResultados');
        if (!paletaInput || !paletaResultados) return;

        let debounceTO = null;
        paletaInput.addEventListener('input', () => {
            clearTimeout(debounceTO);
            debounceTO = setTimeout(() => {
                const termo = paletaInput.value.trim();
                if (termo.length < 2) {
                    definirResultadosPaleta(paletaResultados, '');
                    return;
                }
                if (window.bancoQuestoes && typeof window.bancoQuestoes.buscarTexto === 'function') {
                    window.bancoQuestoes.buscarTexto(termo).then(function (resultados) {
                        if (!resultados || resultados.length === 0) {
                            definirResultadosPaleta(paletaResultados, '<div role="option" class="paleta-vazio">Nenhum resultado</div>');
                            return;
                        }
                        const html = resultados.slice(0, 5).map(function (q) {
                            const disc = escaparTexto(q.disciplina || '—');
                            const ass = escaparTexto(q.assunto || '—');
                            const enu = escaparTexto((q.enunciado || '').substring(0, 40) + (q.enunciado && q.enunciado.length > 40 ? '...' : ''));
                            return '<div role="option" data-view="banco" class="paleta-item"><strong>' + disc + '</strong> ' + ass + ': ' + enu + '</div>';
                        }).join('');
                        definirResultadosPaleta(paletaResultados, html || '<div role="option" class="paleta-vazio">Nenhum resultado</div>');
                    }).catch(function () {
                        definirResultadosPaleta(paletaResultados, '<div role="option" class="paleta-vazio">Erro na busca</div>');
                    });
                } else {
                    definirResultadosPaleta(paletaResultados, '<div role="option" class="paleta-carregando">Carregando...</div>');
                }
            }, 300);
        });
    }

    // ---------- Tooltips simples ----------
    function initTooltips() {
        const elements = $$('[title]');
        elements.forEach(function (el) {
            el.addEventListener('mouseenter', function () {});
        });
    }

    // ---------- Listen for navigate-view event ----------
    function initNavigateListener() {
        document.addEventListener('navigate-view', function (e) {
            if (e.detail && e.detail.view && typeof window.mostrarView === 'function') {
                window.mostrarView(e.detail.view, { focar: true });
            } else if (e.detail && e.detail.view) {
                // fallback: click the nav item
                const btn = document.querySelector('[data-view="' + e.detail.view + '"]');
                if (btn) btn.click();
            }
        });
    }

    // ---------- Exports ----------
    if (!window.navigationUI) window.navigationUI = {};
    window.navigationUI = {
        init: function () {
            initSidebarCollapse();
            initPaleta();
            initPaletaNavigation();
            initTemaToggle();
            initBuscaQuestoes();
            initTooltips();
            initNavigateListener();
        }
    };

    // Auto-init on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            if (window.navigationUI) {
                window.navigationUI.init();
            }
        });
    } else {
        if (window.navigationUI) {
            window.navigationUI.init();
        }
    }
})();
