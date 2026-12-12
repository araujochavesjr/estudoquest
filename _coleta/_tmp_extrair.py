import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "importador"))
import servico_materiais as sm

pdfs = [
 "Administração Pública › Ética no Serviço Público — Impressão.pdf",
 "Português › Concordância Verbal — Impressão.pdf",
 "cfseduc10_010_10.pdf",
 "cfseduc10_100_1.pdf",
 "seduc_000_1.pdf",
 "seduc_010_14.pdf",
 "Combined.pdf",
 "mampb_professor_de_lingua_portuguesa.pdf",
 "peb_ii_professor_de_educacao_basica_ii_lingua_portuguesa.pdf",
 "professor_educacao_basica_ii_portugues.pdf",
]
root = Path(__file__).resolve().parent.parent
outdir = Path(__file__).resolve().parent
for p in pdfs:
    caminho = root / p
    if not caminho.exists():
        print("MISSING", p); continue
    r = sm.extrair_material(caminho)
    texto = "\n\n".join(f"--- PAGINA {pg['numero']} ---\n{pg['texto']}" for pg in r["paginas"])
    safe = p.replace("/", "_").replace("\\", "_").replace(" ", "_").replace("›","").replace("—","")
    (outdir / (safe + ".txt")).write_text(texto, encoding="utf-8")
    print("OK", p, len(texto))
print("done")
