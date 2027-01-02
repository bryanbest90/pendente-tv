// MEDIR O PROCESSADOR: quanto a página trabalha em cada clique (sem demora de rede),
// com o processador 4x mais lento, para parecer um computador fraco de escritório.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const D = require('./dados.cjs');
const THR = Number(process.argv[2] || 4);   // node cpu.cjs 4 sem  → 'sem' desliga as animações, para medir só os cliques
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
  await page.addInitScript(([jwt,perfil])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,perfil})); }catch{} },[JWT,PERFIL]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const rq=route.request(); const u=new URL(rq.url()); const pth=u.pathname.replace('/rest/v1/','');
    if(rq.method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const range=((rq.headers()['range']||'').match(/(\d+)-(\d+)/)||[]).slice(1).map(Number);
    const fatia=a=>range.length?a.slice(range[0],range[1]+1):a.slice(0,1000);
    let corpo=[],total=null;
    if(pth==='perfis') corpo=[PERFIL];
    else if(pth==='pendente_meta') corpo=[{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:rows.length}];
    else if(pth==='pendente_os'){ const a=rows.map(d=>({dados:d})); total=a.length; corpo=fatia(a); }
    else if(pth==='isap_tss') corpo=REGUA;
    else if(pth==='pendente_historico'){ total=hist.length; corpo=fatia(hist); }
    else if(pth==='v_entrada_serie'){ total=es.length; corpo=fatia(es); }
    else if(pth==='os_nota'){ total=nts.length; corpo=fatia(nts); }
    else if(pth==='v_pendente_mapa') corpo=fatia(rows.map((r,i)=>({numero_os:r["Número OS"],tss:r["TSS"],la:-23.70-(i%40)*0.002,lo:-46.70-(i%25)*0.003})));
    else if(pth.startsWith('rpc/')) corpo=null;
    const cr=`${range[0]||0}-${(range[0]||0)+Math.max(0,(corpo?.length||1)-1)}/${total??'*'}`;
    return route.fulfill({status:200,contentType:'application/json',headers:{'content-range':cr,'access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(corpo)});
  });
  const cdp=await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:THR});
  const met=async()=>{ const m=Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x=>[x.name,x.value])); return {task:m.TaskDuration*1000,script:m.ScriptDuration*1000,layout:(m.LayoutDuration+m.RecalcStyleDuration)*1000}; };
  const medir=async(nome,acao,espera=700)=>{ const a=await met(); const t=Date.now(); await acao(); await page.waitForTimeout(espera); const z=await met();
    console.log(nome.padEnd(58)+' trabalho '+String(Math.round(z.task-a.task)).padStart(5)+' ms  (script '+String(Math.round(z.script-a.script)).padStart(5)+', desenho '+String(Math.round(z.layout-a.layout)).padStart(4)+')'); };
  const a0=await met(); const t0=Date.now();
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=/FORA DO PRAZO/i',{timeout:60000}); await page.waitForTimeout(1500);
  const z0=await met();
  if(process.argv[3]==='sem') await page.evaluate(()=>{const st=document.createElement('style');st.textContent='*{animation:none!important}';document.head.appendChild(st);});
  console.log(('ABRIR (até a carteira e o gráfico na tela), processador '+THR+'x mais lento').padEnd(58)+' trabalho '+String(Math.round(z0.task-a0.task)).padStart(5)+' ms  (script '+Math.round(z0.script-a0.script)+')');
  await medir('parado 3 s (o que a página gasta sem ninguém mexer)',async()=>{},3000);
  await medir('clicar em ↻ Atualizar (relê a carteira)',()=>page.locator('button',{hasText:'Atualizar'}).first().click(),1500);
  await medir('ordenar a tabela (clicar em "Total")',()=>page.locator('th',{hasText:/^Total/}).first().click());
  const linha=page.locator('tbody tr',{hasText:'REPOSIÇÃO'}).first();
  await medir('abrir a família REPOSIÇÃO (filtro de TSS)',()=>linha.locator('td').first().click({position:{x:60,y:10}}));
  await medir('desmarcar todos os serviços (Nenhum)',()=>page.locator('button',{hasText:/^Nenhum$/}).first().click());
  await medir('marcar todos de volta (Todos)',()=>page.locator('button',{hasText:/^Todos$/}).first().click());
  await medir('abrir a lista TOTAL da família (210 serviços)',()=>linha.locator('td').nth(4).locator('span').first().click(),1200);
  await page.screenshot({path:'/tmp/medir/modal.png'});
  await medir('  …e a página parada 3 s com a lista aberta',async()=>{},3000);
  console.log('erros:',JSON.stringify(erros));
  await b.close();
})();
