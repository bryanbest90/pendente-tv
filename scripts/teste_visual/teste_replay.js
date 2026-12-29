// O REPLAY DO DIA, na aba Produção.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_replay.js /tmp/tr.cjs && node /tmp/tr.cjs   (da raiz)
//  A) o botão abre no último dia fechado; as baixas acendem na hora certa; no fim
//     do dia os números fecham; o ponto sai do imóvel e, sem ele, da rua com o setor.
//  B) banco SEM a replay_pontos: abre do mesmo jeito, a rua de dois setores fica
//     sem ponto, e a janela manda rodar o SQL.
//  C) a leitura das baixas falha: é erro, não "dia sem baixa".
//  D) dia sem baixa (hoje): diz que as baixas chegam depois da meia-noite.
//  E) a unidade da aba vale para o replay.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const iso=n=>{ const d=new Date(); d.setDate(d.getDate()-n); return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); };
const HOJE=iso(0), D1=iso(1), D3=iso(3);
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const SERIE=[
  {dia:D3,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',entraram:3,executados:2,nao_executados:1,sumiram:0},
  {dia:D1,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',entraram:12,executados:5,nao_executados:2,sumiram:1},
  {dia:HOJE,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',entraram:9,executados:4,nao_executados:0,sumiram:0},
];
const E=(os,tss,hora,equipe,end,o={})=>({numero_os:os,tss,tse:'REPARO DE '+tss,data_execucao:hora?`${D1}T${hora}:00+00:00`:null,equipe,atc:923,logradouro:end,
  executado:true,cod_resultado:'1',resultado:'EXECUTADO',dia:D1,...o});
const EXEC=[
  E('101','VAZAMENTO','07:30','ANA MARIA DA SILVA','RUA DO IMOVEL, 10'),                         // ponto do imóvel
  E('102','VAZAMENTO','08:00','ANA MARIA DA SILVA','RUA PARANA, 28'),                            // rua de dois setores: só com o setor
  E('103','CAVALETE','08:30','ANA MARIA DA SILVA','RUA UNICA, 5',{executado:false,cod_resultado:'902500',resultado:'TRATA-SE DE OUTRO SERVIÇO',tse:null}),
  E('104','ESGOTO','09:00','BRUNO COSTA','RUA UNICA, 9',{executado:false,cod_resultado:'FJL',resultado:'FIM DO DIA',tse:null}),
  E('105','ESGOTO','09:30','BRUNO COSTA','RUA QUE NAO EXISTE, 1'),                               // sem ponto
  E('106','REPOSIÇÃO','10:00','CARLA DIAS','RUA UNICA, 7',{atc:929}),
  E('107','REPOSIÇÃO',null,'CARLA DIAS','RUA UNICA, 3',{atc:929}),                               // sem hora
  E('108','REPOSIÇÃO','10:30','DE FORA','RUA UNICA, 1',{atc:100}),                               // fora do polo
];
// o que a replay_pontos devolve: o imóvel da 101 (UTM) e o setor da 102
const PONTOS={dia:D1,os:7,comPonto:1,comSetor:2,pontos:[{os:'101',x:326500.0,y:7371200.0,sf:176},{os:'102',sf:260}]};
const L=(la,lo,num,sf)=>[la,lo,num,1,0,'L',null,sf];
const RUAS={
  'RUA PARANA':[L(-23.70,-46.70,28,176),L(-23.78,-46.72,28,260)],
  'RUA UNICA':[L(-23.74,-46.69,1,300),L(-23.7402,-46.6902,3,300),L(-23.7404,-46.6904,5,300),L(-23.7406,-46.6906,7,300),L(-23.7408,-46.6908,9,300)],
};

async function abrir(b,{funcao=true,execFalha=false,perfil}={}){
  const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={exec:0,pontos:0,ruas:0};
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([perfil||{email:'b@x.com',nome:'Bryan',pode_mapa:true,pode_producao:true}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='producao_dia_serie') return j(SERIE);
    if(n==='execucao'){ const d=(u.searchParams.get('dia')||''); if(!d.startsWith('eq.')) return j([]);
      est.exec++; if(execFalha) return j({code:'57014',message:'canceling statement due to statement timeout'},500);
      return j(EXEC.filter(r=>r.dia===d.slice(3))); }
    if(n==='replay_pontos'){ est.pontos++; if(!funcao) return j({code:'PGRST202',message:'Could not find the function public.replay_pontos'},404);
      return j(u.searchParams.get('p_dia')===D1?PONTOS:{dia:u.searchParams.get('p_dia'),os:0,comPonto:0,comSetor:0,pontos:[]}); }
    if(n==='coord_rua'){ est.ruas++; const q=decodeURIComponent(u.searchParams.get('rua')||''); return j(Object.keys(RUAS).filter(k=>q.includes('"'+k+'"')).map(k=>({rua:k,p:RUAS[k]}))); }
    if(n==='coord_manual') return j([]);
    if(u.pathname.includes('/rpc/')) return j(null);
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Produção'}).first().waitFor({timeout:20000});
  await page.locator('button',{hasText:'Produção'}).first().click();
  await page.locator('[data-replay-abrir]').waitFor({timeout:15000});
  await page.waitForTimeout(900);     // a série do gráfico chega (é dela que sai o dia em que a janela abre)
  return {page,erros,est};
}
// leva o relógio a um minuto do dia (a régua é um <input type=range>)
const irPara=async(page,min)=>{ const alvo=await page.evaluate(m=>{ const el=document.querySelector('[data-replay-tempo]'); const v=Math.min(Number(el.max),Math.max(Number(el.min),m));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,String(v)); el.dispatchEvent(new Event('input',{bubbles:true})); return v; },min);
  await page.waitForFunction(m=>Number(document.querySelector('[data-replay-mapa]')?.dataset.minuto)===m,alvo,{timeout:5000}).catch(()=>{}); await page.waitForTimeout(150); };
const pausar=async page=>{ if(/Pausar/.test(await page.locator('[data-replay-tocar]').innerText())) await page.locator('[data-replay-tocar]').click(); };
const num=async(page,sel)=>Number(await page.locator(sel).innerText());
const mapa=page=>page.evaluate(()=>({...document.querySelector('[data-replay-mapa]').dataset}));

(async()=>{
  const b=await chromium.launch();

  console.log('\nA) o dia de ontem, com o ponto pela nossa base');
  { const {page,erros,est}=await abrir(b);
    await page.locator('[data-replay-abrir]').click();
    await page.locator('[data-replay-mapa]').waitFor({timeout:10000});
    ok(await page.locator('[data-replay-dia]').inputValue()===D1,'abre em ontem (o último dia com baixa antes de hoje): '+await page.locator('[data-replay-dia]').inputValue());
    ok(est.exec===1&&est.pontos===1,'leu as baixas e o ponto dos imóveis uma vez cada');
    await pausar(page);
    ok(/Tocar/.test(await page.locator('[data-replay-tocar]').innerText()),'pausado, o botão vira Tocar');
    await irPara(page,8*60+10);
    ok(await page.locator('[data-replay-hora]').innerText()==='08:10','o relógio mostra 08:10: '+await page.locator('[data-replay-hora]').innerText());
    ok(await num(page,'[data-replay-exec]')===2&&await num(page,'[data-replay-nao]')===0,'às 08:10: 2 executados, nenhum não executado');
    let m=await mapa(page);
    ok(m.baixas==='2'&&m.pontos==='2','e 2 pontos no mapa (o do imóvel e o da rua com o setor): '+JSON.stringify(m));
    await irPara(page,9*60+5);
    ok(await num(page,'[data-replay-exec]')===2&&await num(page,'[data-replay-nao]')===1,'às 09:05: o "trata-se de outro serviço" conta como não executado');
    ok(await page.locator('[data-replay-passagens]').count()===1&&/1 passagem/.test(await page.locator('[data-replay-passagens]').innerText()),'e o FIM DO DIA é passagem, não "não executado"');
    ok(await num(page,'[data-replay-ativas]')===2,'2 equipes ativas (deram baixa na última hora e pouco)');
    const feed=await page.locator('[data-replay-feed] [data-os]').evaluateAll(l=>l.map(e=>e.dataset.os));
    ok(feed[0]==='104'&&feed.length===4,'as últimas baixas, a mais nova em cima: '+feed.join());
    // o fim do dia
    await irPara(page,24*60);
    ok(await num(page,'[data-replay-exec]')===5&&await num(page,'[data-replay-nao]')===1,'no fim do dia: 5 executados e 1 não executado (o de fora do polo não entra)');
    m=await mapa(page);
    ok(m.baixas==='7'&&m.pontos==='6','7 baixas, 6 desenhadas — a de rua desconhecida fica sem ponto: '+JSON.stringify(m));
    const cor=await page.locator('[data-replay-corrida] [data-equipe]').evaluateAll(l=>l.map(e=>[e.dataset.lugar,e.dataset.equipe,e.innerText.replace(/\s+/g,' ').trim()]).sort());
    ok(cor.length===3&&cor[0][1]==='ANA MARIA DA SILVA'&&/ANA SILVA 2/.test(cor[0][2])&&cor[1][1]==='CARLA DIAS','a corrida: ANA na frente com 2, CARLA em seguida (empate pelo nome): '+JSON.stringify(cor));
    ok(!cor.some(c=>c[1]==='DE FORA'),'equipe de fora do polo não aparece');
    const nota=await page.locator('[data-replay-nota]').innerText();
    ok(/7 baixas: 6 no mapa \(1 pelo imóvel, 5 pela rua\) e 1 sem ponto/.test(nota),'a janela diz de onde saiu cada ponto: '+nota.slice(0,110));
    ok(/1 baixa sem hora \(.*\) entra no fim do dia/.test(nota),'e que há uma baixa sem hora');
    ok(/OpenStreetMap/.test(nota),'o crédito do OpenStreetMap está na janela');
    ok(!/replay_pontos/.test(nota),'com a função no banco, não manda rodar SQL nenhum');
    ok(/De novo/.test(await page.locator('[data-replay-tocar]').innerText()),'no fim, o botão vira "De novo"');
    await page.locator('[data-replay-tocar]').click(); await page.waitForTimeout(400);
    ok(/Pausar/.test(await page.locator('[data-replay-tocar]').innerText())&&Number((await mapa(page)).minuto)<8*60,'"De novo" volta ao começo e toca');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('[data-replay]').count()===0,'Esc fecha');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nB) banco sem a replay_pontos');
  { const {page,erros}=await abrir(b,{funcao:false});
    await page.locator('[data-replay-abrir]').click();
    await page.locator('[data-replay-mapa]').waitFor({timeout:10000});
    await pausar(page); await irPara(page,24*60);
    ok(await num(page,'[data-replay-exec]')===5,'os números não mudam: 5 executados');
    const m=await mapa(page);
    ok(m.baixas==='7'&&m.pontos==='4','só 4 pontos: sem o imóvel e sem o setor, a RUA PARANA (dois setores) e a do imóvel ficam de fora: '+JSON.stringify(m));
    const nota=await page.locator('[data-replay-nota]').innerText();
    ok(/sql\/replay_pontos\.sql/.test(nota),'e a janela manda rodar o SQL: '+nota.slice(0,160));
    ok(/7 baixas: 4 no mapa \(0 pelo imóvel, 4 pela rua\) e 3 sem ponto/.test(nota),'com a conta dos pontos certa');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nC) a leitura das baixas falha');
  { const {page,erros,est}=await abrir(b,{execFalha:true});
    await page.locator('[data-replay-abrir]').click();
    await page.locator('[data-replay-erro]').waitFor({timeout:15000});
    const t=await page.locator('[data-replay-erro]').innerText();
    ok(/Não consegui ler as baixas/.test(t)&&/não quer dizer que o dia não teve baixa/.test(t),'é erro, com a frase certa: '+t.slice(0,90));
    ok(await page.locator('[data-replay-vazio]').count()===0,'e NÃO diz "nenhuma baixa"');
    const antes=est.exec; await page.locator('[data-replay-erro] button').click(); await page.waitForTimeout(3500);
    ok(est.exec>antes,'"Tentar de novo" pergunta ao banco de novo');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nD) dia sem baixa');
  { const {page,erros}=await abrir(b);
    await page.locator('[data-replay-abrir]').click();
    await page.locator('[data-replay-mapa]').waitFor({timeout:10000});
    await page.locator('[data-replay-dia]').fill(HOJE);
    await page.locator('[data-replay-vazio]').waitFor({timeout:8000});
    const t=await page.locator('[data-replay-vazio]').innerText();
    ok(/Nenhuma baixa/.test(t)&&/00:30/.test(t),'hoje: diz que não há baixa e que elas chegam depois da meia-noite: '+t.slice(0,120));
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nE) a unidade da aba');
  { const {page,erros}=await abrir(b);
    await page.locator('button',{hasText:'Grajaú'}).last().click(); await page.waitForTimeout(300);
    await page.locator('[data-replay-abrir]').click();
    await page.locator('[data-replay-mapa]').waitFor({timeout:10000});
    await pausar(page); await irPara(page,24*60);
    ok(await num(page,'[data-replay-exec]')===2&&(await mapa(page)).baixas==='2','com Grajaú escolhido, só as 2 baixas do Grajaú');
    const cor=await page.locator('[data-replay-corrida] [data-equipe]').evaluateAll(l=>l.map(e=>e.dataset.equipe));
    ok(cor.length===1&&cor[0]==='CARLA DIAS','e só a equipe daquela unidade: '+cor.join());
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\nFALHOU: ${falhas}`:'\nPASSOU');
  process.exit(falhas?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
