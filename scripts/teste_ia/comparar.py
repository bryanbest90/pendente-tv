import json, sys, collections
base='/home/claude/teste_ia'; num=int(sys.argv[1])
G={x['foto_id']:x for x in json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']}
chave={c['arquivo']:c for c in json.load(open(f'{base}/dados/lote{num:02d}_chave.json'))['itens']}
R={}
for l in open(f'{base}/dados/lote{num:02d}_respostas.txt',encoding='utf-8').read().splitlines()[1:]:
    p=[c.strip() for c in l.split('|')]
    R[p[0]]={'serve':p[1],'veredito':p[2],'momento':p[3],'superficie':p[4],'piso':p[5],'motivo':p[6]}
assert set(R)==set(chave), 'arquivos diferentes'
ia=lambda r: 'NAO_SERVE' if r['serve']=='NAO' else r['veredito']
linhas=[]
for arq in sorted(chave):
    g=G[chave[arq]['foto_id']]; r=R[arq]
    linhas.append({'arquivo':arq,'foto_id':g['foto_id'],'copia':chave[arq]['copia'],'bryan':g['veredito'],'ia':ia(r),
      'obs':g.get('observacao') or '','motivo':r['motivo'],'os':g['numero_os'],'tss':g['tss'],'tse':g.get('tse'),'equipe':g.get('equipe'),
      'sup_ia':r['superficie'],'piso_b':bool(g.get('piso_especial')),'piso_ia':r['piso']=='SIM'})
json.dump(linhas,open(f'{base}/dados/lote{num:02d}_comparado.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
uni=[l for l in linhas if not l['copia']]
print('fotos distintas:',len(uni),' copias plantadas:',len(linhas)-len(uni))
print('composicao (Bryan):',dict(collections.Counter(l['bryan'] for l in uni)))
ordem=['CONFORME','NAO_CONFORME','NAO_DA_PARA_JULGAR','NAO_SERVE']
m=collections.Counter((l['bryan'],l['ia']) for l in uni)
print('\nlinhas = Bryan, colunas = IA'); print(' '*22+''.join(f'{o[:10]:>12}' for o in ordem))
for b in ordem:
    if any(m[(b,i)] for i in ordem): print(f'{b:22}'+''.join(f'{m[(b,i)]:>12}' for i in ordem))
ig=sum(1 for l in uni if l['bryan']==l['ia']); print(f'\nigual ao Bryan: {ig} de {len(uni)}')
jul=[l for l in uni if l['bryan'] in('CONFORME','NAO_CONFORME')]
print('das que ele julgou (C/NC):',len(jul),'| IA igual:',sum(1 for l in jul if l['ia']==l['bryan']),
      '| IA oposta:',sum(1 for l in jul if {l['ia'],l['bryan']}=={'CONFORME','NAO_CONFORME'}),
      '| IA nao julgou:',sum(1 for l in jul if l['ia'] in('NAO_SERVE','NAO_DA_PARA_JULGAR')))
print('IA aprovou o que ele reprovou:',sum(1 for l in uni if l['bryan']=='NAO_CONFORME' and l['ia']=='CONFORME'),
      '| IA reprovou o que ele aprovou:',sum(1 for l in uni if l['bryan']=='CONFORME' and l['ia']=='NAO_CONFORME'))
print('\ncopias: ', end='')
por=collections.defaultdict(list)
for l in linhas: por[l['foto_id']].append(l)
for fid,ls in por.items():
    if len(ls)>1: print(f"{'+'.join(x['arquivo'][:3] for x in ls)} -> {'IGUAL' if len({x['ia'] for x in ls})==1 else 'DIFERENTE'}", end='; ')
print('\n\ndiscordancias:')
for l in uni:
    if l['bryan']!=l['ia']: print(f"  {l['arquivo'][:3]} foto {l['foto_id']:>5} | Bryan {l['bryan']:<18} | IA {l['ia']:<18} | obs dele: {l['obs'][:60]!r} | IA: {l['motivo'][:70]}")
