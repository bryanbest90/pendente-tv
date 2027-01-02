// O SITE NÃO BAIXA NEM REDESENHA O QUE NÃO PRECISA (02/01/2027).
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_leveza.js /tmp/lv.cjs && node /tmp/lv.cjs   (da raiz)
//  A) o painel e o gráfico NÃO são redesenhados quando muda uma coisa que não é deles
//     (trocar o tema, abrir e fechar a lista de notas); ordenar a tabela redesenha o painel
//     e NÃO o gráfico.
//  B) as outras abas vêm em pedaços separados: a primeira tela não espera por eles, eles são
//     buscados logo depois (com a página parada), e clicar na aba abre na hora.
//  C) um pedaço que não vem (site atualizado com a página aberta): a aba diz o que houve e
//     oferece recarregar — não fica em branco nem derruba o resto.
//  D) as letras do visual antigo só são pedidas por quem usa o visual antigo.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
let falhas=0; const ok=(c,m,v)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m+(c||v===undefined?'':'  -> '+JSON.stringify(v))); if(!c) falhas++; };
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-1',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);
const FAMS=["VAZAMENTO DE ÁGUA","REPOSIÇÃO","DESOBSTRUÇÃO"];
const PERFIL={id:'u-1',email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true,pode_idg:true,pode_cadastro:true,admin:true};

async function abrir(b,{quebrar=null,antigo=false}={}){
  const rows=[]; let os=7000;
  for(const fam of FAMS) for(let i=0;i<30;i++) rows.push({"Número OS":String(os++),"TSS":"SERVICO DE "+fam,"Família":fam,"ATC":"923","SF":"259","Endereço":"RUA TESTE","Número":String(i),
    "Bairro":"CENTRO","Município":"SAO PAULO","Data de Competência":br(new Date(Date.now()-3*864e5)),"Tempo Residual":(i%3===0?"-":"")+"1d,2h,3m","Status da OS":"Liberada"});
  const hist=[]; for(let d=30;d>=1;d--){ const dia=iso(new Date(Date.now()-d*864e5)); for(const u of ["Geral","Interlagos"]) for(const f of FAMS) hist.push({dia,unidade:u,familia:f,no_prazo:30,fora_prazo:5,total:35}); }
  const notas=rows.slice(0,6).map((r,i)=>({numero_os:r["Número OS"],tss:r["TSS"],nota:"obs "+i,tags:[],atualizado_em:new Date(Date.now()-i*6e4).toISOString()}));
  const ctx=await b.newContext({viewport:{width:1500,height:950}}); const page=await ctx.newPage();
  const est={js:[],fontes:0,erros:[],t0:0}; page.on('pageerror',e=>est.erros.push(e.message));
  page.on('request',r=>{ const u=r.url(); if(/\/assets\/.*\.js/.test(u)) est.js.push({n:u.split('/').pop().replace(/-[\w-]{8}\.js$/,''),t:Date.now()-est.t0}); if(/fonts\.googleapis/.test(u)) est.fontes++; });
  await page.addInitScript(([jwt,antigo])=>{ try{ window.__ptDesenhos={};
    sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
    if(antigo) localStorage.setItem('pt-visual','antigo'); }catch{} },[JWT,antigo]);
  await page.route(u=>/fonts\.g/.test(u.href),route=>route.fulfill({status:200,contentType:'text/css',body:''}));
  if(quebrar) await page.route(u=>quebrar.test(u.pathname),route=>route.fulfill({status:404,contentType:'text/html',body:'<h1>404</h1>'}));
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const rq=route.request(); const pth=new URL(rq.url()).pathname.replace('/rest/v1/','');
    if(rq.method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    let corpo=[];
    if(pth==='perfis') corpo=[PERFIL];
    else if(pth==='pendente_meta') corpo=[{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:rows.length}];
    else if(pth==='pendente_os') corpo=rows.map(d=>({dados:d}));
    else if(pth==='pendente_historico') corpo=hist;
    else if(pth==='os_nota') corpo=notas;
    else if(pth.startsWith('rpc/')) corpo=null;
    return route.fulfill({status:200,contentType:'application/json',headers:{'content-range':'0-0/*','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(corpo)});
  });
  est.t0=Date.now();
  await page.goto('http://localhost:4173/');
  return {page,ctx,est};
}
const carteira=page=>page.waitForFunction(()=>!!document.querySelector('table')&&/fora do prazo/i.test(document.body.innerText),null,{timeout:20000,polling:'raf'});
const desenhos=page=>page.evaluate(()=>({...window.__ptDesenhos}));

(async()=>{
  const b=await chromium.launch();

  console.log('A) o painel e o gráfico não são redesenhados à toa');
  { const {page,est,ctx}=await abrir(b);
    await carteira(page); await page.waitForSelector('svg.recharts-surface'); await page.waitForTimeout(1500);
    const d0=await desenhos(page);
    ok(d0.painel>=1&&d0.grafico>=1,'o painel e o gráfico foram desenhados',d0);
    for(const t of ['Claro','Escuro','Claro','Escuro']){ await page.locator('button',{hasText:new RegExp('^'+t+'$')}).first().click(); await page.waitForTimeout(120); }
    const d1=await desenhos(page);
    ok(d1.painel===d0.painel,'trocar o tema quatro vezes NÃO redesenha o painel',{antes:d0.painel,depois:d1.painel});
    ok(d1.grafico===d0.grafico,'nem o gráfico',{antes:d0.grafico,depois:d1.grafico});
    ok(await page.evaluate(()=>document.documentElement.dataset.tema)==='escuro','e o tema trocou de verdade (voltou ao escuro)');
    await page.locator('text=Notas').first().click(); await page.waitForTimeout(400);
    await page.mouse.click(4,4); await page.waitForTimeout(300);   // fora da janela: fecha
    const d2=await desenhos(page);
    ok(d2.grafico===d1.grafico,'abrir e fechar a lista de notas não redesenha o gráfico',{antes:d1.grafico,depois:d2.grafico});
    await page.locator('th',{hasText:/^Total/}).first().click(); await page.waitForTimeout(300);
    const d3=await desenhos(page);
    ok(d3.painel>d2.painel,'ordenar a tabela redesenha o painel (é dele)',{antes:d2.painel,depois:d3.painel});
    ok(d3.grafico===d2.grafico,'e NÃO o gráfico',{antes:d2.grafico,depois:d3.grafico});
    ok(/Total ↓/i.test(await page.innerText('thead')),'a ordenação funcionou');
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('B) as outras abas vêm em pedaços separados');
  { const {page,est,ctx}=await abrir(b);
    await carteira(page); const tCart=Date.now()-est.t0;
    const antes=est.js.filter(j=>j.t<=tCart).map(j=>j.n);
    ok(!antes.some(n=>/^(Carteira|Producao|Idg|Convias|Analise|Itinerario|Reincidencias|Cadastro|Etiquetas|Tv|Admin)$/.test(n)),'a primeira tela não esperou os pedaços das outras abas',antes);
    await page.waitForTimeout(4000);
    const todos=est.js.map(j=>j.n);
    for(const n of ['Carteira','Producao','Idg','Cadastro','Etiquetas','Mapa'])
      ok(todos.includes(n),'o pedaço da aba '+n+' foi buscado sozinho, com a página parada',todos);
    ok(!todos.includes('Convias')&&!todos.includes('Analise'),'e os das abas que esta conta NÃO tem não foram buscados',todos);
    const n0=est.js.length;
    await page.locator('button',{hasText:/^Carteira$/}).first().click();
    const abriu=await page.waitForFunction(()=>/Acompanhamento de Carteira/.test(document.body.innerText)&&!document.querySelector('[data-aba-carregando]'),null,{timeout:8000}).then(()=>true,()=>false);
    ok(abriu,'clicar na aba Carteira abre a aba');
    ok(est.js.length===n0,'sem baixar nada na hora do clique (já estava em casa)',est.js.slice(n0));
    await page.locator('button',{hasText:/^Pendente$/}).first().click(); await carteira(page);
    ok(true,'e voltar para a Pendente continua funcionando');
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('C) um pedaço que não vem');
  { const {page,est,ctx}=await abrir(b,{quebrar:/\/assets\/Carteira-/});
    await carteira(page); await page.waitForTimeout(2500);
    await page.locator('button',{hasText:/^Carteira$/}).first().click();
    const aviso=await page.waitForSelector('[data-aba-falhou]',{timeout:8000}).then(()=>true,()=>false);
    ok(aviso,'a aba diz que não conseguiu carregar');
    const txt=aviso?await page.innerText('[data-aba-falhou]'):'';
    ok(/recarreg/i.test(txt),'e oferece recarregar a página',txt.slice(0,160));
    ok(await page.locator('[data-aba-falhou] button').count()>=1,'com um botão para isso');
    await page.locator('button',{hasText:/^Produção$/}).first().click();
    const outra=await page.waitForFunction(()=>/Produção por Equipes/.test(document.body.innerText)&&!document.querySelector('[data-aba-falhou]'),null,{timeout:8000}).then(()=>true,()=>false);
    ok(outra,'as outras abas continuam abrindo');
    await page.locator('button',{hasText:/^Pendente$/}).first().click(); await carteira(page);
    ok(true,'e a Pendente também');
    ok(!est.erros.length,'sem erro de página solto',est.erros);
    await ctx.close(); }

  console.log('D) as letras do visual antigo');
  { const {page,est,ctx}=await abrir(b); await carteira(page); await page.waitForTimeout(500);
    ok(est.fontes===0,'no visual de todo mundo a folha de letras de fora NÃO é pedida',est.fontes);
    await ctx.close(); }
  { const {page,est,ctx}=await abrir(b,{antigo:true}); await carteira(page); await page.waitForTimeout(500);
    ok(est.fontes>=1,'no visual antigo ela continua sendo pedida',est.fontes);
    await ctx.close(); }

  await b.close();
  console.log(falhas?`\n❌ ${falhas} FALHA(S)`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})();
