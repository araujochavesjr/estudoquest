import json, sys, os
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
 "ilide.info-apostila-resolucao-de-questoes-legalle-1550-pr_902fccbdd67a5feb9579ef48e29cd501.pdf",
]
root = Path(__file__).resolve().parent.parent
out = {}
for p in pdfs:
    caminho = root / p
    if not caminho.exists():
        print("MISSING", p); continue
    try:
        r = sm.extrair_material(caminho)
        out[p] = {"total_paginas": r["total_paginas"], "sumario": r["sumario"]}
        print("OK", p, r["total_paginas"], "sumario_items=", len(r["sumario"]))
    except Exception as e:
        print("ERR", p, e)
Path(__file__).resolve().parent.joinpath("sumarios.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print("saved")
