# Sorteia servicos (OS) para o teste por servico, as cegas. Nao imprime veredito.
import json, os, sys, random, collections
sys.path.insert(0,'/home/claude/teste_ia/scripts'); import prancha as P
base='/home/claude/teste_ia'; quantos=int(sys.argv[1]); num=int(sys.argv[2])
G=P.G; ASF=('ASFALT','CAPA ASF','SELAR BASE','SELAGEM DA BASE')
vistas=set(sys.argv[3:])
for a in os.listdir(base+'/dados'):
    if a.endswith('_chave.json') and a.startswith('lote'):
        vistas|={next(x['numero_os'] for x in G if x['foto_id']==c['foto_id']) for c in json.load(open(base+'/dados/'+a))['itens']}
    if a.startswith('servicos') and a.endswith('_chave.json'):
        vistas|={c['os'] for c in json.load(open(base+'/dados/'+a))['itens']}
por=collections.defaultdict(list)
for x in G: por[x['numero_os']].append(x)
cand=[]
for os_,fs in por.items():
    if os_ in vistas or len(fs)>24: continue
    v=[x['veredito'] for x in fs if x['veredito'] in('CONFORME','NAO_CONFORME') and any(k in ((x.get('tss') or '')+' '+(x.get('tse') or '')).upper() for k in ASF)]
    if len(v)>=2 and len(set(v))==1: cand.append((os_,v[0],len(v)))
rnd=random.Random(int.from_bytes(os.urandom(8),'big')); rnd.shuffle(cand)
esc=cand[:quantos]; chave=[]; pasta=f'{base}/servicos/rodada{num:02d}'; os.makedirs(pasta,exist_ok=True)
for i,(os_,v,n) in enumerate(esc,1):
    s,nf=P.prancha(os_,f'{pasta}/S{i:02d}',cego=True)
    chave.append({'servico':f'S{i:02d}','os':os_,'bryan':v,'julgadas':n,'fotos':nf,'pranchas':len(s)})
json.dump({'rodada':num,'itens':chave},open(f'{base}/dados/servicos{num:02d}_chave.json','w'))
print('OS ja vistas e deixadas de fora:',len(vistas),'| candidatas:',len(cand),'| sorteadas:',len(esc))
print('pranchas:',sorted(os.listdir(pasta)))
