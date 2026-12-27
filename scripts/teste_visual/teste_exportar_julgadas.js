// O botao "Exportar as que eu julguei" da aba Analise: o arquivo que sai.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs=require('fs');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const VER=Array.from({length:1203},(_,i)=>({id:i+1,foto_id:5000+i,veredito:['CONFORME','NAO_CONFORME','NAO_SERVE','NAO_DA_PARA_JULGAR'][i%4],
  superficie:i%4===2?null:['LEITO','CALCADA','AS_DUAS'][i%3],piso_especial:i%7===0,observacao:i%50===0?'borda quebrada':null,julgado_em:'2026-12-10T12:00:00Z',
  analise_foto:{id:5000+i,pedido_id:9,numero_os:'OS'+(i%300),tss:'REPOR ASFALTO',tse:'REPOSICAO',equipe:'EQ '+(i%9),data_execucao:'2026-12-09',
    arquivo:'foto_1218'+String(i).padStart(5,'0')+'.jpg',caminho:'9/OS'+(i%300)+'/REPOSICAO/foto_'+i+'.jpg',caminho_min:'9/min/foto_'+i+'.jpg',tirada_em:'12:18:16',origem:i%20===0?'google_fotos':'geocall',bytes:98000}}));
async function roda(perfil){
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950},acceptDownloads:true}); const page=await ctx.newPage();
  const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={ver:[],sign:[]};
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200,h={})=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range',...h},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([perfil]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='analise_veredito'&&u.searchParams.get('julgado_por')){
      est.ver.push(u.search);
      const m=/(\d+)-(\d+)/.exec(route.request().headers()['range']||''); const a=m?+m[1]:0,z=m?+m[2]:999;
      return j(VER.slice(a,z+1),206);
    }
    if(u.pathname.endsWith('/object/sign/analise-fotos')){
      const body=JSON.parse(route.request().postData()); est.sign.push(body);
      return j(body.paths.map(p=>p.includes('foto_7.')?{path:p,error:'not found'}:{path:p,signedURL:'/object/sign/analise-fotos/'+p+'?token=T'}));
    }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Análise'}).first().waitFor({timeout:20000});
  await page.locator('button',{hasText:'Análise'}).first().click(); await page.waitForTimeout(1500);
  return {b,page,erros,est};
}
(async()=>{
  console.log('\n1. quem administra a Analise');
  { const {b,page,erros,est}=await roda({email:'b@x.com',nome:'Bryan',pode_analise:true,analise_admin:true,pode_mapa:true});
    // espera a peça chegar em vez de contar tempo fixo: na rodada inteira a máquina fica lenta (27/12)
    await page.locator('[data-exportar-julgadas]').waitFor({timeout:15000}).catch(()=>{});
    ok(await page.locator('[data-exportar-julgadas]').count()===1,'o botao aparece');
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:15000}),page.locator('[data-exportar-julgadas]').click()]);
    const caminho=await dl.path(); const pac=JSON.parse(fs.readFileSync(caminho,'utf8'));
    ok(/^julgadas_\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()),'arquivo '+dl.suggestedFilename());
    ok(pac.total===1203&&pac.fotos.length===1203,'traz as 1.203 julgadas, alem das mil (leu ate o fim)');
    ok(est.ver.every(q=>q.includes('julgado_por=eq.u-bryan')),'pediu so as que EU julguei');
    ok(est.sign.every(s=>s.expiresIn===172800)&&est.sign.length===7,'links de 2 dias, pedidos em lotes ('+est.sign.length+')');
    ok(est.sign.flatMap(s=>s.paths).every(p=>!p.includes('/min/')),'assina a foto ORIGINAL, nao a miniatura');
    const f=pac.fotos[1];
    ok(f.veredito==='NAO_CONFORME'&&f.superficie==='CALCADA'&&f.numero_os==='OS1'&&f.tse==='REPOSICAO'&&/^https:\/\/.*\/storage\/v1\/object\/sign\/analise-fotos\/9\/OS1\/REPOSICAO\/foto_1\.jpg\?token=T$/.test(f.url),'cada foto leva veredito, superficie, OS, etapa e o link');
    ok(pac.sem_link===1&&pac.fotos[7].url===null,'foto que o bucket nao assinou vai sem link, e o pacote conta ('+pac.sem_link+')');
    ok(new Date(pac.vence_em)-new Date(pac.feito_em)===172800000,'o pacote diz quando os links vencem');
    await page.locator('[data-exportar-aviso]').waitFor({timeout:15000}).catch(()=>{});
    ok(/1203 fotos julgadas por você/.test(await page.locator('[data-exportar-aviso]').innerText().catch(()=>'')),'a tela diz quantas foram');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await b.close(); }
  console.log('\n2. quem so julga (sem "Analise — pedir")');
  { const {b,page,erros}=await roda({email:'s@x.com',nome:'Suzana',pode_analise:true,pode_mapa:true});
    ok(await page.locator('[data-exportar-julgadas]').count()===0,'o botao nao aparece');
    ok(erros.length===0,'sem erro de pagina'); await b.close(); }
  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU'); process.exit(falhas?1:0);
})();
