// AS ABAS NÃO PEDEM PÁGINA POR PÁGINA, EM FILA (02/01/2027, medido no banco de verdade).
// Cada pedido ao banco leva ~190 ms do computador dele; em fila, sete páginas são 2,5 a 3,8 s:
//   Produção 3,4–4,6 s (7 páginas da foto, uma depois da outra) · Cadastro 1,6 s (5 páginas)
//   Itinerário 2,5 s (4 lotes de ruas) · Etiquetas 2,4 s (lotes de OS) · e, em TODA abertura do
//   site, ~28 pedidos seguidos de observação, um por vistoria concluída (5,6 s de pedidos).
//   npx vite build && npx vite preview --port 4173 &
//   cp scripts/teste_visual/teste_abas_juntas.js /tmp/aj.cjs && node /tmp/aj.cjs   (da raiz)
//  V) acerto das notas de vistoria: UM pedido para todas as vistorias, e nenhuma nota regravada.
//  P) Produção: as páginas da foto da carteira saem juntas; o total é pedido uma vez.
//  C) Cadastro: as páginas da lista de ruas saem juntas; sem a tabela pronta, cai na view (como antes).
//  I) Itinerário: os lotes de ruas saem juntos.
//  E) Etiquetas: os lotes de OS saem juntos, e o resultado é o mesmo (todas as OS perguntadas, uma vez).
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
let falhas=0; const ok=(c,m,v)=>{ console.log((c?'  ok  ':'  FALHOU  ')+m+(c||v===undefined?'':'  -> '+JSON.stringify(v))); if(!c) falhas++; };
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-1',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const iso=d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);
const h=n=>new Date(Date.now()+n*3600e3).toISOString();
const FAMS=["VAZAMENTO DE ÁGUA","REPOSIÇÃO","DESOBSTRUÇÃO","CAVALETE","HIDRÔMETRO","LIGAÇÃO DE ÁGUA"];
const TODAS={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_itinerario:true,pode_importar:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true,pode_cadastro:true,pode_vistoria:true,admin:true};
const TSS_VAZ="VAZAMENTO DE ÁGUA NO PASSEIO";

function dados(){
  // 300 serviços, cada um numa RUA diferente: as ruas passam de três lotes de 80
  const rows=[]; let os=5000;
  for(let i=0;i<300;i++){ const fam=FAMS[i%FAMS.length];
    rows.push({"Número OS":String(os++),"TSS":fam==="VAZAMENTO DE ÁGUA"?TSS_VAZ:"SERVICO DE "+fam,"Família":fam,"PDE":"04"+os,"ATC":"923","SF":"259",
      "Endereço":"RUA TESTE NUMERO "+i,"Número":String(i),"Bairro":"CENTRO","Município":"SAO PAULO","Data de Competência":br(new Date(Date.now()-3*864e5)),
      "Tempo Residual":(i%4===0?"-":"")+"1d,2h,3m","Status da OS":"Liberada"}); }
  const hist=[]; for(let d=100;d>=1;d--){ const dia=iso(new Date(Date.now()-d*864e5));
    for(const u of ["Geral","Interlagos","Grajaú","Embu-Guaçu"]) for(const f of FAMS) hist.push({dia,unidade:u,familia:f,no_prazo:30,fora_prazo:5,total:35}); }
  // 250 OS com etiqueta: três lotes de 120 na aba Etiquetas
  const notas=rows.slice(0,250).map((r,i)=>({numero_os:r["Número OS"],tss:r["TSS"],nota:"obs "+i,tags:["CAMINHÃO"],atualizado_em:h(-i/60)}));
  // seis vistorias concluídas de serviços que estão na carteira, todas JÁ com a linha VISTORIA na nota
  const vaz=rows.filter(r=>r["TSS"]===TSS_VAZ).slice(0,6).map((r,i)=>({id:i+1,numero_os:r["Número OS"],tss:"VAZAMENTO DE AGUA NO PASSEIO",ato:"32",
    endereco:r["Endereço"],numero:"1",bairro:"CENTRO",municipio:"SAO PAULO",detectado_em:h(-5),competencia_em:h(-5),prazo_em:h(20),
    acatado_em:h(-3),acatado_por:"u-9",acatado_nome:"VISTORIADOR",vistoriado_em:h(-1),vistoriado_por:"u-9",vistoriado_nome:"VISTORIADOR",
    resultado:"AGUA",veiculo:"CAMINHÃO",observacao:"vazando",fechado_em:null}));
  for(const v of vaz){ const n=notas.find(x=>x.numero_os===v.numero_os); n.nota="VISTORIA 01/01 10:00 (VISTORIADOR): É ÁGUA — CAMINHÃO. VAZANDO."; }
  const ruas=[]; for(let i=0;i<2500;i++) ruas.push({id:i+1,rua:"RUA "+String(i).padStart(5,"0"),rua_busca:"RUA "+i,rua_geocall:null,rua_geocall_busca:null,ligacoes:10,menor_numero:1,maior_numero:99});
  return {rows,hist,notas,vaz,ruas};
}

async function abrir(b,{perfil=TODAS,demora=150,semRuaPronta=false}={}){
  const D=dados();
  const ctx=await b.newContext({viewport:{width:1500,height:950}}); const page=await ctx.newPage();
  const est={log:[],erros:[],t0:0,D,gravou:[]}; page.on('pageerror',e=>est.erros.push(e.message));
  await page.addInitScript(([jwt])=>{ try{
    sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400}));
  }catch{} },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const rq=route.request(); const u=new URL(rq.url()); const pth=u.pathname.replace('/rest/v1/','');
    if(rq.method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    const hd=rq.headers(); const fx=/(\d+)-(\d+)/.exec(hd['range']||''); const de=fx?+fx[1]:0, ate=fx?+fx[2]:999;
    const q=Object.fromEntries(u.searchParams);
    const e={p:pth,de,q,m:rq.method(),ini:Date.now()-est.t0,total:/count=exact/.test(hd['prefer']||'')}; est.log.push(e);
    if(rq.method()!=='GET'&&!pth.startsWith('rpc/')) est.gravou.push({p:pth,m:rq.method()});
    let corpo=[],tot=null,status=200;
    const pag=a=>{ tot=a.length; return a.slice(de,ate+1); };
    const osDoFiltro=()=>{ const m=/^in\.\((.*)\)$/.exec(q.numero_os||''); return m?m[1].split(',').map(s=>s.replace(/"/g,'')):null; };
    if(pth==='perfis') corpo=[{id:'u-1',...perfil}];
    else if(pth==='pendente_meta') corpo=[{id:1,updated_at:new Date(Date.now()-10*60000).toISOString(),total_rows:D.rows.length}];
    else if(pth==='pendente_os') corpo=pag(D.rows.map(d=>({dados:d})));
    else if(pth==='pendente_historico'||pth==='v_carteira_foto') corpo=pag(D.hist);
    else if(pth==='os_nota'){ const ns=osDoFiltro(); e.os=ns; corpo=pag(ns?D.notas.filter(n=>ns.includes(n.numero_os)):D.notas); }
    else if(pth==='vazamento_alerta') corpo=D.vaz;
    else if(pth==='ligacao_rua'){ if(semRuaPronta){ status=404; corpo={code:'PGRST205',message:'no table'}; } else corpo=pag(D.ruas); }
    else if(pth==='v_ligacao_rua') corpo=pag(D.ruas);
    else if(pth==='coord_rua'||pth==='coord_manual'){ const m=/^in\.\((.*)\)$/.exec(q.rua||''); e.ruas=m?m[1].split('","').length:0; corpo=[]; }
    else if(pth==='execucao'||pth==='os_desfecho'||pth==='pendente_diario_os'){ const ns=osDoFiltro(); e.os=ns; corpo=[]; }
    else if(pth.startsWith('rpc/')) corpo=null;
    await new Promise(r=>setTimeout(r,demora));
    e.fim=Date.now()-est.t0;
    const cr=`${de}-${de+Math.max(0,(Array.isArray(corpo)?corpo.length:1)-1)}/${e.total&&tot!==null?tot:'*'}`;
    return route.fulfill({status,contentType:'application/json',headers:{'content-range':cr,'access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(corpo)});
  });
  est.t0=Date.now();
  await page.goto('http://localhost:4173/');
  await page.waitForFunction(()=>!!document.querySelector('table')&&/fora do prazo/i.test(document.body.innerText),null,{timeout:20000});
  return {page,ctx,est};
}
const quieto=async(page,est,ms=900)=>{ for(;;){ const n=est.log.length; await page.waitForTimeout(ms); if(est.log.length===n&&!est.log.some(e=>e.fim===undefined)) return; } };
const juntos=(a,b)=>!!a&&!!b&&a.ini<b.fim&&b.ini<a.fim;
const aba=async(page,est,nome)=>{ await quieto(page,est); const i=est.log.length; await page.locator('button',{hasText:new RegExp('^\\s*\\S*\\s*'+nome+'\\s*$')}).first().click(); await quieto(page,est); return est.log.slice(i); };

(async()=>{
  const b=await chromium.launch();

  console.log('V) o acerto das notas de vistoria na abertura');
  { const {page,est,ctx}=await abrir(b);
    await quieto(page,est,1500);
    const porOS=est.log.filter(e=>e.p==='os_nota'&&e.os);
    ok(est.D.vaz.length===6,'há seis vistorias concluídas de serviços da carteira',est.D.vaz.length);
    ok(porOS.length===1,'as observações delas são lidas num pedido só',porOS.map(e=>e.os.length));
    ok(porOS[0]&&porOS[0].os.length===6&&est.D.vaz.every(v=>porOS[0].os.includes(v.numero_os)),'e esse pedido pergunta pelas seis',porOS[0]&&porOS[0].os);
    ok(!est.gravou.length,'nota que já tem a linha VISTORIA não é regravada',est.gravou);
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('P) Produção: a foto da carteira');
  { const {page,est,ctx}=await abrir(b);
    const log=await aba(page,est,'Produção');
    const f=log.filter(e=>e.p==='v_carteira_foto');
    ok(f.length===3,'a foto veio em três páginas',f.map(e=>e.de));
    ok(juntos(f[1],f[2]),'a segunda e a terceira saíram juntas',f.map(e=>[e.ini,e.fim]));
    ok(f.filter(e=>e.total).length===1&&f[0]&&f[0].total,'o total é pedido uma vez só, na primeira',f.map(e=>e.total));
    ok(await page.locator('svg.recharts-surface').count()>=1,'e o gráfico da aba foi desenhado');
    const s1=log.filter(e=>e.p==='rpc/producao_dia_serie')[0];
    ok(!!s1&&s1.ini<Math.max(...f.map(e=>e.fim)),'a série do gráfico é pedida assim que a PRIMEIRA página da foto chega, sem esperar as outras',{serie:s1&&s1.ini,foto:f.map(e=>e.fim)});
    // SEGUNDA VEZ neste navegador: o site lembra quantas linhas a foto tinha e não pede o total
    // (medido no banco de verdade: contar o total da view custava 1 s a mais na primeira página).
    await aba(page,est,'Pendente'); const log2=await aba(page,est,'Produção');
    const f2=log2.filter(e=>e.p==='v_carteira_foto'), s2=log2.filter(e=>e.p==='rpc/producao_dia_serie')[0];
    ok(f2.length===3&&f2.every(e=>!e.total),'na segunda vez a foto vem sem pedir o total',f2.map(e=>e.total));
    ok(juntos(f2[0],f2[1])&&juntos(f2[1],f2[2]),'e as três páginas saem juntas, a primeira inclusive',f2.map(e=>[e.ini,e.fim]));
    ok(!!s2&&s2.ini<Math.max(...f2.map(e=>e.fim))+30,'com a série saindo logo atrás da primeira página',{serie:s2&&s2.ini,foto:f2.map(e=>e.fim)});
    ok(log2.filter(e=>e.p==='rpc/producao_dia_serie').length===1,'e a série é pedida UMA vez',log2.filter(e=>e.p==='rpc/producao_dia_serie').length);
    ok(await page.locator('svg.recharts-surface').count()>=1,'o gráfico é desenhado de novo');
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('C) Cadastro: a lista de ruas');
  { const {page,est,ctx}=await abrir(b);
    const log=await aba(page,est,'Cadastro');
    const r=log.filter(e=>e.p==='ligacao_rua');
    ok(r.length===3,'a lista veio em três páginas',r.map(e=>e.de));
    ok(juntos(r[1],r[2]),'a segunda e a terceira saíram juntas',r.map(e=>[e.ini,e.fim]));
    ok(/2\.500 ruas no cadastro/.test(await page.innerText('body')),'e a aba conta as 2.500 ruas');
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }
  { const {page,est,ctx}=await abrir(b,{semRuaPronta:true});
    const log=await aba(page,est,'Cadastro');
    ok(log.filter(e=>e.p==='v_ligacao_rua').length===3,'sem a tabela pronta, a lista vem da view (o desfazer de sempre)',log.filter(e=>/ligacao_rua/.test(e.p)).map(e=>e.p+':'+e.de));
    ok(/2\.500 ruas no cadastro/.test(await page.innerText('body')),'com as mesmas 2.500 ruas');
    await ctx.close(); }

  console.log('I) Itinerário: as ruas da carteira');
  { const {page,est,ctx}=await abrir(b);
    const log=await aba(page,est,'Itinerário');
    const c=log.filter(e=>e.p==='coord_rua');
    ok(c.length===4,'300 ruas em quatro lotes de 80',c.map(e=>e.ruas));
    ok(c.reduce((s,e)=>s+e.ruas,0)===300,'todas as 300 ruas são perguntadas, uma vez cada',c.map(e=>e.ruas));
    ok(juntos(c[0],c[1])&&juntos(c[1],c[2]),'os lotes saem juntos, não um depois do outro',c.map(e=>[e.ini,e.fim]));
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  console.log('E) Etiquetas: as OS etiquetadas');
  { const {page,est,ctx}=await abrir(b);
    const log=await aba(page,est,'Etiquetas');
    const x=log.filter(e=>e.p==='execucao'&&e.os);
    ok(x.length===3,'250 OS em três lotes de 120',x.map(e=>e.os.length));
    const todas=x.flatMap(e=>e.os);
    ok(todas.length===250&&new Set(todas).size===250,'as 250 são perguntadas, uma vez cada',todas.length);
    ok(juntos(x[0],x[1])&&juntos(x[1],x[2]),'os lotes saem juntos',x.map(e=>[e.ini,e.fim]));
    ok(!est.erros.length,'sem erro de página',est.erros);
    await ctx.close(); }

  await b.close();
  console.log(falhas?('\nFALHOU: '+falhas+' verificação(ões)'):'\nPASSOU');
  process.exit(falhas?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
