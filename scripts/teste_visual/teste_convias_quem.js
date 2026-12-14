// CONVIAS: o pedido de fotos feito por GENTE leva o id de quem clicou.
// A sessao aqui tem o formato de verdade: SEM o campo `user`.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m,x)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m+(c||x===undefined?'':'  -> '+JSON.stringify(x))); if(!c) falhas++; };
const PERFIL={email:"b@x.com",nome:"Bryan",pode_convias:true,pode_mapa:true,pode_carteira:true};
const CASOS=[{caso_chave:"RUA A 10",endereco:"RUA A, 10",bairro:"CENTRO",atc:923,os_count:1,pde:"1",primeira_entrada:"2026-11-01",marcada_em:"2026-11-02T10:00:00Z",ultima_baixa:null,em_aberto:true,agrupamento_falhou:false}];
const OS=[{numero_os:"2649347706",tss_marcado:"VAZAMENTO DE AGUA",marcada_em:"2026-11-02T10:00:00Z",endereco:"RUA A, 10",bairro:"CENTRO",atc:923,primeira_entrada:"2026-11-01",pde:"1",caso_chave:"RUA A 10"}];
(async()=>{
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950}}); const page=await ctx.newPage();
  const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const posts=[];
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([PERFIL]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='v_convias_caso') return j(CASOS);
    if(n==='v_convias_os') return j(OS);
    if(met==='POST'||met==='PATCH'){ let body=null; try{body=JSON.parse(route.request().postData());}catch{} posts.push({n,body});
      if(n==='analise_pedido') return j([{id:77,estado:'na_fila',numero_os:OS[0].numero_os}],201);
      if(n==='convias_etapa') return j([{id:5}],201);
      return j([],201); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'CONVIAS'}).first().waitFor({timeout:20000});
  await page.locator('button',{hasText:'CONVIAS'}).first().click();
  await page.locator('text=RUA A, 10').first().click();
  const bt=page.locator('button',{hasText:'buscar fotos'}).first(); await bt.waitFor({timeout:15000}); await bt.click(); await page.waitForTimeout(1200);
  const ped=posts.find(p=>p.n==='analise_pedido');
  ok(!!ped,'o pedido de fotos foi mandado');
  ok(!!(ped&&ped.body&&ped.body.pedido_por==='u-bryan'),'leva o id de quem clicou (pedido_por)',ped&&ped.body);
  ok(erros.length===0,'sem erro de pagina',erros);
  await b.close(); console.log(falhas?'\nFALHOU ('+falhas+')':'\nPASSOU'); process.exit(falhas?1:0);
})();
