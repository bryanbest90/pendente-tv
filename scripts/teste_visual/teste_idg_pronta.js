// A ABA IDG DIZ DE QUANDO É A CONTA (sql/idg_pronta.sql).
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_idg_pronta.js /tmp/tp.cjs && node /tmp/tp.cjs   (da raiz)
//  A) conta pronta valendo: uma linha discreta com a hora (de São Paulo) em que foi feita.
//  B) conta pronta VELHA (o banco diz valendo=false): aviso âmbar — a aba lê direto, devagar.
//  C) banco sem o SQL (404): a aba abre igual e não escreve nada.
//  D) a pergunta falha (500): não escreve nada — falha de leitura não vira aviso.
//  E) o banco responde nulo (conta sem o IDG, ou tabela nunca feita): nada.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const hoje=new Date(), diaISO=hoje.getFullYear()+'-'+p2(hoje.getMonth()+1)+'-'+p2(hoje.getDate());
const IDG=Array.from({length:6},(_,i)=>({numero_os:'E'+i,cod_tss:1,tss:'VAZAMENTO',dia:diaISO,equipe:'EQ',resultado:'EXECUTADO',executado:true,familia:'F',bairro:'B',atc:923,
  indicador:'ISAPa',prazo:1,tipo_prazo:'DC',tempo_atendimento:1,veredito:i?'DENTRO':'FORA',data_competencia:diaISO+'T00:10:00+00:00',data_execucao:diaISO+'T00:30:00+00:00',no_espelho:true}));
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const VAZ="VAZAMENTO DE AGUA NO PASSEIO";
const REGUA=[{cod_tss:1,tss:VAZ,tss_busca:VAZ,indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const ROWS=[0,1].map(i=>({"Número OS":"S"+i,"TSS":VAZ,"Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259","Endereço":" RUA TESTE","Número":String(100+i),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
  "Data de Competência":br(new Date(Date.now()-3600000)),"Tempo Residual":"9h,0m","Status da OS":"Liberada","Status da Operação":"x"}));
const EU={email:"b@x.com",nome:"Bryan",pode_mapa:true,pode_idg:true,pode_carteira:true};
// 02:34 UTC do dia 20 = 23:34 do dia 19 em São Paulo: pega quem mostrar a hora (e o dia) de Londres.
const FEITA='2026-12-20T02:34:00+00:00';

async function abrir(b,estado){
  const ctx=await b.newContext({viewport:{width:1500,height:1000},timezoneId:'Europe/London'});
  const page=await ctx.newPage(); const erros=[]; const pedidos=[]; page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([EU]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(n==='isap_tss') return j(REGUA);
    if(n==='idg_periodo') return j(IDG);
    if(n==='idg_pronta_estado'){ pedidos.push(met); return estado(j); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  await page.locator('button',{hasText:'IDG'}).first().click();
  await page.waitForSelector('text=como a Sabesp mede',{timeout:15000});
  await page.waitForTimeout(700);
  const nota=await page.evaluate(()=>{ const e=document.querySelector('[data-idg-conta]'); return e?{txt:e.textContent,valendo:e.getAttribute('data-valendo'),cor:getComputedStyle(e).color}:null; });
  const indice=await page.evaluate(()=>/83[,.]3/.test(document.body.innerText));
  await ctx.close();
  return {nota,erros,pedidos,indice};
}

(async()=>{
  const b=await chromium.launch();
  console.log('A) conta pronta valendo');
  { const r=await abrir(b,j=>j({refeito_em:FEITA,linhas:131204,levou_ms:9800,valendo:true}));
    ok(r.nota&&r.nota.valendo==='sim',"a linha aparece, marcada como valendo");
    ok(r.nota&&/23:34/.test(r.nota.txt)&&/19\/12/.test(r.nota.txt),"com a hora e o dia de SÃO PAULO (23:34 de 19/12), mesmo com o computador noutro fuso — veio: "+(r.nota&&r.nota.txt));
    ok(r.nota&&!/⚠/.test(r.nota.txt),"sem sinal de aviso");
    ok(r.pedidos.length===1&&r.pedidos[0]==='GET',"uma pergunta só ao banco, por GET ("+r.pedidos.join(',')+")");
    ok(r.indice,"o índice da aba continua na tela (5 de 6 = 83,3)");
    ok(!r.erros.length,"sem erro de página "+r.erros.join(' | ')); }
  console.log('B) conta pronta velha');
  { const r=await abrir(b,j=>j({refeito_em:FEITA,linhas:131204,levou_ms:9800,valendo:false}));
    ok(r.nota&&r.nota.valendo==='nao',"a linha aparece, marcada como NÃO valendo");
    ok(r.nota&&/⚠/.test(r.nota.txt)&&/19\/12/.test(r.nota.txt)&&/direto/i.test(r.nota.txt),"aviso com a data e dizendo que a aba lê direto do banco — veio: "+(r.nota&&r.nota.txt));
    ok(r.indice,"o índice continua na tela"); }
  console.log('C) banco sem o SQL');
  { const r=await abrir(b,j=>j({code:'PGRST202',message:'Could not find the function'},404));
    ok(!r.nota,"nada escrito"); ok(r.indice,"a aba abre igual"); ok(!r.erros.length,"sem erro de página"); }
  console.log('D) a pergunta falha');
  { const r=await abrir(b,j=>j({code:'XX000',message:'boom'},500));
    ok(!r.nota,"nada escrito (falha de leitura não vira aviso)"); ok(r.indice,"a aba abre igual"); }
  console.log('E) o banco responde nulo');
  { const r=await abrir(b,j=>j(null));
    ok(!r.nota,"nada escrito"); ok(r.indice,"a aba abre igual"); ok(!r.erros.length,"sem erro de página"); }
  await b.close();
  console.log(falhas?`\n❌ FALHOU: ${falhas}`:'\n✅ PASSOU'); process.exit(falhas?1:0);
})();
