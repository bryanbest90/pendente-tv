// Aba Carteira: a coluna "Na Rua 8h30" (congela) ao lado da "Na Rua agora" (cai).
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_carteira_8h30.js /tmp/t.cjs && node /tmp/t.cjs     (da raiz do repositorio)
//
// O caso montado, tudo de VAZAMENTO (família RAMAL DE ÁGUA):
//   A: no Resumo das 08:30, na foto de ontem e na carteira de agora  -> 8h30 e agora
//   B: no Resumo, na foto de ontem, JÁ SAIU da carteira               -> só 8h30 ("saiu")
//   N: no Resumo, entrou de madrugada (fora da foto) e ainda aberto   -> 8h30 e agora
//   X: no Resumo, nunca esteve na carteira                            -> em nenhuma das duas
//   D: na carteira, ninguém na rua                                    -> em nenhuma das duas
// Esperado: 8h30 = 3, agora = 2, e o modal da 8h30 diz "1 já saíram".
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };

const FAM='RAMAL DE ÁGUA', TSS='CONSERTAR RAMAL DE ÁGUA';
const L=os=>({"Número OS":os,"ATC":"923","ATO":"32","SF":"91","Família":FAM,"TSS":TSS,"Tempo Residual":"1d,0h,0m",
  "Endereço":"RUA INVENTADA","Número":"10","Complemento":"","Bairro":"JD TESTE","Município":"SÃO PAULO","Status da OS":"Planejável",
  "Data de Competência":"","Data Inserção":"01/12/2026 10:00","PDE":""});
const AGORA=['A','N','D'].map(L);
const FOTO=os=>({numero_os:os,familia:FAM,unidade:'Interlagos',tss:TSS,fora_prazo:false,endereco:'RUA INVENTADA',numero_end:'10',complemento:''});
const ONTEM_FOTO=['A','B','D'].map(FOTO);
const RUA=os=>({equipe:'EQUIPE 1',lider:'',numero_os:os,tss:TSS,status_os:'',resultado:'',causa_resultado:'',endereco:'RUA INVENTADA',bairro:'JD TESTE',municipio:'SÃO PAULO'});
const EM_RUA=['A','B','N','X'].map(RUA);

async function abrir({semFoto=false}={}){
  const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message));
  await page.addInitScript(jwt=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },JWT);
  await ctx.route(u=>/supabase\.co/.test(u.href),async route=>{
    const req=route.request(); const u=new URL(req.url()); const n=u.pathname.split('/').pop(); const met=req.method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const q=decodeURIComponent(u.search);
    if(n==='perfis') return j([{email:'b@x.com',nome:'Bryan',pode_mapa:true,pode_carteira:true}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date().toISOString(),total_rows:AGORA.length}]);
    if(n==='pendente_os') return j(AGORA.map(d=>({dados:d})));
    if(n==='v_tss_familia') return j([{tss:TSS,familia:FAM}]);
    if(n==='pendente_diario_os'&&/dia=eq\./.test(q)) return j(semFoto?[]:ONTEM_FOTO);
    if(n==='em_rua') return j(EM_RUA);
    return j(met==='GET'?[]:{});
  });
  await page.goto('http://localhost:4173/');
  await page.locator('button',{hasText:'Carteira'}).first().click({timeout:20000});
  await page.locator('th',{hasText:'agora'}).first().waitFor({timeout:20000});
  await page.waitForTimeout(800);
  return {b,page,erros};
}
// os números da linha TOTAL: ..., Equipes, 8h30, agora, %
const totalCampo=async page=>{
  const tds=await page.locator('tr',{hasText:'TOTAL'}).last().locator('td').allInnerTexts();
  return {manha:tds[tds.length-3].trim(),agora:tds[tds.length-2].trim()};
};

(async()=>{
  console.log('\n1. com a foto de ontem');
  { const {b,page,erros}=await abrir();
    ok(await page.locator('th',{hasText:'8h30'}).count()===1,'cabeçalho "Na Rua 8h30" existe');
    const t=await totalCampo(page);
    ok(t.manha==='3','8h30 = 3 (A, B e N; X nunca esteve na carteira) — veio '+t.manha);
    ok(t.agora==='2','agora = 2 (A e N; B já saiu) — veio '+t.agora);
    await page.locator('tr',{hasText:'TOTAL'}).last().locator('td').nth(-3).click();
    const h=await page.locator('h3',{hasText:'8h30'}).innerText();
    ok(/3 OS · 1 já saíram/.test(h),'modal da 8h30: "3 OS · 1 já saíram da carteira" — '+h);
    ok(await page.locator('span',{hasText:/^saiu$/}).count()===1,'só a B leva a marca "saiu"');
    ok(!erros.length,'sem erro de página '+erros.join(' | '));
    await b.close(); }

  console.log('\n2. sem a foto de ontem');
  { const {b,page,erros}=await abrir({semFoto:true});
    const t=await totalCampo(page);
    ok(t.manha===t.agora,'8h30 cai para o mesmo número da agora ('+t.manha+' / '+t.agora+')');
    ok(await page.locator('th',{hasText:'⚠'}).count()===1,'e o cabeçalho avisa com ⚠');
    ok(!erros.length,'sem erro de página');
    await b.close(); }

  console.log(falhas?`\nFALHOU: ${falhas}`:'\nPASSOU');
  process.exit(falhas?1:0);
})();
