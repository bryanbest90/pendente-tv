# Compara as respostas da IA (v8, etapa de base) com o veredito do Bryan. So roda DEPOIS de as respostas estarem gravadas.
import json, collections
base='/home/claude/teste_ia'
ch={c['arquivo']:c for c in json.load(open(base+'/dados/v8_02_chave.json'))['itens']}
out=[]; t=collections.Counter()
for l in open(base+'/dados/v8_02_respostas.txt',encoding='utf-8'):
    if '|' not in l: continue
    a,v,s=[p.strip() for p in l.split('|',2)]; c=ch[a]; b=c['bryan']
    if v=='NAO_DA_PARA_JULGAR': r='sem veredito'
    elif v==b: r='igual'
    elif v=='CONFORME': r='IA aprovou, ele reprovou'
    else: r='IA reprovou, ele aprovou'
    t[(b,r)]+=1
    out.append({**c,'ia':v,'sinal':s,'resultado':r})
    print(f"{a} foto {c['foto_id']:>5} OS {c['os']:<12} ele={b:<13} ia={v:<19} {r}{'  [ja vista]' if c['ja_vista'] else ''}")
    if r not in('igual','sem veredito'): print('     obs dele:',c.get('obs'))
json.dump({'itens':out},open(base+'/dados/v8_02_comparado.json','w'),ensure_ascii=False,indent=1)
print()
for k,v in sorted(t.items()): print(v,k)
