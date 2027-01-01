// Importação de provas (CSV/PDF) e materiais de estudo.
const { app, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { lerArquivoCSV } = require('../importador/csv_questoes');
const {
    cadastrarMaterial,
    listarMateriais,
    obterMaterial,
    obterPaginaMaterial,
    buscarNoMaterial,
    extrairQuestoesMaterial,
    mapearDisciplinasMaterial,
    atualizarMaterial,
    excluirMaterial,
    substituirPaginasMaterial,
    sugerirPaginaMaterial
} = require('../database/banco_cliente');

const RAIZ = path.resolve(__dirname, '..');
const executarArquivo = promisify(execFile);
const validacao = require('./validacao');

// Pastas que nunca precisam ser varridas ao procurar um material por nome.
const PASTAS_IGNORADAS = new Set([
    'node_modules', '.git', '.venv', '__pycache__', 'AppData', '$RECYCLE.BIN', 'System Volume Information'
]);
const PROFUNDIDADE_MAXIMA = 10;
const ORCAMENTO_MS = 15000;

// Procura um arquivo pelo nome (sem diferenciar maiúsculas) nas raízes
// informadas, na ordem. Usa leitura assíncrona para não travar a janela.
async function procurarArquivoPorNome(raizes, nomeArquivo, opcoes = {}) {
    const alvo = String(nomeArquivo || '').trim().toLowerCase();
    if (!alvo) return null;

    const profundidadeMaxima = Number.isInteger(opcoes.profundidadeMaxima)
        ? opcoes.profundidadeMaxima
        : PROFUNDIDADE_MAXIMA;
    const orcamentoMs = Number.isFinite(opcoes.orcamentoMs) ? opcoes.orcamentoMs : ORCAMENTO_MS;
    const inicio = Date.now();
    const expirado = () => Date.now() - inicio > orcamentoMs;

    for (const raiz of raizes) {
        let encontrado = null;

        const buscar = async (pasta, nivel) => {
            if (encontrado || expirado() || nivel > profundidadeMaxima) return;

            let itens;
            try { itens = await fs.promises.readdir(pasta, { withFileTypes: true }); }
            catch (erro) { return; }

            for (const item of itens) {
                if (encontrado || expirado()) return;

                const caminhoItem = path.join(pasta, item.name);

                if (item.isDirectory()) {
                    if (PASTAS_IGNORADAS.has(item.name)) continue;
                    await buscar(caminhoItem, nivel + 1);
                } else if (item.isFile() && item.name.toLowerCase() === alvo) {
                    encontrado = caminhoItem;
                    return;
                }
            }
        };

        await buscar(raiz, 0);
        if (encontrado) return encontrado;
    }

    return null;
}

function obterCaminhoPython() {
    const raizVenv = path.join(RAIZ, '.venv');

    if (process.platform === 'win32') {
        const candidato = path.join(raizVenv, 'Scripts', 'python.exe');

        if (fs.existsSync(candidato)) {
            return candidato;
        }

        return 'python';
    }

    const candidatoUnix = path.join(raizVenv, 'bin', 'python');

    if (fs.existsSync(candidatoUnix)) {
        return candidatoUnix;
    }

    const candidatoUnix3 = path.join(raizVenv, 'bin', 'python3');

    if (fs.existsSync(candidatoUnix3)) {
        return candidatoUnix3;
    }

    return 'python3';
}


async function executarImportadorPython(argumentos) {
    const python = obterCaminhoPython();

    const script = path.join(
        RAIZ,
        'importador',
        'servico_importacao.py'
    );

    try {
        const resultado = await executarArquivo(
            python,
            [script, ...argumentos],
            {
                cwd: RAIZ,
                windowsHide: true,
                maxBuffer: 50 * 1024 * 1024,
                encoding: 'utf8',
                env: {
                    ...process.env,
                    PYTHONIOENCODING: 'utf-8'
                }
            }
        );

        return JSON.parse(resultado.stdout);

    } catch (erro) {
        console.error('Erro na importação:', erro);

        if (erro.stdout) {
            try {
                const resposta = JSON.parse(erro.stdout);

                if (resposta.erro) {
                    throw new Error(resposta.erro);
                }
            } catch (erroJSON) {
                if (erroJSON.message !== erro.message) {
                    throw erroJSON;
                }
            }
        }

        throw new Error(
            erro.stderr?.trim() ||
            erro.message ||
            'Não foi possível processar o arquivo.'
        );
    }
}

async function executarServicoMateriais(argumentos) {
    const python = obterCaminhoPython();

    const script = path.join(
        RAIZ,
        'importador',
        'servico_materiais.py'
    );

    try {
        const resultado = await executarArquivo(
            python,
            [script, ...argumentos],
            {
                cwd: RAIZ,
                windowsHide: true,
                maxBuffer: 80 * 1024 * 1024,
                encoding: 'utf8',
                env: {
                    ...process.env,
                    PYTHONIOENCODING: 'utf-8'
                }
            }
        );

        return JSON.parse(resultado.stdout);

    } catch (erro) {
        if (erro.stdout) {
            try {
                const resposta = JSON.parse(erro.stdout);

                if (resposta.erro) {
                    throw new Error(resposta.erro);
                }
            } catch (erroJSON) {
                if (erroJSON.message && erroJSON.message !== erro.message) {
                    throw erroJSON;
                }
            }
        }

        throw new Error(
            erro.stderr?.trim() ||
            erro.message ||
            'Não foi possível processar o material.'
        );
    }
}

function validarCaminhoMaterial(caminho) {
    if (typeof caminho !== 'string' || !caminho.trim()) {
        throw new Error('Selecione um arquivo válido.');
    }

    const resolvido = path.resolve(caminho);
    const extensao = path.extname(resolvido).toLowerCase();

    if (!['.pdf', '.txt', '.md', '.markdown'].includes(extensao)) {
        throw new Error(
            'Formato não suportado. Use PDF, TXT, MD ou Markdown.'
        );
    }

    if (!fs.existsSync(resolvido)) {
        throw new Error('Arquivo não encontrado no computador.');
    }

    return { caminho: resolvido, extensao };
}

function dividirTextoEmPaginas(conteudo) {
    const texto = String(conteudo || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n');

    const partes = texto
        .split('\f')
        .map(parte => parte.trim())
        .filter(Boolean);

    const paginas = [];

    for (const parte of partes.length ? partes : [texto]) {
        let restante = parte;

        while (restante.length > 4500) {
            let corte = restante.lastIndexOf('\n', 4500);

            if (corte < 2000) corte = 4500;

            paginas.push(restante.slice(0, corte).trim());
            restante = restante.slice(corte).trimStart();
        }

        if (restante.trim()) paginas.push(restante.trim());
    }

    return paginas.map((pagina, indice) => ({
        numero: indice + 1,
        texto: pagina
    }));
}

const EXTENSOES_PROVA = ['.pdf', '.txt', '.md', '.markdown', '.docx', '.odt'];

function validarCaminhoPDF(caminhoPDF) {
    if (typeof caminhoPDF !== 'string' || !caminhoPDF.trim()) {
        throw new Error('Arquivo da prova inválido.');
    }

    const resolvido = path.resolve(caminhoPDF);
    const extensao = path.extname(resolvido).toLowerCase();

    if (!EXTENSOES_PROVA.includes(extensao)) {
        throw new Error(
            'Formato não suportado. Use PDF, TXT, MD, DOCX ou ODT.'
        );
    }

    if (!fs.existsSync(resolvido)) {
        throw new Error('Arquivo não encontrado no computador.');
    }

    return resolvido;
}


function registrarIpc() {
    ipcMain.handle('materiais:sugerir-pagina', (event, questaoId) => {
        if (!Number.isInteger(questaoId)) return [];
        return sugerirPaginaMaterial(questaoId);
    });

    ipcMain.handle('importacao:selecionar-pdf', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecionar arquivo da prova',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Provas (PDF, TXT, MD, DOCX, ODT)',
                    extensions: ['pdf', 'txt', 'md', 'markdown', 'docx', 'odt']
                },
                {
                    name: 'Todos os arquivos',
                    extensions: ['*']
                }
            ]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return null;
        }

        return resultado.filePaths[0];
    });

    ipcMain.handle('importacao:selecionar-csv', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecionar arquivo CSV de questões',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Planilha CSV',
                    extensions: ['csv']
                },
                {
                    name: 'Todos os arquivos',
                    extensions: ['*']
                }
            ]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return null;
        }

        return resultado.filePaths[0];
    });

    ipcMain.handle('importacao:processar-csv', async (event, caminhoCSV) => {
        if (
            typeof caminhoCSV !== 'string' ||
            !fs.existsSync(path.resolve(caminhoCSV))
        ) {
            throw new Error('Arquivo CSV inválido.');
        }

        return lerArquivoCSV(caminhoCSV);
    });

    ipcMain.handle('importacao:processar-pdf', async (event, caminhoPDF, paginas) => {
        const caminho = validarCaminhoPDF(caminhoPDF);
        const argumentos = [caminho];

        if (Array.isArray(paginas) && paginas.length > 0) {
            argumentos.push(
                '--paginas',
                paginas.map(numero => String(numero)).join(',')
            );
        }

        return executarImportadorPython(argumentos);
    });

    ipcMain.handle('importacao:processar-gabarito', async (event, caminhoPDF) => {
        if (
            typeof caminhoPDF !== 'string' ||
            path.extname(caminhoPDF).toLowerCase() !== '.pdf' ||
            !fs.existsSync(path.resolve(caminhoPDF))
        ) {
            throw new Error('O gabarito em arquivo separado só pode ser um PDF.');
        }

        return executarImportadorPython([path.resolve(caminhoPDF), '--gabarito']);
    });

    ipcMain.handle('materiais:selecionar-arquivo', async () => {
        const resultado = await dialog.showOpenDialog({
            title: 'Selecionar material de estudo',
            properties: ['openFile'],
            filters: [
                {
                    name: 'Materiais (PDF, TXT, MD)',
                    extensions: ['pdf', 'txt', 'md', 'markdown']
                }
            ]
        });

        if (resultado.canceled || resultado.filePaths.length === 0) {
            return null;
        }

        const caminho = resultado.filePaths[0];

        return {
            caminho,
            nome_arquivo: path.basename(caminho),
            titulo: path.parse(caminho).name
        };
    });

    ipcMain.handle('materiais:importar', async (event, dados) => {
        const { caminho, extensao } = validarCaminhoMaterial(dados?.caminho);
        const nomeArquivo = path.basename(caminho);
        let paginas = [];
        let sumario = [];

        if (extensao === '.pdf') {
            const extraido = await executarServicoMateriais([caminho]);

            if (!Array.isArray(extraido.paginas)) {
                throw new Error('Não foi possível extrair o conteúdo do PDF.');
            }

            paginas = extraido.paginas;
            sumario = Array.isArray(extraido.sumario) ? extraido.sumario : [];
        } else {
            const conteudo = await fs.promises.readFile(caminho, 'utf8');
            paginas = dividirTextoEmPaginas(conteudo);
        }

        if (paginas.length === 0) {
            throw new Error('O material não possui páginas para importar.');
        }

        const titulo = typeof dados?.titulo === 'string' && dados.titulo.trim()
            ? dados.titulo.trim()
            : path.parse(nomeArquivo).name;

        return cadastrarMaterial({
            titulo,
            tipo: dados?.tipo,
            disciplina: dados?.disciplina,
            nome_arquivo: nomeArquivo,
            caminho,
            paginas,
            sumario
        });
    });

    ipcMain.handle('materiais:reprocessar', async (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('Material inválido.');
        }

        const material = await obterMaterial(id);

        if (!material.caminho) {
            throw new Error(
                'O arquivo original deste material não está mais registrado.'
            );
        }

        const { caminho, extensao } = validarCaminhoMaterial(material.caminho);
        let paginas = [];
        let sumario = [];

        if (extensao === '.pdf') {
            const extraido = await executarServicoMateriais([caminho]);

            if (!Array.isArray(extraido.paginas)) {
                throw new Error('Não foi possível extrair o conteúdo do PDF.');
            }

            paginas = extraido.paginas;
            sumario = Array.isArray(extraido.sumario) ? extraido.sumario : [];
        } else {
            const conteudo = await fs.promises.readFile(caminho, 'utf8');
            paginas = dividirTextoEmPaginas(conteudo);
        }

        if (paginas.length === 0) {
            throw new Error('O material não possui páginas para importar.');
        }

        return substituirPaginasMaterial(id, paginas, sumario);
    });

    ipcMain.handle('materiais:listar', () => {
        return listarMateriais();
    });

    ipcMain.handle('materiais:obter', (event, id) => {
        return obterMaterial(validacao.inteiro(id, 'Material inválido.'));
    });

    ipcMain.handle('materiais:pagina', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id) || !Number.isInteger(dados.numero)) {
            throw new Error('Página inválida.');
        }

        return obterPaginaMaterial(dados.id, dados.numero);
    });

    ipcMain.handle('materiais:buscar', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id)) {
            throw new Error('Material inválido.');
        }

        return buscarNoMaterial(dados.id, dados.termo);
    });

    ipcMain.handle('materiais:extrair-questoes', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('Material inválido.');
        }

        return extrairQuestoesMaterial(id);
    });

    ipcMain.handle('materiais:mapear-disciplinas', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id)) {
            throw new Error('Material inválido.');
        }

        return mapearDisciplinasMaterial(dados.id, dados.disciplinas);
    });

    ipcMain.handle('materiais:atualizar', (event, dados) => {
        if (!dados || !Number.isInteger(dados.id)) {
            throw new Error('Material inválido.');
        }

        return atualizarMaterial(dados.id, dados);
    });

    ipcMain.handle('materiais:localizar-por-nome', async (event, nomeArquivo) => {
        if (typeof nomeArquivo !== 'string' || !nomeArquivo.trim()) return null;

        const casa = app.getPath('home');
        const raizes = [
            path.join(casa, 'Downloads'),
            path.join(casa, 'Documents'),
            path.join(casa, 'Desktop'),
            path.join(casa, 'OneDrive'),
            path.join(casa, 'Dropbox'),
            'C:\\BancoQuestoes'
        ];

        return procurarArquivoPorNome(raizes, nomeArquivo);
    });

    ipcMain.handle('materiais:excluir', (event, id) => {
        if (!Number.isInteger(id)) {
            throw new Error('Material inválido.');
        }

        return excluirMaterial(id);
    });

}

module.exports = {
    dividirTextoEmPaginas,
    procurarArquivoPorNome,
    registrarIpc
};
