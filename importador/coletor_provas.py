
import hashlib
import time
import csv
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse, unquote

import requests


# Pastas do projeto
PASTA_IMPORTADOR = Path(__file__).resolve().parent
PASTA_PROJETO = PASTA_IMPORTADOR.parent
ARQUIVO_LINKS = PASTA_IMPORTADOR / "links_provas.txt"
PASTA_DESTINO = PASTA_PROJETO / "provas_baixadas"
ARQUIVO_HISTORICO = PASTA_DESTINO / "downloads.csv"

# Intervalo entre downloads
INTERVALO = 2

# Tempo máximo de espera por resposta
TIMEOUT = 30

# Identificação do programa
HEADERS = {
    "User-Agent": "BancoQuestoes/1.0 (coletor de PDFs para uso pessoal)"
}


def calcular_hash(conteudo):
    """Calcula o hash SHA-256 de um arquivo."""
    return hashlib.sha256(conteudo).hexdigest()


def nome_arquivo_da_url(url):
    """Obtém o nome do arquivo a partir da URL."""
    caminho = urlparse(url).path
    nome = unquote(Path(caminho).name)

    if not nome:
        nome = f"prova_{int(time.time())}.pdf"

    if not nome.lower().endswith(".pdf"):
        nome += ".pdf"

    return nome



def registrar_download(prova, arquivo, situacao):
    """Registra a tentativa de download e os metadados da prova."""

    ARQUIVO_HISTORICO.parent.mkdir(parents=True, exist_ok=True)

    arquivo_novo = not ARQUIVO_HISTORICO.exists()

    campos = [
        "data",
        "arquivo",
        "esfera",
        "estado",
        "municipio",
        "instituicao",
        "banca",
        "cargo",
        "ano",
        "disciplina",
        "url",
        "situacao"
    ]

    with open(
        ARQUIVO_HISTORICO,
        "a",
        newline="",
        encoding="utf-8-sig"
    ) as csvfile:

        escritor = csv.DictWriter(csvfile, fieldnames=campos)

        if arquivo_novo:
            escritor.writeheader()

        escritor.writerow({
            "data": datetime.now().strftime("%d/%m/%Y %H:%M:%S"),
            "arquivo": arquivo,
            "esfera": prova.get("esfera", ""),
            "estado": prova.get("estado", ""),
            "municipio": prova.get("municipio", ""),
            "instituicao": prova.get("instituicao", ""),
            "banca": prova.get("banca", ""),
            "cargo": prova.get("cargo", ""),
            "ano": prova.get("ano", ""),
            "disciplina": prova.get("disciplina", ""),
            "url": prova.get("url", ""),
            "situacao": situacao
        })





def baixar_pdf(prova, pasta):
    """Baixa o PDF, evita duplicações e registra os metadados."""

    url = prova["url"]

    try:
        resposta = requests.get(
            url,
            headers=HEADERS,
            timeout=TIMEOUT,
            stream=True
        )

        resposta.raise_for_status()

        conteudo = resposta.content

        if not conteudo.startswith(b"%PDF-"):
            print(f"IGNORADO: o endereço não retornou um PDF válido: {url}")
            registrar_download(prova, "", "arquivo inválido")
            return False

        identificador = calcular_hash(conteudo)

        for arquivo in PASTA_DESTINO.rglob("*.pdf"):
            if calcular_hash(arquivo.read_bytes()) == identificador:
                print(f"DUPLICADO: {arquivo.name}")
                registrar_download(prova, arquivo.name, "duplicado")
                return False

        pasta.mkdir(parents=True, exist_ok=True)

        nome = nome_arquivo_da_url(url)
        destino = pasta / nome

        contador = 1
        while destino.exists():
            destino = pasta / f"{Path(nome).stem}_{contador}.pdf"
            contador += 1

        destino.write_bytes(conteudo)

        print(f"BAIXADO: {destino}")

        registrar_download(prova, destino.name, "baixado")

        return True

    except requests.RequestException as erro:
        print(f"ERRO AO BAIXAR: {url}")
        print(f"Detalhe: {erro}")
        registrar_download(prova, "", "erro de download")
        return False

    except OSError as erro:
        print(f"ERRO AO SALVAR: {url}")
        print(f"Detalhe: {erro}")
        registrar_download(prova, "", "erro ao salvar")
        return False





def executar():
    """Lê o catálogo de provas e realiza os downloads."""

    arquivo_provas = PASTA_IMPORTADOR / "provas.csv"

    if not arquivo_provas.exists():
        print("Arquivo provas.csv não encontrado.")
        return

    with open(
        arquivo_provas,
        "r",
        newline="",
        encoding="utf-8-sig"
    ) as csvfile:

        provas = list(csv.DictReader(csvfile))

    if not provas:
        print("O catálogo provas.csv está vazio.")
        return

    print(f"Provas encontradas: {len(provas)}")

    pastas = {
        "municipal": "municipais",
        "estadual": "estaduais",
        "federal": "federais"
    }

    baixados = 0

    for indice, prova in enumerate(provas):

        esfera = prova.get("esfera", "").strip().lower()
        url = prova.get("url", "").strip()

        if esfera not in pastas:
            print(f"ESFERA INVÁLIDA: {esfera}")
            continue

        if not url.startswith(("https://", "http://")):
            print(f"URL INVÁLIDA: {url}")
            continue

        prova["esfera"] = esfera
        prova["url"] = url

        pasta_destino = PASTA_DESTINO / pastas[esfera]

        if baixar_pdf(prova, pasta_destino):
            baixados += 1

        if indice < len(provas) - 1:
            time.sleep(INTERVALO)

    print("\nProcesso concluído.")
    print(f"Arquivos baixados: {baixados}")



if __name__ == "__main__":
    executar()
