/* ══════════════════════════════════════════════════════════
   REINCIDÊNCIAS — as ruas que mais pedem vazamento e esgoto

   "preciso de uma aba que vamos chamar de reincidências... ruas que
    já tiveram muitas reclamações de vazamento de água, ou de esgoto,
    o intuito é mostrar para Sabesp que nesses lugares, compensa trocar
    a rede, porque fazer reparo não está compensando"
                                              (Bryan, 16/12/2026)

   O banco entrega UM pacote pronto (sql/reincidencias.sql): uma linha
   por OS de vazamento de água ou de esgoto, com a rua, o número da
   porta, o dia do pedido e o que foi feito. Aqui se faz a conta — o
   ranking, o período, o trecho — sem perguntar mais nada ao banco.
   Trocar o filtro não custa uma consulta, e a conta roda sozinha:
       node scripts/teste_reincidencias.mjs

   DOIS NÚMEROS, E ELES NÃO SÃO O MESMO:
     PEDIDOS  — toda OS aberta naquela rua. É "quantas vezes
                reclamaram", e conta o mesmo vazamento mais de uma vez
                (vizinho que também ligou vira DUPLICIDADE; "trata-se
                de outro serviço" costuma virar outra OS no mesmo
                imóvel).
     REPAROS  — a OS em que a equipe consertou alguma coisa, separada
                em REDE e RAMAL. É o que sustenta "reparar não está
                compensando": cada um é uma ida com escavação.

   O TRECHO É PELO NÚMERO DA PORTA. A avenida de dez quilômetros
   lidera qualquer contagem só por ser comprida; o que pede troca de
   rede é muito reparo JUNTO. Então cada rua ganha "o trecho com mais
   reparos": a faixa de 200 números em que mais se consertou. O número
   da porta é, mais ou menos, metro: medido nos 16 meses, casas da
   mesma rua a 400–600 números uma da outra ficam a 469 m (mediana de
   324 mil pares). Então 200 números são uns 200 metros.
   ══════════════════════════════════════════════════════════ */

import {TINTA, AZUL, VERDE, VERMELHO, montarCabecalho, vestirCorpo} from "./planilhaEstilo.js";

export const GRUPOS    = ["Água", "Esgoto"];
export const DESFECHOS = ["Reparo na rede", "Reparo no ramal", "Outro serviço executado", "Sem execução"];
export const JANELA_TRECHO = 200;      // números de porta
export const FAIXA_DETALHE = 100;

// posições de cada OS no pacote (a ordem é a do SQL)
const RUA=0, NUM=1, DIA=2, GRP=3, DSF=4, TSS=5, RES=6, BAI=7, ATC=8, NOS=9, PDE=10, SF=11, INI=12;
const LUG=13;      // posto aqui pelo prepararPacote: o lugar (a rua de verdade) de cada OS

/* O pacote só vale com a forma certa. `{}` é a conta sem a caixinha;
   `{vazio:true}` é a caixinha sem pacote gerado. */
export function pacoteValido(p){
  return !!p && Array.isArray(p.os) && Array.isArray(p.rua) && Array.isArray(p.mun);
}

export const dataBR = (d) => { const s = String(d||""); return s.length===8 ? `${s.slice(6)}/${s.slice(4,6)}/${s.slice(0,4)}` : ""; };
export const mesBR  = (m) => { const s = String(m||""); return s.length===6 ? `${s.slice(4)}/${s.slice(0,4)}` : ""; };

/* N meses antes de um dia AAAAMMDD, no mesmo dia do mês. */
export function mesesAntes(d, n){
  let a = Math.floor(d/10000), m = Math.floor(d/100)%100, dia = d%100;
  m -= n; while(m<=0){ m += 12; a--; }
  return a*10000 + m*100 + dia;
}

/* A faixa de `janela` números com mais ocorrências. `nums` são os
   números de porta (repetidos contam: duas idas à mesma casa são
   duas). Devolve null com menos de 2 — "trecho" de um reparo só não é
   trecho. */
export function piorTrecho(nums, janela = JANELA_TRECHO){
  const v = nums.filter(n => Number.isFinite(n) && n > 0).sort((a,b)=>a-b);
  let melhor = null, i = 0;
  for(let j = 0; j < v.length; j++){
    while(v[j] - v[i] > janela) i++;
    const n = j - i + 1;
    if(!melhor || n > melhor.n) melhor = {de:v[i], ate:v[j], n};
  }
  return melhor && melhor.n >= 2 ? melhor : null;
}

/* A RUA DE VERDADE É O NOME + O LUGAR, e o lugar sai do SETOR.
   Só pelo nome, ruas diferentes somam juntas: "RUA SAO PAULO" são três
   em São Paulo e "RUA TRES" são sete, todas começando no nº 1. O
   bairro não separa (na mesma rua, vizinhos vêm com bairros
   diferentes); o setor separa — o porquê e as medidas estão no
   sql/reincidencias.sql.

   A regra: as OS de um mesmo nome de rua são agrupadas pelos setores
   em que caem, e setores VIZINHOS contam como a mesma rua (uma avenida
   atravessa vários). Setores que não se encostam são ruas diferentes
   com o mesmo nome. A vizinhança vem do desenho do mapa
   (src/data/setoresVizinhos.json, feito pelo scripts/setores_vizinhos.mjs).

   É FEITO UMA VEZ, NO PACOTE INTEIRO, e não a cada filtro: se a
   identidade da rua dependesse do período escolhido, a mesma avenida
   viraria duas ao filtrar três meses (bastaria o setor do meio não ter
   pedido naqueles meses).

   SEM SETOR NADA QUEBRA: enquanto a tabela `os_setor` estiver vazia
   todo setor chega nulo, cada nome vira um lugar só, e `pac.comSetor`
   diz quanto do pacote tem setor — é com ele que a tela avisa.
   O erro que sobra: duas ruas de mesmo nome em setores VIZINHOS ainda
   somam juntas. */
export function prepararPacote(pac, vizinhos = {}){
  if(pac._pronto) return pac;
  const porRua = new Map();
  let com = 0;
  for(const o of pac.os){
    const sf = o[SF];
    if(sf !== null && sf !== undefined) com++;
    let m = porRua.get(o[RUA]); if(!m){ m = new Set(); porRua.set(o[RUA], m); }
    if(sf !== null && sf !== undefined) m.add(sf);
  }
  const lugarDe = new Map();          // "rua|sf" -> id do lugar
  const lugares = new Map();          // id -> {ruaI, setores, irmaos}
  for(const [ruaI, sfs] of porRua){
    const v = [...sfs].sort((a,b)=>a-b);
    const pai = new Map(v.map(x=>[x,x]));
    const acha = (x) => { while(pai.get(x)!==x){ pai.set(x, pai.get(pai.get(x))); x = pai.get(x); } return x; };
    for(const a of v) for(const b of (vizinhos[a] || [])){ const nb = Number(b); if(pai.has(nb)){ const ra = acha(a), rb = acha(nb); if(ra!==rb) pai.set(Math.max(ra,rb), Math.min(ra,rb)); } }
    const grupos = new Map();
    for(const x of v){ const r = acha(x); grupos.has(r) ? grupos.get(r).push(x) : grupos.set(r, [x]); }
    if(!grupos.size) grupos.set("-", []);                 // nome sem setor nenhum
    for(const [r, lista] of grupos){
      const id = ruaI + ":" + r;
      lugares.set(id, {ruaI, setores:lista, irmaos:grupos.size});
      for(const x of lista) lugarDe.set(ruaI + "|" + x, id);
    }
    // OS sem setor numa rua de um lugar só vai com ele; havendo mais de
    // um, não dá para saber de qual é — fica à parte, não é chutada.
    const unico = grupos.size === 1 ? ruaI + ":" + [...grupos.keys()][0] : null;
    lugarDe.set(ruaI + "|", unico || ruaI + ":?");
    if(!unico) lugares.set(ruaI + ":?", {ruaI, setores:[], irmaos:grupos.size, semSetor:true});
  }
  for(const o of pac.os){
    const sf = o[SF];
    o[LUG] = lugarDe.get(o[RUA] + "|" + (sf === null || sf === undefined ? "" : sf));
  }
  pac.lugares = lugares;
  pac.comSetor = pac.os.length ? com / pac.os.length : 0;
  pac._pronto = true;
  return pac;
}

function passa(o, f){
  if(f.grupo==="A" && o[GRP]!==0) return false;
  if(f.grupo==="E" && o[GRP]!==1) return false;
  if(f.desde && o[DIA] < f.desde) return false;
  if(f.ate   && o[DIA] > f.ate)   return false;
  if(f.atc   && o[ATC] !== f.atc) return false;
  return true;
}
const chaveDe = (o) => o[LUG];

/* O RANKING. Uma linha por rua de verdade (ver prepararPacote).
   Não ordena por gosto: devolve por pedidos, e a tela reordena. */
export function montarRanking(pac, f = {}){
  const janela = f.janela || JANELA_TRECHO;
  const ruas = new Map();
  if(!pac._pronto) prepararPacote(pac);
  for(const o of pac.os){
    if(!passa(o, f)) continue;
    const k = chaveDe(o);
    let r = ruas.get(k);
    if(!r){
      r = {chave:k, ruaI:o[RUA], nome:pac.rua[o[RUA]][1], mun:pac.mun[pac.rua[o[RUA]][0]],
           pedidos:0, agua:0, esgoto:0, rede:0, ramal:0, outro:0, sem:0,
           primeiro:o[DIA], ultimo:o[DIA], _pde:new Map(), _bai:new Map(), _numRep:[]};
      ruas.set(k, r);
    }
    r.pedidos++;
    o[GRP]===0 ? r.agua++ : r.esgoto++;
    if(o[DSF]===0) r.rede++; else if(o[DSF]===1) r.ramal++; else if(o[DSF]===2) r.outro++; else r.sem++;
    if(o[DSF]!==3 && o[NUM]>0) r._numRep.push(o[NUM]);
    if(o[DIA] < r.primeiro) r.primeiro = o[DIA];
    if(o[DIA] > r.ultimo)   r.ultimo = o[DIA];
    if(o[PDE]) r._pde.set(o[PDE], (r._pde.get(o[PDE])||0) + 1);
    r._bai.set(o[BAI], (r._bai.get(o[BAI])||0) + 1);
  }
  const linhas = [];
  const tot = {ruas:0, pedidos:0, agua:0, esgoto:0, reparos:0, rede:0, ramal:0, sem:0};
  for(const r of ruas.values()){
    r.reparos = r.rede + r.ramal + r.outro;
    r.imoveis = r._pde.size;
    r.repetiram = 0; for(const n of r._pde.values()) if(n >= 2) r.repetiram++;
    const bs = [...r._bai.entries()].sort((a,b)=> b[1]-a[1] || a[0]-b[0]);
    r.bairro = pac.bai[bs[0][0]] || "";
    r.nBairros = bs.length;
    r.trecho = piorTrecho(r._numRep, janela);
    const lg = pac.lugares.get(r.chave) || {setores:[], irmaos:1};
    r.setores = lg.setores; r.homonimas = lg.irmaos; r.semSetor = !!lg.semSetor;
    delete r._pde; delete r._bai; delete r._numRep;
    linhas.push(r);
    tot.ruas++; tot.pedidos += r.pedidos; tot.agua += r.agua; tot.esgoto += r.esgoto;
    tot.reparos += r.reparos; tot.rede += r.rede; tot.ramal += r.ramal; tot.sem += r.sem;
  }
  linhas.sort((a,b)=> b.pedidos-a.pedidos || b.reparos-a.reparos || a.nome.localeCompare(b.nome) || a.chave.localeCompare(b.chave));
  return {linhas, totais:tot};
}

/* Reordenar sem refazer a conta. `col` é o nome do campo; o trecho
   ordena pela contagem dele. Empate sempre cai no nome, para a lista
   não dançar de um clique para o outro. */
export function ordenarRanking(linhas, col = "pedidos", desc = true){
  const val = (r) => col==="trecho" ? (r.trecho?.n || 0) : col==="nome" ? r.nome : r[col];
  const s = [...linhas].sort((a,b)=>{
    const x = val(a), y = val(b);
    const c = typeof x === "string" ? x.localeCompare(y) : x - y;
    return (desc ? -c : c) || b.pedidos - a.pedidos || a.nome.localeCompare(b.nome) || a.chave.localeCompare(b.chave);
  });
  return s;
}

/* Todos os meses entre dois AAAAMM, inclusive. */
function mesesEntre(de, ate){
  const out = []; let a = Math.floor(de/100), m = de%100;
  while(a*100+m <= ate && out.length < 240){ out.push(a*100+m); m++; if(m>12){ m=1; a++; } }
  return out;
}

/* A RUA ABERTA: mês a mês, por faixa de numeração, por bairro, os
   imóveis que repetiram e a lista das OS. Mesmos filtros do ranking. */
export function detalheDaRua(pac, chave, f = {}){
  if(!pac._pronto) prepararPacote(pac);
  const meus = pac.os.filter(o => passa(o, f) && chaveDe(o) === chave);
  if(!meus.length) return null;
  const obj = (o) => ({os:o[NOS], pde:o[PDE]||"", numero:o[NUM], dia:o[DIA], grupo:o[GRP], desfecho:o[DSF],
                       tss:pac.tss[o[TSS]], res:pac.res[o[RES]], bairro:pac.bai[o[BAI]]||"", atc:o[ATC], setor:o[SF] ?? null});
  const lista = meus.map(obj).sort((a,b)=> (a.numero??1e9)-(b.numero??1e9) || a.dia-b.dia || a.os.localeCompare(b.os));

  // mês a mês, do primeiro pedido filtrado até a última execução lida
  const m0 = Math.max(Math.floor(Math.min(...meus.map(o=>o[DIA]))/100), Math.floor((f.desde || pac.exec_de || pac.de)/100));
  const m1 = Math.floor((f.ate || pac.exec_ate || pac.ate)/100);
  const porMes = new Map(mesesEntre(Math.min(m0, m1), m1).map(m => [m, {mes:m, agua:0, esgoto:0, reparos:0}]));
  let antes = 0;
  for(const o of meus){
    const b = porMes.get(Math.floor(o[DIA]/100));
    if(!b){ antes++; continue; }
    o[GRP]===0 ? b.agua++ : b.esgoto++;
    if(o[DSF]!==3) b.reparos++;
  }

  // por faixa de numeração
  const fx = new Map(); let semNumero = 0;
  for(const o of meus){
    if(!(o[NUM] > 0)){ semNumero++; continue; }
    const ini = Math.floor(o[NUM]/FAIXA_DETALHE)*FAIXA_DETALHE;
    let b = fx.get(ini); if(!b){ b = {de:ini, ate:ini+FAIXA_DETALHE-1, pedidos:0, rede:0, ramal:0, outro:0, sem:0}; fx.set(ini, b); }
    b.pedidos++;
    if(o[DSF]===0) b.rede++; else if(o[DSF]===1) b.ramal++; else if(o[DSF]===2) b.outro++; else b.sem++;
  }
  const faixas = [...fx.values()].sort((a,b)=>a.de-b.de);

  const bm = new Map();
  for(const o of meus){
    const n = pac.bai[o[BAI]] || "(sem bairro)";
    let b = bm.get(n); if(!b){ b = {nome:n, pedidos:0, reparos:0, min:null, max:null}; bm.set(n, b); }
    b.pedidos++; if(o[DSF]!==3) b.reparos++;
    if(o[NUM]>0){ b.min = b.min===null ? o[NUM] : Math.min(b.min, o[NUM]); b.max = b.max===null ? o[NUM] : Math.max(b.max, o[NUM]); }
  }
  const bairros = [...bm.values()].sort((a,b)=> b.pedidos-a.pedidos || a.nome.localeCompare(b.nome));

  const pm = new Map();
  for(const o of meus){
    if(!o[PDE]) continue;
    let p = pm.get(o[PDE]); if(!p){ p = {pde:o[PDE], numero:o[NUM], pedidos:0, reparos:0, ultimo:o[DIA]}; pm.set(o[PDE], p); }
    p.pedidos++; if(o[DSF]!==3) p.reparos++; if(o[DIA] > p.ultimo) p.ultimo = o[DIA];
  }
  const repetiram = [...pm.values()].filter(p=>p.pedidos>=2)
    .sort((a,b)=> b.pedidos-a.pedidos || b.reparos-a.reparos || (a.numero??1e9)-(b.numero??1e9) || a.pde.localeCompare(b.pde));

  return {lista, meses:[...porMes.values()], antesDoPeriodo:antes, faixas, semNumero, bairros, repetiram,
          trecho:piorTrecho(meus.filter(o=>o[DSF]!==3).map(o=>o[NUM]), f.janela || JANELA_TRECHO)};
}

/* ── A PLANILHA ───────────────────────────────────────────
   O que está na tela: as ruas na ordem em que estão, e as OS delas.
   É o que vai para a Sabesp, então a aba "Sobre" diz o período, o
   filtro e o que cada coluna conta. */
export async function gerarPlanilhaReincidencias(pac, linhas, f = {}, rotulo = ""){
  const {default:ExcelJS} = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  wb.creator = "Pendente-TV"; wb.created = new Date();

  const cr = [
    {key:"pos",   header:"#",            width:6,  align:"center"},
    {key:"rua",   header:"Rua",          width:46},
    {key:"mun",   header:"Município",    width:16},
    {key:"bai",   header:"Bairro",       width:26},
    {key:"set",   header:"Setor",        width:14, align:"center"},
    {key:"ped",   header:"Pedidos",      width:11, align:"center", numero:true},
    {key:"agua",  header:"Água",         width:9,  align:"center", numero:true},
    {key:"esg",   header:"Esgoto",       width:9,  align:"center", numero:true},
    {key:"rep",   header:"Reparos",      width:11, align:"center", numero:true},
    {key:"rede",  header:"Na rede",      width:10, align:"center", numero:true},
    {key:"ramal", header:"No ramal",     width:11, align:"center", numero:true},
    {key:"sem",   header:"Sem execução", width:14, align:"center", numero:true},
    {key:"imo",   header:"Imóveis",      width:10, align:"center", numero:true},
    {key:"rpt",   header:"Imóveis que repetiram", width:22, align:"center", numero:true},
    {key:"tre",   header:`Trecho com mais reparos (${f.janela||JANELA_TRECHO} números)`, width:32},
    {key:"tren",  header:"Reparos no trecho", width:18, align:"center", numero:true},
    {key:"pri",   header:"Primeiro pedido", width:16, align:"center"},
    {key:"ult",   header:"Último pedido",   width:15, align:"center"},
  ];
  const wr = wb.addWorksheet("Ruas", {properties:{tabColor:{argb:AZUL}}});
  montarCabecalho(wr, cr);
  linhas.forEach((r,i)=>wr.addRow({pos:i+1, rua:r.nome, mun:r.mun, bai:r.bairro + (r.nBairros>1 ? ` (+${r.nBairros-1})` : ""),
    set:r.setores.join(", "),
    ped:r.pedidos, agua:r.agua, esg:r.esgoto, rep:r.reparos, rede:r.rede, ramal:r.ramal, sem:r.sem,
    imo:r.imoveis, rpt:r.repetiram,
    tre:r.trecho ? `nº ${r.trecho.de} a ${r.trecho.ate}` : "",
    tren:r.trecho ? r.trecho.n : null,
    pri:dataBR(r.primeiro), ult:dataBR(r.ultimo)}));
  vestirCorpo(wr, cr, 2, wr.rowCount);
  for(let r=2; r<=wr.rowCount; r++) wr.getRow(r).getCell(1).numFmt = "0";

  const co = [
    {key:"rua",  header:"Rua",        width:44},
    {key:"num",  header:"Número",     width:10, align:"center"},
    {key:"bai",  header:"Bairro",     width:24},
    {key:"set",  header:"Setor",      width:9, align:"center"},
    {key:"mun",  header:"Município",  width:16},
    {key:"dia",  header:"Pedido em",  width:13, align:"center"},
    {key:"grp",  header:"Tipo",       width:10, align:"center"},
    {key:"tss",  header:"Serviço pedido", width:42},
    {key:"dsf",  header:"Desfecho",   width:24},
    {key:"res",  header:"Resultado",  width:42},
    {key:"os",   header:"OS",         width:15},
    {key:"pde",  header:"PDE",        width:14},
  ];
  const wo = wb.addWorksheet("OS", {properties:{tabColor:{argb:AZUL}}});
  montarCabecalho(wo, co);
  const dentro = new Set(linhas.map(r=>r.chave));
  const pos = new Map(linhas.map((r,i)=>[r.chave, i]));
  const os = pac.os.filter(o => passa(o, f) && dentro.has(chaveDe(o)))
    .sort((a,b)=> pos.get(chaveDe(a)) - pos.get(chaveDe(b)) || (a[NUM]??1e9)-(b[NUM]??1e9) || a[DIA]-b[DIA]);
  for(const o of os) wo.addRow({rua:pac.rua[o[RUA]][1], num:o[NUM] ?? "", bai:pac.bai[o[BAI]]||"", set:o[SF] ?? "", mun:pac.mun[pac.rua[o[RUA]][0]],
    dia:dataBR(o[DIA]), grp:GRUPOS[o[GRP]], tss:pac.tss[o[TSS]], dsf:DESFECHOS[o[DSF]], res:pac.res[o[RES]], os:o[NOS], pde:o[PDE]||""});
  vestirCorpo(wo, co, 2, wo.rowCount);
  const iD = co.findIndex(c=>c.key==="dsf") + 1;
  for(let r=2; r<=wo.rowCount; r++){
    const c = wo.getRow(r).getCell(iD);
    if(c.value===DESFECHOS[0]) c.font = {size:10, name:"Calibri", bold:true, color:{argb:VERMELHO}};
    else if(c.value===DESFECHOS[3]) c.font = {size:10, name:"Calibri", color:{argb:"FF64748B"}};
  }

  const ws = wb.addWorksheet("Sobre", {properties:{tabColor:{argb:VERDE}}});
  ws.columns = [{width:26},{width:100}];
  const t = ws.getCell("A1"); t.value = "REINCIDÊNCIAS — VAZAMENTO DE ÁGUA E ESGOTO POR RUA";
  t.font = {bold:true, size:15, color:{argb:TINTA}, name:"Calibri"};
  const par = (l, a, b) => {
    const ca = ws.getCell("A"+l), cb = ws.getCell("B"+l);
    ca.value = a; ca.font = {bold:true, size:11, name:"Calibri", color:{argb:TINTA}};
    cb.value = b; cb.font = {size:11, name:"Calibri"}; cb.alignment = {wrapText:true, vertical:"top"}; ca.alignment = {vertical:"top"};
  };
  par(3, "Gerado em", new Date().toLocaleString("pt-BR"));
  par(4, "Execuções lidas", `${dataBR(pac.exec_de)} a ${dataBR(pac.exec_ate)}`);
  par(5, "Filtro", rotulo || "todos os pedidos");
  par(6, "Ruas / OS nesta planilha", `${linhas.length} ruas, ${os.length} OS`);
  par(8, "Pedidos", "Toda OS de vazamento de água (família VAZAMENTO DE ÁGUA) ou de esgoto (DESOBSTRUÇÃO e CONSERTO DE ESGOTO) aberta na rua. Uma OS conta uma vez, mesmo com várias passagens. O mesmo vazamento pode aparecer em mais de um pedido (duplicidade, ou pedido encerrado como “trata-se de outro serviço” e reaberto).");
  par(9, "Reparos", "A OS em que houve execução. “Na rede” e “No ramal” vêm do resultado registrado na baixa (reparo/desobstrução de rede; troca, reparo ou supressão de ramal).");
  par(10, "Sem execução", "Pedido encerrado sem serviço: trata-se de outro serviço, duplicidade, nada consta no local, executado anteriormente etc.");
  par(11, "Imóveis que repetiram", "Pontos de entrega (PDE) com dois ou mais pedidos no período.");
  par(12, "Trecho com mais reparos", `A faixa de ${f.janela||JANELA_TRECHO} números de porta, na mesma rua, com mais reparos. O número da porta é aproximadamente a distância em metros do começo da rua, então a faixa tem cerca de ${f.janela||JANELA_TRECHO} metros.`);
  par(13, "Rua", pac.comSetor >= 0.9
    ? "É o nome do logradouro no município e no setor. Ruas de mesmo nome em setores que não se encostam aparecem em linhas separadas; a avenida que atravessa setores vizinhos é uma linha só."
    : "É o nome do logradouro no município. ATENÇÃO: o setor das OS ainda não foi carregado, então ruas de mesmo nome em lugares diferentes aparecem SOMADAS.");
  [8,9,10,11,12,13].forEach(l => ws.getRow(l).height = l===8 ? 62 : 34);

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
