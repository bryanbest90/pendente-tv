// A aba Producao: quanto tempo o botao "Relatorio do periodo" leva para
// aparecer, e quantas leituras pesadas a aba faz antes de se dar por pronta.
// As views sao de mentira, mas PAGINAM e DEMORAM como as de verdade: cada
// pagina custa o tempo da view inteira, que e o que acontece no PostgREST.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const PERFIL={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,admin:true,pode_carteira:true};
const iso=d=>d.toISOString().slice(0,10);
const UN=["Interlagos","Grajau","Embu-Guacu"];
const FAM=["VAZAMENTO DE ÁGUA","DESOBSTRUÇÃO","REPOSIÇÃO","LIGAÇÃO DE ÁGUA","LIGAÇÃO DE ESGOTO","HIDRÔMETRO","REDE DE ÁGUA","REDE DE ESGOTO","CAVALETE","RAMAL","POÇO DE VISITA","OUTROS"];
function serie(desde,mk){ const out=[]; const hoje=new Date();
  for(let d=new Date(desde+'T12:00:00Z'); d<=hoje; d=new Date(d.getTime()+86400000))
    for(const u of UN) for(const f of FAM) out.push({dia:iso(d),unidade:u,familia:f,...mk(out.length)});
  return out; }
// execucoes desde ago/2025 (a carga do historico); fotos so de set/2026 em diante
const LONGA='2025-08-01', FOTO='2026-09-01';
const DADOS={
  v_execucao_serie:     serie(LONGA,i=>({executados:3+i%5,nao_executados:1+i%3})),
  v_producao_dia:       serie(LONGA,i=>({entraram:4+i%7,executados:3+i%5,nao_executados:1+i%3,sumiram:i%2,baixa_chegou:true})),
  v_carteira_movimento: serie(FOTO, ()=>({entraram:4,sairam:4,saiu_executado:3,saiu_nao_executado:1,saiu_outro_motivo:0})),
  v_carteira_foto:      serie(FOTO, i=>({no_prazo:8+i%4,fora_prazo:2+i%3,total:10+i%4+i%3})),
  pendente_historico:   serie(FOTO, ()=>({no_prazo:8,fora_prazo:2,total:10})),
};
const CUSTO={v_execucao_serie:600,v_producao_dia:1500,v_carteira_movimento:1200,v_carteira_foto:200,v_producao_periodo:150};

(async()=>{
  const semPeriodo=process.argv.includes('--sem-view');
  const semDia=process.argv.includes('--sem-producao-dia');
  const b=await chromium.launch();
  const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage();
  const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  const log=[]; let t0=0;
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,user:{id:'u-bryan'}})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const nome=u.pathname.split('/').pop();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(nome==='perfis') return j([PERFIL]);
    if(nome==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(t0&&CUSTO[nome]!==undefined) log.push({t:Date.now()-t0,nome,q:u.search,range:route.request().headers()['range']||''});
    if(CUSTO[nome]!==undefined) await new Promise(r=>setTimeout(r,CUSTO[nome]));
    if(nome==='v_producao_periodo') return semPeriodo?j({code:'PGRST205',message:'nao existe'},404):j([{tipo:'aberto'}]);
    if(nome==='v_producao_dia'&&semDia) return j({code:'PGRST205',message:'nao existe'},404);
    if(nome==='v_carteira_movimento'&&process.argv.includes('--sem-movimento')) return j({code:'PGRST205',message:'nao existe'},404);
    if(nome==='v_carteira_foto'&&process.argv.includes('--sem-foto')) return j({code:'PGRST205',message:'nao existe'},404);
    if(DADOS[nome]){
      let xs=DADOS[nome];
      const piso=(u.searchParams.getAll('dia').find(v=>v.startsWith('gte.'))||'').slice(4);
      if(piso) xs=xs.filter(r=>r.dia>=piso);
      const m=/(\d+)-(\d+)/.exec(route.request().headers()['range']||'');
      const a=m?+m[1]:0, z=m?+m[2]:999;
      return j(xs.slice(a,z+1), 206);
    }
    if(nome==='producao_dia_serie'){
      if(process.argv.includes('--sem-funcao')||semDia) return j({code:'PGRST202',message:'nao existe'},404);
      log.push({t:Date.now()-t0,nome,q:u.search,range:''}); await new Promise(r=>setTimeout(r,CUSTO.v_producao_dia));
      const piso=u.searchParams.get('p_desde')||''; return j(DADOS.v_producao_dia.filter(r=>!piso||r.dia>=piso));
    }
    if(u.pathname.includes('/rpc/')) return j(null);
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Produção'}).first().waitFor({timeout:20000});
  await page.waitForTimeout(1500);
  t0=Date.now();
  await page.locator('button',{hasText:'Produção'}).first().click();
  let botao=null;
  try{ await page.locator('button',{hasText:'Relatório do período'}).waitFor({timeout:semPeriodo?6000:90000}); botao=Date.now()-t0; }catch{}
  // espera a aba sossegar: 4 s sem pedido novo
  let n=-1; while(n!==log.length){ n=log.length; await page.waitForTimeout(4000); }
  const fim=log.length?log[log.length-1].t:0;
  const por={}; log.forEach(l=>por[l.nome]=(por[l.nome]||0)+1);
  console.log('BOTAO apareceu em:', botao===null?'NAO APARECEU':botao+' ms');
  console.log('ultimo pedido das series saiu em:', fim,'ms   total de pedidos:',log.length);
  console.log('pedidos por view:',JSON.stringify(por));
  console.log('ordem:',[...new Set(log.map(l=>l.nome))].join(' > '));
  console.log('1o pedido de cada:',JSON.stringify(Object.fromEntries(Object.keys(por).map(k=>[k,log.find(l=>l.nome===k).t]))));
  const pd=log.find(l=>l.nome==='producao_dia_serie'||l.nome==='v_producao_dia'||l.nome==='v_execucao_serie'); if(pd) console.log('piso pedido:',pd.nome,(/(dia=gte\.|p_desde=)[0-9-]+/.exec(decodeURIComponent(pd.q+' '))||['(sem piso)'])[0]);
  // o grafico desenhou as barras? (legenda do desenho novo)
  const corpo=await page.innerText('body');
  console.log('grafico tem "Executados":',/Executad/i.test(corpo),'  erros de pagina:',JSON.stringify(erros));
  // RETRATO DO GRAFICO: a geometria de cada barra e linha, nos 15 dias e na serie inteira
  const retrato=async()=>page.evaluate(()=>{
    const ps=[...document.querySelectorAll('.recharts-wrapper path, .recharts-wrapper rect')].map(e=>((e.getAttribute('d')||'')+'|'+(e.getAttribute('height')||'')+'|'+(e.getAttribute('y')||'')+'|'+(e.getAttribute('fill')||'')+'|'+(e.getAttribute('stroke')||'')).replace(/\s+/g,' ')).sort();  // ORDENADO: a ordem no DOM depende de qual serie chegou primeiro, o desenho nao
    let h=0; const t=ps.join('#'); for(let i=0;i<t.length;i++) h=(h*31+t.charCodeAt(i))|0;
    window.__pecas=ps; return {pecas:ps.length,hash:h};
  });
  console.log('RETRATO 15 dias:',JSON.stringify(await retrato()));
  require('fs').writeFileSync('/home/claude/e2e/out/pecas'+(process.argv[2]||'')+'.json',JSON.stringify(await page.evaluate(()=>window.__pecas),null,0));
  const lim=page.locator('button',{hasText:/^Limpar/}).first();
  if(await lim.count()){ await lim.click(); await page.waitForTimeout(1500); console.log('RETRATO serie inteira:',JSON.stringify(await retrato())); }
  else console.log('RETRATO serie inteira: (sem botao Limpar)');
  await page.screenshot({path:'/home/claude/e2e/out/producao'+(process.argv[2]||'')+'.png'});
  await b.close();
})();
