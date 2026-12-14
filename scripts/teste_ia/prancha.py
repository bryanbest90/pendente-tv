# Prancha de uma OS: todas as fotos em ordem, numa imagem so (ou em varias), com a etapa escrita.
# modo "aberto" escreve o veredito do Bryan; modo "cego" nao escreve veredito nem numero de OS.
import json, sys, os
from PIL import Image, ImageDraw, ImageFont, ImageOps
base='/home/claude/teste_ia'
G=json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',17)
CURTO={'CONFORME':'C','NAO_CONFORME':'NC','NAO_DA_PARA_JULGAR':'?','NAO_SERVE':'-'}
def fotos_da_os(os_):
    return sorted([x for x in G if x['numero_os']==os_], key=lambda x:(x.get('data_execucao') or '', x.get('tirada_em') or '', x['foto_id']))
def prancha(os_, destino, cego=False, cols=4, larg=390, por_folha=12):
    fs=fotos_da_os(os_); saidas=[]
    for k in range(0,len(fs),por_folha):
        lote=fs[k:k+por_folha]; alt=int(larg*4/3); barra=44
        lin=(len(lote)+cols-1)//cols
        tela=Image.new('RGB',(cols*larg,lin*(alt+barra)),(20,20,20)); d=ImageDraw.Draw(tela)
        for i,x in enumerate(lote):
            im=ImageOps.exif_transpose(Image.open(f"{base}/fotos/{x['foto_id']}.jpg")).convert('RGB')
            im=ImageOps.fit(im,(larg,alt),centering=(0.5,0.5)) if abs(im.width/im.height-0.75)<0.12 else ImageOps.pad(im,(larg,alt),color=(20,20,20))
            cx,cy=(i%cols)*larg,(i//cols)*(alt+barra)
            tela.paste(im,(cx,cy+barra))
            n=k+i+1; dia=(x.get('data_execucao') or '')[5:10]
            t1=f"{n} · {dia} · {(x.get('tse') or x.get('tss') or '')[:26]}"
            t2='' if cego else f"foto {x['foto_id']} · Bryan: {CURTO[x['veredito']]}"
            d.text((cx+5,cy+3),t1,fill=(255,255,255),font=F)
            if t2: d.text((cx+5,cy+23),t2,fill=(255,210,90),font=F)
        p=f"{destino}_{k//por_folha+1}.jpg"; tela.save(p,'JPEG',quality=85); saidas.append(p)
    return saidas,len(fs)
if __name__=='__main__':
    os.makedirs(base+'/pranchas',exist_ok=True)
    for os_ in sys.argv[1:]:
        s,n=prancha(os_,f"{base}/pranchas/aberta_{os_}")
        print(os_,n,'fotos ->',[os.path.basename(p) for p in s])
