// A regional Santo Amaro (vista à parte) num navegador, com um banco de mentira.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_regional.js /tmp/t.cjs && node /tmp/t.cjs     (da raiz do repositorio)
//
// As linhas têm as colunas do relatório de verdade; OS, ruas e números
// são inventados.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

const L=(os,atc,ato,fam,tss,res,end='RUA INVENTADA')=>({"Número OS":os,"ATC":String(atc),"ATO":String(ato),"SF":"91","Família":fam,"TSS":tss,
  "Tempo Residual":res,"Endereço":end,"Número":"10","Complemento":"","Bairro":"JD TESTE","Município":"SÃO PAULO","Status da OS":"Planejável",
  "Data de Competência":"","Data Inserção":"01/12/2026 10:00","PDE":""});
// O POLO: 3 serviços (2 no prazo, 1 fora)
const POLO=[L('10011',923,32,'CAVALETE','CAVALETE VAZANDO','2d,1h,0m','RUA DO POLO'),
            L('10022',929,32,'REPOSIÇÃO','REPOR ASFALTO','5h,0m','RUA DO POLO'),
            L('10033',299,24,'CAVALETE','CAVALETE VAZANDO','-1d,2h,0m','RUA DO POLO')];
// SANTO AMARO: 5 linhas, 4 contam (1 é VERIFICAR, fora pela mesma regra do polo)
const SA=[L('5001',911,50,'CAVALETE','CAVALETE VAZANDO','1d,0h,0m','RUA DE SANTO AMARO'),
          L('5002',911,50,'CAVALETE','CAVALETE VAZANDO','-2d,0h,0m','RUA DE SANTO AMARO'),
          L('5003',930,50,'HIDRÔMETRO','TROCAR HIDRÔMETRO','-4h,0m','RUA DE SANTO AMARO'),
          L('5004',930,50,'REPOSIÇÃO','REPOR ASFALTO','3d,0h,0m','RUA DE SANTO AMARO'),
          L('5005',911,50,'VISTORIA','VERIFICAR VAZAMENTO DE ÁGUA','1d,0h,0m','RUA DE SANTO AMARO')];
const HIST=[{dia:'2026-12-14',unidade:'Santo Amaro',familia:'CAVALETE',no_prazo:3,fora_prazo:1,total:4},
            {dia:'2026-12-15',unidade:'Santo Amaro',familia:'CAVALETE',no_prazo:2,fora_prazo:2,total:4}];

async function abrir({perfil={pode_santo_amaro:true},semTabelas=false,regionalSalva=null}={}){
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  const est={pedidos:[],posts:[]};
  await page.addInitScript(([jwt,sal])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
    if(sal&&!localStorage.getItem('__ja')){localStorage.setItem('pt-regional',sal);localStorage.setItem('__ja','1');} }catch{} },[JWT,regionalSalva]);
  await ctx.route(u=>/supabase\.co/.test(u.href),async route=>{
    const req=route.request(); const u=new URL(req.url()); const n=u.pathname.split('/').pop(); const met=req.method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    est.pedidos.push({n,met,q:decodeURIComponent(u.search)});
    if(met==='POST') est.posts.push({n,q:decodeURIComponent(u.search),corpo:req.postData()});
    if(n==='perfis'){
      // O banco de mentira faz o que o PostgREST faz: pedir coluna que
      // não existe recusa a consulta inteira; `select=*` devolve só as
      // que existem.
      const existe={email:'b@x.com',nome:'Bryan',pode_mapa:true,pode_carteira:true,pode_importar:true,pode_reincidencias:false,pode_santo_amaro:false,...perfil};
      delete existe.semColuna; delete existe.semReinc;
      if(perfil.semColuna) delete existe.pode_santo_amaro;
      if(perfil.semReinc) delete existe.pode_reincidencias;
      const pede=(u.searchParams.get('select')||'').split(',');
      if(!pede.includes('*')){
        const falta=pede.find(c=>/^pode_|^admin$/.test(c)&&!(c in existe)&&['pode_santo_amaro','pode_reincidencias'].includes(c));
        if(falta) return j({code:'42703',message:`column perfis.${falta} does not exist`},400);
        // ...e devolve SÓ as colunas pedidas (sem isto o teste passava
        // até com o código antigo, que nunca pedia a caixinha)
        return j([Object.fromEntries(pede.filter(c=>c in existe).map(c=>[c,existe[c]]))]);
      }
      return j([existe]); }
    if(n==='pendente_meta') return j([{id:1,updated_at:'2026-12-16T12:00:00Z',total_rows:POLO.length}]);
    if(n==='pendente_os') return j(POLO.map(d=>({dados:d})));
    if(semTabelas&&/^regional_/.test(n)) return j({code:'PGRST205',message:`Could not find the table 'public.${n}'`},404);
    if(n==='regional_meta') return j([{updated_at:'2026-12-16T11:50:00Z',total_rows:SA.length}]);
    if(n==='regional_os') return j(SA.map(d=>({dados:d})));
    if(n==='regional_historico') return j(HIST);
    if(n==='pendente_historico') return j([]);
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    if(met==='POST') return route.fulfill({status:201,headers:{'access-control-allow-origin':'*'},body:''});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Pendente'}).first().waitFor({timeout:20000});
  await page.waitForTimeout(1200);
  return {b,ctx,page,erros,est};
}
const lateral=page=>page.locator('[data-regionais]');
const total=async page=>(await page.locator('text=Total').first().locator('xpath=..').innerText());
const nums=async(page,sel)=>(await page.locator(sel).innerText()).replace(/\s+/g,' ');

(async()=>{
  console.log('\n1. quem vê');
  { const {b,page}=await abrir({perfil:{pode_santo_amaro:false}});
    ok(await lateral(page).count()===0,'sem a caixinha: nada de Santo Amaro na lateral'); await b.close(); }
  { const {b,page,erros}=await abrir({perfil:{semColuna:true}});
    ok(await lateral(page).count()===0&&await page.locator('button',{hasText:'Carteira'}).count()>0,'banco sem a coluna (SQL não rodado): o site entra igual, sem a entrada');
    ok(!erros.length,'sem erro de página'); await b.close(); }
  { const {b,page}=await abrir({perfil:{pode_santo_amaro:true,semReinc:true}});
    ok(await lateral(page).count()===1,'banco SEM a coluna das Reincidências (o sql/reincidencias.sql não rodado) e COM a de Santo Amaro: a entrada aparece — era o defeito de 16/12');
    await b.close(); }
  { const {b,page}=await abrir({perfil:{pode_santo_amaro:false,admin:true}});
    ok(await lateral(page).count()===1,'admin vê, mesmo sem a caixinha (é a regra do banco)'); await b.close(); }

  console.log('\n2. a lateral, com o polo na tela');
  const {b,page,erros,est}=await abrir();
  ok(await lateral(page).count()===1,'com a caixinha: o bloco "À parte" aparece');
  ok(/Santo Amaro\s*2\s*2\s*\(4\)/.test(await nums(page,'[data-regional="santo_amaro"]')),'Santo Amaro: 2 no prazo, 2 fora, 4 no total (a linha de VERIFICAR fica fora, como no polo)');
  const geral=await page.locator('text=Geral').first().locator('xpath=..').innerText();
  ok(/2\s*1\s*\(3\)/.test(geral.replace(/\s+/g,' ')),'Geral continua 2 / 1 / (3) — Santo Amaro NÃO entra');
  ok(est.pedidos.filter(p=>p.n==='regional_os').every(p=>/regional=eq\.santo_amaro/.test(p.q)),'a carteira da regional é pedida pela regional');

  console.log('\n3. a vista Santo Amaro');
  await page.locator('[data-regional="santo_amaro"]').click(); await page.waitForTimeout(800);
  ok((await page.locator('[data-vista-rotulo]').innerText())==='Santo Amaro','o rótulo diz Santo Amaro');
  ok(/4/.test(await total(page)),'Total 4');
  const abas=await page.locator('nav[aria-label="Seções"] button').allInnerTexts();
  ok(abas.length===1&&/Pendente/.test(abas[0]),'o menu só tem a Pendente (era: '+abas.join(',')+')');
  ok(await page.locator('button',{hasText:'Importar pendente'}).count()===0,'sem o botão de importar (a regional só é gravada pelo robô)');
  ok(await page.locator('text=Entrou a partir de').count()===0,'sem o filtro de data de entrada (é do polo)');
  ok(await page.locator('th',{hasText:'Entradas'}).count()===0,'sem a coluna Entradas (sai da os_entrada, do polo)');
  ok(await page.locator('text=CAVALETE').count()>0&&await page.locator('text=VISTORIA').count()===0,'famílias da regional; VISTORIA fora, como no polo');
  ok(await page.locator('.recharts-wrapper').count()>0||await page.locator('svg.recharts-surface').count()>0,'o gráfico aparece, com o histórico da regional');
  ok(await page.locator('button',{hasText:'OS que saíram do pendente'}).count()===0,'sem o botão de saídas (lê a foto do polo)');
  ok(est.pedidos.some(p=>p.n==='regional_historico'&&/regional=eq\.santo_amaro/.test(p.q)),'o histórico vem da regional_historico');
  const antes=est.pedidos.length;
  await page.waitForTimeout(300);
  ok(est.pedidos.slice(0).some(p=>p.n==='regional_nota'&&/regional=eq\.santo_amaro/.test(p.q)),'as notas são lidas da regional_nota, só da regional');

  console.log('\n4. busca e nota');
  const campo=page.locator('#busca-os');
  await campo.fill('10011'); await campo.press('Enter'); await page.waitForTimeout(400);
  ok(await page.locator('text=não está na carteira de Santo Amaro').count()>0,'OS do polo não é achada na vista Santo Amaro');
  await campo.fill('5002'); await campo.press('Enter'); await page.waitForTimeout(800);
  ok(await page.locator('text=JÁ EXECUTADOS').count()===0,'a busca na regional não olha os executados (são do polo)');
  const nPostAntes=est.posts.length;
  await page.locator('[title="Adicionar uma observação"]').first().click(); await page.waitForTimeout(400);
  await page.locator('span',{hasText:/^CONVIAS$/}).last().click();
  await page.locator('button',{hasText:/^Salvar$/}).last().click(); await page.waitForTimeout(800);
  const post=est.posts.slice(nPostAntes).find(p=>/nota/.test(p.n));
  ok(post&&post.n==='regional_nota','a nota (com CONVIAS) é gravada na regional_nota — nunca na os_nota do polo');
  ok(post&&JSON.parse(post.corpo)[0]?.regional==='santo_amaro','…com a regional no corpo');
  ok(!est.posts.some(p=>p.n==='os_nota'),'nenhum POST na os_nota');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200); await page.keyboard.press('Escape');

  console.log('\n5. voltar ao polo e o F5');
  await page.reload(); await page.locator('button',{hasText:'Pendente'}).first().waitFor({timeout:20000}); await page.waitForTimeout(1500);
  ok((await page.locator('[data-vista-rotulo]').innerText())==='Santo Amaro','depois do F5 continua em Santo Amaro (a TV não perde a vista)');
  await page.locator('text=Geral').first().click(); await page.waitForTimeout(800);
  ok((await page.locator('[data-vista-rotulo]').innerText())==='Geral','clicando em Geral, volta ao polo');
  ok((await page.locator('nav[aria-label="Seções"] button').count())>1,'e as abas do polo voltam');
  ok(/3/.test(await total(page)),'Total do polo 3');
  const pn=est.pedidos.length;
  ok(est.pedidos.some(p=>p.n==='os_nota'),'as notas voltam a ser lidas da os_nota');
  ok(!erros.length,'sem erro de página'+(erros.length?': '+erros[0]:''));
  await b.close();

  console.log('\n6. caixinha tirada e tabelas ausentes');
  { const {b,page}=await abrir({perfil:{pode_santo_amaro:false},regionalSalva:'santo_amaro'});
    ok((await page.locator('[data-vista-rotulo]').innerText())==='Geral','caixinha tirada com a vista salva: abre no polo'); await b.close(); }
  { const {b,page,erros}=await abrir({semTabelas:true});
    await page.locator('[data-regional="santo_amaro"]').click(); await page.waitForTimeout(600);
    ok(/ainda não estão no banco/.test(await page.locator('[data-regional-vazia]').innerText()),'tabelas ausentes: a tela diz o motivo (e não importar arquivo)');
    ok(!erros.length,'sem erro de página'); await b.close(); }

  console.log(falhas?`\n${falhas} FALHA(S)`:'\nPASSOU');
  process.exit(falhas?1:0);
})();
