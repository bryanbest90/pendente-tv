// Janelinha MSN de vazamento de água novo.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_vazamento_alerta.js /tmp/t.cjs && node /tmp/t.cjs   (da raiz)
//
// Dois cenários:
//  A) ?testealerta=1 — mostra os dois vazamentos de mentira (prévia sem robô).
//  B) caminho real — a rota vazamento_alerta devolve UMA linha, e a janela a mostra.
// E confere que o × fecha um aviso.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = 'x.' + b64({ sub: 'u-bryan', exp: Math.floor(Date.now()/1000)+86400 }) + '.y';
let falhas = 0; const ok = (c,m) => { console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

const UMA_DO_BANCO = [{
  numero_os:'2649999001', tss:'VAZAMENTO DE ÁGUA NÃO VISÍVEL', familia:'VAZAMENTO DE ÁGUA',
  ato:'24', atc:929, endereco:'RUA VINDA DO BANCO', numero:'42', bairro:'JD BANCO',
  municipio:'SÃO PAULO', tempo_residual:'22h,30m', detectado_em:new Date().toISOString()
}];

async function abrir({ url='http://localhost:4173/', vazRows=[] } = {}){
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport:{width:1400,height:900} });
  const page = await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(jwt=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} }, JWT);
  await ctx.route(u=>/supabase\.co/.test(u.href), route=>{
    const req=route.request(); const u=new URL(req.url()); const n=u.pathname.split('/').pop(); const met=req.method();
    const j=(o)=>route.fulfill({status:200,contentType:'application/json',headers:{'content-range':'0-0/*','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([{email:'b@x.com',nome:'Bryan',pode_mapa:true,pode_carteira:true}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:0}]);
    if(n==='pendente_os') return j([]);
    if(n==='vazamento_alerta') return j(vazRows);
    return j([]);
  });
  await page.goto(url);
  await page.waitForTimeout(1500);
  return { b, page, erros };
}

(async()=>{
  console.log('\nA. prévia ?testealerta=1');
  { const { b, page, erros } = await abrir({ url:'http://localhost:4173/?testealerta=1' });
    const titulo = page.locator('text=Vazamento de água novo');
    await titulo.first().waitFor({ timeout:15000 }).catch(()=>{});
    ok(await titulo.count()===2, 'aparecem as DUAS janelinhas de teste — vieram '+await titulo.count());
    ok(await page.locator('text=RUA MANGA NATAL, 124').count()===1, 'mostra endereço e número do primeiro');
    ok(await page.locator('text=AVENIDA DE MENTIRA, 2500').count()===1, 'mostra o segundo (ATO 24)');
    ok(await page.locator('text=fechar todas (2)').count()===1, 'tem "fechar todas (2)"');
    ok(await page.locator('text=📲 Enviar no WhatsApp').count()===2, 'cada janela tem o botão de WhatsApp');
    ok(await page.locator('text=📍 Mapa').count()===2, 'cada janela tem o botão de mapa');
    ok(await page.locator('text=11977429090').count()===1, 'mostra o telefone do solicitante');
    { const href=await page.locator('a:has-text("Enviar no WhatsApp")').first().getAttribute('href');
      ok(/^https:\/\/wa\.me\/\?text=/.test(href||''), 'o botão aponta para o wa.me com texto pronto');
      ok(decodeURIComponent(href||'').includes('RUA MANGA NATAL'), 'a mensagem leva o endereço'); }
    // fecha uma pelo ×
    await page.locator('button[title="fechar"]').first().click();
    await page.waitForTimeout(300);
    ok(await titulo.count()===1, 'o × fechou uma; sobra uma');
    ok(!erros.length, 'sem erro de página '+erros.join(' | '));
    await b.close(); }

  console.log('\nB. caminho real do banco (uma linha)');
  { const { b, page, erros } = await abrir({ vazRows: UMA_DO_BANCO });
    const titulo = page.locator('text=Vazamento de água novo');
    await titulo.first().waitFor({ timeout:15000 }).catch(()=>{});
    ok(await titulo.count()===1, 'a janela aparece com a linha do banco — veio '+await titulo.count());
    ok(await page.locator('text=RUA VINDA DO BANCO, 42').count()===1, 'mostra o endereço vindo do banco');
    ok(await page.locator('text=2649999001').count()===1, 'mostra a OS');
    ok(!erros.length, 'sem erro de página');
    await b.close(); }

  console.log('\nC. banco vazio: nada aparece');
  { const { b, page } = await abrir({ vazRows: [] });
    ok(await page.locator('text=Vazamento de água novo').count()===0, 'sem alerta, nenhuma janela');
    await b.close(); }

  console.log(falhas ? `\nFALHOU: ${falhas}` : '\nPASSOU');
  process.exit(falhas ? 1 : 0);
})();
