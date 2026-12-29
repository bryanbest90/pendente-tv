// O RAIO-X DA OS, em cima do modal da busca por OS.
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_raiox.js /tmp/tx.cjs && node /tmp/tx.cjs   (da raiz)
//  A) OS que já saiu da carteira (o caso de 28/12): a linha do tempo junta
//     entrada, vistoria, plano do dia e as duas baixas, na ordem.
//  B) OS aberta: termina no "agora", com a situação da carteira.
//  C) uma fonte que falha: o resto aparece e a tela diz qual faltou.
//  D) busca por pedaço do número, com duas OS: não há raio-x.
//  E) OS que não existe em lugar nenhum.
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
let falhas=0; const ok=(c,m)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m); if(!c) falhas++; };
const VAZ="VAZAMENTO DE AGUA NO PASSEIO", CAV="CAVALETE VAZANDO";
const mk=(os,tss,status)=>({"Número OS":os,"TSS":tss,"Família":"VAZAMENTO DE ÁGUA","PDE":"","ATC":"923","SF":"259","Endereço":" RUA DAS FLORES","Número":"10","Complemento":"",
  "Bairro":"JD UM","Município":"SAO PAULO","Data de Competência":br(new Date(Date.now()-3*3600e3)),"Tempo Residual":"9h,0m","Status da OS":status,"Status da Operação":"x"});
const ROWS=[mk("2650000001",VAZ,"OS Admitida"), mk("2659990001",VAZ,"Planejada"), mk("2659990002",VAZ,"Planejada")];
const FECHADA="26119862301";
const BANCO={
  execucao:[
    {numero_os:FECHADA,dia:"2026-12-28",tss:VAZ,tse:"",resultado:"TRATA-SE DE OUTRO SERVIÇO",cod_resultado:"904600",executado:false,equipe:"ANTONIO ERENILDO",data_execucao:"2026-12-28T10:55:00+00:00",data_competencia:"2026-12-27T17:40:00+00:00",observacao:"",logradouro:"RUA DAS FLORES, 10",bairro:"JD UM"},
    {numero_os:FECHADA,dia:"2026-12-28",tss:CAV,tse:"REPARO DE CAVALETE",resultado:"EXECUTADO",cod_resultado:"100",executado:true,equipe:"ANTONIO ERENILDO",data_execucao:"2026-12-28T11:01:00+00:00",data_competencia:"2026-12-28T10:56:00+00:00",observacao:"trocado o registro",logradouro:"RUA DAS FLORES, 10",bairro:"JD UM"}],
  os_entrada:[{numero_os:FECHADA,tss:VAZ,data_insercao:"2026-12-27",dh_insercao:"2026-12-27T22:15:00"},{numero_os:"2650000001",tss:VAZ,data_insercao:"2026-12-29",dh_insercao:null}],
  em_rua:[{numero_os:FECHADA,dia:"2026-12-28",equipe:"ANTONIO ERENILDO",tss:VAZ},{numero_os:"2650000001",dia:"2026-12-29",equipe:"EQUIPE DOIS",tss:VAZ}],
  vazamento_alerta:[{numero_os:FECHADA,tss:VAZ,acatado_em:"2026-12-28T10:05:00Z",acatado_nome:"VISTORIADOR UM",vistoriado_em:"2026-12-28T10:40:00Z",vistoriado_nome:"VISTORIADOR UM",resultado:"NAO_AGUA",veiculo:null,observacao:"é o cavalete"}],
  os_nota:[{numero_os:FECHADA,tss:VAZ,nota:"VISTORIA: não é água",tags:["MOTO"],autor_nome:"VISTORIADOR UM",criado_em:"2026-12-28T10:41:00Z",atualizado_em:"2026-12-28T10:41:00Z"}],
  pendente_diario_os:[{numero_os:FECHADA,dia:"2026-12-27",tss:VAZ,fora_prazo:false}],
  vistoria_foto:[],
};

async function abrir(b,{quebra=null}={}){
  const ctx=await b.newContext({viewport:{width:1500,height:1000}});
  const page=await ctx.newPage(); const erros=[]; page.on('pageerror',e=>erros.push(e.message)); const est={pedidos:{}};
  await page.addInitScript(([jwt])=>{ try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400})); }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const n=u.pathname.split('/').pop(); const met=route.request().method();
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(met==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    if(n==='perfis') return j([{email:"b@x.com",nome:"Bryan",pode_mapa:true,pode_carteira:true}]);
    if(n==='pendente_meta') return j([{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:ROWS.length}]);
    if(n==='pendente_os') return j(ROWS.map(d=>({dados:d})));
    if(n==='buscar_executados'){ const c=JSON.parse(route.request().postData()||'{}');
      const l=BANCO.execucao.filter(e=>e.numero_os===c.p_os).map(e=>({os:e.numero_os,tss:e.tss,tse:e.tse,dia:e.dia,eq:e.equipe,ex:e.executado,res:e.resultado,end:e.logradouro,bairro:e.bairro}));
      return j({linhas:l,total:l.length,modo:'os',teto:300}); }
    const eq=(u.searchParams.get('numero_os')||'');
    if(BANCO[n]&&eq.startsWith('eq.')){ est.pedidos[n]=(est.pedidos[n]||0)+1;
      if(quebra===n) return j({code:'57014',message:'canceling statement due to statement timeout'},500);
      return j(BANCO[n].filter(r=>r.numero_os===eq.slice(3))); }
    if(u.pathname.includes('/rpc/')) return j(met==='GET'?[]:{});
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000});
  return {page,erros,est};
}
const buscar=async(page,os)=>{ await page.locator('#busca-os').fill(os); await page.locator('#busca-os').press('Enter'); };
const eventos=page=>page.locator('[data-raiox-evento]').evaluateAll(e=>e.map(x=>x.getAttribute('data-raiox-evento')+': '+x.innerText.replace(/\s+/g,' ').trim()));

(async()=>{
  const b=await chromium.launch();

  console.log('\nA) OS fora da carteira: a história inteira, na ordem');
  { const {page,erros,est}=await abrir(b); await buscar(page,FECHADA);
    await page.locator('[data-raiox-resumo]').waitFor({timeout:10000});
    ok(await page.locator(`[data-raiox="${FECHADA}"]`).count()===1,'o raio-x abre em cima do modal, mesmo sem nada aberto na carteira');
    const ev=await eventos(page);
    ok(ev.map(e=>e.split(':')[0]).join()==='pedido,entrada,vistoria,vistoria,nota,plano,naoexec,pedido,executado','a ordem dos eventos: '+ev.map(e=>e.split(':')[0]).join());
    ok(/17:40 Pedido aberto na Sabesp/.test(ev[0]),'o pedido com a hora do GEOCALL, sem mexer no fuso: '+ev[0].slice(0,60));
    ok(/22:15 Entrou na nossa carteira/.test(ev[1])&&/chegou 4 h depois do pedido/.test(ev[1]),'a entrada diz quanto levou para chegar: '+ev[1].slice(0,110));
    ok(/07:40 Vistoria feita: Não é água/.test(ev[3])&&/VISTORIADOR UM/.test(ev[3])&&/é o cavalete/.test(ev[3]),'a vistoria, no relógio de São Paulo, com quem fez: '+ev[3].slice(0,110));
    ok(/Saiu no plano do dia/.test(ev[5])&&/ANTONIO ERENILDO/.test(ev[5])&&!/08:30/.test(ev[5]),'o plano do dia com a equipe — e sem hora inventada: '+ev[5].slice(0,90));
    ok(/10:55 Não executado: TRATA-SE DE OUTRO SERVIÇO/.test(ev[6]),'a baixa sem execução: '+ev[6].slice(0,80));
    ok(/10:56 Novo serviço aberto na mesma OS/.test(ev[7])&&/CAVALETE/.test(ev[7]),'a etapa aberta pela equipe: '+ev[7].slice(0,80));
    ok(/11:01 Executado: REPARO DE CAVALETE/.test(ev[8])&&/trocado o registro/.test(ev[8]),'a execução, com a observação: '+ev[8].slice(0,100));
    const rs=await page.locator('[data-raiox-resumo]').innerText();
    ok(await page.locator('[data-raiox-resumo]').getAttribute('data-situacao')==='fora da carteira'&&/resolvida em menos de 1 dia/.test(rs)&&/1 ida de equipe/.test(rs)&&/2 serviços/.test(rs),'o resumo: '+rs.replace(/\n/g,' · '));
    ok(await page.locator('[data-raiox-dia]').count()===2,'dois dias na linha do tempo');
    ok(await page.locator('[data-raiox-faltou]').count()===0,'nada faltou');
    ok(Object.values(est.pedidos).every(v=>v===1)&&Object.keys(est.pedidos).length>=6,'uma leitura por fonte, todas pela OS: '+JSON.stringify(est.pedidos));
    ok(/JÁ EXECUTADOS/.test(await page.locator('body').innerText()),'a seção "já executados" continua embaixo');
    await page.locator('[data-raiox] >> text=ocultar').click(); await page.waitForTimeout(150);
    ok(await page.locator('[data-raiox-evento]').count()===0,'dá para ocultar');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nB) OS aberta');
  { const {page,erros}=await abrir(b); await buscar(page,"2650000001");
    await page.locator('[data-raiox-resumo]').waitFor({timeout:10000});
    const ev=await eventos(page), u=ev[ev.length-1];
    ok(/^agora: /.test(u)&&/Aberto na carteira: OS Admitida/.test(u)&&/tempo residual/.test(u),'termina no agora, com a situação e o residual: '+u.slice(0,110));
    ok(await page.locator('[data-raiox-resumo]').getAttribute('data-situacao')==='aberta','situação: aberta');
    ok(ev.some(e=>/^plano: /.test(e)&&/EQUIPE DOIS/.test(e)),'o plano do dia desta OS (e não o da outra)');
    ok(!ev.some(e=>/ANTONIO ERENILDO/.test(e)),'nada da outra OS');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nC) uma fonte falha');
  { const {page,erros}=await abrir(b,{quebra:'em_rua'}); await buscar(page,FECHADA);
    await page.locator('[data-raiox-resumo]').waitFor({timeout:15000});
    const ev=await eventos(page);
    ok(ev.length===8&&!ev.some(e=>/^plano/.test(e)),'os outros 8 eventos aparecem, sem o plano');
    const f=await page.locator('[data-raiox-faltou]').innerText();
    ok(/Não consegui ler o plano do dia/.test(f)&&/não quer dizer que não houve/.test(f),'e a tela diz o que faltou: '+f.slice(0,120));
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nD) pedaço do número, duas OS');
  { const {page,erros}=await abrir(b); await buscar(page,"265999");
    await page.waitForSelector('text=Busca por OS',{timeout:8000}); await page.waitForTimeout(500);
    ok(await page.locator('[data-raiox]').count()===0,'com duas OS na busca não há raio-x (é de UMA OS)');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  console.log('\nE) OS que não existe');
  { const {page,erros}=await abrir(b); await buscar(page,"2600000000");
    await page.locator('[data-raiox-resumo]').waitFor({timeout:10000});
    ok(await page.locator('[data-raiox-resumo]').getAttribute('data-situacao')==='sem registro','situação: sem registro');
    ok(/Não achei nada desta OS em lugar nenhum/.test(await page.locator('[data-raiox]').innerText()),'e diz que não achou nada, em vez de uma linha do tempo vazia');
    ok(erros.length===0,'sem erro na página'+(erros.length?': '+erros[0]:''));
    await page.context().close(); }

  await b.close();
  console.log(falhas?`\n❌ FALHOU: ${falhas}`:'\n✅ PASSOU');
  process.exit(falhas?1:0);
})();
