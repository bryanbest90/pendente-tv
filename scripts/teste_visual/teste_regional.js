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
// AS ENTRADAS DE SANTO AMARO no dia de hoje: 5001 e 5003 abertas,
// 5009 já executada (não está mais na carteira, e conta igual), 5005 é
// VERIFICAR (fora, pela regra da tabela). Total esperado: 3, CAVALETE 2.
const HOJE=(d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10))(new Date());
const ONTEM=(d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4-864e5).toISOString().slice(0,10))(new Date());
const E=(os,fam,tss)=>({numero_os:os,tss,data_insercao:HOJE,familia:fam,atc:911,endereco:'RUA DE SANTO AMARO, 10',bairro:'JD TESTE',origem:'pendente'});
const ENTR=[E('5001','CAVALETE','CAVALETE VAZANDO'),E('5003','HIDRÔMETRO','TROCAR HIDRÔMETRO'),
            E('5005','VISTORIA','VERIFICAR VAZAMENTO DE ÁGUA'),E('5009','CAVALETE','CAVALETE VAZANDO')];
// AS ENTRADAS DO POLO hoje: duas de CAVALETE no polo, uma de ATC fora
// do polo (não conta no Geral) e um VERIFICAR (fora). Geral esperado: 2.
const PE=(os,atc,fam,tss)=>({numero_os:os,tss,data_insercao:HOJE,familia:fam,atc,unidade:'Interlagos',endereco:'RUA DO POLO, 10',bairro:'X',origem:'pendente'});
const ENTR_POLO=[PE('10011',923,'CAVALETE','CAVALETE VAZANDO'),PE('10044',929,'CAVALETE','CAVALETE VAZANDO'),
                 PE('10055',911,'CAVALETE','CAVALETE VAZANDO'),PE('10066',923,'VISTORIA','VERIFICAR VAZAMENTO DE ÁGUA')];
const HIST=[{dia:'2026-12-14',unidade:'Santo Amaro',familia:'CAVALETE',no_prazo:3,fora_prazo:1,total:4},
            {dia:'2026-12-15',unidade:'Santo Amaro',familia:'CAVALETE',no_prazo:2,fora_prazo:2,total:4}];

async function abrir({perfil={pode_santo_amaro:true},semTabelas=false,regionalSalva=null,trocar=null,inicio=ONTEM,semEntrada=false}={}){
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  page.on('dialog',d=>d.accept());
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
    if(n==='regional_entrada'){
      if(semEntrada) return j({code:'PGRST205',message:"Could not find the table 'public.regional_entrada'"},404);
      if(/select=registrado_em/.test(u.search)) return j([{registrado_em:inicio+'T23:52:00Z'.replace('23','12')}]);
      const dia=(u.search.match(/data_insercao=eq\.([\d-]+)/)||[])[1];
      return j(ENTR.filter(e=>e.data_insercao===dia)); }
    if(n==='pendente_historico') return j([]);
    if(n==='os_entrada'&&/data_insercao=gte/.test(u.search)) return j(ENTR_POLO);
    if(n==='pendente_trocar'){ const c=JSON.parse(req.postData()||'{}');
      return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:String((c.p_linhas||[]).length)}); }
    if(n==='regional_trocar'){ const c=JSON.parse(req.postData()||'{}');
      if(trocar) return trocar(c,j);
      return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:String((c.p_linhas||[]).length)}); }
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
  ok(await page.locator('button',{hasText:'Importar pendente'}).count()===1,'o botão de importar aparece também aqui (o arquivo é o mesmo e grava as duas)');
  ok(await page.locator('text=Entrou a partir de').count()===0,'sem o filtro de data de entrada (é do polo)');
  ok(await page.locator('th',{hasText:'Entradas'}).count()===1,'a coluna Entradas aparece, da regional_entrada');
  const cab=(await page.locator('th',{hasText:'Entradas'}).innerText()).replace(/\s+/g,' ');
  ok(/\b3\b/.test(cab),'Entradas de hoje: 3 (a executada conta; o VERIFICAR fica fora) — era: '+cab);
  ok(await page.locator('[data-entradas-incompleto]').count()===0,'dia depois do início da anotação: sem a marca de incompleto');
  const linhaCav=(await page.locator('tr',{hasText:'CAVALETE'}).first().innerText()).replace(/\s+/g,' ');
  ok(/CAVALETE\s+2\b/.test(linhaCav),'CAVALETE: 2 entradas — era: '+linhaCav);
  ok(est.pedidos.filter(p=>p.n==='regional_entrada').every(p=>/regional=eq\.santo_amaro/.test(p.q)),'as entradas são pedidas pela regional');
  ok(!est.pedidos.some(p=>p.n==='os_entrada'&&p.q.includes('5001')),'nenhuma entrada da regional vem da os_entrada');
  ok(await page.locator('th',{hasText:'Entradas'}).locator('text=⤓').count()===0,'sem o botão da planilha de entradas (ela lê a os_entrada, do polo)');
  ok(await page.locator('text=CAVALETE').count()>0&&await page.locator('text=VISTORIA').count()===0,'famílias da regional; VISTORIA fora, como no polo');
  ok(await page.locator('.recharts-wrapper').count()>0||await page.locator('svg.recharts-surface').count()>0,'o gráfico aparece, com o histórico da regional');
  ok(await page.locator('button',{hasText:'OS que saíram do pendente'}).count()===0,'sem o botão de saídas (lê a foto do polo)');
  ok(est.pedidos.some(p=>p.n==='regional_historico'&&/regional=eq\.santo_amaro/.test(p.q)),'o histórico vem da regional_historico');
  { // o cartão "Fora do prazo" abre também aqui — sem a equipe, que sai do Resumo do Dia do polo
    const emRuaAntes=est.pedidos.filter(p=>p.n==='em_rua').length;
    await page.locator('[data-cartao="fora"]').click(); await page.waitForTimeout(700);
    ok(await page.locator('[data-os-familia]').count()===2,'o cartão "Fora do prazo" abre a lista da regional (2 serviços)');
    ok(await page.locator('[data-os-equipe]').count()===0&&await page.locator('[data-os-equipes]').count()===0&&await page.locator('th',{hasText:'Equipe hoje'}).count()===0,'sem a coluna da equipe: o Resumo do Dia é do polo');
    ok(est.pedidos.filter(p=>p.n==='em_rua').length===emRuaAntes,'e sem pedir o Resumo do Dia');
    await page.locator('button',{hasText:'✕'}).last().click(); await page.waitForTimeout(250); }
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

  console.log('\n7. importar à mão grava o polo E Santo Amaro');
  { const ExcelJS=require(require('path').resolve('node_modules/exceljs'));
    const cols=Object.keys(SA[0]);
    const linhas=[...POLO,...SA,
      L('5006',911,50,'CAVALETE','RETIRAR LACRE NUMERADO','1d,0h,0m'),      // excluído pela regra do polo
      L('5007',923,50,'CAVALETE','CAVALETE VAZANDO','1d,0h,0m'),            // ATC do polo: é do polo, nunca da regional
      L('5008',911,'','CAVALETE','CAVALETE VAZANDO','1d,0h,0m'),            // sem ATO
      L('5009',370,33,'CAVALETE','CAVALETE VAZANDO','1d,0h,0m'),            // outra ATO
      L('5010',930,50,'GARANTIA','VERIFICAR SERVIÇO EM GARANTIA OP','1d,0h,0m')]; // liberado vence o VERIFICAR
    const wb=new ExcelJS.Workbook(); const ws=wb.addWorksheet('GERAL'); ws.addRow(cols); for(const r of linhas) ws.addRow(cols.map(c=>r[c]));
    await wb.xlsx.writeFile('/tmp/carteira_teste.xlsx');
    const esperado=['5001','5002','5003','5004','5010'];   // 5005 é VERIFICAR, os outros não são da regional

    const {b,page,est,erros}=await abrir({perfil:{pode_santo_amaro:true,pode_importar:true}});
    await page.setInputFiles('input[type=file][accept=".xlsx,.xls"]','/tmp/carteira_teste.xlsx');
    await page.waitForTimeout(3000);
    const tr=est.posts.find(p=>p.n==='regional_trocar'); const c=tr&&JSON.parse(tr.corpo);
    ok(!!tr,'a importação chamou a regional_trocar');
    ok(c&&c.p_regional==='santo_amaro'&&c.p_total===esperado.length,'com '+esperado.length+' linhas (veio '+(c&&c.p_total)+')');
    ok(c&&c.p_linhas.map(x=>String(x['Número OS'])).join()===esperado.join(),'as linhas certas: '+(c?c.p_linhas.map(x=>x['Número OS']).join():''));
    ok(c&&c.p_arquivo==='carteira_teste.xlsx','manda o nome do arquivo');
    const pt=est.posts.find(p=>p.n==='pendente_trocar'); const cp=pt&&JSON.parse(pt.corpo);
    ok(cp&&!cp.p_linhas.some(x=>String(x['ATO'])==='50'&&String(x['ATC'])!=='923'),'o polo não leva nenhuma linha de Santo Amaro');
    ok(cp&&cp.p_linhas.some(x=>String(x['Número OS'])==='5007'),'a linha de ATC do polo com ATO 50 fica no polo');
    ok(est.posts.findIndex(p=>p.n==='pendente_trocar')<est.posts.findIndex(p=>p.n==='regional_trocar'),'o polo é gravado primeiro');
    ok(/Santo Amaro ✓ \(5\)/.test(await page.innerText('body')),'a mensagem diz o polo e Santo Amaro');
    ok(!erros.length,'sem erro de página'+(erros[0]?': '+erros[0]:'')); await b.close();

    const r2=await abrir({perfil:{pode_santo_amaro:true,pode_importar:true},trocar:(c,j)=>j({code:'42501',message:'regional_trocar: importar exige...'},403)});
    await r2.page.setInputFiles('input[type=file][accept=".xlsx,.xls"]','/tmp/carteira_teste.xlsx'); await r2.page.waitForTimeout(3000);
    const corpo=await r2.page.innerText('body');
    ok(/Pendente atualizado ✓/.test(corpo)&&/⚠ Santo Amaro NÃO gravada: esta conta não pode importar/.test(corpo),'banco recusando a regional: o polo fica gravado e a tela diz que Santo Amaro não foi');
    await r2.b.close();

    const r3=await abrir({perfil:{pode_santo_amaro:false,pode_importar:true}});
    await r3.page.setInputFiles('input[type=file][accept=".xlsx,.xls"]','/tmp/carteira_teste.xlsx'); await r3.page.waitForTimeout(3000);
    ok(!r3.est.posts.some(p=>p.n==='regional_trocar')&&r3.est.posts.some(p=>p.n==='pendente_trocar'),'quem tem Importar e não vê Santo Amaro grava só o polo');
    await r3.b.close();

    const r4=await abrir({perfil:{pode_santo_amaro:true,pode_importar:false}});
    ok(await r4.page.locator('button',{hasText:'Importar pendente'}).count()===0,'sem Importar, não há botão');
    await r4.b.close(); }

  console.log('\n6. caixinha tirada e tabelas ausentes');
  { const {b,page}=await abrir({perfil:{pode_santo_amaro:false},regionalSalva:'santo_amaro'});
    ok((await page.locator('[data-vista-rotulo]').innerText())==='Geral','caixinha tirada com a vista salva: abre no polo'); await b.close(); }
  { const {b,page,erros}=await abrir({semTabelas:true});
    await page.locator('[data-regional="santo_amaro"]').click(); await page.waitForTimeout(600);
    ok(/ainda não estão no banco/.test(await page.locator('[data-regional-vazia]').innerText()),'tabelas ausentes: a tela diz o motivo (e não importar arquivo)');
    ok(!erros.length,'sem erro de página'); await b.close(); }

  console.log('\n7. as entradas: dia incompleto e tabela ausente');
  { const {b,page,erros}=await abrir({inicio:HOJE});
    await page.locator('[data-regional="santo_amaro"]').click(); await page.waitForTimeout(900);
    ok(await page.locator('[data-entradas-incompleto]').count()===1,'a anotação começou hoje: o número de hoje vem marcado como incompleto');
    ok(/\b3\b/.test((await page.locator('th',{hasText:'Entradas'}).innerText())),'…e o número aparece mesmo assim');
    await page.locator('[data-regional="santo_amaro"]').click();
    ok(!erros.length,'sem erro de página'); await b.close(); }
  { const {b,page,erros}=await abrir({semEntrada:true});
    await page.locator('[data-regional="santo_amaro"]').click(); await page.waitForTimeout(900);
    ok(await page.locator('th',{hasText:'Entradas'}).count()===0,'sem a tabela regional_entrada (SQL não rodado): a coluna não aparece, e o resto da vista funciona');
    ok(/4/.test(await total(page)),'…com o Total 4 de sempre');
    ok(!erros.length,'sem erro de página'); await b.close(); }
  { const {b,page}=await abrir();
    ok(await page.locator('th',{hasText:'Entradas'}).count()===1&&await page.locator('[data-entradas-incompleto]').count()===0,'no polo a coluna Entradas continua como era, sem a marca');
    const cabP=(await page.locator('th',{hasText:'Entradas'}).innerText()).replace(/\s+/g,' ');
    ok(/\b2\b/.test(cabP),'Entradas do Geral: 2 (ATC de fora do polo e VERIFICAR ficam fora — a conta do polo não mudou) — era: '+cabP);
    await b.close(); }

  console.log(falhas?`\n${falhas} FALHA(S)`:'\nPASSOU');
  process.exit(falhas?1:0);
})();
