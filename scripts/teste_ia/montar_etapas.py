# Rodada larga: TODA etapa (OS + servico) que o Bryan julgou conforme/nao conforme em OS que a IA ainda nao viu.
# Uma prancha por etapa, ate 4 fotos. Imprime a etapa (que a IA teria no uso de verdade), NUNCA o veredito.
import json, os, sys, random, collections
sys.path.insert(0,'/home/claude/teste_ia/scripts'); import prancha as P
from PIL import Image, ImageOps
base='/home/claude/teste_ia'; num=int(sys.argv[1]); modo=sys.argv[2]; G=P.G   # modo: novas | lote1
porid={x['foto_id']:x for x in G}; vistas=set()
for a in os.listdir(base+'/dados'):
    if a.endswith('_chave.json') and not a.startswith('etapas'):
        for c in json.load(open(base+'/dados/'+a))['itens']:
            vistas.add(c.get('os') or porid[c['foto_id']]['numero_os'])
# modo lote1: OS de que a IA so viu UMA foto solta na primeira rodada (e nenhuma prancha). 'limpa' = essa foto era "nao serve",
# entao o veredito do servico nunca apareceu; as outras sao SEMI-cegas e entram marcadas. As fotos ja vistas ficam fora da prancha.
l1=json.load(open(base+'/dados/lote01_chave.json'))['itens']; vistasf={c['foto_id'] for c in l1}; osl1=collections.defaultdict(list)
for c in l1: osl1[porid[c['foto_id']]['numero_os']].append(c['foto_id'])
fora=set()
for a in('servicos01_chave.json','base01_chave.json'):
    for c in json.load(open(base+'/dados/'+a))['itens']: fora.add(c['os'])
fora|={porid[f]['numero_os'] for f in(704,3472,896,776,917)}|{'2643971512','2644008887','2643516165'}
alvo={o for o in osl1 if o not in fora}
limpa={o for o in alvo if all(porid[f]['veredito'] in('NAO_SERVE','NAO_DA_PARA_JULGAR') for f in osl1[o])}
por=collections.defaultdict(list)
for x in G:
    if x['veredito'] not in('CONFORME','NAO_CONFORME'): continue
    if (modo=='novas' and x['numero_os'] not in vistas) or (modo=='lote1' and x['numero_os'] in alvo and x['foto_id'] not in vistasf): por[(x['numero_os'],(x.get('tss') or '?').strip())].append(x)
uni=[(k,fs) for k,fs in por.items() if len({x['veredito'] for x in fs})==1]
rnd=random.Random(int.from_bytes(os.urandom(8),'big')); rnd.shuffle(uni)
pasta=f'{base}/etapas/rodada{num:02d}'; os.makedirs(pasta,exist_ok=True); chave=[]
for i,((o,tss),fs) in enumerate(uni,1):
    fs=sorted(fs,key=lambda x:(x.get('tirada_em') or '',x['foto_id']))
    if len(fs)>3: fs=[fs[round(j*(len(fs)-1)/2)] for j in range(3)]
    L,A=640,853; cols=len(fs); lin=1
    tela=Image.new('RGB',(cols*L,lin*A),(20,20,20))
    for k,x in enumerate(fs):
        im=ImageOps.fit(ImageOps.exif_transpose(Image.open(f"{base}/fotos/{x['foto_id']}.jpg")).convert('RGB'),(L,A))
        tela.paste(im,(k*L,0))
    tela.save(f'{pasta}/E{i:02d}.jpg','JPEG',quality=85)
    chave.append({'servico':f'E{i:02d}','os':o,'tss':tss,'bryan':fs[0]['veredito'],'fotos':[x['foto_id'] for x in fs],'total_fotos':len(por[(o,tss)]),'limpa':modo=='novas' or o in limpa})
    print(f'E{i:02d} | {tss} | {len(fs)} foto(s)')
json.dump({'rodada':num,'itens':chave},open(f'{base}/dados/etapas{num:02d}_chave.json','w'))
print('OS ja vistas:',len(vistas),'| etapas julgadas em OS novas:',len(por),'| de veredito unico:',len(uni),'| OS novas:',len({k[0] for k in por}),'| fotos C/NC nelas:',sum(len(v) for v in por.values()))
