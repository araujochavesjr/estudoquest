# EstudoQuest

Plataforma de estudos para concursos, feita como aplicativo desktop (Electron). Armazena questões em um banco local e oferece estudo por sessão, simulado cronometrado, revisão espaçada, materiais de estudo e flashcards.

## Funcionalidades

- **Início**: painel com métricas, constância (calendário), meta diária, pontos fracos e desempenho por disciplina.
- **Editais**: seção com concursos previstos, para abrir inscrição e em andamento. Os dados vêm da API pública do Concursor (concursor.com.br) e os previstos vêm de busca em notícias (Google Notícias, Bing, G1 Concursos e Concursos no Brasil). Cada edital com documentos oferece o **edital verticalizado**: extração do conteúdo programático do PDF do edital, importação por texto, marcação de tópicos estudados, progresso e atalho para estudar questões da disciplina.
- **Estudar**: sessão de questões uma a uma, com correção imediata, cronômetro e revisão programada.
- **Simulado**: prova cronometrada, sem correção imediata, com folha de respostas e resultado por disciplina.
- **Revisões**: revisão espaçada (1, 3, 7, 15 e 30 dias; erro reinicia o ciclo) e exportação da lista de erros.
- **Banco de questões**: consulta, filtros e edição do acervo.
- **Materiais de estudo**: anexa PDF/TXT/MD, leitura paginada, busca, extração de questões e mapeamento de disciplinas. Se o arquivo anexado sumir do disco, o app procura por nome em Downloads, Documentos, Área de Trabalho, OneDrive, Dropbox e na pasta do projeto; a busca roda em segundo plano (não trava a janela) e para ao chegar em 10 níveis de subpastas ou 15 segundos.
- **Flashcards**: conceitos-chave para consulta rápida.
- **Administração**: área protegida por senha com abas Questões, Importar PDF, Nova questão e Sistema e banco. A aba Sistema e banco reúne Saúde do banco, Fila de revisão e qualidade, Backups, Versão e atualizações, Exportar/Importar banco, Padronizar disciplinas, Tags automáticas e Histórico de versões do banco.
- **Backups**: backup diário local e sincronização com uma pasta do Google Drive, com restauração por arquivo nativa.

## Requisitos

- Node.js com npm
- Electron 45.8.2 e better-sqlite3 13.2.0 (instalados via npm)
- Python 3.11+ no ambiente `.venv` (importador de PDFs e materiais)

## Como executar

```
npm install
npm start
```

O comando `npm start` gera o renderer com o Vite (`npm run build`) e depois roda `electron .`. O processo principal continua em CommonJS e não passa pelo Vite; só o renderer (HTML, CSS e JS de `src/`) é empacotado em `dist-renderer/`.

## Onde ficam os dados

Tudo é salvo localmente neste computador, na pasta de dados do usuário (`%APPDATA%\bancoquestoes` no Windows):

- Banco SQLite dividido em dois arquivos (WAL): `database/acervo.db` (questões, alternativas, provas, textos, editais, materiais e busca) e `database/usuario.db` (tentativas, sessões, revisões, favoritos, cadernos, anotações, flashcards e plano). Um `questoes.db` antigo é dividido automaticamente na abertura.
- Backup diário: `backups/` (mantém os 7 mais recentes).
- Senha da Administração: `admin-senha.json` (hash com scrypt e sal). Apagar esse arquivo redefine a senha no próximo acesso.

## Importação de provas (PDF)

O importador Python (`importador/`) extrai questões de PDFs de prova, incluindo provas digitalizadas via OCR nativo do Windows (Português Brasil). Suporta múltiplas bancas e formatos de alternativa.

## Estrutura do projeto

- `main.js` — processo principal do Electron (janela, banco, registro dos handlers IPC).
- `main/` — módulos do processo principal: `atualizacao.js` (atualizações), `backup.js` (backups e Google Drive), `admin.js` (senha e saúde do banco), `importacao.js` (provas e materiais), `dados.js` (editais, flashcards, cadernos, plano), `acervo.js` (questões, banco, estatísticas), `estudo.js` (sessões e revisões), `validacao.js` (validação de entrada dos handlers IPC), `seguranca.js` (origem permitida para navegação e canais IPC) e `janela.js`.
- `preload.js` — ponte segura entre renderer e main.
- `src/` — fontes da interface (HTML, CSS, JS), empacotadas pelo Vite em `dist-renderer/`.
- `vite.config.mjs` — configuração do Vite. Os scripts clássicos de `src/js/` são concatenados na ordem do HTML em um único arquivo, preservando o escopo global compartilhado.
- `dist-renderer/` — saída do build do renderer (gerada por `npm run build`; não versionada).
- `database/` — acesso ao SQLite.
- `importador/` — scripts Python de extração de questões e materiais.
- `.venv/` — ambiente Python.

## Segurança

- O renderer roda isolado (`contextIsolation`, `sandbox`, sem integração com Node) e só fala com o processo principal pelo `preload.js`.
- Uma política de segurança de conteúdo (CSP) no `src/index.html` restringe scripts, estilos, imagens e conexões às origens locais do app.
- Novas janelas, navegação para outros endereços, `webview` e permissões sensíveis (câmera, microfone, notificações) são bloqueados. A área de transferência continua liberada.
- Cada canal IPC só aceita chamadas da janela principal do app (arquivo `dist-renderer/index.html`).
- Texto vindo do banco ou de fontes externas (como notícias de editais) entra na tela como texto, nunca como HTML. Na paleta de comandos, enunciados com `<` ou `>` aparecem como caracteres, não como marcação.
- Restaurar ou importar um banco só aceita um arquivo `.db` com cabeçalho SQLite válido. Restaurar um snapshot só aceita um nome simples de `.db` dentro da pasta `versoes` (sem pastas nem `..`).
- Handlers de arquivo, PDF e sessão de estudo recusam entradas com tipo errado (texto ausente, nome inválido, lista no lugar de objeto).
- Filtros do banco e do raio-X, plano de estudo, notas de revisão, flashcards do usuário, tópicos de edital, busca por texto e tempo médio por banca também recusam entradas com tipo errado.

## Testes e validação

- `npm test` — verificações do banco de dados e das funções auxiliares (`test:banco` e `test:unidade`).
- `npm run test:ui` — verificações da interface (gera o renderer antes).
- `node testes/dialogos.js` — diálogos nativos de exportação, importação, restauração e Google Drive.
- `node testes/pacote.js` — smoke test do aplicativo empacotado.
- `.github/workflows/ci.yml` — integração contínua no GitHub Actions: a cada push na `main` e a cada pull request, um agente Windows roda `npm ci`, `npm test`, `npm run build` e `npm run test:ui`.

## Instalação

O instalador NSIS é gerado em `dist/EstudoQuest Setup 1.0.0-beta.4.exe`.

## Observações

- As melhorias e limitações do importador estão em `importador/README_PROXY.md`.
