
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const SCHEMA_VERSION = '7';
const editais = require('./editais');

let db;

// ======================================================
// INICIALIZAÇÃO DO BANCO DE DADOS
// ======================================================

const VARIANTE_DISCIPLINA = {
    'portugues': 'Língua Portuguesa',
    'lingua portuguesa': 'Língua Portuguesa',
    'portugues e literatura': 'Língua Portuguesa',
    'leitura e producao de textos': 'Língua Portuguesa',
    'matematica': 'Matemática e Raciocínio Lógico',
    'mat': 'Matemática e Raciocínio Lógico',
    'raciocinio logico': 'Matemática e Raciocínio Lógico',
    'rl': 'Matemática e Raciocínio Lógico',
    'raciocinio logico, matematica e estatistica': 'Matemática e Raciocínio Lógico',
    'conhecimentos gerais': 'Conhecimentos Gerais',
    'conh gerais': 'Conhecimentos Gerais',
    'direito constitucional': 'Direito Constitucional',
    'dir constitucional': 'Direito Constitucional',
    'direito civil e processual civil': 'Direito Civil',
    'direito trabalhista': 'Direito do Trabalho e Processual do Trabalho',
    'direito processual do trabalho': 'Direito do Trabalho e Processual do Trabalho',
    'informatica': 'Tecnologia da Informação',
    'informatica basica': 'Tecnologia da Informação',
    'ti': 'Tecnologia da Informação',
    'tecnologia da informacao e informatica': 'Tecnologia da Informação',
    'tecnologia da informacao (ti)': 'Tecnologia da Informação',
    'banco de dados': 'Tecnologia da Informação',
    'ciencia de dados': 'Tecnologia da Informação',
    'engenharia de software': 'Tecnologia da Informação',
    'seguranca da informacao': 'Tecnologia da Informação',
    'saude': 'Saúde Pública e Enfermagem',
    'saude publica': 'Saúde Pública e Enfermagem',
    'contabilidade, economia e afo': 'Contabilidade',
    'administracao publica': 'Administração Geral e Pública',
    'ingles': 'Língua Estrangeira (Inglês/Espanhol)',
    'etica, cidadania e sociedade': 'Ética no Serviço Público',
    'linguagens, codigos e suas tecnologias': 'Linguagens, Códigos e suas Tecnologias'
};

function normalizarDisciplina(nome) {
    if (typeof nome !== 'string') return nome;

    const limpo = nome.trim().replace(/\s+/g, ' ');

    if (!limpo) return limpo;

    const chave = limpo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    if (VARIANTE_DISCIPLINA[chave]) {
        return VARIANTE_DISCIPLINA[chave];
    }

    return limpo;
}

const ARQUIVO_ACERVO = 'acervo.db';
const ARQUIVO_USUARIO = 'usuario.db';
const ARQUIVO_LEGADO = 'questoes.db';

// Tabelas de conteúdo (acervo.db).
const TABELAS_ACERVO = [
    'provas', 'questoes', 'alternativas', 'textos_base', 'questoes_textos_base',
    'questoes_discursivas', 'arquivos_prova', 'materiais', 'material_paginas',
    'editais', 'editais_meta', 'editais_previstos', 'edital_topicos'
];

// Tabelas do usuário (usuario.db).
const TABELAS_USUARIO = [
    'tentativas', 'sessoes', 'sessoes_questoes', 'revisoes', 'anotacoes',
    'favoritos', 'cadernos', 'caderno_questoes', 'flashcards_revisao',
    'plano_config', 'plano_disciplinas', 'flashcards_usuario'
];

// {{U}} vira o prefixo do esquema: "usuario." quando o banco está anexado
// ao acervo, ou vazio quando o arquivo é criado sozinho (backup/migração).
const SQL_TABELAS_USUARIO = `
    CREATE TABLE IF NOT EXISTS {{U}}tentativas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        questao_id INTEGER NOT NULL,
        resposta TEXT NOT NULL,
        correta INTEGER NOT NULL,
        respondida_em TEXT DEFAULT CURRENT_TIMESTAMP,
        tipo_erro TEXT
    );

    CREATE TABLE IF NOT EXISTS {{U}}sessoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tipo TEXT NOT NULL DEFAULT 'estudo',
        configuracao TEXT,
        total_questoes INTEGER NOT NULL DEFAULT 0,
        duracao_segundos INTEGER,
        iniciada_em TEXT DEFAULT CURRENT_TIMESTAMP,
        finalizada_em TEXT
    );

    CREATE TABLE IF NOT EXISTS {{U}}sessoes_questoes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sessao_id INTEGER NOT NULL,
        questao_id INTEGER NOT NULL,
        resposta TEXT,
        correta INTEGER,
        respondida_em TEXT DEFAULT CURRENT_TIMESTAMP,
        tempo_segundos INTEGER,
        UNIQUE (sessao_id, questao_id),
        FOREIGN KEY (sessao_id)
            REFERENCES sessoes(id)
            ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS {{U}}revisoes (
        questao_id INTEGER PRIMARY KEY,
        proxima_revisao TEXT NOT NULL,
        intervalo_dias INTEGER NOT NULL DEFAULT 1,
        acertos_seguidos INTEGER NOT NULL DEFAULT 0,
        total_revisoes INTEGER NOT NULL DEFAULT 0,
        ultima_revisao TEXT,
        facilidade REAL NOT NULL DEFAULT 2.5
    );

    CREATE TABLE IF NOT EXISTS {{U}}anotacoes (
        questao_id INTEGER PRIMARY KEY,
        texto TEXT NOT NULL,
        atualizada_em TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS {{U}}cadernos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        automatico INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS {{U}}favoritos (
        questao_id INTEGER PRIMARY KEY,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS {{U}}caderno_questoes (
        caderno_id INTEGER NOT NULL,
        questao_id INTEGER NOT NULL,
        PRIMARY KEY (caderno_id, questao_id),
        FOREIGN KEY (caderno_id) REFERENCES cadernos(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS {{U}}flashcards_revisao (
        flashcard_id TEXT PRIMARY KEY,
        proxima_revisao TEXT NOT NULL,
        intervalo_dias INTEGER NOT NULL DEFAULT 1,
        acertos_seguidos INTEGER NOT NULL DEFAULT 0,
        total_revisoes INTEGER NOT NULL DEFAULT 0,
        ultima_revisao TEXT
    );

    CREATE TABLE IF NOT EXISTS {{U}}plano_config (
        chave TEXT PRIMARY KEY,
        valor TEXT
    );

    CREATE TABLE IF NOT EXISTS {{U}}plano_disciplinas (
        disciplina TEXT PRIMARY KEY,
        peso INTEGER NOT NULL DEFAULT 1,
        atualizado_em TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS {{U}}flashcards_usuario (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        area TEXT,
        topico TEXT,
        frente TEXT NOT NULL,
        verso TEXT NOT NULL,
        cloze INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
`;

const SQL_INDICES_USUARIO = `
    CREATE INDEX IF NOT EXISTS {{U}}idx_tentativas_questao ON tentativas(questao_id);
    CREATE INDEX IF NOT EXISTS {{U}}idx_tentativas_data ON tentativas(respondida_em);
    CREATE INDEX IF NOT EXISTS {{U}}idx_sessoes_questoes_sessao ON sessoes_questoes(sessao_id);
    CREATE INDEX IF NOT EXISTS {{U}}idx_revisoes_proxima ON revisoes(proxima_revisao);
    CREATE INDEX IF NOT EXISTS {{U}}idx_caderno_questoes_questao ON caderno_questoes(questao_id);
    CREATE INDEX IF NOT EXISTS {{U}}idx_favoritos_questao ON favoritos(questao_id);
`;

function sqlUsuario(texto, prefixo = 'usuario.') {
    return texto.replace(/\{\{U\}\}/g, prefixo);
}

function literalSql(texto) {
    return "'" + String(texto).replace(/'/g, "''") + "'";
}

function colunasDaTabela(conexao, esquema, tabela) {
    return conexao.prepare(`PRAGMA ${esquema}.table_info(${tabela})`)
        .all()
        .map(coluna => coluna.name);
}

function copiarTabela(destino, esquemaOrigem, tabela) {
    const colunasOrigem = colunasDaTabela(destino, esquemaOrigem, tabela);
    if (colunasOrigem.length === 0) return 0;
    const colunasDestino = new Set(colunasDaTabela(destino, 'main', tabela));
    const colunas = colunasOrigem.filter(nome => colunasDestino.has(nome));
    if (colunas.length === 0) return 0;
    const lista = colunas.map(nome => `"${nome}"`).join(', ');
    return destino.prepare(
        `INSERT INTO main."${tabela}" (${lista}) SELECT ${lista} FROM ${esquemaOrigem}."${tabela}"`
    ).run().changes;
}

// Divide um arquivo único (questoes.db ou backup completo) em acervo.db e
// usuario.db. Gera arquivos temporários e só troca os definitivos no final.
function dividirBancoLegado(arquivoOrigem, databaseFolder) {
    const origem = new Database(arquivoOrigem, { fileMustExist: true });
    const acervoFinal = path.join(databaseFolder, ARQUIVO_ACERVO);
    const usuarioFinal = path.join(databaseFolder, ARQUIVO_USUARIO);
    const acervoTemp = acervoFinal + '.tmp';
    const usuarioTemp = usuarioFinal + '.tmp';

    fs.mkdirSync(databaseFolder, { recursive: true });

    const limpar = arquivo => {
        for (const sufixo of ['', '-wal', '-shm']) {
            try { fs.rmSync(arquivo + sufixo, { force: true }); } catch (erro) {}
        }
    };

    try {
        const temQuestoes = origem.prepare(
            "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'questoes'"
        ).get();

        // Backup apenas do usuario.db: substitui só o arquivo do usuário.
        if (!temQuestoes) {
            const temUsuario = origem.prepare(
                "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'tentativas'"
            ).get();
            if (!temUsuario) {
                throw new Error('O arquivo não contém um banco de usuário válido.');
            }

            const usuarioFinal = path.join(databaseFolder, ARQUIVO_USUARIO);
            const limpar = arquivo => {
                for (const sufixo of ['', '-wal', '-shm']) {
                    try { fs.rmSync(arquivo + sufixo, { force: true }); } catch (erro) {}
                }
            };
            limpar(usuarioFinal);
            fs.copyFileSync(arquivoOrigem, usuarioFinal);
            origem.close();
            return { usuario: usuarioFinal };
        }

        limpar(acervoTemp);
        limpar(usuarioTemp);

        // acervo.db: cópia consistente do arquivo inteiro, sem as tabelas do usuário.
        origem.exec(`VACUUM INTO ${literalSql(acervoTemp)}`);
        const acervo = new Database(acervoTemp);
        try {
            acervo.pragma('foreign_keys = OFF');
            for (const tabela of TABELAS_USUARIO) {
                acervo.exec(`DROP TABLE IF EXISTS "${tabela}"`);
            }
        } finally {
            acervo.close();
        }

        // usuario.db: esquema novo, só com as tabelas do usuário.
        const usuario = new Database(usuarioTemp);
        try {
            usuario.pragma('journal_mode = OFF');
            usuario.pragma('synchronous = OFF');
            usuario.pragma('foreign_keys = OFF');
            usuario.exec(sqlUsuario(SQL_TABELAS_USUARIO, ''));
            usuario.exec(`ATTACH DATABASE ${literalSql(arquivoOrigem)} AS origem`);
            for (const tabela of TABELAS_USUARIO) {
                copiarTabela(usuario, 'origem', tabela);
            }
            usuario.exec('DETACH DATABASE origem');
            usuario.exec(sqlUsuario(SQL_INDICES_USUARIO, ''));
            usuario.pragma('journal_mode = DELETE');
        } finally {
            usuario.close();
        }

        limpar(acervoFinal);
        limpar(usuarioFinal);
        fs.renameSync(acervoTemp, acervoFinal);
        fs.renameSync(usuarioTemp, usuarioFinal);

        return { acervo: acervoFinal, usuario: usuarioFinal };
    } finally {
        origem.close();
        limpar(acervoTemp);
        limpar(usuarioTemp);
    }
}

function restaurarBancoDeArquivo(arquivoOrigem, userDataPath) {
    return dividirBancoLegado(
        arquivoOrigem,
        path.join(userDataPath, 'database')
    );
}

function initializeDatabase(userDataPath) {
    const databaseFolder = path.join(userDataPath, 'database');

    fs.mkdirSync(databaseFolder, { recursive: true });

    const databasePath = path.join(databaseFolder, ARQUIVO_ACERVO);
    const usuarioPath = path.join(databaseFolder, ARQUIVO_USUARIO);

    // Banco antigo de arquivo único: divide em acervo.db e usuario.db.
    if (!fs.existsSync(databasePath) && !fs.existsSync(usuarioPath)) {
        const legado = path.join(databaseFolder, ARQUIVO_LEGADO);
        if (fs.existsSync(legado)) {
            dividirBancoLegado(legado, databaseFolder);
        }
    }

    // Garante que usuario.db exista e fique em modo WAL.
    try {
        const usuario = new Database(usuarioPath);
        usuario.pragma('journal_mode = WAL');
        usuario.close();
    } catch (erro) {}

    db = new Database(databasePath);

    db.pragma('journal_mode = WAL');
    db.exec(`ATTACH DATABASE ${literalSql(usuarioPath)} AS usuario`);
    db.pragma('foreign_keys = ON');

    // --------------------------------------------------
    // Criação das tabelas
    // --------------------------------------------------

    db.exec(`
        CREATE TABLE IF NOT EXISTS provas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            instituicao TEXT,
            banca TEXT,
            edital TEXT,
            cargo TEXT,
            esfera TEXT,
            estado TEXT,
            municipio TEXT,
            ano INTEGER,
            data_prova TEXT,
            caderno TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS meta (
            chave TEXT PRIMARY KEY,
            valor TEXT
        );

        CREATE TABLE IF NOT EXISTS questoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            disciplina TEXT NOT NULL,
            assunto TEXT,
            enunciado TEXT NOT NULL,
            gabarito TEXT,
            chave_unica TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            tipo TEXT NOT NULL DEFAULT 'multipla_escolha',
            prova_id INTEGER,
            numero_original TEXT,
            secao TEXT,
            status TEXT NOT NULL DEFAULT 'valida',
            pagina_inicio INTEGER,
            pagina_fim INTEGER,
            ordem INTEGER,
            banca TEXT,
            orgao TEXT,
            ano INTEGER,
            cargo TEXT,
            FOREIGN KEY (prova_id)
                REFERENCES provas(id)
                ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS alternativas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            questao_id INTEGER NOT NULL,
            letra TEXT NOT NULL,
            texto TEXT NOT NULL,
            FOREIGN KEY (questao_id)
                REFERENCES questoes(id)
                ON DELETE CASCADE,
            UNIQUE (questao_id, letra)
        );

        CREATE TABLE IF NOT EXISTS textos_base (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prova_id INTEGER,
            identificador TEXT,
            titulo TEXT,
            conteudo TEXT NOT NULL,
            pagina_inicio INTEGER,
            pagina_fim INTEGER,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (prova_id)
                REFERENCES provas(id)
                ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS questoes_textos_base (
            questao_id INTEGER NOT NULL,
            texto_base_id INTEGER NOT NULL,
            PRIMARY KEY (questao_id, texto_base_id),
            FOREIGN KEY (questao_id)
                REFERENCES questoes(id)
                ON DELETE CASCADE,
            FOREIGN KEY (texto_base_id)
                REFERENCES textos_base(id)
                ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS questoes_discursivas (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            questao_id INTEGER NOT NULL UNIQUE,
            proposta TEXT,
            excerto_motivador TEXT,
            orientacoes TEXT,
            criterios_correcao TEXT,
            FOREIGN KEY (questao_id)
                REFERENCES questoes(id)
                ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS arquivos_prova (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            prova_id INTEGER,
            nome_arquivo TEXT NOT NULL,
            caminho_original TEXT,
            hash_sha256 TEXT,
            tipo_arquivo TEXT DEFAULT 'pdf',
            situacao_importacao TEXT DEFAULT 'pendente',
            data_importacao TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (prova_id)
                REFERENCES provas(id)
                ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS materiais (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            titulo TEXT NOT NULL,
            tipo TEXT NOT NULL DEFAULT 'livro',
            disciplina TEXT,
            nome_arquivo TEXT NOT NULL,
            caminho TEXT,
            total_paginas INTEGER NOT NULL DEFAULT 0,
            sumario TEXT NOT NULL DEFAULT '[]',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS material_paginas (
            material_id INTEGER NOT NULL,
            numero INTEGER NOT NULL,
            texto TEXT,
            PRIMARY KEY (material_id, numero),
            FOREIGN KEY (material_id)
                REFERENCES materiais(id)
                ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_material_paginas_material
            ON material_paginas(material_id, numero);
    `);

    // As tabelas do usuário ficam em usuario.db (anexado como "usuario").
    db.exec(sqlUsuario(SQL_TABELAS_USUARIO));

    // --------------------------------------------------
    // Migrações incrementais
    // --------------------------------------------------

    function adicionarColunaSeAusente(nome, definicao) {
        const colunas = db.prepare(
            'PRAGMA table_info(questoes)'
        ).all();

        if (!colunas.some(coluna => coluna.name === nome)) {
            db.exec(`
                ALTER TABLE questoes
                ADD COLUMN ${nome} ${definicao}
            `);
        }
    }

    adicionarColunaSeAusente(
        'tipo',
        "TEXT NOT NULL DEFAULT 'multipla_escolha'"
    );

    adicionarColunaSeAusente(
        'prova_id',
        'INTEGER REFERENCES provas(id) ON DELETE SET NULL'
    );

    adicionarColunaSeAusente('numero_original', 'TEXT');
    adicionarColunaSeAusente('secao', 'TEXT');

    adicionarColunaSeAusente(
        'status',
        "TEXT NOT NULL DEFAULT 'valida'"
    );

    adicionarColunaSeAusente('pagina_inicio', 'INTEGER');
    adicionarColunaSeAusente('pagina_fim', 'INTEGER');
    adicionarColunaSeAusente('ordem', 'INTEGER');
    adicionarColunaSeAusente('imagens', 'TEXT');
    adicionarColunaSeAusente('banca', 'TEXT');
    adicionarColunaSeAusente('orgao', 'TEXT');
    adicionarColunaSeAusente('ano', 'INTEGER');
    adicionarColunaSeAusente('cargo', 'TEXT');
    adicionarColunaSeAusente('tags', 'TEXT');
    adicionarColunaSeAusente('dificuldade_usuario', 'INTEGER');
    adicionarColunaSeAusente('comentario', 'TEXT');
    adicionarColunaSeAusente('chave_unica', 'TEXT');

    // Preenche a chave única das questões que ainda não a têm.
    try {
        const faltando = db.prepare(
            'SELECT COUNT(*) AS c FROM questoes WHERE chave_unica IS NULL'
        ).get().c;

        if (faltando > 0) {
            const buscarAlternativas = db.prepare(
                'SELECT texto FROM alternativas WHERE questao_id = ? ORDER BY letra'
            );
            const atualizar = db.prepare(
                'UPDATE questoes SET chave_unica = ? WHERE id = ?'
            );
            const linhas = db.prepare(
                'SELECT id, disciplina, enunciado, gabarito FROM questoes WHERE chave_unica IS NULL'
            ).all();

            const transacao = db.transaction(lista => {
                for (const linha of lista) {
                    const alternativas = buscarAlternativas
                        .all(linha.id)
                        .map(item => normalizarTextoDuplicidade(item.texto))
                        .join('|');
                    const base = [
                        normalizarDisciplina(linha.disciplina || '').toLowerCase(),
                        normalizarTextoDuplicidade(linha.enunciado),
                        normalizarTextoDuplicidade(linha.gabarito),
                        alternativas
                    ].join('\u0000');
                    const hash = crypto
                        .createHash('sha256')
                        .update(base)
                        .digest('hex');
                    atualizar.run(hash, linha.id);
                }
            });

            transacao(linhas);
        }
    } catch (erro) {}

    const colunasRevisoes = db.prepare('PRAGMA usuario.table_info(revisoes)').all();

    if (!colunasRevisoes.some(coluna => coluna.name === 'facilidade')) {
        db.exec(`
            ALTER TABLE usuario.revisoes
            ADD COLUMN facilidade REAL NOT NULL DEFAULT 2.5
        `);
    }

    const colunasTentativas = db.prepare(
        'PRAGMA usuario.table_info(tentativas)'
    ).all();

    if (!colunasTentativas.some(coluna => coluna.name === 'tipo_erro')) {
        db.exec('ALTER TABLE usuario.tentativas ADD COLUMN tipo_erro TEXT');
    }

    const colunasMaterial = db.prepare(
        'PRAGMA table_info(materiais)'
    ).all();

    if (!colunasMaterial.some(coluna => coluna.name === 'sumario')) {
        db.exec(`
            ALTER TABLE materiais
            ADD COLUMN sumario TEXT NOT NULL DEFAULT '[]'
        `);
    }

    // --------------------------------------------------
    // Anotações pessoais e tempo por questão (usuario.db)
    // --------------------------------------------------

    const colunasSessaoQuestao = db.prepare(
        'PRAGMA usuario.table_info(sessoes_questoes)'
    ).all();

    if (
        !colunasSessaoQuestao.some(
            coluna => coluna.name === 'tempo_segundos'
        )
    ) {
        db.exec(`
            ALTER TABLE usuario.sessoes_questoes
            ADD COLUMN tempo_segundos INTEGER
        `);
    }

    // --------------------------------------------------
    // Cadernos, revisão de flashcards e índices
    // --------------------------------------------------

    const colunasCaderno = db.prepare('PRAGMA usuario.table_info(cadernos)').all();

    if (!colunasCaderno.some(coluna => coluna.name === 'automatico')) {
        db.exec(`
            ALTER TABLE usuario.cadernos
            ADD COLUMN automatico INTEGER NOT NULL DEFAULT 0
        `);
    }

    db.exec(`
        INSERT INTO usuario.cadernos (nome, automatico)
        SELECT 'Caderno de erros', 1
        WHERE NOT EXISTS (
            SELECT 1 FROM usuario.cadernos WHERE automatico = 1
        )
    `);

    // Resolve o COALESCE(prova, questão) já na importação: copia os dados da
    // prova para a questão quando estes estiverem vazios.
    try {
        db.exec(`
            UPDATE questoes
            SET banca = (SELECT p.banca FROM provas p WHERE p.id = questoes.prova_id)
            WHERE prova_id IS NOT NULL
              AND (banca IS NULL OR TRIM(banca) = '')
              AND EXISTS (SELECT 1 FROM provas p WHERE p.id = questoes.prova_id AND p.banca IS NOT NULL);

            UPDATE questoes
            SET orgao = (SELECT p.instituicao FROM provas p WHERE p.id = questoes.prova_id)
            WHERE prova_id IS NOT NULL
              AND (orgao IS NULL OR TRIM(orgao) = '')
              AND EXISTS (SELECT 1 FROM provas p WHERE p.id = questoes.prova_id AND p.instituicao IS NOT NULL);

            UPDATE questoes
            SET ano = (SELECT p.ano FROM provas p WHERE p.id = questoes.prova_id)
            WHERE prova_id IS NOT NULL
              AND ano IS NULL
              AND EXISTS (SELECT 1 FROM provas p WHERE p.id = questoes.prova_id AND p.ano IS NOT NULL);

            UPDATE questoes
            SET cargo = (SELECT p.cargo FROM provas p WHERE p.id = questoes.prova_id)
            WHERE prova_id IS NOT NULL
              AND (cargo IS NULL OR TRIM(cargo) = '')
              AND EXISTS (SELECT 1 FROM provas p WHERE p.id = questoes.prova_id AND p.cargo IS NOT NULL);
        `);
    } catch (erro) {}

    // Índices para filtros e junções sobre o acervo (20 mil+ questões).
    db.exec(`
        CREATE INDEX IF NOT EXISTS idx_questoes_chave_unica ON questoes(chave_unica);
        CREATE INDEX IF NOT EXISTS idx_questoes_disciplina ON questoes(disciplina);
        CREATE INDEX IF NOT EXISTS idx_questoes_prova ON questoes(prova_id);
        CREATE INDEX IF NOT EXISTS idx_questoes_status ON questoes(status);
        CREATE INDEX IF NOT EXISTS idx_questoes_banca ON questoes(banca);
        CREATE INDEX IF NOT EXISTS idx_questoes_ano ON questoes(ano);
        CREATE INDEX IF NOT EXISTS idx_questoes_assunto ON questoes(assunto);
        CREATE INDEX IF NOT EXISTS idx_questoes_tipo ON questoes(tipo);
        CREATE INDEX IF NOT EXISTS idx_questoes_secao ON questoes(secao);
        CREATE INDEX IF NOT EXISTS idx_questoes_cargo ON questoes(cargo);
        CREATE INDEX IF NOT EXISTS idx_questoes_orgao ON questoes(orgao);
        CREATE INDEX IF NOT EXISTS idx_questoes_dificuldade ON questoes(dificuldade_usuario);
        CREATE INDEX IF NOT EXISTS idx_questoes_tags ON questoes(tags);
        CREATE INDEX IF NOT EXISTS idx_questoes_dup
            ON questoes(LOWER(TRIM(disciplina)), LOWER(TRIM(enunciado)));
        CREATE INDEX IF NOT EXISTS idx_alternativas_questao ON alternativas(questao_id);
        CREATE INDEX IF NOT EXISTS idx_questoes_textos_base_tb ON questoes_textos_base(texto_base_id);
            -- Índice de cobertura para contagens, estatísticas e filtros de estudo.
        -- Sem ele, cada consulta varre a tabela questoes (centenas de MB).
        CREATE INDEX IF NOT EXISTS idx_questoes_estat
            ON questoes(status, tipo, gabarito, disciplina, assunto, banca, ano);
    `);

    // Índices nas colunas filtradas de provas.
    try {
        db.exec(`
            CREATE INDEX IF NOT EXISTS idx_provas_banca ON provas(banca);
            CREATE INDEX IF NOT EXISTS idx_provas_instituicao ON provas(instituicao);
            CREATE INDEX IF NOT EXISTS idx_provas_ano ON provas(ano);
            CREATE INDEX IF NOT EXISTS idx_provas_cargo ON provas(cargo);
        `);
    } catch (erro) {}

    db.exec(sqlUsuario(SQL_INDICES_USUARIO));

    // Índice de busca das páginas dos materiais, sem acento e sem caixa.
    const ftsMateriaisExistia = Boolean(db.prepare(`
        SELECT 1 AS x FROM sqlite_master
        WHERE type = 'table' AND name = 'material_paginas_fts'
    `).get());

    db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS material_paginas_fts USING fts5(
            texto,
            content='material_paginas',
            content_rowid='rowid'
        );

        CREATE TRIGGER IF NOT EXISTS material_paginas_fts_ai
        AFTER INSERT ON material_paginas BEGIN
            INSERT INTO material_paginas_fts(rowid, texto)
            VALUES (new.rowid, new.texto);
        END;

        CREATE TRIGGER IF NOT EXISTS material_paginas_fts_ad
        AFTER DELETE ON material_paginas BEGIN
            INSERT INTO material_paginas_fts(material_paginas_fts, rowid, texto)
            VALUES ('delete', old.rowid, old.texto);
        END;

        CREATE TRIGGER IF NOT EXISTS material_paginas_fts_au
        AFTER UPDATE OF texto ON material_paginas BEGIN
            INSERT INTO material_paginas_fts(material_paginas_fts, rowid, texto)
            VALUES ('delete', old.rowid, old.texto);
            INSERT INTO material_paginas_fts(rowid, texto)
            VALUES (new.rowid, new.texto);
        END;
    `);

    if (!ftsMateriaisExistia) {
        db.exec("INSERT INTO material_paginas_fts(material_paginas_fts) VALUES ('rebuild');");
    }

    // --------------------------------------------------
    // Migração: permitir gabarito nulo
    // --------------------------------------------------

    const colunasQuestao = db.prepare(
        'PRAGMA table_info(questoes)'
    ).all();

    const colunaGabarito = colunasQuestao.find(
        coluna => coluna.name === 'gabarito'
    );

    if (colunaGabarito && colunaGabarito.notnull === 1) {

        // As chaves estrangeiras precisam ficar temporariamente
        // desativadas durante a reconstrução da tabela.
        db.pragma('foreign_keys = OFF');

        try {
            const migrarQuestoes = db.transaction(() => {

                db.exec(`
                    CREATE TABLE questoes_nova (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        disciplina TEXT NOT NULL,
                        assunto TEXT,
                        enunciado TEXT NOT NULL,
                        gabarito TEXT,
                        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                        tipo TEXT NOT NULL DEFAULT 'multipla_escolha',
                        prova_id INTEGER,
                        numero_original TEXT,
                        secao TEXT,
                        status TEXT NOT NULL DEFAULT 'valida',
                        pagina_inicio INTEGER,
                        pagina_fim INTEGER,
                        ordem INTEGER,
                        FOREIGN KEY (prova_id)
                            REFERENCES provas(id)
                            ON DELETE SET NULL
                    );

                    INSERT INTO questoes_nova (
                        id,
                        disciplina,
                        assunto,
                        enunciado,
                        gabarito,
                        created_at,
                        tipo,
                        prova_id,
                        numero_original,
                        secao,
                        status,
                        pagina_inicio,
                        pagina_fim,
                        ordem
                    )
                    SELECT
                        id,
                        disciplina,
                        assunto,
                        enunciado,
                        gabarito,
                        created_at,
                        tipo,
                        prova_id,
                        numero_original,
                        secao,
                        status,
                        pagina_inicio,
                        pagina_fim,
                        ordem
                    FROM questoes;

                    DROP TABLE questoes;

                    ALTER TABLE questoes_nova
                    RENAME TO questoes;
                `);
            });

            migrarQuestoes();

        } finally {
            // Reativa as chaves estrangeiras mesmo se ocorrer erro.
            db.pragma('foreign_keys = ON');
        }

        // Verifica se as relações continuam íntegras.
        const errosIntegridade = db.pragma(
            'foreign_key_check'
        );

        if (errosIntegridade.length > 0) {
            throw new Error(
                'Foram encontrados problemas nas relações do banco: ' +
                JSON.stringify(errosIntegridade)
            );
        }
    }

    // A verificação de integridade (quick_check/integrity_check) percorre o
    // banco inteiro e deixava a abertura lenta em bases grandes. Ela roda na
    // auditoria do banco (Administração), não na abertura.

    // Recria o trigger de FTS5 para disparar só quando o enunciado muda.
    try {
        db.exec('DROP TRIGGER IF EXISTS questoes_fts_au');
    } catch (erro) {}

    // Índice de texto completo (FTS5) para busca no enunciado.
    try {
        db.exec(`
            CREATE VIRTUAL TABLE IF NOT EXISTS questoes_fts USING fts5(
                enunciado,
                content='questoes',
                content_rowid='id'
            );

            CREATE TRIGGER IF NOT EXISTS questoes_fts_ai AFTER INSERT ON questoes BEGIN
                INSERT INTO questoes_fts(rowid, enunciado)
                VALUES (new.id, new.enunciado);
            END;

            CREATE TRIGGER IF NOT EXISTS questoes_fts_ad AFTER DELETE ON questoes BEGIN
                INSERT INTO questoes_fts(questoes_fts, rowid, enunciado)
                VALUES ('delete', old.id, old.enunciado);
            END;

            CREATE TRIGGER IF NOT EXISTS questoes_fts_au AFTER UPDATE OF enunciado ON questoes BEGIN
                INSERT INTO questoes_fts(questoes_fts, rowid, enunciado)
                VALUES ('delete', old.id, old.enunciado);
                INSERT INTO questoes_fts(rowid, enunciado)
                VALUES (new.id, new.enunciado);
            END;
        `);

        // A checagem do FTS é custosa: roda só quando a versão do schema muda.
        let versaoMeta = null;
        try {
            const linha = db.prepare(
                "SELECT valor FROM meta WHERE chave = 'schema_version'"
            ).get();
            versaoMeta = linha ? linha.valor : null;
        } catch (erro) {}

        const verificarFts = versaoMeta !== SCHEMA_VERSION;

        if (verificarFts) {
            // Reindexa se necessário ou se o índice estiver corrompido.
            try {
                db.exec("INSERT INTO questoes_fts(questoes_fts) VALUES ('integrity-check');");
            } catch (erro) {
                try {
                    db.exec("INSERT INTO questoes_fts(questoes_fts) VALUES ('rebuild');");
                } catch (erro2) {}
            }

            const total = db.prepare(
                'SELECT COUNT(*) AS n FROM questoes'
            ).get().n;
            const indexado = db.prepare(
                'SELECT COUNT(*) AS n FROM questoes_fts'
            ).get().n;

            if (indexado < total) {
                db.exec("INSERT INTO questoes_fts(questoes_fts) VALUES ('rebuild');");
            }
        }

        try {
            db.prepare(
                "INSERT OR REPLACE INTO meta (chave, valor) VALUES ('schema_version', ?)"
            ).run(SCHEMA_VERSION);
        } catch (erro) {}
    } catch (erro) {
        // FTS5 pode não estar disponível; ignora.
    }

    editais.inicializarEditais(db);

    return databasePath;
}


// ======================================================
// LISTAGEM DE QUESTÕES
// ======================================================

function listarQuestoes() {
    const questoes = db.prepare(`
        SELECT
            q.id,
            q.disciplina,
            q.assunto,
            q.enunciado,
            q.gabarito,
            q.tipo,
            q.prova_id,
            q.numero_original,
            q.secao,
            q.status,
            q.pagina_inicio,
            q.pagina_fim,
            q.ordem,
            q.created_at,
            q.imagens,
            q.tags,
            q.dificuldade_usuario,
            q.comentario,

            COALESCE(p.banca, q.banca) AS banca,
            COALESCE(p.instituicao, q.orgao) AS instituicao,
            COALESCE(p.ano, q.ano) AS ano,
            COALESCE(p.cargo, q.cargo) AS cargo,

            EXISTS (
                SELECT 1 FROM favoritos f
                WHERE f.questao_id = q.id
            ) AS favorita,

            (                SELECT t.resposta
                FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC
                LIMIT 1
            ) AS ultima_resposta,

            (
                SELECT t.correta
                FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC
                LIMIT 1
            ) AS ultimo_resultado,

            CASE
                WHEN EXISTS (
                    SELECT 1
                    FROM tentativas t
                    WHERE t.questao_id = q.id
                )
                THEN q.gabarito
                ELSE NULL
            END AS gabarito_revelado

        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        ORDER BY q.id DESC
    `).all();

    const buscarAlternativas = db.prepare(`
        SELECT letra, texto
        FROM alternativas
        WHERE questao_id = ?
        ORDER BY letra
    `);

    const buscarTextosBase = db.prepare(`
        SELECT tb.id, tb.titulo, tb.conteudo
        FROM textos_base tb
        JOIN questoes_textos_base qtb ON qtb.texto_base_id = tb.id
        WHERE qtb.questao_id = ?
        ORDER BY tb.id
    `);

    return questoes.map(questao => ({
        ...questao,
        alternativas: buscarAlternativas.all(questao.id),
        textos_base: buscarTextosBase.all(questao.id)
    }));
}

function listarQuestoesLeves() {
    return db.prepare(`
        SELECT
            q.id,
            q.disciplina,
            q.assunto,
            q.enunciado,
            q.gabarito,
            q.tipo,
            q.prova_id,
            q.numero_original,
            q.secao,
            q.status,
            q.pagina_inicio,
            q.pagina_fim,
            q.ordem,
            q.created_at,
            q.imagens,
            q.tags,
            q.dificuldade_usuario,
            q.comentario,

            COALESCE(p.banca, q.banca) AS banca,
            COALESCE(p.instituicao, q.orgao) AS instituicao,
            COALESCE(p.ano, q.ano) AS ano,
            COALESCE(p.cargo, q.cargo) AS cargo,

            EXISTS (
                SELECT 1 FROM favoritos f
                WHERE f.questao_id = q.id
            ) AS favorita,

            (
                SELECT t.resposta
                FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC
                LIMIT 1
            ) AS ultima_resposta,

            (
                SELECT t.correta
                FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC
                LIMIT 1
            ) AS ultimo_resultado,

            CASE
                WHEN EXISTS (
                    SELECT 1
                    FROM tentativas t
                    WHERE t.questao_id = q.id
                )
                THEN q.gabarito
                ELSE NULL
            END AS gabarito_revelado

        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        ORDER BY q.id DESC
    `).all();
}


// Listagem paginada do banco de questões: os filtros e a ordenação rodam no
// SQLite para o renderer não receber as 241 mil questões na abertura.
function montarFiltrosListaQuestoes(filtros = {}) {
    const condicoes = [];
    const parametros = [];
    const texto = valor => (typeof valor === 'string' ? valor.trim() : '');

    const disciplina = texto(filtros.disciplina);
    const assunto = texto(filtros.assunto);
    const tipo = texto(filtros.tipo);
    const banca = texto(filtros.banca);
    const ano = texto(filtros.ano);
    const secao = texto(filtros.secao);
    const cargo = texto(filtros.cargo);
    const orgao = texto(filtros.orgao);
    const dificuldade = texto(filtros.dificuldade);
    const tags = texto(filtros.tags).toLowerCase();
    const busca = texto(filtros.busca).toLowerCase();
    const status = texto(filtros.status) || 'todas';
    const favoritas = filtros.favoritas === true
        || filtros.favoritas === 1
        || filtros.favoritas === '1'
        || filtros.favoritas === 'true';

    if (disciplina) {
        condicoes.push('q.disciplina = ?');
        parametros.push(disciplina);
    }

    if (assunto) {
        condicoes.push("COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') = ?");
        parametros.push(assunto);
    }

    if (tipo) {
        condicoes.push('q.tipo = ?');
        parametros.push(tipo);
    }

    if (banca) {
        condicoes.push('q.banca = ?');
        parametros.push(banca);
    }

    if (ano) {
        condicoes.push('q.ano = ?');
        parametros.push(Number(ano));
    }

    if (secao) {
        condicoes.push("COALESCE(NULLIF(TRIM(q.secao), ''), 'Sem origem') = ?");
        parametros.push(secao);
    }

    if (cargo) {
        condicoes.push('q.cargo = ?');
        parametros.push(cargo);
    }

    if (orgao) {
        condicoes.push('q.orgao = ?');
        parametros.push(orgao);
    }

    if (dificuldade === 'facil') {
        condicoes.push('q.dificuldade_usuario IN (1, 2)');
    } else if (dificuldade === 'media') {
        condicoes.push('q.dificuldade_usuario = 3');
    } else if (dificuldade === 'dificil') {
        condicoes.push('q.dificuldade_usuario IN (4, 5)');
    } else if (dificuldade === 'sem') {
        condicoes.push(
            '(q.dificuldade_usuario IS NULL OR q.dificuldade_usuario = 0)'
        );
    }

    if (favoritas) {
        condicoes.push(
            'EXISTS (SELECT 1 FROM favoritos f WHERE f.questao_id = q.id)'
        );
    }

    if (tags) {
        condicoes.push("LOWER(COALESCE(q.tags, '')) LIKE ?");
        parametros.push(`%${tags}%`);
    }

    if (Array.isArray(filtros.ids)) {
        const ids = filtros.ids.filter(Number.isInteger);
        if (ids.length === 0) {
            condicoes.push('0 = 1');
        } else {
            condicoes.push(`q.id IN (${ids.map(() => '?').join(', ')})`);
            parametros.push(...ids);
        }
    } else if (busca) {
        // FTS5 para busca normal; LIKE só para prefixos curtos ou falha do FTS.
        let usarFts = busca.length >= 3;
        if (usarFts) {
            try {
                db.prepare(
                    "SELECT 1 FROM questoes_fts WHERE questoes_fts MATCH ? LIMIT 1"
                ).get(busca + '*');
            } catch (erro) {
                usarFts = false;
            }
        }

        if (usarFts) {
            condicoes.push(
                'q.id IN (SELECT rowid FROM questoes_fts WHERE questoes_fts MATCH ?)'
            );
            parametros.push(busca + '*');
        } else {
            condicoes.push('LOWER(q.enunciado) LIKE ?');
            parametros.push(`%${busca}%`);
        }
    }

    if (status === 'pendentes') {
        condicoes.push(
            'NOT EXISTS (SELECT 1 FROM tentativas t WHERE t.questao_id = q.id)'
        );
    } else if (status === 'acertos') {
        condicoes.push(`
            (SELECT t.correta FROM tentativas t
             WHERE t.questao_id = q.id ORDER BY t.id DESC LIMIT 1) = 1
        `);
    } else if (status === 'erros') {
        condicoes.push(`
            (SELECT t.correta FROM tentativas t
             WHERE t.questao_id = q.id ORDER BY t.id DESC LIMIT 1) = 0
        `);
    }

    let ordenacao = 'q.id DESC';
    if (filtros.ordenacao === 'antigo') {
        ordenacao = 'q.id ASC';
    } else if (filtros.ordenacao === 'disciplina') {
        ordenacao = 'q.disciplina ASC, q.id DESC';
    } else if (filtros.ordenacao === 'banca') {
        ordenacao = 'q.banca ASC, q.id DESC';
    }

    return {
        where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '',
        parametros,
        ordenacao
    };
}

function listarQuestoesBanco(filtros = {}) {
    const { where, parametros, ordenacao } = montarFiltrosListaQuestoes(filtros);
    const limite = Number.isInteger(filtros.limite) && filtros.limite > 0
        ? Math.min(filtros.limite, 200)
        : 30;

    const total = db.prepare(`
        SELECT COUNT(*) AS total
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        ${where}
    `).get(...parametros).total;

    const questoes = db.prepare(`
        SELECT
            q.id,
            q.disciplina,
            q.assunto,
            q.enunciado,
            q.gabarito,
            q.tipo,
            q.prova_id,
            q.numero_original,
            q.secao,
            q.status,
            q.pagina_inicio,
            q.pagina_fim,
            q.ordem,
            q.created_at,
            q.imagens,
            q.tags,
            q.dificuldade_usuario,
            q.comentario,
            COALESCE(p.banca, q.banca) AS banca,
            COALESCE(p.instituicao, q.orgao) AS instituicao,
            COALESCE(p.ano, q.ano) AS ano,
            COALESCE(p.cargo, q.cargo) AS cargo,
            EXISTS (
                SELECT 1 FROM favoritos f
                WHERE f.questao_id = q.id
            ) AS favorita,
            (
                SELECT t.resposta FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC LIMIT 1
            ) AS ultima_resposta,
            (
                SELECT t.correta FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC LIMIT 1
            ) AS ultimo_resultado,
            CASE
                WHEN EXISTS (
                    SELECT 1 FROM tentativas t WHERE t.questao_id = q.id
                )
                THEN q.gabarito
                ELSE NULL
            END AS gabarito_revelado
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        ${where}
        ORDER BY ${ordenacao}
        LIMIT ?
    `).all(...parametros, limite);

    const buscarAlternativas = db.prepare(`
        SELECT letra, texto FROM alternativas
        WHERE questao_id = ? ORDER BY letra
    `);
    const buscarTextosBase = db.prepare(`
        SELECT tb.id, tb.titulo, tb.conteudo
        FROM textos_base tb
        JOIN questoes_textos_base qtb ON qtb.texto_base_id = tb.id
        WHERE qtb.questao_id = ?
        ORDER BY tb.id
    `);

    return {
        total,
        itens: questoes.map(questao => ({
            ...questao,
            alternativas: buscarAlternativas.all(questao.id),
            textos_base: buscarTextosBase.all(questao.id)
        }))
    };
}

function listarQuestoesDiscursivas(filtros = {}) {
    const texto = valor => (typeof valor === 'string' ? valor.trim() : '');
    const disciplina = texto(filtros.disciplina);
    const banca = texto(filtros.banca);
    const busca = texto(filtros.busca).toLowerCase();
    const limite = Number.isInteger(filtros.limite) && filtros.limite > 0
        ? Math.min(filtros.limite, 100)
        : 20;

    const condicoes = ["q.tipo = 'discursiva'", "q.status = 'valida'"];
    const parametros = [];

    if (disciplina) {
        condicoes.push('q.disciplina = ?');
        parametros.push(disciplina);
    }

    if (banca) {
        condicoes.push("COALESCE(NULLIF(TRIM(p.banca), ''), NULLIF(TRIM(q.banca), '')) = ?");
        parametros.push(banca);
    }

    if (busca) {
        condicoes.push('LOWER(q.enunciado) LIKE ?');
        parametros.push(`%${busca}%`);
    }

    const where = `WHERE ${condicoes.join(' AND ')}`;

    const total = db.prepare(`
        SELECT COUNT(*) AS total
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        ${where}
    `).get(...parametros).total;

    // Agrupa por disciplina e distribui as linhas em rodadas (uma questão de
    // cada disciplina por vez). Assim cada página mostra todas as disciplinas,
    // e as disciplinas com mais questões vêm primeiro.
    const itens = db.prepare(`
        WITH grupos AS (
            SELECT q.disciplina AS disciplina, COUNT(*) AS total
            FROM questoes q
            LEFT JOIN provas p ON p.id = q.prova_id
            ${where}
            GROUP BY q.disciplina
        ),
        base AS (
            SELECT
                q.id,
                q.disciplina,
                q.assunto,
                q.enunciado,
                q.numero_original,
                q.secao,
                q.created_at,
                COALESCE(p.banca, q.banca) AS banca,
                COALESCE(p.instituicao, q.orgao) AS instituicao,
                COALESCE(p.ano, q.ano) AS ano,
                COALESCE(p.cargo, q.cargo) AS cargo,
                g.total AS disciplina_total,
                ROW_NUMBER() OVER (
                    PARTITION BY q.disciplina ORDER BY q.id DESC
                ) AS rodada
            FROM questoes q
            LEFT JOIN provas p ON p.id = q.prova_id
            JOIN grupos g ON g.disciplina = q.disciplina
            ${where}
        )
        SELECT *
        FROM base
        ORDER BY rodada ASC, disciplina_total DESC, disciplina ASC
        LIMIT ?
    `).all(...parametros, ...parametros, limite);

    const disciplinas = db.prepare(`
        SELECT DISTINCT q.disciplina
        FROM questoes q
        WHERE q.tipo = 'discursiva' AND q.status = 'valida'
            AND TRIM(COALESCE(q.disciplina, '')) != ''
        ORDER BY q.disciplina
    `).all().map(linha => linha.disciplina);

    const bancas = db.prepare(`
        SELECT DISTINCT COALESCE(NULLIF(TRIM(p.banca), ''), NULLIF(TRIM(q.banca), '')) AS banca
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        WHERE q.tipo = 'discursiva' AND q.status = 'valida'
            AND COALESCE(NULLIF(TRIM(p.banca), ''), NULLIF(TRIM(q.banca), '')) IS NOT NULL
        ORDER BY banca
    `).all().map(linha => linha.banca);

    return { total, itens, disciplinas, bancas };
}

function listarIdsQuestoesBanco(filtros = {}) {
    const { where, parametros, ordenacao } = montarFiltrosListaQuestoes(filtros);

    return db.prepare(`
        SELECT q.id
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        ${where}
        ORDER BY ${ordenacao}
    `).all(...parametros).map(linha => linha.id);
}

function obterFiltrosBanco() {
    const total = db.prepare('SELECT COUNT(*) AS total FROM questoes').get().total;

    const bancas = db.prepare(`
        SELECT DISTINCT COALESCE(p.banca, q.banca) AS valor
        FROM questoes q LEFT JOIN provas p ON p.id = q.prova_id
        WHERE TRIM(COALESCE(p.banca, q.banca, '')) != ''
    `).all().map(linha => linha.valor);

    const anos = db.prepare(`
        SELECT DISTINCT COALESCE(p.ano, q.ano) AS valor
        FROM questoes q LEFT JOIN provas p ON p.id = q.prova_id
        WHERE COALESCE(p.ano, q.ano) IS NOT NULL
    `).all().map(linha => String(linha.valor));

    const secoes = db.prepare(`
        SELECT DISTINCT COALESCE(NULLIF(TRIM(q.secao), ''), 'Sem origem') AS valor
        FROM questoes q
    `).all().map(linha => linha.valor);

    const cargos = db.prepare(`
        SELECT DISTINCT COALESCE(p.cargo, q.cargo) AS valor
        FROM questoes q LEFT JOIN provas p ON p.id = q.prova_id
        WHERE TRIM(COALESCE(p.cargo, q.cargo, '')) != ''
    `).all().map(linha => linha.valor);

    const orgaos = db.prepare(`
        SELECT DISTINCT COALESCE(p.instituicao, q.orgao) AS valor
        FROM questoes q LEFT JOIN provas p ON p.id = q.prova_id
        WHERE TRIM(COALESCE(p.instituicao, q.orgao, '')) != ''
    `).all().map(linha => linha.valor);

    return { total, bancas, anos, secoes, cargos, orgaos };
}

// ======================================================
// CADASTRO DE QUESTÕES
// ======================================================

function calcularChaveUnicaQuestao(dados) {
    const disciplina = normalizarDisciplina(
        (dados && dados.disciplina) || ''
    ).toLowerCase();
    const enunciado = normalizarTextoDuplicidade(
        (dados && dados.enunciado) || ''
    );
    const gabarito = normalizarTextoDuplicidade(
        (dados && dados.gabarito) || ''
    );
    const alternativas = Array.isArray(dados && dados.alternativas)
        ? dados.alternativas
            .map(item => normalizarTextoDuplicidade(item && item.texto))
            .join('|')
        : '';

    const base = [disciplina, enunciado, gabarito, alternativas].join('\u0000');

    return crypto.createHash('sha256').update(base).digest('hex');
}

function cadastrarQuestao(dados) {
    // Resolve banca/orgao/ano/cargo a partir da prova, quando a questão a tiver.
    let provaDados = null;
    if (dados && dados.prova_id) {
        try {
            provaDados = db.prepare(
                'SELECT banca, instituicao, ano, cargo FROM provas WHERE id = ?'
            ).get(dados.prova_id);
        } catch (erro) {
            provaDados = null;
        }
    }

    const inserir = db.prepare(`
        INSERT INTO questoes (
            disciplina,
            assunto,
            enunciado,
            gabarito,
            tipo,
            prova_id,
            numero_original,
            secao,
            status,
            pagina_inicio,
            pagina_fim,
            ordem,
            imagens,
            tags,
            banca,
            orgao,
            ano,
            cargo,
            comentario,
            chave_unica
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const inserirAlternativa = db.prepare(`
        INSERT INTO alternativas (
            questao_id,
            letra,
            texto
        ) VALUES (?, ?, ?)
    `);

    const inserirDiscursiva = db.prepare(`
        INSERT INTO questoes_discursivas (
            questao_id,
            proposta,
            excerto_motivador,
            orientacoes,
            criterios_correcao
        ) VALUES (?, ?, ?, ?, ?)
    `);

    const transacao = db.transaction(() => {

        const resultado = inserir.run(
            normalizarDisciplina(dados.disciplina),
            dados.assunto || '',
            dados.enunciado,
            dados.gabarito ?? null,
            dados.tipo || 'multipla_escolha',
            dados.prova_id ?? null,
            dados.numero_original ?? null,
            dados.secao ?? null,
            dados.status || 'valida',
            dados.pagina_inicio ?? null,
            dados.pagina_fim ?? null,
            dados.ordem ?? null,
            Array.isArray(dados.imagens)
                ? JSON.stringify(dados.imagens)
                : (dados.imagens ?? null),
            dados.tags || null,
            dados.banca ?? provaDados?.banca ?? null,
            dados.orgao ?? provaDados?.instituicao ?? null,
            dados.ano ?? provaDados?.ano ?? null,
            dados.cargo ?? provaDados?.cargo ?? null,
            typeof dados.comentario === 'string'
                ? (dados.comentario.trim() || null)
                : (dados.comentario ?? null),
            dados.chave_unica || calcularChaveUnicaQuestao(dados)
        );

        const id = Number(resultado.lastInsertRowid);

        for (const alternativa of dados.alternativas || []) {
            inserirAlternativa.run(
                id,
                alternativa.letra,
                alternativa.texto
            );
        }

        if (dados.detalhes_discursivos) {
            const detalhes = dados.detalhes_discursivos;

            inserirDiscursiva.run(
                id,
                detalhes.proposta ?? null,
                detalhes.excerto_motivador ?? null,
                detalhes.orientacoes ?? null,
                detalhes.criterios ?? null
            );
        }

        return { id };
    });

    return transacao();
}


// ======================================================
// VERIFICAÇÃO DE QUESTÕES DUPLICADAS
// ======================================================

function normalizarTextoDuplicidade(texto) {
    return String(texto ?? '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function verificarQuestaoExistente(dados) {
    // Consulta rápida pela chave única, quando disponível.
    try {
        const chave = calcularChaveUnicaQuestao(dados);
        const candidato = db.prepare(`
            SELECT id, gabarito
            FROM questoes
            WHERE chave_unica = ?
            LIMIT 1
        `).get(chave);

        if (candidato) {
            return candidato;
        }
    } catch (erro) {}

    const candidatas = db.prepare(`
        SELECT id, gabarito
        FROM questoes
        WHERE LOWER(TRIM(disciplina)) = LOWER(TRIM(?))
        AND LOWER(TRIM(enunciado)) = LOWER(TRIM(?))
    `).all(dados.disciplina ?? '', dados.enunciado ?? '');

    if (candidatas.length === 0) {
        return null;
    }

    // Um mesmo comando de questão ("Assinale a alternativa em que a
    // concordância verbal está correta.") aparece em vários blocos com
    // alternativas diferentes. Só é duplicata quando o conteúdo inteiro
    // coincide: enunciado, alternativas e gabarito.
    if (!Array.isArray(dados.alternativas)) {
        return candidatas[0];
    }

    const assinatura = dados.alternativas.map(
        alternativa => normalizarTextoDuplicidade(alternativa?.texto)
    );

    const gabarito = normalizarTextoDuplicidade(dados.gabarito);

    const buscarAlternativas = db.prepare(`
        SELECT texto
        FROM alternativas
        WHERE questao_id = ?
        ORDER BY letra
    `);

    for (const candidata of candidatas) {
        const existentes = buscarAlternativas
            .all(candidata.id)
            .map(alternativa => normalizarTextoDuplicidade(alternativa.texto));

        if (existentes.length !== assinatura.length) {
            continue;
        }

        if (existentes.some((texto, indice) => texto !== assinatura[indice])) {
            continue;
        }

        if (
            gabarito &&
            normalizarTextoDuplicidade(candidata.gabarito) !== gabarito
        ) {
            continue;
        }

        return candidata;
    }

    return null;
}


// ======================================================
// REGISTRO DE RESPOSTAS
// ======================================================

function responderQuestao(id, resposta, tipoErro = null) {
    const questao = db.prepare(`
        SELECT
            id,
            gabarito,
            tipo,
            status
        FROM questoes
        WHERE id = ?
    `).get(id);

    if (!questao) {
        throw new Error('Questão não encontrada.');
    }

    if (questao.tipo === 'discursiva') {
        throw new Error(
            'Questões discursivas não utilizam este sistema de respostas.'
        );
    }

    if (questao.status === 'anulada') {
        throw new Error('Esta questão foi anulada.');
    }

    if (
        questao.status === 'sem_gabarito' ||
        questao.gabarito === null ||
        questao.gabarito === undefined
    ) {
        throw new Error(
            'Esta questão ainda não possui gabarito disponível.'
        );
    }

    if (questao.status !== 'valida') {
        throw new Error('Esta questão não está disponível para resolução.');
    }

    const tentativaAnterior = db.prepare(`
        SELECT id
        FROM tentativas
        WHERE questao_id = ?
        LIMIT 1
    `).get(id);

    if (tentativaAnterior) {
        throw new Error('Esta questão já foi respondida.');
    }

    const correta = questao.gabarito === resposta;

    db.prepare(`
        INSERT INTO tentativas (
            questao_id,
            resposta,
            correta,
            tipo_erro
        ) VALUES (?, ?, ?, ?)
    `).run(
        id,
        resposta,
        correta ? 1 : 0,
        tipoErro || null
    );

    return {
        correta,
        gabarito: questao.gabarito
    };
}


// ======================================================
// ESTATÍSTICAS
// ======================================================

function obterEstatisticas(opcoes = {}) {
    const incluirPorAssunto = opcoes.incluirPorAssunto !== false;

    // Considera somente a tentativa mais recente de cada questão.
    const ultimaTentativa = `
        WITH ultima_tentativa AS (
            SELECT t.*
            FROM tentativas t
            INNER JOIN (
                SELECT
                    questao_id,
                    MAX(id) AS ultimo_id
                FROM tentativas
                GROUP BY questao_id
            ) u ON t.id = u.ultimo_id
        )
    `;

    // Questões que participam das estatísticas de desempenho.
    const filtroQuestoes = `
        q.status = 'valida'
        AND q.tipo != 'discursiva'
        AND q.gabarito IS NOT NULL
    `;

    // Indicadores gerais.
    const geral = db.prepare(`
        ${ultimaTentativa}
        SELECT
            COUNT(DISTINCT q.id) AS totalQuestoes,
            COUNT(t.id) AS respondidas,
            COUNT(DISTINCT q.id) - COUNT(t.id) AS pendentes,
            COALESCE(SUM(t.correta), 0) AS acertos,
            COUNT(t.id) - COALESCE(SUM(t.correta), 0) AS erros
        FROM questoes q
        LEFT JOIN ultima_tentativa t
            ON t.questao_id = q.id
        WHERE ${filtroQuestoes}
    `).get();

    // Desempenho por disciplina.
    const porDisciplina = db.prepare(`
        ${ultimaTentativa}
        SELECT
            q.disciplina,
            COUNT(DISTINCT q.id) AS totalQuestoes,
            COUNT(t.id) AS respondidas,
            COALESCE(SUM(t.correta), 0) AS acertos,
            COUNT(t.id) - COALESCE(SUM(t.correta), 0) AS erros,
            COALESCE(
                ROUND(
                    100.0 * SUM(t.correta) /
                    NULLIF(COUNT(t.id), 0),
                    1
                ),
                0
            ) AS aproveitamento
        FROM questoes q
        LEFT JOIN ultima_tentativa t
            ON t.questao_id = q.id
        WHERE ${filtroQuestoes}
        GROUP BY q.disciplina
        ORDER BY q.disciplina
    `).all();

    // Desempenho por assunto (agrupamento pesado: pode ser omitido no painel).
    const porAssunto = !incluirPorAssunto ? [] : db.prepare(`
        ${ultimaTentativa}
        SELECT
            q.disciplina,
            COALESCE(
                NULLIF(TRIM(q.assunto), ''),
                'Geral'
            ) AS assunto,
            COUNT(DISTINCT q.id) AS totalQuestoes,
            COUNT(t.id) AS respondidas,
            COALESCE(SUM(t.correta), 0) AS acertos,
            COUNT(t.id) - COALESCE(SUM(t.correta), 0) AS erros,
            COALESCE(
                ROUND(
                    100.0 * SUM(t.correta) /
                    NULLIF(COUNT(t.id), 0),
                    1
                ),
                0
            ) AS aproveitamento
        FROM questoes q
        LEFT JOIN ultima_tentativa t
            ON t.questao_id = q.id
        WHERE ${filtroQuestoes}
        GROUP BY
            q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral')
        ORDER BY q.disciplina, assunto
    `).all();

    // Desempenho por banca.
    const porBanca = db.prepare(`
        ${ultimaTentativa}
        SELECT
            COALESCE(NULLIF(TRIM(q.banca), ''), 'Sem banca') AS banca,
            COUNT(DISTINCT q.id) AS totalQuestoes,
            COUNT(t.id) AS respondidas,
            COALESCE(SUM(t.correta), 0) AS acertos,
            COUNT(t.id) - COALESCE(SUM(t.correta), 0) AS erros,
            COALESCE(
                ROUND(
                    100.0 * SUM(t.correta) /
                    NULLIF(COUNT(t.id), 0),
                    1
                ),
                0
            ) AS aproveitamento
        FROM questoes q
        LEFT JOIN ultima_tentativa t
            ON t.questao_id = q.id
        WHERE ${filtroQuestoes}
        GROUP BY COALESCE(NULLIF(TRIM(q.banca), ''), 'Sem banca')
        ORDER BY banca
    `).all();

    // Desempenho por ano.
    const porAno = db.prepare(`
        ${ultimaTentativa}
        SELECT
            COALESCE(q.ano, 0) AS ano,
            COUNT(DISTINCT q.id) AS totalQuestoes,
            COUNT(t.id) AS respondidas,
            COALESCE(SUM(t.correta), 0) AS acertos,
            COUNT(t.id) - COALESCE(SUM(t.correta), 0) AS erros,
            COALESCE(
                ROUND(
                    100.0 * SUM(t.correta) /
                    NULLIF(COUNT(t.id), 0),
                    1
                ),
                0
            ) AS aproveitamento
        FROM questoes q
        LEFT JOIN ultima_tentativa t
            ON t.questao_id = q.id
        WHERE ${filtroQuestoes}
        GROUP BY COALESCE(q.ano, 0)
        ORDER BY ano
    `).all();

    const aproveitamento = geral.respondidas > 0
        ? Number(
            (100 * geral.acertos / geral.respondidas).toFixed(1)
        )
        : 0;

    return {
        ...geral,
        total: geral.respondidas,
        aproveitamento,
        porDisciplina,
        porAssunto,
        porBanca,
        porAno
    };
}

function obterTempoMedioBanca(banca) {
    const linha = db.prepare(`
        SELECT AVG(sq.tempo_segundos) AS media
        FROM sessoes_questoes sq
        INNER JOIN questoes q ON q.id = sq.questao_id
        WHERE q.banca = ?
          AND sq.tempo_segundos IS NOT NULL
    `).get(banca || '');

    return linha && linha.media ? Math.round(linha.media) : null;
}

// ======================================================
// CADASTRO DE PROVAS
// ======================================================

function cadastrarProva(dados) {
    const resultado = db.prepare(`
        INSERT INTO provas (
            instituicao,
            banca,
            edital,
            cargo,
            esfera,
            estado,
            municipio,
            ano,
            data_prova,
            caderno
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        dados.instituicao ?? null,
        dados.banca ?? null,
        dados.edital ?? null,
        dados.cargo ?? null,
        dados.esfera ?? null,
        dados.estado ?? null,
        dados.municipio ?? null,
        dados.ano ?? null,
        dados.data_prova ?? null,
        dados.caderno ?? null
    );

    return { id: Number(resultado.lastInsertRowid) };
}


// ======================================================
// CADASTRO DE ARQUIVOS DE PROVA
// ======================================================

function cadastrarArquivoProva(dados) {
    const resultado = db.prepare(`
        INSERT INTO arquivos_prova (
            prova_id,
            nome_arquivo,
            caminho_original,
            hash_sha256,
            tipo_arquivo,
            situacao_importacao,
            data_importacao
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
        dados.prova_id ?? null,
        dados.nome_arquivo,
        dados.caminho_original ?? null,
        dados.hash_sha256 ?? null,
        dados.tipo_arquivo ?? 'pdf',
        dados.situacao_importacao ?? 'pendente',
        dados.data_importacao ?? null
    );

    return { id: Number(resultado.lastInsertRowid) };
}


// ======================================================
// CADASTRO DE TEXTOS-BASE
// ======================================================

function cadastrarTextoBase(dados) {
    const resultado = db.prepare(`
        INSERT INTO textos_base (
            prova_id,
            identificador,
            titulo,
            conteudo,
            pagina_inicio,
            pagina_fim
        ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
        dados.prova_id ?? null,
        dados.identificador ?? null,
        dados.titulo ?? null,
        dados.conteudo,
        dados.pagina_inicio ?? null,
        dados.pagina_fim ?? null
    );

    return { id: Number(resultado.lastInsertRowid) };
}


// ======================================================
// ASSOCIAÇÃO ENTRE QUESTÕES E TEXTOS-BASE
// ======================================================

function associarTextoBase(questaoId, textoBaseId) {
    db.prepare(`
        INSERT OR IGNORE INTO questoes_textos_base (
            questao_id,
            texto_base_id
        ) VALUES (?, ?)
    `).run(questaoId, textoBaseId);

    return { sucesso: true };
}


function obterOuCriarTextoBase(dados) {
    const existente = db.prepare(`
        SELECT id
        FROM textos_base
        WHERE conteudo = ? AND IFNULL(titulo, '') = IFNULL(?, '')
        LIMIT 1
    `).get(dados.conteudo, dados.titulo ?? null);

    if (existente) {
        return { id: existente.id };
    }

    return cadastrarTextoBase(dados);
}


// ======================================================
// IMPORTAÇÃO COMPLETA DE UMA PROVA
// ======================================================

function importarProvaCompleta(dados) {
    if (!dados || typeof dados !== 'object') {
        throw new Error('Dados da prova inválidos.');
    }

    if (!dados.prova || typeof dados.prova !== 'object') {
        throw new Error('Os dados de identificação da prova não foram informados.');
    }

    if (!Array.isArray(dados.questoes) || dados.questoes.length === 0) {
        throw new Error('A prova precisa conter pelo menos uma questão.');
    }

    if (
        !dados.diagnostico ||
        dados.diagnostico.revisao_concluida !== true
    ) {
        throw new Error(
            'A revisão da prova precisa estar concluída antes da importação.'
        );
    }

    for (const questao of dados.questoes) {
        if (
            !questao.revisao ||
            questao.revisao.revisada !== true
        ) {
            throw new Error(
                `A questão ${questao.numero_original ?? '(sem número)'} ainda não foi revisada.`
            );
        }
    }

    const arquivos = dados.arquivos || [];
    const textosBase = dados.textos_base || [];

    if (!Array.isArray(arquivos) || !Array.isArray(textosBase)) {
        throw new Error('Arquivos e textos-base devem ser listas.');
    }

    const tiposPermitidos = [
        'multipla_escolha',
        'certo_errado',
        'discursiva'
    ];

    const statusPermitidos = [
        'valida',
        'anulada',
        'sem_gabarito'
    ];

    const transacao = db.transaction(() => {

        // --------------------------------------------------
        // 1. CADASTRAR A PROVA
        // --------------------------------------------------

        const p = dados.prova;

        const resultadoProva = db.prepare(`
            INSERT INTO provas (
                instituicao, banca, edital, cargo,
                esfera, estado, municipio, ano,
                data_prova, caderno
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            p.instituicao ?? null,
            p.banca ?? null,
            p.edital ?? null,
            p.cargo ?? null,
            p.esfera ?? null,
            p.estado ?? null,
            p.municipio ?? null,
            p.ano ?? null,
            p.data_prova ?? null,
            p.caderno ?? null
        );

        const provaId = Number(resultadoProva.lastInsertRowid);

        // --------------------------------------------------
        // 2. CADASTRAR OS ARQUIVOS
        // --------------------------------------------------

        const inserirArquivo = db.prepare(`
            INSERT INTO arquivos_prova (
                prova_id,
                nome_arquivo,
                caminho_original,
                hash_sha256,
                tipo_arquivo,
                situacao_importacao,
                data_importacao
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        for (const arquivo of arquivos) {
            if (
            !arquivo ||
            typeof arquivo.nome !== 'string' ||
            !arquivo.nome.trim()
            ) {
                throw new Error('Existe um arquivo sem nome válido.');
            }

            inserirArquivo.run(
                provaId,
                arquivo.nome.trim(),
                arquivo.caminho ?? null,
                arquivo.hash ?? null,
                arquivo.tipo ?? 'pdf',
                arquivo.situacao_importacao ?? 'importado',
                arquivo.data_importacao ?? null
            );
        }

        // --------------------------------------------------
        // 3. CADASTRAR OS TEXTOS-BASE
        // --------------------------------------------------

        const inserirTexto = db.prepare(`
            INSERT INTO textos_base (
                prova_id,
                identificador,
                titulo,
                conteudo,
                pagina_inicio,
                pagina_fim
            ) VALUES (?, ?, ?, ?, ?, ?)
        `);

        const textosPorIdentificador = new Map();

        for (const texto of textosBase) {
            if (
                !texto ||
                typeof texto.identificador !== 'string' ||
                !texto.identificador.trim() ||
                typeof texto.conteudo !== 'string' ||
                !texto.conteudo.trim()
            ) {
                throw new Error(
                    'Existe um texto-base sem identificador ou conteúdo válido.'
                );
            }

            const identificador = texto.identificador.trim();

            if (textosPorIdentificador.has(identificador)) {
                throw new Error(
                    `Identificador de texto-base duplicado: ${identificador}.`
                );
            }

            const resultadoTexto = inserirTexto.run(
                provaId,
                identificador,
                texto.titulo ?? null,
                texto.conteudo,
                texto.pagina_inicio ?? null,
                texto.pagina_fim ?? null
            );

            textosPorIdentificador.set(
                identificador,
                Number(resultadoTexto.lastInsertRowid)
            );
        }

        // --------------------------------------------------
        // 4. PREPARAR AS INSERÇÕES DAS QUESTÕES
        // --------------------------------------------------

        const inserirQuestao = db.prepare(`
            INSERT INTO questoes (
                disciplina,
                assunto,
                enunciado,
                gabarito,
                tipo,
                prova_id,
                numero_original,
                secao,
                status,
                pagina_inicio,
                pagina_fim,
                ordem,
                imagens,
                banca,
                orgao,
                ano,
                cargo,
                chave_unica
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        const inserirAlternativa = db.prepare(`
            INSERT INTO alternativas (
                questao_id,
                letra,
                texto
            ) VALUES (?, ?, ?)
        `);

        const inserirDiscursiva = db.prepare(`
            INSERT INTO questoes_discursivas (
                questao_id,
                proposta,
                excerto_motivador,
                orientacoes,
                criterios_correcao
            ) VALUES (?, ?, ?, ?, ?)
        `);

        const inserirAssociacao = db.prepare(`
            INSERT INTO questoes_textos_base (
                questao_id,
                texto_base_id
            ) VALUES (?, ?)
        `);

        // --------------------------------------------------
        // 5. CADASTRAR AS QUESTÕES
        // --------------------------------------------------

        let objetivas = 0;
        let discursivas = 0;
        let alternativasTotal = 0;

        const questoesImportadas = [];

        for (const questao of dados.questoes) {

            if (
                !questao ||
                typeof questao.disciplina !== 'string' ||
                !questao.disciplina.trim() ||
                typeof questao.enunciado !== 'string' ||
                !questao.enunciado.trim()
            ) {
                throw new Error(
                    'Existe uma questão sem disciplina ou enunciado válido.'
                );
            }

            if (!tiposPermitidos.includes(questao.tipo)) {
                throw new Error(
                    `Tipo de questão inválido: ${questao.tipo}.`
                );
            }

            const tipo = questao.tipo;
            const status = questao.status || 'valida';

            if (!statusPermitidos.includes(status)) {
                throw new Error(
                    `Status de questão inválido: ${status}.`
                );
            }

            let gabarito = questao.gabarito ?? null;

            // Padroniza a informação apresentada no gabarito.
            if (tipo !== 'discursiva') {
                if (status === 'anulada') {
                    gabarito = 'Anulada';
                } else if (status === 'sem_gabarito') {
                    gabarito = 'Sem gabarito';
                }
            }

            let alternativas = [];

            if (tipo === 'multipla_escolha') {

                if (status === 'valida' && gabarito === null) {
                    throw new Error(
                        'Questão objetiva válida sem gabarito.'
                    );
                }

                const listaAlternativas = questao.alternativas ?? [];

                if (!Array.isArray(listaAlternativas)) {
                    throw new Error(
                        'As alternativas devem ser informadas em uma lista.'
                    );
                }


                if (listaAlternativas.length > 0) {

                    if (![4, 5].includes(listaAlternativas.length)) {
                        throw new Error(
                            'Questão de múltipla escolha deve ter quatro ou cinco alternativas.'
                        );
                    }

                    const letrasPermitidas = ['A', 'B', 'C', 'D', 'E'];
                    const letrasUtilizadas = new Set();

                    alternativas = listaAlternativas.map(
                        (alternativa, indice) => {
                            if (
                                !alternativa ||
                                typeof alternativa.texto !== 'string' ||
                                !alternativa.texto.trim()
                            ) {
                                throw new Error(
                                    'Existe alternativa sem texto válido.'
                                );
                            }

                            const letra = alternativa.letra ??
                                String.fromCharCode(65 + indice);

                            if (!letrasPermitidas.includes(letra)) {
                                throw new Error(
                                    `Letra de alternativa inválida: ${letra}.`
                                );
                            }

                            if (letrasUtilizadas.has(letra)) {
                                throw new Error(
                                    `Letra de alternativa duplicada: ${letra}.`
                                );
                            }

                            letrasUtilizadas.add(letra);

                            return {
                                letra,
                                texto: alternativa.texto.trim()
                            };
                        }
                    );

                    const letrasEncontradas = alternativas
                        .map(alternativa => alternativa.letra)
                        .sort();

                    const sequenciaEsperada =
                        alternativas.length === 4
                            ? ['A', 'B', 'C', 'D']
                            : ['A', 'B', 'C', 'D', 'E'];

                    if (
                        JSON.stringify(letrasEncontradas) !==
                        JSON.stringify(sequenciaEsperada)
                    ) {
                        throw new Error(
                            'A sequência de alternativas está incompleta ou inconsistente.'
                        );
                    }
                }


                if (
                    status === 'valida' &&
                    alternativas.length === 0
                ) {
                    throw new Error(
                        'Questão válida sem alternativas.'
                    );
                }

                if (
                    status === 'valida' &&
                    gabarito !== null &&
                    !alternativas.some(a => a.letra === gabarito)
                ) {
                    throw new Error(
                        'Gabarito incompatível com as alternativas.'
                    );
                }

            } else if (tipo === 'certo_errado') {

                if (
                    status === 'valida' &&
                    !['Certo', 'Errado'].includes(gabarito)
                ) {
                    throw new Error(
                        'Gabarito inválido para questão de certo ou errado.'
                    );
                }

                if (
                    status === 'valida' &&
                    gabarito !== null &&
                    !['Certo', 'Errado'].includes(gabarito)
                ) {
                    throw new Error(
                        'Gabarito inválido para questão de certo ou errado.'
                    );
                }

            } else if (tipo === 'discursiva') {

                if (gabarito !== null) {
                    throw new Error(
                        'Questões discursivas não devem possuir gabarito objetivo.'
                    );
                }

                if (questao.alternativas?.length) {
                    throw new Error(
                        'Questões discursivas não podem possuir alternativas.'
                    );
                }
            }

            const resultadoQuestao = inserirQuestao.run(
                questao.disciplina.trim(),
                questao.assunto ?? '',
                questao.enunciado.trim(),
                gabarito,
                tipo,
                provaId,
                questao.numero_original ?? null,
                questao.secao ?? null,
                status,
                questao.pagina_inicio ?? null,
                questao.pagina_fim ?? null,
                questao.ordem ?? null,
                Array.isArray(questao.imagens)
                    ? JSON.stringify(questao.imagens)
                    : (questao.imagens ?? null),
                p.banca ?? null,
                p.instituicao ?? null,
                p.ano ?? null,
                p.cargo ?? null,
                calcularChaveUnicaQuestao({
                    disciplina: questao.disciplina,
                    enunciado: questao.enunciado,
                    gabarito,
                    alternativas
                })
            );

            const questaoId = Number(
                resultadoQuestao.lastInsertRowid
            );

            // Alternativas
            for (const alternativa of alternativas) {
                inserirAlternativa.run(
                    questaoId,
                    alternativa.letra,
                    alternativa.texto
                );

                alternativasTotal++;
            }

            // Detalhes da questão discursiva
            if (tipo === 'discursiva') {
                const detalhes = questao.detalhes_discursivos || {};

                inserirDiscursiva.run(
                    questaoId,
                    detalhes.proposta ?? null,
                    detalhes.excerto_motivador ?? null,
                    detalhes.orientacoes ?? null,
                    detalhes.criterios ?? null
                );

                discursivas++;
            } else {
                objetivas++;
            }

            // Associação aos textos-base
            const referencias = questao.textos_base || [];

            if (!Array.isArray(referencias)) {
                throw new Error(
                    'As referências aos textos-base devem ser uma lista.'
                );
            }

            for (const identificador of referencias) {
                const textoBaseId = textosPorIdentificador.get(
                    identificador
                );

                if (!textoBaseId) {
                    throw new Error(
                        `Texto-base não encontrado: ${identificador}.`
                    );
                }

                inserirAssociacao.run(
                    questaoId,
                    textoBaseId
                );
            }

            questoesImportadas.push({
                id: questaoId,
                numero_original: questao.numero_original ?? null,
                tipo
            });
        }

        return {
            prova_id: provaId,
            total_questoes: questoesImportadas.length,
            questoes_objetivas: objetivas,
            questoes_discursivas: discursivas,
            total_alternativas: alternativasTotal,
            total_textos_base: textosBase.length,
            total_arquivos: arquivos.length,
            questoes: questoesImportadas
        };
    });

    return transacao();
}


// ======================================================
// EXPORTAÇÃO
// ======================================================

// ======================================================
// PLATAFORMA DE ESTUDOS
// Sessões guiadas, simulados e revisão espaçada
// ======================================================

const FILTRO_QUESTAO_VALIDA = `
    q.status = 'valida'
    AND q.tipo != 'discursiva'
    AND q.gabarito IS NOT NULL
`;

// O primeiro acerto volta em 3 dias. Erros voltam em 1 dia.
const INTERVALOS_REVISAO = [3, 7, 15, 30, 60];

// Revisão vencida que ainda não foi feita hoje.
// Impede que a mesma questão volte no mesmo dia em que foi respondida.
const CONDICAO_REVISAO_PENDENTE = `
    r.proxima_revisao <= ?
    AND COALESCE(date(r.ultima_revisao, 'localtime'), '') < date('now', 'localtime')
`;

const MODOS_ESTUDO = [
    'novas',
    'todas',
    'erradas',
    'revisao',
    'fracos',
    'erro_recente'
];

function dataLocalISO(data = new Date()) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const dia = String(data.getDate()).padStart(2, '0');

    return `${ano}-${mes}-${dia}`;
}

function adicionarDias(dias) {
    const data = new Date();
    data.setDate(data.getDate() + dias);

    return dataLocalISO(data);
}

function normalizarLista(valor) {
    if (!Array.isArray(valor)) return [];

    return valor
        .filter(item => typeof item === 'string')
        .map(item => item.trim())
        .filter(Boolean);
}

function montarFiltroEstudo(filtros = {}) {
    const condicoes = [`(${FILTRO_QUESTAO_VALIDA})`];
    const parametros = [];

    const disciplinas = normalizarLista(filtros.disciplinas);
    const assuntos = normalizarLista(filtros.assuntos);
    const tipo = filtros.tipo ? String(filtros.tipo).trim() : '';
    const banca = filtros.banca ? String(filtros.banca).trim() : '';
    const ano = filtros.ano ? String(filtros.ano).trim() : '';
    const secao = filtros.secao ? String(filtros.secao).trim() : '';
    const busca = filtros.busca ? String(filtros.busca).trim().toLowerCase() : '';
    const provaId = Number.parseInt(filtros.provaId, 10);
    const cargo = filtros.cargo ? String(filtros.cargo).trim() : '';
    const orgao = filtros.orgao ? String(filtros.orgao).trim() : '';
    const dificuldade = filtros.dificuldade
        ? String(filtros.dificuldade).trim()
        : '';
    const favoritas = filtros.favoritas === true
        || filtros.favoritas === 1
        || filtros.favoritas === '1'
        || filtros.favoritas === 'true';

    if (disciplinas.length > 0) {
        condicoes.push(
            `q.disciplina IN (${disciplinas.map(() => '?').join(', ')})`
        );
        parametros.push(...disciplinas);
    }

    if (assuntos.length > 0) {
        condicoes.push(
            `COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') IN (${assuntos.map(() => '?').join(', ')})`
        );
        parametros.push(...assuntos);
    }

    if (tipo) {
        condicoes.push('q.tipo = ?');
        parametros.push(tipo);
    }

    if (banca) {
        condicoes.push('q.banca = ?');
        parametros.push(banca);
    }

    if (ano) {
        condicoes.push('q.ano = ?');
        parametros.push(Number(ano));
    }

    if (cargo) {
        condicoes.push('q.cargo = ?');
        parametros.push(cargo);
    }

    if (orgao) {
        condicoes.push('q.orgao = ?');
        parametros.push(orgao);
    }

    if (dificuldade === 'facil') {
        condicoes.push('q.dificuldade_usuario IN (1, 2)');
    } else if (dificuldade === 'media') {
        condicoes.push('q.dificuldade_usuario = 3');
    } else if (dificuldade === 'dificil') {
        condicoes.push('q.dificuldade_usuario IN (4, 5)');
    } else if (dificuldade === 'sem') {
        condicoes.push(
            '(q.dificuldade_usuario IS NULL OR q.dificuldade_usuario = 0)'
        );
    }

    if (favoritas) {
        condicoes.push(
            'EXISTS (SELECT 1 FROM favoritos f WHERE f.questao_id = q.id)'
        );
    }

    if (secao) {
        condicoes.push("COALESCE(NULLIF(TRIM(q.secao), ''), 'Sem origem') = ?");
        parametros.push(secao);
    }

    if (Number.isInteger(provaId) && provaId > 0) {
        condicoes.push('q.prova_id = ?');
        parametros.push(provaId);
    }

    if (busca) {
        if (busca.length >= 3) {
            condicoes.push(
                'q.id IN (SELECT rowid FROM questoes_fts WHERE questoes_fts MATCH ?)'
            );
            parametros.push(busca + '*');
        } else {
            condicoes.push('LOWER(q.enunciado) LIKE ?');
            parametros.push(`%${busca}%`);
        }
    }

    const modo = MODOS_ESTUDO.includes(filtros.modo)
        ? filtros.modo
        : 'todas';

    if (modo === 'novas') {
        condicoes.push(`
            NOT EXISTS (
                SELECT 1 FROM tentativas t
                WHERE t.questao_id = q.id
            )
        `);
    }

    if (modo === 'erradas') {
        condicoes.push(`
            (
                SELECT t.correta
                FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC
                LIMIT 1
            ) = 0
        `);
    }

    if (modo === 'fracos') {
        // Só entram questões de assuntos com pelo menos 2 respostas
        // e aproveitamento abaixo de 60%.
        condicoes.push(`
            EXISTS (
                SELECT 1
                FROM tentativas t
                INNER JOIN questoes qq ON qq.id = t.questao_id
                WHERE qq.disciplina = q.disciplina
                  AND COALESCE(NULLIF(TRIM(qq.assunto), ''), 'Geral')
                      = COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral')
                GROUP BY qq.disciplina,
                    COALESCE(NULLIF(TRIM(qq.assunto), ''), 'Geral')
                HAVING COUNT(*) >= 2
                   AND SUM(t.correta) * 1.0 / COUNT(*) < 0.6
            )
        `);
    }

    if (modo === 'erro_recente') {
        condicoes.push(`
            EXISTS (
                SELECT 1 FROM tentativas t
                WHERE t.questao_id = q.id
                  AND t.correta = 0
                  AND t.respondida_em >= datetime('now', '-1 day')
            )
        `);
    }

    if (modo === 'revisao') {
        condicoes.push(`
            EXISTS (
                SELECT 1 FROM revisoes r
                WHERE r.questao_id = q.id
                AND ${CONDICAO_REVISAO_PENDENTE}
            )
        `);
        parametros.push(dataLocalISO());
    }

    if (modo === 'adaptativo') {
        // Prioriza assuntos com menor aproveitamento e revisoes pendentes.
        ordenacao = `
            (
                SELECT COALESCE(
                    100.0 * SUM(t.correta) / NULLIF(COUNT(t.id), 0),
                    50
                )
                FROM tentativas t
                WHERE t.questao_id = q.id
            ) ASC,
            RANDOM()
        `;
    }

    let ordenacao = filtros.ordem === 'original' ? 'q.id ASC' : 'RANDOM()';

    if (modo === 'revisao') {
        ordenacao = `
            (
                SELECT r.proxima_revisao FROM revisoes r
                WHERE r.questao_id = q.id
            ) ASC
        `;
    }

    if (modo === 'erradas') {
        ordenacao = `
            (
                SELECT COUNT(*) FROM tentativas t
                WHERE t.questao_id = q.id AND t.correta = 0
            ) DESC, RANDOM()
        `;
    }

    if (modo === 'erro_recente') {
        ordenacao = `
            (
                SELECT MAX(t.id) FROM tentativas t
                WHERE t.questao_id = q.id AND t.correta = 0
            ) DESC
        `;
    }

    return {
        modo,
        condicoes,
        parametros,
        ordenacao,
        ids: Array.isArray(filtros.questaoIds)
            ? filtros.questaoIds.filter(Number.isInteger)
            : []
    };
}

function contarQuestoesEstudo(filtros = {}) {
    const { condicoes, parametros, ids } = montarFiltroEstudo(filtros);

    const listaIds = ids.length > 0
        ? ` AND q.id IN (${ids.map(() => '?').join(', ')})`
        : '';

    const resultado = db.prepare(`
        SELECT COUNT(*) AS total
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        WHERE ${condicoes.join(' AND ')}
        ${listaIds}
    `).get(...parametros, ...ids);

    return resultado.total;
}

function listarFiltrosEstudo() {
    const linhas = db.prepare(`
        SELECT
            q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            COUNT(*) AS total
        FROM questoes q
        WHERE ${FILTRO_QUESTAO_VALIDA}
        GROUP BY q.disciplina, assunto
        ORDER BY q.disciplina, assunto
    `).all();

    const porDisciplina = new Map();

    for (const linha of linhas) {
        if (!porDisciplina.has(linha.disciplina)) {
            porDisciplina.set(linha.disciplina, {
                disciplina: linha.disciplina,
                total: 0,
                assuntos: []
            });
        }

        const item = porDisciplina.get(linha.disciplina);
        item.total += linha.total;
        item.assuntos.push({
            assunto: linha.assunto,
            total: linha.total
        });
    }

    return [...porDisciplina.values()];
}

function buscarQuestoesParaSessao(filtros, limite) {
    const { condicoes, parametros, ordenacao, ids } = montarFiltroEstudo(filtros);

    const listaIds = ids.length > 0
        ? ` AND q.id IN (${ids.map(() => '?').join(', ')})`
        : '';

    const limiteSql = Number.isInteger(limite) && limite > 0
        ? ' LIMIT ?'
        : '';

    const params = [...parametros, ...ids];

    if (limiteSql) params.push(limite);

    const questoes = db.prepare(`
        SELECT
            q.id,
            q.disciplina,
            q.assunto,
            q.enunciado,
            q.comentario,
            q.tipo,
            q.secao,
            q.numero_original,
            q.prova_id,
            q.imagens,
            q.dificuldade_usuario,
            COALESCE(p.banca, q.banca) AS banca,
            COALESCE(p.cargo, q.cargo) AS cargo,
            COALESCE(p.instituicao, q.orgao) AS instituicao,
            EXISTS (
                SELECT 1 FROM favoritos f
                WHERE f.questao_id = q.id
            ) AS favorita,
            (
                SELECT a.texto FROM anotacoes a
                WHERE a.questao_id = q.id
            ) AS anotacao
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        WHERE ${condicoes.join(' AND ')}
        ${listaIds}
        ORDER BY ${ordenacao}
        ${limiteSql}
    `).all(...params);

    const buscarAlternativas = db.prepare(`
        SELECT letra, texto
        FROM alternativas
        WHERE questao_id = ?
        ORDER BY letra
    `);

    const buscarTextosBase = db.prepare(`
        SELECT tb.id, tb.titulo, tb.conteudo
        FROM textos_base tb
        JOIN questoes_textos_base qtb ON qtb.texto_base_id = tb.id
        WHERE qtb.questao_id = ?
        ORDER BY tb.id
    `);

    return questoes.map(questao => ({
        ...questao,
        assunto: questao.assunto || 'Geral',
        anotacao: questao.anotacao || '',
        alternativas: buscarAlternativas.all(questao.id),
        textos_base: buscarTextosBase.all(questao.id)
    }));
}

function iniciarSessao(dados = {}) {
    const tipo = ['estudo', 'simulado', 'revisao'].includes(dados.tipo)
        ? dados.tipo
        : 'estudo';

    const quantidade = Number.isInteger(dados.quantidade) && dados.quantidade > 0
        ? Math.min(dados.quantidade, 200)
        : 10;

    const filtros = {
        modo: dados.modo || (tipo === 'revisao' ? 'revisao' : 'todas'),
        disciplinas: normalizarLista(dados.disciplinas),
        assuntos: normalizarLista(dados.assuntos),
        tipo: typeof dados.tipoQuestao === 'string'
            ? dados.tipoQuestao.trim()
            : '',
        banca: typeof dados.banca === 'string' ? dados.banca.trim() : '',
        ano: dados.ano ?? '',
        secao: typeof dados.secao === 'string' ? dados.secao.trim() : '',
        busca: typeof dados.busca === 'string' ? dados.busca.trim() : '',
        provaId: Number.parseInt(dados.provaId, 10) || null,
        cargo: typeof dados.cargo === 'string' ? dados.cargo.trim() : '',
        orgao: typeof dados.orgao === 'string' ? dados.orgao.trim() : '',
        dificuldade: typeof dados.dificuldade === 'string'
            ? dados.dificuldade.trim()
            : '',
        favoritas: dados.favoritas === true
            || dados.favoritas === 1
            || dados.favoritas === '1'
            || dados.favoritas === 'true',
        ordem: dados.ordem === 'original' ? 'original' : 'aleatoria',
        questaoIds: Array.isArray(dados.questaoIds)
            ? dados.questaoIds.filter(Number.isInteger)
            : []
    };

    const questoes = buscarQuestoesParaSessao(filtros, quantidade);

    if (questoes.length === 0) {
        throw new Error(
            'Não há questões disponíveis com esses filtros. '
            + 'Ajuste as opções ou importe novas questões.'
        );
    }

    const resultado = db.prepare(`
        INSERT INTO sessoes (tipo, configuracao, total_questoes)
        VALUES (?, ?, ?)
    `).run(
        tipo,
        JSON.stringify(filtros),
        questoes.length
    );

    return {
        sessaoId: Number(resultado.lastInsertRowid),
        tipo,
        questoes
    };
}

function atualizarRevisao(questaoId, acertou) {
    const revisaoAtual = db.prepare(`
        SELECT * FROM revisoes WHERE questao_id = ?
    `).get(questaoId);

    const acertosSeguidos = acertou
        ? (revisaoAtual?.acertos_seguidos || 0) + 1
        : 0;

    const intervalo = acertou
        ? INTERVALOS_REVISAO[
            Math.min(acertosSeguidos - 1, INTERVALOS_REVISAO.length - 1)
        ]
        : 1;

    db.prepare(`
        INSERT INTO revisoes (
            questao_id,
            proxima_revisao,
            intervalo_dias,
            acertos_seguidos,
            total_revisoes,
            ultima_revisao
        ) VALUES (?, ?, ?, ?, 1, datetime('now'))
        ON CONFLICT(questao_id) DO UPDATE SET
            proxima_revisao = excluded.proxima_revisao,
            intervalo_dias = excluded.intervalo_dias,
            acertos_seguidos = excluded.acertos_seguidos,
            total_revisoes = revisoes.total_revisoes + 1,
            ultima_revisao = datetime('now')
    `).run(
        questaoId,
        adicionarDias(intervalo),
        intervalo,
        acertosSeguidos
    );

    return {
        intervalo,
        acertosSeguidos,
        proximaRevisao: adicionarDias(intervalo)
    };
}

function responderSessao(dados = {}) {
    const sessaoId = dados.sessaoId;
    const questaoId = dados.questaoId;
    const resposta = typeof dados.resposta === 'string'
        ? dados.resposta.trim()
        : '';

    if (!Number.isInteger(sessaoId) || !Number.isInteger(questaoId)) {
        throw new Error('Sessão ou questão inválida.');
    }

    const sessao = db.prepare(`
        SELECT id, tipo, finalizada_em FROM sessoes WHERE id = ?
    `).get(sessaoId);

    if (!sessao) {
        throw new Error('Sessão não encontrada.');
    }

    if (sessao.finalizada_em) {
        throw new Error('Esta sessão já foi finalizada.');
    }

    const questao = db.prepare(`
        SELECT id, gabarito, tipo, status FROM questoes WHERE id = ?
    `).get(questaoId);

    if (!questao) {
        throw new Error('Questão não encontrada.');
    }

    if (
        questao.status !== 'valida' ||
        questao.gabarito === null ||
        questao.gabarito === undefined
    ) {
        throw new Error('Esta questão não está disponível para resolução.');
    }

    if (questao.tipo === 'certo_errado') {
        if (!['Certo', 'Errado'].includes(resposta)) {
            throw new Error('Resposta inválida.');
        }
    } else {
        const alternativa = db.prepare(`
            SELECT 1 FROM alternativas
            WHERE questao_id = ? AND letra = ?
        `).get(questaoId, resposta);

        if (!alternativa) {
            throw new Error('Resposta inválida.');
        }
    }

    const jaRespondida = db.prepare(`
        SELECT 1 FROM sessoes_questoes
        WHERE sessao_id = ? AND questao_id = ?
    `).get(sessaoId, questaoId);

    if (jaRespondida) {
        throw new Error('Esta questão já foi respondida nesta sessão.');
    }

    const correta = questao.gabarito === resposta;

    const tempoSegundos = Number.isFinite(dados.tempoSegundos)
        ? Math.max(0, Math.min(3600, Math.round(dados.tempoSegundos)))
        : null;

    const transacao = db.transaction(() => {
        const tipoErro = typeof dados.tipoErro === 'string'
            ? dados.tipoErro.trim()
            : null;

        db.prepare(`
            INSERT INTO tentativas (questao_id, resposta, correta, tipo_erro)
            VALUES (?, ?, ?, ?)
        `).run(
            questaoId,
            resposta,
            correta ? 1 : 0,
            tipoErro
        );

        db.prepare(`
            INSERT INTO sessoes_questoes (
                sessao_id, questao_id, resposta, correta, tempo_segundos
            ) VALUES (?, ?, ?, ?, ?)
        `).run(
            sessaoId,
            questaoId,
            resposta,
            correta ? 1 : 0,
            tempoSegundos
        );

        const revisao = atualizarRevisao(questaoId, correta);
        dados._revisao = revisao;
    });

    transacao();

    return {
        correta,
        gabarito: sessao.tipo === 'simulado' ? null : questao.gabarito,
        revisao: dados._revisao || null
    };
}

function finalizarSessao(dados = {}) {
    const sessaoId = dados.sessaoId;

    if (!Number.isInteger(sessaoId)) {
        throw new Error('Sessão inválida.');
    }

    const sessao = db.prepare(`
        SELECT * FROM sessoes WHERE id = ?
    `).get(sessaoId);

    if (!sessao) {
        throw new Error('Sessão não encontrada.');
    }

    const total = db.prepare(`
        SELECT
            COUNT(*) AS respondidas,
            COALESCE(SUM(correta), 0) AS acertos
        FROM sessoes_questoes
        WHERE sessao_id = ?
    `).get(sessaoId);

    const duracao = Number.isInteger(dados.duracaoSegundos)
        ? Math.max(0, Math.round(dados.duracaoSegundos))
        : null;

    if (!sessao.finalizada_em) {
        db.prepare(`
            UPDATE sessoes
            SET duracao_segundos = ?,
                finalizada_em = CURRENT_TIMESTAMP
            WHERE id = ?
        `).run(duracao, sessaoId);
    }

    const porDisciplina = db.prepare(`
        SELECT
            q.disciplina,
            COUNT(*) AS respondidas,
            COALESCE(SUM(sq.correta), 0) AS acertos
        FROM sessoes_questoes sq
        INNER JOIN questoes q ON q.id = sq.questao_id
        WHERE sq.sessao_id = ?
        GROUP BY q.disciplina
        ORDER BY q.disciplina
    `).all(sessaoId).map(item => ({
        ...item,
        aproveitamento: item.respondidas > 0
            ? Math.round((100 * item.acertos) / item.respondidas)
            : 0
    }));

    const porTipo = db.prepare(`
        SELECT q.tipo,
            COUNT(*) AS respondidas,
            COALESCE(SUM(sq.correta), 0) AS acertos
        FROM sessoes_questoes sq
        INNER JOIN questoes q ON q.id = sq.questao_id
        WHERE sq.sessao_id = ?
        GROUP BY q.tipo
    `).all(sessaoId);

    const ce = porTipo.find(item => item.tipo === 'certo_errado') || { respondidas: 0, acertos: 0 };
    const errosCertoErrado = ce.respondidas - ce.acertos;
    const liquido = total.acertos - errosCertoErrado;

    return {
        sessaoId,
        tipo: sessao.tipo,
        totalQuestoes: sessao.total_questoes,
        respondidas: total.respondidas,
        acertos: total.acertos,
        erros: total.respondidas - total.acertos,
        emBranco: Math.max(0, sessao.total_questoes - total.respondidas),
        aproveitamento: total.respondidas > 0
            ? Math.round((100 * total.acertos) / total.respondidas)
            : 0,
        penalidade: {
            acertosCertoErrado: ce.acertos,
            errosCertoErrado,
            liquido,
            aproveitamentoAjustado: total.respondidas > 0
                ? Math.max(0, Math.round((100 * liquido) / total.respondidas))
                : 0
        },
        duracaoSegundos: duracao,
        porDisciplina
    };
}

function obterRevisaoSessao(sessaoId) {
    if (!Number.isInteger(sessaoId)) {
        throw new Error('Sessão inválida.');
    }

    const itens = db.prepare(`
        SELECT
            sq.questao_id,
            sq.resposta,
            sq.correta,
            sq.tempo_segundos,
            (
                SELECT a.texto FROM anotacoes a
                WHERE a.questao_id = sq.questao_id
            ) AS anotacao,
            q.disciplina,
            q.assunto,
            q.enunciado,
            q.tipo,
            q.gabarito,
            q.comentario,
            (
                SELECT sq2.resposta
                FROM sessoes_questoes sq2
                WHERE sq2.questao_id = sq.questao_id
                  AND sq2.correta = 0
                GROUP BY sq2.resposta
                ORDER BY COUNT(*) DESC
                LIMIT 1
            ) AS alternativa_mais_errada
        FROM sessoes_questoes sq
        INNER JOIN questoes q ON q.id = sq.questao_id
        WHERE sq.sessao_id = ?
        ORDER BY sq.id
    `).all(sessaoId);

    const buscarAlternativas = db.prepare(`
        SELECT letra, texto FROM alternativas
        WHERE questao_id = ? ORDER BY letra
    `);

    return itens.map(item => ({
        ...item,
        assunto: item.assunto || 'Geral',
        alternativas: buscarAlternativas.all(item.questao_id)
    }));
}

function calcularSequenciaEstudo() {
    const dias = db.prepare(`
        SELECT DISTINCT date(respondida_em, 'localtime') AS dia
        FROM tentativas
        ORDER BY dia DESC
    `).all().map(linha => linha.dia);

    if (dias.length === 0) return 0;

    const hoje = dataLocalISO();
    const ontem = adicionarDias(-1);

    if (dias[0] !== hoje && dias[0] !== ontem) return 0;

    let sequencia = 1;
    let referencia = new Date(`${dias[0]}T12:00:00`);

    for (let indice = 1; indice < dias.length; indice++) {
        const anterior = new Date(referencia);
        anterior.setDate(anterior.getDate() - 1);

        if (dias[indice] !== dataLocalISO(anterior)) break;

        sequencia++;
        referencia = anterior;
    }

    return sequencia;
}

function obterPainelEstudo() {
    const estatisticas = obterEstatisticas({ incluirPorAssunto: false });
    const hoje = dataLocalISO();

    const revisoes = db.prepare(`
        SELECT
            COUNT(*) AS pendentes,
            COALESCE(SUM(CASE WHEN ${CONDICAO_REVISAO_PENDENTE} THEN 1 ELSE 0 END), 0) AS hoje
        FROM revisoes r
        INNER JOIN questoes q ON q.id = r.questao_id
        WHERE ${FILTRO_QUESTAO_VALIDA}
    `).get(hoje);

    const respondidasHoje = db.prepare(`
        SELECT COUNT(*) AS total FROM tentativas
        WHERE date(respondida_em, 'localtime') = ?
    `).get(hoje).total;

    const constancia = db.prepare(`
        SELECT
            date(respondida_em, 'localtime') AS dia,
            COUNT(*) AS total
        FROM tentativas
        WHERE date(respondida_em, 'localtime')
            >= date('now', 'localtime', '-83 day')
        GROUP BY dia
        ORDER BY dia
    `).all();

    const sessoes = db.prepare(`
        SELECT
            s.id,
            s.tipo,
            s.total_questoes,
            s.duracao_segundos,
            s.iniciada_em,
            s.finalizada_em,
            COUNT(sq.id) AS respondidas,
            COALESCE(SUM(sq.correta), 0) AS acertos
        FROM sessoes s
        LEFT JOIN sessoes_questoes sq ON sq.sessao_id = s.id
        GROUP BY s.id
        ORDER BY s.id DESC
        LIMIT 8
    `).all().map(item => ({
        ...item,
        aproveitamento: item.respondidas > 0
            ? Math.round((100 * item.acertos) / item.respondidas)
            : 0
    }));

    // Só assuntos com tentativas entram como pontos fracos; o agrupamento
    // olha apenas as questões respondidas, não as 241 mil do acervo.
    const pontosFracos = db.prepare(`
        WITH ultima_tentativa AS (
            SELECT t.*
            FROM tentativas t
            INNER JOIN (
                SELECT questao_id, MAX(id) AS ultimo_id
                FROM tentativas
                GROUP BY questao_id
            ) u ON t.id = u.ultimo_id
        )
        SELECT
            q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            COUNT(DISTINCT q.id) AS totalQuestoes,
            COUNT(t.id) AS respondidas,
            COALESCE(SUM(t.correta), 0) AS acertos,
            COUNT(t.id) - COALESCE(SUM(t.correta), 0) AS erros,
            COALESCE(
                ROUND(100.0 * SUM(t.correta) / NULLIF(COUNT(t.id), 0), 1),
                0
            ) AS aproveitamento
        FROM ultima_tentativa t
        INNER JOIN questoes q ON q.id = t.questao_id
        WHERE q.status = 'valida'
          AND q.tipo != 'discursiva'
          AND q.gabarito IS NOT NULL
        GROUP BY q.disciplina, COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral')
        HAVING respondidas >= 2 AND aproveitamento < 60
        ORDER BY aproveitamento ASC, q.disciplina ASC, assunto ASC
        LIMIT 6
    `).all();

    return {
        estatisticas,
        revisoes: {
            pendentes: revisoes.pendentes,
            hoje: revisoes.hoje
        },
        respondidasHoje,
        sequencia: calcularSequenciaEstudo(),
        constancia,
        sessoes,
        pontosFracos
    };
}

function contarRevisoesPendentesHoje() {
    if (!db) return 0;

    try {
        const linha = db.prepare(`
            SELECT COUNT(*) AS total
            FROM revisoes r
            INNER JOIN questoes q ON q.id = r.questao_id
            WHERE ${FILTRO_QUESTAO_VALIDA}
              AND ${CONDICAO_REVISAO_PENDENTE}
        `).get(dataLocalISO());

        return (linha && linha.total) || 0;
    } catch (erro) {
        return 0;
    }
}

function listarRevisoesPendentes({ incluirFuturas = false } = {}) {
    const filtroData = incluirFuturas
        ? ''
        : `AND ${CONDICAO_REVISAO_PENDENTE}`;

    const params = incluirFuturas ? [] : [dataLocalISO()];

    return db.prepare(`
        SELECT
            q.id,
            q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            q.enunciado,
            q.tipo,
            q.banca,
            q.ano,
            q.secao,
            q.comentario,
            q.dificuldade_usuario,
            COALESCE(p.cargo, q.cargo) AS cargo,
            COALESCE(p.instituicao, q.orgao) AS instituicao,
            EXISTS (
                SELECT 1 FROM favoritos f
                WHERE f.questao_id = q.id
            ) AS favorita,
            r.proxima_revisao,
            r.intervalo_dias,
            r.acertos_seguidos,
            r.total_revisoes,
            (
                SELECT t.correta FROM tentativas t
                WHERE t.questao_id = q.id
                ORDER BY t.id DESC LIMIT 1
            ) AS ultimo_resultado
        FROM revisoes r
        INNER JOIN questoes q ON q.id = r.questao_id
        LEFT JOIN provas p ON p.id = q.prova_id
        WHERE ${FILTRO_QUESTAO_VALIDA}
        ${filtroData}
        ORDER BY r.proxima_revisao ASC, q.disciplina
    `).all(...params);
}

// ======================================================
// MATERIAIS DE ESTUDO
// ======================================================

const TIPOS_MATERIAL = ['livro', 'dicionario', 'manual', 'outro'];

function serializarSumario(sumario) {
    return JSON.stringify(Array.isArray(sumario) ? sumario : []);
}

function lerSumario(valor) {
    try {
        const lista = JSON.parse(valor || '[]');
        return Array.isArray(lista) ? lista : [];
    } catch {
        return [];
    }
}

function cadastrarMaterial(dados) {
    if (!dados || typeof dados.titulo !== 'string' || !dados.titulo.trim()) {
        throw new Error('Informe um título para o material.');
    }

    const tipo = TIPOS_MATERIAL.includes(dados.tipo) ? dados.tipo : 'outro';
    const paginas = Array.isArray(dados.paginas) ? dados.paginas : [];

    const transacao = db.transaction(() => {
        const resultado = db.prepare(`
            INSERT INTO materiais (
                titulo,
                tipo,
                disciplina,
                nome_arquivo,
                caminho,
                total_paginas,
                sumario
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
            dados.titulo.trim(),
            tipo,
            typeof dados.disciplina === 'string' && dados.disciplina.trim()
                ? dados.disciplina.trim()
                : null,
            dados.nome_arquivo || dados.titulo.trim(),
            dados.caminho || null,
            paginas.length,
            serializarSumario(dados.sumario)
        );

        const id = Number(resultado.lastInsertRowid);

        const inserirPagina = db.prepare(`
            INSERT INTO material_paginas (material_id, numero, texto)
            VALUES (?, ?, ?)
        `);

        paginas.forEach((pagina, indice) => {
            inserirPagina.run(
                id,
                Number(pagina?.numero) || indice + 1,
                String(pagina?.texto ?? '')
            );
        });

        return { id, total_paginas: paginas.length };
    });

    return transacao();
}

function listarMateriais() {
    return db.prepare(`
        SELECT
            m.*,
            (
                SELECT COUNT(*)
                FROM material_paginas p
                WHERE p.material_id = m.id
                AND TRIM(COALESCE(p.texto, '')) != ''
            ) AS paginas_com_texto
        FROM materiais m
        ORDER BY m.id DESC
    `).all();
}

function obterMaterial(id) {
    const material = db.prepare(`
        SELECT
            m.*,
            (
                SELECT COUNT(*)
                FROM material_paginas p
                WHERE p.material_id = m.id
                AND TRIM(COALESCE(p.texto, '')) != ''
            ) AS paginas_com_texto
        FROM materiais m
        WHERE m.id = ?
    `).get(id);

    if (!material) {
        throw new Error('Material não encontrado.');
    }

    return {
        ...material,
        sumario: lerSumario(material.sumario)
    };
}

function obterPaginaMaterial(id, numero) {
    const material = obterMaterial(id);
    const pagina = db.prepare(`
        SELECT numero, texto
        FROM material_paginas
        WHERE material_id = ? AND numero = ?
    `).get(id, numero);

    return {
        numero,
        texto: pagina?.texto || '',
        total_paginas: material.total_paginas,
        tipo_arquivo: path.extname(material.nome_arquivo || '').toLowerCase()
    };
}

function buscarNoMaterial(id, termo) {
    const busca = String(termo || '').trim();

    if (busca.length < 2) return [];

    return db.prepare(`
        SELECT numero, texto
        FROM material_paginas
        WHERE material_id = ? AND texto LIKE ?
        ORDER BY numero
        LIMIT 80
    `).all(id, `%${busca}%`).map(pagina => ({
        numero: pagina.numero,
        texto: pagina.texto || ''
    }));
}

function extrairAlternativasDoBloco(bloco) {
    const regex = /(?:^|\n)\s*(?:\(([A-E])\)|([A-E])\s*[\).\-–—])\s+([\s\S]*?)(?=\n\s*(?:\([A-E]\)|[A-E]\s*[\).\-–—])\s+|$)/gi;
    const alternativas = [];

    for (const encontrado of String(bloco || '').matchAll(regex)) {
        const letra = (encontrado[1] || encontrado[2] || '').toUpperCase();
        const texto = String(encontrado[3] || '').replace(/\s+/g, ' ').trim();

        if (letra && texto) {
            alternativas.push({ letra, texto });
        }
    }

    return alternativas;
}

function extrairQuestoesMaterial(id) {
    const material = obterMaterial(id);
    const paginas = db.prepare(`
        SELECT numero, texto
        FROM material_paginas
        WHERE material_id = ?
        ORDER BY numero
    `).all(id);

    const inicios = [];
    let deslocamento = 0;

    for (const pagina of paginas) {
        inicios.push({ numero: pagina.numero, inicio: deslocamento });
        deslocamento += String(pagina.texto || '').length + 1;
    }

    const texto = paginas
        .map(pagina => String(pagina.texto || ''))
        .join('\n');

    const paginaDoIndice = indice => {
        let numero = paginas[0]?.numero || 1;

        for (const item of inicios) {
            if (item.inicio <= indice) numero = item.numero;
        }

        return numero;
    };

    const marcador = /(?:^|\n)\s*(?:QUEST[ÃA]O|QUESTAO)?\s*(\d{1,3})\s*[\).\-–—]\s+/gi;
    const marcadores = [...texto.matchAll(marcador)];
    const questoes = [];

    for (let indice = 0; indice < marcadores.length; indice++) {
        const atual = marcadores[indice];
        const inicio = atual.index + atual[0].length;
        const fim = indice + 1 < marcadores.length
            ? marcadores[indice + 1].index
            : texto.length;
        const bloco = texto.slice(inicio, fim).trim();

        if (bloco.length < 40) continue;

        const alternativas = extrairAlternativasDoBloco(bloco);

        if (alternativas.length < 2) continue;

        const primeiraAlternativa = bloco.search(
            /\n\s*(?:\([A-E]\)|[A-E]\s*[\).\-–—])\s+/
        );
        const enunciado = (primeiraAlternativa >= 0
            ? bloco.slice(0, primeiraAlternativa)
            : bloco
        ).replace(/\s+/g, ' ').trim();

        if (enunciado.length < 20) continue;

        questoes.push({
            numero: Number(atual[1]),
            pagina: paginaDoIndice(inicio),
            enunciado: enunciado.slice(0, 4000),
            alternativas: alternativas.slice(0, 5)
        });

        if (questoes.length >= 100) break;
    }

    return {
        material: {
            id: material.id,
            titulo: material.titulo,
            disciplina: material.disciplina
        },
        questoes
    };
}

function criarTrechoMaterial(texto, palavra) {
    const conteudo = String(texto || '');
    const indice = conteudo.toLowerCase().indexOf(String(palavra || '').toLowerCase());

    if (indice < 0) return conteudo.slice(0, 220).replace(/\s+/g, ' ').trim();

    const inicio = Math.max(0, indice - 100);
    const fim = Math.min(conteudo.length, indice + String(palavra).length + 140);

    return `${inicio > 0 ? '…' : ''}${conteudo.slice(inicio, fim).replace(/\s+/g, ' ').trim()}${fim < conteudo.length ? '…' : ''}`;
}

function mapearDisciplinasMaterial(id, disciplinas) {
    obterMaterial(id);

    const termos = Array.isArray(disciplinas)
        ? [...new Set(disciplinas.map(item => String(item || '').trim()).filter(Boolean))]
            .slice(0, 40)
        : [];
    const paginas = db.prepare(`
        SELECT numero, texto
        FROM material_paginas
        WHERE material_id = ?
        ORDER BY numero
    `).all(id);

    return termos.map(disciplina => {
        const palavras = disciplina
            .split(/\s+/)
            .map(palavra => palavra.replace(/[^\p{L}\p{N}]/gu, ''))
            .filter(palavra => palavra.length >= 4);
        const chaves = palavras.length > 0 ? palavras : [disciplina];
        const encontradas = [];

        for (const pagina of paginas) {
            const texto = String(pagina.texto || '');
            const minusculo = texto.toLowerCase();
            const chave = chaves.find(palavra =>
                minusculo.includes(palavra.toLowerCase())
            );

            if (chave) {
                encontradas.push({
                    numero: pagina.numero,
                    trecho: criarTrechoMaterial(texto, chave)
                });
            }

            if (encontradas.length >= 30) break;
        }

        return { disciplina, paginas: encontradas };
    }).filter(grupo => grupo.paginas.length > 0);
}

function atualizarMaterial(id, dados) {
    const material = obterMaterial(id);
    const tipo = TIPOS_MATERIAL.includes(dados?.tipo)
        ? dados.tipo
        : material.tipo;

    const novoCaminho = typeof dados?.caminho === 'string' && dados.caminho.trim()
        ? path.resolve(dados.caminho.trim())
        : material.caminho;
    const novoNomeArquivo = typeof dados?.nome_arquivo === 'string' && dados.nome_arquivo.trim()
        ? dados.nome_arquivo.trim()
        : (novoCaminho ? path.basename(novoCaminho) : material.nome_arquivo);

    db.prepare(`
        UPDATE materiais SET
            titulo = ?,
            tipo = ?,
            disciplina = ?,
            caminho = ?,
            nome_arquivo = ?
        WHERE id = ?
    `).run(
        typeof dados?.titulo === 'string' && dados.titulo.trim()
            ? dados.titulo.trim()
            : material.titulo,
        tipo,
        typeof dados?.disciplina === 'string' && dados.disciplina.trim()
            ? dados.disciplina.trim()
            : null,
        novoCaminho,
        novoNomeArquivo,
        id
    );

    return obterMaterial(id);
}

function excluirMaterial(id) {
    const resultado = db.prepare(
        'DELETE FROM materiais WHERE id = ?'
    ).run(id);

    if (resultado.changes === 0) {
        throw new Error('Material não encontrado.');
    }

    return { id };
}

function substituirPaginasMaterial(id, paginas, sumario = null) {
    obterMaterial(id);

    if (!Array.isArray(paginas) || paginas.length === 0) {
        throw new Error('O material não possui páginas para atualizar.');
    }

    const transacao = db.transaction(() => {
        db.prepare(
            'DELETE FROM material_paginas WHERE material_id = ?'
        ).run(id);

        const inserirPagina = db.prepare(`
            INSERT INTO material_paginas (material_id, numero, texto)
            VALUES (?, ?, ?)
        `);

        paginas.forEach((pagina, indice) => {
            inserirPagina.run(
                id,
                Number(pagina?.numero) || indice + 1,
                String(pagina?.texto ?? '')
            );
        });

        if (Array.isArray(sumario)) {
            db.prepare(`
                UPDATE materiais
                SET total_paginas = ?, sumario = ?
                WHERE id = ?
            `).run(paginas.length, serializarSumario(sumario), id);
        } else {
            db.prepare(
                'UPDATE materiais SET total_paginas = ? WHERE id = ?'
            ).run(paginas.length, id);
        }

        return obterMaterial(id);
    });

    return transacao();
}

// ======================================================
// ANOTAÇÕES, EXPORTAÇÃO DE ERROS E BACKUP
// ======================================================

function salvarAnotacao(questaoId, texto) {
    if (!Number.isInteger(questaoId)) {
        throw new Error('Questão inválida.');
    }

    const limpo = typeof texto === 'string' ? texto.trim() : '';

    if (!limpo) {
        db.prepare('DELETE FROM anotacoes WHERE questao_id = ?')
            .run(questaoId);

        return { questaoId, texto: '' };
    }

    db.prepare(`
        INSERT INTO anotacoes (questao_id, texto, atualizada_em)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(questao_id) DO UPDATE SET
            texto = excluded.texto,
            atualizada_em = CURRENT_TIMESTAMP
    `).run(questaoId, limpo);

    return { questaoId, texto: limpo };
}

// Questões cuja última tentativa foi um erro.
function listarQuestoesComErro(limite = 400) {
    const total = Number.isInteger(limite)
        ? Math.max(1, Math.min(limite, 1000))
        : 400;

    // Parte das tentativas (tabela pequena) em vez de varrer todo o acervo.
    const questoes = db.prepare(`
        WITH ultima_tentativa AS (
            SELECT t.*
            FROM tentativas t
            INNER JOIN (
                SELECT questao_id, MAX(id) AS ultimo_id
                FROM tentativas
                GROUP BY questao_id
            ) u ON t.id = u.ultimo_id
        )
        SELECT
            q.id,
            q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            q.enunciado,
            q.tipo,
            q.gabarito,
            q.banca,
            q.ano,
            q.secao,
            ut.resposta AS ultima_resposta,
            (
                SELECT COUNT(*) FROM tentativas t
                WHERE t.questao_id = q.id AND t.correta = 0
            ) AS erros
        FROM ultima_tentativa ut
        INNER JOIN questoes q ON q.id = ut.questao_id
        WHERE ut.correta = 0
          AND ${FILTRO_QUESTAO_VALIDA}
        ORDER BY q.disciplina, assunto, q.id
        LIMIT ?
    `).all(total);

    const buscarAlternativas = db.prepare(`
        SELECT letra, texto FROM alternativas
        WHERE questao_id = ? ORDER BY letra
    `);

    const buscarAnotacao = db.prepare(
        'SELECT texto FROM anotacoes WHERE questao_id = ?'
    );

    return questoes.map(questao => ({
        ...questao,
        alternativas: buscarAlternativas.all(questao.id),
        anotacao: buscarAnotacao.get(questao.id)?.texto || ''
    }));
}

function alternarFavorito(questaoId) {
    if (!Number.isInteger(questaoId)) {
        throw new Error('Questão inválida.');
    }

    const existe = db.prepare('SELECT 1 AS x FROM questoes WHERE id = ?')
        .get(questaoId);

    if (!existe) throw new Error('Questão não encontrada.');

    const favorita = db.prepare(
        'SELECT 1 AS x FROM favoritos WHERE questao_id = ?'
    ).get(questaoId);

    if (favorita) {
        db.prepare('DELETE FROM favoritos WHERE questao_id = ?').run(questaoId);
        return { questaoId, favorita: 0 };
    }

    db.prepare('INSERT INTO favoritos (questao_id) VALUES (?)').run(questaoId);
    return { questaoId, favorita: 1 };
}

async function criarBackup(caminho) {
    if (typeof caminho !== 'string' || !caminho.trim()) {
        throw new Error('Caminho de backup inválido.');
    }

    const destino = caminho.trim();

    // O arquivo de backup guarda acervo e usuário juntos (formato antigo).
    await db.backup(destino);

    const backup = new Database(destino);
    try {
        backup.pragma('journal_mode = DELETE');
        backup.pragma('foreign_keys = OFF');
        backup.exec(sqlUsuario(SQL_TABELAS_USUARIO, ''));

        for (const tabela of TABELAS_USUARIO) {
            const colunas = colunasDaTabela(db, 'usuario', tabela);
            if (colunas.length === 0) continue;
            const lista = colunas.map(nome => `"${nome}"`).join(', ');
            const linhas = db.prepare(
                `SELECT ${lista} FROM usuario."${tabela}"`
            ).all();
            if (linhas.length === 0) continue;

            const inserir = backup.prepare(
                `INSERT INTO "${tabela}" (${lista}) VALUES (${colunas.map(() => '?').join(', ')})`
            );
            const gravar = backup.transaction(listaDeLinhas => {
                for (const linha of listaDeLinhas) {
                    inserir.run(colunas.map(nome => linha[nome]));
                }
            });
            gravar(linhas);
        }

        backup.exec(sqlUsuario(SQL_INDICES_USUARIO, ''));
    } finally {
        backup.close();
    }

    return destino;
}

async function criarBackupUsuario(caminho) {
    if (typeof caminho !== 'string' || !caminho.trim()) {
        throw new Error('Caminho de backup inválido.');
    }

    const destino = caminho.trim();

    // Guarda só o usuario.db; o acervo.db pode ser recriado.
    await db.backup(destino, { attached: 'usuario' });

    return destino;
}

function checkpointBanco() {
    if (!db) return;
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch (erro) {}
}

function encerrarBanco() {
    if (!db) return;

    try {
        db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (erro) {}

    try {
        db.pragma('usuario.wal_checkpoint(TRUNCATE)');
    } catch (erro) {}

    try {
        db.pragma('optimize');
    } catch (erro) {}

    try {
        db.close();
    } catch (erro) {}

    db = null;
}

function buscarQuestoesTexto(termo, limite = 50) {
    const limpo = String(termo || '').trim();

    if (!limpo) return [];

    let ids = [];

    // FTS5 para termos com 3 ou mais caracteres; LIKE só para prefixos curtos.
    if (limpo.length < 3) {
        ids = db.prepare(`
            SELECT id FROM questoes
            WHERE enunciado LIKE ?
            LIMIT ?
        `).all('%' + limpo + '%', limite).map(linha => linha.id);
    } else {
        try {
            ids = db.prepare(`
                SELECT rowid AS id
                FROM questoes_fts
                WHERE questoes_fts MATCH ?
                LIMIT ?
            `).all(limpo + '*', limite).map(linha => linha.id);
        } catch (erro) {
            ids = [];
        }

        if (ids.length === 0) {
            ids = db.prepare(`
                SELECT id FROM questoes
                WHERE enunciado LIKE ?
                LIMIT ?
            `).all('%' + limpo + '%', limite).map(linha => linha.id);
        }
    }

    if (ids.length === 0) return [];

    const placeholders = ids.map(() => '?').join(',');

    return db.prepare(`
        SELECT * FROM questoes WHERE id IN (${placeholders})
    `).all(...ids);
}

function exportarQuestoesParaCSV(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return '';

    const placeholders = ids.map(() => '?').join(',');
    const questoes = db.prepare(`
        SELECT id, disciplina, assunto, enunciado, gabarito, tipo,
               banca, ano, status
        FROM questoes
        WHERE id IN (${placeholders})
    `).all(...ids);

    const linhas = ['id;disciplina;assunto;enunciado;gabarito;tipo;banca;ano;status'];

    questoes.forEach(q => {
        const enunciado = String(q.enunciado || '')
            .replace(/\r?\n/g, ' ')
            .replace(/;/g, ',');
        linhas.push([
            q.id,
            q.disciplina || '',
            q.assunto || '',
            enunciado,
            q.gabarito || '',
            q.tipo || '',
            q.banca || '',
            q.ano || '',
            q.status || ''
        ].join(';'));
    });

    return linhas.join('\n');
}

function classificarErro(questaoId, tipoErro) {
    db.prepare(`
        UPDATE tentativas
        SET tipo_erro = ?
        WHERE id = (
            SELECT id FROM tentativas
            WHERE questao_id = ?
            ORDER BY id DESC
            LIMIT 1
        )
    `).run(tipoErro, questaoId);

    return true;
}

function obterAtividadeDiaria(dias = 90) {
    return db.prepare(`
        SELECT
            date(respondida_em, 'localtime') AS dia,
            COUNT(*) AS total
        FROM tentativas
        WHERE respondida_em >= datetime('now', '-${Number(dias)} days')
        GROUP BY date(respondida_em, 'localtime')
        ORDER BY dia
    `).all();
}

function avaliarDificuldadeQuestao(id, nivel) {
    db.prepare(
        'UPDATE questoes SET dificuldade_usuario = ? WHERE id = ?'
    ).run(nivel, id);
    return true;
}

function atualizarTagsQuestao(id, tags) {
    db.prepare('UPDATE questoes SET tags = ? WHERE id = ?').run(tags, id);
    return true;
}

function obterQuestoesPorIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(',');
    const questoes = db.prepare(
        `SELECT q.*,
            EXISTS (
                SELECT 1 FROM favoritos f
                WHERE f.questao_id = q.id
            ) AS favorita
         FROM questoes q
         WHERE q.id IN (${placeholders})`
    ).all(...ids);

    const buscarAlternativas = db.prepare(`
        SELECT letra, texto FROM alternativas WHERE questao_id = ? ORDER BY letra
    `);
    const buscarTextosBase = db.prepare(`
        SELECT tb.id, tb.titulo, tb.conteudo
        FROM textos_base tb
        JOIN questoes_textos_base qtb ON qtb.texto_base_id = tb.id
        WHERE qtb.questao_id = ?
        ORDER BY tb.id
    `);

    return questoes.map(questao => ({
        ...questao,
        alternativas: buscarAlternativas.all(questao.id),
        textos_base: buscarTextosBase.all(questao.id)
    }));
}

function listarQuestoesParaSemantica() {
    return db.prepare('SELECT id, enunciado FROM questoes').all();
}

function obterDificuldadeQuestoes() {
    return db.prepare(`
        SELECT
            questao_id,
            COUNT(*) AS total,
            SUM(correta) AS acertos
        FROM tentativas
        GROUP BY questao_id
    `).all();
}

function obterErrosPorTipo() {
    return db.prepare(`
        SELECT
            COALESCE(tipo_erro, 'nao_classificado') AS tipo,
            COUNT(*) AS total
        FROM tentativas
        WHERE correta = 0
        GROUP BY COALESCE(tipo_erro, 'nao_classificado')
        ORDER BY total DESC
    `).all();
}

// ======================================================
// SAÚDE DO BANCO E DUPLICIDADE
// ======================================================

function carregarAssinaturasAlternativas() {
    const alternativasPorQuestao = new Map();
    const alternativas = db.prepare(`
        SELECT questao_id, texto FROM alternativas ORDER BY questao_id, letra
    `).all();

    for (const item of alternativas) {
        if (!alternativasPorQuestao.has(item.questao_id)) {
            alternativasPorQuestao.set(item.questao_id, []);
        }
        alternativasPorQuestao.get(item.questao_id)
            .push(normalizarTextoDuplicidade(item.texto));
    }

    return alternativasPorQuestao;
}

function encontrarDuplicadas() {
    const linhas = db.prepare(`
        SELECT
            q.id,
            q.disciplina,
            q.enunciado,
            q.gabarito,
            (SELECT COUNT(*) FROM tentativas t WHERE t.questao_id = q.id) AS tentativas
        FROM questoes q
        ORDER BY q.id
    `).all();

    const alternativasPorQuestao = carregarAssinaturasAlternativas();
    const mapa = new Map();

    for (const linha of linhas) {
        // Só é duplicata quando enunciado, alternativas e gabarito coincidem.
        const chave = [
            normalizarDisciplina(linha.disciplina || '').toLowerCase(),
            normalizarTextoDuplicidade(linha.enunciado),
            normalizarTextoDuplicidade(linha.gabarito),
            (alternativasPorQuestao.get(linha.id) || []).join('|')
        ].join('\u0000');

        if (!mapa.has(chave)) mapa.set(chave, []);
        mapa.get(chave).push(linha);
    }

    const grupos = [];

    for (const itens of mapa.values()) {
        if (itens.length > 1) {
            grupos.push({ itens });
        }
    }

    return grupos;
}

function deduplicarQuestoes() {
    const grupos = encontrarDuplicadas();
    if (grupos.length === 0) return { removidas: 0, grupos: 0 };

    let removidas = 0;

    const comando = {
        moverTentativas: db.prepare('UPDATE tentativas SET questao_id = ? WHERE questao_id = ?'),
        moverAnotacao: db.prepare('UPDATE OR IGNORE anotacoes SET questao_id = ? WHERE questao_id = ?'),
        apagarAnotacao: db.prepare('DELETE FROM anotacoes WHERE questao_id = ?'),
        moverRevisao: db.prepare('UPDATE OR IGNORE revisoes SET questao_id = ? WHERE questao_id = ?'),
        apagarRevisao: db.prepare('DELETE FROM revisoes WHERE questao_id = ?'),
        moverSessaoQuestao: db.prepare('UPDATE OR IGNORE sessoes_questoes SET questao_id = ? WHERE questao_id = ?'),
        apagarSessaoQuestao: db.prepare('DELETE FROM sessoes_questoes WHERE questao_id = ?'),
        moverFavorito: db.prepare(`
            INSERT OR IGNORE INTO favoritos (questao_id, created_at)
            SELECT ?, created_at FROM favoritos WHERE questao_id = ?
        `),
        apagarFavorito: db.prepare('DELETE FROM favoritos WHERE questao_id = ?'),
        moverCadernoQuestao: db.prepare(`
            INSERT OR IGNORE INTO caderno_questoes (caderno_id, questao_id)
            SELECT caderno_id, ? FROM caderno_questoes WHERE questao_id = ?
        `),
        apagarCadernoQuestao: db.prepare('DELETE FROM caderno_questoes WHERE questao_id = ?'),
        apagarQuestao: db.prepare('DELETE FROM questoes WHERE id = ?')
    };

    const transacao = db.transaction(() => {
        for (const grupo of grupos) {
            const ordenados = grupo.itens.slice().sort((a, b) => {
                const ga = a.gabarito ? 1 : 0;
                const gb = b.gabarito ? 1 : 0;
                if (ga !== gb) return gb - ga;
                if (b.tentativas !== a.tentativas) return b.tentativas - a.tentativas;
                return a.id - b.id;
            });

            const keeper = ordenados[0].id;

            for (const item of ordenados.slice(1)) {
                comando.moverTentativas.run(keeper, item.id);
                comando.moverAnotacao.run(keeper, item.id);
                comando.apagarAnotacao.run(item.id);
                comando.moverRevisao.run(keeper, item.id);
                comando.apagarRevisao.run(item.id);
                comando.moverSessaoQuestao.run(keeper, item.id);
                comando.apagarSessaoQuestao.run(item.id);
                comando.moverFavorito.run(keeper, item.id);
                comando.apagarFavorito.run(item.id);
                comando.moverCadernoQuestao.run(keeper, item.id);
                comando.apagarCadernoQuestao.run(item.id);
                comando.apagarQuestao.run(item.id);
                removidas++;
            }
        }
    });

    transacao();

    return { removidas, grupos: grupos.length };
}

function auditarBanco() {
    const total = db.prepare('SELECT COUNT(*) AS n FROM questoes').get().n;
    const semGabarito = db.prepare(`
        SELECT COUNT(*) AS n FROM questoes
        WHERE gabarito IS NULL OR trim(gabarito) = ''
    `).get().n;
    const semAlternativas = db.prepare(`
        SELECT COUNT(*) AS n FROM questoes q
        WHERE q.tipo = 'multipla_escolha'
          AND NOT EXISTS (
              SELECT 1 FROM alternativas a WHERE a.questao_id = q.id
          )
    `).get().n;
    const grupos = encontrarDuplicadas();
    const duplicadas = grupos.reduce((soma, grupo) => soma + grupo.itens.length - 1, 0);

    let ftsOk = true;
    try {
        db.exec("INSERT INTO questoes_fts(questoes_fts) VALUES ('integrity-check');");
    } catch (erro) {
        ftsOk = false;
    }

    let integridadeOk = true;
    try {
        const resultado = db.pragma('integrity_check');
        integridadeOk = resultado.length === 0 || resultado[0].integrity_check === 'ok';
    } catch (erro) {
        integridadeOk = false;
    }

    return {
        total,
        semGabarito,
        semAlternativas,
        duplicadas,
        gruposDuplicados: grupos.length,
        ftsOk,
        integridadeOk
    };
}

function repararBanco() {
    const disciplinasNormalizadas = normalizarDisciplinasExistentes();

    const semGabaritoMarcadas = db.prepare(`
        UPDATE questoes
        SET status = 'sem_gabarito'
        WHERE (gabarito IS NULL OR trim(gabarito) = '')
          AND status = 'valida'
    `).run().changes;

    db.exec("INSERT INTO questoes_fts(questoes_fts) VALUES ('rebuild');");

        return { disciplinasNormalizadas, semGabaritoMarcadas, ftsReconstruido: true };
}

function listarProblemasQualidade(limite = 50) {
    const maximo = Number.isInteger(limite) && limite > 0
        ? Math.min(limite, 200)
        : 50;

    const semGabarito = db.prepare(`
        SELECT q.id, q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            q.enunciado, q.gabarito, q.tipo, q.status,
            (SELECT COUNT(*) FROM alternativas a WHERE a.questao_id = q.id) AS alternativas
        FROM questoes q
        WHERE q.gabarito IS NULL OR TRIM(q.gabarito) = ''
        ORDER BY q.id DESC
        LIMIT ?
    `).all(maximo);

    const semAlternativas = db.prepare(`
        SELECT q.id, q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            q.enunciado, q.gabarito, q.tipo, q.status,
            0 AS alternativas
        FROM questoes q
        WHERE q.tipo = 'multipla_escolha'
          AND NOT EXISTS (
              SELECT 1 FROM alternativas a WHERE a.questao_id = q.id
          )
        ORDER BY q.id DESC
        LIMIT ?
    `).all(maximo);

    const paraRevisar = db.prepare(`
        SELECT q.id, q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            q.enunciado, q.gabarito, q.tipo, q.status,
            (SELECT COUNT(*) FROM alternativas a WHERE a.questao_id = q.id) AS alternativas
        FROM questoes q
        WHERE q.status IN ('revisar', 'conferir')
        ORDER BY q.id DESC
        LIMIT ?
    `).all(maximo);

    const contagens = {
        semGabarito: db.prepare(`
            SELECT COUNT(*) AS n FROM questoes
            WHERE gabarito IS NULL OR TRIM(gabarito) = ''
        `).get().n,
        semAlternativas: db.prepare(`
            SELECT COUNT(*) AS n FROM questoes q
            WHERE q.tipo = 'multipla_escolha'
              AND NOT EXISTS (
                  SELECT 1 FROM alternativas a WHERE a.questao_id = q.id
              )
        `).get().n,
        paraRevisar: db.prepare(`
            SELECT COUNT(*) AS n FROM questoes
            WHERE status IN ('revisar', 'conferir')
        `).get().n
    };

    const linhas = db.prepare(`
        SELECT q.id, q.disciplina, q.assunto, q.tipo, q.enunciado, q.gabarito, q.status
        FROM questoes q
        ORDER BY q.id
    `).all();
    const alternativasPorQuestao = carregarAssinaturasAlternativas();
    const grupos = new Map();

    for (const linha of linhas) {
        const chave = normalizarDisciplina(linha.disciplina || '').toLowerCase()
            + '\u0000'
            + normalizarTextoDuplicidade(linha.enunciado);
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(linha);
    }

    const duplicadasAproximadas = [];

    for (const itens of grupos.values()) {
        if (itens.length < 2) continue;
        const assinaturas = new Set(itens.map(item =>
            normalizarTextoDuplicidade(item.gabarito)
            + '\u0000'
            + (alternativasPorQuestao.get(item.id) || []).join('|')
        ));
        if (assinaturas.size < 2) continue;

        duplicadasAproximadas.push({
            ids: itens.map(item => item.id).slice(0, 10),
            total: itens.length,
            enunciado: String(itens[0].enunciado || '').replace(/\s+/g, ' ').trim().slice(0, 180),
            motivo: 'Mesmo enunciado, mas gabarito ou alternativas diferentes.'
        });
        if (duplicadasAproximadas.length >= maximo) break;
    }

    // Questoes sem texto no enunciado, alternativas sem texto e indicios de
    // marcacao tipografica (negrito/sublinhado) perdida na extracao.
    const termoFormatacao = /\b(negrito|negrita|sublinhad[oa]s?|it[aá]licos?|grifad[oa]s?|em destaque|destacad[oa]s?)\b/i;
    const semTexto = [];
    const alternativasSemTexto = [];
    const semFormatacao = [];
    let totalSemTexto = 0;
    let totalAlternativasSemTexto = 0;
    let totalSemFormatacao = 0;

    for (const linha of linhas) {
        const enunciado = String(linha.enunciado ?? '');
        const curto = enunciado.replace(/\s+/g, ' ').trim();
        const alternativas = alternativasPorQuestao.get(linha.id) || [];
        const base = {
            id: linha.id,
            disciplina: linha.disciplina,
            assunto: String(linha.assunto || '').trim() || 'Geral',
            enunciado: linha.enunciado,
            gabarito: linha.gabarito,
            tipo: linha.tipo,
            status: linha.status,
            alternativas: alternativas.length
        };

        if (!curto) {
            totalSemTexto++;
            if (semTexto.length < maximo) semTexto.push(base);
            continue;
        }

        if (alternativas.some(alt => !String(alt || '').trim())) {
            totalAlternativasSemTexto++;
            if (alternativasSemTexto.length < maximo) alternativasSemTexto.push(base);
        }

        const temMarcacao = /\*\*|__|<\/?(?:b|strong|u|ins)\b/i.test(enunciado);
        const termo = curto.match(termoFormatacao);
        if (termo && !temMarcacao) {
            totalSemFormatacao++;
            if (semFormatacao.length < maximo) {
                semFormatacao.push({
                    ...base,
                    motivo: `Menciona "${termo[0]}" sem marcacao (** ou __).`
                });
            }
        }
    }

    contagens.semTexto = totalSemTexto;
    contagens.alternativasSemTexto = totalAlternativasSemTexto;
    contagens.semFormatacao = totalSemFormatacao;

    return {
        contagens,
        semGabarito,
        semAlternativas,
        semTexto,
        alternativasSemTexto,
        semFormatacao,
        paraRevisar,
        duplicadasAproximadas
    };
}

// ======================================================
// REVISÃO ESPAÇADA DE FLASHCARDS
// ======================================================

function listarRevisoesFlashcards() {
    return db.prepare(`
        SELECT *,
            date(ultima_revisao, 'localtime') AS ultima_revisao_local
        FROM flashcards_revisao
        ORDER BY proxima_revisao
    `).all();
}

function responderFlashcard(id, acertou) {
    const atual = db.prepare(
        'SELECT * FROM flashcards_revisao WHERE flashcard_id = ?'
    ).get(id);

    const acertosSeguidos = acertou
        ? (atual?.acertos_seguidos || 0) + 1
        : 0;

    const intervalo = acertou
        ? INTERVALOS_REVISAO[
            Math.min(acertosSeguidos - 1, INTERVALOS_REVISAO.length - 1)
        ]
        : 1;

    const proximaRevisao = adicionarDias(intervalo);

    db.prepare(`
        INSERT INTO flashcards_revisao (
            flashcard_id, proxima_revisao, intervalo_dias,
            acertos_seguidos, total_revisoes, ultima_revisao
        ) VALUES (?, ?, ?, ?, 1, datetime('now'))
        ON CONFLICT(flashcard_id) DO UPDATE SET
            proxima_revisao = excluded.proxima_revisao,
            intervalo_dias = excluded.intervalo_dias,
            acertos_seguidos = excluded.acertos_seguidos,
            total_revisoes = flashcards_revisao.total_revisoes + 1,
            ultima_revisao = datetime('now')
    `).run(id, proximaRevisao, intervalo, acertosSeguidos);

    return { intervalo, acertosSeguidos, proximaRevisao };
}

// ======================================================
// CADERNOS PERSONALIZADOS
// ======================================================

function listarCadernos() {
    return db.prepare(`
        SELECT
            c.id,
            c.nome,
            c.automatico,
            c.created_at,
            CASE
                WHEN c.automatico = 1 THEN (
                    SELECT COUNT(*)
                    FROM questoes q
                    WHERE ${FILTRO_QUESTAO_VALIDA}
                      AND (
                          SELECT t.correta FROM tentativas t
                          WHERE t.questao_id = q.id
                          ORDER BY t.id DESC LIMIT 1
                      ) = 0
                )
                ELSE (
                    SELECT COUNT(*) FROM caderno_questoes cq
                    WHERE cq.caderno_id = c.id
                )
            END AS total
        FROM cadernos c
        ORDER BY c.id DESC
    `).all();
}

function criarCaderno(nome) {
    const limpo = String(nome || '').trim();
    if (!limpo) throw new Error('Informe um nome para o caderno.');

    const resultado = db.prepare(
        'INSERT INTO cadernos (nome) VALUES (?)'
    ).run(limpo);

    return { id: Number(resultado.lastInsertRowid), nome: limpo };
}

function excluirCaderno(id) {
    const caderno = db.prepare(
        'SELECT id, automatico FROM cadernos WHERE id = ?'
    ).get(id);

    if (!caderno) throw new Error('Caderno não encontrado.');

    if (caderno.automatico) {
        throw new Error(
            'O caderno de erros é automático e não pode ser excluído.'
        );
    }

    db.prepare('DELETE FROM cadernos WHERE id = ?').run(id);
    return true;
}

function adicionarQuestoesCaderno(cadernoId, ids) {
    if (!Number.isInteger(cadernoId)) throw new Error('Caderno inválido.');

    const caderno = db.prepare(
        'SELECT id, automatico FROM cadernos WHERE id = ?'
    ).get(cadernoId);
    if (!caderno) throw new Error('Caderno não encontrado.');

    if (caderno.automatico) {
        throw new Error(
            'O caderno de erros é automático e não aceita inclusão manual.'
        );
    }

    const existeQuestao = db.prepare('SELECT 1 AS x FROM questoes WHERE id = ?');
    const validos = (Array.isArray(ids) ? ids : [])
        .filter(Number.isInteger)
        .filter(questaoId => existeQuestao.get(questaoId));
    if (validos.length === 0) return { adicionadas: 0 };

    const inserir = db.prepare(`
        INSERT OR IGNORE INTO caderno_questoes (caderno_id, questao_id)
        VALUES (?, ?)
    `);

    let adicionadas = 0;
    const transacao = db.transaction(() => {
        for (const questaoId of validos) {
            adicionadas += inserir.run(cadernoId, questaoId).changes;
        }
    });
    transacao();

    return { adicionadas };
}

function listarQuestoesCaderno(cadernoId) {
    const caderno = db.prepare(
        'SELECT id, automatico FROM cadernos WHERE id = ?'
    ).get(cadernoId);

    if (!caderno) return [];

    if (caderno.automatico) {
        return db.prepare(`
            SELECT q.id
            FROM questoes q
            WHERE ${FILTRO_QUESTAO_VALIDA}
              AND (
                  SELECT t.correta FROM tentativas t
                  WHERE t.questao_id = q.id
                  ORDER BY t.id DESC LIMIT 1
              ) = 0
            ORDER BY q.id DESC
            LIMIT 1000
        `).all().map(item => item.id);
    }

    return db.prepare(`
        SELECT questao_id FROM caderno_questoes WHERE caderno_id = ?
    `).all(cadernoId).map(item => item.questao_id);
}

function renomearCaderno(id, nome) {
    if (!Number.isInteger(id)) throw new Error('Caderno inválido.');
    const limpo = String(nome || '').trim();
    if (!limpo) throw new Error('Informe um nome para o caderno.');

    const caderno = db.prepare(
        'SELECT id, automatico FROM cadernos WHERE id = ?'
    ).get(id);

    if (!caderno) throw new Error('Caderno não encontrado.');

    if (caderno.automatico) {
        throw new Error(
            'O caderno de erros é automático e não pode ser renomeado.'
        );
    }

    db.prepare('UPDATE cadernos SET nome = ? WHERE id = ?').run(limpo, id);
    return { id, nome: limpo };
}

function removerQuestaoCaderno(cadernoId, questaoId) {
    if (!Number.isInteger(cadernoId) || !Number.isInteger(questaoId)) {
        throw new Error('Dados do caderno inválidos.');
    }

    const caderno = db.prepare(
        'SELECT id, automatico FROM cadernos WHERE id = ?'
    ).get(cadernoId);

    if (caderno && caderno.automatico) {
        throw new Error(
            'O caderno de erros é automático: a questão sai quando você acerta.'
        );
    }

    const resultado = db.prepare(`
        DELETE FROM caderno_questoes WHERE caderno_id = ? AND questao_id = ?
    `).run(cadernoId, questaoId);
    return { removidas: resultado.changes };
}

function listarQuestoesCadernoDetalhes(cadernoId, limite = 200) {
    const caderno = db.prepare(
        'SELECT id, automatico FROM cadernos WHERE id = ?'
    ).get(cadernoId);

    if (!caderno) return { total: 0, questoes: [], automatico: 0 };

    if (caderno.automatico) {
        const total = db.prepare(`
            SELECT COUNT(*) AS n FROM questoes q
            WHERE ${FILTRO_QUESTAO_VALIDA}
              AND (
                  SELECT t.correta FROM tentativas t
                  WHERE t.questao_id = q.id
                  ORDER BY t.id DESC LIMIT 1
              ) = 0
        `).get().n;

        const questoes = db.prepare(`
            SELECT q.id, q.disciplina,
                COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
                q.enunciado, q.gabarito, q.tipo,
                (
                    SELECT a.texto FROM anotacoes a
                    WHERE a.questao_id = q.id
                ) AS anotacao
            FROM questoes q
            WHERE ${FILTRO_QUESTAO_VALIDA}
              AND (
                  SELECT t.correta FROM tentativas t
                  WHERE t.questao_id = q.id
                  ORDER BY t.id DESC LIMIT 1
              ) = 0
            ORDER BY q.id DESC
            LIMIT ?
        `).all(limite);

        return { total, questoes, automatico: 1 };
    }

    const total = db.prepare(
        'SELECT COUNT(*) AS n FROM caderno_questoes WHERE caderno_id = ?'
    ).get(cadernoId).n;
    const questoes = db.prepare(`
        SELECT q.id, q.disciplina,
            COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral') AS assunto,
            q.enunciado, q.gabarito, q.tipo
        FROM caderno_questoes cq
        INNER JOIN questoes q ON q.id = cq.questao_id
        WHERE cq.caderno_id = ?
        ORDER BY q.id ASC
        LIMIT ?
    `).all(cadernoId, limite);
    return { total, questoes, automatico: 0 };
}

// ======================================================
// SUGESTÃO DE PÁGINA DO MATERIAL
// ======================================================

function sugerirPaginaMaterial(questaoId) {
    const questao = db.prepare(`
        SELECT id, disciplina, assunto, enunciado FROM questoes WHERE id = ?
    `).get(questaoId);

    if (!questao) return [];

    const normalizar = (texto) => String(texto || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    const paradas = new Set([
        'para', 'sobre', 'entre', 'como', 'qual', 'quais', 'onde',
        'seguinte', 'assinale', 'alternativa', 'correta', 'incorreta',
        'questao', 'texto', 'apresenta', 'segun', 'segundo', 'afirma',
        'pode', 'estar', 'sera', 'sao', 'suas', 'seus', 'pelo', 'pela',
        'acima', 'abaixo', 'todas', 'todos', 'mais', 'menos'
    ]);

    const termos = [];
    const base = `${questao.assunto || ''} ${questao.enunciado || ''}`;

    for (const bruto of normalizar(base).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)) {
        if (bruto.length < 5 || paradas.has(bruto)) continue;
        if (!termos.includes(bruto)) termos.push(bruto);
        if (termos.length >= 4) break;
    }

    if (termos.length === 0) return [];

    const materiais = db.prepare(
        'SELECT id, titulo, disciplina FROM materiais'
    ).all();

    if (materiais.length === 0) return [];

    const disciplina = normalizar(questao.disciplina);
    const preferidos = materiais.filter(
        m => normalizar(m.disciplina) === disciplina
    );
    const candidatos = preferidos.length > 0 ? preferidos : materiais;
    const idsMateriais = candidatos.map(m => m.id);
    const placeholders = idsMateriais.map(() => '?').join(',');
    const consulta = termos.map(t => `"${t}"`).join(' OR ');

    let paginas = [];
    try {
        paginas = db.prepare(`
            SELECT mp.material_id, mp.numero, mp.texto, m.titulo,
                bm25(material_paginas_fts) AS rank
            FROM material_paginas_fts
            INNER JOIN material_paginas mp ON mp.rowid = material_paginas_fts.rowid
            INNER JOIN materiais m ON m.id = mp.material_id
            WHERE mp.material_id IN (${placeholders})
              AND material_paginas_fts MATCH ?
            ORDER BY rank
            LIMIT 120
        `).all(...idsMateriais, consulta);
    } catch (erro) {
        const clausulas = termos.map(() => `lower(mp.texto) LIKE ?`).join(' OR ');
        paginas = db.prepare(`
            SELECT mp.material_id, mp.numero, mp.texto, m.titulo, 0 AS rank
            FROM material_paginas mp
            INNER JOIN materiais m ON m.id = mp.material_id
            WHERE mp.material_id IN (${placeholders})
              AND (${clausulas})
            ORDER BY mp.numero
            LIMIT 120
        `).all(...idsMateriais, ...termos.map(t => `%${t}%`));
    }

    const resultados = paginas.map(pagina => {
        const texto = normalizar(pagina.texto);
        const acertos = termos.filter(termo => texto.includes(termo)).length;
        return { ...pagina, acertos };
    }).filter(item => item.acertos > 0)
      .sort((a, b) => b.acertos - a.acertos || a.rank - b.rank || a.numero - b.numero)
      .slice(0, 3);

    return resultados.map(item => ({
        materialId: item.material_id,
        titulo: item.titulo,
        pagina: item.numero,
        trecho: criarTrechoMaterial(item.texto, termos[0])
    }));
}

function obterRelatorioSemanal() {
    const hoje = new Date();
    const inicioData = new Date();
    inicioData.setDate(inicioData.getDate() - 6);
    const inicio = dataLocalISO(inicioData);
    const fim = dataLocalISO(hoje);

    const diasConsulta = db.prepare(`
        SELECT date(respondida_em, 'localtime') AS dia,
            COUNT(*) AS respondidas,
            COALESCE(SUM(correta), 0) AS acertos
        FROM tentativas
        WHERE date(respondida_em, 'localtime') BETWEEN ? AND ?
        GROUP BY dia
        ORDER BY dia
    `).all(inicio, fim);

    const porDia = new Map(diasConsulta.map(item => [item.dia, item]));
    const dias = [];

    for (let indice = 0; indice < 7; indice++) {
        const cursor = new Date(inicioData);
        cursor.setDate(cursor.getDate() + indice);
        const dia = dataLocalISO(cursor);
        const registro = porDia.get(dia);
        dias.push({
            dia,
            respondidas: registro ? registro.respondidas : 0,
            acertos: registro ? registro.acertos : 0
        });
    }

    const diasAtivos = dias.filter(item => item.respondidas > 0).length;

    const porDisciplina = db.prepare(`
        SELECT q.disciplina,
            COUNT(*) AS respondidas,
            COALESCE(SUM(t.correta), 0) AS acertos
        FROM tentativas t
        INNER JOIN questoes q ON q.id = t.questao_id
        WHERE date(t.respondida_em, 'localtime') BETWEEN ? AND ?
        GROUP BY q.disciplina
        ORDER BY respondidas DESC
        LIMIT 6
    `).all(inicio, fim).map(item => ({
        ...item,
        aproveitamento: item.respondidas > 0
            ? Math.round((100 * item.acertos) / item.respondidas)
            : 0
    }));

    const sessoes = db.prepare(`
        SELECT COUNT(*) AS total,
            COALESCE(SUM(duracao_segundos), 0) AS segundos
        FROM sessoes
        WHERE finalizada_em IS NOT NULL
          AND date(iniciada_em, 'localtime') BETWEEN ? AND ?
    `).get(inicio, fim);

    const totalRespondidas = dias.reduce((soma, dia) => soma + dia.respondidas, 0);
    const acertos = dias.reduce((soma, dia) => soma + dia.acertos, 0);

    return {
        inicio,
        fim,
        totalRespondidas,
        acertos,
        aproveitamento: totalRespondidas > 0
            ? Math.round((100 * acertos) / totalRespondidas)
            : 0,
        tempoSegundos: sessoes.segundos,
        sessoes: sessoes.total,
        diasAtivos,
        dias,
        porDisciplina
    };
}

function listarHistoricoSimulados(limite = 10) {
    const maximo = Number.isInteger(limite) && limite > 0
        ? Math.min(limite, 50)
        : 10;
    return db.prepare(`
        SELECT s.id, s.iniciada_em, s.finalizada_em,
            s.total_questoes, s.duracao_segundos,
            COUNT(sq.id) AS respondidas,
            COALESCE(SUM(sq.correta), 0) AS acertos
        FROM sessoes s
        LEFT JOIN sessoes_questoes sq ON sq.sessao_id = s.id
        WHERE s.tipo = 'simulado' AND s.finalizada_em IS NOT NULL
        GROUP BY s.id
        ORDER BY s.id DESC
        LIMIT ?
    `).all(maximo).map(item => ({
        ...item,
        aproveitamento: item.respondidas > 0
            ? Math.round((100 * item.acertos) / item.respondidas)
            : 0
    }));
}

function obterTempoEstudo() {
    return db.prepare(`
        SELECT
            date(iniciada_em, 'localtime') AS dia,
            COALESCE(SUM(duracao_segundos), 0) AS segundos
        FROM sessoes
        WHERE finalizada_em IS NOT NULL
          AND iniciada_em >= datetime('now', '-7 days')
        GROUP BY date(iniciada_em, 'localtime')
        ORDER BY dia
    `).all();
}

function normalizarDisciplinasExistentes() {
    const questoes = db.prepare(
        'SELECT id, disciplina FROM questoes'
    ).all();

    const atualizar = db.prepare(
        'UPDATE questoes SET disciplina = ? WHERE id = ?'
    );

    let atualizadas = 0;

    const transacao = db.transaction(() => {
        for (const item of questoes) {
            const novo = normalizarDisciplina(item.disciplina);

            if (novo !== item.disciplina) {
                atualizar.run(novo, item.id);
                atualizadas++;
            }
        }
    });

    transacao();

    return atualizadas;
}

module.exports = {
    TABELAS_ACERVO,
    TABELAS_USUARIO,
    initializeDatabase,
    normalizarDisciplina,
    listarQuestoes,
    listarQuestoesLeves,
    listarQuestoesBanco,
    listarQuestoesDiscursivas,
    listarIdsQuestoesBanco,
    obterFiltrosBanco,
    cadastrarQuestao,
    verificarQuestaoExistente,
    responderQuestao,
    obterEstatisticas,
    obterTempoMedioBanca,
    normalizarDisciplinasExistentes,
    buscarQuestoesTexto,
    exportarQuestoesParaCSV,
    obterTempoEstudo,
    obterErrosPorTipo,
    obterDificuldadeQuestoes,
    listarQuestoesParaSemantica,
    obterQuestoesPorIds,
    atualizarTagsQuestao,
    avaliarDificuldadeQuestao,
    obterAtividadeDiaria,
    classificarErro,
    cadastrarProva,
    cadastrarArquivoProva,
    cadastrarTextoBase,
    obterOuCriarTextoBase,
    associarTextoBase,
    importarProvaCompleta,
    obterPainelEstudo,
    contarRevisoesPendentesHoje,
    listarFiltrosEstudo,
    contarQuestoesEstudo,
    iniciarSessao,
    responderSessao,
    finalizarSessao,
    obterRevisaoSessao,
    listarRevisoesPendentes,
    atualizarQuestao,
    excluirQuestao,
    cadastrarMaterial,
    listarMateriais,
    obterMaterial,
    obterPaginaMaterial,
    buscarNoMaterial,
    extrairQuestoesMaterial,
    mapearDisciplinasMaterial,
    atualizarMaterial,
    excluirMaterial,
    dividirBancoLegado,
    restaurarBancoDeArquivo,
    substituirPaginasMaterial,
    salvarAnotacao,
    listarQuestoesComErro,
    alternarFavorito,
    criarBackup,
    criarBackupUsuario,
    encerrarBanco,
    checkpointBanco,
    auditarBanco,
    repararBanco,
    listarProblemasQualidade,
    encontrarDuplicadas,
    deduplicarQuestoes,
    listarRevisoesFlashcards,
    responderFlashcard,
    listarCadernos,
    criarCaderno,
    excluirCaderno,
    renomearCaderno,
    removerQuestaoCaderno,
    adicionarQuestoesCaderno,
    listarQuestoesCaderno,
    listarQuestoesCadernoDetalhes,
    obterRelatorioSemanal,
    listarHistoricoSimulados,
    sugerirPaginaMaterial,
    obterPlanoEstudo,
    salvarPlanoEstudo,
    obterRaioX,
    avaliarRevisaoQuestao,
    listarProvasSimulado,
    listarFlashcardsUsuario,
    salvarFlashcardUsuario,
    excluirFlashcardUsuario
};

// ======================================================
// FASE 2 — PLANO DE ESTUDOS, RAIO-X E REVISÃO ADAPTATIVA
// ======================================================

function lerConfigPlano(chave, padrao = null) {
    const linha = db.prepare('SELECT valor FROM plano_config WHERE chave = ?').get(chave);
    return linha ? linha.valor : padrao;
}

function definirConfigPlano(chave, valor) {
    db.prepare(`
        INSERT INTO plano_config (chave, valor) VALUES (?, ?)
        ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor
    `).run(chave, valor === null || valor === undefined ? '' : String(valor));
}

function obterPlanoEstudo() {
    const metaSemanal = Math.max(1, Number.parseInt(lerConfigPlano('meta_semanal', '100'), 10) || 100);
    const dataProva = lerConfigPlano('data_prova', '') || '';

    const inicio = new Date();
    inicio.setDate(inicio.getDate() - 6);
    const de = dataLocalISO(inicio);
    const ate = dataLocalISO();

    const linhas = db.prepare(`
        SELECT
            q.disciplina,
            COUNT(DISTINCT q.id) AS total,
            COALESCE(MAX(pd.peso), 1) AS peso,
            COALESCE(SUM(
                CASE WHEN date(t.respondida_em, 'localtime') BETWEEN ? AND ? THEN 1 ELSE 0 END
            ), 0) AS respondidasSemana,
            COALESCE(SUM(
                CASE WHEN date(t.respondida_em, 'localtime') BETWEEN ? AND ? THEN t.correta ELSE 0 END
            ), 0) AS acertosSemana
        FROM questoes q
        LEFT JOIN plano_disciplinas pd ON pd.disciplina = q.disciplina
        LEFT JOIN tentativas t ON t.questao_id = q.id
        WHERE ${FILTRO_QUESTAO_VALIDA}
        GROUP BY q.disciplina
        ORDER BY total DESC
    `).all(de, ate, de, ate);

    const somaPesos = linhas.reduce((soma, item) => soma + Math.max(1, item.peso), 0) || 1;
    const base = linhas.map(item => {
        const peso = Math.max(1, item.peso);
        const quota = (metaSemanal * peso) / somaPesos;
        const metaBase = Math.floor(quota);
        return { ...item, peso, metaBase, resto: quota - metaBase };
    });

    // Distribui as vagas restantes por maior resto para que a soma das
    // metas por disciplina seja exatamente a meta semanal.
    let restante = metaSemanal - base.reduce((soma, item) => soma + item.metaBase, 0);
    const ordem = base.map((_, indice) => indice).sort((a, b) =>
        base[b].resto - base[a].resto
        || base[b].total - base[a].total
        || String(base[a].disciplina).localeCompare(String(base[b].disciplina), 'pt-BR')
    );

    for (const indice of ordem) {
        if (restante <= 0) break;
        base[indice].metaBase += 1;
        restante -= 1;
    }

    const disciplinas = base.map(item => {
        const meta = item.metaBase;
        const respondidas = item.respondidasSemana;
        return {
            disciplina: item.disciplina,
            total: item.total,
            peso: item.peso,
            metaSemanal: meta,
            respondidasSemana: respondidas,
            acertosSemana: item.acertosSemana,
            aproveitamento: respondidas > 0
                ? Math.round((100 * item.acertosSemana) / respondidas)
                : 0,
            progresso: meta > 0
                ? Math.min(100, Math.round((100 * respondidas) / meta))
                : 0
        };
    });

    const totalRespondidas = disciplinas.reduce((s, d) => s + d.respondidasSemana, 0);

    return {
        metaSemanal,
        dataProva,
        inicio: de,
        fim: ate,
        totalRespondidas,
        progresso: Math.min(100, Math.round((100 * totalRespondidas) / metaSemanal)),
        disciplinas
    };
}

function salvarPlanoEstudo(dados = {}) {
    if (dados.metaSemanal !== undefined) {
        const meta = Number.parseInt(dados.metaSemanal, 10);
        if (!Number.isInteger(meta) || meta < 1 || meta > 10000) {
            throw new Error('Meta semanal inválida.');
        }
        definirConfigPlano('meta_semanal', meta);
    }

    if (dados.dataProva !== undefined) {
        const data = String(dados.dataProva || '').trim();
        if (data && !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
            throw new Error('Data da prova inválida.');
        }
        definirConfigPlano('data_prova', data);
    }

    if (dados.pesos && typeof dados.pesos === 'object') {
        const gravar = db.prepare(`
            INSERT INTO plano_disciplinas (disciplina, peso, atualizado_em)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(disciplina) DO UPDATE SET
                peso = excluded.peso,
                atualizado_em = CURRENT_TIMESTAMP
        `);
        const transacao = db.transaction(() => {
            for (const [disciplina, valor] of Object.entries(dados.pesos)) {
                const peso = Math.max(1, Math.min(10, Number.parseInt(valor, 10) || 1));
                gravar.run(disciplina, peso);
            }
        });
        transacao();
    }

    return obterPlanoEstudo();
}

function obterRaioX(filtros = {}) {
    const condicoes = [FILTRO_QUESTAO_VALIDA];
    const parametros = [];

    if (filtros.banca) {
        condicoes.push("COALESCE(NULLIF(TRIM(p.banca), ''), NULLIF(TRIM(q.banca), ''), 'Sem banca') = ?");
        parametros.push(String(filtros.banca).trim());
    }
    if (filtros.disciplina) {
        condicoes.push('q.disciplina = ?');
        parametros.push(String(filtros.disciplina).trim());
    }

    const where = condicoes.join(' AND ');

    function agrupar(expressao, limite = 200) {
        return db.prepare(`
            SELECT ${expressao} AS rotulo,
                COUNT(*) AS total,
                SUM(CASE WHEN r.respondidas > 0 THEN r.respondidas ELSE 0 END) AS respondidas,
                SUM(CASE WHEN r.acertos > 0 THEN r.acertos ELSE 0 END) AS acertos
            FROM questoes q
            LEFT JOIN provas p ON p.id = q.prova_id
            LEFT JOIN (
                SELECT questao_id,
                    COUNT(*) AS respondidas,
                    SUM(correta) AS acertos
                FROM tentativas
                GROUP BY questao_id
            ) r ON r.questao_id = q.id
            WHERE ${where}
            GROUP BY rotulo
            ORDER BY total DESC
            LIMIT ?
        `).all(...parametros, limite).map(item => ({
            rotulo: item.rotulo || 'Sem informação',
            total: item.total,
            respondidas: item.respondidas || 0,
            acertos: item.acertos || 0,
            aproveitamento: item.respondidas > 0
                ? Math.round((100 * item.acertos) / item.respondidas)
                : 0,
            frequencia: 0
        }));
    }

    const totalGeral = db.prepare(`
        SELECT COUNT(*) AS total
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        WHERE ${where}
    `).get(...parametros).total || 0;
    const divisorFrequencia = totalGeral || 1;

    const porBanca = agrupar("COALESCE(NULLIF(TRIM(p.banca), ''), NULLIF(TRIM(q.banca), ''), 'Sem banca')");
    const porDisciplina = agrupar('q.disciplina');
    const porAssunto = agrupar("q.disciplina || ' — ' || COALESCE(NULLIF(TRIM(q.assunto), ''), 'Geral')", 60);
    [...porBanca, ...porDisciplina, ...porAssunto].forEach(item => {
        item.frequencia = Math.round((1000 * item.total) / divisorFrequencia) / 10;
    });

    const bancas = db.prepare(`
        SELECT DISTINCT COALESCE(NULLIF(TRIM(p.banca), ''), NULLIF(TRIM(q.banca), ''), 'Sem banca') AS banca
        FROM questoes q
        LEFT JOIN provas p ON p.id = q.prova_id
        WHERE ${FILTRO_QUESTAO_VALIDA}
        ORDER BY banca
    `).all().map(item => item.banca);

    const disciplinas = db.prepare(`
        SELECT DISTINCT q.disciplina
        FROM questoes q
        WHERE ${FILTRO_QUESTAO_VALIDA}
        ORDER BY q.disciplina
    `).all().map(item => item.disciplina);

    return { totalQuestoes: totalGeral, bancas, disciplinas, porBanca, porDisciplina, porAssunto };
}

const NOTAS_REVISAO = {
    de_novo: { chave: 'de_novo', deltaFacilidade: -0.2, fator: 1 },
    dificil: { chave: 'dificil', deltaFacilidade: -0.15, fator: 1.2 },
    bom: { chave: 'bom', deltaFacilidade: 0, fator: 2.5 },
    facil: { chave: 'facil', deltaFacilidade: 0.15, fator: 3 }
};

function avaliarRevisaoQuestao(questaoId, nota) {
    if (!Number.isInteger(questaoId)) {
        throw new Error('Questão inválida.');
    }
    if (!Object.prototype.hasOwnProperty.call(NOTAS_REVISAO, nota)) {
        throw new Error('Nota de revisão inválida.');
    }
    const definicao = NOTAS_REVISAO[nota];
    const existente = db.prepare('SELECT * FROM revisoes WHERE questao_id = ?').get(questaoId);

    const facilidadeAtual = Number(existente?.facilidade) || 2.5;
    const intervaloAtual = Math.max(1, Number(existente?.intervalo_dias) || 1);
    const intervalo = definicao.chave === 'de_novo'
        ? 1
        : Math.max(1, Math.min(180, Math.round(intervaloAtual * definicao.fator)));
    const facilidade = Math.max(1.3, Math.min(3.5, Number((facilidadeAtual + definicao.deltaFacilidade).toFixed(2))));
    const proximaRevisao = adicionarDias(intervalo);
    const acertosSeguidos = definicao.chave === 'de_novo'
        ? 0
        : (existente?.acertos_seguidos || 0) + (definicao.chave === 'dificil' ? 0 : 1);

    if (existente) {
        db.prepare(`
            UPDATE revisoes SET
                proxima_revisao = ?,
                intervalo_dias = ?,
                acertos_seguidos = ?,
                facilidade = ?,
                ultima_revisao = datetime('now')
            WHERE questao_id = ?
        `).run(proximaRevisao, intervalo, acertosSeguidos, facilidade, questaoId);
    } else {
        db.prepare(`
            INSERT INTO revisoes (
                questao_id, proxima_revisao, intervalo_dias,
                acertos_seguidos, total_revisoes, ultima_revisao, facilidade
            ) VALUES (?, ?, ?, 0, 1, datetime('now'), ?)
        `).run(questaoId, proximaRevisao, intervalo, facilidade);
    }

    return { nota: definicao.chave, intervalo, facilidade, proximaRevisao };
}

function listarProvasSimulado() {
    return db.prepare(`
        SELECT
            p.id,
            TRIM(
                COALESCE(p.instituicao, '') ||
                CASE WHEN p.banca IS NOT NULL AND p.banca != '' THEN ' — ' || p.banca ELSE '' END ||
                CASE WHEN p.cargo IS NOT NULL AND p.cargo != '' THEN ' — ' || p.cargo ELSE '' END ||
                CASE WHEN p.ano IS NOT NULL AND p.ano != '' THEN ' (' || p.ano || ')' ELSE '' END
            ) AS rotulo,
            p.instituicao,
            p.banca,
            p.cargo,
            p.ano,
            COUNT(q.id) AS total
        FROM provas p
        INNER JOIN questoes q ON q.prova_id = p.id
        WHERE ${FILTRO_QUESTAO_VALIDA}
        GROUP BY p.id
        HAVING COUNT(q.id) > 0
        ORDER BY total DESC
        LIMIT 100
    `).all().map(item => ({
        ...item,
        rotulo: item.rotulo || `Prova #${item.id}`
    }));
}

function listarFlashcardsUsuario() {
    return db.prepare(`
        SELECT id, area, topico, frente, verso, cloze, created_at
        FROM flashcards_usuario
        ORDER BY id DESC
    `).all();
}

function salvarFlashcardUsuario(dados = {}) {
    const frente = String(dados.frente || '').trim();
    const verso = String(dados.verso || '').trim();
    if (!frente || !verso) {
        throw new Error('Preencha a frente e o verso do flashcard.');
    }
    const area = String(dados.area || '').trim() || 'Meus flashcards';
    const topico = String(dados.topico || '').trim() || 'Geral';
    const cloze = dados.cloze ? 1 : 0;

    if (cloze && !/\{\{c\d*::[^}]+\}\}/.test(frente) && !/\{\{c\d*::[^}]+\}\}/.test(verso)) {
        throw new Error('Para cloze, use {{c1::resposta}} no texto.');
    }

    const resultado = db.prepare(`
        INSERT INTO flashcards_usuario (area, topico, frente, verso, cloze)
        VALUES (?, ?, ?, ?, ?)
    `).run(area, topico, frente, verso, cloze);

    return { id: Number(resultado.lastInsertRowid) };
}

function excluirFlashcardUsuario(id) {
    if (!Number.isInteger(id)) throw new Error('Flashcard inválido.');
    db.prepare('DELETE FROM flashcards_revisao WHERE flashcard_id = ?').run(`u-${id}`);
    db.prepare('DELETE FROM flashcards_usuario WHERE id = ?').run(id);
    return { removido: true };
}

// ======================================================
// ATUALIZAÇÃO E EXCLUSÃO DE QUESTÕES (ADMINISTRAÇÃO)
// ======================================================

function atualizarQuestao(id, dados) {
    const questaoExistente = db.prepare(
        'SELECT id, imagens, comentario FROM questoes WHERE id = ?'
    ).get(id);

    if (!questaoExistente) {
        throw new Error('Questão não encontrada.');
    }

    const transacao = db.transaction(() => {
        const imagensAtualizadas = dados.imagens === undefined
            ? questaoExistente.imagens
            : (Array.isArray(dados.imagens)
                ? JSON.stringify(dados.imagens)
                : (dados.imagens ?? null));

        db.prepare(`
            UPDATE questoes SET
                disciplina = ?,
                assunto = ?,
                enunciado = ?,
                gabarito = ?,
                tipo = ?,
                status = ?,
                imagens = ?,
                comentario = ?
            WHERE id = ?
        `).run(
            normalizarDisciplina(dados.disciplina),
            dados.assunto || '',
            dados.enunciado,
            dados.gabarito ?? null,
            dados.tipo || 'multipla_escolha',
            dados.status || 'valida',
            imagensAtualizadas,
            dados.comentario === undefined
                ? questaoExistente.comentario
                : (typeof dados.comentario === 'string'
                    ? (dados.comentario.trim() || null)
                    : null),
            id
        );

        db.prepare('DELETE FROM alternativas WHERE questao_id = ?').run(id);

        const inserirAlternativa = db.prepare(`
            INSERT INTO alternativas (questao_id, letra, texto)
            VALUES (?, ?, ?)
        `);

        for (const alternativa of dados.alternativas || []) {
            inserirAlternativa.run(
                id,
                alternativa.letra,
                alternativa.texto
            );
        }

        return { id };
    });

    return transacao();
}

function excluirQuestao(id) {
    const questaoExistente = db.prepare(
        'SELECT id FROM questoes WHERE id = ?'
    ).get(id);

    if (!questaoExistente) {
        throw new Error('Questão não encontrada.');
    }

    // O progresso do usuário fica em usuario.db; as chaves estrangeiras não
    // fazem exclusão em cascata entre arquivos diferentes.
    const transacao = db.transaction(() => {
        for (const tabela of [
            'sessoes_questoes', 'tentativas', 'revisoes', 'anotacoes',
            'favoritos', 'caderno_questoes'
        ]) {
            db.prepare(
                `DELETE FROM usuario.${tabela} WHERE questao_id = ?`
            ).run(id);
        }
        db.prepare('DELETE FROM questoes WHERE id = ?').run(id);
    });

    transacao();

    return { sucesso: true };
}
