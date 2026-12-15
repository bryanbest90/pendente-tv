# Teste da v8, o lado de APROVAR: fotos da etapa de base (compactar e selar) com veredito do Bryan,
# conformes e nao conformes misturadas. Imprime so o arquivo e se a foto ja passou pela IA em rodada anterior.
# O veredito fica na chave. Ficam de fora: as fotos de referencia e as etapas delas, e as OS estudadas abertas.
import json, os, random, shutil
base='/home/claude/teste_ia'
G=json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']; porid={x['foto_id']:x for x in G}
vistas=set()
for a in os.listdir(base+'/dados'):
    if a.endswith('_chave.json') and not a.startswith('v8_02'):
        for c in json.load(open(base+'/dados/'+a))['itens']:
            fs=c.get('fotos'); fs=fs if isinstance(fs,list) else [c.get('foto_id')]
            for f in fs:
                if f: vistas.add(f)
abertas=(623,3703,621,3481,729,728,599,598,3613,3616,630,629,628,704,3472,896,776,917)
etfora={(porid[f]['numero_os'],(porid[f].get('tss') or '').strip()) for f in abertas if f in porid}
osfora={'2643971512','2644008887','2643516165','26110479238'}
cand=[x for x in G if (x.get('tss') or '').strip().startswith('COMPACTAR E SELAR BASE')
      and x['veredito'] in('CONFORME','NAO_CONFORME') and x['numero_os'] not in osfora
      and (x['numero_os'],(x.get('tss') or '').strip()) not in etfora]
rnd=random.Random(int.from_bytes(os.urandom(8),'big')); rnd.shuffle(cand)
c=[x for x in cand if x['veredito']=='CONFORME'][:20]; n=[x for x in cand if x['veredito']=='NAO_CONFORME'][:12]
lote=c+n; rnd.shuffle(lote)
pasta=base+'/v8/rodada02'; shutil.rmtree(pasta,ignore_errors=True); os.makedirs(pasta); chave=[]
for i,x in enumerate(lote,1):
    shutil.copy(f"{base}/fotos/{x['foto_id']}.jpg",f'{pasta}/b{i:02d}.jpg')
    chave.append({'arquivo':f'b{i:02d}','foto_id':x['foto_id'],'os':x['numero_os'],'tss':(x.get('tss') or '').strip(),
                  'bryan':x['veredito'],'obs':x.get('observacao'),'ja_vista':x['foto_id'] in vistas})
json.dump({'itens':chave},open(base+'/dados/v8_02_chave.json','w'))
print('fotos:',len(lote),'| ja vistas em rodada anterior:',sum(k['ja_vista'] for k in chave),'| OS:',len({k['os'] for k in chave}))
