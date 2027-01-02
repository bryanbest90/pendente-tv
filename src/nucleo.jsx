/* ════════════════════════════════════════════════════════════
   nucleo.jsx — o que MAIS DE UMA TELA usa: as cores e as letras do
   visual, as regras de família e de serviço, as leituras do banco que
   várias abas fazem, as notas e etiquetas, e as pecinhas de tela
   pequenas (etiqueta, cartão de número…).

   REGRA: nada aqui depende de uma tela. As telas (src/telas/) e o
   App.jsx importam daqui, nunca o contrário — é isso que impede os
   arquivos de dependerem em círculo. Peça nova que só UMA tela usa
   nasce no arquivo da tela.
   ════════════════════════════════════════════════════════════ */
import React from "react";
import { SUPABASE_URL, SUPABASE_KEY, HEADERS, authHeaders, usarSessao } from "./supabase.js";
import { lerPaginas, emLotes } from "./paginas.js";


/* O `xlsx` PESA ~870 KB e é usado em quatro cliques: três importações
   de planilha e a exportação das Etiquetas. Como `import` estático, no
   topo do arquivo, ele ia no pacote principal — todo mundo que abre o
   site pagava o download por uma biblioteca que a maioria nunca usa.
   Agora entra por `import()` no momento do clique, como o exceljs já
   fazia desde 27/11. Medido: o pacote principal caiu de 1,49 MB para
   o que o build mostra agora. (07/12/2026) */
let _XLSX=null;
export async function lerXLSX(){ if(!_XLSX) _XLSX=await import("xlsx"); return _XLSX; }

/* ════════════════════════════════════════════════════════════
   TODA LEITURA DO BANCO GANHA UMA SEGUNDA CHANCE QUANDO ELE DEMORA.

   Este `fetch` faz sombra ao do navegador para o arquivo inteiro — é
   de propósito, e é por isso que está no topo: as mais de noventa
   leituras daqui para baixo passam por ele sem mudar uma linha, e a
   que for escrita amanhã também.

   POR QUÊ (medido em 09/12/2026, na aba CONVIAS): a mesma consulta
   levou 9.800 ms na primeira vez e 1.412 ms na segunda. O banco corta
   em 8.000 ms a conta logada, então a primeira falhava e a segunda
   passava — o que a primeira leu ficou na memória dele. A demora é do
   banco FRIO, não da consulta, e depois da carga do histórico (07/12)
   toda view que lê a tabela de execuções ficou sujeita a isso:
   Produção, IDG, Carteira. A segunda tentativa é o conserto do
   sintoma em todas de uma vez; o conserto da causa é view por view,
   como foi feito na CONVIAS.

   SÓ LEITURA (GET), e isso é a trava: repetir um POST poderia gravar
   duas vezes. E só quando a resposta é DEMORA — `57014` (o banco
   cortou), `PGRST003` (fila de conexões) ou porta fora do ar
   (502/503/504). Erro de permissão, de coluna ou de view ausente não
   melhora repetindo, e volta como veio.

   Uma vez, 2 s depois. Não é laço: banco que demora duas vezes
   seguidas tem outro problema, e esse a tela tem de mostrar. */
const fetchDoNavegador=globalThis.fetch.bind(globalThis);
export const fetch=async(url,opt)=>{
  const res=await fetchDoNavegador(url,opt);
  const metodo=String(opt?.method||"GET").toUpperCase();
  if(res.ok||res.status===206||metodo!=="GET"||!String(url).includes("/rest/v1/")) return res;
  let demora=res.status===502||res.status===503||res.status===504;
  if(!demora&&res.status>=500){
    try{ demora=/"(57014|PGRST003)"|statement timeout/i.test(await res.clone().text()); }catch{/* corpo ilegível: não é demora conhecida */}
  }
  if(!demora) return res;
  await new Promise(ok=>setTimeout(ok,2000));
  return fetchDoNavegador(url,opt);
};

/* LER UMA TABELA INTEIRA, COM AS PÁGINAS AO MESMO TEMPO (02/01/2027;
   a conta e o porquê estão no src/paginas.js). Devolve
   `{ok:true,linhas}` ou `{ok:false,status,texto}` — nunca meia tabela.
   Cada página passa pelo `fetch` de cima, então também ganha a segunda
   chance quando o banco demora. SÓ PARA TABELA OU VIEW LEVE: a
   primeira página pede o total ao banco, e numa view pesada isso
   dobra a conta. */
export const lerTabela=async(url,cab,{lembrar=null,aoPrimeira=null}={})=>{
  /* `lembrar` (uma chave curta): guarda neste navegador quantas linhas a
     leitura teve, e da vez seguinte pede todas as páginas juntas sem
     perguntar o total (ver `palpite`, no paginas.js). Para VIEW em que
     contar pesa. Palpite errado não faz mal: a leitura se corrige. */
  let palpite=0; const k=lembrar?"pt-linhas-"+lembrar:null;
  if(k){ try{ palpite=Number(localStorage.getItem(k))||0; }catch{ /* sem guarda, sem palpite */ } }
  const r=await lerPaginas(fetch,url,cab||{...HEADERS},{palpite,aoPrimeira});
  if(k&&r.ok){ try{ localStorage.setItem(k,String(r.linhas.length)); }catch{ /* idem */ } }
  return r;
};

/* CONTAR QUANTAS VEZES UMA PEÇA FOI DESENHADA — só existe para o teste
   (scripts/teste_visual/teste_leveza.js), que liga o contador antes de
   a página abrir. Sem ele ligado, isto não faz nada. É o único jeito
   de provar de fora que o gráfico NÃO foi redesenhado: a tela fica
   igual nos dois casos. */
export const contarDesenho=nome=>{ const c=globalThis.__ptDesenhos; if(c) c[nome]=(c[nome]||0)+1; };

// A sessao do login precisa chegar la no fundo, no modal de OS, e
// so para saber se aparece o lapis de cadastrar coordenada. Passar
// de mao em mao atravessaria dois componentes que nao tem nada a
// ver com isso (Dashboard e FamilyRow), entao vai por contexto.
export const SessaoCtx = React.createContext(null);

// DESOBSTRUÇÃO saiu daqui em 15/09/2026: passou a ser acompanhada na
// aba Pendente por causa da prestadora. São três TSS próprias —
// DESOBSTRUIR REDE DE ESGOTO, DESOBSTRUIR RAMAL DE ESGOTO e
// DESOBSTRUIR RETORNO PARA IMOVEL.
/* ━━━ AGRUPAMENTO DE TSS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   Duas TSS que sao o mesmo trabalho no mesmo endereco aparecem
   juntas. Na transformacao de ligacao, a casa 1 sai numa TSS e as
   demais na outra: separadas, a tela sugere duas obras onde ha
   uma.
   ───────────────────────────────────────────────────────── */
const TSS_JUNTAS=[
  {nome:"TRANSFORMAÇÃO LIG COM APROV RAMAL",
   membros:["TRANSFORMAÇÃO LIG EXIST COM APROV RAMAL","TRANSFORMAÇÃO LIG NOVA COM APROV RAMAL"]},
  {nome:"TRANSFORMAÇÃO LIG SEM APROV RAMAL",
   membros:["TRANSFORMAÇÃO LIG EXIST SEM APROV RAMAL","TRANSFORMAÇÃO LIG NOVA SEM APROV RAMAL"]},
];
export const TSS_PARA_GRUPO={};
TSS_JUNTAS.forEach(g=>g.membros.forEach(m=>{TSS_PARA_GRUPO[m]=g.nome;}));

/* ━━━ SUBGRUPOS DENTRO DA FAMILIA ━━━━━━━━━━━━━━━━━━━━━━━
   REPOSIÇÃO tem 45 TSS diferentes, e abrir a familia despejava
   todas de uma vez. Separadas por tipo de material, viram duas
   listas que alguem consegue ler.

   O que nao estiver em nenhum subgrupo cai em "Outros" — nunca
   some. Na base de 13 meses ha 14 TSS de REPOSIÇÃO fora das duas
   listas, entre elas REPOR ASFALTO A FRIO e ATERRAR VALA; sem o
   Outros, essas 91 execucoes teriam desaparecido da tela sem
   ninguem notar.

   CIMENTADO aparece nas duas grafias de proposito: a lista veio
   escrita "CIMENTATO" e o GEOCALL grava "CIMENTADO". Aceitar as
   duas custa uma linha e evita 16 OS caindo em Outros sem motivo
   aparente.
   ───────────────────────────────────────────────────────── */
export const SUBGRUPOS={
  "REPOSIÇÃO":[
    {nome:"ASFALTO", tss:[
      "FRESAR E RECAPEAR PAV ASF RETRABALHO","FRESAR E RECAPEAR PAVIMENTO ASFALTICO",
      "FRESAR RECAPEAR PAVIMENTO ASFALTICO INV",
      "REPOR ASFALTO","REPOR ASFALTO INV","REPOR ASFALTO RETRABALHO",
      "REPOR CAPA ASFALTICA","REPOR CAPA ASFALTICA INV","REPOR CAPA ASFALTICA RETRABALHO",
      // sugestao minha, pelo material — mova se discordar
      "REPOR ASFALTO A FRIO","REPOR ASFALTO A FRIO INV","REPOR ASFALTO A FRIO RETRABALHO",
      "REPOR CAPA ASFALTICA ECOLOGICA","REPOR CAPA ASFALTICA ECOLOGICA INV",
    ]},
    {nome:"PISO", tss:[
      "REPOR BLOQUETE","REPOR BLOQUETE INV","REPOR BLOQUETE RETRABALHO",
      "REPOR CONCRETO","REPOR CONCRETO INV","REPOR CONCRETO RETRABALHO",
      "REPOR GUIA","REPOR GUIA INV","REPOR GUIA RETRABALHO",
      "REPOR PASSEIO ADJACENTE CIMENTADO","REPOR PASSEIO ADJACENTE CIMENTADO INV","REPOR PASSEIO ADJACENTE CIMENTADO RETRABALHO",
      "REPOR PASSEIO ADJACENTE ESPECIAL","REPOR PASSEIO ADJACENTE ESPECIAL INV","REPOR PASSEIO ADJACENTE ESPECIAL RETRABALHO",
      "REPOR PASSEIO RETRABALHO",
      "REPOR PISO INTERNO ESPECIAL","REPOR PISO INTERNO ESPECIAL INV","REPOR PISO INTERNO ESPECIAL RETRABALHO",
      "REPOR SARJETA","REPOR SARJETA INV","REPOR SARJETA RETRABALHO",
      "REPOR PASSEIO OPOSTO CIMENTATO","REPOR PASSEIO OPOSTO CIMENTATO INV","REPOR PASSEIO OPOSTO CIMENTATO RETRABALHO",
      "REPOR PASSEIO OPOSTO CIMENTADO","REPOR PASSEIO OPOSTO CIMENTADO INV","REPOR PASSEIO OPOSTO CIMENTADO RETRABALHO",
      "REPOR PASSEIO OPOSTO ESPECIAL","REPOR PASSEIO OPOSTO ESPECIAL INV","REPOR PASSEIO OPOSTO ESPECIAL RETRABALHO",
      // sugestao minha, pelo material — mova se discordar
      "REPOR PISO INTERNO CIMENTADO","REPOR PISO INTERNO CIMENTADO INV",
      "REPOR PARALELO","REPOR PARALELO INV",
    ]},
  ],
};
export const SUB_POR_FAMILIA={};
for(const [fam,gs] of Object.entries(SUBGRUPOS)){
  const m={}; gs.forEach(g=>g.tss.forEach(t=>{m[t]=g.nome;}));
  SUB_POR_FAMILIA[fam]={ordem:gs.map(g=>g.nome),de:m};
}

/* ━━━ VISUAL ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   Leitura de instrumento, com a paleta de sempre — nenhum hex
   foi trocado. O que dá o caráter é a forma:

   · cartão que não fecha: dois colchetes de canto em fio de 1px
   · escala de dez traços atrás da barra de proporção — "42%"
     deixa de ser número que se lê e vira posição que se vê
   · rótulo minúsculo, em caixa alta, bem espaçado
   · número em mono, largura de dígito igual, coluna que não dança
   · brilho no próprio número, e só quando ele é o vermelho;
     moldura brilhando em todo bloco é enfeite, e enfeite em tela
     de trabalho vira ruído
   · canto reto e nenhum emoji
   ───────────────────────────────────────────────────────── */
export const FONTE_UI  = "var(--f-ui)";
export const FONTE_NUM = "var(--f-num)";
export const numStyle  = {fontFamily:FONTE_NUM,fontVariantNumeric:"tabular-nums",letterSpacing:"var(--f-num-ls)"};
export const RAIO      = "var(--raio)";

// GARANTIA entrou em 06/10/2026: e servico de verificacao de garantia,
// nao faz parte da carteira que a gente mede. Continua aqui — mas veja
// TSS_LIBERADAS logo abaixo: a unica TSS dessa familia passou a ser
// nossa em 18/11/2026, e a excecao e por NOME de servico, nao pela
// familia inteira.
// QUALIDADE DE ÁGUA entrou em 30/11/2026. No dia 29 chegou a PRIMEIRA
// OS dessa família em toda a história da base — uma "ANALISAR ÁGUA OP"
// no ATC 923 —, e a empresa nunca executou nenhuma: zero linhas na
// tabela de execuções, em qualquer família. (As duas execuções que o
// GEOCALL rotula como QUALIDADE DE ÁGUA são CAVALETE VAZANDO, resolvidas
// com troca e reparo de registro — é o de sempre, o GEOCALL acerta o
// nome do serviço e erra a família.) Ela apareceu na tela porque nunca
// tinha chegado uma, não porque alguém mexeu na regra.
// (Bryan, 30/11/2026: "qualidade de água pode sempre desconsiderar")
const EXCLUDED_DISPLAY = ["VISTORIA","CORTE SUPRESSÃO ADM","FISCALIZAÇÃO","SERV COMPLEMENTAR","ABASTECIMENTO","GARANTIA","QUALIDADE DE ÁGUA"];
// Também saíram três TSS de OUTROS SERVIÇOS DE ESGOTO, na mesma
// data e pelo mesmo motivo: TESTE DE CORANTE OP, LAVAR REDE DE
// ESGOTO PREVENTIVA e LIMPAR POÇO INSPEÇÃO/VISITA A VACUO.
export const EXCLUDED_TSS = [
  "RETIRAR LACRE NUMERADO","LIGAÇÃO DE ÁGUA - PROG AGUA LEGAL","DESCARGA EM REDE DE ÁGUA",
  "INSTALAR CAIXA D'ÁGUA","INSTALAR CAIXA UMA (PARTE CIVIL)","PREPARAR INSTALAÇÃO PARA CAIXA D'AGUA",
  "RESTABELECER LIGAÇÃO SERVIÇOS ADICIONAIS","LIGAÇÃO DE ESGOTO - PROG AGUA LEGAL",
  "LIGAÇÃO DE ESGOTO - PROG SE LIGA NA REDE","SUPRIMIR LIGAÇÃO DE POÇO",
  "MANUTENÇÃO EM INSTALAÇÕES ESGOTO SABESP","PROLONGAR REDE DE ESGOTO",
  "REMANEJAR REDE DE ESGOTO","HIDRANTE VAZANDO",
];

/* SERVIÇOS QUE PASSARAM A SER NOSSOS.
   Esta lista VENCE as duas exclusões acima e também a regra do
   "VERIFICAR ..." — é a porta de entrada para um serviço que estava
   fora e voltou.

   "VERIFICAR SERVIÇO EM GARANTIA OP" entrou em 18/11/2026: a empresa
   passou a executar esse serviço, então ele é carteira. Ele é a ÚNICA
   TSS da família GARANTIA hoje (9 serviços na carteira de 18/11), mas
   a exceção é pelo NOME do serviço e não pela família, de propósito —
   pelo mesmo motivo que a regra do VERIFICAR é por nome: o GEOCALL
   acerta o nome do serviço e erra a família. Se amanhã aparecer outra
   TSS de GARANTIA que a gente NÃO faça, ela continua fora sozinha, sem
   ninguém precisar lembrar de nada.

   Para liberar outro serviço um dia, acrescente o nome aqui — e nos
   mesmos lugares do robô (`robo-geocall/index.js`), senão a tela
   mostra e o gráfico não. */
const TSS_LIBERADAS = [
  "VERIFICAR SERVIÇO EM GARANTIA OP",
];
export const tssLiberada = tss => TSS_LIBERADAS.some(x => norm(x) === norm(tss));

/* TSS QUE NÃO É TSS.
   O relatório do GEOCALL às vezes vem com uma mensagem de erro do
   sistema dele no lugar do nome do serviço — "IndexOutOfBoundsException
   nel campo AODLID_TODL", em italiano. Não é um serviço raro: é o
   GEOCALL falhando ao montar a linha e exportando o próprio erro.

   Medido em 06/10/2026: 1.005 das 12.292 entradas registradas, 8,2%.
   Em 89% delas a MESMA OS aparece no mesmo dia também com a TSS de
   verdade — ou seja, cada uma dessas linhas era uma entrada fantasma,
   inflando a contagem de serviços solicitados.

   Barrado aqui e no gatilho do banco (sql/os_entrada.sql), porque o
   dado entra pelos dois caminhos. */
function tssValida(tss){
  const t=String(tss||"").trim();
  if(!t) return false;
  return !/exception|nel campo/i.test(t);
}

/* SERVIÇO DE VERIFICAÇÃO NÃO É CARTEIRA, VENHA NA FAMÍLIA QUE VIER.
   "VERIFICAR HIDROMETRO TELEMEDIDO", "VERIFICAR SERVIÇO SOLICITADO",
   "VERIFICAR EXISTÊNCIA LIG ESGOTO AVULSA" — são vistoria, e vistoria
   já está fora. Só que elas chegaram marcadas como VAZAMENTO DE ÁGUA
   em alguns relatórios de 06 e 07/10, e aí passaram pelo filtro de
   família e foram parar na carteira.

   Por isso a regra é pelo NOME DO SERVIÇO e não pela família: o nome
   do serviço o GEOCALL acerta; a família ele troca. Medido na
   os_entrada: a mesma "VERIFICAR EXISTÊNCIA LIG ESGOTO AVULSA" veio
   42 vezes como VISTORIA e 18 como VAZAMENTO DE ÁGUA.

   Em 18/11/2026 apareceu o primeiro "VERIFICAR ..." que É da carteira:
   "VERIFICAR SERVIÇO EM GARANTIA OP". A linha abaixo NÃO saiu por
   causa dele — ele entrou pela TSS_LIBERADAS, que é olhada antes. Os
   outros três "VERIFICAR ..." da carteira de hoje continuam sendo
   vistoria e continuam fora. */
const tssDeVerificacao = tss => /^VERIFICAR\s/i.test(String(tss||"").trim());

// A mesma pergunta estava escrita em quatro lugares, com redações
// ligeiramente diferentes. Regra de negócio copiada é regra que
// diverge: basta alguém mexer em uma cópia. Agora é uma só.
export function familiaTssVisivel(familia,tss){
  const fam=String(familia||"").trim(), t=String(tss||"").trim();
  if(!tssValida(t)) return false;          // lixo do GEOCALL nunca passa
  if(tssLiberada(t)) return true;          // serviço nosso vence as exclusões
  if(tssDeVerificacao(t)) return false;
  if(EXCLUDED_DISPLAY.includes(fam)) return false;
  if(EXCLUDED_TSS.includes(t)) return false;
  return true;
}
export const VALID_ATCS = [923, 929, 299];
// A sigla existe para a lateral recolhida: sem emoji, era o unico
// conteudo do item e a barra ficava com caixas em branco.
export const UNITS = [
  { id:"geral", label:"Geral", atc:null, sigla:"GE" },
  { id:"interlagos", label:"Interlagos", atc:923, sigla:"IN" },
  { id:"grajau", label:"Grajaú", atc:929, sigla:"GR" },
  { id:"embu", label:"Embu-Guaçu", atc:299, sigla:"EG" },
];

export const LIGACAO_AGUA_TSS = [
  'INCLUIR LIG DE ÁGUA EM CAV MÚLTIPLO S/V',
  'LIGAÇÃO DE ÁGUA DIMENSIONADA S/V',
  'LIGAÇÃO DE ÁGUA EM CAVALETE MULTIPLO',
  'LIGAÇÃO DE ÁGUA S/V',
  'SUBSTITUIR LIGAÇÃO DE AGUA',
  'TRANSFORMAÇÃO LIG EXIST COM APROV RAMAL',
  'TRANSFORMAÇÃO LIG EXIST SEM APROV RAMAL',
  'TRANSFORMAÇÃO LIG NOVA COM APROV RAMAL',
  'TRANSFORMAÇÃO LIG NOVA SEM APROV RAMAL',
];
// Normaliza acentos para comparação segura (ÁGUA = AGUA, MÚLTIPLO = MULTIPLO)
// Normaliza rótulos vindos dos relatórios da Sabesp antes de comparar.
// Além de acento e caixa, precisa tratar pontuação e espaço: o mesmo
// serviço aparece como "LIGAÇÃO DE ESGOTO S/V" no pendente e
// "LIGAÇÃO DE ESGOTO S/V." no Resumo do Dia. Sem isso a OS some da
// coluna Na Rua (8 de 229 linhas no relatório de 07/09).
export const norm = s => String(s ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toUpperCase()
  .replace(/\s+/g," ")
  .trim()
  .replace(/[.,;:\s]+$/,"");
// Chave real de um item de carteira: a OS sozinha NÃO identifica o trabalho.
// Uma mesma OS carrega várias TSS (o serviço original gera etapas novas com
// o mesmo número), e cada par OS+TSS entra e sai da carteira por conta própria.
export const osKey = r => String(r.numero_os||"").trim()+"|"+norm(String(r.tss||"").trim());
const LIGACAO_AGUA_TSS_NORM = LIGACAO_AGUA_TSS.map(norm);
export const matchTssLigacao = tss => LIGACAO_AGUA_TSS_NORM.includes(norm(tss||""));

// Famílias que compõem cada frente
export const VAZAMENTO_FAMILIAS = [
  'OUTROS SERVIÇOS DE ÁGUA',
  'RAMAL DE ÁGUA',
  'REDE DE ÁGUA',
  'VAZAMENTO DE ÁGUA',
];
export const ESGOTO_FAMILIAS = [
  'CONSERTO DE ESGOTO',
  'LIGAÇÃO DE ESGOTO',
  'OUTROS SERVIÇOS DE ESGOTO',
  'PI, PV, TL',
];
export const REPOSICAO_FAMILIAS = [
  'REPOSIÇÃO',
  'OUTROS SERVIÇOS DE REPOSIÇÃO',
];

const VAZAMENTO_FAMILIAS_NORM = VAZAMENTO_FAMILIAS.map(norm);
const ESGOTO_FAMILIAS_NORM = ESGOTO_FAMILIAS.map(norm);
const REPOSICAO_FAMILIAS_NORM = REPOSICAO_FAMILIAS.map(norm);
export const matchFamiliaVazamento = fam => VAZAMENTO_FAMILIAS_NORM.includes(norm(fam||""));
export const matchFamiliaEsgoto = fam => ESGOTO_FAMILIAS_NORM.includes(norm(fam||""));
export const matchFamiliaReposicao = fam => REPOSICAO_FAMILIAS_NORM.includes(norm(fam||""));
export const FRENTE_ORDER = ["VAZAMENTO","CAVALETE","MANUTENÇÃO ESGOTO","LIGAÇÃO ÁGUA","REPOSIÇÃO"];
export const CAVALETE_FAMILIAS = [
  'CAVALETE',
  'HIDRÔMETRO',
  'OUTROS SERVIÇOS DE CAVALETE',
  'REATIV/RELIG/RESTAB',
  'SUPRESSÃO A PEDIDO',
];
const CAVALETE_FAMILIAS_NORM = CAVALETE_FAMILIAS.map(norm);
export const matchFamiliaCavalete = fam => CAVALETE_FAMILIAS_NORM.includes(norm(fam||""));
/* A regra de cada FRENTE, pela família e pelo serviço. É a da aba
   Carteira (era de lá; veio para cá em 29/12/2026, quando o Modo TV
   passou a girar o mapa por frente). As frentes NÃO cobrem a carteira
   inteira: DESOBSTRUÇÃO, por exemplo, não está em nenhuma. */
export const FRENTE_REGRA = {
  "VAZAMENTO":         (fam,tss) => matchFamiliaVazamento(fam),
  "CAVALETE":          (fam,tss) => matchFamiliaCavalete(fam) && !matchTssLigacao(tss),
  "MANUTENÇÃO ESGOTO": (fam,tss) => matchFamiliaEsgoto(fam),
  "LIGAÇÃO ÁGUA":      (fam,tss) => matchTssLigacao(tss),
  "REPOSIÇÃO":         (fam,tss) => matchFamiliaReposicao(fam),
};

// TSS globalmente excluídas — removidas de TODOS os cálculos (pendente + carteira)
const EXCLUDED_TSS_GLOBAL = [
  'LAVAR REDE DE ESGOTO PREVENTIVA',
  'LIMPAR POÇO INSPEÇÃO/VISITA A VACUO',
  'MANUTENÇÃO EM INSTALAÇÕES ESGOTO SABESP',
  'PROLONGAR REDE DE ESGOTO',
  'REMANEJAR REDE DE ESGOTO',
  'HIDRANTE VAZANDO',
];
const EXCLUDED_TSS_GLOBAL_NORM = new Set(EXCLUDED_TSS_GLOBAL.map(norm));
export const isGloballyExcludedTss = tss => EXCLUDED_TSS_GLOBAL_NORM.has(norm(tss||""));

/* ══════════════════════════════════════════════════════════
   AS CORES SÃO VARIÁVEIS, E O VISUAL É TROCADO NUM LUGAR SÓ
   ══════════════════════════════════════════════════════════

   O `C` continua sendo o que o arquivo inteiro usa — mais de mil
   lugares —, mas cada cor agora é uma variável do CSS. Quem decide o
   valor é a folha de estilo logo abaixo: o visual de sempre no
   `:root`, o novo em `[data-visual="novo"]`, e o novo claro em
   `[data-tema="claro"]`. Trocar de visual é trocar dois atributos na
   página; nenhum componente precisa saber.

   O VISUAL DE SEMPRE NÃO MUDA UM PIXEL: os valores do `:root` são os
   mesmos que estavam escritos aqui, um a um (`C_ANTIGO`). O novo é só
   de quem tem `perfis.visual_novo` — por enquanto o Bryan, que pediu
   para ver online antes de liberar. (10/12/2026)

   A ÚNICA COISA QUE VARIÁVEL NÃO FAZ é a cor com transparência colada
   no fim (`${A(C.red,"55")}`): "var(--c-red)55" não é cor nenhuma, e o
   navegador joga a regra fora calado. Por isso existe o `A(cor, hex)`.
   No visual de sempre ele devolve EXATAMENTE o que havia antes
   (`#ef444455`), e não `color-mix`, que navegador velho — a TV — pode
   não conhecer. Cor nova com transparência: sempre pelo `A`. */
const C_ANTIGO = {"bg": "#0a0f1a", "card": "#111827", "cardAlt": "#0d1321", "border": "#1e293b", "accent": "#3b82f6", "accentBg": "rgba(59,130,246,0.06)", "green": "#10b981", "greenBg": "rgba(16,185,129,0.08)", "greenBorder": "rgba(16,185,129,0.25)", "red": "#ef4444", "redBg": "rgba(239,68,68,0.08)", "redBorder": "rgba(239,68,68,0.25)", "text": "#f1f5f9", "textMuted": "#94a3b8", "textDim": "#64748b", "headerBg": "#0f172a", "rowHover": "rgba(59,130,246,0.04)", "amber": "#f59e0b", "amberBg": "rgba(245,158,11,0.08)", "sidebar": "#0c1222", "sideHover": "rgba(59,130,246,0.08)", "sideActive": "rgba(59,130,246,0.14)"};
export const C = Object.fromEntries(Object.keys(C_ANTIGO).map(k=>[k,"var(--c-"+k.replace(/[A-Z]/g,m=>"-"+m.toLowerCase())+")"]));
let VISUAL_NOVO = false;
export const A = (cor,hex)=>{
  /* Cor que não é variável (as das etiquetas, por exemplo, são hex
     fixo) continua colando o sufixo, como sempre. */
  if(typeof cor!=="string"||!cor.startsWith("var(")) return cor+hex;
  if(!VISUAL_NOVO){ const k=Object.keys(C).find(x=>C[x]===cor); return (k?C_ANTIGO[k]:cor)+hex; }
  return `color-mix(in srgb, ${cor} ${Math.round(parseInt(hex,16)/2.55)}%, transparent)`;
};
const CSS_VISUAL = `:root{--c-bg:#0a0f1a;--c-card:#111827;--c-card-alt:#0d1321;--c-border:#1e293b;--c-accent:#3b82f6;--c-accent-bg:rgba(59,130,246,0.06);--c-green:#10b981;--c-green-bg:rgba(16,185,129,0.08);--c-green-border:rgba(16,185,129,0.25);--c-red:#ef4444;--c-red-bg:rgba(239,68,68,0.08);--c-red-border:rgba(239,68,68,0.25);--c-text:#f1f5f9;--c-text-muted:#94a3b8;--c-text-dim:#64748b;--c-header-bg:#0f172a;--c-row-hover:rgba(59,130,246,0.04);--c-amber:#f59e0b;--c-amber-bg:rgba(245,158,11,0.08);--c-sidebar:#0c1222;--c-side-hover:rgba(59,130,246,0.08);--c-side-active:rgba(59,130,246,0.14);--c-scheme:dark;--f-ui:Saira,-apple-system,"Segoe UI",sans-serif;--f-num:"Azeret Mono",ui-monospace,SFMono-Regular,monospace;--f-num-ls:-0.04em;--f-tit:"Azeret Mono",ui-monospace,monospace;--raio:2px;}
:root[data-visual="novo"]{--c-bg:#0d1117;--c-card:#131a22;--c-card-alt:#0f151d;--c-border:#263241;--c-accent:#5cb8f5;--c-accent-bg:rgba(92,184,245,0.10);--c-green:#46d39a;--c-green-bg:rgba(70,211,154,0.10);--c-green-border:rgba(70,211,154,0.30);--c-red:#ff7a7a;--c-red-bg:rgba(255,122,122,0.10);--c-red-border:rgba(255,122,122,0.32);--c-text:#e8edf3;--c-text-muted:#b6c0cd;--c-text-dim:#9ba8b8;--c-header-bg:#161e28;--c-row-hover:rgba(92,184,245,0.06);--c-amber:#f0b860;--c-amber-bg:rgba(240,184,96,0.10);--c-sidebar:#0a0e13;--c-side-hover:rgba(92,184,245,0.08);--c-side-active:rgba(92,184,245,0.14);--c-scheme:dark;--f-ui:"Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif;--f-num:"Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif;--f-num-ls:0;--f-tit:"Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif;--raio:9px;}
:root[data-visual="novo"][data-tema="claro"]{--c-bg:#f2f4f7;--c-card:#ffffff;--c-card-alt:#f5f7fa;--c-border:#dde3ea;--c-accent:#0a66c2;--c-accent-bg:rgba(10,102,194,0.07);--c-green:#0b7a4b;--c-green-bg:rgba(11,122,75,0.08);--c-green-border:rgba(11,122,75,0.30);--c-red:#c2271e;--c-red-bg:rgba(194,39,30,0.07);--c-red-border:rgba(194,39,30,0.30);--c-text:#131a22;--c-text-muted:#3d4856;--c-text-dim:#525e6e;--c-header-bg:#f5f7fa;--c-row-hover:rgba(10,102,194,0.05);--c-amber:#8a5a00;--c-amber-bg:rgba(138,90,0,0.09);--c-sidebar:#ffffff;--c-side-hover:rgba(10,102,194,0.06);--c-side-active:rgba(10,102,194,0.10);--c-scheme:light;}
`;
if(typeof document!=="undefined"&&!document.getElementById("pt-visual")){
  const st=document.createElement("style"); st.id="pt-visual"; st.textContent=CSS_VISUAL; document.head.appendChild(st);
}
export function aplicarVisual(novo,tema){
  VISUAL_NOVO=!!novo;
  const r=document.documentElement;
  if(novo){ r.dataset.visual="novo"; r.dataset.tema=tema==="claro"?"claro":"escuro"; }
  else{ delete r.dataset.visual; delete r.dataset.tema; }
}
/* DE QUE FAMÍLIA É CADA SERVIÇO.

   O caminho bom é a `v_tss_familia` (sql/tss_familia.sql): o banco
   devolve UMA linha por serviço, umas centenas, com a família mais
   recente de cada um.

   O caminho antigo fica como reserva, para quem ainda não rodou o
   arquivo — mas com dois consertos, porque ele estava errado de três
   maneiras ao mesmo tempo: ordenava por `dia`, que repete milhares de
   vezes (sem ordem única o PostgREST repete e omite linhas entre as
   páginas), e parava quando juntasse 200 chaves, o que fazia o mapa
   depender de quais linhas chegaram primeiro. Junto, isso queria dizer
   que a família de um serviço podia simplesmente não estar no mapa — e
   a tela mostra o serviço sem família, sem erro nenhum aparecer.
   Agora a ordem termina em chave única e o teto é de linhas lidas, não
   de chaves encontradas. (07/12/2026) */
export async function fetchTssToFamiliaMap(){
  const map={};
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_tss_familia?select=tss,familia&order=tss.asc",{headers:{...HEADERS}});
    if(r.ok){
      const d=await r.json();
      if(d?.length){
        for(const x of d) if(x.tss&&x.familia) map[norm(x.tss)]=x.familia;
        return map;
      }
    }
  }catch(e){ console.warn("v_tss_familia:",e.message||e); }

  let from=0;const ps=1000;const TETO=20000;   // ~20 páginas, e para
  while(from<TETO){
    const res=await fetch(SUPABASE_URL+
      `/rest/v1/pendente_diario_os?select=tss,familia,dia,numero_os&order=dia.desc,numero_os.asc,tss.asc`,
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) break;
    const data=await res.json();
    if(!data?.length) break;
    for(const r of data) if(r.tss&&r.familia&&!map[norm(r.tss)]) map[norm(r.tss)]=r.familia;
    if(data.length<ps) break;
    from+=ps;
  }
  return map;
}
export async function fetchDiarioOS(dia){
  const allRows=[];let from=0;const ps=1000;
  while(true){
    const res=await fetch(SUPABASE_URL+`/rest/v1/pendente_diario_os?dia=eq.${dia}&select=numero_os,familia,unidade,tss,fora_prazo,endereco,numero_end,complemento&order=numero_os.asc,tss.asc`,{headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) break;
    const data=await res.json();
    if(!data?.length)break;
    allRows.push(...data);
    if(data.length<ps)break;
    from+=ps;
  }
  return allRows;
}

/* ── Auth (Supabase) — só a aba Produção depende disto ── */
const AUTH_STORE="sabesp-auth-v1";
/* A SESSÃO MORRE COM O NAVEGADOR, e isso foi pedido:
     "uma vez logado, quando você fecha o navegador, ele não pede para
      entrar novamente" (Bryan, 04/12/2026)
   `sessionStorage` acaba quando a aba fecha; `localStorage`, que
   estava aqui antes, durava semanas — e com o site agora todo atrás
   do login, uma máquina compartilhada ficava aberta para quem
   sentasse nela depois.

   O PREÇO, e é real: `sessionStorage` é POR ABA. Abrir o site numa
   aba nova pede senha de novo, mesmo com a primeira aberta. Quem
   deixa isto num telão o dia inteiro sente. Trocar a regra para "pede
   depois de N horas" é mudar estas duas linhas.

   O `localStorage.removeItem` continua: quem já estava logado pelo
   jeito antigo tem de ser desconectado de verdade, senão a sessão
   velha sobreviveria justamente à mudança que veio encurtá-la. */
export function loadSess(){try{const d=sessionStorage.getItem(AUTH_STORE);return d?JSON.parse(d):null;}catch{return null;}}
export function saveSess(s){try{
  localStorage.removeItem(AUTH_STORE);
  s?sessionStorage.setItem(AUTH_STORE,JSON.stringify(s)):sessionStorage.removeItem(AUTH_STORE);
}catch{}}

/* O TOKEN ENTRA NAS CONSULTAS ANTES DE O REACT DESENHAR, e esta
   linha solta é o que garante isso. Aplicá-lo dentro do efeito que
   retoma a sessão não bastava: efeitos rodam DEPOIS do primeiro
   desenho, e quatro consultas já tinham saído com a chave anônima
   até lá — a auditoria, o vigia do `pendente_meta`, as notas e a
   `os_entrada`. Fechado o anônimo, seriam quatro telas vazias.
   Peguei medindo o cabeçalho de cada consulta no navegador, não
   lendo o código. (04/12/2026) */
usarSessao(loadSess()?.access_token);

/* ENTRAR E CRIAR CONTA moram no src/conta.js desde 27/12/2026 (o
   cadastro passou a ter nome, confirmar senha e validação por e-mail).
   O cadastro continua ABERTO, e toda conta nasce vendo o Pendente e o
   Mapa (gatilho do sql/mapa_padrao.sql — decisão do Bryan, 10/12/2026);
   as outras abas dependem da caixinha de cada uma. */
export async function authRefresh(refresh_token){
  const res=await fetch(SUPABASE_URL+"/auth/v1/token?grant_type=refresh_token",
    {method:"POST",headers:{"apikey":SUPABASE_KEY,"Content-Type":"application/json"},
     body:JSON.stringify({refresh_token})});
  if(!res.ok) return null;
  return res.json();
}

// O access_token dura 1 hora, e até aqui ele só era renovado quando a
// página carregava. Quem deixa a aba aberta a manhã inteira — que é o
// uso normal desta tela — tentava gravar com token vencido e levava
// "JWT expired", uma mensagem que não diz nem o que fazer. Agora toda
// escrita passa por aqui antes.
let renovando=null;
export async function tokenFresco(sess){
  if(!sess?.refresh_token) return sess?.access_token;
  if(sess.expires_at&&sess.expires_at*1000>Date.now()+60000) return sess.access_token;
  // Duas gravações ao mesmo tempo não podem renovar duas vezes: a
  // primeira renovação invalida o refresh_token que a segunda usaria,
  // e a segunda cairia fora sem motivo aparente.
  if(!renovando) renovando=authRefresh(sess.refresh_token).finally(()=>{renovando=null;});
  const novo=await renovando;
  if(!novo?.access_token) throw new Error("Sua sessão expirou. Entre de novo para gravar.");
  sess.access_token=novo.access_token;
  sess.refresh_token=novo.refresh_token;
  sess.expires_at=novo.expires_at;
  usarSessao(novo.access_token);   // senão as 34 consultas seguem com o token vencido
  saveSess(sess);
  return sess.access_token;
}

/* O ID DE DENTRO DO PRÓPRIO TOKEN. Não é conferência de segurança —
   quem confere é o banco; é só para a consulta saber de QUEM é o
   perfil que ela quer. O `sub` do JWT é o id do usuário. */
function idDoToken(tok){
  try{
    const c=JSON.parse(atob(String(tok).split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
    return c?.sub||null;
  }catch{ return null; }
}

/* QUEM É A CONTA DESTA SESSÃO. A sessão guardada é só
   {access_token, refresh_token, expires_at, perfil} — NUNCA teve
   `user`. Sete lugares liam `sess.user`, que é sempre vazio: o
   botão de exportar as fotos julgadas parava em "não achei a sua
   conta" (Bryan, 14/12/2026), e a aba CONVIAS gravava "quem fez" em
   branco desde que nasceu — inclusive o pedido de fotos, que por
   isso entrava na fila como se fosse do robô, atrás dele. Os testes
   não pegavam porque montavam a sessão COM o campo inventado. */
export function idDaSessao(sess){ return idDoToken(sess?.access_token); }

/* ⚠ ESTA CONSULTA FILTRA PELO ID, E O FILTRO NÃO É ENFEITE.
   Ela já leu `perfis?select=...` sem filtro nenhum, confiando na RLS
   devolver uma linha só — e isso era verdade enquanto a única
   política era "cada um lê o próprio perfil".

   Em 04/12/2026 eu acrescentei a política que deixa o ADMIN ler todo
   mundo, para a aba Admin existir, e não vi que esta função dependia
   daquilo. Resultado: para quem é admin a consulta passou a voltar a
   LISTA INTEIRA, o `[0]` pegava a primeira linha qualquer, e o Bryan
   entrou com a senha dele e o site o chamou de Walber — com as
   permissões do Walber. Trocar a identidade de quem entrou é o pior
   defeito que este site pode ter.

   A lição: função que depende de a RLS devolver UMA linha é função
   que quebra calada quando alguém acrescenta uma política. O filtro
   explícito é o que a torna independente disso. */
export async function fetchPerfil(tok){
  /* Duas tentativas, como a da Produção. Pedir uma coluna que não
     existe faz o PostgREST recusar a consulta INTEIRA — e é esta que
     decide se a pessoa entra. Quem ainda não rodou o
     sql/analise_fotos.sql não tem `pode_analise`, e sem este degrau
     o site inteiro pararia de deixar entrar, inclusive quem só usa a
     Produção. */
  const puxar=async sel=>{
    const eu=idDoToken(tok);
    const res=await fetch(SUPABASE_URL+"/rest/v1/perfis?select="+sel+
      (eu?`&id=eq.${eu}`:"")+"&limit=1",{headers:authHeaders(tok)});
    if(!res.ok) return null;
    const j=await res.json().catch(()=>[]);
    /* Sem o id no token (não deveria acontecer) a consulta volta sem
       filtro, e aí uma linha que não é a minha seria pior que erro
       nenhum: melhor não entrar do que entrar como outra pessoa. */
    if(!eu) return null;
    return j?.[0]||null;
  };
  const base="email,nome,pode_producao,pode_importar,pode_cadastro,pode_idg";
  /* As três das abas abertas entram no degrau de cima, e só nele:
     quem ainda não rodou o SQL continua entrando, e o `?? ` abaixo
     devolve o perfil sem elas — com `undefined`, que a tela lê como
     "não pode". Por isso o UPDATE do arquivo marca TRUE para quem já
     existe: senão a equipe perderia abas que já usava. */
  const abas="pode_carteira,pode_etiquetas,pode_mapa";
  /* O degrau ganhou mais um passo com o pode_convias (02/12/2026).
     Mesma razão de sempre: pedir coluna que não existe faz o
     PostgREST recusar a consulta INTEIRA, e é esta que decide se a
     pessoa entra no site. */
  /* Mais um degrau, agora pelo `admin` (04/12/2026). Mesma razão de
     sempre: coluna que não existe faz o PostgREST recusar a consulta
     INTEIRA, e é esta que decide se a pessoa entra no site — quem não
     rodou o sql/admin_acesso.sql continuaria entrando normalmente. */
  /* `visual_novo` (10/12/2026): mesmo degrau, mesma razão. Sem a
     coluna, esta primeira tentativa é recusada e a de baixo entra. */
  /* `pode_projecao` (12/12/2026): mesmo degrau, mesma razão. Sem o
     sql/projecao.sql a primeira tentativa é recusada e a de baixo
     entra — o site abre igual, só sem o botão Projeção. */
  /* `pode_itinerario` (14/12/2026): mesmo degrau, mesma razão. Sem o
     sql/itinerario_caixinha.sql a primeira tentativa é recusada, a de
     baixo entra, e o campo chega `undefined` — que o `veItinerario`
     lê como "segue a Produção", o comportamento de sempre. */
  /* `pode_reincidencias` (16/12/2026): mesmo degrau, mesma razão. Sem
     o sql/reincidencias.sql a primeira tentativa é recusada e a de
     baixo entra — o site abre igual, só sem a aba Reincidências. */
  /* `pode_santo_amaro` (16/12/2026): mesmo degrau, mesma razão. Sem o
     sql/regional.sql a primeira tentativa é recusada e a de baixo entra
     — o site abre igual, só sem a entrada Santo Amaro na lateral. */
  /* PRIMEIRO, `select=*` — e é ele que resolve de vez o problema dos
     degraus. (Bryan, 16/12/2026, depois de rodar o sql/regional.sql:
     "atualizei e rodei o sql, não apareceu".) Os degraus abaixo são
     CUMULATIVOS: a caixinha nova só existia no degrau de cima, junto
     com a das Reincidências, e num banco sem o sql/reincidencias.sql
     esse degrau era recusado e todos os de baixo vinham SEM a caixinha
     Santo Amaro — rodar o SQL dela não adiantava nada. Cada caixinha
     nova passava a depender de todas as anteriores.
     Com `*` o banco devolve as colunas que EXISTEM, sem recusar nada:
     coluna ausente chega `undefined`, que é o mesmo "não pode" de
     sempre. É a linha da própria conta (`id=eq.` do token). Os degraus
     ficam como reserva, se um dia o `*` for recusado. */
  return (await puxar("*"))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin,visual_novo,pode_projecao,pode_itinerario,pode_reincidencias,pode_santo_amaro,"+abas))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin,visual_novo,pode_projecao,pode_itinerario,pode_reincidencias,"+abas))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin,visual_novo,pode_projecao,pode_itinerario,"+abas))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin,visual_novo,pode_projecao,"+abas))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin,visual_novo,"+abas))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin,"+abas))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias,admin"))
      ?? (await puxar(base+",pode_analise,analise_admin,pode_convias"))
      ?? (await puxar(base+",pode_analise,analise_admin"))
      ?? (await puxar(base+",pode_analise"))
      ?? (await puxar(base));
}

/* ════════════════════════════════════════════════════════════
   O PRAZO DA CARTEIRA PASSA A SER O DO CONTRATO

   Até 15/10/2026 a carteira usava o "Tempo Residual" que o GEOCALL
   calcula. Só que o prazo do GEOCALL não é o prazo pelo qual o
   contrato é medido: em REATIVAR LIGAÇÃO DE ÁGUA, por exemplo, o
   GEOCALL dava folga numa OS que já tinha estourado as 24 horas do
   ISAP havia um dia inteiro. Eram 12 serviços perdendo ponto no
   índice com a tela dizendo que estavam bem.

   A regra agora: quem está na régua do ISAP é medido por ela, a
   partir da Data de Competência. Quem não está — FRESAR/RECAPEAR,
   HIDRÔMETRO VAZANDO, SINALIZAÇÃO VIÁRIA, VÁLVULA DE REDE — continua
   com o prazo do GEOCALL, porque prazo do GEOCALL é melhor que prazo
   nenhum. Em 15/10 isso cobria 797 dos 892 serviços da tela (89,3%).

   POR QUE REESCREVER O CAMPO EM VEZ DE CRIAR OUTRO
   "Tempo Residual" é lido pela tabela, pela cor, pela ordenação, pela
   contagem por família e pelos modais. Criar um campo paralelo seria
   a mesma regra escrita em seis lugares — e regra copiada é regra que
   diverge, que já nos mordeu antes. Reescrevendo o campo, todos os
   seis passam a concordar de graça.

   O valor original fica em "Tempo Residual GEOCALL", para conferência.
   ════════════════════════════════════════════════════════════ */
export let REGUA_ISAP = null;     // carregada uma vez, compartilhada

export async function carregarReguaIsap(){
  if (REGUA_ISAP) return REGUA_ISAP;
  try{
    // a régua não é segredo: é a lista de serviços e prazos do contrato
    const r = await fetch(SUPABASE_URL+"/rest/v1/isap_tss?select=tss,tss_busca,indicador,prazo,tipo_prazo",{headers:HEADERS});
    if(!r.ok) return null;
    const lista = await r.json();
    // Mesmo aviso do fetchReguaIsap: exatos mil é corte do PostgREST,
    // e corte aqui faz a carteira medir parte dos serviços pelo prazo
    // do GEOCALL sem nada aparecer na tela.
    if(Array.isArray(lista)&&lista.length===1000)
      console.warn("régua ISAP voltou com exatos 1000 serviços — provavelmente cortada. Paginar esta leitura.");
    const m = new Map();
    for(const x of lista) m.set(x.tss_busca || norm(x.tss), x);
    REGUA_ISAP = m;
    return m;
  }catch{ return null; }
}

export function dataBR(v){
  const m = String(v||"").trim().match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if(!m) return null;
  return new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0));
}
/* `tempo` mora no src/prazo.js: a planilha da carteira precisa do
   MESMO veredito que a tela, e regra copiada é regra que diverge. */
// tempoDays foi REMOVIDA. Ela lia só o componente de dias do Tempo
// Residual (/(-?\d+)d/), então "-22h,20m" — que não tem "d" nenhum —
// virava 0, igual a "-5h,59m" e a todas as outras do mesmo dia. Como
// o sort do JS é estável, as empatadas ficavam na ordem do arquivo e
// a lista parecia ordenada até acabar os dias e recomeçar do zero.
// Na carteira de 02/10, 20 das 112 OS fora do prazo de VAZAMENTO DE
// ÁGUA caíam nisso. Quem ordena agora é minutosResiduais, que soma
// dias, horas e minutos.
export function fmtDate(iso){if(!iso)return"—";try{const d=new Date(iso);return d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});}catch{return iso;}}

/* As entradas de um dia, da tabela os_entrada (sql/os_entrada.sql).

   A primeira versão contava a Data Inserção direto no pendente. A data
   era exata, mas o pendente só tem o que está ABERTO: executada a OS,
   ela some e leva a entrada daquele dia junto — de 266 que entraram em
   24/09 restavam 23. Para contar o que é SOLICITADO, não servia.

   A os_entrada só cresce. Um gatilho no pendente_os registra o par
   (OS, TSS) na primeira vez que ele aparece, e a linha fica mesmo
   depois de a OS sair da carteira.

   Devolve null se a tabela ainda não existe — aí a coluna não aparece
   e o resto da tela segue funcionando. */
/* UM PERÍODO, E O DIA É O PERÍODO DE UM DIA SÓ. A coluna da tela pede
   um dia; a planilha pede um intervalo. São a MESMA busca, com o mesmo
   `origem=neq.inicial` — se fossem duas, um dia a planilha e a tela
   contariam coisas diferentes, e a planilha existe justamente para
   defender o número da tela. (26/11/2026)

   `data_insercao` e `unidade` entram no select por causa da planilha:
   num intervalo, sem a data cada linha perde o dia a que pertence. */
export async function fetchEntradasDoPeriodo(ini,fim){
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+`/rest/v1/os_entrada?origem=neq.inicial`
      +`&data_insercao=gte.${ini}&data_insercao=lte.${fim}`
      +`&select=numero_os,tss,data_insercao,familia,atc,unidade,endereco,bairro,origem`
      /* A ordenação termina numa chave ÚNICA (o par OS+TSS+data é a
         chave primária da tabela). Sem isso o PostgREST devolve as
         páginas em ordem arbitrária e a leitura repete e omite linhas
         — a regra do projeto para toda consulta paginada. */
      +`&order=data_insercao.asc,numero_os.asc,tss.asc`,
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}

/* Com a os_entrada, o número do dia não encolhe mais: executar a OS não
   tira a entrada dela. Por isso saiu daqui a trava de data e o rótulo
   "Ainda abertas" que existiam na versão anterior — eles só faziam
   sentido enquanto a coluna lia o pendente, que esvaziava 92% do dia
   em uma semana. Agora qualquer data vale e quer dizer a mesma coisa. */
export function fmtDiaShort(dia){try{const[y,m,d]=dia.split("-");return`${d}/${m}`;}catch{return dia;}}
export function fmtDiaFull(dia){try{const[y,m,d]=dia.split("-");return`${d}/${m}/${y}`;}catch{return dia;}}

/* ── Biblioteca de coordenadas ────────────────────────────
   Vem do relatorio EXECUÇÕES do GEOCALL, evento "Fim da
   Execução" — onde a turma estava ao terminar o servico. E a
   unica fonte que resolve rua homonima e viela: a coordenada de
   ABERTURA da OS nao serve, porque servico aberto de forma
   administrativa cai num escritorio da Sabesp.

   13 meses de historico: 4.523 ruas e 47.246 enderecos, so de
   baixas dadas no celular (a coluna Mobile do relatorio) — baixa
   feita no PC marca o canteiro ou a casa de quem digitou.

   Ate 8 meses isso morava num JSON dentro do bundle. Com 13 ele
   passou de 1,5 MB, entao virou a tabela coord_rua no Supabase e
   o navegador pede so as ruas do modal que voce abriu. Uma linha
   por rua, com o array de pontos dentro — assim um modal de 300
   OS pede no maximo 300 linhas, e nao esbarra no limite de 1.000
   do PostgREST no meio de um clique.
   ───────────────────────────────────────────────────────── */
// ruaKey -> {p:[...] automatico, m:[...] cadastrado a mao} | null
export const coordCache = new Map();
export async function carregarRuas(chaves){
  const faltam=[...new Set(chaves.filter(Boolean))].filter(k=>!coordCache.has(k));
  if(!faltam.length) return;
  // Lotes de 80 para a URL nao passar de ~4 KB: nome de rua com
  // acento e espaco incha ao ser codificado, e servidor nenhum
  // garante URL longa.
  /* OS LOTES SAEM JUNTOS (02/01/2027): eram um depois do outro, e na aba
     Itinerário quatro lotes levavam 2,5 s no banco de verdade. Lote que
     falha fica fora do cache (tenta de novo depois) e não segura os outros. */
  await emLotes(faltam,80,async lote=>{
    // Nome de rua tem parenteses e ponto ("VIELA QUATRO(HERMOGENES
    // F .L .FILHO)"), que o PostgREST le como sintaxe se vierem
    // soltos. Por isso cada valor vai entre aspas.
    const lista=lote.map(k=>'"'+k.replace(/["\\]/g,m=>"\\"+m)+'"').join(",");
    const filtro="rua=in.("+encodeURIComponent(lista)+")";
    try{
      // As duas tabelas no mesmo ida-e-volta. A manual e pequena e
      // quase sempre volta vazia, mas custa o mesmo tempo que a outra
      // quando vai junto.
      const [auto,mao]=await Promise.all([
        fetch(SUPABASE_URL+"/rest/v1/coord_rua?select=rua,p&"+filtro,{headers:HEADERS}),
        fetch(SUPABASE_URL+"/rest/v1/coord_manual?select=rua,numero,lat,lon,criado_em,origem,extensao_m&"+filtro,{headers:HEADERS}),
      ]);
      if(!auto.ok) throw new Error("coord_rua HTTP "+auto.status);
      if(!mao.ok) throw new Error("coord_manual HTTP "+mao.status);
      for(const d of await auto.json()) coordCache.set(d.rua,{p:d.p,m:[]});
      for(const d of await mao.json()){
        if(!coordCache.get(d.rua)) coordCache.set(d.rua,{p:[],m:[]});
        coordCache.get(d.rua).m.push([d.lat,d.lon,d.numero<0?null:d.numero,d.criado_em,d.origem||"mao",d.extensao_m]);
      }
      // Rua que nenhuma das duas devolveu nao esta na base. Grava o
      // vazio para nao perguntar de novo a cada modal aberto.
      for(const k of lote) if(!coordCache.has(k)) coordCache.set(k,null);
    }catch(e){
      // Falha de rede NAO pode virar "endereco sem base" — seria o
      // mesmo erro silencioso dos robos, so que na tela. Deixa fora
      // do cache para tentar de novo no proximo modal.
      console.warn("coord_rua:",e.message||e);
      return;
    }
  });
}
export function ruaKey(s){
  let r=String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase()
        .replace(/\s+/g," ").trim().replace(/[.,;: ]+$/,"");
  return r.replace(/^AVENIDA\s+/,"AV ").replace(/^PRACA\s+/,"PCA ").replace(/^PCA\.?\s+/,"PCA ")
          .replace(/^TRAVESSA\s+/,"TV ").replace(/^ALAMEDA\s+/,"AL ")
          .replace(/^ESTRADA\s+/,"ESTR ").replace(/^RODOVIA\s+/,"ROD ");
}
const numKey=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toUpperCase().replace(/\s+/g," ").trim().replace(/[.,;: ]+$/,"");

// Tres respostas possiveis, nesta ordem:
//   exato  — a turma ja executou nesse numero. Melhor caso.
//   rua    — a rua esta mapeada, o numero nao. Cai no centro da
//            rua; ja resolve "qual das tres Rua Jequirituba".
//   null   — nao esta na base. Quem chama decide o que fazer.
// A rua e uma NUVEM de pontos, nao um ponto. Medido em agosto: 32%
// das ruas aparecem em dois ou mais lugares separados por mais de
// 800 m — parte disso e avenida comprida, parte e rua homonima de
// verdade, e distancia sozinha nao separa os dois casos. Quem separa
// e o numero. Por isso a busca e sempre pelo ponto cujo numero esta
// mais perto do pedido, e o centro da rua e o ultimo recurso.
export const distM=(a,b)=>{const R=6371000,p1=a[0]*Math.PI/180,p2=b[0]*Math.PI/180,dl=(b[1]-a[1])*Math.PI/180;
  const h=Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));};
// Rua homonima: a regiao tem 8 "RUA QUATRO", e o numero 72 existe em
// tres delas. Quem separa e o SF da OS — ele e o setor da ligacao da
// Sabesp em 99,8% das OS. Os pontos de ligacao (p[5]==="L") trazem o
// setor em p[7]; os de execucao nao sabem o setor.
export function acharCoord(endereco,numero,sf){
  const ent0=coordCache.get(ruaKey(endereco));
  if(!ent0) return null;
  const alvo=parseInt(String(numero??"").replace(/\D/g,""),10);
  const setor=parseInt(String(sf??"").replace(/\D/g,""),10);
  // 1. ligacao da casa, no setor da OS: o caso comum, e o mais certo
  const ligs=(ent0.p||[]).filter(p=>p[5]==="L");
  if(Number.isFinite(alvo)){
    const noNum=ligs.filter(p=>p[2]===alvo);
    const certo=Number.isFinite(setor)?noNum.filter(p=>p[7]===setor):noNum;
    if(certo.length===1){
      // cadastro a mao continua ganhando: se alguem marcou, e porque o automatico errou
      const mm=(ent0.m||[]).find(p=>p[4]!=="osm"&&p[2]===alvo);
      if(mm) return {lat:mm[0],lon:mm[1],tipo:"manual",quando:mm[3]};
      const c=certo[0];
      return {lat:c[0],lon:c[1],tipo:"exato",ligacao:true,sf:c[7],obs:0,desvio:0};
    }
  }
  // 2. Sem a ligacao exata: se a rua existe em mais de um setor, so vale
  //    a nuvem do setor da OS. Os pontos de execucao ficam de fora — nao
  //    da para saber de qual das ruas homonimas eles sao.
  let ent=ent0;
  const setores=new Set(ligs.map(p=>p[7]));
  if(setores.size>1){
    const doSetor=Number.isFinite(setor)?ligs.filter(p=>p[7]===setor):[];
    ent={...ent0,p:doSetor};
  }
  const cad=ent.m||[];
  const mao=cad.filter(p=>p[4]!=="osm"), doMapa=cad.filter(p=>p[4]==="osm");
  // A ordem aqui e a ordem da confianca, e ela e deliberada:
  //   1. pessoa marcou o numero  — se o automatico acertasse,
  //      ninguem teria ido la marcar
  //   2. execucao real da turma   — GPS de quem esteve no local
  //   3. pessoa marcou a rua      — o caso da viela sem mapa
  //   4. mapa do OpenStreetMap    — da a rua certa, nunca o numero
  if(Number.isFinite(alvo)){
    const mm=mao.find(p=>p[2]===alvo);
    if(mm) return {lat:mm[0],lon:mm[1],tipo:"manual",quando:mm[3]};
  }
  const a=acharAuto(ent,alvo);
  if(a) return a;
  const mr=mao.find(p=>p[2]==null);
  if(mr) return {lat:mr[0],lon:mr[1],tipo:"manual-rua",quando:mr[3]};
  const om=doMapa.find(p=>p[2]==null);
  // A extensao vem junto de proposito. O ponto e o meio da rua, e
  // "o meio" so quer dizer alguma coisa em rua curta: a mediana da
  // regiao e 192 m, mas tem avenida e rodovia de dezenas de km na
  // cauda. Numa dessas, o meio pode estar a quilometros da OS —
  // continua sendo a via certa, e nao serve para mandar equipe.
  // Entao a tela avisa em vez de apresentar como resposta pronta.
  if(om) return {lat:om[0],lon:om[1],tipo:"osm",ext:om[5],longa:om[5]>2000};
  return null;
}
function acharAuto(ent,alvo){
  if(!ent?.p?.length) return null;
  if(Number.isFinite(alvo)){
    let melhor=null,dist=Infinity,abaixo=null,acima=null;
    for(const p of ent.p){
      if(p[2]==null) continue;
      const d=Math.abs(p[2]-alvo);
      if(d<dist){dist=d;melhor=p;}
      if(p[2]<=alvo&&(!abaixo||p[2]>abaixo[2])) abaixo=p;
      if(p[2]>=alvo&&(!acima||p[2]<acima[2])) acima=p;
    }
    if(dist===0) return {lat:melhor[0],lon:melhor[1],tipo:"exato",obs:melhor[3],desvio:melhor[4]};
    // Dois numeros conhecidos cercando o pedido: interpolar entre eles
    // erra menos do que grudar no mais proximo. Com 78% dos pontos vindo
    // de UMA leitura de GPS, o erro de uma leitura sozinha e a rua de
    // tras; a interpolacao pelo menos usa duas.
    // So vale se os dois estiverem no MESMO trecho — interpolar entre
    // dois lugares distantes com o mesmo nome de rua seria pior que o
    // problema que resolve.
    if(abaixo&&acima&&abaixo[2]!==acima[2]&&distM(abaixo,acima)<500){
      const t=(alvo-abaixo[2])/(acima[2]-abaixo[2]);
      return {lat:+(abaixo[0]+(acima[0]-abaixo[0])*t).toFixed(6),
              lon:+(abaixo[1]+(acima[1]-abaixo[1])*t).toFixed(6),
              tipo:"interpolado",entre:[abaixo[2],acima[2]],
              obs:abaixo[3]+acima[3],desvio:Math.max(abaixo[4],acima[4])};
    }
    if(melhor) return {lat:melhor[0],lon:melhor[1],tipo:"vizinho",casas:dist,obs:melhor[3],desvio:melhor[4]};
  }
  // Nenhum numero utilizavel: o ponto mais observado da rua.
  const p=ent.p.reduce((a,b)=>(b[3]>a[3]?b:a));
  return {lat:p[0],lon:p[1],tipo:"rua",obs:p[3],desvio:p[4]};
}
export function abrirNoMapa(r){
  const c=acharCoord(r["Endereço"],r["Número"],r["SF"]);
  const url=c
    ? `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}`
    : `https://www.google.com/maps/search/?api=1&query=`+encodeURIComponent(
        [String(r["Endereço"]||"").trim(),r["Número"],r["Bairro"],r["Município"]||"SAO PAULO"]
        .filter(Boolean).join(", "));
  window.open(url,"_blank","noopener,noreferrer");
}

/* ── Observação por serviço ───────────────────────────────
   O que isto resolve não é falta de campo para escrever — é
   informação que hoje mora na cabeça de uma pessoa e sai de
   férias com ela.

   Por isso a nota NÃO fica em balão nem em passar o mouse:
   esses dois só revelam para quem já desconfia que tem algo ali,
   e quem precisa da nota é justamente quem não sabe que ela
   existe. Ela ocupa uma linha inteira embaixo da OS, sempre
   visível, com faixa âmbar na borda.

   A busca é por numero_os, não pelo par com a TSS: quando a OS
   migra de TSS a nota continua aparecendo, dizendo de onde veio.
   ───────────────────────────────────────────────────────── */
// A OS com observacao fica marcada por inteiro — linha e nota
// dentro da mesma moldura ambar. A nota nao e uma coisa ao lado da
// OS, e uma propriedade dela.
// As tags do dia a dia. Para criar uma nova, acrescente aqui: e o
// unico lugar, e o banco de proposito nao limita a lista.
// "data:true" faz o formulario pedir uma data junto; "pessoa:true"
// faz pedir o nome de quem pediu — sem ele a etiqueta nao e salva.
export const TAGS=[
  {id:"OUVIDORIA",     cor:"#f87171"},
  {id:"PRIORIDADE",    cor:"#fb923c", pessoa:true},
  {id:"CONVIAS",       cor:"#60a5fa"},
  {id:"GEOINFRA",      cor:"#a78bfa"},
  {id:"LAJE",          cor:"#e9b949"},
  {id:"AGENDADO",      cor:"#34d399", data:true},
  {id:"CAMINHÃO",      cor:"#2dd4bf"},
  {id:"CARRO PEQUENO", cor:"#94a3b8"},
  /* 24/12/2026: o vistoriador diz com o que o vazamento se resolve —
     caminhão, carro ou moto. As duas primeiras já existiam. */
  {id:"MOTO",          cor:"#f472b6"},
];
const TAG_POR_ID=Object.fromEntries(TAGS.map(t=>[t.id,t]));
export const corDaTag=id=>TAG_POR_ID[id]?.cor||"#94a3b8";

/* ETIQUETAS QUE SÃO DA OS, NÃO DO SERVIÇO.
   *(Bryan, 07/12/2026: "quando uma OS é marcada com a tag convias,
   todas as etapas geradas dessa OS, automaticamente devem ser
   marcadas como convias e também aparecer no painel lateral".)*

   Estas duas dizem quem MANDA NO BURACO — a prefeitura assumiu, ou
   há infraestrutura de terceiro no meio. Isso não é da etapa: se o
   vazamento está travado pela CONVIAS, a reposição que nascer dele
   também está. AGENDADO é a data daquela etapa e PRIORIDADE é quem
   cobrou aquela etapa, e espalhá-las pela OS seria mentira.

   LAJE SAIU DESTA LISTA, e é a diferença que o Bryan apontou:
   *(07/12/2026: "você atribuiu a mesma função para geoinfra e laje,
   geoinfra faz sentido, laje não".)* A laje é um obstáculo físico
   daquele serviço, não um dono do buraco — ela atrapalha quem tem de
   cavar ali e pode não atrapalhar a etapa seguinte. Ela continua no
   TAGS_TRAVA do itinerário, travando o serviço em que foi marcada;
   o que ela não faz é atravessar para os irmãos.

   Por isso as duas listas DEIXARAM de ser iguais: TAGS_TRAVA é o que
   impede despachar um serviço; TAGS_DA_OS é o que vale para a OS
   inteira. LAJE está só na primeira.

   A etiqueta é HERDADA NA LEITURA, não copiada na escrita. Copiar
   exigiria um gatilho no banco, passaria a precisar de uma rodada
   nova toda vez que uma etapa aparecesse, e desmarcar viraria
   desmarcar quatro linhas. Lendo, a etapa que nascer amanhã já
   nasce marcada e não há nada para rodar depois. */
export const TAGS_DA_OS=["CONVIAS","GEOINFRA"];
// As etiquetas de OS que estão em QUALQUER nota desta OS e que esta
// nota ainda não tem. `lista` são todas as notas da mesma OS.
function herdadasDaOS(lista,propria){
  const minhas=new Set(propria?.tags||[]);
  const out=new Set();
  for(const d of lista||[]) if(d!==propria)
    for(const t of d.tags||[]) if(TAGS_DA_OS.includes(t)&&!minhas.has(t)) out.add(t);
  return [...out];
}
export const fmtDia=iso=>{try{const[a,m,d]=String(iso).slice(0,10).split("-");return `${d}/${m}`;}catch{return iso;}};

// Uma etiqueta. "vencido" so existe no AGENDADO: data que ja passou
// quer dizer que a equipe nao foi no dia marcado, e isso e
// justamente o que alguem precisa ver.
export function Etiqueta({id,dia,quem,pequena}){
  const cor=corDaTag(id);
  const vencido=id==="AGENDADO"&&dia&&String(dia).slice(0,10)<new Date().toISOString().slice(0,10);
  return <span title={vencido?"O dia agendado já passou":(quem?`Prioridade passada por ${quem}`:undefined)}
    style={{display:"inline-flex",alignItems:"center",gap:5,padding:pequena?"1px 7px":"2px 9px",
      borderRadius:RAIO,fontSize:pequena?10:10.5,fontWeight:700,letterSpacing:"0.06em",
      whiteSpace:"nowrap",color:vencido?C.red:cor,
      background:vencido?C.redBg:"transparent",
      border:`1px solid ${vencido?C.redBorder:A(cor,"55")}`}}>
    {id}{dia&&<span style={{...numStyle,fontWeight:600,opacity:.95}}>{fmtDia(dia)}</span>}
    {quem&&<span style={{fontWeight:600,opacity:.95}}>{quem}</span>}
  </span>;
}

export const COR_NOTA="#e9b949";
export const FUNDO_NOTA="rgba(233,185,73,0.055)";
// Colunas que lemos de os_nota. prioridade_por pode nao existir ainda
// (sql/os_nota_prioridade.sql): no primeiro 400 a coluna sai da lista e
// nao volta a ser pedida — sem isso a falha derrubaria TODAS as notas,
// que e o oposto do que a nota existe para fazer.
/* AS NOTAS DA REGIONAL MORAM NA `regional_nota`, não na `os_nota`
   (sql/regional.sql): uma etiqueta CONVIAS de Santo Amaro na `os_nota`
   entraria na aba CONVIAS do polo e no robô de fotos. Quem troca a
   tabela é a troca de vista (`usarNotasDe`), no mesmo molde do
   `usarSessao`: todas as leituras e gravações de nota passam por aqui. */
export let NOTA_TAB="os_nota", NOTA_REG=null;
export const filtroNotaReg=()=>NOTA_REG?`&regional=eq.${NOTA_REG}`:"";
let SEL_NOTA="numero_os,tss,nota,autor_nome,autor_email,atualizado_em,endereco,bairro,municipio,familia,tags,agendado_para,prioridade_por";
const SEL_NOTA_ANTIGO=SEL_NOTA.replace(",prioridade_por","");
async function buscaNota(qs){
  let r=await fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select="+SEL_NOTA+filtroNotaReg()+qs,{headers:HEADERS});
  if(!r.ok&&SEL_NOTA!==SEL_NOTA_ANTIGO){
    SEL_NOTA=SEL_NOTA_ANTIGO;
    r=await fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select="+SEL_NOTA+filtroNotaReg()+qs,{headers:HEADERS});
  }
  return r;
}
export const notaCache=new Map();   // numero_os -> [ {tss, nota, autor_nome, atualizado_em} ]
export function usarNotasDe(reg){
  NOTA_TAB=reg?"regional_nota":"os_nota"; NOTA_REG=reg||null;
  notaCache.clear(); cacheNomesPrio=null;
}
export async function carregarNotas(numeros){
  const faltam=[...new Set(numeros.filter(Boolean))].filter(n=>!notaCache.has(n));
  if(!faltam.length) return;
  for(let i=0;i<faltam.length;i+=200){
    const lote=faltam.slice(i,i+200);
    const lista=lote.map(n=>`"${String(n).replace(/["\\]/g,m=>"\\"+m)}"`).join(",");
    try{
      const res=await buscaNota("&numero_os=in.("+encodeURIComponent(lista)+")");
      if(!res.ok) throw new Error("HTTP "+res.status);
      for(const d of await res.json()){
        if(!notaCache.get(d.numero_os)) notaCache.set(d.numero_os,[]);
        notaCache.get(d.numero_os).push(d);
      }
      for(const n of lote) if(!notaCache.has(n)) notaCache.set(n,[]);
    }catch(e){
      // Falha de rede não pode virar "essa OS não tem observação":
      // seria esconder exatamente o que a nota existe para mostrar.
      console.warn("os_nota:",e.message||e);
      return;
    }
  }
}

// Devolve a nota DESTA OS+TSS, e so dela. A nota e do servico, nao
// da OS: quando a OS migra (o vazamento e resolvido e ela vira
// reposicao), a nota do vazamento fica para tras. Antes ela seguia
// a OS para a TSS nova, e a lista de notas so crescia.
// A nota continua sendo só do par exato. O que atravessa a OS são as
// etiquetas de impedimento (TAGS_DA_OS), e elas vêm separadas em
// `herdadas` — misturá-las com as próprias faria a etapa parecer
// marcada por alguém, e ninguém a marcou.
export function acharNota(numeroOS,tss){
  const os=String(numeroOS??"").trim();
  const lista=notaCache.get(os);
  if(!lista?.length) return null;
  const t=String(tss??"").trim();
  const exata=lista.find(d=>String(d.tss).trim()===t);
  const herdadas=herdadasDaOS(lista,exata);
  if(exata) return {...exata,outraTss:null,herdadas};
  // Serviço sem nota própria, mas de uma OS impedida: existe só para
  // carregar a etiqueta. Sem isto ele apareceria limpo na tabela, e
  // quem olha concluiria que dá para despachar.
  if(!herdadas.length) return null;
  return {numero_os:os,tss:t,nota:"",tags:[],herdadas,soHerdada:true};
}
// Nomes já usados na etiqueta PRIORIDADE, para o formulário sugerir.
// Sem isso o mesmo chefe vira ROBERTO, ROBERT e R. SANTOS, e a conta
// por pessoa deixa de fechar.
let cacheNomesPrio=null;
export async function nomesPrioridade(){
  if(cacheNomesPrio) return cacheNomesPrio;
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select=prioridade_por&prioridade_por=not.is.null"+filtroNotaReg(),{headers:HEADERS});
    if(!r.ok) return (cacheNomesPrio=[]);
    const s=new Set();for(const x of await r.json()) if(x.prioridade_por) s.add(String(x.prioridade_por).trim().toUpperCase());
    return (cacheNomesPrio=[...s].sort());
  }catch{ return (cacheNomesPrio=[]); }
}
export async function salvarNota(numeroOS,tss,texto,sess,linha,tags,dia,quem){
  // A nota guarda o proprio endereco. Sem isso ela vira uma linha
  // sem endereco no dia em que a OS sai do pendente — e sai, e e
  // justamente quando alguem vai querer entender o que houve.
  const end=linha?[String(linha["Endereço"]||"").trim(),linha["Número"]].filter(x=>x!==""&&x!=null).join(", "):null;
  const corpo={numero_os:String(numeroOS).trim(),tss:String(tss).trim(),nota:texto.trim()||null,
    tags:tags||[],agendado_para:(tags||[]).includes("AGENDADO")?(dia||null):null,
    // Sempre em caixa alta: é o que faz o painel contar uma pessoa só.
    // Só vai se a coluna existe — senão o POST inteiro seria recusado e
    // ninguém conseguiria gravar nota nenhuma.
    ...(SEL_NOTA.includes("prioridade_por")
      ?{prioridade_por:(tags||[]).includes("PRIORIDADE")?(String(quem||"").trim().toUpperCase()||null):null}:{}),
    autor_nome:sess?.perfil?.nome||null,autor_email:sess?.perfil?.email||null,
    endereco:end||null,bairro:linha?.["Bairro"]||null,
    municipio:linha?.["Município"]||null,familia:linha?.["Família"]||null,
    atualizado_em:new Date().toISOString(),
    ...(NOTA_REG?{regional:NOTA_REG}:{})};
  const manda=async cab=>fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?on_conflict=numero_os,tss",{
    method:"POST",headers:{...cab,"Prefer":"return=minimal,resolution=merge-duplicates"},
    body:JSON.stringify([corpo])});
  // Sem login grava com a chave anonima: quem sabe do impedimento
  // esta no campo e nao tem usuario no sistema.
  if(!sess?.access_token){
    const r=await manda(HEADERS);
    if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    notaCache.delete(String(numeroOS).trim());
    return;
  }
  let res=await manda(authHeaders(await tokenFresco(sess)));
  if(res.status===401&&sess?.refresh_token){sess.expires_at=0;res=await manda(authHeaders(await tokenFresco(sess)));}
  if(!res.ok){
    const txt=await res.text();
    if(res.status===401) throw new Error("Sua sessão expirou. Entre de novo para gravar.");
    throw new Error(`${res.status} ${txt}`);
  }
  notaCache.delete(String(numeroOS).trim());
}

/* ── Padronização da nota ─────────────────────────────────
   Nota é escrita por muita gente diferente, em pressa, às vezes
   pelo celular. Sem padronizar, a mesma informação aparece de
   cinco jeitos e a tabela vira colcha de retalho.

   O que é feito, e é seguro porque é determinístico:
   caixa alta, espaço sobrando removido, espaço antes de vírgula
   e ponto corrigido, pontuação repetida reduzida, ponto final
   garantido, e acento devolvido numa lista fechada de palavras
   do nosso vocabulário.

   O que NÃO é feito, de propósito: correção ortográfica de
   verdade. Corretor automático troca palavra por palavra
   parecida, e numa nota de campo isso muda o significado — "PV"
   viraria "PVC", "SF" viraria "SE". Errar a grafia atrapalha;
   trocar a palavra engana. Por isso a tela mostra exatamente
   como vai ficar gravado, antes de salvar.
   ───────────────────────────────────────────────────────── */
const ACENTOS = {
  NAO:"NÃO",SAO:"SÃO",AGUA:"ÁGUA",POCO:"POÇO",INSPECAO:"INSPEÇÃO",EXECUCAO:"EXECUÇÃO",
  MANUTENCAO:"MANUTENÇÃO",OBSTRUCAO:"OBSTRUÇÃO",DESOBSTRUCAO:"DESOBSTRUÇÃO",
  SUPRESSAO:"SUPRESSÃO",LIGACAO:"LIGAÇÃO",REPOSICAO:"REPOSIÇÃO",PAVIMENTACAO:"PAVIMENTAÇÃO",
  ESCAVACAO:"ESCAVAÇÃO",SITUACAO:"SITUAÇÃO",AUTORIZACAO:"AUTORIZAÇÃO",PROGRAMACAO:"PROGRAMAÇÃO",
  LOCALIZACAO:"LOCALIZAÇÃO",INTERDICAO:"INTERDIÇÃO",LIBERACAO:"LIBERAÇÃO",PERMISSAO:"PERMISSÃO",
  CONCESSIONARIA:"CONCESSIONÁRIA",PROPRIETARIO:"PROPRIETÁRIO",RESPONSAVEL:"RESPONSÁVEL",
  SERVICO:"SERVIÇO",SERVICOS:"SERVIÇOS",ENDERECO:"ENDEREÇO",NUMERO:"NÚMERO",
  VEICULO:"VEÍCULO",CAMINHAO:"CAMINHÃO",MAQUINA:"MÁQUINA",MAQUINARIO:"MAQUINÁRIO",
  NECESSARIO:"NECESSÁRIO",POSSIVEL:"POSSÍVEL",IMPOSSIVEL:"IMPOSSÍVEL",DIFICIL:"DIFÍCIL",
  TRAFEGO:"TRÁFEGO",ONIBUS:"ÔNIBUS",HORARIO:"HORÁRIO",PROXIMO:"PRÓXIMO",PROXIMA:"PRÓXIMA",
  TERCA:"TERÇA",SABADO:"SÁBADO",MES:"MÊS",ATE:"ATÉ",JA:"JÁ",SO:"SÓ",APOS:"APÓS",ALEM:"ALÉM",
  POREM:"PORÉM",TAMBEM:"TAMBÉM",NIVEL:"NÍVEL",CALCADA:"CALÇADA",ARVORE:"ÁRVORE",
  PREDIO:"PRÉDIO",IMOVEL:"IMÓVEL",PROVISORIO:"PROVISÓRIO",PENDENCIA:"PENDÊNCIA",
  HIDROMETRO:"HIDRÔMETRO",VALVULA:"VÁLVULA",TAMPAO:"TAMPÃO",PRESSAO:"PRESSÃO",
  PARALELEPIPEDO:"PARALELEPÍPEDO",TERCEIRO:"TERCEIRO",FERIAS:"FÉRIAS",VOLTARA:"VOLTARÁ",
  SERA:"SERÁ",ESTARA:"ESTARÁ",PRECISARA:"PRECISARÁ",EQUIPE:"EQUIPE",OBRIGATORIO:"OBRIGATÓRIO",
};
export function padronizarNota(txt){
  let t=String(txt??"");
  t=t.replace(/\r\n?/g,"\n").split("\n").map(l=>l.trim()).filter(Boolean).join(" ");
  t=t.replace(/\s+/g," ").trim();
  if(!t) return "";
  t=t.toLocaleUpperCase("pt-BR");
  // Acento devolvido so em palavra inteira: "NAO" vira "NÃO",
  // mas "NAOTAL" fica como esta.
  t=t.replace(/[A-ZÀ-Ü]+/g,p=>ACENTOS[p]||p);
  t=t.replace(/\s+([,.;:!?])/g,"$1");      // espaço antes de pontuação
  t=t.replace(/([,;:])(?=\S)/g,"$1 ");     // falta de espaço depois
  t=t.replace(/(\.{3}|[.?!])(?=[A-ZÀ-Ü])/g,"$1 ");  // frase colada na anterior
  t=t.replace(/\.{3,}/g,"...");            // reticências exageradas
  t=t.replace(/([!?])\1+/g,"$1");          // !!! e ???
  t=t.replace(/\s+/g," ").trim();
  if(/[A-Z0-9ÀÜ)\]]$/.test(t)) t+=".";      // ponto final
  return t;
}

// Todas as notas de uma vez, para o menu lateral e o modal de
// Notas. Paginada como as demais buscas: sem isso o Supabase
// devolveria so as 1000 primeiras e as mais antigas sumiriam sem
// aviso, que e o erro que ja nos mordeu no historico.
export async function fetchTodasNotas(){
  const url=()=>SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select="+SEL_NOTA+filtroNotaReg()+"&order=atualizado_em.desc,numero_os.asc,tss.asc";
  let r=await lerTabela(url());
  if(!r.ok&&SEL_NOTA!==SEL_NOTA_ANTIGO){
    SEL_NOTA=SEL_NOTA_ANTIGO;
    r=await lerTabela(url());
  }
  if(!r.ok) throw new Error("Erro notas "+r.status);
  return r.linhas;
}
export const diaISO=d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);

// "-3d,4h,10m" vira minutos (negativo = fora do prazo). Serve para
// ordenar por urgência de verdade, não pelo texto.
export function minutosResiduais(txt){
  const s=String(txt??"");const neg=s.trim().startsWith("-");
  const g=n=>{const m=s.match(new RegExp("(\\d+)"+n));return m?+m[1]:0;};
  const v=g("d")*1440+g("h")*60+g("m");
  return neg?-v:v;
}
export async function fetchCanteiros(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/canteiro?select=*&order=nome.asc",{headers:HEADERS});
  if(!r.ok) return [];                            // tabela ainda nao criada: segue sem canteiro
  return r.json();
}

// Frentes na ordem em que a operação pensa nelas. OUTROS não entra:
// é o estado de "ainda não definido", não uma frente de verdade.
export const TIPOS_ORD=["VAZAMENTO","LIGAÇÃO","ESGOTO","DESOBSTRUÇÃO","NIVELAMENTO","REPOSIÇÃO","ASFALTO","OBRAS","MOTO"];

export async function salvarEquipe(nome,campos,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+`/rest/v1/equipe?nome=eq.${encodeURIComponent(nome)}`,
    {method:"PATCH",headers:{...cab,"Prefer":"return=representation"},body:JSON.stringify(campos)});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  const j=await r.json();
  return j[0]||null;
}

/* ── Cadastro manual de coordenada ────────────────────────
   Para a viela que o Google nao acha e para a rua que nunca
   teve baixa no celular. O que entra aqui vai para a tabela
   coord_manual, que a carga automatica nunca sobrescreve.
   ───────────────────────────────────────────────────────── */

// Aceita o que o Google Maps entrega de verdade, em qualquer das
// formas: o "-23.749291, -46.703112" do botao direito, a URL da
// barra de enderecos (@lat,lon,17z), e o link de compartilhar
// (!3d...!4d...). Nao adianta exigir um formato so — na pratica
// se cola o que estiver na mao.
export function lerCoord(txt){
  const s=String(txt||"").trim();
  // !3d!4d antes de @: numa URL de lugar, o @ e o centro do mapa
  // e o !3d!4d e o ponto em si. Podem diferir uns 50 m.
  const m=s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
       || s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
       || s.match(/[?&]q=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
       || s.match(/(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)/);
  if(!m) return null;
  return {lat:+m[1],lon:+m[2]};
}
// Mesma caixa do CHECK da tabela. Conferir aqui tambem e de
// proposito: o banco recusaria, mas com uma mensagem de constraint
// que nao ajuda ninguem.
const REGIAO={latMin:-24.2,latMax:-23.3,lonMin:-47.2,lonMax:-46.2};
export function conferirCoord(c){
  if(!c) return "Nao consegui ler uma coordenada nesse texto. Cole algo como -23.749291, -46.703112";
  const dentro=v=>v.lat>=REGIAO.latMin&&v.lat<=REGIAO.latMax&&v.lon>=REGIAO.lonMin&&v.lon<=REGIAO.lonMax;
  if(dentro(c)) return null;
  // O erro mais comum de todos: latitude e longitude trocadas.
  if(dentro({lat:c.lon,lon:c.lat})) return "trocado";
  return `Essa coordenada cai fora da regiao de trabalho (${c.lat}, ${c.lon}). Confira se copiou do lugar certo.`;
}
export function SummaryCard({label,value,color,icon,onClick,ver,nome,title}){
  // No painel o cartão não fecha: só dois colchetes de canto em fio
  // de 1px. E o brilho sai do próprio número, e só do vermelho —
  // moldura brilhando em todo bloco é enfeite, e enfeite em tela de
  // trabalho vira ruído.
  const alerta=color===C.red;
  return <div onClick={onClick} data-cartao={nome} title={title} role={onClick?"button":undefined} style={{flex:1,minWidth:120,background:C.card,
    borderRadius:RAIO,padding:"14px 16px",border:`1px solid ${C.border}`,
    display:"flex",flexDirection:"column",gap:2,cursor:onClick?"pointer":"default",
    position:"relative",overflow:"hidden"}}>
    <><span style={{position:"absolute",top:0,left:0,width:11,height:1,background:color,opacity:.8}}/>
              <span style={{position:"absolute",top:0,left:0,width:1,height:11,background:color,opacity:.8}}/>
              <span style={{position:"absolute",bottom:0,right:0,width:11,height:1,background:C.border}}/>
              <span style={{position:"absolute",bottom:0,right:0,width:1,height:11,background:C.border}}/></>
    <span style={{fontSize:9.5,color:C.textDim,letterSpacing:"0.2em",textTransform:"uppercase"}}>{label}</span>
    {/* `ver`: o cartão abre uma lista, e diz isso — número que parece só
        número ninguém clica. */}
    {ver&&onClick&&<span data-cartao-ver style={{position:"absolute",top:10,right:12,fontSize:11,color:C.textMuted}}>ver ›</span>}
    <div style={{display:"flex",alignItems:"baseline",gap:6}}>
      <span style={{fontSize:30,fontWeight:500,color,...numStyle,
        textShadow:alerta?`0 0 18px ${A(C.red,"55")}`:undefined}}>{value.toLocaleString("pt-BR")}</span>
      </div>
  </div>;
}
export function Check({checked,onChange}){
  return <div onClick={e=>{e.stopPropagation();onChange();}} style={{width:16,height:16,borderRadius:4,flexShrink:0,cursor:"pointer",border:checked?`2px solid ${C.accent}`:"2px solid #475569",background:checked?C.accent:"transparent",display:"flex",alignItems:"center",justifyContent:"center",transition:"all 0.12s"}}>
    {checked&&<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}</div>;
}

export const dateInputStyle = {padding:"4px 8px",borderRadius:6,fontSize:12,fontWeight:600,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,cursor:"pointer",colorScheme:"var(--c-scheme)"};
export const btnTiny={padding:"3px 10px",borderRadius:6,fontSize:11,fontWeight:600,border:`1px solid ${C.border}`,background:"transparent",color:C.textDim,cursor:"pointer"};

/* ── Sidebar ── */
/* Os desenhos do menu do visual novo: traço simples, sem emoji. */
export const ICONE_ABA={
  pendente:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M12 7v5l3.5 2", carteira:"M4 8h16v11H4z|M9 8V5h6v3|M4 13h16",
  etiquetas:"M3 11.5V4h7.5L21 14.5 14.5 21z|M7.5 8.5h.01", mapa:"M12 21s7-6.3 7-11.2A7 7 0 0 0 5 9.8C5 14.7 12 21 12 21z|M12 12a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z",
  producao:"M5 20V11|M12 20V4|M19 20v-6", itinerario:"M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M6 8v5a5 5 0 0 0 5 5h5",
  idg:"M4 17a8 8 0 1 1 16 0|M12 17l4.5-6", analise:"M4 8h3.5l1.5-2h6l1.5 2H20v11H4z|M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  convias:"M6 21L10 3|M18 21L14 3|M12 5v2|M12 11v2|M12 17v2", cadastro:"M4 11l8-7 8 7v9H4z|M10 20v-6h4v6",
  reincidencias:"M4 12a8 8 0 0 1 14-5.3|M18 3v4h-4|M20 12a8 8 0 0 1-14 5.3|M6 21v-4h4",
  lua:"M20 14.5A8 8 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5z", sol:"M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M12 2v2|M12 20v2|M2 12h2|M20 12h2|M5 5l1.4 1.4|M17.6 17.6L19 19|M5 19l1.4-1.4|M17.6 6.4L19 5",
};
export function Icone({d,s=18}){
  return <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>{String(d||"").split("|").map((p,i)=><path key={i} d={p}/>)}</svg>;
}

/* ── Ruas com rede de gás (Comgás) ── */
const GAS_STREETS_RAW = [
  "ALEXANDRE DE GUSMAO","FERREIRA VIANA","PTOLOMEU","LAGRANGE","SETE DE JULHO",
  "AV GUARAPIRANGA","AUGUSTO FERREIRA DE MORAIS","NORA NEY","JOSE RAFAELI","AIMORES",
  "TAPUIAS","MORAIS NAVARRO","SERVIA","NOSSA SENHORA DO SOCORRO","MARCÍLIO DIAS",
  "AV DE PINEDO","AV ATLANTICA","EUCLYDES DA CUNHA","ANTÔNIO FRANCISCO FRANCA",
  "RODRIGUES DAS NEVES","AMARO LUZ","AV DO RIO BONITO","DR BRASILIO MACHADO NETO",
  "OLIVIA GUEDES PENTEADO","AV DANTON JOBIM","AV DR LUIS ARROBA MARTINS",
  "OLAVIO VERGILIO DOS SANTOS","WALDEMAR GOMES LINGOANOTI","MANOEL SOARES SEBASTIAO",
  "JOAO DE PAULO FRANCO","ENG JOSE SALLES","ANGELO BADA","ANGELO SANTI",
  "AV JOAO PAULO DA SILVA","AV INTERLAGOS","MANUEL DE TEFFE","PEDRO SANTALUCIA",
  "AV FELICIANO CORREIA","PLINIO SCHMIDT","AV JAIR RIBEIRO DA SILVA","ARMANDO VIEIRA",
  "AV GREGORIO BEZERRA","AV MATIAS BECK","AV LOURENÇO CABREIRA","MANUEL CALDEIRA",
  "AV PRESIDENTE JOAO GOULART","IZABEL KLEIN ZETTLER","AV PROFESSOR PAPINI",
  "MARTINÓPOLIS","NOSSA SENHORA DO OUTEIRO","PÇA BATISTA BOTELHO",
  "AV SENADOR TEOTÔNIO VILELA","ANTÔNIO LE VOCI","MANUEL MENDES",
  "PROFESSOR ROLDAO DE BARROS","JOAQUIM RODRIGUES DE MORAES","DOMINGOS TARROSO",
  "AV DO ARVOREIRO","ARCHOTE DO PERU","MAMONEIRA","DONA BELMIRA MARIN",
  "AV GRANDE SÃO PAULO","AV PIETRO NARDINI","QUESADA","AV PREFEITO PAULO LAURO",
  "GIUSEPPE TARTINI","RUBEM SOUTO DE ARAÚJO","RUBEN DARIO","PERIPERI",
  "SANTA TERESINHA","AMARO LEITE",
];

// Padroniza o tipo do logradouro antes de comparar. O pendente escreve
// "AVENIDA GUARAPIRANGA" e a lista de gas tem "AV GUARAPIRANGA"; como o
// casamento e por trecho contido, as 20 avenidas e 1 praca da lista (30%
// dela) nunca disparavam alerta. Abreviar dos dois lados resolve sem
// perder a desambiguacao entre rua e avenida de mesmo nome.
function normalizar(str){
  return (str||"").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim()
    .replace(/^AVENIDA\s+/,"AV ")
    .replace(/^PRACA\s+/,"PCA ")
    .replace(/^PCA\.?\s+/,"PCA ")
    .replace(/^TRAVESSA\s+/,"TV ")
    .replace(/^ALAMEDA\s+/,"AL ")
    .replace(/^ESTRADA\s+/,"ESTR ")
    .replace(/^RODOVIA\s+/,"ROD ");
}

export function matchGasStreet(endereco){
  const norm = normalizar(endereco);
  for(const street of GAS_STREETS_RAW){
    const ns = normalizar(street);
    if(norm.includes(ns) || ns.includes(norm)) return street;
  }
  return null;
}

/* ── VISTORIA DE VAZAMENTO (24/12/2026) ────────────────────────
   Substitui as janelinhas uma-por-vazamento de 23/12.

   (Bryan, 24/12/2026: "não ficar repetindo os mesmos anúncios... um
    mini app que o vistoriador loga e vê ele mesmo que tem um novo
    serviço e desse app ele tira as fotos da vistoria"; e sobre o aviso:
    "prefiro que não seja igual ao do gás, seja igual ao que está
    acontecendo com as janelinhas que criamos agora, mas ao invés de ser
    um aviso por vazamento, fica ali o aviso nessa mesma janela, mas ao
    clicar abre as vistorias".)

   UMA janelinha só, no canto de sempre, com quantos vazamentos esperam
   vistoria. Ela NÃO se fecha no navegador de cada um: some quando não
   sobra nenhum esperando — por isso é também a cobrança. O som toca uma
   vez por vazamento e por navegador (`vaz-anunciados-v1`); recarregar a
   página não toca de novo.

   Clicar abre a TELA DAS VISTORIAS (`VistoriaTela`), que é a mesma para
   todo mundo: quem tem a caixinha Vistoria (ou é admin) age — "estou
   indo", fotos, resultado; os outros só leem. A conta e o banco moram
   no src/vistoria.js. O estado só muda pelas rotinas do
   sql/vistoria.sql; sem elas a tela mostra a lista e diz o que falta. */
export const veVistoria = perfil => !!(perfil?.pode_vistoria || perfil?.admin);

/* ── Main ── */
/* ══════════════════════════════════════════════════════════
   PRODUÇÃO POR EQUIPES — aba restrita
   Fonte: tabela `execucao` (Relatório de Dados Operacionais,
   robô das 00:30). Nenhuma coleta nova.
   ══════════════════════════════════════════════════════════ */

export const fmtISO=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
export const diasAtras=n=>{const d=new Date();d.setDate(d.getDate()-n);return fmtISO(d);};

/* A LISTA DE PERMISSÕES MORA AQUI, e em nenhum outro lugar. Ela
   manda em três coisas: no que a tela de login considera "liberado
   para alguma coisa", nas caixinhas da aba Admin e nas do convite.
   Escrita três vezes, uma permissão nova entraria em duas e sumiria
   na terceira sem ninguém perceber — regra copiada é regra que
   diverge. */
export const PERMISSOES=[
  {k:"pode_carteira",t:"Carteira",       d:"a carteira diária por frente"},
  {k:"pode_etiquetas",t:"Etiquetas",     d:"o que fechou, por etiqueta"},
  {k:"pode_mapa",    t:"Mapa",           d:"onde estão os serviços"},
  {k:"pode_producao",t:"Produção",       d:"a aba de execuções por equipe"},
  /* Caixinha própria desde 14/12/2026 (ver `veItinerario`). Quem tem
     VÊ e GRAVA o itinerário — a regra de gravar do banco
     (`grava_operacao()`) passou a olhar esta coluna, no mesmo SQL.
     `opcional`: sem a coluna o Admin esconde a caixinha em vez de
     parar. `soConta`: o convite não conhece a coluna. */
  {k:"pode_itinerario",t:"Itinerário",   d:"o dia de cada equipe — quem tem vê e grava",opcional:true,soConta:true},
  {k:"pode_importar",t:"Importar",       d:"os botões de subir arquivo"},
  {k:"pode_cadastro",t:"Cadastro",       d:"RGI e dados do imóvel"},
  {k:"pode_idg",     t:"IDG / ISAP",     d:"o índice da Sabesp"},
  {k:"pode_analise", t:"Análise",        d:"julgar as fotos das valas"},
  {k:"analise_admin",t:"Análise — pedir",d:"pedir coleta e apagar pedido"},
  {k:"pode_convias", t:"CONVIAS",        d:"o que a prefeitura cobra"},
  {k:"admin",        t:"Admin",          d:"dá acesso aos outros"},
  /* `opcional`: a coluna só existe depois do sql/projecao.sql — sem
     ela a aba Admin lê a lista sem esta caixinha, em vez de parar.
     `soConta`: não entra no convite (a tabela `convite` e a rotina que
     cria o perfil não conhecem a coluna); marca-se na conta, depois. */
  {k:"pode_projecao",t:"Projeção",       d:"o botão que mostra o que estará vencido numa data à frente",opcional:true,soConta:true},
  /* A aba Reincidências (16/12/2026). `opcional` e `soConta` pelos
     mesmos motivos da Projeção: a coluna só existe depois do
     sql/reincidencias.sql, e o convite não a conhece. */
  {k:"pode_reincidencias",t:"Reincidências",d:"as ruas com mais pedidos e reparos de vazamento e esgoto",opcional:true,soConta:true},
  /* O vistoriador de vazamento (24/12/2026). Quem tem age na tela das
     vistorias (estou indo, fotos, resultado); os outros só leem. A trava
     de agir é do banco (sql/vistoria.sql). `opcional` e `soConta` pelos
     motivos de sempre. */
  {k:"pode_vistoria",t:"Vistoria",d:"o vistoriador de vazamento: vê os novos, manda fotos e o resultado",opcional:true,soConta:true},
  /* A regional Santo Amaro (16/12/2026) — uma carteira à parte, que não
     conta no Geral. `opcional` e `soConta` pelos motivos de sempre. A
     trava é do banco (sql/regional.sql): só lê quem tem esta caixinha
     ou é admin. O nome começa com `pode_`, então quem tem SÓ esta
     caixinha é conta liberada e também lê o polo — como toda conta
     criada já lê desde 10/12. */
  {k:"pode_santo_amaro",t:"Santo Amaro",d:"a regional Santo Amaro (ATO 50), vista à parte",opcional:true,soConta:true},
];
/* O Resumo do Dia de HOJE (quem saiu com equipe de manhã). Lança em
   falha: quem chama precisa separar "não li" de "ninguém saiu". Usado
   pelo alerta do dia (Pendente) e pelo Modo TV. */
export async function lerEmRuaDeHoje(){
  const dia=fmtISO(new Date()), out=[];
  for(let de=0;;de+=1000){
    const r=await fetch(SUPABASE_URL+`/rest/v1/em_rua?dia=eq.${dia}&select=numero_os,tss,equipe&order=equipe.asc,numero_os.asc,tss.asc`,
      {headers:{...HEADERS,"Range":de+"-"+(de+999)}});
    if(!r.ok&&r.status!==206) throw new Error("HTTP "+r.status);
    const d=await r.json();
    if(!Array.isArray(d)||!d.length) break;
    out.push(...d);
    if(d.length<1000) break;
  }
  return out;
}

/* O IDG do mês até o dia, pela `idg_periodo` (só responde a quem tem a
   aba IDG — a trava é da view). Usado pelo cartão do Fechamento e pelo
   Modo TV. */
export async function lerIdgDoMes(tok,dia){
  const r=await fetch(SUPABASE_URL+`/rest/v1/rpc/idg_periodo?p_ini=${dia.slice(0,8)}01&p_fim=${dia}`,{headers:tok?authHeaders(tok):{...HEADERS}});
  if(!r.ok) throw new Error(String(r.status));
  const d=await r.json(); if(!Array.isArray(d)) throw new Error("resposta inesperada");
  return d;
}

/* LÊ ATÉ O FIM, de mil em mil. O `in.(...)` com 120 OS parece pequeno,
   mas o que volta não é uma linha por OS: é uma por OS × dia. O
   PostgREST corta em 1.000 devolvendo 200, e o pedaço que sobra vem em
   ordem arbitrária — a regra do CLAUDE.md, que estas duas leituras não
   seguiam. A ordenação termina na chave da tabela, para as páginas não
   repetirem nem pularem linha. Falha continua voltando [], como era. */
export async function lerAteOFim(url,cab=HEADERS){
  // As páginas saem juntas (lerTabela, 02/01/2027). São leituras por
  // lista de OS, que o banco resolve pelo índice: contar o total é barato.
  const r=await lerTabela(url,{...cab});
  return r.ok?r.linhas:[];
}
async function fetchDesfechos(de,ate){
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+`/rest/v1/os_desfecho?select=numero_os,tss,dia,desfecho,equipe&dia=gte.${de}&dia=lte.${ate}&order=dia.asc,numero_os.asc,tss.asc`,
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
