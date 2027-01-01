// Verificações rápidas das funções auxiliares dos módulos de main/.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const atualizacao = require('../main/atualizacao');
const backup = require('../main/backup');
const admin = require('../main/admin');
const importacao = require('../main/importacao');
const estudo = require('../main/estudo');
const validacao = require('../main/validacao');
const seguranca = require('../main/seguranca');
const { pathToFileURL } = require('url');

let verificacoes = 0;

function ok(condicao, mensagem) {
    assert.ok(condicao, mensagem);
    verificacoes++;
}

// Atualização: versões.
ok(atualizacao.compararVersoes('1.2.0', '1.1.9') > 0, 'Versão maior deve vencer.');
ok(atualizacao.compararVersoes('1.0.0', '1.0.0-beta.4') > 0, 'Versão final deve vencer pré-lançamento.');
ok(atualizacao.compararVersoes('v2.0.0', '2.0.0') === 0, 'Prefixo v deve ser ignorado.');
ok(atualizacao.mensagemErroAtualizacao({ code: 'ENOTFOUND' }) === 'Sem conexão com o servidor.', 'Erro de rede deve ter mensagem amigável.');

// Atualização: instalador e latest.yml.
ok(
    atualizacao.normalizarNomeAsset('EstudoQuest Setup 1.0.0.exe') === 'estudoquest.setup.1.0.0.exe',
    'Nome do asset deve ser normalizado.'
);
const assets = [
    { nome: 'EstudoQuest-Setup-2.0.0.exe', url: 'https://exemplo/a.exe' },
    { nome: 'latest.yml', url: 'https://exemplo/latest.yml' }
];
const escolhido = atualizacao.escolherAssetInstalador(assets, 'EstudoQuest Setup 2.0.0.exe');
ok(escolhido && escolhido.nome === 'EstudoQuest-Setup-2.0.0.exe', 'Deve achar o instalador pelo nome equivalente.');
ok(atualizacao.escolherAssetInstalador(assets, 'inexistente.exe') === null, 'Instalador ausente deve retornar null.');

const yml = atualizacao.lerLatestYml([
    'version: 2.0.0',
    'path: EstudoQuest-Setup-2.0.0.exe',
    'sha512: hashBase64==',
    'files:',
    '  - url: EstudoQuest-Setup-2.0.0.exe',
    '    sha512: hashBase64==',
    '    size: 1234'
].join('\n'));
ok(yml.versao === '2.0.0' && yml.nomeArquivo === 'EstudoQuest-Setup-2.0.0.exe', 'Deve ler versão e instalador do latest.yml.');
ok(yml.sha512 === 'hashBase64==' && yml.tamanho === 1234, 'Deve ler hash e tamanho do latest.yml.');
assert.throws(() => atualizacao.lerLatestYml('files: []'), /não informa a versão/);

// Backup: poda mantém os mais recentes.
const pastaBackup = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_backup_'));
for (let i = 1; i <= 9; i++) {
    fs.writeFileSync(path.join(pastaBackup, `usuario-2026-01-0${i}.db`), 'x');
}
backup.podarBackups(pastaBackup, 7);
const restantes = fs.readdirSync(pastaBackup).sort();
ok(restantes.length === 7, 'Deve manter 7 backups.');
ok(restantes[0] === 'usuario-2026-01-03.db', 'Deve apagar os backups mais antigos.');
fs.rmSync(pastaBackup, { recursive: true, force: true });

// Administração: hash de senha.
const hash1 = admin.hashSenhaAdmin('senha123', 'sal');
const hash2 = admin.hashSenhaAdmin('senha123', 'sal');
const hash3 = admin.hashSenhaAdmin('senha123', 'outro');
ok(hash1 === hash2, 'O hash deve ser determinístico com o mesmo sal.');
ok(hash1 !== hash3, 'O hash deve mudar com outro sal.');
ok(hash1.length === 64, 'O hash deve ter 64 caracteres hexadecimais.');

// Importação: divisão de texto em páginas.
const paginas = importacao.dividirTextoEmPaginas('Primeira página.\fSegunda página.');
ok(paginas.length === 2, 'Deve separar páginas por quebra de página.');
ok(paginas[0].numero === 1 && paginas[0].texto === 'Primeira página.', 'A numeração das páginas deve começar em 1.');
const paginaLonga = importacao.dividirTextoEmPaginas('palavra '.repeat(1200));
ok(paginaLonga.length >= 2, 'Texto longo deve ser dividido em partes.');
ok(paginaLonga.every(p => p.texto.length <= 4500), 'Nenhuma página deve passar de 4500 caracteres.');

// Estudo: exportação de erros.
const texto = estudo.formatarExportacaoErros([{
    id: 7,
    disciplina: 'Português',
    assunto: 'Crase',
    banca: 'FGV',
    ano: 2024,
    secao: 'Prova A',
    enunciado: 'Assinale a alternativa correta.',
    alternativas: [{ letra: 'A', texto: 'Correta' }, { letra: 'B', texto: 'Errada' }],
    gabarito: 'A',
    ultima_resposta: 'B',
    erros: 2,
    anotacao: 'Rever regência.'
}]);
ok(texto.includes('LISTA DE ERROS - EstudoQuest'), 'A exportação deve ter cabeçalho.');
ok(texto.includes('[7] Português - Crase'), 'A exportação deve identificar a questão.');
ok(texto.includes('Gabarito: A') && texto.includes('Sua última resposta: B'), 'A exportação deve mostrar gabarito e resposta.');
ok(texto.includes('Anotação: Rever regência.'), 'A exportação deve incluir a anotação.');

// Validação: entradas aceitas e rejeitadas.
ok(validacao.inteiro(4, 'x') === 4, 'Inteiro válido deve passar.');
for (const invalido of ['4', 4.5, NaN, null, undefined]) {
    assert.throws(() => validacao.inteiro(invalido, 'ID inválido.'), /ID inválido\./);
}
ok(validacao.texto('abc', { obrigatorio: true }) === 'abc', 'Texto válido deve passar.');
assert.throws(() => validacao.texto('   ', { mensagem: 'Vazio.', obrigatorio: true }), /Vazio\./);
assert.throws(() => validacao.texto(123, { mensagem: 'Texto inválido.' }), /Texto inválido\./);
ok(validacao.objeto({ a: 1 }).a === 1, 'Objeto válido deve passar.');
for (const invalido of [null, undefined, [], 'x']) {
    assert.throws(() => validacao.objeto(invalido, 'Dados inválidos.'), /Dados inválidos\./);
}
ok(validacao.objetoOpcional(undefined).constructor === Object, 'Ausência de valor deve virar objeto vazio.');
ok(validacao.objetoOpcional(null).constructor === Object, 'Nulo deve virar objeto vazio.');
ok(validacao.objetoOpcional({ a: 1 }).a === 1, 'Objeto válido deve passar em objetoOpcional.');
assert.throws(() => validacao.objetoOpcional([], 'Filtros inválidos.'), /Filtros inválidos\./);
assert.throws(() => validacao.objetoOpcional('x', 'Filtros inválidos.'), /Filtros inválidos\./);
const lista = validacao.listaInteiros([1, '2', 3, 4], { max: 2 });
ok(lista.length === 2 && lista[0] === 1 && lista[1] === 3, 'Lista deve filtrar inteiros e respeitar o limite.');
assert.throws(() => validacao.listaInteiros('x', { mensagem: 'Lista inválida.' }), /Lista inválida\./);
ok(validacao.nomeArquivo('snapshot-1.db', { extensoes: ['.db'] }) === 'snapshot-1.db', 'Nome de arquivo simples deve passar.');
for (const invalido of ['../fora.db', 'pasta/x.db', 'pasta\\x.db', '..', '.', '', ' x.db', 'a.txt', null, 5]) {
    assert.throws(
        () => validacao.nomeArquivo(invalido, { mensagem: 'Snapshot inválido.', extensoes: ['.db'] }),
        /Snapshot inválido\./,
        `Nome deve ser recusado: ${String(invalido)}`
    );
}
ok(true, 'Nome de arquivo com caminho, ".." ou extensão errada deve ser recusado.');

// Backup: arquivo restaurado precisa ter cabeçalho SQLite.
const pastaArquivos = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_arquivo_'));
const dbValido = path.join(pastaArquivos, 'valido.db');
const dbFalso = path.join(pastaArquivos, 'falso.db');
const dbTexto = path.join(pastaArquivos, 'texto.txt');
fs.writeFileSync(dbValido, 'SQLite format 3\0' + 'x'.repeat(100));
fs.writeFileSync(dbFalso, 'nao sou um banco');
fs.writeFileSync(dbTexto, 'SQLite format 3\0');
ok(backup.validarArquivoBackup(dbValido) === path.resolve(dbValido), 'Banco SQLite válido deve passar.');
assert.throws(() => backup.validarArquivoBackup(dbFalso), /não é um banco SQLite válido/);
assert.throws(() => backup.validarArquivoBackup(dbTexto), /Backup inválido\./);
assert.throws(() => backup.validarArquivoBackup(path.join(pastaArquivos, 'ausente.db')), /Backup inválido\./);
assert.throws(() => backup.validarArquivoBackup(pastaArquivos), /Backup inválido\./);
assert.throws(() => backup.validarArquivoBackup(''), /Backup inválido\./);
assert.throws(() => backup.validarArquivoBackup(null), /Backup inválido\./);
ok(true, 'Arquivo falso, extensão errada, pasta e caminho vazio devem ser recusados.');
fs.rmSync(pastaArquivos, { recursive: true, force: true });

// Segurança: origem do renderer e proteção dos canais IPC.
const urlRenderer = pathToFileURL(seguranca.ARQUIVO_RENDERER).href;
ok(seguranca.urlPermitida(urlRenderer), 'URL do renderer deve ser permitida.');
ok(!seguranca.urlPermitida('https://exemplo.com/index.html'), 'URL externa deve ser negada.');
ok(!seguranca.urlPermitida('file:///C:/outro/index.html'), 'Arquivo fora do renderer deve ser negado.');
ok(!seguranca.urlPermitida('javascript:alert(1)'), 'URL javascript deve ser negada.');

(async () => {
    const canais = [];
    const ipcFalso = { handle(canal, ouvinte) { canais.push({ canal, ouvinte }); } };
    seguranca.protegerIpc(ipcFalso);
    let tratado = false;
    ipcFalso.handle('teste', async () => { tratado = true; return 42; });

    const retorno = await canais[0].ouvinte({ senderFrame: { url: urlRenderer } }, 'a');
    ok(retorno === 42 && tratado, 'Handler deve rodar com remetente permitido.');
    await assert.rejects(
        () => canais[0].ouvinte({ senderFrame: { url: 'https://exemplo.com' } }),
        /Origem não autorizada/
    );
    await assert.rejects(() => canais[0].ouvinte({}), /Origem não autorizada/);
    ok(true, 'Handler deve recusar remetente externo e sem origem.');

    // Importação: busca de arquivo por nome sem bloquear e com limites.
    const baseBusca = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_busca_'));
    const pastaA = path.join(baseBusca, 'raizA');
    const pastaB = path.join(baseBusca, 'raizB');
    const pastaFunda = path.join(pastaA, 'um', 'dois', 'tres');
    fs.mkdirSync(pastaFunda, { recursive: true });
    fs.mkdirSync(path.join(pastaA, 'node_modules'), { recursive: true });
    fs.mkdirSync(pastaB, { recursive: true });
    fs.writeFileSync(path.join(pastaFunda, 'Apostila.PDF'), 'x');
    fs.writeFileSync(path.join(pastaA, 'node_modules', 'apostila.pdf'), 'x');
    fs.writeFileSync(path.join(pastaB, 'apostila.pdf'), 'x');

    ok(
        await importacao.procurarArquivoPorNome([pastaB, pastaA], 'apostila.pdf') === path.join(pastaB, 'apostila.pdf'),
        'A busca deve respeitar a ordem das raízes.'
    );
    ok(
        await importacao.procurarArquivoPorNome([pastaA], 'APOSTILA.PDF') === path.join(pastaFunda, 'Apostila.PDF'),
        'A busca deve ignorar maiúsculas, ignorar node_modules e achar em subpastas.'
    );
    ok(
        await importacao.procurarArquivoPorNome([pastaA], 'apostila.pdf', { profundidadeMaxima: 2 }) === null,
        'A busca deve respeitar a profundidade máxima.'
    );
    ok(
        await importacao.procurarArquivoPorNome([pastaA], 'apostila.pdf', { orcamentoMs: -1 }) === null,
        'A busca deve parar quando o tempo acaba.'
    );
    ok(
        await importacao.procurarArquivoPorNome([pastaA], 'inexistente.pdf') === null
        && await importacao.procurarArquivoPorNome([pastaA], '   ') === null,
        'Arquivo ausente ou nome vazio deve retornar null.'
    );
    fs.rmSync(baseBusca, { recursive: true, force: true });

    console.log(`OK: ${verificacoes} verificações de unidade passaram.`);
})().catch(erro => {
    console.error(erro);
    process.exit(1);
});
