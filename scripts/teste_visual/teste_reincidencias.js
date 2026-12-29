// A aba Reincidencias num navegador, com um banco de mentira.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_reincidencias.js /tmp/t.cjs && node /tmp/t.cjs     (da raiz do repositorio)
//
// O pacote tem a FORMA do que o sql/reincidencias.sql entrega (conferida
// contra um pacote feito com os 16 meses de verdade). Ruas, OS e PDE sao
// inventados.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ExcelJS = require(require('path').resolve('node_modules/exceljs'));
const fs=require('fs');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

const hojeInt=(d=new Date())=>d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate();
function pacote({comSetor=true,geradoHa=3600e3}={}){
  let n=0; const A=0,E=1,REDE=0,RAMAL=1,SEM=3;
  const p={v:1,gerado_em:new Date(Date.now()-geradoHa).toISOString(),de:20250710,ate:20261210,exec_de:20250805,exec_ate:20261215,
    mun:['SAO PAULO','EMBU-GUACU'],
    rua:[[0,'AVENIDA COMPRIDA'],[0,'RUA DOIS'],[0,'RUA QUIETA'],[1,'RUA DOIS']],
    bai:['JD UM','V DOIS'],tss:['VAZAMENTO DE ÁGUA NO PASSEIO','DESOBSTRUIR REDE DE ESGOTO'],
    res:['REPARO DE REDE DE AGUA','TROCA DE RAMAL DE AGUA','TRATA-SE DE OUTRO SERVIÇO','DESOBSTRUIDA REDE DE ESGOTO'],os:[]};
  const os=(rua,num,dia,g,d,sf,pde,atc=923,bai=0)=>p.os.push([rua,num,dia,g,d,g===A?0:1,d===REDE?(g===A?0:3):d===RAMAL?1:2,bai,atc,'OS'+String(++n).padStart(4,'0'),pde,comSetor?sf:null,1]);
  // AVENIDA COMPRIDA: setores 162 e 163 (vizinhos no desenho) -> uma rua; 10 pedidos, 8 reparos
  os(0,100,20260105,A,REDE,162,'P1'); os(0,150,20260210,A,REDE,162,'P2'); os(0,180,20260311,A,RAMAL,162,'P1');
  os(0,290,20260412,A,SEM,162,'P1');  os(0,300,20260501,E,REDE,162,'P3'); os(0,301,20260502,A,REDE,162,'P4');
  os(0,2000,20250810,A,RAMAL,163,'P5'); os(0,4000,20261101,E,REDE,163,'P6'); os(0,4010,20261120,E,SEM,163,'P6',923,1);
  os(0,null,20261201,A,REDE,163,null);
  // RUA DOIS em Sao Paulo: setor 162 e setor 287 (longe um do outro) -> duas ruas
  os(1,10,20260601,A,RAMAL,162,'Q1'); os(1,20,20260602,A,RAMAL,162,'Q2');
  os(1,12,20260701,E,REDE,287,'Q3',929); os(1,15,20260702,E,REDE,287,'Q3',929); os(1,18,20260703,E,RAMAL,287,'Q4',929);
  os(2,5,20260801,A,SEM,176,'R1');
  os(3,10,20260901,A,REDE,620,'S1',299);
  return p;
}

async function abrir({perfil={pode_reincidencias:true},responder}={}){
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950},acceptDownloads:true});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={dados:0,perfis:[]};
  await page.addInitScript(jwt=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },JWT);
  await ctx.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis'){ est.perfis.push(u.search);
      // banco SEM a coluna: o PostgREST recusa a consulta inteira que a pedir
      if(perfil.semColuna&&/pode_reincidencias/.test(u.search)) return j({code:'42703',message:'column perfis.pode_reincidencias does not exist'},400);
      if(perfil.semColuna){ const p={email:'b@x.com',nome:'Bryan',pode_mapa:true,...perfil}; delete p.semColuna; delete p.pode_reincidencias; return j([p]); }
      return j([{email:'b@x.com',nome:'Bryan',pode_mapa:true,...perfil}]); }
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='reincidencias_dados'){ est.dados++; const r=responder?responder(est.dados,met):{corpo:pacote()}; return j(r.corpo,r.status||200); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Pendente'}).first().waitFor({timeout:20000});
  return {b,ctx,page,erros,est};
}
const entrar=async page=>{ await page.locator('button',{hasText:'Reincidências'}).first().click(); };
const num=async(page,sel)=>+(await page.locator(sel).first().getAttribute(sel.replace(/^\[|\]$/g,'')));
const linhas=page=>page.locator('[data-reinc] tbody tr');
const celula=(page,rua,c,i=0)=>page.locator(`tr[data-rua="${rua}"]`).nth(i).locator(`[data-c="${c}"]`).innerText();

(async()=>{
  console.log('\n1. quem ve a aba');
  { const {b,page}=await abrir({perfil:{pode_reincidencias:false}});
    ok(await page.locator('button',{hasText:'Reincidências'}).count()===0,'sem a caixinha a aba nao aparece'); await b.close(); }
  { const {b,page,est}=await abrir({perfil:{semColuna:true,pode_reincidencias:undefined}});
    ok(await page.locator('button',{hasText:'Reincidências'}).count()===0&&await page.locator('button',{hasText:'Mapa'}).count()>0,
       'banco sem a coluna (SQL ainda nao rodado): o site entra igual, so sem a aba');
    ok(est.perfis.length>=1&&/select=\*/.test(decodeURIComponent(est.perfis[0])),'…porque o perfil é lido com select=* e a coluna que falta chega vazia');
    await b.close(); }

  console.log('\n2. a lista');
  { const {b,page,erros,est}=await abrir(); await entrar(page); await linhas(page).first().waitFor({timeout:15000});
    ok(await num(page,'[data-n-ruas]')===5&&await num(page,'[data-n-pedidos]')===17&&await num(page,'[data-n-reparos]')===14&&await num(page,'[data-n-sem]')===3,'os quatro numeros: 5 ruas, 17 pedidos, 14 reparos, 3 sem execucao');
    ok(await linhas(page).count()===5&&await linhas(page).first().getAttribute('data-rua')==='AVENIDA COMPRIDA','5 linhas, a avenida em cima (mais pedidos)');
    ok(await celula(page,'AVENIDA COMPRIDA','pedidos')==='10'&&await celula(page,'AVENIDA COMPRIDA','reparos')==='8'&&await celula(page,'AVENIDA COMPRIDA','rede')==='6'&&await celula(page,'AVENIDA COMPRIDA','ramal')==='2','avenida: 10 pedidos, 8 reparos (6 rede, 2 ramal)');
    ok(/4\s*·\s*nº 100 a 300/.test(await celula(page,'AVENIDA COMPRIDA','trecho')),'o trecho: 4 reparos, nº 100 a 300');
    ok(await page.locator('tr[data-rua="AVENIDA COMPRIDA"]').count()===1&&/setor 162, 163/.test(await page.locator('tr[data-rua="AVENIDA COMPRIDA"]').innerText()),'a avenida que cruza dois setores vizinhos (162 e 163) e uma linha so');
    ok(await page.locator('tr[data-rua="RUA DOIS"]').count()===3&&await page.locator('tr[data-rua="RUA DOIS"] [data-homonima]').count()===2,'RUA DOIS: duas linhas em Sao Paulo (setores que nao se encostam), marcadas, e uma em Embu');
    ok(await page.locator('[data-reinc-sem-setor]').count()===0&&!/⚠/.test(await page.locator('[data-reinc-gerado]').innerText()),'com setor e pacote novo, nenhum aviso');
    ok(est.dados===1,'uma leitura so do banco');

    console.log('\n3. os filtros nao perguntam nada ao banco');
    await page.locator('[data-grupo="E"]').click();
    ok(await num(page,'[data-n-pedidos]')===6&&await linhas(page).count()===2,'so esgoto: 6 pedidos em 2 ruas');
    ok(await celula(page,'AVENIDA COMPRIDA','trecho')==='·','o trecho acompanha o filtro (so esgoto: os dois reparos estao longe um do outro)');
    await page.locator('[data-grupo="T"]').click(); await page.locator('[data-atc="929"]').click();
    ok(await num(page,'[data-n-pedidos]')===3&&await linhas(page).first().getAttribute('data-rua')==='RUA DOIS','unidade Grajau: os 3 pedidos da RUA DOIS do setor 287');
    await page.locator('[data-atc=""]').click(); await page.locator('[data-meses="3"]').click();
    ok(await num(page,'[data-n-pedidos]')===3,'3 meses (desde 15/09): 3 pedidos');
    ok(await page.locator('tr[data-rua="AVENIDA COMPRIDA"]').count()===1,'e a avenida continua sendo UMA linha no periodo curto');
    await page.locator('[data-meses="0"]').click(); await page.locator('[data-reinc-busca]').fill('rua dois');
    ok(await linhas(page).count()===3&&await num(page,'[data-n-pedidos]')===17,'a busca encolhe a lista (3) e nao mexe nos numeros de cima');
    await page.locator('[data-reinc-busca]').fill(''); await page.locator('th[data-ordenar="rede"]').click();
    ok(await linhas(page).first().getAttribute('data-rua')==='AVENIDA COMPRIDA'&&await linhas(page).nth(1).getAttribute('data-rua')==='RUA DOIS','ordenar por reparos na rede');
    await page.locator('th[data-ordenar="rede"]').click();
    ok(await linhas(page).first().getAttribute('data-rua')!=='AVENIDA COMPRIDA','clicar de novo inverte');
    ok(est.dados===1,'…e tudo isso com a mesma leitura (o banco foi chamado 1 vez)');

    console.log('\n4. a rua aberta');
    await page.locator('th[data-ordenar="pedidos"]').click(); await page.locator('tr[data-rua="AVENIDA COMPRIDA"]').click();
    const m=page.locator('[data-reinc-rua="AVENIDA COMPRIDA"]'); await m.waitFor({timeout:8000});
    const meses=await m.locator('[data-mes]').evaluateAll(e=>e.map(x=>[x.dataset.mes,+x.dataset.n]));
    ok(meses.length===17&&meses[0][0]==='202508'&&meses[16][0]==='202612'&&meses.reduce((s,x)=>s+x[1],0)===10,'mes a mes: 17 meses seguidos, somando os 10 pedidos');
    const fx=await m.locator('[data-faixa]').evaluateAll(e=>e.map(x=>[+x.dataset.faixa,+x.dataset.n]));
    ok(JSON.stringify(fx)===JSON.stringify([[100,3],[200,1],[300,2],[2000,1],[4000,2]]),'por numeracao: faixas de 100 numeros '+JSON.stringify(fx));
    ok(await m.locator('[data-reinc-repetiram] tbody tr').count()===2&&/P1/.test(await m.locator('[data-reinc-repetiram] tbody tr').first().innerText()),'imoveis que repetiram: 2, o P1 primeiro');
    ok(await m.locator('[data-reinc-os] tbody tr').count()===10,'as 10 OS da rua');
    // o dossiê: a mesma rua, numa folha, em outra aba
    { const [pop]=await Promise.all([page.waitForEvent('popup',{timeout:8000}), m.locator('[data-dossie-abrir]').click()]);
      await pop.locator('[data-dossie="AVENIDA COMPRIDA"]').waitFor({timeout:8000});
      const fr=await pop.locator('[data-dossie-frase]').innerText();
      ok(/10 pedidos de vazamento/.test(fr)&&/Em 8 deles/.test(fr),'dossie: abre noutra aba com os numeros da tela (10 pedidos, 8 reparos): '+fr.slice(0,90));
      ok(await pop.locator('[data-dossie-regua] svg').count()===1,'dossie: a regua da rua esta desenhada');
      ok(await pop.locator('[data-dossie-reparos] tbody tr').count()===8,'dossie: os 8 reparos, um a um (os 2 sem execucao nao entram na lista)');
      ok(/Elaborado por Bryan/.test(await pop.locator('.pe').innerText()),'dossie: diz quem gerou');
      ok(/água e esgoto/.test(await pop.locator('.dir').innerText()),'dossie: leva o filtro da tela escrito');
      await pop.close(); }
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(await page.locator('[data-reinc-rua]').count()===0,'Esc fecha');

    console.log('\n5. a planilha');
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:20000}),page.locator('[data-reinc-planilha]').click()]);
    ok(/^reincidencias_\d{4}-\d{2}-\d{2}\.xlsx$/.test(dl.suggestedFilename()),'arquivo '+dl.suggestedFilename());
    const wb=new ExcelJS.Workbook(); await wb.xlsx.load(fs.readFileSync(await dl.path()));
    ok(wb.worksheets.map(w=>w.name).join(',')==='Ruas,OS,Sobre'&&wb.getWorksheet('Ruas').rowCount===6&&wb.getWorksheet('OS').rowCount===18,'abas Ruas (5), OS (17) e Sobre');
    ok(wb.getWorksheet('Ruas').getRow(2).getCell(2).value==='AVENIDA COMPRIDA','na ordem da tela');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await b.close(); }

  console.log('\n6. os avisos');
  { const {b,page}=await abrir({responder:()=>({corpo:pacote({comSetor:false})})}); await entrar(page); await linhas(page).first().waitFor({timeout:15000});
    ok(await page.locator('[data-reinc-sem-setor]').count()===1&&/0% das OS/.test(await page.locator('[data-reinc-sem-setor]').innerText()),'sem os setores carregados: a tela DIZ que as ruas de mesmo nome estao somadas');
    ok(await page.locator('tr[data-rua="RUA DOIS"]').count()===2&&await celula(page,'RUA DOIS','pedidos')==='5','…e de fato soma: a RUA DOIS de Sao Paulo vira uma linha de 5 pedidos'); await b.close(); }
  { const {b,page}=await abrir({responder:()=>({corpo:pacote({geradoHa:3*86400e3})})}); await entrar(page); await linhas(page).first().waitFor({timeout:15000});
    ok(/⚠/.test(await page.locator('[data-reinc-gerado]').innerText())&&/não refez/.test(await page.locator('[data-reinc-gerado]').innerText()),'pacote de 3 dias atras: aviso de que o robo nao refez a conta'); await b.close(); }

  console.log('\n7. falha nao vira lista vazia');
  for(const [nome,resp,motivo,frase] of [
    ['funcao que nao existe',()=>({status:404,corpo:{code:'PGRST202',message:'Could not find the function'}}),'ausente',/falta rodar o sql\/reincidencias\.sql/],
    ['conta sem a caixinha no banco',()=>({corpo:{}}),'semAcesso',/não tem a caixinha/],
    ['pacote ainda nao gerado',()=>({corpo:{vazio:true}}),'vazio',/ainda não montou o pacote/],
    ['erro desconhecido',()=>({status:500,corpo:{code:'XX000',message:'boom do banco'}}),'outro',/boom do banco/]]){
    const {b,page}=await abrir({responder:resp}); await entrar(page);
    const f=page.locator('[data-reinc-falha]'); await f.waitFor({timeout:15000});
    ok(await f.getAttribute('data-reinc-falha')===motivo&&frase.test(await f.innerText())&&await page.locator('[data-reinc] table').count()===0,nome+': a tela diz o motivo, sem lista');
    await b.close(); }
  { // o banco demora: o site tenta de novo sozinho UMA vez; continuando, avisa; e o botao le de novo
    const {b,page,est}=await abrir({responder:n=>n<=2?{status:500,corpo:{code:'57014',message:'canceling statement due to statement timeout'}}:{corpo:pacote()}});
    await entrar(page); const f=page.locator('[data-reinc-falha="demora"]'); await f.waitFor({timeout:20000});
    ok(est.dados===2,'banco demorou: tentou 2 vezes antes de avisar (a segunda chance do site)');
    await f.locator('button',{hasText:'Tentar de novo'}).click(); await linhas(page).first().waitFor({timeout:15000});
    ok(await linhas(page).count()===5,'"Tentar de novo" le e mostra a lista'); await b.close(); }

  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU'); process.exit(falhas?1:0);
})();
