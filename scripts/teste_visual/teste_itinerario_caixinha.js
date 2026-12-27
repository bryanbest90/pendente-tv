// A caixinha do Itinerario, separada da Producao (Bryan, 14/12/2026: "separa").
// Sessao no formato de verdade: sem `user`.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const BASE={email:"b@x.com",nome:"Bryan",pode_carteira:true,pode_etiquetas:true,pode_mapa:true};
const GENTE=[{id:"u-bryan",...BASE,admin:true,pode_producao:true,pode_itinerario:true,pode_projecao:true,criado_em:"2026-10-01"},
             {id:"u-f",email:"f@x.com",nome:"Fernanda",pode_mapa:true,pode_producao:true,pode_idg:true,pode_itinerario:true,pode_projecao:false,criado_em:"2026-12-14"}];
const ROWS=[{"Número OS":"A1","TSS":"VAZAMENTO DE AGUA NO PASSEIO","Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259","Tempo Residual":"5h,0m","Status da OS":"Aberta","Logradouro":"RUA A","Número":"1","Bairro":"CENTRO","Município":"SAO PAULO"}];
const sem=(o,...ks)=>{const r={...o};for(const k of ks) delete r[k];return r;};

// faltam: colunas que o banco de mentira NAO tem
async function abrir(b,{perfil={},faltam=[]}={}){
  const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage(); const erros=[]; const est={patch:null,recusados:0};
  page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis'){
      if(met==='PATCH'){ est.patch=route.request().postData(); return j([]); }
      const sel=(u.searchParams.get('select')||'').split(',');
      const falta=faltam.find(c=>sel.includes(c));
      if(falta){ est.recusados++; return j({code:'42703',message:'column perfis.'+falta+' does not exist'},400); }
      if(sel[0]==='id') return j(GENTE.map(g=>sem(g,...faltam)));
      return j([sem({...BASE,...perfil},...faltam)]);
    }
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Pendente'}).first().waitFor({timeout:20000});
  await page.waitForTimeout(900);
  return {page,erros,est};
}
const aba=(p,nome)=>p.locator('button',{hasText:nome}).count();

(async()=>{
  const b=await chromium.launch();

  console.log('\n1. conta com Producao e SEM Itinerario (a conta de hoje)');
  { const {page,erros}=await abrir(b,{perfil:{pode_producao:true,pode_idg:true,pode_itinerario:false}});
    ok(await aba(page,'Produção')>=1,'ve a aba Producao');
    ok(await aba(page,'Itinerário')===0,'NAO ve a aba Itinerario');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n2. conta com Itinerario e SEM Producao');
  { const {page,erros}=await abrir(b,{perfil:{pode_producao:false,pode_itinerario:true}});
    ok(await aba(page,'Produção')===0,'NAO ve a aba Producao');
    ok(await aba(page,'Itinerário')>=1,'ve a aba Itinerario');
    await page.locator('button',{hasText:'Itinerário'}).first().click(); await page.waitForTimeout(1500);
    ok(/Itinerário das Equipes/.test(await page.innerText('body')),'a aba abre');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n3. banco SEM a coluna (antes do sql/itinerario_caixinha.sql): vale o de sempre');
  { const {page,erros,est}=await abrir(b,{perfil:{pode_producao:true,admin:true,pode_projecao:true},faltam:['pode_itinerario']});
    // (27/12) desde 16/12 o perfil é lido com select=*, que não é recusado: a coluna que falta só chega vazia.
    ok(await aba(page,'Produção')>=1&&await aba(page,'Itinerário')>=1,'quem tem Producao ve as duas abas');
    ok(await page.locator('[data-projecao-abrir]').count()===1,'o botao Projecao continua (a falta de uma coluna nao derruba a outra)');
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1800);
    const t=await page.innerText('body');
    ok(/Fernanda/.test(t)&&!/rode o sql\/admin_acesso/.test(t),'o Admin abre e lista as contas');
    ok(await page.locator('th',{hasText:'Itinerário'}).count()===0,'sem a caixinha Itinerario');
    ok(await page.locator('th',{hasText:'Projeção'}).count()===1,'a caixinha Projecao CONTINUA na tabela');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n4. conta sem Producao, banco SEM a coluna');
  { const {page,erros}=await abrir(b,{perfil:{pode_producao:false},faltam:['pode_itinerario']});
    ok(await aba(page,'Itinerário')===0&&await aba(page,'Produção')===0,'nao ve nenhuma das duas');
    ok(erros.length===0,'sem erro de pagina'); await page.context().close(); }

  console.log('\n5. Admin COM a coluna');
  { const {page,erros,est}=await abrir(b,{perfil:{pode_producao:true,admin:true,pode_itinerario:true,pode_projecao:true}});
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1800);
    ok(await page.locator('th',{hasText:'Itinerário'}).count()===1,'a tabela tem a caixinha Itinerario');
    ok(await page.locator('th',{hasText:'Produção / Itinerário'}).count()===0&&await page.locator('th',{hasText:'Produção'}).count()===1,'a outra voltou a se chamar so Producao');
    const linha=page.locator('tr',{hasText:'Fernanda'});
    ok(await linha.locator('td[data-perm="pode_itinerario"] input').isChecked(),'a Fernanda aparece marcada (veio da Producao)');
    await linha.locator('td[data-perm="pode_itinerario"] input').click(); await page.waitForTimeout(600);
    ok(est.patch==='{"pode_itinerario":false}','desmarcar grava so essa caixinha ('+est.patch+')');
    ok(await page.locator('label',{hasText:'Itinerário'}).count()===0,'o convite NAO oferece Itinerario');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  await b.close();
  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU'); process.exit(falhas?1:0);
})();
