/**
 * Extrai questões do repositório GabrielRF/QuestoesDeConcursoBot.
 *
 * Fonte: https://github.com/GabrielRF/QuestoesDeConcursoBot
 * Licença do repositório: GPL-3.0.
 *
 * As questões ficam em questoes/<Banca>/<Ano e Concurso>/<Matéria>.yml.
 * Cada questão tem `enunciado`, `alternativas` (a primeira é a correta),
 * `cargo` (opcional), `explicacao` (opcional) e `imagem` (opcional).
 *
 * Regras:
 *  - Questões com `imagem` são ignoradas.
 *  - Questão sem alternativas é ignorada.
 *  - 4 ou 5 alternativas viram `multipla_escolha`; as alternativas são
 *    embaralhadas de forma determinística (semente pelo caminho e índice)
 *    e o gabarito passa a ser a letra da alternativa correta.
 *  - 2 alternativas (Certo/Errado) viram `certo_errado`, com gabarito
 *    "Certo" ou "Errado" e sem alternativas.
 *
 * Uso:
 *    node extrair_qdcbot.js
 *    node extrair_qdcbot.js --saida pasta
 *
 * Gera dois CSVs no formato aceito pelo botão "Importar CSV" do EstudoQuest:
 *    qdcbot_certo_errado.csv
 *    qdcbot_multipla_escolha.csv
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const yaml = require('js-yaml');

const URL_REPO = 'https://codeload.github.com/GabrielRF/QuestoesDeConcursoBot/tar.gz/refs/heads/main';
const SAIDA_PADRAO = path.join('_coleta', 'qdcbot_csv');

const CABECALHO = [
    'enunciado', 'a', 'b', 'c', 'd', 'e', 'gabarito', 'tipo',
    'disciplina', 'assunto', 'banca', 'ano', 'secao', 'numero_original',
    'numero'
];

function normalizar(texto) {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function slug(texto) {
    return normalizar(texto)
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

function hashTexto(texto) {
    let h = 2166136261;
    for (let i = 0; i < texto.length; i++) {
        h ^= texto.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function gerarAleatorio(semente) {
    let a = semente >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function embaralhar(lista, semente) {
    const copia = lista.slice();
    const aleatorio = gerarAleatorio(semente);
    for (let i = copia.length - 1; i > 0; i--) {
        const j = Math.floor(aleatorio() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
}

// Pastas da FGV sem ano; ano da 1ª fase conforme calendário oficial da OAB.
const ANO_EXAME_ORDEM = { 40: 2024, 41: 2024, 42: 2024 };

function anoDaProva(prova) {
    const anoTexto = (prova.match(/\b(19|20)\d{2}\b/) || [''])[0];
    if (anoTexto) return Number(anoTexto);
    const exame = prova.match(/(\d+)\s*[ºo°]?\s*Exame de Ordem/i);
    if (exame && ANO_EXAME_ORDEM[Number(exame[1])]) return ANO_EXAME_ORDEM[Number(exame[1])];
    return '';
}

function limparEnunciado(texto) {
    let t = String(texto ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    t = t.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n');
    t = t.replace(/\n{3,}/g, '\n\n');
    return t.trim();
}

function limparAlternativa(texto) {
    return String(texto ?? '').replace(/\s+/g, ' ').trim();
}

function escaparCampo(valor) {
    const texto = String(valor ?? '');
    if (/[",\r\n]/.test(texto)) return '"' + texto.replace(/"/g, '""') + '"';
    return texto;
}

function escreverCSV(caminho, questoes) {
    const linhas = [CABECALHO.join(',')];
    questoes.forEach((q, indice) => {
        const linha = {
            ...q,
            numero: indice + 1
        };
        linhas.push(CABECALHO.map(coluna => escaparCampo(linha[coluna])).join(','));
    });
    fs.writeFileSync(caminho, '\uFEFF' + linhas.join('\r\n') + '\r\n', 'utf8');
}

function baixarERepositorio() {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qdcbot-'));
    const tar = path.join(temp, 'repo.tar.gz');
    console.log('Baixando', URL_REPO);
    execFileSync('curl', ['-sSL', '-o', tar, URL_REPO], { stdio: 'inherit' });
    // Git Bash no Windows: usar caminho relativo e cwd para o tar não ler "C:" como host.
    execFileSync('tar', ['-xzf', 'repo.tar.gz'], { cwd: temp, stdio: 'inherit' });
    const extraido = fs.readdirSync(temp).find(nome => fs.statSync(path.join(temp, nome)).isDirectory());
    if (!extraido) throw new Error('Não foi possível extrair o repositório.');
    return { temp, questoesDir: path.join(temp, extraido, 'questoes') };
}

function listarYaml(dir) {
    const arquivos = [];
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
        const caminho = path.join(dir, entrada.name);
        if (entrada.isDirectory()) {
            if (entrada.name === 'imagens') continue;
            arquivos.push(...listarYaml(caminho));
        } else if (/\.ya?ml$/.test(entrada.name)) {
            arquivos.push(caminho);
        }
    }
    return arquivos.sort();
}

function main() {
    const args = process.argv.slice(2);
    const indiceSaida = args.indexOf('--saida');
    const saida = indiceSaida >= 0 && args[indiceSaida + 1] ? args[indiceSaida + 1] : SAIDA_PADRAO;

    const { temp, questoesDir } = baixarERepositorio();
    const arquivos = listarYaml(questoesDir);

    const porTipo = {
        certo_errado: [],
        multipla_escolha: []
    };
    const ignoradas = {
        com_imagem: 0,
        sem_alternativas: 0,
        alternativas_fora_do_padrao: 0,
        enunciado_vazio: 0,
        alternativa_vazia: 0,
        duplicada: 0,
        conflito_gabarito: 0
    };
    const duplicadas = new Map();
    const totalLidas = { total: 0 };

    for (const arquivo of arquivos) {
        const rel = path.relative(questoesDir, arquivo).split(path.sep);
        if (rel.length < 3) continue;
        const banca = rel[0];
        const prova = rel[1];
        const arquivoMateria = rel[rel.length - 1];
        const ano = anoDaProva(prova);

        let dado;
        try {
            dado = yaml.load(fs.readFileSync(arquivo, 'utf8'));
        } catch (erro) {
            console.warn('Falha ao ler', rel.join('/'), '-', erro.message.split('\n')[0]);
            continue;
        }
        if (!dado || !Array.isArray(dado.questoes)) continue;

        const materia = String(dado.materia || arquivoMateria.replace(/\.ya?ml$/, '')).trim();
        const questoes = dado.questoes;

        questoes.forEach((q, indice) => {
            totalLidas.total++;
            if (!q) return;
            if (q.imagem) {
                ignoradas.com_imagem++;
                return;
            }
            if (!Array.isArray(q.alternativas) || q.alternativas.length === 0) {
                ignoradas.sem_alternativas++;
                return;
            }
            const enunciado = limparEnunciado(q.enunciado);
            if (!enunciado) {
                ignoradas.enunciado_vazio++;
                return;
            }
            const alternativas = q.alternativas.map(limparAlternativa);
            if (alternativas.some(a => !a)) {
                ignoradas.alternativa_vazia++;
                return;
            }

            const identificador = [
                slug(banca), slug(prova), slug(arquivoMateria.replace(/\.ya?ml$/, '')),
                String(indice + 1).padStart(3, '0')
            ].join('-');

            const base = {
                disciplina: materia,
                assunto: '',
                banca,
                ano,
                secao: `QuestoesDeConcursoBot — ${banca} — ${prova} — ${materia}`,
                numero_original: identificador
            };

            let questao;
            if (alternativas.length === 2
                && alternativas.map(normalizar).sort().join('|') === 'certo|errado') {
                const correta = normalizar(alternativas[0]) === 'certo' ? 'Certo' : 'Errado';
                questao = {
                    ...base,
                    enunciado,
                    a: '', b: '', c: '', d: '', e: '',
                    gabarito: correta,
                    tipo: 'certo_errado'
                };
            } else if (alternativas.length === 4 || alternativas.length === 5) {
                const letras = alternativas.length === 4 ? ['A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D', 'E'];
                const semente = hashTexto(identificador);
                const indices = embaralhar(alternativas.map((_, i) => i), semente);
                const indiceCorreto = indices.indexOf(0);
                const mapa = {};
                letras.forEach((letra, i) => {
                    mapa[letra.toLowerCase()] = alternativas[indices[i]];
                });
                questao = {
                    ...base,
                    enunciado,
                    ...mapa,
                    gabarito: letras[indiceCorreto],
                    tipo: 'multipla_escolha'
                };
            } else {
                ignoradas.alternativas_fora_do_padrao++;
                return;
            }

            const alternativasOrdenadas = ['a', 'b', 'c', 'd', 'e']
                .map(letra => questao[letra])
                .filter(Boolean)
                .map(normalizar)
                .sort()
                .join('|');
            const chave = questao.tipo + '|' + normalizar(questao.enunciado) + '|' + alternativasOrdenadas;
            if (duplicadas.has(chave)) {
                ignoradas.duplicada++;
                const anterior = duplicadas.get(chave);
                if (anterior.gabarito !== questao.gabarito) ignoradas.conflito_gabarito++;
                return;
            }
            duplicadas.set(chave, questao);
            porTipo[questao.tipo].push(questao);
        });
    }

    fs.rmSync(temp, { recursive: true, force: true });
    fs.mkdirSync(saida, { recursive: true });

    const chavesOrdenacao = ['banca', 'ano', 'secao', 'disciplina', 'numero_original'];
    const arquivosSaida = {
        certo_errado: 'qdcbot_certo_errado.csv',
        multipla_escolha: 'qdcbot_multipla_escolha.csv'
    };

    for (const tipo of ['certo_errado', 'multipla_escolha']) {
        const questoes = porTipo[tipo];
        questoes.sort((x, y) => {
            for (const chave of chavesOrdenacao) {
                const a = String(x[chave] ?? '');
                const b = String(y[chave] ?? '');
                if (a !== b) return a.localeCompare(b, 'pt-BR');
            }
            return 0;
        });
        const caminho = path.join(saida, arquivosSaida[tipo]);
        escreverCSV(caminho, questoes);
        console.log(`${arquivosSaida[tipo]}: ${questoes.length} questões`);
    }

    console.log();
    console.log('Arquivos lidos:', arquivos.length);
    console.log('Questões lidas:', totalLidas.total);
    console.log('Ignoradas:', JSON.stringify(ignoradas));
    console.log('CSVs em:', path.resolve(saida));
}

main();
