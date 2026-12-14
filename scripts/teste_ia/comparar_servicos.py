import json, sys
base='/home/claude/teste_ia'; num=int(sys.argv[1])
ch={c['servico']:c for c in json.load(open(f'{base}/dados/servicos{num:02d}_chave.json'))['itens']}
G=json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']
R={}
for l in open(f'{base}/dados/servicos{num:02d}_respostas.txt',encoding='utf-8').read().splitlines()[1:]:
    p=[c.strip() for c in l.split('|')]; R[p[0]]=p
ig=0
for s in sorted(ch):
    c=ch[s]; r=R[s]; ok=c['bryan']==r[1]; ig+=ok
    obs=sorted({(x.get('observacao') or '').strip() for x in G if x['numero_os']==c['os'] and x['veredito'] in('CONFORME','NAO_CONFORME')}-{''},key=len,reverse=True)
    print(f"{s} OS {c['os']} | Bryan {c['bryan']:<13} ({c['julgadas']} fotos) | IA {r[1]:<13} | {'IGUAL' if ok else 'DIFERENTE'}")
    for o in obs[:3]: print('      obs dele:',o[:150])
print(f'\nigual: {ig} de {len(ch)}')
print('IA aprovou o que ele reprovou:',sum(1 for s in ch if ch[s]['bryan']=='NAO_CONFORME' and R[s][1]=='CONFORME'),
      '| IA reprovou o que ele aprovou:',sum(1 for s in ch if ch[s]['bryan']=='CONFORME' and R[s][1]=='NAO_CONFORME'))
