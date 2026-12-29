// O CARTÃO "FORA DO PRAZO" DA CAPA DA PENDENTE É CLICÁVEL (29/12/2026: "faça o card de
// fora do prazo da aba pendente ser clicável, com as informações, se possível coloca com
// qual equipe está").
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_fora_prazo.js /tmp/tf.cjs && node /tmp/tf.cjs   (da raiz)
//  A) com o Resumo do Dia: o cartão abre a lista dos fora do prazo — o mesmo número do
//     cartão, do mais atrasado para o menos, com a família e a equipe de cada um.
//  B) Resumo do Dia vazio: ninguém vira "sem equipe" (diz "não sei"); a admitida aparece.
//  C) Resumo do Dia falhou: diz que não conseguiu ler, sem acusar.
//  D) nada fora do prazo: o cartão não é clicável.
//  E) serviço desmarcado na família sai do cartão E da lista.
const path=require('path');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const haMin=m=>br(new Date(Date.now()-m*60000));
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", VAZ_CART="VAZAMENTO DE ÁGUA NO PASSEIO";
// régua: VAZAMENTO prazo 1 dia => vira com 2880 min de competência. CAVALETE fica FORA da régua (o "G").
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const mk=(os,viraEmMin,i,extra={})=>({"Número OS":os,"TSS":VAZ_CART,"Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259",
  "Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":haMin(2880-viraEmMin),"Tempo Residual":"9h,0m","Status da OS":"Liberada","Status da Operação":"x",...extra});
const ROWS=[ mk("F1",-600,0),                                           // fora há 10 h — saiu hoje com a EQUIPE DO JOAO
             mk("F2",-3000,1,{"Endereço":" AVENIDA SENADOR TEOTONIO VILELA DO JARDIM IPORANGA","Complemento":"FUNDOS CASA 2",   // endereço comprido, para a largura
                              "Bairro":"JARDIM NOVO HORIZONTE"}),       // fora há 2 dias — ninguém
             mk("F3",-60,2,{"Status da OS":"OS Admitida"}),             // fora há 1 h — admitida, fora do plano
             mk("F4",0,3,{"TSS":"CAVALETE VAZANDO","Família":"CAVALETE","Tempo Residual":"-3h,20m",   // fora há 3h20 (prazo do GEOCALL)
                          "Status da OS":"Reprogramável","Causa Resultado":"FIM DO DIA","Data Fim Execução":"27/12/2026 16:40"}),
             mk("P1",600,4),                                            // no prazo
             mk("P2",26*60,5) ];                                        // no prazo
const EM_RUA=[{numero_os:"F1",tss:VAZ,equipe:"EQUIPE DO JOAO"},
              {numero_os:"F4",tss:VAZ,equipe:"SAN INT - VAZAMENTO - EQUIPE DA MARIA APARECIDA"},   // a OS saiu, mas com OUTRO serviço
              {numero_os:"Z9",tss:VAZ,equipe:"OUTRA"}];
const EU={email:"b@x.com",nome:"Bryan",pode_mapa:true,pode_carteira:true};

async function abrir(b,{rows=ROWS,emRua=EM_RUA,falha=false}={}){
  const ctx=await b.newContext({viewport:{width:1600,height:950},acceptDownloads:true});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  const est={emRua:0};
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
    localStorage.setItem('prazo-min-v1','1'); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([EU]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:rows.length}]);
    if(n==='pendente_os') return j(rows.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    if(n==='em_rua'){ est.emRua++; if(falha) return j({code:'XX000',message:'falhou'},500);
      const hoje=new Date(); const dia=hoje.getFullYear()+'-'+p2(hoje.getMonth()+1)+'-'+p2(hoje.getDate());
      return j((u.searchParams.get('dia')||'')==='eq.'+dia?emRua:[]); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.waitForTimeout(1200);
  return {page,erros,est};
}
const cartao=p=>p.locator('[data-cartao="fora"]');
// espera sem derrubar o teste: se a marca não aparecer, é uma falha contada e o resto continua
const espera=async(p,sel,m)=>{ try{ await p.locator(sel).first().waitFor({timeout:8000}); return true; }catch{ ok(false,(m||'apareceu '+sel)+' (não apareceu em 8 s)'); return false; } };
const numDoCartao=async p=>Number(((await cartao(p).innerText()).match(/\d+\s*$/)||(await cartao(p).innerText()).match(/\d+/)||[])[0]);
// as linhas de serviço do modal: [OS, família, texto da célula da equipe, marca da equipe]
const linhasDoModal=p=>p.locator('[data-os-familia]').evaluateAll(tds=>tds.map(td=>{const tr=td.parentElement, eq=tr.querySelector('[data-os-equipe]');
  return {os:tr.children[1].innerText.trim(),fam:td.innerText.trim(),equipe:eq?eq.innerText.replace(/\s+/g,' ').trim():null,marca:eq?eq.getAttribute('data-os-equipe'):null};}));

(async()=>{
  const b=await chromium.launch();

  console.log('\nA) com o Resumo do Dia');
  { const {page,erros,est}=await abrir(b);
    ok(await numDoCartao(page)===4,'o cartão diz 4 fora do prazo');
    ok(await cartao(page).locator('[data-cartao-ver]').count()===1&&await cartao(page).evaluate(e=>getComputedStyle(e).cursor)==='pointer','o cartão diz que abre ("ver ›") e tem a mãozinha');
    ok(await page.locator('[data-cartao-ver]').count()===1,'só ele ganhou o "ver ›": Total e No prazo ficaram como estavam');
    const antes=est.emRua;
    await cartao(page).click(); await espera(page,'[data-os-equipes="ok"]','a lista abre e sabe quem saiu');
    ok(est.emRua>antes,'o Resumo do Dia é lido quando a lista abre');
    const L=await linhasDoModal(page);
    ok(L.length===4,'a lista tem as mesmas 4 do cartão: '+L.length);
    ok(L.map(x=>x.os).join()==='F2,F1,F4,F3','do mais atrasado para o menos: '+L.map(x=>x.os).join());
    ok(L.find(x=>x.os==='F4').fam==='CAVALETE'&&L.find(x=>x.os==='F1').fam==='VAZAMENTO DE ÁGUA','cada linha diz a família (a lista junta todas)');
    const de=os=>L.find(x=>x.os===os);
    ok(de('F1').marca==='com'&&/^EQUIPE DO JOAO/.test(de('F1').equipe),'F1 saiu hoje com a EQUIPE DO JOAO: '+de('F1').equipe);
    ok(de('F2').marca==='sem'&&de('F2').equipe==='sem equipe','F2 sem equipe: '+de('F2').equipe);
    ok(de('F3').marca==='com'&&/equipe não identificada/.test(de('F3').equipe)&&/admitida/.test(de('F3').equipe),'F3 admitida no GEOCALL, sem nome inventado: '+de('F3').equipe);
    ok(de('F4').marca==='sem'&&/sem equipe/.test(de('F4').equipe)&&/EQUIPE DA MARIA/.test(de('F4').equipe)&&/outro serviço/.test(de('F4').equipe)&&/FIM DO DIA/.test(de('F4').equipe),
       'F4 sem equipe, mas diz com quem a OS saiu por outro serviço e a última baixa: '+de('F4').equipe);
    const chip=(await page.locator('[data-os-equipes]').innerText()).replace(/\s+/g,' ');
    ok(/2 com equipe hoje/.test(chip),'o cabeçalho conta 2 com equipe hoje: '+chip);
    const cab=(await page.locator('[data-os-equipes]').locator('xpath=ancestor::div[2]').innerText()).replace(/\s+/g,' ');
    ok(/Todas as famílias/.test(cab)&&/Geral/.test(cab)&&/Fora do Prazo/.test(cab)&&/4 OS/.test(cab),'o título diz todas as famílias, a unidade, "Fora do Prazo" e 4 OS: '+cab.slice(0,90));
    // a lista CABE na janela: a coluna da equipe e a do status não ficam cortadas (nem numa tela de notebook)
    const cabe=()=>page.locator('[data-os-equipe]').first().evaluate(td=>{const rol=td.closest('table').parentElement, st=td.parentElement.lastElementChild.getBoundingClientRect(), j=rol.getBoundingClientRect();
      return {sobra:rol.scrollWidth-rol.clientWidth,statusDentro:st.right<=j.right+1,larg:Math.round(j.width)};});
    const c1=await cabe(); ok(c1.sobra<=1&&c1.statusDentro,'a lista cabe na janela, sem rolar para o lado (tela de 1600): '+JSON.stringify(c1));
    await page.setViewportSize({width:1366,height:768}); await page.waitForTimeout(300);
    const c2=await cabe(); ok(c2.sobra<=1&&c2.statusDentro,'e cabe numa tela de notebook (1366): '+JSON.stringify(c2));
    await page.setViewportSize({width:1600,height:950}); await page.waitForTimeout(200);
    // ordenar pela equipe: quem tem equipe vem primeiro
    await page.locator('th',{hasText:'Equipe hoje'}).click(); await page.waitForTimeout(250);
    const O=await linhasDoModal(page);
    ok(O.map(x=>x.marca).join()==='com,com,sem,sem'&&O[0].os==='F1','clicando em "Equipe hoje" quem tem equipe vem primeiro: '+O.map(x=>x.os+':'+x.marca).join(' '));
    // a planilha leva a equipe
    const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('button',{hasText:'Planilha'}).click()]);
    ok(/^carteira_fora_do_prazo\.xlsx$/.test(dl.suggestedFilename()),'a planilha baixa: '+dl.suggestedFilename());
    const ExcelJS=require(path.join(process.cwd(),'node_modules','exceljs'));
    const wb=new ExcelJS.Workbook(); await wb.xlsx.readFile(await dl.path());
    const ws=wb.getWorksheet('Serviços'); const cabX=ws.getRow(1).values.slice(1).map(String);
    const iOS=cabX.indexOf('OS')+1, iEq=cabX.indexOf('Equipe (hoje)')+1, iNota=cabX.indexOf('Sobre a equipe')+1;
    const linhasX=[]; ws.eachRow((r,n)=>{ if(n>1) linhasX.push({os:String(r.getCell(iOS).value||''),eq:String(r.getCell(iEq).value||''),nota:String(r.getCell(iNota).value||'')}); });
    ok(iEq>0&&iNota>0,'a planilha tem as colunas "Equipe (hoje)" e "Sobre a equipe"');
    ok(linhasX.length===4&&linhasX.find(x=>x.os==='F1').eq==='EQUIPE DO JOAO'&&linhasX.find(x=>x.os==='F2').eq==='sem equipe'&&/EQUIPE DA MARIA/.test(linhasX.find(x=>x.os==='F4').nota),
       'com as 4 linhas e a equipe de cada uma: '+linhasX.map(x=>x.os+'='+x.eq).join(' | '));
    ok(linhasX.map(x=>x.os).join()===O.map(x=>x.os).join(),'na ordem em que a lista está na tela');
    // a observação e o resto do modal continuam lá
    ok(await page.locator('[title="Adicionar uma observação"]').count()===4,'cada linha continua com o "+" da observação');
    // fecha, e o modal das famílias não ganha as colunas
    await page.locator('button',{hasText:'✕'}).last().click(); await page.waitForTimeout(250);
    ok(await page.locator('[data-os-equipes]').count()===0,'o ✕ fecha');
    await page.locator('tr',{hasText:'CAVALETE'}).first().locator('span',{hasText:/^1$/}).last().click(); await page.waitForTimeout(500);
    ok(await page.locator('[title="Adicionar uma observação"]').count()>=1&&await page.locator('[data-os-equipe]').count()===0&&await page.locator('[data-os-familia]').count()===0,
       'a lista aberta pelo número de uma família continua a de sempre (sem as duas colunas)');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nB) Resumo do Dia vazio: ninguém vira "sem equipe"');
  { const {page,erros}=await abrir(b,{emRua:[]});
    const esperado=new Date().getHours()<9?'cedo':'semResumo';
    await cartao(page).click(); await espera(page,`[data-os-equipes="${esperado}"]`,'a lista abre dizendo "'+esperado+'"');
    const L=await linhasDoModal(page);
    ok(L.filter(x=>x.marca==='sem').length===0&&!L.some(x=>/sem equipe/.test(x.equipe)),'nenhuma linha diz "sem equipe"');
    ok(L.filter(x=>x.marca==='nao-sei').length===3&&L.find(x=>x.os==='F2').equipe==='não sei','as 3 que dependem do resumo dizem "não sei"');
    ok(L.find(x=>x.os==='F3').marca==='com','a admitida continua aparecendo (vem da carteira)');
    const chip=(await page.locator('[data-os-equipes]').innerText()).replace(/\s+/g,' ');
    ok((esperado==='cedo'?/08:30/:/não chegou/).test(chip)&&/só sei das admitidas/.test(chip)&&/\(1\)/.test(chip),'o cabeçalho diz por que não sabe, e que só sabe da admitida: '+chip);
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nC) Resumo do Dia falhou');
  { const {page}=await abrir(b,{falha:true});
    await cartao(page).click(); await espera(page,'[data-os-equipes="falha"]','a lista abre dizendo que a leitura falhou');
    const L=await linhasDoModal(page);
    const chip=(await page.locator('[data-os-equipes]').innerText()).replace(/\s+/g,' ');
    ok(/não consegui ler o Resumo do Dia/.test(chip),'diz que não conseguiu ler: '+chip);
    ok(L.length===4&&L.filter(x=>x.marca==='sem').length===0,'a lista abre com as 4, sem acusar ninguém');
    await page.context().close(); }

  console.log('\nD) nada fora do prazo');
  { const {page,est}=await abrir(b,{rows:[ROWS[4],ROWS[5]]});
    ok(await numDoCartao(page)===0,'o cartão diz 0');
    ok(await page.locator('[data-cartao-ver]').count()===0&&await cartao(page).evaluate(e=>getComputedStyle(e).cursor)!=='pointer','sem "ver ›" e sem mãozinha');
    await cartao(page).click(); await page.waitForTimeout(400);
    ok(await page.locator('[data-os-equipes]').count()===0&&await page.locator('[data-os-familia]').count()===0,'clicar não abre nada');
    await page.context().close(); }

  console.log('\nE) serviço desmarcado na família');
  { const {page}=await abrir(b);
    await page.locator('tr',{hasText:'CAVALETE'}).first().click(); await page.waitForTimeout(300);
    await page.locator('button',{hasText:/^Nenhum$/}).first().click(); await page.waitForTimeout(400);
    const n=await numDoCartao(page);
    ok(n===3,'desmarcando CAVALETE VAZANDO o cartão cai para 3: '+n);
    await cartao(page).click(); await espera(page,'[data-os-equipes="ok"]');
    const L=await linhasDoModal(page);
    ok(L.length===3&&!L.some(x=>x.os==='F4'),'e a lista abre com as mesmas 3, sem o F4: '+L.map(x=>x.os).join());
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\n❌ ${falhas} FALHA(S)`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})().catch(e=>{ console.error(e); console.log('\n❌ FALHOU (erro no teste)'); process.exit(1); });
