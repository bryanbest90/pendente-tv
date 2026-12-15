# Pagina das rodadas por etapa: a prancha que a IA viu, o veredito dela e o do Bryan. Fotos embutidas (nao vai para o repositorio).
import json, sys, base64, io, html
from PIL import Image
base='/home/claude/teste_ia'; rod=sys.argv[1:]; e=html.escape
G={x['foto_id']:x for x in json.load(open(base+'/dados/gabarito.json',encoding='utf-8'))['fotos']}
NOME={'CONFORME':'Conforme','NAO_CONFORME':'Não conforme','NAO_DA_PARA_JULGAR':'Não julgou'}
L=[]
for n in rod:
    R={l.split('|')[0].strip():[p.strip() for p in l.split('|')[1:]] for l in open(f'{base}/dados/etapas{n}_respostas.txt',encoding='utf-8').read().splitlines()[1:]}
    for c in json.load(open(f'{base}/dados/etapas{n}_chave.json'))['itens']:
        obs=sorted({(G[f].get('observacao') or '').strip() for f in c['fotos']}-{''},key=len,reverse=True)
        L.append(dict(c,ia=R[c['servico']][0],motivo=R[c['servico']][1],obs=obs[0] if obs else '',arq=f"{base}/etapas/rodada{n}/{c['servico']}.jpg"))
def grupo(l):
    if l['ia']=='NAO_DA_PARA_JULGAR': return 2
    if l['ia']==l['bryan']: return 3
    return 0 if l['ia']=='CONFORME' else 1
TIT=['A IA aprovou o que você reprovou','A IA reprovou o que você aprovou','A IA não julgou','Iguais']
def img(l):
    im=Image.open(l['arq']); im.thumbnail((960,640)); b=io.BytesIO(); im.save(b,'JPEG',quality=70); return 'data:image/jpeg;base64,'+base64.b64encode(b.getvalue()).decode()
out=['''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Teste da IA — por etapa</title><style>
:root{--bg:#f6f7f9;--card:#fff;--fg:#15181d;--mut:#5b6472;--lin:#dfe3ea;--ok:#1b7f4b;--ruim:#b4281e;--amb:#9a6a00}
@media(prefers-color-scheme:dark){:root{--bg:#12151a;--card:#1b2027;--fg:#eef1f5;--mut:#a3adbb;--lin:#2c3440;--ok:#5fd39a;--ruim:#ff8a80;--amb:#f0c060}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 "Segoe UI",system-ui,sans-serif;padding:20px max(16px,env(safe-area-inset-right)) 40px max(16px,env(safe-area-inset-left))}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:30px 0 10px;padding-top:14px;border-top:1px solid var(--lin)}p.s{color:var(--mut);margin:0 0 14px;max-width:75ch}
.n{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.n div{background:var(--card);border:1px solid var(--lin);border-radius:10px;padding:10px 14px;min-width:130px}.n b{display:block;font-size:24px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:14px}@media(max-width:480px){.g{grid-template-columns:1fr}}
.c{background:var(--card);border:1px solid var(--lin);border-radius:12px;overflow:hidden;min-width:0}.c img{display:block;width:100%;height:auto}
.t{padding:10px 12px}.t .l{display:flex;justify-content:space-between;gap:8px;margin:2px 0}.t .q{color:var(--mut)}.t .o{color:var(--mut);font-size:13.5px;margin-top:6px}
.CONFORME{color:var(--ok);font-weight:600}.NAO_CONFORME{color:var(--ruim);font-weight:600}.NAO_DA_PARA_JULGAR{color:var(--amb);font-weight:600}
.id{font-size:12.5px;color:var(--mut)}</style>
<h1>Teste da IA contra o que você julgou — por etapa</h1>
<p class="s">45 etapas em 31 OS, julgadas às cegas pela regra da linha do corte. Cada quadro é o que a IA viu: até 3 fotos da etapa, entre as que você julgou conforme ou não conforme.</p>''']
c=[sum(1 for l in L if grupo(l)==i) for i in range(4)]
out.append(f'<div class="n"><div><b>{c[3]} de {len(L)}</b>iguais a você</div><div><b>{c[0]}</b>aprovou o que você reprovou</div><div><b>{c[1]}</b>reprovou o que você aprovou</div><div><b>{c[2]}</b>não julgou</div></div>')
for gi in range(4):
    ls=[l for l in L if grupo(l)==gi]
    if not ls: continue
    out.append(f'<h2>{TIT[gi]} ({len(ls)})</h2><div class="g">')
    for l in ls:
        out.append(f'''<div class="c"><img src="{img(l)}" alt="etapa da OS {l['os']}"><div class="t"><div class="id">OS {l['os']} · {e(l['tss'])} · fotos {', '.join(map(str,l['fotos']))}</div>
<div class="l"><span class="q">Você</span><span class="{l['bryan']}">{NOME[l['bryan']]}</span></div><div class="l"><span class="q">IA</span><span class="{l['ia']}">{NOME[l['ia']]}</span></div>
<div class="o">IA: {e(l['motivo'])}</div>{f'<div class="o">Você: {e(l["obs"])}</div>' if l['obs'] else ''}</div></div>''')
    out.append('</div>')
open(f'{base}/saida/Teste IA por etapa.html','w',encoding='utf-8').write('\n'.join(out))
print(c, round(len('\n'.join(out))/1e6,1),'MB')
