
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bancoQuestoes', {
    listar: () => ipcRenderer.invoke('questoes:listar'),
    listarLeves: () => ipcRenderer.invoke('questoes:listar-leves'),
    listarBanco: (filtros) => ipcRenderer.invoke('questoes:listar-banco', filtros),
    idsBanco: (filtros) => ipcRenderer.invoke('questoes:ids-banco', filtros),
    filtrosBanco: () => ipcRenderer.invoke('questoes:filtros-banco'),
    listarDiscursivas: (filtros) => ipcRenderer.invoke('questoes:listar-discursivas', filtros),
    questoesPorIds: (ids) => ipcRenderer.invoke('questoes:por-ids', ids),

    cadastrar: (dados) =>
        ipcRenderer.invoke('questoes:cadastrar', dados),

    atualizar: (dados) =>
        ipcRenderer.invoke('questoes:atualizar', dados),

    excluir: (id) =>
        ipcRenderer.invoke('questoes:excluir', id),

    responder: (dados) =>
        ipcRenderer.invoke('questoes:responder', dados),

    estatisticas: () =>
        ipcRenderer.invoke('estatisticas:obter'),

    exportarBanco: () =>
        ipcRenderer.invoke('banco:exportar'),

    criarSnapshot: () =>
        ipcRenderer.invoke('banco:criar-snapshot'),
    listarSnapshots: () =>
        ipcRenderer.invoke('banco:listar-snapshots'),

    sincronizarGoogleDrive: () =>
        ipcRenderer.invoke('backup:sincronizar-google-drive'),
    restaurarSnapshot: (nome) =>
        ipcRenderer.invoke('banco:restaurar-snapshot', nome),

    importarBanco: () =>
        ipcRenderer.invoke('banco:importar'),

    tempoMedioBanca: (banca) =>
        ipcRenderer.invoke('estatisticas:tempo-medio-banca', banca),

    normalizarDisciplinas: () =>
        ipcRenderer.invoke('admin:normalizar-disciplinas'),

    buscarTexto: (termo) =>
        ipcRenderer.invoke('banco:buscar-texto', termo),

    buscaSemantica: (consulta) =>
        ipcRenderer.invoke('banco:busca-semantica', consulta),

    maisParecidas: (id) =>
        ipcRenderer.invoke('banco:mais-parecidas', id),

    exportarSelecionadas: (ids) =>
        ipcRenderer.invoke('banco:exportar-selecionadas', ids),

    salvarTexto: (nome, conteudo) =>
        ipcRenderer.invoke('arquivo:salvar-texto', nome, conteudo),

    tempoEstudo: () =>
        ipcRenderer.invoke('estatisticas:tempo-estudo'),

    errosPorTipo: () =>
        ipcRenderer.invoke('estatisticas:erros-por-tipo'),

    dificuldadeQuestoes: () =>
        ipcRenderer.invoke('estatisticas:dificuldade'),

    atualizarTags: (id, tags) =>
        ipcRenderer.invoke('banco:atualizar-tags', id, tags),

    avaliarDificuldade: (id, nivel) =>
        ipcRenderer.invoke('banco:avaliar-dificuldade', id, nivel),

    favoritar: (id) =>
        ipcRenderer.invoke('questoes:favoritar', id),

    atividadeDiaria: () =>
        ipcRenderer.invoke('estatisticas:atividade'),

    classificarErro: (questaoId, tipoErro) =>
        ipcRenderer.invoke('estudo:classificar-erro', questaoId, tipoErro),

    exportarPDF: (html) =>
        ipcRenderer.invoke('simulado:exportar-pdf', html),

    selecionarPDF: () =>
        ipcRenderer.invoke('importacao:selecionar-pdf'),

    selecionarCSV: () =>
        ipcRenderer.invoke('importacao:selecionar-csv'),

    processarPDF: (caminhoPDF, paginas) =>
        ipcRenderer.invoke('importacao:processar-pdf', caminhoPDF, paginas),

    processarCSV: (caminhoCSV) =>
        ipcRenderer.invoke('importacao:processar-csv', caminhoCSV),

    processarGabaritoPDF: (caminhoPDF) =>
        ipcRenderer.invoke('importacao:processar-gabarito', caminhoPDF),

    importarQuestoes: (questoes) =>
        ipcRenderer.invoke('questoes:importar-lote', questoes),

    importarProvaCompleta: (dados) =>
        ipcRenderer.invoke('provas:importar-completa', dados),

    painelEstudo: () =>
        ipcRenderer.invoke('estudo:painel'),

    filtrosEstudo: () =>
        ipcRenderer.invoke('estudo:filtros'),

    contarQuestoesEstudo: (filtros) =>
        ipcRenderer.invoke('estudo:contar', filtros),

    iniciarSessao: (dados) =>
        ipcRenderer.invoke('estudo:iniciar', dados),

    responderSessao: (dados) =>
        ipcRenderer.invoke('estudo:responder', dados),

    finalizarSessao: (dados) =>
        ipcRenderer.invoke('estudo:finalizar', dados),

    revisarSessao: (sessaoId) =>
        ipcRenderer.invoke('estudo:revisar-sessao', sessaoId),

    listarRevisoes: (opcoes) =>
        ipcRenderer.invoke('estudo:revisoes', opcoes),

    selecionarArquivoMaterial: () =>
        ipcRenderer.invoke('materiais:selecionar-arquivo'),

    importarMaterial: (dados) =>
        ipcRenderer.invoke('materiais:importar', dados),

    reprocessarMaterial: (id) =>
        ipcRenderer.invoke('materiais:reprocessar', id),

    listarMateriais: () =>
        ipcRenderer.invoke('materiais:listar'),

    obterMaterial: (id) =>
        ipcRenderer.invoke('materiais:obter', id),

    obterPaginaMaterial: (dados) =>
        ipcRenderer.invoke('materiais:pagina', dados),

    buscarNoMaterial: (dados) =>
        ipcRenderer.invoke('materiais:buscar', dados),

    extrairQuestoesMaterial: (id) =>
        ipcRenderer.invoke('materiais:extrair-questoes', id),

    mapearDisciplinasMaterial: (dados) =>
        ipcRenderer.invoke('materiais:mapear-disciplinas', dados),

    atualizarMaterial: (dados) =>
        ipcRenderer.invoke('materiais:atualizar', dados),

    localizarPorNomeMaterial: (nome) =>
        ipcRenderer.invoke('materiais:localizar-por-nome', nome),

    excluirMaterial: (id) =>
        ipcRenderer.invoke('materiais:excluir', id),

    abrirArquivo: (caminho) =>
        ipcRenderer.invoke('arquivo:abrir', caminho),

    salvarAnotacao: (dados) =>
        ipcRenderer.invoke('questoes:salvar-anotacao', dados),

    exportarErros: () =>
        ipcRenderer.invoke('estudo:exportar-erros'),

    diarioErros: () =>
        ipcRenderer.invoke('estudo:diario-erros'),

    statusSenhaAdmin: () =>
        ipcRenderer.invoke('admin:senha-status'),

    definirSenhaAdmin: (senha) =>
        ipcRenderer.invoke('admin:definir-senha', senha),

    verificarSenhaAdmin: (senha) =>
        ipcRenderer.invoke('admin:verificar-senha', senha),

    listarBackups: () =>
        ipcRenderer.invoke('backup:listar'),

    restaurarBackup: (caminho) =>
        ipcRenderer.invoke('backup:restaurar', caminho),
    restaurarBackupArquivo: () =>
        ipcRenderer.invoke('backup:restaurar-arquivo'),

    auditarBanco: () =>
        ipcRenderer.invoke('admin:auditar-banco'),
    repararBanco: () =>
        ipcRenderer.invoke('admin:reparar-banco'),
    deduplicarQuestoes: () =>
        ipcRenderer.invoke('admin:deduplicar'),

    revisoesFlashcards: () =>
        ipcRenderer.invoke('flashcards:revisoes'),
    responderFlashcard: (dados) =>
        ipcRenderer.invoke('flashcards:responder', dados),

    listarCadernos: () =>
        ipcRenderer.invoke('cadernos:listar'),
    criarCaderno: (nome) =>
        ipcRenderer.invoke('cadernos:criar', nome),
    excluirCaderno: (id) =>
        ipcRenderer.invoke('cadernos:excluir', id),
    renomearCaderno: (dados) =>
        ipcRenderer.invoke('cadernos:renomear', dados),
    removerQuestaoCaderno: (dados) =>
        ipcRenderer.invoke('cadernos:remover', dados),
    adicionarAoCaderno: (dados) =>
        ipcRenderer.invoke('cadernos:adicionar', dados),
    questoesDoCaderno: (id) =>
        ipcRenderer.invoke('cadernos:questoes', id),
    detalhesCaderno: (id) =>
        ipcRenderer.invoke('cadernos:detalhes', id),

    relatorioSemanal: () =>
        ipcRenderer.invoke('relatorio:semanal'),
    historicoSimulados: () =>
        ipcRenderer.invoke('simulados:historico'),
    provasSimulado: () =>
        ipcRenderer.invoke('simulados:provas'),
    obterPlanoEstudo: () =>
        ipcRenderer.invoke('plano:obter'),
    salvarPlanoEstudo: (dados) =>
        ipcRenderer.invoke('plano:salvar', dados),
    obterRaioX: (filtros) =>
        ipcRenderer.invoke('raiox:obter', filtros),
    avaliarRevisao: (dados) =>
        ipcRenderer.invoke('revisoes:avaliar', dados),
    listarFlashcardsUsuario: () =>
        ipcRenderer.invoke('flashcards:usuario-listar'),
    salvarFlashcardUsuario: (dados) =>
        ipcRenderer.invoke('flashcards:usuario-salvar', dados),
    excluirFlashcardUsuario: (id) =>
        ipcRenderer.invoke('flashcards:usuario-excluir', id),

    filaQualidade: () =>
        ipcRenderer.invoke('admin:qualidade'),
    infoApp: () =>
        ipcRenderer.invoke('app:info'),
    verificarAtualizacao: () =>
        ipcRenderer.invoke('app:verificar-atualizacao'),
    baixarAtualizacao: () =>
        ipcRenderer.invoke('app:baixar-atualizacao'),
    instalarAtualizacao: () =>
        ipcRenderer.invoke('app:instalar-atualizacao'),
    onProgressoAtualizacao: (callback) => {
        ipcRenderer.on('atualizacao:progresso', (_evento, dados) => callback(dados));
    },
    abrirLinkExterno: (url) =>
        ipcRenderer.invoke('arquivo:abrir-externo', url),

    sugerirPaginaMaterial: (questaoId) =>
        ipcRenderer.invoke('materiais:sugerir-pagina', questaoId),

    listarEditais: () =>
        ipcRenderer.invoke('editais:listar'),
    atualizarEditais: () =>
        ipcRenderer.invoke('editais:atualizar'),
    detalhesEdital: (slug) =>
        ipcRenderer.invoke('editais:detalhes', slug),
    verticalizadoEdital: (slug) =>
        ipcRenderer.invoke('editais:verticalizado', slug),
    extrairVerticalizadoEdital: (slug) =>
        ipcRenderer.invoke('editais:extrair-verticalizado', slug),
    importarVerticalizadoTexto: (slug, texto) =>
        ipcRenderer.invoke('editais:importar-texto', slug, texto),
    marcarTopicoEdital: (dados) =>
        ipcRenderer.invoke('editais:marcar-topico', dados),
    adicionarTopicoEdital: (dados) =>
        ipcRenderer.invoke('editais:adicionar-topico', dados),
    excluirTopicoEdital: (id) =>
        ipcRenderer.invoke('editais:excluir-topico', id),
    limparVerticalizadoEdital: (slug) =>
        ipcRenderer.invoke('editais:limpar-verticalizado', slug)
});

