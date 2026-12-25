# EstudoQuest

Plataforma de estudos para concursos, feita como aplicativo desktop (Electron).
Armazena questões em um banco local e oferece estudo por sessão, simulado
cronometrado, revisão espaçada, materiais de estudo e flashcards.

## Funcionalidades

- **Início**: painel com métricas, constância (calendário), meta diária,
  pontos fracos e desempenho por disciplina.
- **Editais**: seção com concursos previstos, para abrir inscrição e em
  andamento. Os dados vêm da API pública do Concursor (concursor.com.br) e os
  previstos vêm de busca em notícias (Google Notícias, com Bing como
  alternativa). Cada edital com documentos oferece o **edital verticalizado**:
  extração do conteúdo programático do PDF do edital, importação por texto,
  marcação de tópicos estudados, progresso e atalho para estudar questões da
  disciplina.
- **Estudar**: sessão de questões uma a uma, com correção imediata, cronômetro
  e revisão programada.
- **Simulado**: prova cronometrada, sem correção imediata, com folha de
  respostas e resultado por disciplina.
- **Revisões**: revisão espaçada (1, 3, 7, 15 e 30 dias; erro reinicia
  o ciclo) e exportação da lista de erros.
- **Banco de questões**: consulta, filtros e edição do acervo.
- **Materiais de estudo**: anexa PDF/TXT/MD, leitura paginada, busca,
  extração de questões e mapeamento de disciplinas.
- **Flashcards**: conceitos-chave para consulta rápida.
- **Administração**: área protegida por senha com abas Questões, Importar
  PDF, Nova questão e Sistema e banco. A aba Sistema e banco reúne Saúde
  do banco, Fila de revisão e qualidade, Backups, Versão e atualizações,
  Exportar/Importar banco, Padronizar disciplinas, Tags automáticas e
  Histórico de versões do banco.
- **Backups**: backup diário local e sincronização com uma pasta do Google
  Drive, com restauração por arquivo nativa.

## Requisitos

- Node.js com npm
- Electron 45.5.0 e better-sqlite3 13.2.0 (instalados via npm)
- Python 3.11+ no ambiente `.venv` (importador de PDFs e materiais)

## Como executar

```bash
npm install
npm start
```

O comando `npm start` roda `electron .`.

## Onde ficam os dados

Tudo é salvo localmente neste computador, na pasta de dados do usuário
(`%APPDATA%\bancoquestoes` no Windows):

- Banco SQLite: `database/questoes.db` (WAL).
- Backup diário: `backups/` (mantém os 7 mais recentes).
- Senha da Administração: `admin-senha.json` (hash com scrypt e sal).
  Apagar esse arquivo redefine a senha no próximo acesso.

## Importação de provas (PDF)

O importador Python (`importador/`) extrai questões de PDFs de prova,
incluindo provas digitalizadas via OCR nativo do Windows (Português
Brasil). Suporta múltiplas bancas e formatos de alternativa.

## Estrutura do projeto

- `main.js` — processo principal do Electron e handlers IPC.
- `preload.js` — ponte segura entre renderer e main.
- `src/` — interface (HTML, CSS, JS).
- `database/` — acesso ao SQLite.
- `importador/` — scripts Python de extração de questões e materiais.
- `.venv/` — ambiente Python.

## Testes e validação

- `npm test` — verificações do banco de dados.
- `npm run test:ui` — verificações da interface.
- `node testes/dialogos.js` — diálogos nativos de exportação, importação,
  restauração e Google Drive.
- `node testes/pacote.js` — smoke test do aplicativo empacotado.

## Instalação

O instalador NSIS é gerado em `dist/EstudoQuest Setup 1.0.0-beta.3.exe`.

## Observações

- As melhorias e limitações do importador estão em
  `importador/README_PROXY.md`.
