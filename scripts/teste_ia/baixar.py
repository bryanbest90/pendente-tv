# Baixa as fotos pelos links assinados. Nao imprime link nenhum.
import json, sys, os, subprocess, concurrent.futures as cf
src, dest = sys.argv[1], sys.argv[2]
so = sys.argv[3] if len(sys.argv)>3 else None
f=[x for x in json.load(open(src,encoding='utf-8'))['fotos'] if x.get('url')]
if so: f=f[:int(so)]
def um(x):
    p=os.path.join(dest,f"{x['foto_id']}.jpg")
    if os.path.exists(p) and os.path.getsize(p)>1000: return 'tinha'
    for t in range(3):
        r=subprocess.run(['curl','-sS','-f','--max-time','60','-o',p+'.part',x['url']],capture_output=True,text=True)
        if r.returncode==0 and os.path.getsize(p+'.part')>1000:
            os.replace(p+'.part',p); return 'ok'
    try: os.remove(p+'.part')
    except OSError: pass
    return 'falhou: '+(r.stderr.strip().split('\n')[-1][:80] if r.stderr else str(r.returncode))
import collections
with cf.ThreadPoolExecutor(8) as ex: res=collections.Counter(ex.map(um,f))
print(dict(res)); print('bytes esperados:',sum(x.get('bytes') or 0 for x in f))
