// O AVISO DE ROBÔ PARADO: a faixa, o quadro do Admin e a tela do vistoriador.
//   npm test -- robos        (ou: npx vite build && npx vite preview --port 4173 &, e rodar a cópia .cjs)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-1',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m,x)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m+(c||x===undefined?'':'  -> '+JSON.stringify(x))); if(!c) falhas++; };
const h=n=>new Date(Date.now()-n*3600e3).toISOString();
const robo=o=>({robo:'pendente',nome:'PENDENTE',tolerancia_min:150,ultima_ok:h(0.5),ultima_tentativa:h(0.5),ultimo_resultado:'ok',ultimo_erro:null,duracao_seg:700,falhas_seguidas:0,minutos_sem_ok:30,atrasado:false,...o});
const PARADO=robo({atrasado:true,ultima_ok:h(4),minutos_sem_ok:240,ultima_tentativa:h(0.2),ultimo_resultado:'erro',ultimo_erro:'terminou com erro (codigo 1)',falhas_seguidas:4});
const VIST_OK=robo({robo:'vistoria',nome:'VISTORIA',tolerancia_min:20,minutos_sem_ok:3,ultima_ok:h(0.05),ultima_tentativa:h(0.05)});
const VIST_PARADO=robo({robo:'vistoria',nome:'VISTORIA',tolerancia_min:20,atrasado:true,ultima_ok:h(2),minutos_sem_ok:120,ultima_tentativa:h(2)});

async function abrir(b,{perfil,robos,viewport={width:1500,height:950}}){
  const ctx=await b.newContext({viewport}); const page=await ctx.newPage(); const erros=[]; const est={pedidos:0};
  page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='robos_estado'){ est.pedidos++;
      if(robos==='ausente') return j({code:'PGRST202',message:'Could not find the function public.robos_estado'},404);
      if(robos==='quebrado') return j({code:'XX000',message:'deu ruim'},500);
      return j({agora:new Date().toISOString(),robos}); }
    if(n==='perfis') return j([{id:'u-1',email:'b@x.com',nome:'Bryan',pode_mapa:true,criado_em:'2026-10-01',...perfil}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/'); await page.waitForTimeout(2500);
  return {page,erros,est,fechar:()=>ctx.close()};
}

(async()=>{
  const b=await chromium.launch();

  console.log('\nA. um robô parado: a faixa aparece para quem entra, e o Admin mostra o quadro');
  { const {page,erros,est,fechar}=await abrir(b,{perfil:{admin:true,pode_carteira:true},robos:[PARADO,VIST_OK]});
    const faixa=page.locator('[data-robos-parados]');
    ok(await faixa.count()===1,'a faixa aparece');
    const txt=await faixa.innerText().catch(()=>'');
    ok(/Um robô está parado/.test(txt)&&/PENDENTE: sem rodada boa há 4 h 0\d/.test(txt)&&/tentando e falhando \(4 vezes seguidas\)/.test(txt),'diz qual, há quanto tempo e que está falhando',txt);
    ok(!/VISTORIA/.test(txt),'o robô em dia não entra na faixa');
    ok(est.pedidos>=1,'perguntou ao banco');
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1500);
    const q=page.locator('[data-quadro-robos]');
    ok(await q.count()===1&&await q.locator('[data-robo]').count()===2,'o quadro do Admin lista os dois robôs');
    const qt=await q.innerText().catch(()=>'');
    ok(/PARADO/.test(qt)&&/em dia/.test(qt)&&/codigo 1/.test(qt),'com a situação de cada um e o erro da última tentativa',qt.replace(/\s+/g,' ').slice(0,200));
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nB. todos em dia: nenhuma faixa');
  { const {page,erros,fechar}=await abrir(b,{perfil:{pode_carteira:true},robos:[robo(),VIST_OK]});
    ok(await page.locator('[data-robos-parados]').count()===0,'sem faixa');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nC. banco sem o sql/robo_batida.sql: nada aparece e nada quebra');
  { const {page,erros,fechar}=await abrir(b,{perfil:{admin:true},robos:'ausente'});
    ok(await page.locator('[data-robos-parados]').count()===0,'sem faixa');
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1500);
    ok(/falta rodar o\s*sql\/robo_batida\.sql/.test(await page.innerText('body')),'o Admin diz qual arquivo falta');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nD. a leitura falhou: "não consegui perguntar" NÃO vira "robô parado"');
  { const {page,erros,est,fechar}=await abrir(b,{perfil:{pode_carteira:true},robos:'quebrado'});
    ok(est.pedidos>=1&&await page.locator('[data-robos-parados]').count()===0,'sem faixa');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }

  console.log('\nE. o vistoriador é avisado quando o robô DELE para');
  { const {page,erros,fechar}=await abrir(b,{perfil:{pode_vistoria:true},robos:[robo(),VIST_PARADO],viewport:{width:400,height:800}});
    const av=page.locator('[data-vistoria-robo-parado]');
    ok(await av.count()===1&&/robô que traz as vistorias está parado desde \d\d\/\d\d \d\d:\d\d/.test(await av.innerText().catch(()=>'')),'a tela das vistorias avisa, com a hora');
    ok(erros.length===0,'sem erro de página',erros); await fechar(); }
  { const {page,fechar}=await abrir(b,{perfil:{pode_vistoria:true},robos:[PARADO,VIST_OK],viewport:{width:400,height:800}});
    ok(await page.locator('[data-vistoria-robo-parado]').count()===0,'outro robô parado não acende o aviso da vistoria'); await fechar(); }

  await b.close(); console.log(falhas?'\nFALHOU: '+falhas:'\nPASSOU'); process.exit(falhas?1:0);
})();
