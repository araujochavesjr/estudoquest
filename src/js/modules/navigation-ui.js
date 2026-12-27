// navigation-ui.js — Barra lateral recolhível, paleta Ctrl+K e navegação entre views

(function () {
    'use strict';

    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);

    // ---------- Sidebar recolhível persistente ----------
    function initSidebarCollapse() {
        const btnRecolher = $('btnRecolherMenu');
        const sidebar = document.querySelector('.sidebar');
        if (!btnRecolher || !sidebar) return;

        const isCollapsed = localStorage.getItem('sidebarCollapsed') === '1';
        if (isCollapsed) sidebar.classList.add('recolhida');

        btnRecolher.addEventListener('click', () => {
            sidebar.classList.toggle('recolhida');
            localStorage.setItem('sidebarCollapsed', sidebar.classList.contains('recolhida') ? '1' : '0');
        });
    }

    // ---------- Paleta Ctrl+K / Cmd+K ----------
    function initPaleta() {
        const paleta = $('paletaComandos');
        const paletaInput = $('paletaInput');
        const paletaResultados = $('paletaResultados');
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

        const btnAbrirBusca = $('btnAbrirBusca');
        if (btnAbrirBusca) {
            btnAbrirBusca.addEventListener('click', (e) => {
                e.stopPropagation();
                togglePaleta();
            });
        }
    }

    // ---------- Navegação entre views via paleta ----------
    function initPaletaNavigation() {
        const paletaInput = $('paletaInput');
        const paletaResultados = $('paletaResultados');
        if (!paletaInput || !paletaResultados) return;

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
            'raio-x': 'raiox'
        };

        function filtraResultados(termo) {
            termo = (termo || '').toLowerCase().trim();
            if (!termo) {
                paletaResultados.innerHTML = '';
                return;
            }
            const itens = [];
            for (const [label, view] of Object.entries(viewsMap)) {
                if (label.includes(termo) || view.includes(termo)) {
                    itens.push('<div role="option" data-view="' + view + '" class="paleta-item">' + label + '</div>');
                }
            }
            paletaResultados.innerHTML = itens.join('') || '<div role="option" class="paleta-vazio">Nenhum resultado</div>';
        }

        paletaInput.addEventListener('input', (e) => {
            filtraResultados(e.target.value);
        });

        paletaResultados.addEventListener('click', (e) => {
            const el = e.target.closest('[data-view]');
            if (el) {
                const view = el.dataset.view;
                const evt = new CustomEvent('navigate-view', { detail: { view: view } });
                document.dispatchEvent(evt);
                paleta.close();
                paletaInput.value = '';
                paletaResultados.innerHTML = '';
            }
        });
    }

    // ---------- Tema toggle (compat com btnTema existente) ----------
    function initTemaToggle() {
        const btnTema = $('btnTema');
        if (!btnTema) return;

        btnTema.addEventListener('click', () => {
            document.body.classList.toggle('tema-escuro');
            const escuro = document.body.classList.contains('tema-escuro');
            localStorage.setItem('temaEscuro', escuro ? '1' : '0');
        });
    }

    // ---------- Question search via API ----------
    function initBuscaQuestoes() {
        const paletaInput = $('paletaInput');
        const paletaResultados = $('paletaResultados');
        if (!paletaInput || !paletaResultados) return;

        let debounceTO = null;
        paletaInput.addEventListener('input', () => {
            clearTimeout(debounceTO);
            debounceTO = setTimeout(() => {
                const termo = paletaInput.value.trim();
                if (termo.length < 2) {
                    paletaResultados.innerHTML = '';
                    return;
                }
                if (window.bancoQuestoes && typeof window.bancoQuestoes.buscarTexto === 'function') {
                    window.bancoQuestoes.buscarTexto(termo).then(function (resultados) {
                        if (!resultados || resultados.length === 0) {
                            paletaResultados.innerHTML = '<div role="option" class="paleta-vazio">Nenhum resultado</div>';
                            return;
                        }
                        const html = resultados.slice(0, 5).map(function (q) {
                            const disc = q.disciplina || '—';
                            const ass = q.assunto || '—';
                            const enu = (q.enunciado || '').substring(0, 40) + (q.enunciado && q.enunciado.length > 40 ? '...' : '');
                            return '<div role="option" data-view="banco" class="paleta-item"><strong>' + disc + '</strong> ' + ass + ': ' + enu + '</div>';
                        }).join('');
                        paletaResultados.innerHTML = html || '<div role="option" class="paleta-vazio">Nenhum resultado</div>';
                    }).catch(function () {
                        paletaResultados.innerHTML = '<div role="option" class="paleta-vazio">Erro na busca</div>';
                    });
                } else {
                    paletaResultados.innerHTML = '<div role="option" class="paleta-carregando">Carregando...</div>';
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
                window.mostrarView(e.detail.view);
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
