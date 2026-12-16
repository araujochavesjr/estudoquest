const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const origem = process.argv[2];
if (!origem) {
    console.error('Uso: node testes/real_copy.js <caminho-do-questoes.db>');
    process.exit(1);
}
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eq_real_'));
const pasta = path.join(tempDir, 'database');
fs.mkdirSync(pasta, { recursive: true });

(async () => {
    const real = new Database(origem, { readonly: true, fileMustExist: true });
    await real.backup(path.join(pasta, 'questoes.db'));
    real.close();

    const db = require('../database/database');
    const tempos = {};
    let t = Date.now();
    db.initializeDatabase(tempDir);
    tempos.inicializacao = Date.now() - t;

    t = Date.now();
    const leves = db.listarQuestoesLeves();
    tempos.leves = Date.now() - t;
    console.log('questoes leves:', leves.length, 'ms:', tempos.leves);

    t = Date.now();
    const completas = db.obterQuestoesPorIds([leves[0].id]);
    tempos.porIds = Date.now() - t;
    console.log('por ids:', completas.length, 'alternativas:', completas[0].alternativas.length, 'textos:', completas[0].textos_base.length);

    t = Date.now();
    const qualidade = db.listarProblemasQualidade(20);
    tempos.qualidade = Date.now() - t;
    console.log('qualidade:', JSON.stringify(qualidade.contagens), 'aprox:', qualidade.duplicadasAproximadas.length, 'ms:', tempos.qualidade);

    t = Date.now();
    const relatorio = db.obterRelatorioSemanal();
    tempos.relatorio = Date.now() - t;
    console.log('relatorio:', relatorio.totalRespondidas, relatorio.aproveitamento + '%', relatorio.tempoSegundos + 's', 'ms:', tempos.relatorio);

    t = Date.now();
    const historico = db.listarHistoricoSimulados();
    tempos.simulados = Date.now() - t;
    console.log('historicos:', historico.length);

    t = Date.now();
    let sugestoes = [];
    let questaoTestada = null;
    for (const q of leves.slice(0, 50)) {
        const s = db.sugerirPaginaMaterial(q.id);
        if (s.length > 0) {
            sugestoes = s;
            questaoTestada = q;
            break;
        }
    }
    tempos.sugestao = Date.now() - t;
    console.log('sugestao:', questaoTestada ? `q=${questaoTestada.id} paginas=${sugestoes.length} primeira=${sugestoes[0].titulo} p${sugestoes[0].pagina}` : 'nenhuma nas 50 primeiras', 'ms:', tempos.sugestao);

    db.encerrarBanco();
    fs.rmSync(tempDir, { recursive: true, force: true });
})().catch(erro => {
    console.error(erro);
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch (e) {}
    process.exit(1);
});
