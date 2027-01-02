// MEDIR: abre o site (prévia em :4173) com um banco de mentira que DEMORA como o de verdade
// e mostra, em ordem, cada pedido que a página fez e quando a tela ficou pronta.
//   npx vite build && npx vite preview --port 4173 &
//   node scripts/medir/medir.cjs 200          a abertura, com o banco a 200 ms por pedido
//   node scripts/medir/medir.cjs 200 abas     …e cada aba
//   THR=4 node scripts/medir/medir.cjs 200    com o processador 4x mais lento (computador fraco)
// É FERRAMENTA, não teste: imprime números. O teste que trava a abertura é o teste_visual/teste_abertura.js.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const D = require('./dados.cjs');
const LAT = Number(process.argv[2] || 200);
const CEN = process.argv[3] || 'abrir';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const PERFIL={id:'u-bryan',email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,pode_cadastro:true,pode_idg:true,pode_analise:true,
  analise_admin:true,pode_convias:true,admin:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true,pode_itinerario:true,pode_reincidencias:true,pode_projecao:true,pode_vistoria:true};
const REGUA=[]; for(const [,tsss] of D.FAMS) for(const t of tsss) REGUA.push({cod_tss:1,tss:t,tss_busca:t.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase(),indicador:"ISAPa",prazo:5,tipo_prazo:"DC"});

(async()=>{
  const rows=D.carteira(), hist=D.historico(), es=D.entradaSerie(), nts=D.notas(rows);
  const b=await chromium.launch();
  const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage();
  const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt,perfil])=>{
    try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,perfil})); }catch{}
  },[JWT,PERFIL]);
  let t0=Date.now(); const log=[]; let abertos=0, ultimo=Date.now();
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const rq=route.request(); const u=new URL(rq.url()); const pth=u.pathname.replace('/rest/v1/','');
    if(rq.method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const e={t:Date.now()-t0,m:rq.method(),p:pth,r:rq.headers()['range']||'',q:u.search.slice(0,70)}; log.push(e); abertos++;
    const range=(e.r.match(/(\d+)-(\d+)/)||[]).slice(1).map(Number);
    const fatia=a=>range.length?a.slice(range[0],range[1]+1):a.slice(0,1000);
    let corpo=[], total=null;
    if(pth==='perfis') corpo=[PERFIL];
    else if(pth==='pendente_meta') corpo=[{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:rows.length}];
    else if(pth==='pendente_os'){ const a=rows.map(d=>({dados:d})); total=a.length; corpo=fatia(a); }
    else if(pth==='isap_tss') corpo=REGUA;
    else if(pth==='pendente_historico'){ total=hist.length; corpo=fatia(hist); }
    else if(pth==='v_entrada_serie'){ total=es.length; corpo=fatia(es); }
    else if(pth==='os_nota'){ total=nts.length; corpo=fatia(nts); }
    else if(pth.startsWith('rpc/')) corpo=null;
    await new Promise(r=>setTimeout(r,LAT));
    e.fim=Date.now()-t0; abertos--; ultimo=Date.now();
    const cr=range.length?`${range[0]}-${range[0]+Math.max(0,(corpo?.length||1)-1)}/${total??'*'}`:`0-${Math.max(0,(corpo?.length||1)-1)}/${total??'*'}`;
    return route.fulfill({status:200,contentType:'application/json',headers:{'content-range':cr,'access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(corpo)});
  });
  const parado=async(ms=1500)=>{ for(;;){ await page.waitForTimeout(100); if(abertos===0&&Date.now()-ultimo>ms) return; } };
  const mostra=(tit,de=0)=>{ console.log('\n== '+tit+' =='); for(const e of log.slice(de)) console.log(String(e.t).padStart(6)+' → '+String(e.fim??'?').padStart(6)+'  '+e.m.padEnd(5)+e.p.padEnd(34)+' '+e.r.padEnd(10)+' '+e.q); };

  if(process.env.THR){ const cdp=await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.THR)}); }
  t0=Date.now();
  await page.goto('http://localhost:4173/');
  await page.waitForFunction(()=>!!document.querySelector('table')&&/fora do prazo/i.test(document.body.innerText),null,{timeout:60000,polling:'raf'});
  const tCarteira=Date.now()-t0; await page.waitForFunction(()=>!!document.querySelector('svg.recharts-surface'),null,{polling:'raf'}); const tGraf=Date.now()-t0;
  await parado();
  const tQuieto=ultimo-t0;
  mostra('ABRIR o site já logado (latência '+LAT+' ms por pedido)');
  console.log('\nO GRÁFICO em '+tGraf+' ms'); console.log('A CARTEIRA APARECEU em '+tCarteira+' ms  ·  tudo carregado em '+tQuieto+' ms  ·  '+log.length+' pedidos');

  if(CEN==='abas'){
    for(const aba of ['Carteira','Etiquetas','Produção','Itinerário','IDG','Análise','CONVIAS','Reincidências','Cadastro','Mapa']){
      const bt=page.locator('button',{hasText:new RegExp('^'+aba+'$')}).first();
      if(!(await bt.count())){ console.log('\n(sem a aba '+aba+')'); continue; }
      const de=log.length; t0=Date.now(); ultimo=Date.now();
      await bt.click(); await parado(1200);
      mostra('ABA '+aba+'  — '+(log.length-de)+' pedidos, quieto em '+(ultimo-t0)+' ms',de);
      if(aba==='Mapa'){ await page.keyboard.press('Escape'); await page.waitForTimeout(200); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    }
  }
  console.log('\nerros de página:',JSON.stringify(erros));
  await b.close();
})();
