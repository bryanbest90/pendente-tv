// O BOTAO PROJECAO: quem ve, a conta, e a caixinha no Admin.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const campo=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate())+'T'+p2(d.getHours())+':'+p2(d.getMinutes());};
const haMin=m=>br(new Date(Date.now()-m*60000));
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", DES="DESOBSTRUIR RAMAL DE ESGOTO";
const mk=(os,tss,fam,compMin,resid,i)=>({"Número OS":os,"TSS":tss,"Família":fam,"PDE":"","ATC":"923","SF":"259",
  "Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":haMin(compMin),"Tempo Residual":resid,"Status da OS":"Liberada","Status da Operação":"x"});
// regua: VAZAMENTO prazo 1 dia => vira com 2880 min de competencia. DESOBSTRUIR fora da regua (prazo do GEOCALL).
const ROWS=[
  mk("A1",VAZ,"VAZAMENTO DE ÁGUA",5000,"9h,0m",0),   // ja fora
  mk("B1",VAZ,"VAZAMENTO DE ÁGUA",2400,"9h,0m",1),   // vira em 8h
  mk("C1",VAZ,"VAZAMENTO DE ÁGUA",100,"9h,0m",2),    // vira em ~46h
  mk("D1",DES,"DESOBSTRUÇÃO",50,"3h,0m",3),          // GEOCALL: vira em 2h50 (carteira gravada ha 10 min)
  mk("E1",DES,"DESOBSTRUÇÃO",50,"9d,0h,0m",4),       // GEOCALL: 9 dias
  mk("F1",DES,"DESOBSTRUÇÃO",50,"-5h,0m",5),         // ja fora
  mk("G1",DES,"DESOBSTRUÇÃO",50,"",6),               // sem prazo
];
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const EU={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,admin:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true};
const GENTE=[{id:"u-bryan",...EU,pode_projecao:true,criado_em:"2026-10-01"},{id:"u-w",email:"w@x.com",nome:"Walber",pode_mapa:true,pode_projecao:false,criado_em:"2026-10-02"}];
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

async function abrir(b,{projecao=true,semColuna=false}={}){
  const ctx=await b.newContext({viewport:{width:1500,height:950},acceptDownloads:true});
  const page=await ctx.newPage(); const erros=[]; const est={patch:null,perfisRecusados:0};
  page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,user:{id:'u-bryan'}})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis'){
      if(met==='PATCH'){ est.patch=route.request().postData(); return j([]); }
      const sel=u.searchParams.get('select')||'';
      if(semColuna&&sel.includes('pode_projecao')){ est.perfisRecusados++; return j({code:'42703',message:'column perfis.pode_projecao does not exist'},400); }
      if(sel.startsWith('id,')) return j(semColuna?GENTE.map(({pode_projecao,...r})=>r):GENTE);       // a lista do Admin
      return j([{...EU,...(semColuna?{}:{pode_projecao:projecao})}]);
    }
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.waitForTimeout(800);
  return {page,erros,est};
}
const num=async(p,a)=>+(await p.locator('['+a+']').getAttribute(a));

(async()=>{
  const b=await chromium.launch();

  console.log('\n1. conta COM a caixinha');
  { const {page,erros}=await abrir(b);
    ok(await page.locator('[data-projecao-abrir]').count()===1,'o botao Projecao aparece na barra da Pendente');
    await page.locator('[data-projecao-abrir]').click();
    await page.locator('[data-projecao]').waitFor();
    const ini=await page.locator('[data-projecao-campo]').inputValue();
    const am=new Date(); am.setDate(am.getDate()+1); am.setHours(7,0,0,0);
    ok(ini===campo(am.getTime()),'abre em amanha 07:00 ('+ini+')');
    // +12h: vencem D1 (2h50, GEOCALL) e B1 (8h)
    await page.locator('[data-projecao-campo]').fill(campo(Date.now()+12*3600000));
    await page.waitForTimeout(300);
    ok(await num(page,'data-n-ja')===2&&await num(page,'data-n-vencem')===2&&await num(page,'data-n-total')===4&&await num(page,'data-n-seguem')===2,
       '+12h: ja fora 2, vencem 2, total 4, seguem 2');
    const os=await page.locator('[data-projecao-lista] tbody tr td:nth-child(2)').allInnerTexts();
    ok(os.join(',')==='D1,B1','a lista traz D1 e B1, do que vence primeiro ('+os.join(',')+')');
    ok(/1 dos que vencem/.test(await page.locator('[data-projecao-aprox]').innerText()),'avisa que 1 e pelo prazo do GEOCALL');
    ok(/1 serviço\(s\) sem prazo/.test(await page.locator('[data-projecao]').innerText()),'diz que 1 ficou fora por nao ter prazo');
    // a capa da Pendente diz o mesmo "fora" de agora
    // +72h: entra o C1
    await page.locator('[data-projecao-campo]').fill(campo(Date.now()+72*3600000)); await page.waitForTimeout(300);
    ok(await num(page,'data-n-vencem')===3&&await num(page,'data-n-seguem')===1,'+72h: vencem 3, segue 1');
    // familia
    await page.locator('[data-fam="DESOBSTRUÇÃO"]').click(); await page.waitForTimeout(200);
    ok((await page.locator('[data-projecao-lista] tbody tr').count())===1,'filtro por familia: so a DESOBSTRUCAO (1)');
    await page.locator('[data-fam=""]').click();
    // abas
    await page.locator('[data-ver="ja"]').click(); await page.waitForTimeout(200);
    ok((await page.locator('[data-projecao-lista] tbody tr[data-linha="ja"]').count())===2,'aba "ja fora": 2');
    await page.locator('[data-ver="todos"]').click(); await page.waitForTimeout(200);
    ok((await page.locator('[data-projecao-lista] tbody tr').count())===5,'aba "todos": 5');
    // atalho
    await page.locator('[data-atalho]',{hasText:'Daqui a 7 dias'}).click(); await page.waitForTimeout(200);
    ok(await num(page,'data-n-vencem')===3,'atalho de 7 dias: ainda 3 (o de 9 dias nao entrou)');
    await page.screenshot({path:'/home/claude/e2e/out/projecao.png'});
    // planilha
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:8000}).catch(()=>null),page.locator('[data-projecao-planilha]').click()]);
    ok(!!dl&&/^projecao_todos_.*\.xlsx$/.test(dl.suggestedFilename()),'a planilha sai com o nome da lista ('+(dl&&dl.suggestedFilename())+')');
    ok(/todos os que estarão fora \(5\)/.test(await page.locator('[data-projecao-planilha]').innerText()),'o botao diz qual lista leva: todos (5)');
    await page.locator('[data-ver="vencem"]').click(); await page.waitForTimeout(200);
    ok(/só os que vencem até lá \(3\)/.test(await page.locator('[data-projecao-planilha]').innerText()),'na aba Vencem: so os que vencem (3)');
    const [dl2]=await Promise.all([page.waitForEvent('download',{timeout:8000}).catch(()=>null),page.locator('[data-projecao-planilha]').click()]);
    ok(!!dl2&&/^projecao_vencem_/.test(dl2.suggestedFilename()),'e o arquivo chama projecao_vencem ('+(dl2&&dl2.suggestedFilename())+')');
    // passado
    await page.locator('[data-projecao-campo]').fill(campo(Date.now()-3*3600000)); await page.waitForTimeout(300);
    ok(await page.locator('[data-projecao-aviso]').count()===1&&await num(page,'data-n-vencem')===0,'data que ja passou: avisa, e nao inventa vencimento');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('[data-projecao]').count()===0,'Esc fecha');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n2. conta SEM a caixinha');
  { const {page,erros}=await abrir(b,{projecao:false});
    ok(await page.locator('[data-projecao-abrir]').count()===0,'o botao nao aparece');
    ok(erros.length===0,'sem erro de pagina'); await page.context().close(); }

  console.log('\n3. banco SEM a coluna (antes do sql/projecao.sql)');
  { const {page,erros,est}=await abrir(b,{semColuna:true});
    ok(est.perfisRecusados>=1,'o primeiro pedido do perfil foi recusado, e o site abriu mesmo assim');
    ok(await page.locator('[data-projecao-abrir]').count()===0,'sem botao');
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1500);
    const t=await page.innerText('body');
    ok(/Quem tem conta/.test(t)&&/Walber/.test(t)&&!/rode o sql\/admin_acesso/.test(t),'o Admin abre e lista as contas');
    ok(await page.locator('th',{hasText:'Projeção'}).count()===0,'sem a coluna Projecao na tabela');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  console.log('\n4. Admin COM a coluna');
  { const {page,erros,est}=await abrir(b);
    await page.locator('button',{hasText:'Admin'}).first().click(); await page.waitForTimeout(1500);
    ok(await page.locator('th',{hasText:'Projeção'}).count()===1,'a tabela tem a coluna Projecao');
    const linhaW=page.locator('tr',{hasText:'Walber'});
    await linhaW.locator('td[data-perm="pode_projecao"] input').click(); await page.waitForTimeout(600);
    ok(est.patch==='{"pode_projecao":true}','marcar grava so essa caixinha ('+est.patch+')');
    ok(await page.locator('label',{hasText:'Projeção'}).count()===0,'o convite NAO oferece Projecao');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await page.context().close(); }

  await b.close();
  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU'); process.exit(falhas?1:0);
})();
