# Teste da regra v7: so as fotos da FINALIZACAO do servico principal (base/provisorio), as cegas.
import json, os, sys, random, collections
sys.path.insert(0,'/home/claude/teste_ia/scripts'); import prancha as P
from PIL import Image, ImageDraw, ImageOps
base='/home/claude/teste_ia'; quantos=int(sys.argv[1]); num=int(sys.argv[2]); vistas=set(sys.argv[3:])
G=P.G; BASE=('COMPACTA','SELAGEM','SELAR BASE')
for a in os.listdir(base+'/dados'):
    if a.endswith('_chave.json'):
        for c in json.load(open(base+'/dados/'+a))['itens']:
            vistas.add(c.get('os') or next(x['numero_os'] for x in G if x['foto_id']==c['foto_id']))
por=collections.defaultdict(list)
for x in G:
    if x['veredito'] in('CONFORME','NAO_CONFORME') and any(k in ((x.get('tss') or '')+' '+(x.get('tse') or '')).upper() for k in BASE): por[x['numero_os']].append(x)
cand=[(o,fs) for o,fs in por.items() if o not in vistas and len({x['veredito'] for x in fs})==1]
rnd=random.Random(int.from_bytes(os.urandom(8),'big')); rnd.shuffle(cand); esc=cand[:quantos]
pasta=f'{base}/base/rodada{num:02d}'; os.makedirs(pasta,exist_ok=True); chave=[]
for i,(o,fs) in enumerate(esc,1):
    fs=sorted(fs,key=lambda x:(x.get('tirada_em') or '',x['foto_id']))[:4]
    L,A=780,1040; cols=2; lin=(len(fs)+1)//2
    tela=Image.new('RGB',(cols*L,lin*A),(20,20,20))
    for k,x in enumerate(fs):
        im=ImageOps.fit(ImageOps.exif_transpose(Image.open(f"{base}/fotos/{x['foto_id']}.jpg")).convert('RGB'),(L,A))
        tela.paste(im,((k%cols)*L,(k//cols)*A))
    tela.save(f'{pasta}/B{i:02d}.jpg','JPEG',quality=86)
    chave.append({'servico':f'B{i:02d}','os':o,'bryan':fs[0]['veredito'],'fotos':[x['foto_id'] for x in fs]})
json.dump({'rodada':num,'itens':chave},open(f'{base}/dados/base{num:02d}_chave.json','w'))
print('OS ja vistas:',len(vistas),'| candidatas novas:',len(cand),'| sorteadas:',len(esc),'|',sorted(os.listdir(pasta)))
