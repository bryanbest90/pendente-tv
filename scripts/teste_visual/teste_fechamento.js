// O CARTÃO "FECHAMENTO DO DIA", na aba Produção.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_fechamento.js /tmp/tf.cjs && node /tmp/tf.cjs   (da raiz)
//  A) o botão abre a janela no último dia fechado; o cartão traz a carteira,
//     o movimento e as equipes daquele dia; o PNG fica pronto; copiar copia.
//  B) o IDG só entra marcando a caixinha, e a escolha fica no navegador.
//  C) dia sem foto e sem movimento: o cartão diz, e não inventa zero.
//  D) conta sem a aba IDG: a caixinha não existe.
//  E) a unidade da aba vale para o cartão.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const iso=n=>{ const d=new Date(); d.setDate(d.getDate()-n); return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate()); };
const curto=s=>s.slice(8)+'/'+s.slice(5,7);
const HOJE=iso(0), D1=iso(1), D2=iso(2), D5=iso(5);
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const FOTO=[
  {dia:D2,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',no_prazo:50,fora_prazo:10,total:60},
  {dia:D2,unidade:'Grajau',familia:'REPOSIÇÃO',no_prazo:30,fora_prazo:20,total:50},
  {dia:D1,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',no_prazo:55,fora_prazo:7,total:62},
  {dia:D1,unidade:'Grajau',familia:'REPOSIÇÃO',no_prazo:28,fora_prazo:25,total:53},
];
const SERIE=[
  {dia:D5,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',entraram:3,executados:2,nao_executados:1,sumiram:0},
  {dia:D1,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',entraram:12,executados:8,nao_executados:3,sumiram:1},
  {dia:D1,unidade:'Grajau',familia:'REPOSIÇÃO',entraram:5,executados:6,nao_executados:0,sumiram:0},
  {dia:HOJE,unidade:'Interlagos',familia:'VAZAMENTO DE ÁGUA',entraram:9,executados:4,nao_executados:0,sumiram:0},
];
const DET=[
  {dia:D1,equipe:'EQUIPE ALFA',tss:'VAZAMENTO',tse:'REPARO',atc:923,municipio:'SAO PAULO',qtd:8,os_distintas:8,os_lista:[]},
  {dia:D1,equipe:'EQUIPE BETA',tss:'REPOR',tse:'REPOSICAO',atc:929,municipio:'SAO PAULO',qtd:6,os_distintas:6,os_lista:[]},
  {dia:D5,equipe:'EQUIPE VELHA',tss:'X',tse:'Y',atc:923,municipio:'SAO PAULO',qtd:2,os_distintas:2,os_lista:[]},
];
const idg=(i,ind,ver)=>({numero_os:'E'+i,dia:D1,atc:923,indicador:ind,veredito:ver,data_execucao:D1+'T10:00:00+00:00',no_espelho:true});
const IDG=[...Array.from({length:8},(_,i)=>idg('a'+i,'ISAPa','DENTRO')),idg('af1','ISAPa','FORA'),idg('af2','ISAPa','FORA'),
           ...Array.from({length:9},(_,i)=>idg('e'+i,'ISAPe','DENTRO')),idg('ef','ISAPe','FORA')];   // 80 e 90 → 85,0

async function abrir(b,perfil){
  const ctx=await b.newContext({viewport:{width:1500,height:1000},permissions:['clipboard-read','clipboard-write']});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={idg:0};
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const dias=u.searchParams.getAll('dia'); const de=(dias.find(v=>v.startsWith('gte.'))||'').slice(4), ate=(dias.find(v=>v.startsWith('lte.'))||'').slice(4);
    const noCorte=r=>(!de||r.dia>=de)&&(!ate||r.dia<=ate);
    if(n==='perfis') return j([perfil]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='v_carteira_foto') return j(FOTO.filter(noCorte));
    if(n==='producao_dia_serie'){ const piso=u.searchParams.get('p_desde')||''; return j(SERIE.filter(r=>!piso||r.dia>=piso)); }
    if(n==='v_producao_detalhe') return j(DET.filter(noCorte));
    if(n==='idg_periodo'){ est.idg++; const i=u.searchParams.get('p_ini'), f=u.searchParams.get('p_fim'); return j(IDG.filter(r=>r.dia>=i&&r.dia<=f)); }
    if(u.pathname.includes('/rpc/')) return j(null);
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Produção'}).first().waitFor({timeout:20000});
  await page.locator('button',{hasText:'Produção'}).first().click();
  await page.locator('[data-fechamento-abrir]').waitFor({timeout:15000});
  await page.waitForTimeout(900);     // as séries do gráfico chegam
  return {page,erros,est};
}
const svgDe=async page=>{ await page.locator('[data-fechamento-img]').waitFor({timeout:10000});
  return decodeURIComponent((await page.locator('[data-fechamento-img]').getAttribute('src')).split(',')[1]); };
const EU={email:'b@x.com',nome:'Bryan',pode_mapa:true,pode_producao:true,pode_idg:true};

(async()=>{
  const b=await chromium.launch();

  console.log('\nA) o cartão do último dia fechado');
  { const {page,erros,est}=await abrir(b,EU);
    await page.locator('[data-fechamento-abrir]').click();
    const s=await svgDe(page);
    ok(await page.locator('[data-fechamento-dia]').inputValue()===D1,'abre em ontem (o último dia com baixa antes de hoje), não em hoje: '+await page.locator('[data-fechamento-dia]').inputValue());
    for(const t of ['>115<','>83<','>32<','▲ 5 desde '+curto(D2),'▲ 2 desde '+curto(D2),'>17<','>14<','>3<','>1<','EQUIPE ALFA','EQUIPE BETA','14 execuções de 2 equipes','REPOSIÇÃO'])
      ok(s.includes(t),'o cartão mostra '+t);
    ok(!s.includes('EQUIPE VELHA'),'equipe de outro dia não entra');
    ok(!s.includes('IDG do mês')&&est.idg===0,'o IDG NÃO entra sem marcar a caixinha, e nem é pedido ao banco');
    ok(await page.locator('[data-fechamento-avisos]').count()===0,'dia completo: nenhum aviso');
    await page.locator('a[data-fechamento-baixar]').waitFor({timeout:10000});
    const a=page.locator('a[data-fechamento-baixar]');
    ok(/^blob:/.test(await a.getAttribute('href'))&&await a.getAttribute('download')===`fechamento-${D1}.png`,'o PNG fica pronto, com o dia no nome: '+await a.getAttribute('download'));
    const png=await page.evaluate(async sel=>{ const r=await fetch(document.querySelector(sel).href); const bl=await r.blob();
      const bm=await createImageBitmap(bl); return {tipo:bl.type,w:bm.width,h:bm.height,bytes:bl.size}; },'a[data-fechamento-baixar]');
    ok(png.tipo==='image/png'&&png.w===1080&&png.h>900&&png.bytes>20000,'é um PNG de 1080 de largura: '+JSON.stringify(png));
    await page.locator('[data-fechamento-copiar]').click();
    await page.locator('[data-fechamento-msg]').waitFor({timeout:5000});
    ok(/copiada/.test(await page.locator('[data-fechamento-msg]').innerText()),'copiar diz que copiou: '+await page.locator('[data-fechamento-msg]').innerText());
    const tipos=await page.evaluate(async()=>{ try{ const it=await navigator.clipboard.read(); return it.flatMap(i=>i.types); }catch(e){ return ['erro: '+e.message]; } });
    ok(tipos.includes('image/png'),'e a área de transferência tem a imagem: '+tipos.join());
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('[data-fechamento]').count()===0,'Esc fecha');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nB) o IDG entra só marcando');
  { const {page,erros,est}=await abrir(b,EU);
    await page.locator('[data-fechamento-abrir]').click(); await svgDe(page);
    await page.locator('[data-fechamento-idg]').check();
    await page.waitForFunction(()=>decodeURIComponent(document.querySelector('[data-fechamento-img]')?.src||'').includes('IDG do mês'),null,{timeout:8000}).catch(()=>{});
    const s=await svgDe(page);
    ok(s.includes('IDG do mês até '+curto(D1))&&s.includes('85,0%'),'marcada, o cartão ganha o IDG do mês até o dia (média de 80 e 90)');
    ok(est.idg>=1,'e só então o IDG é pedido ao banco');
    ok(await page.evaluate(()=>localStorage.getItem('fechamento-idg'))==='1','a escolha fica no navegador');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nC) dia sem foto e sem movimento');
  { const {page,erros}=await abrir(b,EU);
    await page.locator('[data-fechamento-abrir]').click(); await svgDe(page);
    await page.locator('[data-fechamento-dia]').fill(D5);
    await page.waitForFunction(()=>decodeURIComponent(document.querySelector('[data-fechamento-img]')?.src||'').includes('Não há foto'),null,{timeout:8000}).catch(()=>{});
    const s=await svgDe(page);
    ok(s.includes('Não há foto da carteira neste dia.'),'o cartão diz que não há foto');
    ok(s.includes('Os números de movimento deste dia não estão disponíveis.'),'e que não há movimento (a série começa na primeira foto)');
    ok(s.includes('EQUIPE VELHA'),'as equipes daquele dia aparecem mesmo assim');
    ok(!/>0</.test(s),'nenhum zero inventado');
    const av=await page.locator('[data-fechamento-avisos]').innerText();
    ok(/foto da carteira/.test(av)&&/série da produção/.test(av),'a janela explica o que faltou: '+av.replace(/\n/g,' | ').slice(0,150));
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nD) conta sem a aba IDG');
  { const {page,erros,est}=await abrir(b,{...EU,pode_idg:false});
    await page.addInitScript(()=>{}); await page.evaluate(()=>localStorage.setItem('fechamento-idg','1'));
    await page.locator('[data-fechamento-abrir]').click(); const s=await svgDe(page);
    ok(await page.locator('[data-fechamento-idg]').count()===0,'a caixinha do IDG não existe');
    ok(!s.includes('IDG do mês')&&est.idg===0,'e o IDG não entra nem é pedido, mesmo com a escolha antiga guardada no navegador');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nE) a unidade da aba');
  { const {page,erros}=await abrir(b,EU);
    await page.locator('button',{hasText:'Grajaú'}).last().click(); await page.waitForTimeout(300);
    await page.locator('[data-fechamento-abrir]').click(); const s=await svgDe(page);
    ok(s.includes('>53<')&&s.includes('>25<')&&s.includes('>Grajaú<'),'com Grajaú escolhido, o cartão é do Grajaú (53 na carteira, 25 fora)');
    ok(s.includes('EQUIPE BETA')&&!s.includes('EQUIPE ALFA'),'e só as equipes daquela unidade');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\n❌ FALHOU: ${falhas}`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})();
