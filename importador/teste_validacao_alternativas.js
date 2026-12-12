
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const {
    initializeDatabase,
    importarProvaCompleta,
    listarQuestoes,
    responderQuestao
} = require('../database/database');

const modeloPath = path.join(
    __dirname,
    'esquemas',
    'modelo_teste.json'
);

const modelo = JSON.parse(
    fs.readFileSync(modeloPath, 'utf8')
);

function executarTeste(nome, preparar, devePassar, verificar = null) {
    const diretorio = fs.mkdtempSync(
        path.join(os.tmpdir(), 'bq-validacao-')
    );

    try {
        initializeDatabase(diretorio);

        const dados = structuredClone(modelo);

        dados.diagnostico.revisao_concluida = true;

        dados.questoes.forEach(questao => {
            questao.revisao = {
                revisada: true,
                status: 'revisada',
                observacoes: ''
            };
        });

        const contexto = preparar(dados) || {};

        let importacaoConcluida = false;

        try {
            const resultado = importarProvaCompleta(dados);

            importacaoConcluida = true;

            if (!devePassar) {
                throw new Error(
                    'O teste falhou: os dados inválidos foram aceitos.'
                );
            }

            if (verificar) {
                verificar(contexto, resultado);
            }

            console.log(`APROVADO: ${nome}`);

        } catch (erro) {
            if (devePassar || importacaoConcluida) {
                throw erro;
            }

            console.log(`APROVADO: ${nome}`);
            console.log(`Erro esperado: ${erro.message}`);
        }

    } finally {
        console.log(`Diretório temporário: ${diretorio}`);
    }
}


// ======================================================
// VALIDAÇÃO DE ALTERNATIVAS
// ======================================================

executarTeste(
    'Alternativas fora de ordem',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.alternativas = [
            { letra: 'C', texto: 'Alternativa C' },
            { letra: 'A', texto: 'Alternativa A' },
            { letra: 'D', texto: 'Alternativa D' },
            { letra: 'B', texto: 'Alternativa B' }
        ];

        questao.gabarito = 'C';
    },
    true
);

executarTeste(
    'Letras duplicadas',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.alternativas[1].letra =
            questao.alternativas[0].letra;
    },
    false
);

executarTeste(
    'Letra fora do intervalo A-E',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.alternativas[0].letra = 'F';
    },
    false
);

executarTeste(
    'Sequência incompleta de alternativas',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.alternativas = [
            { letra: 'A', texto: 'Alternativa A' },
            { letra: 'B', texto: 'Alternativa B' },
            { letra: 'D', texto: 'Alternativa D' },
            { letra: 'E', texto: 'Alternativa E' }
        ];

        questao.gabarito = 'A';
    },
    false
);

executarTeste(
    'Gabarito incompatível com as alternativas',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.gabarito = 'E';
    },
    false
);


// ======================================================
// VALIDAÇÃO DE CERTO E ERRADO
// ======================================================

executarTeste(
    'Gabarito Certo aceito',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'certo_errado'
        );

        questao.gabarito = 'Certo';
    },
    true
);

executarTeste(
    'Gabarito Errado aceito',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'certo_errado'
        );

        questao.gabarito = 'Errado';
    },
    true
);

executarTeste(
    'Gabarito inválido rejeitado',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'certo_errado'
        );

        questao.gabarito = 'C';
    },
    false
);


// ======================================================
// QUESTÕES ANULADAS
// ======================================================

executarTeste(
    'Questão anulada importada com gabarito identificado',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.status = 'anulada';
        questao.gabarito = null;

        return {
            enunciado: questao.enunciado
        };
    },
    true,
    contexto => {
        const registrada = listarQuestoes().find(
            q => q.enunciado === contexto.enunciado
        );

        assert.ok(registrada, 'Questão anulada não foi encontrada.');
        assert.strictEqual(registrada.status, 'anulada');
        assert.strictEqual(registrada.gabarito, 'Anulada');

        assert.throws(
            () => responderQuestao(registrada.id, 'A'),
            /Esta questão foi anulada/
        );

        assert.strictEqual(
            registrada.ultima_resposta,
            null
        );
    }
);


// ======================================================
// QUESTÕES SEM GABARITO
// ======================================================

executarTeste(
    'Questão sem gabarito importada com identificação',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.status = 'sem_gabarito';
        questao.gabarito = null;

        return {
            enunciado: questao.enunciado
        };
    },
    true,
    contexto => {
        const registrada = listarQuestoes().find(
            q => q.enunciado === contexto.enunciado
        );

        assert.ok(registrada, 'Questão sem gabarito não foi encontrada.');
        assert.strictEqual(registrada.status, 'sem_gabarito');
        assert.strictEqual(registrada.gabarito, 'Sem gabarito');

        assert.throws(
            () => responderQuestao(registrada.id, 'A'),
            /ainda não possui gabarito disponível/
        );

        assert.strictEqual(
            registrada.ultima_resposta,
            null
        );
    }
);


// ======================================================
// QUESTÕES VÁLIDAS
// ======================================================

executarTeste(
    'Questão válida continua permitindo resposta',
    dados => {
        const questao = dados.questoes.find(
            q => q.tipo === 'multipla_escolha'
        );

        questao.status = 'valida';

        questao.alternativas = [
            { letra: 'A', texto: 'Alternativa A' },
            { letra: 'B', texto: 'Alternativa B' },
            { letra: 'C', texto: 'Alternativa C' },
            { letra: 'D', texto: 'Alternativa D' }
        ];

        questao.gabarito = 'A';

        return {
            enunciado: questao.enunciado
        };
    },
    true,
    contexto => {
        const registrada = listarQuestoes().find(
            q => q.enunciado === contexto.enunciado
        );

        assert.ok(registrada, 'Questão válida não foi encontrada.');

        const resposta = responderQuestao(
            registrada.id,
            'A'
        );

        assert.strictEqual(resposta.correta, true);
        assert.strictEqual(resposta.gabarito, 'A');

        const atualizada = listarQuestoes().find(
            q => q.id === registrada.id
        );

        assert.strictEqual(atualizada.ultima_resposta, 'A');
        assert.strictEqual(atualizada.ultimo_resultado, 1);
    }
);
