Importador de questões de PDF: modo inline e OCR
================================================

Objetivo
- Suportar PDFs de prova com estrutura plana (FGV/VUNESP), como
  "professor_educacao_basica_ii_portugues.pdf" (Prefeitura de Paulínia 2021),
  que antes davam "Nenhuma questão foi reconhecida neste PDF", reaparecendo
  Q1..Q60 com disciplina e alternativas.

Camada de segmentação em blocos inline (importador_pdf.py)
- posicoes_marcadores_estruturais: localiza títulos de seção/cabeçalho no
  texto achatado.
- secao_antes_de: atribui a disciplina correta a uma posição do texto.
- achar_numeros_de_questao: localiza números de questão (1..60) pela
  posição absoluta no texto.
- extrair_blocos_inline: reconstrói questão/alternativas/disciplina a partir
  de blocos "N Enunciado (A) ... (B) ...".

Ativação do modo inline (importar_pdf)
- Só quando a extração por linhas não reconhece nenhuma questão.
- Gate: >=2 marcadores estruturais e >=5 números de questão.
- Sanidade: >=50% das questões inline com >=4 alternativas. Caso contrário
  o modo inline é descartado (mantém 0, comportamento original).

Preservação de disciplina
- Questões do modo inline já trazem disciplina por seção; o loop final
  preserva essa disciplina em vez de sobrescrevê-la com a da capa.

Último recurso em layouts não reconhecidos (importador_pdf.py)
- extrair_questoes_minimas: quando a extração por linhas e o modo inline
  retornam zero, procura questões numeradas em sequência (1, 2, 3...) e
  alternativas soltas "(A)/A)" no texto achatado, exigindo a ordem A, B,
  C... e pelo menos 3 questões. Só roda nesse caso, então não altera
  PDFs que já funcionavam.
- texto_parece_legivel: separa camada de texto real de lixo de OCR antigo
  (proporção de letras e de palavras comuns). Se a camada é ilegível, o
  OCR é acionado mesmo com muitos caracteres no PDF.
- Alternativas minúsculas ("a) Texto") são aceitas apenas quando
  continuam a sequência, para não confundir com o artigo "a".
- O app informa quando o OCR foi aplicado e ainda assim não encontrou
  questões.

OCR para PDFs digitalizados (ocr.py + ocr_windows.ps1)
- Usa o OCR nativo do Windows (Windows.Media.Ocr) via PowerShell, com
  Português (Brasil). Não precisa instalar Tesseract.
- As páginas são renderizadas com pypdfium2 a 300 DPI e enviadas ao OCR.
- O texto é reconstruído por linha visual: rótulos "A)" e o texto da
  alternativa são agrupados pela coordenada Y, mesmo quando o OCR os
  devolve em colunas separadas.
- Páginas em duas colunas de verdade continuam sendo separadas pela
  calha detectada; páginas de coluna única com tabelas/rótulos usam o
  agrupamento por Y.
- O OCR só entra quando não há questões e o PDF tem camada de texto
  insuficiente (menos de 100 caracteres ou menos de 200 por página).
- Se o OCR não estiver disponível e o PDF não tiver texto, o erro orienta
  a instalar o idioma Português (Brasil) no Windows.
- Dependências: pypdfium2 e Pillow (já presentes no .venv).

Formatos de alternativa
- Além de "A)", "(A)" e "A.", o parser agora reconhece "A) Texto"
  (parêntese de fechamento sem ponto), comum em impressões de sites de
  questões e em PDFs de bancas.
- CESPE/CEBRASPE impresso pelo PCI Concursos: alternativas só com a letra
  ("A Na disciplina...") e com a letra isolada na linha ("B", texto na
  linha seguinte). Só são aceitas quando continuam a sequência A, B, C...
  e, no caso da primeira, quando a linha seguinte abre a letra seguinte;
  assim o artigo "A" no meio do enunciado não vira alternativa.
- Prova de itens ("julgue os itens que se seguem"): quando o PDF não traz
  nenhuma questão de múltipla escolha, os itens numerados sem alternativas
  viram questões do tipo certo_errado (gabarito "Certo"/"Errado", vindo
  da tabela C/E quando existe). A numeração tolera pequenos saltos porque
  o número do item às vezes se perde na extração, e a instrução "julgue os
  itens que se seguem" encerra a questão anterior.
- PCI Concursos com fonte sem mapa Unicode: o número da questão vira
  "(cid:1)(cid:2)..." no texto. Nesses PDFs o OCR da primeira página é
  usado só para descobrir o primeiro número; as linhas de glifos são
  trocadas por "QUESTÃO n" em sequência e o restante continua vindo do
  texto nativo (com as alternativas corretas). Cabeçalhos desenhados com
  glifos (ex.: "(cid:19)(cid:20)(cid:4)..." no topo de páginas 4 e 5 de
  "seduc_000_1.pdf") também parecem numeração: só as linhas que começam
  com o glifo inicial mais frequente contam, para não pular números.
- Cabeçalhos de impressão como "Português › Gramática" são usados para
  preencher a disciplina da prova.
- Rodapés de navegador grudados na última alternativa ("about:blank 3/13")
  são removidos.

Validação (proxy FGV)
- Texto extraído salvo em .cloud-attachments/...6ce71.txt (linha única).
- extrair_blocos_inline: 60 questões (Q1..Q60), disciplina por seção,
  5 alternativas em todas; rodapé removido das alternativas.

Validação (OCR)
- PDF sintético sem camada de texto: 5 questões, 5 gabaritos, alternativas
  e disciplina reconhecidas; ocr=True.
- prova_teste.pdf convertido para imagem (13 páginas): 30 questões e
  disciplina "Português"; ocr=True. O gabarito em tabela dessa página não
  é reconhecido pelo OCR do Windows (a versão com texto reconhece 30/30).

Regressão
- 900 QUESTÕES.pdf: 1057 questões e 1057 gabaritos (extração por linhas;
  OCR não aciona).
- prova_teste.pdf (com texto): 30 questões, 30 gabaritos, disciplina
  "Português".
- PDFs de outros formatos (c82e..., Ifrn-2025): modo inline descartado
  pela sanidade; retornam 0 (comportamento original).

Rodar testes
- PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe -m py_compile importador/importador_pdf.py importador/ocr.py
- PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe - <<'PY'
  import sys; sys.path.insert(0, "importador")
  from pathlib import Path
  from importador_pdf import extrair_blocos_inline
  txt = Path("C:/BancoQuestoes/.cloud-attachments/4049ed7597d5056a7e4c8600a50c0d0354b09bb7251d305acafcf4ee2ad6ce71.txt").read_text(encoding="utf-8")
  print(len(extrair_blocos_inline(txt)))
  PY

Limitações
- Q1..Q60 todos reconstituídos com 5 alternativas (proxy FGV).
- PDF binário original do FGV não está no projeto; validação final no app
  com o PDF real.
- O OCR depende do idioma Português (Brasil) instalado no Windows.
- Tabelas de gabarito em PDFs digitalizados podem não ser reconhecidas
  pelo OCR do Windows; nesse caso o gabarito fica pendente de revisão.