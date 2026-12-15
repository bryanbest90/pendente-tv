# Teste da v8, foto por foto em tamanho cheio. Material: as fotos que a IA NUNCA viu e cujo veredito nunca apareceu —
# as das etapas de veredito MISTO (ficaram fora da rodada das 45, que so pegou etapa de veredito unico).
# Imprime so a etapa. O veredito fica na chave.
import json, os, sys, random, collections, shutil
base='/home/claude/teste_ia'
G=json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']; porid={x['foto_id']:x for x in G}
vistas=set()   # toda foto que ja entrou em alguma prancha ou lote
for a in os.listdir(base+'/dados'):
    if a.endswith('_chave.json') and not a.startswith('v8'):
        for c in json.load(open(base+'/dados/'+a))['itens']:
            fs=c.get('fotos'); fs=fs if isinstance(fs,list) else [c.get('foto_id')]
            for f in fs:
                if f: vistas.add(f)
osfora=set()   # OS de que a IA viu TODAS as fotos (rodada por servico) ou estudou abertas
for c in json.load(open(base+'/dados/servicos01_chave.json'))['itens']: osfora.add(c['os'])
osfora|={porid[f]['numero_os'] for f in(704,3472,896,776,917)}|{'2643971512','2644008887','2643516165','26110479238'}
osbase={c['os'] for c in json.load(open(base+'/dados/base01_chave.json'))['itens']}   # o veredito da base delas eu sei: ficam fora
por=collections.defaultdict(list)
for x in G:
    if x['veredito'] in('CONFORME','NAO_CONFORME') and x['numero_os'] not in osfora|osbase: por[(x['numero_os'],(x.get('tss') or '?').strip())].append(x)
misto=[x for k,v in por.items() if len({y['veredito'] for y in v})>1 for x in v if x['foto_id'] not in vistas]
rnd=random.Random(int.from_bytes(os.urandom(8),'big')); rnd.shuffle(misto)
pasta=base+'/v8/rodada01'; shutil.rmtree(pasta,ignore_errors=True); os.makedirs(pasta); chave=[]
for i,x in enumerate(misto,1):
    shutil.copy(f"{base}/fotos/{x['foto_id']}.jpg",f'{pasta}/q{i:02d}.jpg')
    chave.append({'arquivo':f'q{i:02d}','foto_id':x['foto_id'],'os':x['numero_os'],'tss':(x.get('tss') or '?').strip(),'bryan':x['veredito']})
    print(f"q{i:02d} | {(x.get('tss') or '?').strip()[:44]}")
json.dump({'itens':chave},open(base+'/dados/v8_01_chave.json','w'))
print('fotos:',len(misto),'| etapas mistas:',len({(c['os'],c['tss']) for c in chave}),'| OS:',len({c['os'] for c in chave}))
