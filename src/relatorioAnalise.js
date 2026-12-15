/* ══════════════════════════════════════════════════════════
   RELATÓRIO DA ANÁLISE DE FOTOS — o ranking das equipes

   "quando um pedido está julgado, as fotos que eu selecionar conforme
    e não conforme devem gerar um relatório em pdf e com planilha
    também mostrando qual equipe acertou e errou, como um ranking e
    também mostrando cada erro e acerto"          (Bryan, 15/12/2026)

   TRÊS PEÇAS, E SÓ A PRIMEIRA FAZ CONTA:
     montarRelatorioAnalise  — fotos + vereditos -> ranking, serviços
     htmlRelatorioAnalise    — o documento que vira PDF
     gerarPlanilhaAnalise    — o Excel
   O PDF e a planilha recebem o MESMO resultado da primeira; nenhum
   dos dois recalcula nada, senão seriam dois rankings para defender.
   A conta roda sozinha: node scripts/teste_relatorio_analise.mjs

   SÓ ENTRAM "CONFORME" E "NÃO CONFORME" — é o pedido dele. "Não
   serve" e "não dá para julgar" ficam de fora e o relatório diz
   quantas eram, para ninguém estranhar a diferença para o total de
   fotos do pedido.

   A UNIDADE DO RANKING É O SERVIÇO, NÃO A FOTO. Serviço aqui é a
   etapa de uma OS feita por uma equipe (OS + etapa + equipe +
   superfície). Contando foto, a equipe que tira oito fotos do mesmo
   remendo ruim levaria oito erros, e a que tira uma levaria um. E o
   veredito dele já é do serviço: medido nas 1.105 fotos que julgou,
   87 de 99 etapas têm o mesmo veredito em todas as fotos.

   UMA FOTO NÃO CONFORME REPROVA O SERVIÇO — é a regra dele de
   23/11/2026 ("uma foto ruim condena as outras do mesmo serviço").
   O detalhe mostra cada foto com o veredito dela, então nada some.

   O ERRO FICA COM A EQUIPE DA ETAPA EM QUE A FOTO FOI MARCADA. Isso
   tem um custo conhecido: ele reprova o asfalto final quando a
   equipe do serviço principal não cortou com a serra ("como o
   serviço principal não foi cortado... não tem como o asfalto ter
   ficado conforme"), e nesse caso o erro cai na equipe do asfalto.
   O dado não diz de quem é a culpa; a observação dele diz, e por
   isso ela vai inteira no relatório.

   DE QUEM É O VEREDITO: de quem gera o relatório. A foto que só
   outra pessoa julgou entra com o veredito dela e sai marcada — sem
   isso o pedido que o Yuri julgou sairia vazio para o Bryan.

   O exceljs entra por import() dinâmico, só quando alguém clica.
   ══════════════════════════════════════════════════════════ */

import {TINTA, AZUL, VERDE, VERMELHO, montarCabecalho, vestirCorpo} from "./planilhaEstilo.js";

const texto = (v) => String(v ?? "").trim();
export const ROTULO_VEREDITO = {CONFORME:"Conforme", NAO_CONFORME:"Não conforme"};
const SEM_EQUIPE = "(sem equipe)";

/* O veredito que vale para uma foto: o meu; não havendo, o mais
   recente de outra pessoa. */
export function vereditoQueVale(lista, uid){
  if(!lista || !lista.length) return null;
  const meu = uid ? lista.find(v=>v.julgado_por===uid) : null;
  if(meu) return {...meu, deOutro:false};
  const outro = [...lista].sort((a,b)=>String(b.julgado_em||"").localeCompare(String(a.julgado_em||"")))[0];
  return {...outro, deOutro:true};
}

const pct = (a,b) => b ? a/b : 0;

export function montarRelatorioAnalise({pedido, fotos, vereditos, uid}){
  const porFoto = new Map();
  for(const v of vereditos||[]){
    if(!porFoto.has(v.foto_id)) porFoto.set(v.foto_id, []);
    porFoto.get(v.foto_id).push(v);
  }

  const fora = {NAO_SERVE:0, NAO_DA_PARA_JULGAR:0, semVeredito:0};
  const servicos = new Map();
  let deOutraPessoa = 0;

  for(const f of fotos||[]){
    const v = vereditoQueVale(porFoto.get(f.id), uid);
    if(!v){ fora.semVeredito++; continue; }
    if(v.veredito!=="CONFORME" && v.veredito!=="NAO_CONFORME"){
      if(v.veredito in fora) fora[v.veredito]++;
      continue;
    }
    if(v.deOutro) deOutraPessoa++;
    const equipe = texto(f.equipe) || SEM_EQUIPE;
    const etapa = texto(f.tse) || "(sem etapa)";
    const sup = v.superficie==="CALCADA" ? "CALCADA" : "LEITO";
    const chave = [equipe, f.numero_os, etapa, sup].join("\u0001");
    let s = servicos.get(chave);
    if(!s){
      s = {equipe, numero_os:texto(f.numero_os), etapa, tss:texto(f.tss), superficie:sup,
           data_execucao:f.data_execucao||null, pisoEspecial:false, fotos:[]};
      servicos.set(chave, s);
    }
    if(!s.data_execucao && f.data_execucao) s.data_execucao = f.data_execucao;
    if(v.piso_especial) s.pisoEspecial = true;
    s.fotos.push({id:f.id, arquivo:f.arquivo, tirada_em:f.tirada_em||null, origem:f.origem||"geocall",
      caminho:f.caminho||null, caminho_min:f.caminho_min||null,
      veredito:v.veredito, observacao:texto(v.observacao), deOutro:!!v.deOutro});
  }

  const lista = [...servicos.values()];
  for(const s of lista){
    s.fotos.sort((a,b)=>String(a.tirada_em||"").localeCompare(String(b.tirada_em||""))
      || String(a.arquivo||"").localeCompare(String(b.arquivo||"")));
    s.fotosC  = s.fotos.filter(f=>f.veredito==="CONFORME").length;
    s.fotosNC = s.fotos.length - s.fotosC;
    s.veredito = s.fotosNC>0 ? "NAO_CONFORME" : "CONFORME";
    s.observacoes = [...new Set(s.fotos.map(f=>f.observacao).filter(Boolean))];
  }

  const equipes = new Map();
  for(const s of lista){
    let e = equipes.get(s.equipe);
    if(!e){ e = {equipe:s.equipe, servicos:0, conformes:0, naoConformes:0, fotosC:0, fotosNC:0, lista:[]}; equipes.set(s.equipe, e); }
    e.servicos++; s.veredito==="CONFORME" ? e.conformes++ : e.naoConformes++;
    e.fotosC += s.fotosC; e.fotosNC += s.fotosNC; e.lista.push(s);
  }
  /* DO MELHOR PARA O PIOR: maior % de serviços conformes; empatando,
     quem foi avaliado em mais serviços vem antes (4 de 4 pesa mais
     que 1 de 1); depois o nome, para a ordem não mudar sozinha. */
  const ranking = [...equipes.values()].map(e=>({...e, pct:pct(e.conformes, e.servicos)}))
    .sort((a,b)=> b.pct-a.pct || b.servicos-a.servicos
      || (a.equipe===SEM_EQUIPE)-(b.equipe===SEM_EQUIPE) || a.equipe.localeCompare(b.equipe));
  ranking.forEach((e,i)=>{
    e.pos = i+1;
    // dentro da equipe: os erros primeiro, que é o que pede conversa
    e.lista.sort((a,b)=> (a.veredito==="CONFORME")-(b.veredito==="CONFORME")
      || a.numero_os.localeCompare(b.numero_os) || a.etapa.localeCompare(b.etapa));
  });

  const conformes = lista.filter(s=>s.veredito==="CONFORME").length;
  const fotosC = lista.reduce((n,s)=>n+s.fotosC,0), fotosNC = lista.reduce((n,s)=>n+s.fotosNC,0);
  return {
    pedido:{id:pedido?.id??null, dia:pedido?.dia||null, equipes:pedido?.equipes||[]},
    totais:{fotosDoPedido:(fotos||[]).length, fotos:fotosC+fotosNC, fotosC, fotosNC,
      servicos:lista.length, conformes, naoConformes:lista.length-conformes,
      pct:pct(conformes, lista.length), fora, deOutraPessoa},
    ranking,
  };
}

/* Os caminhos que o PDF precisa assinar: a miniatura quando existe.
   A original tem 97 KB por foto e a miniatura 13 — num pedido de 150
   fotos avaliadas são 15 MB contra 2, e o tráfego do plano do
   Supabase é contado. Impressa a 4 por linha a miniatura de 320 px
   dá ~180 pontos por polegada, que basta para papel. */
export const caminhoDaFoto = (f) => f.caminho_min || f.caminho || null;
export function caminhosDoRelatorio(rel){
  const s = new Set();
  for(const e of rel.ranking) for(const sv of e.lista) for(const f of sv.fotos){
    const c = caminhoDaFoto(f); if(c) s.add(c);
  }
  return [...s];
}

/* ── datas e textos ───────────────────────────────────── */
const dataBR = (iso) => { const m = String(iso||"").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const pctTxt = (x) => Math.round(x*100) + "%";
const E = (t) => String(t ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const nomeServico = (s) => s.etapa + (s.superficie==="CALCADA" ? " · calçada" : "") + (s.pisoEspecial ? " · piso especial" : "");
const plural = (n, um, varios) => n + " " + (n===1 ? um : varios);

function linhaDoQueFicouFora(t){
  const p = [];
  if(t.fora.NAO_SERVE) p.push(plural(t.fora.NAO_SERVE, "marcada como “não serve”", "marcadas como “não serve”"));
  if(t.fora.NAO_DA_PARA_JULGAR) p.push(plural(t.fora.NAO_DA_PARA_JULGAR, "como “não dá para julgar”", "como “não dá para julgar”"));
  if(t.fora.semVeredito) p.push(plural(t.fora.semVeredito, "ainda sem julgamento", "ainda sem julgamento"));
  if(!p.length) return "";
  return `O pedido tem ${plural(t.fotosDoPedido, "foto", "fotos")}. Ficaram fora deste relatório: ${p.join(", ")}.`;
}

/* ── O PDF ────────────────────────────────────────────────
   Mesmo caminho do relatório do CONVIAS: um documento numa aba nova
   e a impressão do navegador, onde se escolhe "Salvar como PDF".

   CADA EQUIPE COMEÇA NUMA PÁGINA, para dar para imprimir ou mandar
   só as folhas de uma. O ✓ e o ✗ vão escritos, além da cor: a folha
   costuma ser impressa em preto e branco. */
export function htmlRelatorioAnalise(rel, {urls={}, quem="", logo="", agora=new Date(), imprimir=true}={}){
  const t = rel.totais;
  const selo = (v) => v==="CONFORME"
    ? `<span class="selo ok">✓ CONFORME</span>` : `<span class="selo nao">✗ NÃO CONFORME</span>`;

  const linhasRanking = rel.ranking.map(e=>`
    <tr>
      <td class="c pos">${e.pos}º</td>
      <td>${E(e.equipe)}</td>
      <td class="c num">${e.servicos}</td>
      <td class="c num ok">${e.conformes}</td>
      <td class="c num nao">${e.naoConformes}</td>
      <td class="barra"><div class="trilho"><div class="cheio" style="width:${Math.round(e.pct*100)}%"></div></div><b>${pctTxt(e.pct)}</b></td>
      <td class="c dim fts">${e.fotosC} / ${e.fotosNC}</td>
    </tr>`).join("");

  /* A MESMA OBSERVAÇÃO EM TODAS AS FOTOS DO SERVIÇO VAI UMA VEZ, em
     cima. Ele costuma repetir a frase em cada foto ("utilizou serra
     clipper" cinco vezes), e cinco legendas iguais só gastam papel. */
  const obsUnica = (s) => s.fotos.length>1 && s.observacoes.length===1 ? s.observacoes[0] : "";
  const foto = (f, semLegenda) => {
    const u = urls[caminhoDaFoto(f)];
    const ok = f.veredito==="CONFORME";
    return `<figure class="foto ${ok?"ok":"nao"}">
      <div class="tarja">${ok?"✓ conforme":"✗ não conforme"}<span>${E((f.tirada_em||"").slice(0,5))}${f.origem==="google_fotos"?" · Google Fotos":""}${f.deOutro?" · outro julgou":""}</span></div>
      ${u ? `<img src="${E(u)}" alt="">` : `<div class="semimg">sem imagem</div>`}
      ${f.observacao && !semLegenda ? `<figcaption>${E(f.observacao)}</figcaption>` : ""}
    </figure>`;
  };

  const servico = (s) => `
    <section class="servico${s.fotos.length<=4?" junto":""}">
      <div class="cab">
        ${selo(s.veredito)}
        <b>OS ${E(s.numero_os)}</b> · ${E(nomeServico(s))}${s.data_execucao?` · ${dataBR(s.data_execucao)}`:""}
        ${s.tss?`<div class="tss">${E(s.tss)}</div>`:""}
        ${obsUnica(s)?`<div class="obs">${E(obsUnica(s))}</div>`:""}
      </div>
      <div class="grade">${s.fotos.map(f=>foto(f, !!obsUnica(s))).join("")}</div>
    </section>`;

  const equipe = (e) => `
    <div class="equipe">
      <div class="faixa">
        <span class="lugar">${e.pos}º</span>
        <span class="nome">${E(e.equipe)}</span>
        <span class="placar">${e.conformes} de ${plural(e.servicos,"serviço conforme","serviços conformes")} · ${pctTxt(e.pct)}</span>
      </div>
      ${e.lista.map(servico).join("")}
    </div>`;

  const outro = t.deOutraPessoa ? ` ${plural(t.deOutraPessoa,"foto entrou","fotos entraram")} com o julgamento de outra pessoa.` : "";

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Análise das reposições — ${E(dataBR(rel.pedido.dia)||"pedido "+rel.pedido.id)}</title>
<style>
  @page { size: A4; margin: 11mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin:0; font:10pt/1.35 Calibri,Carlito,"Segoe UI",Arial,sans-serif; color:#111; }
  .topo { display:flex; align-items:center; gap:14px; border-bottom:2px solid #0f172a; padding-bottom:8px; }
  .topo h1 { margin:0; font-size:18pt; line-height:1.1; }
  .topo .sub { font-size:10pt; color:#444; margin-top:3px; }
  .topo img { max-height:17mm; max-width:42mm; margin-left:auto; }
  .numeros { display:flex; gap:8px; margin:10px 0 6px; }
  .numeros div { flex:1; border:1px solid #cbd5e1; border-radius:6px; padding:6px 9px; }
  .numeros b { display:block; font-size:17pt; line-height:1.1; }
  .numeros span { font-size:8.5pt; color:#555; }
  .ok { color:#15803d; } .nao { color:#b91c1c; } .dim { color:#555; }
  p.regra { font-size:9pt; color:#444; margin:6px 0 10px; }
  h2 { font-size:12pt; margin:12px 0 5px; }
  table { width:100%; border-collapse:collapse; }
  th { background:#0f172a; color:#fff; font-size:8.5pt; text-align:left; padding:5px 6px; white-space:nowrap; }
  th.c, td.c { text-align:center; }
  td { border-bottom:1px solid #d5dbe5; padding:4px 7px; vertical-align:middle; }
  tr { break-inside:avoid; }
  td.pos { font-weight:700; width:11mm; }
  td.barra { width:37mm; white-space:nowrap; }
  td.num { width:14mm; }
  td.fts { width:19mm; white-space:nowrap; }
  .trilho { display:inline-block; vertical-align:middle; width:22mm; height:3mm; background:#fecaca; border-radius:2px; overflow:hidden; margin-right:5px; }
  .cheio { height:100%; background:#16a34a; }
  .equipe { break-before:page; }
  .faixa { display:flex; align-items:baseline; gap:10px; background:#0f172a; color:#fff; padding:6px 10px; border-radius:4px; }
  .faixa .lugar { font-size:14pt; font-weight:700; }
  .faixa .nome { font-size:11.5pt; font-weight:700; flex:1; }
  .faixa .placar { font-size:9.5pt; white-space:nowrap; }
  .servico { margin-top:9px; }
  .servico.junto { break-inside:avoid; }
  .cab { font-size:9.5pt; border-bottom:1px solid #94a3b8; padding-bottom:3px; margin-bottom:5px; break-after:avoid; }
  .cab .tss { font-size:8.5pt; color:#555; }
  .cab .obs { font-size:9.5pt; margin-top:2px; }
  .cab .obs::before { content:"Observação: "; font-weight:700; }
  .selo { display:inline-block; font-size:8.5pt; font-weight:700; padding:1px 6px; border-radius:3px; margin-right:6px; color:#fff; }
  .selo.ok { background:#15803d; } .selo.nao { background:#b91c1c; }
  .grade { display:grid; grid-template-columns:repeat(4,1fr); gap:5px; }
  .foto { margin:0; border:1.5px solid; border-radius:3px; overflow:hidden; break-inside:avoid; }
  .foto.ok { border-color:#15803d; } .foto.nao { border-color:#b91c1c; }
  .tarja { display:flex; justify-content:space-between; gap:4px; font-size:8pt; font-weight:700; color:#fff; padding:1px 4px; }
  .foto.ok .tarja { background:#15803d; } .foto.nao .tarja { background:#b91c1c; }
  .tarja span { font-weight:400; }
  .foto img, .semimg { display:block; width:100%; aspect-ratio:3/4; object-fit:cover; background:#e5e7eb; }
  .semimg { display:flex; align-items:center; justify-content:center; font-size:8pt; color:#555; }
  figcaption { font-size:7.8pt; line-height:1.25; padding:2px 4px 3px; color:#111; }
  .pe { font-size:8.5pt; color:#555; margin-top:10px; }
</style></head><body>

<div class="topo">
  <div>
    <h1>ANÁLISE DAS REPOSIÇÕES</h1>
    <div class="sub">${rel.pedido.dia?`Serviços de ${E(dataBR(rel.pedido.dia))}`:`Pedido ${E(rel.pedido.id??"")}`}${quem?` · julgado por ${E(quem)}`:""} · gerado em ${E(agora.toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}))}</div>
  </div>
  ${logo ? `<img src="${E(logo)}" alt="">` : ""}
</div>

<div class="numeros">
  <div><b>${t.servicos}</b><span>serviços avaliados</span></div>
  <div><b class="ok">${t.conformes}</b><span>conformes · ${pctTxt(t.pct)}</span></div>
  <div><b class="nao">${t.naoConformes}</b><span>não conformes</span></div>
  <div><b>${t.fotos}</b><span>fotos avaliadas<br>${t.fotosC} ✓ · ${t.fotosNC} ✗</span></div>
  <div><b>${rel.ranking.length}</b><span>${rel.ranking.length===1?"equipe":"equipes"}</span></div>
</div>
<p class="regra">Cada <b>serviço</b> é a etapa de uma OS feita por uma equipe. Basta uma foto não conforme para o
serviço contar como não conforme. A ordem é do maior para o menor percentual de serviços conformes.</p>

<h2>Ranking das equipes</h2>
<table>
  <thead><tr><th class="c">#</th><th>Equipe</th><th class="c">Serviços</th><th class="c">Conformes</th>
    <th class="c">Não conf.</th><th>% conforme</th><th class="c">Fotos ✓ / ✗</th></tr></thead>
  <tbody>${linhasRanking}</tbody>
</table>
<p class="pe">${E(linhaDoQueFicouFora(t))}${E(outro)}</p>

${rel.ranking.map(equipe).join("")}

${imprimir ? `<script>
  /* Espera as fotos antes de imprimir: sem isto o PDF sai com
     molduras vazias (o mesmo cuidado do relatório do CONVIAS). */
  var imgs = Array.prototype.slice.call(document.images);
  var faltam = imgs.filter(function (i) { return !i.complete; }).length;
  function pronto() { if (--faltam <= 0) setTimeout(function(){ window.print(); }, 200); }
  if (!faltam) setTimeout(function(){ window.print(); }, 200);
  else imgs.forEach(function (i) {
    if (i.complete) return;
    i.addEventListener('load', pronto); i.addEventListener('error', pronto);
  });
<\/script>` : ""}
</body></html>`;
}

/* ── A PLANILHA ───────────────────────────────────────────
   Quatro abas: o resumo, o ranking, uma linha por serviço e uma linha
   por foto. Sem imagem: a planilha é para filtrar e somar, as fotos
   estão no PDF. */
export async function gerarPlanilhaAnalise(rel, {quem=""}={}){
  const {default:ExcelJS} = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pendente-TV"; wb.created = new Date();
  const t = rel.totais;

  /* 1. Resumo */
  const rs = wb.addWorksheet("Resumo", {properties:{tabColor:{argb:AZUL}}});
  rs.columns = [{width:30},{width:44}];
  const titulo = rs.getCell("A1");
  titulo.value = "ANÁLISE DAS REPOSIÇÕES";
  titulo.font = {bold:true, size:16, color:{argb:TINTA}, name:"Calibri"};
  rs.getRow(1).height = 26;
  const par = (linha, rot, valor, cor, fmt) => {
    const a = rs.getCell("A"+linha), b = rs.getCell("B"+linha);
    a.value = rot;   a.font = {bold:true, size:11, name:"Calibri", color:{argb:TINTA}};
    b.value = valor; b.font = {size:11, name:"Calibri", ...(cor?{bold:true,color:{argb:cor}}:{})};
    if(fmt) b.numFmt = fmt;
    a.alignment = {vertical:"middle"}; b.alignment = {vertical:"middle", horizontal:"left"};
  };
  par(3, "Serviços do dia",       dataBR(rel.pedido.dia) || ("pedido " + (rel.pedido.id ?? "")));
  par(4, "Julgado por",           texto(quem));
  par(5, "Gerado em",             new Date().toLocaleString("pt-BR"));
  par(7, "Serviços avaliados",    t.servicos);
  par(8, "Conformes",             t.conformes, VERDE);
  par(9, "Não conformes",         t.naoConformes, VERMELHO);
  par(10,"% de serviços conformes", t.pct, null, "0%");
  par(11,"Fotos avaliadas",       t.fotos);
  par(12,"Fotos conformes",       t.fotosC, VERDE);
  par(13,"Fotos não conformes",   t.fotosNC, VERMELHO);
  par(14,"Fotos do pedido",       t.fotosDoPedido);
  const nota = rs.getCell("A16");
  nota.value = "Cada serviço é a etapa de uma OS feita por uma equipe. Basta uma foto não conforme para o "
    + "serviço contar como não conforme. Só entram as fotos marcadas como conforme ou não conforme. "
    + linhaDoQueFicouFora(t)
    + (t.deOutraPessoa ? ` ${plural(t.deOutraPessoa,"foto entrou","fotos entraram")} com o julgamento de outra pessoa.` : "");
  nota.font = {size:10, italic:true, name:"Calibri", color:{argb:"FF64748B"}};
  nota.alignment = {wrapText:true, vertical:"top"};
  rs.mergeCells("A16:B20");

  const pintar = (ws, col, chave) => {
    const i = col.findIndex(c=>c.key===chave) + 1;
    for(let r=2; r<=ws.rowCount; r++){
      const cell = ws.getRow(r).getCell(i);
      if(cell.value==="Não conforme") cell.font = {size:10, name:"Calibri", bold:true, color:{argb:VERMELHO}};
      if(cell.value==="Conforme")     cell.font = {size:10, name:"Calibri", color:{argb:VERDE}};
    }
  };

  /* 2. Ranking */
  const cr = [
    {key:"pos",     header:"Posição",          width:10, align:"center"},
    {key:"equipe",  header:"Equipe",           width:52},
    {key:"serv",    header:"Serviços avaliados", width:19, align:"center", numero:true},
    {key:"c",       header:"Conformes",        width:13, align:"center", numero:true},
    {key:"nc",      header:"Não conformes",    width:16, align:"center", numero:true},
    {key:"pct",     header:"% conforme",       width:13, align:"center"},
    {key:"fc",      header:"Fotos conformes",  width:17, align:"center", numero:true},
    {key:"fnc",     header:"Fotos não conformes", width:20, align:"center", numero:true},
  ];
  const wr = wb.addWorksheet("Ranking", {properties:{tabColor:{argb:AZUL}}});
  montarCabecalho(wr, cr);
  rel.ranking.forEach(e=>wr.addRow({pos:e.pos, equipe:e.equipe, serv:e.servicos, c:e.conformes,
    nc:e.naoConformes, pct:e.pct, fc:e.fotosC, fnc:e.fotosNC}));
  vestirCorpo(wr, cr, 2, wr.rowCount);
  for(let r=2; r<=wr.rowCount; r++){ wr.getRow(r).getCell(1).numFmt = "0"; wr.getRow(r).getCell(6).numFmt = "0%"; }

  /* 3. Serviços */
  const cs = [
    {key:"pos",    header:"Posição",        width:10, align:"center"},
    {key:"equipe", header:"Equipe",         width:48},
    {key:"os",     header:"OS",             width:16},
    {key:"etapa",  header:"Etapa",          width:38},
    {key:"tss",    header:"Serviço (TSS)",  width:40},
    {key:"sup",    header:"Superfície",     width:12, align:"center"},
    {key:"piso",   header:"Piso especial",  width:14, align:"center"},
    {key:"ver",    header:"Resultado",      width:15, align:"center"},
    {key:"fc",     header:"Fotos conformes",width:16, align:"center", numero:true},
    {key:"fnc",    header:"Fotos não conformes", width:20, align:"center", numero:true},
    {key:"obs",    header:"Observações",    width:90},
  ];
  const wsv = wb.addWorksheet("Serviços", {properties:{tabColor:{argb:AZUL}}});
  montarCabecalho(wsv, cs);
  for(const e of rel.ranking) for(const s of e.lista) wsv.addRow({pos:e.pos, equipe:e.equipe, os:s.numero_os,
    etapa:s.etapa, tss:s.tss, sup:s.superficie==="CALCADA"?"calçada":"leito", piso:s.pisoEspecial?"sim":"",
    ver:ROTULO_VEREDITO[s.veredito], fc:s.fotosC, fnc:s.fotosNC,
    obs:s.observacoes.join(" | ")});
  vestirCorpo(wsv, cs, 2, wsv.rowCount);
  for(let r=2; r<=wsv.rowCount; r++) wsv.getRow(r).getCell(1).numFmt = "0";
  pintar(wsv, cs, "ver");

  /* 4. Fotos */
  const cf = [
    {key:"equipe", header:"Equipe",        width:48},
    {key:"os",     header:"OS",            width:16},
    {key:"etapa",  header:"Etapa",         width:38},
    {key:"hora",   header:"Hora da foto",  width:13, align:"center"},
    {key:"ver",    header:"Veredito",      width:15, align:"center"},
    {key:"sup",    header:"Superfície",    width:12, align:"center"},
    {key:"obs",    header:"Observação",    width:80},
    {key:"origem", header:"Origem",        width:12, align:"center"},
    {key:"quem",   header:"Julgada por",   width:16, align:"center"},
    {key:"arq",    header:"Arquivo",       width:24},
  ];
  const wf = wb.addWorksheet("Fotos", {properties:{tabColor:{argb:AZUL}}});
  montarCabecalho(wf, cf);
  for(const e of rel.ranking) for(const s of e.lista) for(const f of s.fotos) wf.addRow({equipe:e.equipe,
    os:s.numero_os, etapa:s.etapa, hora:(f.tirada_em||"").slice(0,8), ver:ROTULO_VEREDITO[f.veredito],
    sup:s.superficie==="CALCADA"?"calçada":"leito", obs:f.observacao, origem:f.origem==="google_fotos"?"Google Fotos":"GEOCALL",
    quem:f.deOutro?"outra pessoa":(texto(quem)||"eu"), arq:f.arquivo});
  vestirCorpo(wf, cf, 2, wf.rowCount);
  pintar(wf, cf, "ver");

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
