// Build do renderer (HTML, CSS e JS) com Vite.
// O processo principal continua em CommonJS e nao passa pelo Vite.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const RENDERER = path.join(RAIZ, 'src');
const NOME_BUNDLE = 'assets/renderer.js';

// Os scripts do renderer sao classicos e compartilham o escopo global entre
// arquivos (funcoes declaradas em core.js sao usadas pelos outros modulos).
// Por isso o Vite nao pode trata-los como modulos ES: o plugin le as tags
// <script src="js/..."> na ordem do HTML e emite um unico script classico.
function scriptsClassicos() {
    let scripts = [];

    return {
        name: 'estudoquest-scripts-classicos',
        enforce: 'pre',

        transformIndexHtml: {
            order: 'pre',
            handler(html) {
                const padrao = /[ \t]*<script\s+src="(js\/[^"]+)"\s*><\/script>[ \t]*\r?\n?/g;
                scripts = [];

                const semScripts = html.replace(padrao, (linha, src) => {
                    scripts.push(src);
                    return '';
                });

                if (scripts.length === 0) return html;

                return semScripts.replace(
                    /<\/body>/i,
                    `    <script src="${NOME_BUNDLE}"></script>\r\n</body>`
                );
            }
        },

        generateBundle() {
            if (scripts.length === 0) return;

            const partes = scripts.map((src) => {
                const arquivo = path.join(RENDERER, src);
                return `/* ---- ${src} ---- */\r\n${fs.readFileSync(arquivo, 'utf8')}`;
            });

            this.emitFile({
                type: 'asset',
                fileName: NOME_BUNDLE,
                source: partes.join('\r\n;\r\n')
            });
        }
    };
}

export default defineConfig({
    root: RENDERER,
    base: './',
    publicDir: false,
    plugins: [scriptsClassicos()],
    build: {
        outDir: path.join(RAIZ, 'dist-renderer'),
        emptyOutDir: true,
        target: 'chrome130'
    }
});
