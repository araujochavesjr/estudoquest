import json, re
from collections import Counter, defaultdict
qs = json.load(open("questoes_cespe_portugues.json", encoding="utf-8"))
COD = re.compile(r'\b[Tt]exto\s+((?:CB|CG)?\d{1,2}[A-Z]\d?[A-Z]{3})\b')
OUTROS = re.compile(r'\b[Tt]exto\s+(acima|apresentado|precedente|anterior|a seguir|abaixo|I|II|III|IV|V)\b')
com_code, com_outro, semnada = [], [], []
for q in qs:
    m = COD.search(q["enunciado"])
    if m: com_code.append((q, m.group(1)))
    elif OUTROS.search(q["enunciado"]): com_outro.append(q)
    else: semnada.append(q)
print("com codigo explicito:", len(com_code))
print("citam 'texto acima/apresentado/romano':", len(com_outro))
print("sem referencia a texto:", len(semnada))
c = Counter(k for _,k in com_code)
print("codigos distintos:", len(c))
grp = defaultdict(Counter)
for q,k in com_code: grp[k][q["ano"]] += 1
for k,v in c.most_common():
    print(f"  {k:10} {v:4}  {dict(sorted(grp[k].items()))}")
