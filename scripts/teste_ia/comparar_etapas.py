# Compara as respostas da IA com o gabarito, por tipo de etapa. So rodar DEPOIS de gravar as respostas.
import json, sys, collections
base='/home/claude/teste_ia'
G={x['foto_id']:x for x in json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']}
def tipo(t):
    t=t.upper()
    if any(k in t for k in('COMPACTA','SELAR')): return '1 base/provisorio'
    if 'ASFALT' in t or 'ASFALTO' in t: return '2 asfalto final'
    if any(k in t for k in('PASSEIO','CONCRETO','PISO','INFILTRA')): return '3 calcada/concreto'
    return '4 servico principal'
tot=collections.defaultdict(lambda: collections.Counter()); linhas=[]
for n in sys.argv[1:]:
    ch=json.load(open(f'{base}/dados/etapas{n}_chave.json'))['itens']
    R={l.split('|')[0].strip():l.split('|')[1].strip() for l in open(f'{base}/dados/etapas{n}_respostas.txt',encoding='utf-8').read().splitlines()[1:]}
    for c in ch:
        r=R[c['servico']]; b=c['bryan']; t=tipo(c['tss'])
        res='nao julgou' if r=='NAO_DA_PARA_JULGAR' else ('igual' if r==b else ('IA aprovou, ele reprovou' if r=='CONFORME' else 'IA reprovou, ele aprovou'))
        for k in(t,'TOTAL','limpa' if c['limpa'] else 'semi'): tot[k][res]+=1
        obs=sorted({(G[f].get('observacao') or '').strip() for f in c['fotos']}-{''},key=len,reverse=True)
        linhas.append(f"r{n} {c['servico']} OS {c['os']} {'limpa' if c['limpa'] else 'semi '} | {c['tss'][:34]:<34} | ele {b[:5]} | IA {r[:6]} | {res} | fotos {c['fotos']} | {obs[0][:120] if obs else ''}")
print('\n'.join(linhas)); print()
for k in sorted(tot):
    c=tot[k]; n=sum(c.values()); j=n-c['nao julgou']
    print(f"{k:<22} etapas {n:>2} | julgou {j:>2} | igual {c['igual']:>2} | aprovou o reprovado {c['IA aprovou, ele reprovou']} | reprovou o aprovado {c['IA reprovou, ele aprovou']} | nao julgou {c['nao julgou']}")
