# Monta um lote as cegas: p01..p30 numa pasta, a chave num arquivo a parte.
# NAO imprime veredito, composicao nem qual foto e repetida.
import json, sys, os, random, io
from PIL import Image
num=int(sys.argv[1]); base='/home/claude/teste_ia'
rnd=random.Random(int.from_bytes(os.urandom(8),'big'))
G=[x for x in json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos'] if x['superficie']=='LEITO']
usadas=set()
for a in os.listdir(base+'/dados'):
    if a.startswith('lote') and a.endswith('_chave.json'):
        usadas|={c['foto_id'] for c in json.load(open(base+'/dados/'+a))['itens']}
G=[x for x in G if x['foto_id'] not in usadas]
por={}
for x in G: por.setdefault(x['veredito'],[]).append(x)
nC=rnd.randint(8,11); nN=rnd.randint(8,11); nS=27-nC-nN
esc=rnd.sample(por['CONFORME'],nC)+rnd.sample(por['NAO_CONFORME'],nN)+rnd.sample(por['NAO_SERVE']+por.get('NAO_DA_PARA_JULGAR',[]),nS)
rep=rnd.sample(esc,3)
itens=[(x,False) for x in esc]+[(x,True) for x in rep]
rnd.shuffle(itens)
pasta=f'{base}/lotes/lote{num:02d}'; os.makedirs(pasta,exist_ok=True)
chave=[]
for i,(x,copia) in enumerate(itens,1):
    nome=f'p{i:02d}.jpg'
    im=Image.open(f"{base}/fotos/{x['foto_id']}.jpg"); im.load()
    from PIL import ImageOps
    im=ImageOps.exif_transpose(im).convert('RGB')
    im.save(f'{pasta}/{nome}','JPEG',quality=rnd.randint(84,93))   # sem EXIF; cada copia com compressao propria
    chave.append({'arquivo':nome,'foto_id':x['foto_id'],'copia':copia})
json.dump({'lote':num,'itens':chave},open(f'{base}/dados/lote{num:02d}_chave.json','w'))
print('lote',num,'montado:',len(chave),'arquivos em',pasta)
