import json, sys, collections
d=json.load(open(sys.argv[1],encoding='utf-8'))
print({k:(v if not isinstance(v,list) else f'lista de {len(v)}') for k,v in d.items()})
f=d['fotos']
print('campos:',sorted(f[0].keys()))
c=collections.Counter((x.get('veredito'),x.get('superficie')) for x in f)
print('\nveredito x superficie')
for k,v in sorted(c.items(),key=lambda kv:(str(kv[0][1]),str(kv[0][0]))): print(f'  {str(k[1]):10} {str(k[0]):22} {v}')
print('\npiso_especial:',collections.Counter(bool(x.get('piso_especial')) for x in f))
print('origem:',collections.Counter(x.get('origem') for x in f))
print('com link:',sum(1 for x in f if x.get('url')),'sem link:',sum(1 for x in f if not x.get('url')))
print('com observacao:',sum(1 for x in f if (x.get('observacao') or '').strip()))
print('fotos distintas:',len({x['foto_id'] for x in f}),'OS distintas:',len({x['numero_os'] for x in f}))
print('julgado_em de',min(x['julgado_em'] for x in f)[:10],'a',max(x['julgado_em'] for x in f)[:10])
import urllib.parse
u=urllib.parse.urlparse(next(x['url'] for x in f if x.get('url'))); print('host do link:',u.netloc, u.path[:40])
print('tss mais comuns:',collections.Counter(x.get('tss') for x in f).most_common(6))
