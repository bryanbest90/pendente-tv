# Pagina do lote: cada foto com o veredito do Bryan e o da IA lado a lado. Fotos embutidas.
import json, sys, base64, io, html
from PIL import Image
base='/home/claude/teste_ia'; num=int(sys.argv[1])
L=json.load(open(f'{base}/dados/lote{num:02d}_comparado.json',encoding='utf-8'))
NOME={'CONFORME':'Conforme','NAO_CONFORME':'Não conforme','NAO_DA_PARA_JULGAR':'Não dá para julgar','NAO_SERVE':'Não serve'}
def grupo(l):
    b,i=l['bryan'],l['ia']
    if b==i: return 3
    if b=='NAO_CONFORME' and i=='CONFORME': return 0
    if b=='CONFORME' and i=='NAO_CONFORME': return 1
    return 2
TIT=['A IA aprovou o que você reprovou','A IA reprovou o que você aprovou','A IA não julgou o que você julgou','Iguais']
def img(l):
    im=Image.open(f"{base}/lotes/lote{num:02d}/{l['arquivo']}"); im.thumbnail((460,620))
    b=io.BytesIO(); im.save(b,'JPEG',quality=72); return 'data:image/jpeg;base64,'+base64.b64encode(b.getvalue()).decode()
uni=[l for l in L if not l['copia']]
e=html.escape
out=['''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Teste da IA — lote %d</title><style>
:root{--bg:#f6f7f9;--card:#fff;--fg:#15181d;--mut:#5b6472;--lin:#dfe3ea;--ok:#1b7f4b;--ruim:#b4281e;--amb:#9a6a00}
@media(prefers-color-scheme:dark){:root{--bg:#12151a;--card:#1b2027;--fg:#eef1f5;--mut:#a3adbb;--lin:#2c3440;--ok:#5fd39a;--ruim:#ff8a80;--amb:#f0c060}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 "Segoe UI",system-ui,sans-serif;padding:20px max(16px,env(safe-area-inset-right)) 40px max(16px,env(safe-area-inset-left))}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:30px 0 10px;padding-top:14px;border-top:1px solid var(--lin)}p.s{color:var(--mut);margin:0 0 14px;max-width:70ch}
.n{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.n div{background:var(--card);border:1px solid var(--lin);border-radius:10px;padding:10px 14px;min-width:130px}.n b{display:block;font-size:24px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.c{background:var(--card);border:1px solid var(--lin);border-radius:12px;overflow:hidden;min-width:0}.c img{display:block;width:100%%;height:auto}
.t{padding:10px 12px}.t .l{display:flex;justify-content:space-between;gap:8px;margin:2px 0}.t .q{color:var(--mut)}.t .o{color:var(--mut);font-size:13.5px;margin-top:6px}
.CONFORME{color:var(--ok);font-weight:600}.NAO_CONFORME{color:var(--ruim);font-weight:600}.NAO_DA_PARA_JULGAR,.NAO_SERVE{color:var(--amb);font-weight:600}
.id{font-size:12.5px;color:var(--mut)}</style>
<h1>Teste da IA contra o que você julgou — lote %d</h1>
<p class="s">27 fotos sorteadas entre as que estão como “leito” no seu arquivo, julgadas às cegas pela regra de novembro (a da costura), uma foto por vez, sem ver as outras fotos da mesma OS.</p>''' % (num,num)]
ig=sum(1 for l in uni if l['bryan']==l['ia'])
out.append(f'''<div class="n"><div><b>{ig} de {len(uni)}</b>iguais a você</div><div><b>{sum(1 for l in uni if grupo(l)==0)}</b>aprovou o que você reprovou</div><div><b>{sum(1 for l in uni if grupo(l)==1)}</b>reprovou o que você aprovou</div><div><b>{sum(1 for l in uni if grupo(l)==2)}</b>não julgou o que você julgou</div></div>''')
for gi in range(4):
    ls=[l for l in uni if grupo(l)==gi]
    if not ls: continue
    out.append(f'<h2>{TIT[gi]} ({len(ls)})</h2><div class="g">')
    for l in ls:
        out.append(f'''<div class="c"><img src="{img(l)}" alt="foto {l['foto_id']}"><div class="t">
<div class="l"><span class="q">Você</span><span class="{l['bryan']}">{NOME[l['bryan']]}</span></div>
<div class="l"><span class="q">IA</span><span class="{l['ia']}">{NOME[l['ia']]}</span></div>
<div class="o"><b>Sua observação:</b> {e(l['obs']) or '—'}</div><div class="o"><b>Motivo da IA:</b> {e(l['motivo'])}</div>
<div class="id">OS {e(str(l['os']))} · {e(l['tss'] or '')} · foto {l['foto_id']}</div></div></div>''')
    out.append('</div>')
open(f'{base}/saida/Teste IA lote {num:02d}.html','w',encoding='utf-8').write('\n'.join(out))
print('pagina gravada')
