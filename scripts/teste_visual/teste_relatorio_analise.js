// Os botoes "Relatorio PDF" e "Planilha" do pedido julgado, na aba Analise.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_relatorio_analise.js /tmp/t.cjs && node /tmp/t.cjs     (da raiz do repositorio)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const ExcelJS = require(require('path').resolve('node_modules/exceljs'));
const fs=require('fs');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
// um JPEG de 3x4, para as fotos "carregarem" e a impressao ser chamada
const JPG=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCvRRRQB//Z','base64');

const ASF='OSM000001 - SAN INT - ASF - EQUIPE UM', VAZ='OSM000002 - SAN INT - VAZAMENTO - EQUIPE DOIS';
// as linhas com as colunas das tabelas de verdade (sql/analise_fotos.sql + caminho_min + origem)
let nf=0; const FOTOS={6:[],7:[],9:[]}, VER={6:[],7:[],9:[]};
const foto=(pid,os,tse,equipe,hora,ver,obs=null,quem='u-bryan')=>{ const id=++nf;
  FOTOS[pid].push({id,pedido_id:pid,numero_os:os,tss:'VAZAMENTO DE ÁGUA LEITO PAVIMENTADO',tse,equipe,data_execucao:null,
    arquivo:'foto_'+hora.replace(/\D/g,'')+'000.jpg',caminho:pid+'/'+os+'/f'+id+'.jpg',caminho_min:'min/'+pid+'/'+os+'/f'+id+'.jpg',
    tirada_em:hora+'.000',latitude:null,longitude:null,bytes:90000,origem:'geocall',criado_em:'2026-11-20T10:00:00Z'});
  if(ver) VER[pid].push({id:1000+id,foto_id:id,veredito:ver,superficie:'LEITO',piso_especial:false,observacao:obs,julgado_por:quem,
    julgado_em:'2026-12-01T12:00:00+00:00',analise_foto:{pedido_id:pid}}); };
foto(6,'100','REPARO DE REDE DE AGUA',VAZ,'09:30:00','NAO_CONFORME','Não foi utilizado serra clipper');
foto(6,'100','REPARO DE REDE DE AGUA',VAZ,'09:31:00','CONFORME','Foto da fachada');
foto(6,'100','REPARO DE REDE DE AGUA',VAZ,'08:00:00','NAO_SERVE');
foto(6,'100','REPOSIÇÃO DE ASFALTO',ASF,'14:00:00','CONFORME','Vala bem cortada');
foto(6,'200','REPOSIÇÃO DE ASFALTO',ASF,'15:00:00','CONFORME');
foto(6,'300','REPOSIÇÃO DE ASFALTO',ASF,'16:00:00','NAO_CONFORME','Borda <i>torta</i>');
for(let i=0;i<4;i++) foto(7,'700','REPOSIÇÃO DE ASFALTO',ASF,'10:0'+i+':00',i<2?'CONFORME':null);   // pela metade
foto(9,'900','REPOSIÇÃO DE ASFALTO',ASF,'11:00:00','NAO_SERVE'); foto(9,'900','REPOSIÇÃO DE ASFALTO',ASF,'11:01:00','NAO_SERVE');
const PEDIDOS=[6,7,9].map((id,i)=>({id,tipo:'dia',dia:'2026-11-'+(19+i),equipes:[ASF,VAZ],estado:'pronto',pedido_por:'u-bryan',pedido_por_nome:'Bryan',
  pedido_em:'2026-11-2'+i+'T10:00:00Z',comecou_em:null,terminou_em:null,os_previstas:3,os_coletadas:3,fotos:FOTOS[id].length,erro:null}));
const ANDAMENTO=[6,7,9].map(id=>({pedido_id:id,fotos:FOTOS[id].length,julgadas:VER[id].length,ultimo_julgado_em:'2026-12-01T12:00:00Z'}));

async function abrir({falhaAssinar=false,semPopup=false}={}){
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950},acceptDownloads:true});
  await ctx.addInitScript(()=>{ window.print=()=>{ window.__impresso=(window.__impresso||0)+1; }; });
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={sign:[],imagens:0};
  await page.addInitScript(([jwt,semPopup])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{}
    if(semPopup&&window.top===window&&location.protocol!=='about:') window.open=()=>null; },[JWT,semPopup]);
  await ctx.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(u.pathname.includes('/object/sign/analise-fotos/')){ est.imagens++; return route.fulfill({status:200,contentType:'image/jpeg',headers:{'access-control-allow-origin':'*'},body:JPG}); }
    if(u.pathname.endsWith('/object/sign/analise-fotos')){
      if(falhaAssinar) return j({message:'boom'},500);
      const body=JSON.parse(route.request().postData()); est.sign.push(body);
      return j(body.paths.map(p=>({path:p,signedURL:'/object/sign/analise-fotos/'+p+'?token=T'})));
    }
    if(n==='perfis') return j([{email:'b@x.com',nome:'Bryan',pode_analise:true,analise_admin:true,pode_mapa:true}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='analise_pedido') return j(PEDIDOS);
    if(n==='v_analise_andamento') return j(ANDAMENTO);
    const pid=+((u.search.match(/pedido_id=eq\.(\d+)/)||[])[1]||0);
    if(n==='analise_foto') return j(FOTOS[pid]||[]);
    if(n==='analise_veredito') return j(VER[pid]||[]);
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Análise'}).first().waitFor({timeout:20000});
  await page.locator('button',{hasText:'Análise'}).first().click();
  await page.locator('text=Finalizados').waitFor({timeout:15000});
  return {b,ctx,page,erros,est};
}
const cartao=(page,dia)=>page.locator('div',{hasText:dia}).filter({has:page.locator('button',{hasText:/julgar|rever/})}).last();

(async()=>{
  console.log('\n1. onde os botoes aparecem');
  { const {b,page,erros}=await abrir();
    ok(await cartao(page,'19/11/2026').locator('[data-relatorio]').count()===2,'pedido inteiro julgado: Relatorio PDF e Planilha');
    ok(await cartao(page,'20/11/2026').locator('[data-relatorio]').count()===0,'pedido julgado pela metade (2 de 4): sem botao');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await b.close(); }

  console.log('\n2. o PDF');
  { const {b,ctx,page,erros,est}=await abrir();
    const [pop]=await Promise.all([ctx.waitForEvent('page',{timeout:15000}),cartao(page,'19/11/2026').locator('[data-relatorio="pdf"]').click()]);
    await pop.locator('h1',{hasText:'ANÁLISE DAS REPOSIÇÕES'}).waitFor({timeout:15000});
    ok(/Serviços de 19\/11\/2026 · julgado por Bryan/.test(await pop.locator('.topo .sub').innerText()),'o topo diz o dia e quem julgou');
    const linhas=await pop.locator('table tbody tr').allInnerTexts();
    ok(linhas.length===2&&/^1º\s+OSM000001.*\s3\s+2\s+1\s+67%/s.test(linhas[0].replace(/\n/g,' '))&&/^2º\s+OSM000002.*\s1\s+0\s+1\s+0%/s.test(linhas[1].replace(/\n/g,' ')),
       'ranking: 1o asfalto 2 de 3 (67%), 2o vazamento 0 de 1 | '+linhas.map(l=>l.replace(/\s+/g,' ')).join(' | '));
    ok(await pop.locator('.equipe').count()===2&&await pop.locator('.servico').count()===4,'uma secao por equipe (2) e um bloco por servico (4)');
    ok(await pop.locator('figure.foto').count()===5&&await pop.locator('figure.foto.nao').count()===2,'5 fotos avaliadas (2 nao conformes); a "nao serve" ficou de fora');
    ok(await pop.locator('figcaption',{hasText:'Não foi utilizado serra clipper'}).count()===1,'a observacao dele embaixo da foto');
    ok(await pop.locator('figcaption i').count()===0&&await pop.locator('figcaption',{hasText:'Borda <i>torta</i>'}).count()===1,'observacao com sinal de codigo sai como texto');
    ok(/Ficaram fora deste relatório: 1 marcada como “não serve”/.test(await pop.locator('p.pe').innerText()),'diz o que ficou de fora');
    const pedidas=est.sign.flatMap(s=>s.paths);
    ok(pedidas.length===5&&pedidas.every(p=>p.startsWith('min/')),'assina so as 5 fotos avaliadas, pela miniatura');
    /* AS FOTOS, NUMA ABA COMUM. Na aba aberta pelo window.open o Playwright nao entrega as imagens
       a rota de mentira (o pedido fica parado; medido a parte, ate no caminho do CONVIAS). Entao o
       MESMO documento e aberto numa aba normal: e ele que espera as fotos e chama a impressao. */
    { const doc=await pop.content(); const p2=await ctx.newPage(); await p2.setContent(doc,{waitUntil:'load'});
      await p2.waitForFunction(()=>window.__impresso>0,null,{timeout:15000}).catch(()=>{});
      await p2.waitForTimeout(600);
      const imp=await p2.evaluate(()=>window.__impresso);
      ok(imp===1&&est.imagens===5,'o documento chama a impressao UMA vez, depois de as 5 fotos carregarem (impressoes '+imp+', fotos '+est.imagens+')');
      ok(await p2.evaluate(()=>[...document.images].length===5&&[...document.images].every(i=>i.naturalWidth>0)),'nenhuma moldura vazia'); }
    ok(await page.locator('[data-relatorio]').first().isEnabled(),'o botao volta a ficar livre');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await b.close(); }

  console.log('\n3. a planilha');
  { const {b,page,erros,est}=await abrir();
    const [dl]=await Promise.all([page.waitForEvent('download',{timeout:20000}),cartao(page,'19/11/2026').locator('[data-relatorio="xlsx"]').click()]);
    ok(dl.suggestedFilename()==='analise_reposicoes_2026-11-19.xlsx','arquivo '+dl.suggestedFilename());
    const wb=new ExcelJS.Workbook(); await wb.xlsx.load(fs.readFileSync(await dl.path()));
    ok(wb.worksheets.map(w=>w.name).join(',')==='Resumo,Ranking,Serviços,Fotos','abas: '+wb.worksheets.map(w=>w.name).join(', '));
    const rk=wb.getWorksheet('Ranking');
    ok(rk.rowCount===3&&rk.getRow(2).getCell(2).value===ASF&&rk.getRow(2).getCell(4).value===2&&rk.getRow(3).getCell(5).value===1,'ranking igual ao do PDF');
    ok(wb.getWorksheet('Serviços').rowCount===5&&wb.getWorksheet('Fotos').rowCount===6,'4 servicos e 5 fotos');
    ok(est.sign.length===0,'a planilha nao pede link de foto nenhuma');
    ok(erros.length===0,'sem erro de pagina '+JSON.stringify(erros)); await b.close(); }

  console.log('\n4. o que da errado tem frase');
  { const {b,ctx,page}=await abrir();
    const [pop]=await Promise.all([ctx.waitForEvent('page',{timeout:15000}),cartao(page,'21/11/2026').locator('[data-relatorio="pdf"]').click()]);
    await page.locator('text=não tem nenhuma foto marcada como conforme ou não conforme').waitFor({timeout:10000}).then(()=>ok(true,'pedido so com "nao serve": a tela diz que nao ha o que por no relatorio'),()=>ok(false,'pedido so com "nao serve": faltou a frase'));
    await page.waitForTimeout(300); ok(pop.isClosed(),'e a aba que tinha aberto e fechada');
    await b.close(); }
  { const {b,ctx,page}=await abrir({falhaAssinar:true});
    const [pop]=await Promise.all([ctx.waitForEvent('page',{timeout:15000}),cartao(page,'19/11/2026').locator('[data-relatorio="pdf"]').click()]);
    await page.locator('text=Não consegui montar o relatório').waitFor({timeout:10000}).then(()=>ok(true,'fotos sem link (bucket falhou): frase na tela, sem relatorio pela metade'),()=>ok(false,'bucket falhou: faltou a frase'));
    await page.waitForTimeout(300); ok(pop.isClosed(),'a aba e fechada'); await b.close(); }
  { const {b,page}=await abrir({semPopup:true});
    await cartao(page,'19/11/2026').locator('[data-relatorio="pdf"]').click();
    await page.locator('text=O navegador bloqueou a aba do relatório').waitFor({timeout:10000}).then(()=>ok(true,'pop-up bloqueado: a tela diz para liberar'),()=>ok(false,'pop-up bloqueado: faltou a frase'));
    ok(await page.locator('[data-relatorio="pdf"]').first().isEnabled(),'e o botao nao fica preso em "montando"'); await b.close(); }

  console.log(falhas?('\nFALHOU: '+falhas):'\nPASSOU'); process.exit(falhas?1:0);
})();
