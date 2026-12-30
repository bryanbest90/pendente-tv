// O AVISO DE VERSÃO NOVA DO SITE (30/12/2026: "pode fazer a 5" — o site avisar que tem
// versão nova, e a TV recarregar sozinha).
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_versao.js /tmp/tv.cjs && node /tmp/tv.cjs   (da raiz)
//  A) o arquivo diz a MESMA versão da página: nada aparece.
//  B) o arquivo diz versão mais nova: a faixa aparece; "Depois" cala; "Atualizar agora" recarrega.
//  C) na TV: conta e recarrega sozinha, UMA vez — se continuar velha, só avisa (sem laço).
//  D) o arquivo falha, ou vem uma página no lugar: nada aparece.
//  E) o arquivo diz versão mais VELHA: nada aparece.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const espera=async(page,sel,ms=8000)=>{ try{ await page.waitForSelector(sel,{timeout:ms}); return true; }catch{ return false; } };

async function abrir(b,{resposta,tv=false}){
  const ctx=await b.newContext({viewport:{width:1366,height:800}});
  const page=await ctx.newPage(); const est={cargas:0,pedidos:0,erros:[]};
  page.on('pageerror',e=>est.erros.push(e.message)); page.on('load',()=>est.cargas++);
  await page.addInitScript(([tv])=>{ try{ localStorage.setItem('pt-versao-cada','1'); if(tv) localStorage.setItem('pt-tv','1'); }catch{} },[tv]);
  await page.route(u=>/supabase\.co/.test(u.href),route=>route.fulfill({status:200,contentType:'application/json',
    headers:{'access-control-allow-origin':'*','content-range':'0-0/0'},body:'[]'}));
  await page.route(u=>u.pathname==='/versao.json',route=>{ est.pedidos++; const r=resposta();
    return route.fulfill({status:r.status||200,contentType:r.tipo||'application/json',body:r.corpo}); });
  await page.goto('http://localhost:4173/');
  return {page,est,ctx};
}

(async()=>{
  const real=await (await fetch('http://localhost:4173/versao.json')).json();
  const MINHA=String(real.versao), NOVA=String(Number(MINHA)+600000), VELHA=String(Number(MINHA)-600000);
  ok(/^\d{13}$/.test(MINHA),'o site publica o /versao.json com o número da montagem: '+MINHA);
  const b=await chromium.launch();
  const j=v=>()=>({corpo:JSON.stringify({versao:v})});

  console.log('\nA) mesma versão');
  { const {page,est,ctx}=await abrir(b,{resposta:j(MINHA)});
    await page.waitForTimeout(3500);
    ok(est.pedidos>=2,'a página relê o arquivo de tempos em tempos: '+est.pedidos+' leituras');
    ok(await page.locator('[data-versao-nova],[data-versao-tv]').count()===0,'nada aparece');
    ok(est.cargas===1&&!est.erros.length,'e a página não recarrega nem dá erro '+est.erros.join(' | '));
    await ctx.close(); }

  console.log('\nB) versão mais nova, tela comum');
  { const {page,est,ctx}=await abrir(b,{resposta:j(NOVA)});
    ok(await espera(page,'[data-versao-nova]'),'a faixa aparece');
    const t=(await page.locator('[data-versao-nova]').innerText()).replace(/\s+/g,' ');
    ok(/versão nova/.test(t)&&/Atualizar agora/.test(t)&&/Depois/.test(t),'diz que saiu versão nova e tem os dois botões: '+t);
    const cx=await page.locator('[data-versao-nova]').boundingBox();
    ok(cx&&cx.y>700&&cx.y+cx.height<=800&&cx.x>=0&&cx.x+cx.width<=1366&&Math.abs(cx.x+cx.width/2-683)<3,'fica embaixo, no meio, dentro da tela');
    ok(est.cargas===1,'tela comum NÃO recarrega sozinha');
    await page.locator('[data-versao-depois]').click(); await page.waitForTimeout(2600);
    ok(await page.locator('[data-versao-nova]').count()===0,'"Depois" tira a faixa, e ela não volta nas leituras seguintes');
    await page.evaluate(()=>sessionStorage.removeItem('pt-versao-adiada'));
    ok(await espera(page,'[data-versao-nova]'),'passada a hora do "Depois", a faixa volta');
    await Promise.all([page.waitForEvent('load'),page.locator('[data-versao-atualizar]').click()]);
    ok(est.cargas===2,'"Atualizar agora" recarrega a página');
    ok(await page.evaluate(()=>localStorage.getItem('pt-versao-recarregada'))===NOVA,'e guarda por qual versão recarregou');
    await ctx.close(); }

  console.log('\nC) versão mais nova, na TV');
  { const {page,est,ctx}=await abrir(b,{resposta:j(NOVA),tv:true});
    ok(await espera(page,'[data-versao-tv]'),'a TV mostra que vai atualizar');
    const t=(await page.locator('[data-versao-tv]').innerText()).replace(/\s+/g,' ');
    ok(/Atualizando em \d+ s/.test(t),'com a contagem na tela: '+t);
    ok(await page.locator('[data-versao-atualizar]').count()===0,'sem botão (ninguém vai apertar)');
    try{ await page.waitForEvent('load',{timeout:15000}); }catch{}
    ok(est.cargas===2,'e recarrega sozinha: '+est.cargas+' cargas');
    // a página "nova" que veio continua velha (o arquivo segue dizendo NOVA): não pode entrar em laço
    await page.waitForTimeout(12000);
    ok(est.cargas===2,'se depois de recarregar ela continua velha, NÃO recarrega de novo: '+est.cargas+' cargas');
    ok(await page.locator('[data-versao-nova]').count()===1&&await page.locator('[data-versao-tv]').count()===0,'fica só o aviso, com o botão');
    await ctx.close(); }

  console.log('\nD) o arquivo falha');
  { const {page,est,ctx}=await abrir(b,{resposta:()=>({status:500,corpo:'{"message":"erro"}'})});
    await page.waitForTimeout(3200);
    ok(est.pedidos>=2&&await page.locator('[data-versao-nova],[data-versao-tv]').count()===0,'erro 500: nada aparece');
    await ctx.close();
    const o=await abrir(b,{resposta:()=>({tipo:'text/html',corpo:'<!doctype html><html><body>oi</body></html>'})});
    await o.page.waitForTimeout(3200);
    ok(o.est.pedidos>=2&&await o.page.locator('[data-versao-nova],[data-versao-tv]').count()===0&&!o.est.erros.length,'página no lugar do arquivo: nada aparece, sem erro');
    await o.ctx.close(); }

  console.log('\nE) versão mais velha');
  { const {page,est,ctx}=await abrir(b,{resposta:j(VELHA),tv:true});
    await page.waitForTimeout(3500);
    ok(await page.locator('[data-versao-nova],[data-versao-tv]').count()===0&&est.cargas===1,'nada aparece e a TV não recarrega');
    await ctx.close(); }

  await b.close();
  console.log(falhas?`\n❌ ${falhas} FALHA(S)`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})().catch(e=>{ console.error(e); console.log('\n❌ FALHOU (erro no teste)'); process.exit(1); });
