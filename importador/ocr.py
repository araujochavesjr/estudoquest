"""OCR local para PDFs digitalizados.

Usa o OCR nativo do Windows (Windows.Media.Ocr) via PowerShell. As páginas
são renderizadas com pypdfium2, que já acompanha o ambiente do importador.

O objetivo é produzir o mesmo tipo de texto que o pdfplumber entrega em PDFs
com camada de texto: linhas legíveis, com colunas separadas quando houver,
para que o restante do importador reconheça enunciados, alternativas,
disciplinas, textos de apoio e gabaritos.
"""

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def _caminho_script():
    return Path(__file__).with_name("ocr_windows.ps1")


def ocr_disponivel():
    """Indica se o OCR nativo do Windows pode ser usado nesta máquina."""

    if sys.platform != "win32":
        return False

    if not _caminho_script().exists():
        return False

    return bool(shutil.which("powershell.exe") or shutil.which("powershell"))


def _executar_ocr_windows(diretorio_imagens):
    script = _caminho_script()

    if not script.exists():
        raise RuntimeError(
            "O script de OCR do Windows não foi encontrado: "
            f"{script}"
        )

    powershell = shutil.which("powershell.exe") or shutil.which("powershell")

    if not powershell:
        raise RuntimeError(
            "O PowerShell não foi encontrado. O OCR nativo do Windows "
            "precisa dele para funcionar."
        )

    comando = [
        powershell,
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        str(script),
        "-InputDirectory",
        str(diretorio_imagens),
        "-Language",
        "pt-BR",
    ]

    resultado = subprocess.run(
        comando,
        capture_output=True,
        text=True,
        encoding="utf-8-sig",
        errors="replace",
        timeout=1800,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )

    if resultado.returncode != 0:
        detalhe = (resultado.stderr or resultado.stdout or "").strip()
        raise RuntimeError(
            "O OCR nativo do Windows não conseguiu processar o PDF. "
            + (detalhe or "Verifique se o idioma Português (Brasil) está "
                          "instalado em Configurações > Hora e idioma > Idioma.")
        )

    saida = (resultado.stdout or "").strip()

    if not saida:
        raise RuntimeError(
            "O OCR nativo do Windows não retornou texto. Verifique se o "
            "idioma Português (Brasil) está instalado no Windows."
        )

    try:
        return json.loads(saida)
    except json.JSONDecodeError:
        inicio = saida.find("{")
        fim = saida.rfind("}")

        if inicio != -1 and fim > inicio:
            try:
                return json.loads(saida[inicio:fim + 1])
            except json.JSONDecodeError:
                pass

    raise RuntimeError(
        "O OCR nativo do Windows retornou uma resposta inesperada."
    )


def _renderizar_paginas(caminho, diretorio_saida, dpi=300):
    try:
        import pypdfium2 as pdfium
    except ImportError as erro:
        raise RuntimeError(
            "A biblioteca pypdfium2 é necessária para renderizar as páginas "
            "do PDF para OCR. Instale com: pip install pypdfium2"
        ) from erro

    documento = pdfium.PdfDocument(str(caminho))

    try:
        total = len(documento)

        for indice in range(total):
            pagina = documento[indice]

            try:
                bitmap = pagina.render(scale=dpi / 72)
                imagem = bitmap.to_pil()

                try:
                    imagem.save(
                        Path(diretorio_saida) / f"page-{indice + 1:04d}.png",
                        format="PNG",
                    )
                finally:
                    imagem.close()
                    bitmap.close()
            finally:
                pagina.close()

        return total
    finally:
        documento.close()


def _detectar_divisao_colunas(pagina):
    """Retorna o x da calha entre colunas, se a página tiver duas colunas."""

    largura = float(pagina.get("largura") or 0)

    if largura <= 0:
        return None

    caixas = []

    for linha in pagina.get("linhas", []):
        palavras = linha.get("palavras") or []

        if not palavras:
            continue

        caixas.append((
            min(float(p.get("x0", 0)) for p in palavras),
            max(float(p.get("x1", 0)) for p in palavras),
            linha,
        ))

    if len(caixas) < 8:
        return None

    candidatos = [
        largura / 2,
        largura * 0.45,
        largura * 0.55,
        largura * 0.38,
        largura * 0.62,
    ]

    for posicao in candidatos:
        cruzando = sum(
            1 for x0, x1, _ in caixas
            if x0 < posicao < x1
        )

        if cruzando / len(caixas) > 0.15:
            continue

        esquerda = sum(
            1 for x0, x1, _ in caixas
            if (x0 + x1) / 2 < posicao
        )
        direita = len(caixas) - esquerda

        if esquerda < len(caixas) * 0.2:
            continue

        if direita < len(caixas) * 0.2:
            continue

        return posicao

    return None


def _texto_da_linha(linha):
    palavras = linha.get("palavras") or []

    if not palavras:
        return str(linha.get("texto") or "").strip()

    ordenadas = sorted(
        palavras,
        key=lambda palavra: (
            float(palavra.get("x0", 0)),
            float(palavra.get("y0", 0)),
        ),
    )

    return " ".join(
        str(palavra.get("texto") or "").strip()
        for palavra in ordenadas
        if str(palavra.get("texto") or "").strip()
    )


def _agrupar_linhas_por_y(linhas):
    """Junta linhas que estão na mesma faixa horizontal.

    Em impressões de sites de questões, o rótulo "A)" fica em uma coluna
    estreita e o texto da alternativa em outra, mas ambos na mesma linha
    visual. O OCR pode devolver todos os rótulos antes dos textos; agrupar
    por y reconstrói "A) texto" corretamente.
    """

    itens = []

    for linha in linhas:
        palavras = linha.get("palavras") or []

        if not palavras:
            continue

        x0 = min(float(p.get("x0", 0)) for p in palavras)
        x1 = max(float(p.get("x1", 0)) for p in palavras)
        y0 = min(float(p.get("y0", 0)) for p in palavras)
        y1 = max(float(p.get("y1", 0)) for p in palavras)
        texto = _texto_da_linha(linha)

        if not texto:
            continue

        itens.append({
            "x0": x0,
            "x1": x1,
            "y0": y0,
            "y1": y1,
            "centro": (y0 + y1) / 2,
            "texto": texto,
        })

    if not itens:
        return ""

    alturas = sorted(
        item["y1"] - item["y0"]
        for item in itens
        if item["y1"] > item["y0"]
    )
    altura_mediana = alturas[len(alturas) // 2] if alturas else 40
    tolerancia = max(8.0, altura_mediana * 0.6)

    itens.sort(key=lambda item: (item["centro"], item["x0"]))
    grupos = []

    for item in itens:
        if grupos and abs(item["centro"] - grupos[-1]["centro"]) <= tolerancia:
            grupos[-1]["itens"].append(item)
            grupos[-1]["centro"] = sum(
                membro["centro"] for membro in grupos[-1]["itens"]
            ) / len(grupos[-1]["itens"])
        else:
            grupos.append({"centro": item["centro"], "itens": [item]})

    resultado = []

    for grupo in sorted(grupos, key=lambda item: item["centro"]):
        partes = [
            item["texto"]
            for item in sorted(grupo["itens"], key=lambda item: item["x0"])
            if item["texto"]
        ]

        if partes:
            resultado.append(" ".join(partes))

    return "\n".join(resultado)


def _texto_da_pagina(pagina):
    linhas = pagina.get("linhas") or []

    if not linhas:
        return ""

    divisao = _detectar_divisao_colunas(pagina)

    if divisao is None:
        return _agrupar_linhas_por_y(linhas)

    esquerda = []
    direita = []

    for linha in linhas:
        palavras = linha.get("palavras") or []

        if not palavras:
            texto = _texto_da_linha(linha)

            if texto:
                esquerda.append((float(linha.get("y0", 0)), texto))

            continue

        lado_esquerdo = []
        lado_direito = []

        for palavra in palavras:
            centro = (
                float(palavra.get("x0", 0))
                + float(palavra.get("x1", 0))
            ) / 2

            if centro < divisao:
                lado_esquerdo.append(palavra)
            else:
                lado_direito.append(palavra)

        if lado_esquerdo:
            esquerda.append((
                min(float(p.get("y0", 0)) for p in lado_esquerdo),
                " ".join(
                    str(p.get("texto") or "").strip()
                    for p in sorted(
                        lado_esquerdo,
                        key=lambda item: float(item.get("x0", 0)),
                    )
                    if str(p.get("texto") or "").strip()
                ),
            ))

        if lado_direito:
            direita.append((
                min(float(p.get("y0", 0)) for p in lado_direito),
                " ".join(
                    str(p.get("texto") or "").strip()
                    for p in sorted(
                        lado_direito,
                        key=lambda item: float(item.get("x0", 0)),
                    )
                    if str(p.get("texto") or "").strip()
                ),
            ))

    linhas_esquerda = [
        texto for _, texto in sorted(esquerda, key=lambda item: item[0])
        if texto
    ]
    linhas_direita = [
        texto for _, texto in sorted(direita, key=lambda item: item[0])
        if texto
    ]

    return "\n".join(linhas_esquerda) + "\n" + "\n".join(linhas_direita)


def normalizar_letra_ocr(letra):
    """Corrige confusões comuns do OCR em letras de gabarito (A-E)."""

    texto = str(letra or "").strip().upper()

    if len(texto) != 1:
        return texto

    mapa = {
        "I": "A",
        "L": "A",
        "1": "A",
        "O": "D",
        "0": "D",
        "G": "C",
    }

    return mapa.get(texto, texto)


def extrair_blocos_gabarito_ocr(caminho):
    """Extrai blocos de gabarito de PDFs digitalizados/sem mapa Unicode.

    O layout do gabarito do Cespe/PCI costuma ser uma grade: o número da
    questão fica numa linha e a letra logo abaixo, na mesma coluna. O OCR
    genérico lê por linha e perde o pareamento; esta função pareia por
    proximidade vertical/horizontal.
    """

    if not ocr_disponivel():
        return []

    with tempfile.TemporaryDirectory(prefix="bancoquestoes-ocr-") as temporario:
        total = _renderizar_paginas(caminho, temporario)

        if total == 0:
            return []

        dados = _executar_ocr_windows(temporario)
        paginas = dados.get("paginas") or []

        if isinstance(paginas, dict):
            paginas = [paginas]

        paginas = sorted(
            paginas, key=lambda item: int(item.get("pagina", 0))
        )

        blocos = []

        for pagina in paginas:
            palavras = []

            for linha in pagina.get("linhas") or []:
                for palavra in linha.get("palavras") or []:
                    palavras.append(palavra)

            usados = set()
            pares = []

            for indice, palavra in enumerate(palavras):
                bruto = str(palavra.get("texto") or "").strip()
                numero_texto = bruto

                if bruto in ("I", "l", "|"):
                    numero_texto = "1"

                if not numero_texto.isdigit():
                    continue

                try:
                    numero = int(numero_texto)
                except ValueError:
                    continue

                melhor = None

                for j, outra in enumerate(palavras):
                    if j in usados or j == indice:
                        continue

                    texto_letra = str(
                        outra.get("texto") or ""
                    ).strip().upper()
                    letra = normalizar_letra_ocr(texto_letra)

                    if letra not in "ABCDE" and texto_letra not in (
                        "X", "x"
                    ):
                        continue

                    if texto_letra in ("X", "x"):
                        letra = "X"

                    try:
                        dx = abs(
                            float(outra.get("x0", 0))
                            - float(palavra.get("x0", 0))
                        )
                        dy = float(outra.get("y0", 0)) - float(
                            palavra.get("y0", 0)
                        )
                    except (TypeError, ValueError):
                        continue

                    if dx <= 35 and 15 <= dy <= 80:
                        if melhor is None or dy < melhor[0]:
                            melhor = (dy, j, letra)

                if melhor is not None:
                    usados.add(melhor[1])
                    pares.append({"numero": numero, "letra": melhor[2]})

            if len(pares) < 3:
                continue

            titulo = ""

            for linha in pagina.get("linhas") or []:
                texto_linha = str(linha.get("texto") or "")

                if "DISCIPLINA" in texto_linha.upper() or (
                    "GABARITO" in texto_linha.upper()
                    and len(texto_linha) < 80
                ):
                    titulo = texto_linha.strip()
                    break

            if not titulo:
                titulo = f"Gabarito - página {pagina.get('pagina')}"

            blocos.append({"titulo": titulo, "respostas": pares})

        return blocos


def extrair_textos_ocr(caminho):
    """Renderiza o PDF e devolve uma lista de textos, uma por página."""

    if not ocr_disponivel():
        raise RuntimeError(
            "O OCR local está disponível apenas no Windows, com o pacote "
            "de idioma Português (Brasil) instalado."
        )

    with tempfile.TemporaryDirectory(prefix="bancoquestoes-ocr-") as temporario:
        total = _renderizar_paginas(caminho, temporario)

        if total == 0:
            return []

        dados = _executar_ocr_windows(temporario)
        paginas = dados.get("paginas") or []

        if isinstance(paginas, dict):
            paginas = [paginas]

        return [
            _texto_da_pagina(pagina)
            for pagina in sorted(
                paginas,
                key=lambda item: int(item.get("pagina", 0)),
            )
        ]
