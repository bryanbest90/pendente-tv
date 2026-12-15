# Pagina do teste da v8: cada foto com o veredito do Bryan e o da IA. Fotos embutidas (nao vai para o repositorio).
import json, base64, io, html
from PIL import Image
base='/home/claude/teste_ia'; e=html.escape
L=json.load(open(base+'/dados/v8_02_comparado.json',encoding='utf-8'))['itens']
for l in L: l['res']=l['resultado']; l['motivo']=l['sinal']
ERRO={678:'O que deixei passar: aprovei pela borda direita e pela de baixo sem ampliar. De perto, a borda de cima é irregular e o lado esquerdo não tem linha.',773:'O que deixei passar: só a borda de baixo é linha de serra. As outras ondulam, e eu atribuí o lado esquerdo à sarjeta.',772:'O que deixei passar: só a borda de baixo é linha de serra. De perto, a direita e a de cima ondulam e o canto de cima é arredondado.'}
NOME={'CONFORME':'Conforme','NAO_CONFORME':'Não conforme','NAO_DA_PARA_JULGAR':'Não julgou'}
ORD=['IA aprovou, ele reprovou','IA reprovou, ele aprovou','igual','sem veredito']
TIT={'IA reprovou, ele aprovou':'A IA reprovou o que você aprovou','IA aprovou, ele reprovou':'A IA aprovou o que você reprovou','igual':'Iguais','sem veredito':'A IA não deu veredito (foto de fachada, de longe ou borrada)'}
def img(l):
    im=Image.open(f"{base}/fotos/{l['foto_id']}.jpg"); im.thumbnail((520,700)); b=io.BytesIO(); im.save(b,'JPEG',quality=74); return 'data:image/jpeg;base64,'+base64.b64encode(b.getvalue()).decode()
out=['''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Teste da IA — lado de aprovar</title><style>
:root{--bg:#f6f7f9;--card:#fff;--fg:#15181d;--mut:#5b6472;--lin:#dfe3ea;--ok:#1b7f4b;--ruim:#b4281e;--amb:#9a6a00}
@media(prefers-color-scheme:dark){:root{--bg:#12151a;--card:#1b2027;--fg:#eef1f5;--mut:#a3adbb;--lin:#2c3440;--ok:#5fd39a;--ruim:#ff8a80;--amb:#f0c060}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.45 "Segoe UI",system-ui,sans-serif;padding:20px max(16px,env(safe-area-inset-right)) 40px max(16px,env(safe-area-inset-left))}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:30px 0 10px;padding-top:14px;border-top:1px solid var(--lin)}p.s{color:var(--mut);margin:0 0 14px;max-width:75ch}
.n{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.n div{background:var(--card);border:1px solid var(--lin);border-radius:10px;padding:10px 14px;min-width:130px}.n b{display:block;font-size:24px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.c{background:var(--card);border:1px solid var(--lin);border-radius:12px;overflow:hidden;min-width:0}.c img{display:block;width:100%;height:auto}
.t{padding:10px 12px}.t .l{display:flex;justify-content:space-between;gap:8px;margin:2px 0}.t .q{color:var(--mut)}.t .o{color:var(--mut);font-size:13.5px;margin-top:6px}
.CONFORME{color:var(--ok);font-weight:600}.NAO_CONFORME{color:var(--ruim);font-weight:600}.NAO_DA_PARA_JULGAR{color:var(--amb);font-weight:600}
.id{font-size:12.5px;color:var(--mut)}</style>
<h1>Teste da IA, o lado de aprovar — 32 fotos da etapa de base</h1>
<p class="s">Fotos de compactar e selar base que você julgou: 20 conformes e 12 não conformes, sorteadas e misturadas. Julguei uma por vez, em tamanho cheio, e gravei as respostas antes de abrir os seus vereditos. Vinte destas fotos já tinham passado por mim ontem, com a regra antiga; estão marcadas.</p>''']
c={k:sum(1 for l in L if l['res']==k) for k in ORD}
out.append(f'<div class="n"><div><b>{c["igual"]} de {len(L)-c["sem veredito"]}</b>julgadas iguais a você</div><div><b>{c["IA aprovou, ele reprovou"]}</b>aprovou o que você reprovou</div><div><b>{c["IA reprovou, ele aprovou"]}</b>reprovou o que você aprovou</div><div><b>{c["sem veredito"]}</b>não julgou</div></div>')
for k in ORD:
    ls=sorted([l for l in L if l['res']==k],key=lambda l:(l['os'],l['foto_id']))
    if not ls: continue
    out.append(f'<h2>{TIT[k]} ({len(ls)})</h2><div class="g">')
    for l in ls:
        out.append(f'''<div class="c"><img src="{img(l)}" alt="foto {l['foto_id']}"><div class="t"><div class="id">foto {l['foto_id']} · OS {l['os']} · {e(l['tss'])}</div>
<div class="l"><span class="q">Você</span><span class="{l['bryan']}">{NOME[l['bryan']]}</span></div><div class="l"><span class="q">IA</span><span class="{l['ia']}">{NOME[l['ia']]}</span></div>
<div class="o">IA: {e(l['motivo'])}</div>{f'<div class="o"><b>{e(ERRO[l["foto_id"]])}</b></div>' if l['foto_id'] in ERRO else ''}{'<div class="o">já vista ontem, com a regra antiga</div>' if l['ja_vista'] else ''}{f'<div class="o">Você: {e(l["obs"])}</div>' if l['obs'] else ''}</div></div>''')
    out.append('</div>')
open(base+'/saida/Teste IA lado de aprovar.html','w',encoding='utf-8').write('\n'.join(out)); print(c, round(len('\n'.join(out))/1e6,1),'MB')
