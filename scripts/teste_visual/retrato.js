const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { abrir } = require('./e2e.js');
(async()=>{ const rot=process.argv[2]; const novo=process.argv.includes('--novo'); const claro=process.argv.includes('--claro');
  const b=await chromium.launch(); const {page,erros}=await abrir(b, novo?{perfil:{email:"b@x.com",nome:"Bryan",pode_producao:true,pode_importar:true,pode_cadastro:true,pode_idg:true,pode_analise:true,analise_admin:true,pode_convias:true,admin:true,pode_carteira:true,pode_etiquetas:true,pode_mapa:true,visual_novo:true}}:{});
  // o visual novo é o padrão; o de sempre se pede com pt-visual=antigo (é o que o ?visual=antigo grava)
  await page.addInitScript(([n,c])=>{try{ if(!n) localStorage.setItem('pt-visual','antigo'); if(c) localStorage.setItem('pt-tema','claro'); }catch{}},[novo,claro]);
  await page.reload();
  await page.setViewportSize({width:1300,height:820}); await page.waitForSelector('text=FORA DO PRAZO',{timeout:20000}); await page.waitForTimeout(1200);
  await page.evaluate(()=>{ const st=document.createElement('style'); st.textContent='*{animation:none!important;transition:none!important;caret-color:transparent!important}'; document.head.appendChild(st); });
  const tira=async n=>{ await page.waitForTimeout(500); await page.screenshot({path:'./out/vis_'+rot+'_'+n+'.png'}); };
  await tira('pendente');
  for(const t of ['Carteira','Mapa','Produção','IDG','Cadastro']){ await page.locator('button',{hasText:new RegExp('^'+t+'$')}).first().click(); await page.waitForTimeout(1500); await tira(t.normalize('NFD').replace(/[^A-Za-z]/g,'')); }
  console.log(rot,'erros de pagina:',JSON.stringify(erros)); await b.close(); })();
