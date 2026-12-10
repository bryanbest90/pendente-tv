const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const SC=__dirname+'/out';
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT='x.'+b64({sub:'u-bryan',exp:Math.floor(Date.now()/1000)+86400})+'.y';
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const haMin=m=>br(new Date(Date.now()-m*60000));

function carteira(){
  const rows=[];
  const mk=(os,tss,fam,pde,compMin,resid)=>({ "Número OS":os,"TSS":tss,"Família":fam,"PDE":pde,"ATC":"923","SF":"259",
    "Endereço":" RUA TESTE","Número":String(100+rows.length),"Complemento":"","Bairro":"CENTRO","Município":"SAO PAULO",
    "Data de Competência":haMin(compMin),"Tempo Residual":resid,"Status da OS":"Liberada","Status da Operação":"x"});
  // prazo 1 dia => estoura com 2880 min. A 1a esta a 1 minuto de estourar.
  rows.push(mk("1001","VAZAMENTO DE AGUA NO PASSEIO","VAZAMENTO DE ÁGUA","0431080402",2880,"9h,0m"));
  rows.push(mk("1002","VAZAMENTO DE AGUA NO PASSEIO","VAZAMENTO DE ÁGUA","0000000002",100,"9h,0m"));
  rows.push(mk("1003","VAZAMENTO DE AGUA NO PASSEIO","VAZAMENTO DE ÁGUA","",5000,"9h,0m"));          // sem PDE, fora
  rows.push(mk("1004","VAZAMENTO DE AGUA NO PASSEIO","VAZAMENTO DE ÁGUA","0000000004",300,"9h,0m")); // PDE so com a propria OS
  for(let i=0;i<8;i++) rows.push(mk(String(2000+i),"DESOBSTRUIR RAMAL DE ESGOTO","DESOBSTRUÇÃO","09"+i,200+i,"1d,0h,0m"));
  return rows;
}
const HIST={
  "0431080402":[
    {os:"900",dia:"2026-11-25",tss:"VAZAMENTO DE AGUA NO PASSEIO",tse:"REPARO DE RAMAL",fam:"VAZAMENTO DE ÁGUA",eq:"EQUIPE 12",ex:true,res:"REPARO DE RAMAL"},
    {os:"1001",dia:"2026-12-07",tss:"VAZAMENTO DE AGUA NO PASSEIO",tse:null,fam:"VAZAMENTO DE ÁGUA",eq:"EQUIPE 3",ex:false,res:"FIM DO DIA"},
    {os:"850",dia:"2026-09-01",tss:"REPOR ASFALTO",tse:null,fam:"REPOSIÇÃO",eq:"EQUIPE 7",ex:false,res:"IMOVEL FECHADO"},
    {os:"850",dia:"2026-08-30",tss:"VAZAMENTO DE AGUA NO PASSEIO",tse:"TROCA DE RAMAL",fam:"VAZAMENTO DE ÁGUA",eq:"EQUIPE 7",ex:true,res:"TROCA DE RAMAL"}],
  "0000000004":[{os:"1004",dia:"2026-12-06",tss:"X",tse:null,fam:"V",eq:"E",ex:false,res:"FIM DO DIA"}],
};
const REGUA=[{cod_tss:1,tss:"VAZAMENTO DE AGUA NO PASSEIO",tss_busca:"VAZAMENTO DE AGUA NO PASSEIO",indicador:"ISAPa",prazo:1,tipo_prazo:"DC"}];
const PERFIL={email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,pode_cadastro:true,pode_idg:true,pode_analise:true,
  analise_admin:true,pode_convias:true,admin:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true};

async function abrir(browser,{admin=true,total=null,idadeMin=10,rpcFalha=false,perfil=null,convias=null,demora=null,execBusca=null}={}){
  const rows=carteira();
  const ctx=await browser.newContext({viewport:{width:1500,height:950}});
  const page=await ctx.newPage();
  const erros=[],rpc=[]; const cv={n:0};
  page.on('pageerror',e=>erros.push('PAGEERROR '+e.message));
  await page.addInitScript(([jwt])=>{
    try{ sessionStorage.setItem('sabesp-auth-v1',JSON.stringify({access_token:jwt,refresh_token:'r',expires_at:Math.floor(Date.now()/1000)+86400,user:{id:'u-bryan'}})); }catch{}
  },[JWT]);
  await page.route(u=>/supabase\.co/.test(u.href),async route=>{
    const u=new URL(route.request().url()); const pth=u.pathname;
    const j=(o,st=200)=>route.fulfill({status:st,contentType:'application/json',headers:{'content-range':'0-0/0','access-control-allow-origin':'*','access-control-expose-headers':'content-range'},body:JSON.stringify(o)});
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
    // demora: {sufixo: quantas vezes falha antes de responder}; conta os pedidos em cv.dem
    if(demora) for(const suf of Object.keys(demora)) if(pth.endsWith(suf)){
      cv.dem=cv.dem||{}; cv.dem[suf]=(cv.dem[suf]||0)+1; cv.met=cv.met||{}; cv.met[suf]=route.request().method();
      if(cv.dem[suf]<=demora[suf]) return j({code:'57014',message:'canceling statement due to statement timeout'},500);
    }
    if(pth.endsWith('/perfis')) return j([perfil?{email:"x@x.com",nome:"Outro",...perfil}:{...PERFIL,admin}]);
    if(pth.endsWith('/v_convias_caso')){ cv.n++; const r=convias?convias(cv.n):{status:200,body:[]}; return j(r.body,r.status); }
    if(pth.endsWith('/convias_varredura')) return j([{quando:new Date().toISOString(),carteira_em:new Date().toISOString(),olhadas:64,enfileiradas:0,resumo:{}}]);
    if(pth.endsWith('/pendente_meta')) return j([{id:1,updated_at:new Date(Date.now()-idadeMin*60000).toISOString(),total_rows:total??rows.length}]);
    if(pth.endsWith('/pendente_os')) return j(rows.map(d=>({dados:d})));
    if(pth.endsWith('/isap_tss')) return j(REGUA);
    if(pth.endsWith('/rpc/buscar_executados')){
      const body=JSON.parse(route.request().postData()||'{}'); cv.ex=cv.ex||[]; cv.ex.push(body);
      const r=execBusca?execBusca(cv.ex.length,body):{status:200,body:{linhas:[],total:0,modo:'os',teto:300}};
      return j(r.body,r.status);
    }
    if(pth.endsWith('/rpc/historico_do_ponto')){
      const body=JSON.parse(route.request().postData()||'{}'); rpc.push(body.p_pdes||[]);
      if(rpcFalha) return j({message:'boom'},500);
      const out={}; for(const p of body.p_pdes||[]) if(HIST[p]) out[p]=HIST[p]; return j(out);
    }
    if(pth.includes('/rpc/')) return j(null);
    return j([]);
  });
  await page.goto('http://localhost:4173/');
  return {page,ctx,erros,rpc,rows,cv};
}
module.exports={abrir,SC};
if(require.main===module)(async()=>{
  const b=await chromium.launch();
  const {page,erros}=await abrir(b);
  await page.waitForTimeout(6000);
  await page.screenshot({path:SC+'/e2e_1.png'});
  console.log('erros:',JSON.stringify(erros));
  console.log((await page.innerText('body')).slice(0,900));
  await b.close();
})();
