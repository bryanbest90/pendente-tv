// O GRAFICO DA PRODUCAO DIZ QUANDO ESTA NO DESENHO ANTIGO, E POR QUE.
// Cinco cenarios: serie nova ok; banco demorando (e depois voltando, com o
// "Tentar de novo"); view ausente (o desfazer de 19/11); demora so na 2a
// pagina; recusa com outro codigo.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const PERFIL={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,admin:true,pode_carteira:true};
const iso=d=>d.toISOString().slice(0,10);
const UN=["Interlagos","Grajau","Embu-Guacu"];
const FAM=["VAZAMENTO DE ÁGUA","DESOBSTRUÇÃO","REPOSIÇÃO","LIGAÇÃO DE ÁGUA","LIGAÇÃO DE ESGOTO","HIDRÔMETRO","REDE DE ÁGUA","REDE DE ESGOTO","CAVALETE","RAMAL","POÇO DE VISITA","OUTROS"];
function serie(dias,mk){ const out=[]; const hoje=new Date();
  for(let d=new Date(hoje.getTime()-dias*86400000); d<=hoje; d=new Date(d.getTime()+86400000))
    for(const u of UN) for(const f of FAM) out.push({dia:iso(d),unidade:u,familia:f,...mk(out.length)});
  return out; }
const DADOS={
  v_producao_dia:       serie(40,i=>({entraram:4+i%7,executados:3+i%5,nao_executados:1+i%3,sumiram:i%2,baixa_chegou:true})),
  v_carteira_movimento: serie(40,()=>({entraram:4,sairam:4,saiu_executado:3,saiu_nao_executado:1,saiu_outro_motivo:0})),
  v_carteira_foto:      serie(40,i=>({no_prazo:8+i%4,fora_prazo:2+i%3,total:10+i%4+i%3})),
  pendente_historico:   serie(40,()=>({no_prazo:8,fora_prazo:2,total:10})),
};
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

async function cenario(nome,modo,confere){
  const b=await chromium.launch();
  const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage();
  const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  const est={modo,pedidos:0};
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,user:{id:'u-bryan'}})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([PERFIL]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='v_producao_periodo') return j([{tipo:'aberto'}]);
    const m=/(\d+)-(\d+)/.exec(route.request().headers()['range']||''); const a=m?+m[1]:0, z=m?+m[2]:999;
    if(n==='v_producao_dia'){ est.pedidos++;
      if(est.modo==='demora') return j({code:'57014',message:'canceling statement due to statement timeout'},500);
      if(est.modo==='ausente') return j({code:'PGRST205',message:"Could not find the table 'public.v_producao_dia'"},404);
      if(est.modo==='pagina2'&&a>0) return j({code:'57014',message:'canceling statement due to statement timeout'},500);
      if(est.modo==='recusa') return j({code:'42501',message:'permission denied for view v_producao_dia'},403);
    }
    if(DADOS[n]){ let xs=DADOS[n];
      const piso=(u.searchParams.getAll('dia').find(v=>v.startsWith('gte.'))||'').slice(4);
      if(piso) xs=xs.filter(r=>r.dia>=piso);
      return j(xs.slice(a,z+1),206); }
    if(u.pathname.includes('/rpc/')) return j(null);
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Produção'}).first().waitFor({timeout:20000});
  await page.locator('button',{hasText:'Produção'}).first().click();
  await page.locator('.recharts-wrapper').first().waitFor({timeout:30000});
  await page.waitForTimeout(6500);   // a segunda chance do fetch custa 2 s por pagina
  console.log('\n'+nome);
  await confere(page,est);
  ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros));
  await page.screenshot({path:'/home/claude/e2e/out/serie_'+modo+'.png'});
  await b.close();
}
const aviso=p=>p.locator('[data-serie-falha]');
const legenda=async p=>(await p.innerText('body'));

(async()=>{
  await cenario('1. serie nova responde','ok',async p=>{
    ok(await aviso(p).count()===0,'nenhum aviso');
    const t=await legenda(p); ok(/Sumiram/.test(t)&&!/Outro motivo/.test(t),'legenda do desenho novo (Sumiram, sem Outro motivo)');
  });
  await cenario('2. o banco demora (57014), e depois volta','demora',async(p,est)=>{
    ok(await aviso(p).getAttribute('data-serie-falha')==='demora','aviso diz DEMORA');
    const tx=await aviso(p).innerText();
    ok(/contagem antiga/.test(tx)&&/abaixo/.test(tx)&&/banco demorou/.test(tx),'texto: contagem antiga, abaixo, banco demorou');
    const t=await legenda(p); ok(/Outro motivo/.test(t)&&!/Sumiram/.test(t),'desenho ANTIGO na tela (Outro motivo)');
    ok(est.pedidos===2,'a leitura teve a segunda chance e parou ('+est.pedidos+' pedidos)');
    est.modo='ok';
    await p.locator('[data-serie-reler]').click();
    await p.waitForTimeout(3000);
    ok(await aviso(p).count()===0,'depois do Tentar de novo: aviso some');
    const t2=await legenda(p); ok(/Sumiram/.test(t2)&&!/Outro motivo/.test(t2),'depois do Tentar de novo: desenho novo');
  });
  await cenario('3. a view nao existe (o desfazer de 19/11)','ausente',async p=>{
    ok(await aviso(p).getAttribute('data-serie-falha')==='ausente','aviso diz AUSENTE');
    ok(await p.locator('[data-serie-reler]').count()===0,'sem botao de tentar de novo');
    ok(/nao está no banco|não está no banco/.test(await aviso(p).innerText()),'texto: nao esta no banco');
    ok(/Outro motivo/.test(await legenda(p)),'desenho antigo na tela');
  });
  await cenario('4. demora so na SEGUNDA pagina','pagina2',async p=>{
    ok(await aviso(p).getAttribute('data-serie-falha')==='demora','aviso diz DEMORA');
    ok(/Outro motivo/.test(await legenda(p)),'serie pela metade NAO e desenhada: desenho antigo inteiro');
  });
  await cenario('5. o banco recusa com outro codigo','recusa',async p=>{
    ok(await aviso(p).getAttribute('data-serie-falha')==='outro','aviso diz OUTRO');
    ok(/42501/.test(await aviso(p).innerText()),'o codigo do banco aparece na tela');
  });
  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU');
  process.exit(falhas?1:0);
})();
