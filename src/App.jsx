import React, { useState, useCallback, useRef, useMemo, useEffect } from "react";
import { MAPA_SETORES, PROJ } from "./data/mapaSetores";
import { tempo } from "./prazo.js";
import { projetar, dataHoraBR, paraCampo } from "./projecao.js";
import { XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Area, AreaChart, ComposedChart, Bar as RBar, Line as RLine } from "recharts";

import { SUPABASE_URL, SUPABASE_KEY, HEADERS, authHeaders, usarSessao } from "./supabase.js";
import { RESULTADOS, VEICULOS, chaveVist, estadoDe, aguardando, restaDe, ordenar, contar, paraAnunciar, linhaDaNota, juntarNota, tagsComVeiculo, linhaDaCarteira, temLinhaDeVistoria, lerVistorias, acatar, concluir, lerFotos as lerFotosVist, assinarFotos as assinarFotosVist, subirFoto as subirFotoVist, apagarFoto as apagarFotoVist, situacaoPush, ligarPush, desligarPush, ehIOS } from "./vistoria.js";
import { validarCadastro, entrarComSenha, criarConta as criarContaNoBanco, reenviarConfirmacao, confirmarCodigo, lerRetornoDoEmail } from "./conta.js";
import { lerRobos, parados as robosParados, fraseDoRobo, duracaoRobo, horaRobo } from "./robos.js";
import { distribuir, gruposDaRota } from "./itinerarioDistribuir.js";
import { criarRede } from "./itinerarioRede.js";
import { pacoteValido, prepararPacote, montarRanking, ordenarRanking, detalheDaRua, gerarPlanilhaReincidencias,
         mesesAntes, dataBR as diaReinc, mesBR as mesReinc, GRUPOS as GRUPOS_REINC, DESFECHOS as DESFECHOS_REINC,
         JANELA_TRECHO }  from "./reincidencias.js";
import SETORES_VIZINHOS from "./data/setoresVizinhos.json";

/* O `xlsx` PESA ~870 KB e é usado em quatro cliques: três importações
   de planilha e a exportação das Etiquetas. Como `import` estático, no
   topo do arquivo, ele ia no pacote principal — todo mundo que abre o
   site pagava o download por uma biblioteca que a maioria nunca usa.
   Agora entra por `import()` no momento do clique, como o exceljs já
   fazia desde 27/11. Medido: o pacote principal caiu de 1,49 MB para
   o que o build mostra agora. (07/12/2026) */
let _XLSX=null;
async function lerXLSX(){ if(!_XLSX) _XLSX=await import("xlsx"); return _XLSX; }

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
const fetch=async(url,opt)=>{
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
import { fetchConviasCasos, fraseDaFalha, fetchConviasCaso, ordenarEtapas, criarEtapa, apagarEtapa, salvarOrdem, moverOS,
         fetchConviasFotos, assinarConvias, subirFotoConvias, apagarFotoConvias,
         pedirFotosConvias, fetchPedidosConvias, casarFotosComEtapas,
         fetchConviasRobo, porqueVolta, varrerConviasAgora,
         fetchRelatorio, salvarRelatorio, salvarRelatorioFotos, salvarNotaModelo,
         partirEndereco, imprimirRelatorio } from "./convias.js";

// A sessao do login precisa chegar la no fundo, no modal de OS, e
// so para saber se aparece o lapis de cadastrar coordenada. Passar
// de mao em mao atravessaria dois componentes que nao tem nada a
// ver com isso (Dashboard e FamilyRow), entao vai por contexto.
const SessaoCtx = React.createContext(null);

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
const TSS_PARA_GRUPO={};
TSS_JUNTAS.forEach(g=>g.membros.forEach(m=>{TSS_PARA_GRUPO[m]=g.nome;}));
const grupoDaTss=t=>TSS_PARA_GRUPO[String(t??"").trim()]||String(t??"").trim();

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
const SUBGRUPOS={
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
const SUB_POR_FAMILIA={};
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
const FONTE_UI  = "var(--f-ui)";
const FONTE_NUM = "var(--f-num)";
const numStyle  = {fontFamily:FONTE_NUM,fontVariantNumeric:"tabular-nums",letterSpacing:"var(--f-num-ls)"};
const RAIO      = "var(--raio)";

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
const EXCLUDED_TSS = [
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
const tssLiberada = tss => TSS_LIBERADAS.some(x => norm(x) === norm(tss));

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
function familiaTssVisivel(familia,tss){
  const fam=String(familia||"").trim(), t=String(tss||"").trim();
  if(!tssValida(t)) return false;          // lixo do GEOCALL nunca passa
  if(tssLiberada(t)) return true;          // serviço nosso vence as exclusões
  if(tssDeVerificacao(t)) return false;
  if(EXCLUDED_DISPLAY.includes(fam)) return false;
  if(EXCLUDED_TSS.includes(t)) return false;
  return true;
}
const VALID_ATCS = [923, 929, 299];
// A sigla existe para a lateral recolhida: sem emoji, era o unico
// conteudo do item e a barra ficava com caixas em branco.
const UNITS = [
  { id:"geral", label:"Geral", atc:null, sigla:"GE" },
  { id:"interlagos", label:"Interlagos", atc:923, sigla:"IN" },
  { id:"grajau", label:"Grajaú", atc:929, sigla:"GR" },
  { id:"embu", label:"Embu-Guaçu", atc:299, sigla:"EG" },
];
const UNIT_TO_HISTORICO = { geral: null, interlagos: "Interlagos", grajau: "Grajau", embu: "Embu-Guacu" };

const LIGACAO_AGUA_TSS = [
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
const norm = s => String(s ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toUpperCase()
  .replace(/\s+/g," ")
  .trim()
  .replace(/[.,;:\s]+$/,"");
// Chave real de um item de carteira: a OS sozinha NÃO identifica o trabalho.
// Uma mesma OS carrega várias TSS (o serviço original gera etapas novas com
// o mesmo número), e cada par OS+TSS entra e sai da carteira por conta própria.
const osKey = r => String(r.numero_os||"").trim()+"|"+norm(String(r.tss||"").trim());
const LIGACAO_AGUA_TSS_NORM = LIGACAO_AGUA_TSS.map(norm);
const matchTssLigacao = tss => LIGACAO_AGUA_TSS_NORM.includes(norm(tss||""));

// Famílias que compõem cada frente
const VAZAMENTO_FAMILIAS = [
  'OUTROS SERVIÇOS DE ÁGUA',
  'RAMAL DE ÁGUA',
  'REDE DE ÁGUA',
  'VAZAMENTO DE ÁGUA',
];
const CAVALETE_FAMILIAS = [
  'CAVALETE',
  'HIDRÔMETRO',
  'OUTROS SERVIÇOS DE CAVALETE',
  'REATIV/RELIG/RESTAB',
  'SUPRESSÃO A PEDIDO',
];
const ESGOTO_FAMILIAS = [
  'CONSERTO DE ESGOTO',
  'LIGAÇÃO DE ESGOTO',
  'OUTROS SERVIÇOS DE ESGOTO',
  'PI, PV, TL',
];
const REPOSICAO_FAMILIAS = [
  'REPOSIÇÃO',
  'OUTROS SERVIÇOS DE REPOSIÇÃO',
];

const VAZAMENTO_FAMILIAS_NORM = VAZAMENTO_FAMILIAS.map(norm);
const CAVALETE_FAMILIAS_NORM = CAVALETE_FAMILIAS.map(norm);
const ESGOTO_FAMILIAS_NORM = ESGOTO_FAMILIAS.map(norm);
const REPOSICAO_FAMILIAS_NORM = REPOSICAO_FAMILIAS.map(norm);
// As TSS de asfalto já estavam escritas no subgrupo ASFALTO da família
// REPOSIÇÃO. Reaproveitadas aqui para a frente ASFALTO do itinerário:
// sem isso, tudo que é REPOSIÇÃO cai na frente REPOSIÇÃO e a equipe de
// asfalto nunca recebe serviço na sugestão.
const TSS_ASFALTO_NORM = new Set(
  ((SUBGRUPOS["REPOSIÇÃO"]||[]).find(g=>g.nome==="ASFALTO")?.tss||[]).map(norm));
const matchTssAsfalto = tss => TSS_ASFALTO_NORM.has(norm(tss||""));
const matchFamiliaVazamento = fam => VAZAMENTO_FAMILIAS_NORM.includes(norm(fam||""));
const matchFamiliaCavalete = fam => CAVALETE_FAMILIAS_NORM.includes(norm(fam||""));
const matchFamiliaEsgoto = fam => ESGOTO_FAMILIAS_NORM.includes(norm(fam||""));
const matchFamiliaReposicao = fam => REPOSICAO_FAMILIAS_NORM.includes(norm(fam||""));

// Mapa frente → famílias (para familiaBreakdown)
const FRENTE_FAMILIAS = {
  "VAZAMENTO": VAZAMENTO_FAMILIAS,
  "CAVALETE": CAVALETE_FAMILIAS,
  "MANUTENÇÃO ESGOTO": ESGOTO_FAMILIAS,
  "REPOSIÇÃO": REPOSICAO_FAMILIAS,
};

const FRENTES = {
  "VAZAMENTO":       r => matchFamiliaVazamento(r.familia),
  "CAVALETE":        r => matchFamiliaCavalete(r.familia) && !matchTssLigacao(r.tss),
  "MANUTENÇÃO ESGOTO": r => matchFamiliaEsgoto(r.familia),
  "LIGAÇÃO ÁGUA":    r => matchTssLigacao(r.tss),
  "REPOSIÇÃO":       r => matchFamiliaReposicao(r.familia),
};
const FRENTE_ORDER = ["VAZAMENTO","CAVALETE","MANUTENÇÃO ESGOTO","LIGAÇÃO ÁGUA","REPOSIÇÃO"];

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
const isGloballyExcludedTss = tss => EXCLUDED_TSS_GLOBAL_NORM.has(norm(tss||""));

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
const C = Object.fromEntries(Object.keys(C_ANTIGO).map(k=>[k,"var(--c-"+k.replace(/[A-Z]/g,m=>"-"+m.toLowerCase())+")"]));
let VISUAL_NOVO = false;
const A = (cor,hex)=>{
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
function aplicarVisual(novo,tema){
  VISUAL_NOVO=!!novo;
  const r=document.documentElement;
  if(novo){ r.dataset.visual="novo"; r.dataset.tema=tema==="claro"?"claro":"escuro"; }
  else{ delete r.dataset.visual; delete r.dataset.tema; }
}
/* O VISUAL NOVO É O DE TODO MUNDO (Bryan, 10/12/2026: "pode aplicar
   para todos"). O de sempre continua inteiro no código e na folha de
   estilo, e dá para voltar a ele NESTE navegador abrindo o site com
   `?visual=antigo` no endereço (e `?visual=novo` desfaz). A escolha
   fica guardada. Para voltar o site inteiro, é trocar o `true` do
   fim desta função. */
function visualDaqui(){
  try{
    const q=new URLSearchParams(location.search).get("visual");
    if(q==="antigo"||q==="novo") localStorage.setItem("pt-visual",q);
    if(localStorage.getItem("pt-visual")==="antigo") return false;
  }catch{}
  return true;
}
const VISUAL_DAQUI = visualDaqui();
function lerTema(){try{return localStorage.getItem("pt-tema")==="claro"?"claro":"escuro";}catch{return "escuro";}}

/* ── Storage ── */
function saveLocal(obj){try{localStorage.setItem("sabesp-filters-v1",JSON.stringify(obj));}catch{}}
function loadLocal(){try{const d=localStorage.getItem("sabesp-filters-v1");return d?JSON.parse(d):null;}catch{return null;}}
function cacheRows(rows,updatedAt){try{localStorage.setItem("sabesp-cache-v2",JSON.stringify({rows,updatedAt}));}catch{}}
/* O CACHE VOLTA SEM A MARCA DO PRAZO, e isso conserta um número velho
   com cara de novo. O `aplicarPrazoIsap` reescreve o "Tempo Residual"
   contra o relógio daquele instante e carimba a linha com `__regua`
   para não recalcular duas vezes; o `cacheRows` grava as linhas JÁ
   reescritas. Lendo de volta, o carimbo fazia a função pular tudo, e a
   contagem regressiva que aparecia era a do momento em que o cache foi
   escrito — horas ou dias antes, com a tela dizendo só "usando dados
   em cache". É o mesmo defeito da coluna Entradas em 30/11: número
   velho encostado em número novo, sem nada dizendo qual é qual.
   Limpando a marca e devolvendo o valor do GEOCALL, a conta é refeita
   contra o agora. (07/12/2026) */
function loadCache(){try{
  const d=localStorage.getItem("sabesp-cache-v2");
  if(!d) return null;
  const c=JSON.parse(d);
  for(const r of c?.rows||[]){
    if(!r||!r.__regua) continue;
    if(r["Tempo Residual GEOCALL"]!==undefined) r["Tempo Residual"]=r["Tempo Residual GEOCALL"];
    delete r.__regua; delete r.__indicador; delete r.__prazoIsap;
  }
  return c;
}catch{return null;}}

/* ── Supabase API ── */
/* A CARTEIRA PODE SER LIDA PELA METADE, e esta função confere.

   Quem grava a carteira (o robô, e a importação manual daqui) faz três
   passos separados: apaga tudo, insere em lotes de 500, e só no fim
   escreve o `pendente_meta` com a hora e o total. Não é uma operação
   só. Quem ler no meio recebe 0, 500 ou 920 linhas conforme o segundo
   — e tudo isso volta com HTTP 200.

   O `total_rows` sempre veio nesta consulta e nunca foi usado. É ele
   a testemunha: o número de linhas lidas tem de ser o que o gravador
   disse ter gravado. Não batendo, espera e lê de novo — a troca leva
   um ou dois segundos. Continuando a não bater depois de quatro
   leituras, devolve `incompleta` e quem chama NÃO troca a carteira da
   tela por ela.

   O caso que isto pega de verdade não é a corrida de dois segundos, é
   o gravador morrer entre o apagar e o último lote: aí a tabela fica
   com 500 de 920 até a próxima rodada, e a tela mostrava esses 500
   como a carteira, com as contagens todas "certas" para 500 linhas.

   A testemunha é lida de novo em cada tentativa: lendo o meta antes da
   troca e as linhas depois, a primeira leitura acusa diferença e a
   segunda fecha. (08/12/2026) */
async function fetchRows(){
  let ultimo=null;
  for(let tentativa=1;tentativa<=4;tentativa++){
    const metaRes = await fetch(SUPABASE_URL+"/rest/v1/pendente_meta?id=eq.1&select=updated_at,total_rows",{headers:HEADERS});
    const meta = await metaRes.json();
    const updatedAt = meta[0]?.updated_at || null;
    const allRows = [];
    let from = 0, pageSize = 1000;
    while(true){
      const res = await fetch(SUPABASE_URL+"/rest/v1/pendente_os?select=dados&order=id.asc",{headers:{...HEADERS,"Range":from+"-"+(from+pageSize-1)}});
      if(!res.ok && res.status !== 206) throw new Error("Erro "+res.status);
      const data = await res.json();
      if(!data?.length) break;
      data.forEach(r=>allRows.push(r.dados));
      if(data.length < pageSize) break;
      from += pageSize;
    }
    // Sem total gravado (banco antigo, meta ilegível) não há o que
    // conferir: segue como sempre foi, em vez de travar a tela.
    const esperado=Number(meta[0]?.total_rows);
    const semTestemunha=meta[0]?.total_rows==null||!Number.isFinite(esperado);
    ultimo={ rows: allRows, updatedAt, esperado: semTestemunha?null:esperado,
             incompleta: !semTestemunha && esperado!==allRows.length };
    if(!ultimo.incompleta) return ultimo;
    if(tentativa<4) await new Promise(r=>setTimeout(r,2500));
  }
  return ultimo;
}
const avisoIncompleta=d=>`Carteira incompleta no servidor: ${d.rows.length} de ${d.esperado} serviços — o robô pode estar gravando.`;

/* ── REGIONAIS À PARTE ─────────────────────────────────────
   (Bryan, 16/12/2026: "mais uma regional ao pendente, porém essa
    ficará separada em tudo, ela nem deverá contar no geral, será uma
    vista separada, por enquanto só com a aba pendente... se chamará
    Santo Amaro, e quem pode visualizar eu decido nas caixinhas".)

   O recorte é o ATO 50 do mesmo relatório que o robô já baixa (ele
   escreveu "SF 50" e corrigiu: "é o ATO 50"). A carteira mora em
   tabelas PRÓPRIAS (sql/regional.sql): `regional_os`, `regional_meta`,
   `regional_historico` e `regional_nota`. Nada dela passa pela
   `pendente_os`, então o Geral, o Mapa, o Itinerário, a coluna
   Entradas, a foto diária e o CONVIAS não a enxergam — sem ninguém
   precisar lembrar de filtrar.

   A TRAVA É DO BANCO: só lê quem tem a caixinha `pode_santo_amaro` (ou
   é admin). Aqui a caixinha só decide se a entrada aparece na lateral.
   OUTRA REGIONAL: uma linha nesta lista, a caixinha no banco e a
   linha dela no `regras.js` do robô. */
const REGIONAIS=[
  { id:"santo_amaro", label:"Santo Amaro", sigla:"SA", caixinha:"pode_santo_amaro", ato:50 },
];
/* Quem vê a regional. A caixinha AUSENTE (o sql/regional.sql ainda não
   rodou) esconde a entrada até para o admin: sem as tabelas, ela só
   abriria um erro. */
function veRegional(perfil,reg){
  if(!perfil||!reg) return false;
  const v=perfil[reg.caixinha];
  if(v===undefined||v===null) return false;
  return !!v||!!perfil.admin;
}
/* A mesma conferência do `fetchRows` (carteira lida pela metade), com a
   testemunha da regional. Devolve também o MOTIVO quando não há
   carteira, porque "não instalado", "ainda não gravada" e "sem acesso"
   pedem coisas diferentes de quem está olhando. */
async function fetchRegional(reg){
  let ultimo=null;
  for(let tentativa=1;tentativa<=4;tentativa++){
    const mr=await fetch(SUPABASE_URL+`/rest/v1/regional_meta?regional=eq.${reg}&select=updated_at,total_rows`,{headers:HEADERS});
    if(!mr.ok){
      const t=await mr.text().catch(()=>"");
      if(mr.status===404||/PGRST205|42P01/.test(t)) return {rows:null,motivo:"ausente"};
      if(mr.status===401||mr.status===403) return {rows:null,motivo:"sessao"};
      throw new Error("Erro "+mr.status);
    }
    const meta=(await mr.json())[0]||null;
    if(!meta) return {rows:null,motivo:"vazia"};
    const rows=[];let de=0;const ps=1000;
    while(true){
      const r=await fetch(SUPABASE_URL+`/rest/v1/regional_os?regional=eq.${reg}&select=dados&order=id.asc`,{headers:{...HEADERS,"Range":de+"-"+(de+ps-1)}});
      if(!r.ok&&r.status!==206) throw new Error("Erro "+r.status);
      const d=await r.json();
      if(!d?.length) break;
      for(const x of d) rows.push(x.dados);
      if(d.length<ps) break;
      de+=ps;
    }
    const esperado=Number(meta.total_rows);
    ultimo={rows,updatedAt:meta.updated_at,esperado,incompleta:Number.isFinite(esperado)&&esperado!==rows.length};
    if(!ultimo.incompleta) return ultimo;
    if(tentativa<4) await new Promise(r=>setTimeout(r,2500));
  }
  return ultimo;
}
/* A LINHA É DESTA REGIONAL? A mesma regra do robô (`linhaDaRegional`
   no robo-geocall/regras.js), para a importação manual gravar
   exatamente o que o robô gravaria: ATC do polo nunca é da regional; o
   ATO tem de ser o dela (vazio não é zero nem cinquenta); e o serviço
   passa pela regra do polo — liberado vence tudo, excluído fica fora,
   "VERIFICAR ..." fica fora. */
function linhaDaRegional(r,reg){
  if(VALID_ATCS.includes(Number(r["ATC"]))) return false;
  const ato=String(r["ATO"]??"").trim();
  if(ato===""||Number(ato)!==reg.ato) return false;
  const tss=String(r["TSS"]||"").trim();
  if(tssLiberada(tss)) return true;
  if(EXCLUDED_TSS.includes(tss)) return false;
  if(/^VERIFICAR\s/i.test(tss)) return false;
  return true;
}
/* A IMPORTAÇÃO MANUAL DA REGIONAL (Bryan, 16/12/2026: "quero poder
   importar manualmente sto amaro também"). Uma transação só, pela
   mesma `regional_trocar` do robô; o banco confere que a conta tem
   Importar E a caixinha da regional. Devolve {n} ou {erro}. */
async function importarRegional(reg,linhas,H,arquivo){
  if(!linhas.length) return {vazio:true};
  let res;
  try{
    res=await fetch(SUPABASE_URL+"/rest/v1/rpc/regional_trocar",{method:"POST",headers:H,
      body:JSON.stringify({p_regional:reg.id,p_linhas:linhas,p_total:linhas.length,p_arquivo:arquivo||null})});
  }catch(e){ return {erro:"sem conexão com o banco"}; }
  const t=await res.text().catch(()=>"");
  if(res.ok) return Number(t)===linhas.length?{n:linhas.length}:{erro:`o banco respondeu ${t.slice(0,40)} para ${linhas.length} linhas`};
  if(res.status===404||/PGRST202/.test(t)) return {erro:"a importação da regional ainda não está no banco (rode o sql/regional.sql de novo)"};
  if(/42501/.test(t)||res.status===401||res.status===403) return {erro:"esta conta não pode importar "+reg.label+" (precisa de Importar e da caixinha "+reg.label+")"};
  let msg=t; try{msg=JSON.parse(t).message||t;}catch{}
  return {erro:String(msg).slice(0,200)};
}
/* O retrato de cada dia da regional, na MESMA forma da
   `pendente_historico` — o gráfico da Pendente lê sem saber a
   diferença. A coluna `unidade` vem "Santo Amaro"; o gráfico é chamado
   com a unidade "geral", que soma tudo o que vier. */
async function fetchRegionalHistorico(reg){
  const todas=[];let de=0;const ps=1000;
  while(true){
    const r=await fetch(SUPABASE_URL+`/rest/v1/regional_historico?regional=eq.${reg}&select=dia,unidade,familia,no_prazo,fora_prazo,total&order=dia.asc,unidade.asc,familia.asc`,
      {headers:{...HEADERS,"Range":de+"-"+(de+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    for(const x of d) todas.push(x);
    if(d.length<ps) break;
    de+=ps;
  }
  return todas;
}
/* AS ENTRADAS DA REGIONAL (sql/regional_entrada.sql) — a coluna
   Entradas de Santo Amaro. O mesmo desenho da `os_entrada` do polo,
   numa tabela DELA: um gatilho na `regional_os` anota cada serviço na
   primeira vez que ele aparece, e a anotação fica depois que ele sai.
   (Bryan, 16/12/2026: "para adicionarmos quantos entraram na aba
   pendente de santo amaro, o que precisamos?" — "pode fazer então".)

   Devolve null se a tabela não existe ou a leitura falhou: aí a coluna
   não aparece, como no polo — zero seria uma afirmação falsa. */
async function fetchEntradasRegional(reg,dia){
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+`/rest/v1/regional_entrada?regional=eq.${reg}&data_insercao=eq.${dia}`
      +`&select=numero_os,tss,data_insercao,familia,atc,endereco,bairro,origem`
      // com o dia fixo, OS + TSS fecham a chave primária
      +`&order=numero_os.asc,tss.asc`,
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
/* O DIA EM QUE A ANOTAÇÃO COMEÇOU. Até ele (inclusive) o número é
   INCOMPLETO: o que entrou e já saiu da carteira antes disso nunca foi
   visto. Sai do próprio dado (a primeira anotação), não de uma data
   escrita à mão. */
async function fetchEntradaRegionalInicio(reg){
  const r=await fetch(SUPABASE_URL+`/rest/v1/regional_entrada?regional=eq.${reg}&select=registrado_em&order=registrado_em.asc&limit=1`,{headers:HEADERS});
  if(!r.ok) return null;
  const t=(await r.json())?.[0]?.registrado_em;
  return t?diaISO(new Date(t)):null;
}
/* CONTAR AS ENTRADAS DE UM DIA, por família e por família+TSS. Uma
   função só para o polo e para a regional — cada um passa o seu filtro
   (`aceita`). Regra copiada é regra que diverge. */
function contarEntradas(linhas,aceita){
  const porFam=new Map(),porTss=new Map(),lista=[];
  for(const e of linhas){
    if(!aceita(e)) continue;
    const tss=String(e.tss||"").trim();
    const f=String(e.familia||"").trim();
    porFam.set(f,(porFam.get(f)||0)+1);
    // chave por familia+TSS: a mesma TSS aparece em mais de uma
    // familia, e a chave so pelo nome fazia as duas somarem a
    // contagem cheia, cada uma mostrando o total da outra junto.
    const k=f+"\u0000"+tss;
    porTss.set(k,(porTss.get(k)||0)+1);
    lista.push(e);
  }
  return {porFam,porTss,lista,total:lista.length,
    aproximadas:lista.filter(e=>e.origem==="foto").length};
}
// Pagina de 1000 em 1000 como as demais buscas.
// Sem isso o Supabase devolve so as 1000 primeiras linhas e, como a ordem
// e dia.asc, quem fica de fora sao os dias MAIS RECENTES — o grafico
// simplesmente parava de crescer. Com ~46 linhas por dia, o corte chegou
// em 08/09/2026, quando o historico passou de 24 dias.
/* Série de entradas por dia/família/unidade, da v_entrada_serie.
   Tem a mesma forma da pendente_historico de propósito: o gráfico já
   filtra aquela por unidade e família, e assim as duas séries passam
   pelo mesmo filtro. */
/* PAGINADA, e isso não é zelo: a view tem uma linha por dia × família ×
   unidade e já passou de 1.500. O PostgREST corta em 1.000 por resposta
   e não avisa — devolve 200 com o pedaço. Sem o Range, o gráfico ficava
   com um recorte arbitrário da série: em 02/10 o VAZAMENTO aparecia com
   2 entradas (só Embu-Guaçu) em vez de 39, porque as linhas de
   Interlagos e Grajau caíam fora do corte. O order existe pelo mesmo
   motivo: sem ele o Postgres não promete ordem entre as páginas, e a
   paginação passa a poder repetir e pular linha. */
async function fetchEntradaSerie(){
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_entrada_serie?select=dia,unidade,familia,entradas,aproximadas&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;   // view não criada: o gráfico volta ao que era
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* Série de SAÍDAS por dia/família/unidade, da v_execucao_serie.
   Mesma forma da v_entrada_serie de propósito — as duas passam pelo
   mesmo filtro de unidade e família do gráfico.

   Paginada e com ordenação única, pelo mesmo motivo da irmã: o
   PostgREST corta em 1.000 e não avisa, e sem `order` as páginas
   podem repetir e pular linha (CLAUDE.md, PostgREST). */
async function fetchExecucaoSerie(token,desde){
  const cab=token?authHeaders(token):HEADERS;
  const out=[];let from=0;const ps=1000;
  const piso=desde?"&dia=gte."+desde:"";   // ver `pisoDaSerie`
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_execucao_serie?select=dia,unidade,familia,executados,nao_executados"+piso+"&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;   // view não criada: o gráfico volta ao que era
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* O MOVIMENTO DA CARTEIRA — entradas e saídas medidas entre duas
   fotos, pela v_carteira_movimento.

   Existe porque a conta não fechava: o Bryan somou carteira − saíram
   + entraram e deu 83 de diferença. Os três números vinham de três
   fontes com universos diferentes. Aqui entrada e saída saem da MESMA
   fonte que o saldo — as fotos —, e a identidade fecha por
   construção. (sql/carteira_movimento.sql explica a conta inteira.)

   De `authenticated`, como a irmã: a aba Produção é restrita. */
async function fetchMovimento(token){
  const cab=token?authHeaders(token):HEADERS;
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_carteira_movimento?select=dia,unidade,familia,entraram,sairam,saiu_executado,saiu_nao_executado,saiu_outro_motivo&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* A PRODUÇÃO DO DIA, pela v_producao_dia — a série que o Bryan pediu
   em 19/11/2026, e que substitui o movimento no gráfico.

   A diferença é o que cada barra significa. O movimento comparava
   duas fotos, então o serviço que entrava e era executado no mesmo
   dia não aparecia em foto nenhuma e sumia da barra de executados:
   em 16/11, com VAZAMENTO, a tela mostrava 10 num dia em que a
   produção por equipe era muito maior. Aqui cada barra é datada pelo
   PRÓPRIO FATO — entrou na data de criação, executado na data de
   execução —, então aquele serviço entra nas duas, como deve.

   A quarta barra, `sumiram`, é o que a regra não cobre: o serviço que
   sai da carteira sem baixa nenhuma. Sem ela a carteira encolhe
   sozinha no gráfico e a conta não fecha.

   Devolve null se a view não existir, e aí a aba volta ao movimento
   de antes — é o desfazer, sem precisar reverter o site. */
/* POR QUE A SÉRIE NÃO VEIO. Antes a leitura devolvia `null` para tudo,
   e a aba trocava CALADA para o desenho antigo — que conta outra
   coisa (só o que saiu entre duas fotos). Em 11/12/2026 o Bryan
   comparou o gráfico com o relatório do período e deu 36 contra 39,
   sem nada na tela dizendo que o gráfico era o antigo. Plano B mudo
   esconde plano A quebrado, pela terceira vez neste projeto.

   "ausente" é o desfazer de 19/11 (view derrubada de propósito);
   o resto é defeito e a tela tem de dizer qual. */
async function motivoDaSerie(r){
  let cod="",msg="";
  try{const j=await r.clone().json(); cod=String(j?.code||""); msg=String(j?.message||"");}catch{/* corpo que não é JSON */}
  if(r.status===404||cod==="PGRST205"||cod==="42P01") return {tipo:"ausente"};
  if(cod==="57014"||cod==="PGRST003"||r.status===502||r.status===503||r.status===504||/statement timeout/i.test(msg)) return {tipo:"demora"};
  if(r.status===401||cod==="PGRST301"||/jwt/i.test(msg)) return {tipo:"sessao"};
  return {tipo:"outro",detalhe:(cod||("HTTP "+r.status))+(msg?" — "+msg:"")};
}
async function fetchProducaoDia(token,desde){
  const cab=token?authHeaders(token):HEADERS;
  /* UMA LEITURA SÓ, pela `producao_dia_serie` (sql/producao_dia_leve.sql).
     Medido no banco de verdade em 11/12/2026: cada página de mil
     refaz a view inteira (2,7 a 8,7 s, contra o limite de 8 s) e eram
     sete em fila — uma que estourasse derrubava a série e o gráfico
     caía na contagem antiga. A função devolve tudo num pedido. É GET,
     para ganhar a segunda chance do `fetch` quando o banco demora.

     O DESFAZER ESTÁ AQUI: sem a função (404 / PGRST202) segue o
     caminho de páginas, abaixo. Qualquer OUTRA falha dela é devolvida
     com o motivo e NÃO cai nas páginas — se um pedido não passou,
     sete piores não vão passar. */
  {
    const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/producao_dia_serie"+(desde?"?p_desde="+desde:""),{headers:cab});
    if(r.ok){
      const d=await r.json();
      if(Array.isArray(d)) return d;
      return {falha:{tipo:"outro",detalhe:"a função respondeu num formato inesperado"}};
    }
    let cod=""; try{cod=String((await r.clone().json())?.code||"");}catch{/* corpo que não é JSON */}
    if(!(r.status===404||cod==="PGRST202"||cod==="42883")) return {falha:await motivoDaSerie(r)};
  }
  /* AS PÁGINAS, SEM O CORTE POR DATA. O corte (`pisoDaSerie`) entrou
     em 10/12 para pedir menos páginas, e a medida de 11/12 mostrou o
     contrário do que eu esperava: com o filtro de data a página levou
     8,7 s, e sem ele 2,7 s — o banco empurra o filtro para dentro da
     view e escolhe um caminho pior. Aqui vêm mais páginas, cada uma
     dentro do limite; o que é anterior à primeira foto o gráfico
     ignora, como sempre ignorou. */
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_producao_dia?select=dia,unidade,familia,entraram,executados,nao_executados,sumiram,baixa_chegou&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return {falha:await motivoDaSerie(r)};
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
/* A LISTA de quem sumiu num dia — o cartão que abre ao clicar na
   faixa cinza.

   Existe porque "sumiram 6" é um número que ninguém consegue checar.
   Com a OS na mão dá para abrir no GEOCALL e ver o motivo — e se a
   maioria tiver baixa lá e não aqui, o defeito é do robô de
   execuções, não do gráfico. Um dia só, então não precisa paginar. */
async function fetchSumiram(token,dia){
  const cab=token?authHeaders(token):HEADERS;
  const r=await fetch(SUPABASE_URL+
    `/rest/v1/v_producao_sumiram?dia=eq.${dia}`+
    "&select=unidade,familia,numero_os,tss,ultima_foto,dias_na_carteira"+
    "&order=dias_na_carteira.desc,numero_os.asc,tss.asc",{headers:cab});
  if(!r.ok&&r.status!==206) return null;
  return await r.json();
}
/* O SALDO CONTADO DA MESMA FOTO que o movimento, pela v_carteira_foto.

   Existe porque, com o movimento já no ar, a conta ainda errava por
   pouco: 743 − 206 + 238 dava 775 e a tela mostrava 772. A entrada e a
   saída estavam certas; a linha azul é que vinha da pendente_historico,
   que conta SERVIÇOS, enquanto o movimento conta OS — a foto diária
   guarda uma linha por OS e perde o segundo serviço da mesma OS. O
   buraco varia de 5 a 24 por dia, e o erro na tela era a variação dele.
   (sql/carteira_foto.sql tem a medição inteira.)

   Mesma forma da pendente_historico, de propósito: o gráfico só troca
   a fonte. Devolve null se a view não existir — e aí a aba volta a ser
   o que era, com a conta errando de novo, em vez de ficar sem gráfico.

   De `authenticated`, como as irmãs: a aba Produção é restrita. */
/* O PRIMEIRO DIA QUE O GRÁFICO DA PRODUÇÃO CONSEGUE DESENHAR.
   As barras são penduradas nos dias da série de SALDO (a foto da
   carteira; sem ela, o histórico): dia que não está no saldo não vira
   coluna. Depois da carga do histórico (07/12/2026) as séries de
   execução passaram a começar em agosto/2025, mais de um ano antes da
   primeira foto — e cada página de mil linhas pedida ao PostgREST
   refaz a view INTEIRA no banco. Pedir do primeiro dia do saldo em
   diante não muda um número do gráfico e corta as páginas que ninguém
   ia ver. Sem saldo nenhum devolve "" e a série vem inteira, como
   antes. */
function pisoDaSerie(foto,historico){
  const base=foto?.length?foto:historico;
  if(!base?.length) return "";
  let m="";
  for(const r of base){const d=String(r.dia||"").slice(0,10); if(d&&(!m||d<m)) m=d;}
  return /^\d{4}-\d{2}-\d{2}$/.test(m)?m:"";
}

async function fetchCarteiraFoto(token){
  const cab=token?authHeaders(token):HEADERS;
  const out=[];let from=0;const ps=1000;
  for(;;){
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_carteira_foto?select=dia,unidade,familia,no_prazo,fora_prazo,total&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return null;
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
    from+=ps;
  }
  return out;
}
async function fetchHistorico(){
  const allRows=[];let from=0;const ps=1000;
  while(true){
    const res=await fetch(SUPABASE_URL+"/rest/v1/pendente_historico?select=dia,unidade,familia,no_prazo,fora_prazo,total&order=dia.asc,unidade.asc,familia.asc",
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) throw new Error("Erro historico "+res.status);
    const data=await res.json();
    if(!data?.length) break;
    allRows.push(...data);
    if(data.length<ps) break;
    from+=ps;
  }
  return allRows;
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
async function fetchTssToFamiliaMap(){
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
async function fetchDiarioOS(dia){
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
/* ── Desde quando a OS está na carteira ──────────────────────
   O pendente do GEOCALL é uma foto do agora: não diz há quanto
   tempo a OS está lá. Quem sabe é a nossa própria série diária.

   Não trazemos a série inteira para o navegador — pedimos ao
   banco só as OS que entraram DEPOIS da data escolhida, que é um
   punhado, e o resto se resolve com um Set. Trazer tudo seria
   dezenas de milhares de linhas para responder uma pergunta que
   cabe num filtro do Postgres.
   ───────────────────────────────────────────────────────────── */
async function fetchEntradaDesde(dia){
  const os=[];let from=0;const ps=1000;
  while(true){
    const res=await fetch(SUPABASE_URL+`/rest/v1/v_os_entrada?entrou_em=gte.${dia}&select=numero_os&order=numero_os.asc`,
      {headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206){
      const txt=await res.text().catch(()=>"");
      if(res.status===404||/v_os_entrada/.test(txt))
        throw new Error("a view v_os_entrada ainda não existe no banco — rode sql/entrada_carteira.sql");
      throw new Error("HTTP "+res.status);
    }
    const data=await res.json();
    if(!data?.length)break;
    os.push(...data.map(r=>String(r.numero_os??"").replace(/\D/g,"")));
    if(data.length<ps)break;
    from+=ps;
  }
  // Primeiro dia guardado: antes disso a pergunta não tem resposta,
  // e é melhor a tela avisar do que fingir que tem.
  let primeiroDia=null;
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_os_entrada?select=primeiro_dia_da_serie&limit=1",{headers:{...HEADERS}});
    if(r.ok)primeiroDia=(await r.json())?.[0]?.primeiro_dia_da_serie??null;
  }catch{}
  return{osSet:new Set(os.filter(Boolean)),primeiroDia};
}

// Execuções confirmadas (relatório Dados Operacionais / Registro de Falhas).
// Fonte da verdade do que foi EXECUTADO — o que sai da carteira sem estar
// aqui saiu por outro motivo (cancelamento, erro de base, encerramento).
//
// Duas origens possíveis, na ordem:
//   v_execucao_publica  — só numero_os, tss, dia. É o que a Carteira
//                         precisa, e é o que sobra para o anon depois
//                         da etapa 2 de sql/producao.sql.
//   execucao            — a tabela cheia, enquanto a etapa 2 não roda.
// A ordem importa: sem o fallback, aplicar a etapa 2 quebraria a
// coluna Baixas silenciosamente.
let FONTE_EXEC=null;
async function fetchExecucao(diaIni,diaFim){
  const tentar=async fonte=>{
    const allRows=[];let from=0;const ps=1000;
    while(true){
      const res=await fetch(SUPABASE_URL+`/rest/v1/${fonte}?dia=gte.${diaIni}&dia=lte.${diaFim}&select=numero_os,tss,dia&order=dia.asc,numero_os.asc,tss.asc`,{headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) return null;
      const data=await res.json();
      if(!data?.length)break;
      allRows.push(...data);
      if(data.length<ps)break;
      from+=ps;
    }
    return allRows;
  };
  for(const fonte of (FONTE_EXEC?[FONTE_EXEC]:["v_execucao_publica","execucao"])){
    const r=await tentar(fonte);
    if(r){FONTE_EXEC=fonte;return r;}
  }
  return [];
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
function loadSess(){try{const d=sessionStorage.getItem(AUTH_STORE);return d?JSON.parse(d):null;}catch{return null;}}
function saveSess(s){try{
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
async function authRefresh(refresh_token){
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
async function tokenFresco(sess){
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
function idDaSessao(sess){ return idDoToken(sess?.access_token); }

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
async function fetchPerfil(tok){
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
/* QUEM VÊ O ITINERÁRIO. A aba nasceu pendurada na caixinha Produção;
   o Bryan liberou Produção para uma conta e o Itinerário veio junto
   (14/12/2026: "separa"). Agora tem caixinha própria,
   `perfis.pode_itinerario`. O DESFAZER ESTÁ AQUI: no banco que ainda
   não tem a coluna o campo chega `undefined` e a aba segue a Produção,
   como sempre — a ordem de rodar o SQL e publicar o site não importa.
   `false` é resposta ("não vê"); só a AUSÊNCIA cai na Produção. */
function veItinerario(perfil){
  if(!perfil) return false;
  return perfil.pode_itinerario===undefined||perfil.pode_itinerario===null
    ? !!perfil.pode_producao : !!perfil.pode_itinerario;
}
// Detalhe da produção. Usa a view quando existe (soma no banco, não no
// navegador); se ela não existe ainda, lê a tabela e soma aqui.
async function fetchProducao(tok,diaIni,diaFim){
  const H={...authHeaders(tok)};
  const puxar=async(rota,sel,ord)=>{
    const out=[];let from=0;const ps=1000;
    while(true){
      // order é obrigatório junto com Range: sem ele o PostgREST devolve
      // as páginas em ordem arbitrária, e a mesma consulta repete e omite
      // linhas entre uma página e outra. Tem de ser uma ordem ÚNICA — se
      // duas linhas empatam, elas podem trocar de lado no meio da leitura.
      const res=await fetch(SUPABASE_URL+`/rest/v1/${rota}?dia=gte.${diaIni}&dia=lte.${diaFim}&select=${sel}&order=${ord}`,{headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206){const t=await res.text();throw new Error(res.status+" "+t.slice(0,160));}
      const data=await res.json();
      if(!data?.length)break;
      out.push(...data);
      if(data.length<ps)break;
      from+=ps;
    }
    return out;
  };
  /* `municipio` entra na ordem porque a view agrupa por SEIS colunas
     (dia, equipe, tss, tse, atc, municipio) e a ordenação só citava
     cinco: duas linhas que diferem apenas no município empatam, e
     linha empatada troca de página no meio da leitura quando o período
     passa de mil linhas. A ordem tem de terminar na chave inteira do
     agrupamento. (07/12/2026) */
  const ordem="dia.asc,equipe.asc,tss.asc,tse.asc,atc.asc,municipio.asc";
  /* Três tentativas, da melhor para a pior, porque cada uma depende de
     uma versão diferente do banco:

     1. com `os_lista` — é ela que enche a aba "OS executadas" do Excel,
        e só existe depois do sql/producao_os_lista.sql;
     2. sem ela — a view de antes, que soma no banco. A aba nova some e
        o resto da Produção continua igual;
     3. a tabela crua — soma no navegador. É pesado, mas é o que mantém
        a aba de pé se a view não existir.

     Sem o degrau 2, quem ainda não rodou o SQL novo cairia direto no
     degrau 3 e a Produção ficaria lenta sem nenhum motivo visível. */
  try{
    const v=await puxar("v_producao_detalhe","dia,equipe,tss,tse,atc,municipio,qtd,os_distintas,os_lista",ordem);
    return {rows:v,agregado:true,temOS:true};
  }catch(e1){
    try{
      const v=await puxar("v_producao_detalhe","dia,equipe,tss,tse,atc,qtd,os_distintas",ordem);
      return {rows:v,agregado:true,temOS:false};
    }catch(e2){
      const t=await puxar("execucao","dia,equipe,tss,tse,atc,municipio,numero_os",
                          "dia.asc,numero_os.asc,tss.asc");
      return {rows:t.map(r=>({...r,qtd:1,os_distintas:1,os_lista:[r.numero_os]})),
              agregado:false,temOS:true};
    }
  }
}

/* EXECUTADO SEM NUNCA TER PASSADO PELA CARTEIRA.
   É o grupo que explica a diferença entre o painel de baixo (produção)
   e o gráfico (movimento de carteira): serviço que abriu e foi baixado
   entre duas fotos, então a equipe trabalhou e a carteira nunca soube
   que ele existiu. A conta mora na `v_producao_fora_carteira`
   (sql/producao_fora_carteira.sql).

   Devolve NULL — e não erro — quando a view não existe. Assim o site
   continua inteiro em quem ainda não rodou o SQL, e o cartão
   simplesmente não aparece. É também o botão de desfazer: um
   DROP VIEW tira o cartão da tela sem tocar no código. */
async function fetchForaCarteira(tok,diaIni,diaFim){
  const H={...authHeaders(tok)};
  const out=[];let from=0;const ps=1000;
  try{
    while(true){
      const res=await fetch(SUPABASE_URL+
        `/rest/v1/v_producao_fora_carteira?dia=gte.${diaIni}&dia=lte.${diaFim}`+
        // O `dia_tem_foto` É PARTE DA CONTA, não enfeite: o filtro lá
        // embaixo (foraFiltrada) tira por ele os dias em que o robô não
        // tirou o retrato. Sem pedi-lo aqui, o campo chega `undefined`,
        // `undefined !== false` é verdadeiro e a trava não remove nada —
        // foi o que aconteceu até 07/12/2026, e só apareceu quando o
        // histórico de 2025 entrou e o cartão marcou 100%.
        `&select=dia,atc,equipe,familia,numero_os,tss,tse,dia_tem_foto`+
        `&order=dia.asc,numero_os.asc,tss.asc`,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) return null;   // view ausente ou sem permissão
      const d=await res.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
      from+=ps;
    }
    return out;
  }catch{ return null; }
}

/* ABERTOS E BAIXADOS NO PERÍODO, agregado por família e equipe.
   Da v_producao_periodo (sql/producao_periodo.sql).

   SÃO DOIS LADOS INDEPENDENTES, de propósito: `tipo='aberto'` é
   datado pela inserção e `executado`/`nao_executado` pelo dia da
   baixa. O serviço aberto em 20/11 e executado em 25/11 conta na
   execução da semana e não na abertura. As duas colunas não têm de
   fechar entre si.

   Vem AGREGADA porque a tela tem de ser instantânea ao marcar e
   desmarcar família: um mês inteiro com todas as famílias são 4.785
   linhas agrupadas contra 18.537 cruas. O detalhe serviço a serviço
   é buscado só no clique da planilha, pelas duas funções abaixo.

   Devolve NULL — e não erro — quando a view não existe, igual à
   fetchForaCarteira: aí o botão simplesmente não aparece e o resto da
   aba continua inteiro em quem ainda não rodou o SQL. É também o
   desfazer: um DROP VIEW tira o botão da tela sem reverter o site.
   (02/12/2026) */
async function fetchProducaoPeriodo(tok,ini,fim){
  const H={...authHeaders(tok)};
  const out=[];let from=0;const ps=1000;
  try{
    while(true){
      const res=await fetch(SUPABASE_URL+
        `/rest/v1/v_producao_periodo?data=gte.${ini}&data=lte.${fim}`+
        `&select=tipo,data,familia,tss,atc,equipe,qtd`+
        /* Ordem que termina única na própria chave do agrupamento.
           Sem ordem única junto com Range, o PostgREST repete e omite
           linhas entre páginas — a regra do projeto. */
        `&order=data.asc,tipo.asc,familia.asc,tss.asc,atc.asc,equipe.asc`,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) return null;   // view ausente ou sem permissão
      const d=await res.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
      from+=ps;
    }
    return out;
  }catch{ return null; }
}

/* AS ASPAS NO in.() NÃO SÃO ENFEITE.
   A família "PI, PV, TL" TEM VÍRGULA, e a vírgula é o separador do
   `in.()`. Sem aspas o PostgREST parte o nome em três pedaços que não
   existem, devolve 200 e simplesmente não traz essas linhas — medido
   em 02/12/2026: 147 linhas somem caladas num mês. Com aspas, 200 e
   as 147 vêm. Erro que não dá erro é o pior tipo. */
const filtroFamilias = fams =>
  (!fams || !fams.size) ? ""
  : "&familia=in.(" + [...fams].map(f=>encodeURIComponent(`"${f}"`)).join(",") + ")";

/* O DETALHE, serviço a serviço, para as abas de conferência da
   planilha. Buscado só no clique e já filtrado pelas famílias
   marcadas: nas quatro de água, um mês dá 998 + 1.024 linhas. Sai
   direto das mesmas duas fontes que alimentam a view agregada, para
   não haver uma terceira versão da mesma regra. */
async function fetchDetalhePeriodo(tok,ini,fim,fams){
  const H={...authHeaders(tok)};
  const ff=filtroFamilias(fams);
  const puxar=async(rota,campos,ordem)=>{
    const out=[];let from=0;const ps=1000;
    while(true){
      const res=await fetch(SUPABASE_URL+`/rest/v1/${rota}&select=${campos}&order=${ordem}`+ff,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!res.ok&&res.status!==206) throw new Error("Não consegui ler o detalhe ("+res.status+").");
      const d=await res.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
      from+=ps;
    }
    return out;
  };
  const [abertos,baixas]=await Promise.all([
    puxar(`os_entrada?origem=neq.inicial&data_insercao=gte.${ini}&data_insercao=lte.${fim}`,
          "data_insercao,numero_os,tss,familia,atc,unidade,bairro,endereco",
          "data_insercao.asc,numero_os.asc,tss.asc"),
    puxar(`v_execucao_final?dia=gte.${ini}&dia=lte.${fim}`,
          "dia,numero_os,tss,familia,equipe,executado,resultado,atc,bairro,logradouro",
          "dia.asc,numero_os.asc,tss.asc"),
  ]);
  return {abertos,baixas};
}

// O IDG. A view v_idg já devolve o veredito calculado no banco — a conta
// é a da Sabesp, decifrada da planilha ISAP e conferida linha a linha
// (ver ANALISE_IDG_ISAP.md). Aqui é só leitura.
//
// Pagina de propósito: um mês passa de 4 mil linhas e o PostgREST corta
// em mil DEVOLVENDO 200. Já nos mordeu uma vez, no gráfico de entradas.
async function fetchIdg(tok,diaIni,diaFim){
  const H=authHeaders(tok);
  /* UMA LEITURA SÓ, pela `idg_periodo` (sql/idg_periodo.sql).
     O caminho de baixo pede a view de mil em mil linhas, e o
     PostgREST refaz a view INTEIRA a cada pedido — um mês são cinco
     ou seis execuções da mesma conta pesada em cima da `execucao`,
     que ficou cinco vezes maior em 07/12. A função devolve o período
     num pedido só (um jsonb, que o corte de mil linhas não alcança).
     É GET de propósito: leitura que demora ganha a segunda chance do
     `fetch` lá de cima; POST não ganharia.
     O DESFAZER ESTÁ AQUI: sem a função (404 / PGRST202) segue o
     caminho de sempre. Qualquer OUTRA falha é mostrada, e não
     engolida — o laço de baixo tentava de novo com outras colunas a
     cada tropeço, e um soluço do banco virava a aba relida quatro
     vezes. (Bryan, 10/12/2026: "a aba do IDG também está lerda") */
  {
    const r=await fetch(SUPABASE_URL+`/rest/v1/rpc/idg_periodo?p_ini=${diaIni}&p_fim=${diaFim}`,{headers:H});
    if(r.ok){ const d=await r.json(); if(Array.isArray(d)) return d; }
    else{
      const t=await r.text();
      if(!(r.status===404||/PGRST202|42883/.test(t))){
        if(/57014|statement timeout/.test(t)) throw new Error("o banco demorou para responder. Tente de novo em alguns segundos; não há nada quebrado.");
        throw new Error(r.status+" "+t.slice(0,160));
      }
    }
  }
  const BASE="numero_os,cod_tss,tss,dia,equipe,resultado,executado,familia,bairro,atc,indicador,prazo,tipo_prazo,tempo_atendimento,veredito,data_competencia,data_execucao";
  // `no_espelho` só existe depois do sql/isap_espelho.sql. Pedir uma
  // coluna que não existe faz o PostgREST recusar a consulta inteira —
  // então a primeira tentativa pede, e a segunda não. Sem isso, quem
  // ainda não rodou o SQL vê a aba quebrada em vez de ver o número.
  const puxar=async(rota,sel)=>{
    const out=[];let from=0;const ps=1000;
    for(;;){
      const r=await fetch(SUPABASE_URL+`/rest/v1/${rota}?select=${sel}`+
        // cod_tss entra na ordenação porque (dia, numero_os) NÃO é único:
        // uma OS com duas etapas no mesmo dia empata, e linhas empatadas
        // podem trocar de página no meio da leitura.
        `&dia=gte.${diaIni}&dia=lte.${diaFim}&order=dia.asc,numero_os.asc,cod_tss.asc`,
        {headers:{...H,"Range":from+"-"+(from+ps-1)}});
      if(!r.ok&&r.status!==206){const t=await r.text();throw new Error(r.status+" "+t.slice(0,160));}
      const d=await r.json();
      if(!d?.length)break;
      out.push(...d);
      if(d.length<ps)break;
      from+=ps;
    }
    return out;
  };
  // v_idg_seguro só devolve linha para quem tem pode_idg — a trava mora
  // no banco, porque esconder a aba na tela não protege uma view que a
  // chave do navegador alcança. Enquanto o sql/isap_acesso.sql não rodar,
  // cai na v_idg comum.
  for(const rota of ["v_idg_seguro","v_idg"]){
    for(const sel of [BASE+",no_espelho",BASE]){
      try{ return await puxar(rota,sel); }catch(e){}
    }
  }
  throw new Error("não consegui ler o IDG — falta rodar sql/isap_regua.sql e sql/isap_execucao.sql");
}

// A régua: qual frente e qual prazo de cada serviço. Serve para projetar
// a carteira ABERTA — o serviço que ainda não foi baixado mas já passou
// do prazo é um "fora" contratado, que entra no índice no dia em que for
// executado. É isso que permite enxergar antes da Sabesp enviar.
async function fetchReguaIsap(tok){
  const r=await fetch(SUPABASE_URL+"/rest/v1/isap_tss?select=cod_tss,tss,tss_busca,indicador,prazo,tipo_prazo",
    {headers:authHeaders(tok)});
  if(!r.ok)throw new Error("régua ISAP: "+r.status);
  const d=await r.json();
  /* O PostgREST corta em 1.000 DEVOLVENDO 200, e esta leitura não
     pagina. Hoje a régua tem algumas centenas de serviços, então
     funciona — mas no dia em que passar de mil, parte dos serviços
     deixaria de ter prazo de contrato e passaria a ser medida pelo
     prazo do GEOCALL, calada. Exatamente mil linhas é o sinal de que
     foi cortado: não prova, mas é o único aviso de graça que existe.
     (07/12/2026) */
  if(Array.isArray(d)&&d.length===1000)
    console.warn("régua ISAP voltou com exatos 1000 serviços — provavelmente foi cortada pelo PostgREST. Paginar esta leitura.");
  return d;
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
let REGUA_ISAP = null;     // carregada uma vez, compartilhada

async function carregarReguaIsap(){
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

// "-392d,21h,9m" — o mesmo formato que o GEOCALL manda, para a tela,
// a ordenação e o robô continuarem falando a mesma língua.
function textoResidual(min){
  const neg = min < 0, a = Math.abs(min);
  const d = Math.floor(a/1440), h = Math.floor((a%1440)/60), m = a%60;
  const partes = [];
  if(d) partes.push(d+"d");
  if(d||h) partes.push(h+"h");
  partes.push(m+"m");
  return (neg?"-":"")+partes.join(",");
}

function dataBR(v){
  const m = String(v||"").trim().match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if(!m) return null;
  return new Date(+m[3], +m[2]-1, +m[1], +(m[4]||0), +(m[5]||0));
}

/* Idempotente de propósito: roda no carregamento, no cache e no refresh,
   e a linha já tratada carrega a marca. Sem isso, um segundo passe
   recalcularia sobre o valor já recalculado. */
function aplicarPrazoIsap(rows){
  const regua = REGUA_ISAP;
  if(!regua || !Array.isArray(rows)) return rows;
  const agora = new Date();
  for(const r of rows){
    if(r.__regua) continue;
    const ref = regua.get(norm(r["TSS"]||""));
    const comp = dataBR(r["Data de Competência"]);
    if(!ref || !comp){ r.__regua = "GEOCALL"; continue; }
    const unidadeMin = ref.tipo_prazo === "DC" ? 1440 : 60;
    /* QUANTO FALTA, EM TEMPO DE RELÓGIO — E O +1 NÃO É ENGANO.
       A conta da Sabesp é: tempo = floor(decorrido/unidade), e é
       DENTRO enquanto tempo <= prazo. Conferido na planilha deles:
       dos 107 serviços com tempo EXATAMENTE igual ao prazo, 107
       entraram como dentro do prazo, e prazo+1 é sempre fora.

       Ou seja, "prazo de 7 dias" quer dizer até o fim do 7º dia —
       o serviço só vira fora quando entra no 8º. Então o instante em
       que ele estoura é competência + (prazo+1) unidades, e é para
       lá que a contagem regressiva tem de correr.

       Isso faz o zero daqui cair no mesmo instante em que o veredito
       do índice vira FORA, e os minutos saem reais. Duas versões
       anteriores erraram: a primeira truncava e enchia a coluna de
       "0m" sem minuto quebrado; a segunda corria para prazo*unidade e
       pintava de vermelho 92 serviços que a Sabesp ainda conta como
       dentro do prazo. */
    const restam = (Number(ref.prazo)+1)*unidadeMin - Math.floor((agora - comp)/60000);
    r["Tempo Residual GEOCALL"] = r["Tempo Residual"];
    r["Tempo Residual"] = textoResidual(restam);
    r.__regua = "IDG";
    r.__indicador = ref.indicador;
    r.__prazoIsap = `${ref.prazo}${ref.tipo_prazo==="DC"?" dias":"h"}`;
  }
  return rows;
}

/* O PRAZO ANDA COM O RELÓGIO, E A TELA TEM DE ANDAR JUNTO.

   O `aplicarPrazoIsap` faz a conta contra o instante em que a carteira
   foi carregada, e carimba a linha para não refazer. Até 08/12/2026 era
   só isso: entre uma carga e outra — uma hora, com o robô em dia — a
   contagem regressiva ficava congelada. Com o robô parado (17 e
   18/11/2026, dois dias) a TV ligada continuava mostrando de verde o
   serviço que tinha estourado horas antes, e os três números de capa
   contavam como "no prazo" o que já estava fora. É o defeito de
   sempre deste projeto: número velho com cara de novo.

   Esta função refaz a conta das linhas da régua do contrato contra o
   agora. Devolve um array NOVO (para o React perceber) só quando vale
   a pena: alguma linha mudou de lado — é o que mexe nas contagens e na
   cor — ou `forcar`, que quem chama liga de tempos em tempos para o
   texto dos minutos não envelhecer. Sem mudança, devolve null e a
   tela não é redesenhada à toa.

   SÓ AS LINHAS "IDG". As do prazo do GEOCALL ("G") continuam com o
   valor que o GEOCALL exportou: para descontar o tempo delas seria
   preciso saber se a contagem do GEOCALL corre em relógio corrido, e
   isso nunca foi medido. Chutar aqui trocaria um número velho por um
   número inventado. Elas envelhecem até a próxima carga, e é para
   isso que existe o aviso de idade ao lado do "Atualizado". */
function reaplicarPrazoIsap(rows,forcar){
  const regua = REGUA_ISAP;
  if(!regua || !Array.isArray(rows) || !rows.length) return null;
  const agora = new Date();
  const novos = [];
  let cruzou = false;
  for(const r of rows){
    if(r.__regua!=="IDG"){ novos.push(null); continue; }
    const ref = regua.get(norm(r["TSS"]||""));
    const comp = dataBR(r["Data de Competência"]);
    if(!ref || !comp){ novos.push(null); continue; }
    const unidadeMin = ref.tipo_prazo === "DC" ? 1440 : 60;
    const txt = textoResidual((Number(ref.prazo)+1)*unidadeMin - Math.floor((agora - comp)/60000));
    if(tempo(txt)!==tempo(r["Tempo Residual"])) cruzou = true;
    novos.push(txt);
  }
  if(!cruzou && !forcar) return null;
  let mudou = false;
  rows.forEach((r,i)=>{ if(novos[i]!==null && novos[i]!==r["Tempo Residual"]){ r["Tempo Residual"]=novos[i]; mudou=true; } });
  return mudou ? [...rows] : null;
}

/* HÁ QUANTO TEMPO A CARTEIRA FOI GRAVADA, em palavras, e se isso já
   merece atenção. O robô grava de hora em hora; passando de três
   horas, alguma rodada faltou. O texto diz o FATO (a idade), não a
   causa: pode ser robô parado, senha trocada no GEOCALL ou o próprio
   GEOCALL fora — a tela não tem como saber qual. */
function idadeDaCarteira(updatedAt,agoraMs){
  const t = Date.parse(updatedAt||"");
  if(!Number.isFinite(t)) return null;
  const min = Math.floor((agoraMs - t)/60000);
  if(min < 0) return null;
  const txt = min<60 ? `há ${min} min` : min<2880 ? `há ${Math.floor(min/60)}h${min%60?String(min%60).padStart(2,"0"):""}` : `há ${Math.floor(min/1440)} dias`;
  return { min, txt, velha: min >= 180 };
}

// H = cabecalhos do login, igual as outras duas importacoes.
/* CONFERIR ANTES DE SUBSTITUIR A CARTEIRA.
   O GEOCALL as vezes exporta o arquivo torto — em 06/10/2026, as 19:02,
   vieram 877 servicos com 81 na familia errada e 573 com nome que nunca
   existiu. A conferencia roda no banco, comparando o arquivo com a
   familia que cada servico sempre teve nas 47 mil linhas de historico.

   Roda ANTES do limpar_pendente de proposito: arquivo recusado deixa a
   carteira com a foto anterior, em vez de vazia. */
async function conferirLote(rows,H){
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/rpc/conferir_lote",
      {method:"POST",headers:H,body:JSON.stringify({linhas:rows})});
    if(!r.ok) return {ok:true,indisponivel:true};   // sem conferencia, nao trava o trabalho
    return await r.json();
  }catch{ return {ok:true,indisponivel:true}; }
}
async function registrarAuditoria(v,H){
  if(v?.indisponivel) return;
  try{ await fetch(SUPABASE_URL+"/rest/v1/rpc/registrar_auditoria",
    {method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify({v})}); }catch{}
}
async function fetchUltimaAuditoria(){
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/pendente_auditoria?select=momento,total,veredito,motivo&order=momento.desc&limit=1",{headers:HEADERS});
    if(!r.ok) return null;
    return (await r.json())?.[0]||null;
  }catch{ return null; }
}

/* A carteira é trocada DE UMA VEZ SÓ, pela `pendente_trocar`
   (sql/pendente_troca.sql, 09/12/2026): apaga, grava e avisa o
   `pendente_meta` dentro de uma transação, e quem está lendo continua
   vendo a carteira antiga inteira até a nova estar pronta. O caminho
   de baixo — três pedidos separados — deixava a tabela vazia no meio.

   Ele FICA como desfazer: sem a função no banco (404 / PGRST202) a
   importação grava como sempre gravou. Função que existe e recusa NÃO
   cai nele: quem importa à mão está olhando a tela, e o motivo da
   recusa (contagem que não bate, falta da permissão) é o que ele
   precisa ler. O robô faz diferente, de propósito — lá não há ninguém
   olhando, e carteira atrasada é pior que carteira pelo caminho
   antigo. */
async function uploadRows(rows,H){
  const tr=await fetch(SUPABASE_URL+"/rest/v1/rpc/pendente_trocar",{method:"POST",headers:H,body:JSON.stringify({p_linhas:rows,p_total:rows.length})});
  const trTxt=await tr.text();
  if(tr.ok){
    if(Number(trTxt)!==rows.length) throw new Error("O banco gravou "+trTxt.slice(0,40)+" e o arquivo tem "+rows.length+" serviços.");
    return{count:rows.length,updatedAt:new Date().toISOString()};
  }
  let trCod=""; try{trCod=JSON.parse(trTxt).code||"";}catch{/* corpo que não é JSON */}
  if(!(tr.status===404||trCod==="PGRST202")){
    let msg=trTxt; try{msg=JSON.parse(trTxt).message||trTxt;}catch{/* fica o texto */}
    throw new Error("A carteira NÃO foi trocada (a anterior continua no lugar): "+String(msg).slice(0,200));
  }
  const delRes = await fetch(SUPABASE_URL+"/rest/v1/rpc/limpar_pendente",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:"{}"});
  if(!delRes.ok) throw new Error("Erro ao limpar: "+await delRes.text());
  const bs=500;
  for(let i=0;i<rows.length;i+=bs){
    const batch=rows.slice(i,i+bs).map(r=>({dados:r}));
    const res=await fetch(SUPABASE_URL+"/rest/v1/pendente_os",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify(batch)});
    if(!res.ok) throw new Error("Erro lote "+(Math.floor(i/bs)+1)+": "+await res.text());
  }
  const now=new Date().toISOString();
  await fetch(SUPABASE_URL+"/rest/v1/pendente_meta?id=eq.1",{method:"PATCH",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify({updated_at:now,total_rows:rows.length})});
  return{count:rows.length,updatedAt:now};
}

/* ── EM RUA API ── */
// H = cabeçalhos com o token de quem está logado. A importação manual deixou
// de usar a chave anônima do bundle: sem isso, esconder o botão seria enfeite —
// a chave continuaria podendo gravar direto pelo console.
async function uploadEmRua(dia, records, H){
  // Limpar dia antes de importar. Sem checar a resposta, um DELETE recusado
  // fazia o INSERT rodar por cima e duplicar o dia inteiro — em_rua não tem
  // chave única que barrasse isso.
  const del=await fetch(SUPABASE_URL+"/rest/v1/rpc/limpar_em_rua",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify({p_dia:dia})});
  if(!del.ok) throw new Error("Erro ao limpar o dia: "+await del.text());
  const bs=500;
  for(let i=0;i<records.length;i+=bs){
    const batch=records.slice(i,i+bs);
    const res=await fetch(SUPABASE_URL+"/rest/v1/em_rua",{method:"POST",headers:{...H,"Prefer":"return=minimal"},body:JSON.stringify(batch)});
    if(!res.ok) throw new Error("Erro lote em_rua "+(Math.floor(i/bs)+1)+": "+await res.text());
  }
  return records.length;
}
async function fetchEmRua(dia){
  const allRows=[];let from=0;const ps=1000;
  while(true){
    const res=await fetch(SUPABASE_URL+`/rest/v1/em_rua?dia=eq.${dia}&select=equipe,lider,numero_os,tss,status_os,resultado,causa_resultado,endereco,bairro,municipio&order=equipe.asc,numero_os.asc,tss.asc`,{headers:{...HEADERS,"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) break;
    const data=await res.json();
    if(!data?.length)break;
    allRows.push(...data);
    if(data.length<ps)break;
    from+=ps;
  }
  return allRows;
}

/* ── Parse relatório de EXECUÇÃO (Dados Operacionais / Registro de Falhas) ──
   Ao contrário do EM RUA, este cobre um PERÍODO, não um dia. O cabeçalho não
   fica numa linha fixa (vem depois de um bloco de filtros), então é localizado
   procurando "Número da OS". */
function parseExecucaoFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=async e=>{
      try{
        const XLSX=await lerXLSX();
        const wb=XLSX.read(e.target.result,{type:"array",cellDates:true});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const raw=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
        // acha a linha de cabecalho
        let hi=-1;
        for(let i=0;i<Math.min(60,raw.length);i++){
          if((raw[i]||[]).some(v=>String(v||"").trim().toUpperCase()==="NÚMERO DA OS"
                              ||String(v||"").trim().toUpperCase()==="NUMERO DA OS")){hi=i;break;}
        }
        if(hi<0){reject(new Error('Cabeçalho não encontrado — a coluna "Número da OS" não existe neste arquivo. Confira se é o relatório Dados Operacionais.'));return;}
        const hdr=raw[hi].map(h=>String(h||"").trim().toUpperCase());
        const col={};
        const find=(...alts)=>{for(const a of alts){const i=hdr.indexOf(a);if(i>=0)return i;}return -1;};
        col.numero_os=find("NÚMERO DA OS","NUMERO DA OS");
        col.tss=find("TSS");
        col.tse=find("TSE");
        col.dexec=find("DATA DE EXECUÇÃO","DATA DE EXECUCAO");
        col.dcomp=find("DATA DE COMPETÊNCIA","DATA DE COMPETENCIA");
        col.equipe=find("EQUIPE");
        col.atc=find("ATC");
        col.ato=find("ATO");
        col.municipio=find("MUNICÍPIO","MUNICIPIO");
        col.bairro=find("BAIRRO");
        col.logradouro=find("LOGRADOURO");
        col.obs=find("OBSERVAÇÕES DE EXECUÇÃO","OBSERVACOES DE EXECUCAO");
        if(col.numero_os<0||col.tss<0||col.dexec<0){
          reject(new Error("Faltam colunas obrigatórias (Número da OS, TSS ou Data de Execução)."));return;
        }
        // "04/09/2026 17:31" ou objeto Date -> {dia, iso}
        const parseDT=v=>{
          if(v instanceof Date&&!isNaN(v)){
            const p=n=>String(n).padStart(2,"0");
            return{dia:`${v.getFullYear()}-${p(v.getMonth()+1)}-${p(v.getDate())}`,
                   iso:`${v.getFullYear()}-${p(v.getMonth()+1)}-${p(v.getDate())}T${p(v.getHours())}:${p(v.getMinutes())}:00`};
          }
          const m=String(v).match(/(\d{2})\/(\d{2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);
          if(!m) return null;
          const hh=String(m[4]||"00").padStart(2,"0"), mm=m[5]||"00";
          return{dia:`${m[3]}-${m[2]}-${m[1]}`,iso:`${m[3]}-${m[2]}-${m[1]}T${hh}:${mm}:00`};
        };
        const num=v=>{const m=String(v||"").match(/\d+/);return m?parseInt(m[0],10):null;};
        const get=(row,i)=>i>=0?String(row[i]||"").trim():"";

        const seen=new Set();       // dedup por (OS, TSS, dia)
        const records=[];
        let ignoradas=0;
        for(let r=hi+1;r<raw.length;r++){
          const row=raw[r];
          if(!row||!row.length) continue;
          const os=get(row,col.numero_os), tss=get(row,col.tss);
          if(!os||!tss) continue;
          const dx=parseDT(row[col.dexec]);
          if(!dx){ignoradas++;continue;}
          const key=os+"|"+tss+"|"+dx.dia;
          if(seen.has(key)){ignoradas++;continue;}
          seen.add(key);
          const dc=col.dcomp>=0?parseDT(row[col.dcomp]):null;
          records.push({
            numero_os:os, tss, dia:dx.dia,
            tse:get(row,col.tse)||null,
            data_execucao:dx.iso,
            data_competencia:dc?dc.iso:null,
            equipe:get(row,col.equipe)||null,
            atc:num(get(row,col.atc)),
            ato:String(num(get(row,col.ato))??""),
            municipio:get(row,col.municipio)||null,
            bairro:get(row,col.bairro)||null,
            logradouro:get(row,col.logradouro)||null,
            observacao:get(row,col.obs)||null,
          });
        }
        if(!records.length){reject(new Error("Nenhuma execução válida encontrada no arquivo."));return;}
        const dias=records.map(r=>r.dia).sort();
        resolve({records,ini:dias[0],fim:dias[dias.length-1],ignoradas});
      }catch(err){reject(err);}
    };
    reader.onerror=()=>reject(new Error("Erro ao ler o arquivo"));
    reader.readAsArrayBuffer(file);
  });
}

// Reimporta um periodo: limpa a faixa de datas e regrava.
// Assim reimportar o mesmo mes nao duplica nada.
async function uploadExecucao(records,ini,fim,H){
  const del=await fetch(SUPABASE_URL+"/rest/v1/rpc/limpar_execucao",{
    method:"POST",headers:{...H,"Prefer":"return=minimal"},
    body:JSON.stringify({p_ini:ini,p_fim:fim})});
  if(!del.ok) throw new Error("Erro ao limpar período: "+await del.text());
  const bs=500;
  for(let i=0;i<records.length;i+=bs){
    const res=await fetch(SUPABASE_URL+"/rest/v1/execucao",{
      method:"POST",headers:{...H,"Prefer":"return=minimal"},
      body:JSON.stringify(records.slice(i,i+bs))});
    if(!res.ok) throw new Error("Erro lote execução "+(Math.floor(i/bs)+1)+": "+await res.text());
  }
  return records.length;
}

/* ── Parse EM RUA xlsx ── */

function parseEmRuaFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=async e=>{
      try{
        const XLSX=await lerXLSX();
        const wb=XLSX.read(e.target.result,{type:"array",cellDates:true});
        const ws=wb.Sheets[wb.SheetNames[0]];
        const raw=XLSX.utils.sheet_to_json(ws,{header:1,defval:""});
        if(raw.length<4){reject(new Error("Arquivo EM RUA com poucas linhas"));return;}
        // Row 1 (index 1): "Data" | "DD/MM/YYYY" or date object
        let dia=null;
        const dateRow=raw[1];
        for(let c=0;c<dateRow.length;c++){
          const v=dateRow[c];
          if(v instanceof Date){
            dia=v.toISOString().split("T")[0];break;
          }
          const m=String(v).match(/(\d{2})\/(\d{2})\/(\d{4})/);
          if(m){dia=`${m[3]}-${m[2]}-${m[1]}`;break;}
        }
        if(!dia){reject(new Error("Data não encontrada na linha 2"));return;}
        // Row 2 (index 2): headers — find column indices
        const hdr=raw[2].map(h=>String(h||"").trim().toUpperCase());
        const colIdx={};
        const mapping={"EQUIPE":0,"LÍDER":1,"LIDER":1,"NÚMERO OS":3,"NUMERO OS":3,"Nº OS":3,"DESCRIÇÃO TSS":4,"DESCRICAO TSS":4,"TSS":4,"MUNICÍPIO":null,"MUNICIPIO":null,"ENDEREÇO":null,"ENDERECO":null,"BAIRRO":null,"STATUS DA OS":null,"RESULTADO":null,"CAUSA RESULTADO":null};
        hdr.forEach((h,i)=>{
          if(h.includes("EQUIPE")&&!("equipe" in colIdx)) colIdx.equipe=i;
          else if(h.includes("LIDER")||h.includes("LÍDER")) colIdx.lider=i;
          else if(h.includes("NÚMERO OS")||h.includes("NUMERO OS")||h==="Nº OS") colIdx.numero_os=i;
          else if(h.includes("DESCRIÇÃO TSS")||h.includes("DESCRICAO TSS")||(h==="TSS"&&!("tss" in colIdx))) colIdx.tss=i;
          else if(h.includes("MUNICÍPIO")||h.includes("MUNICIPIO")) colIdx.municipio=i;
          else if(h.includes("ENDEREÇO")||h.includes("ENDERECO")) colIdx.endereco=i;
          else if(h==="BAIRRO") colIdx.bairro=i;
          else if(h.includes("STATUS DA OS")||h.includes("STATUS OS")) colIdx.status_os=i;
          else if(h==="RESULTADO"&&!("resultado" in colIdx)) colIdx.resultado=i;
          else if(h.includes("CAUSA")) colIdx.causa_resultado=i;
        });
        // Fallback: use fixed positions if not found
        if(!("equipe" in colIdx)) colIdx.equipe=0;
        if(!("lider" in colIdx)) colIdx.lider=1;
        if(!("numero_os" in colIdx)) colIdx.numero_os=3;
        if(!("tss" in colIdx)) colIdx.tss=4;
        // Parse data rows with equipe fill-down
        const records=[];
        let lastEquipe="";
        let lastLider="";
        for(let r=3;r<raw.length;r++){
          const row=raw[r];
          if(!row||row.length===0) continue;
          const eq=String(row[colIdx.equipe]||"").trim();
          const lid=String(row[colIdx.lider!=null?colIdx.lider:1]||"").trim();
          if(eq) lastEquipe=eq;
          if(lid) lastLider=lid;
          const numOS=String(row[colIdx.numero_os]||"").trim();
          const tss=String(row[colIdx.tss]||"").trim();
          if(!numOS&&!tss) continue; // skip empty rows
          records.push({
            dia,
            equipe:lastEquipe,
            lider:lastLider,
            numero_os:numOS,
            tss,
            status_os:colIdx.status_os!=null?String(row[colIdx.status_os]||"").trim():"",
            resultado:colIdx.resultado!=null?String(row[colIdx.resultado]||"").trim():"",
            causa_resultado:colIdx.causa_resultado!=null?String(row[colIdx.causa_resultado]||"").trim():"",
            endereco:colIdx.endereco!=null?String(row[colIdx.endereco]||"").trim():"",
            bairro:colIdx.bairro!=null?String(row[colIdx.bairro]||"").trim():"",
            municipio:colIdx.municipio!=null?String(row[colIdx.municipio]||"").trim():"",
          });
        }
        resolve({dia,records});
      }catch(err){reject(err);}
    };
    reader.onerror=reject;
    reader.readAsArrayBuffer(file);
  });
}

/* ── Helpers ── */
function sanitize(row){const o={};Object.keys(row).forEach(c=>{let v=row[c];if(v==null)v="";else if(typeof v==="object")v=String(v);o[c]=v;});return o;}
function parseFile(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=async e=>{
      const XLSX=await lerXLSX();
      const buf=e.target.result;
      const attempts=[{type:"array",cellDates:false},{type:"array",cellDates:false,raw:true},{type:"array"},{type:"binary"}];
      for(const opts of attempts){try{
        const input=opts.type==="binary"?Array.from(new Uint8Array(buf)).map(b=>String.fromCharCode(b)).join(""):buf;
        const wb=XLSX.read(input,opts);const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:""});
        if(rows.length>0){resolve(rows);return;}
      }catch{}}
      reject(new Error("Não foi possível ler o arquivo."));
    };reader.onerror=reject;reader.readAsArrayBuffer(file);
  });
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
function fmtDate(iso){if(!iso)return"—";try{const d=new Date(iso);return d.toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"});}catch{return iso;}}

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
async function fetchEntradasDoPeriodo(ini,fim){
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
const fetchEntradasDoDia=(dia)=>fetchEntradasDoPeriodo(dia,dia);
// A entrada mais antiga registrada — é o piso do calendário, e sai do
// próprio dado em vez de uma data escrita à mão.
async function fetchEntradaMaisAntiga(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/os_entrada?origem=neq.inicial&select=data_insercao&order=data_insercao.asc&limit=1",{headers:HEADERS});
  if(!r.ok) return null;
  return (await r.json())?.[0]?.data_insercao?.slice(0,10)||null;
}

/* Com a os_entrada, o número do dia não encolhe mais: executar a OS não
   tira a entrada dela. Por isso saiu daqui a trava de data e o rótulo
   "Ainda abertas" que existiam na versão anterior — eles só faziam
   sentido enquanto a coluna lia o pendente, que esvaziava 92% do dia
   em uma semana. Agora qualquer data vale e quer dizer a mesma coisa. */
function fmtDiaShort(dia){try{const[y,m,d]=dia.split("-");return`${d}/${m}`;}catch{return dia;}}
function fmtDiaFull(dia){try{const[y,m,d]=dia.split("-");return`${d}/${m}/${y}`;}catch{return dia;}}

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
const coordCache = new Map();
async function carregarRuas(chaves){
  const faltam=[...new Set(chaves.filter(Boolean))].filter(k=>!coordCache.has(k));
  if(!faltam.length) return;
  // Lotes de 80 para a URL nao passar de ~4 KB: nome de rua com
  // acento e espaco incha ao ser codificado, e servidor nenhum
  // garante URL longa.
  for(let i=0;i<faltam.length;i+=80){
    const lote=faltam.slice(i,i+80);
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
  }
}
function ruaKey(s){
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
const distM=(a,b)=>{const R=6371000,p1=a[0]*Math.PI/180,p2=b[0]*Math.PI/180,dl=(b[1]-a[1])*Math.PI/180;
  const h=Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));};
// Rua homonima: a regiao tem 8 "RUA QUATRO", e o numero 72 existe em
// tres delas. Quem separa e o SF da OS — ele e o setor da ligacao da
// Sabesp em 99,8% das OS. Os pontos de ligacao (p[5]==="L") trazem o
// setor em p[7]; os de execucao nao sabem o setor.
function acharCoord(endereco,numero,sf){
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
function abrirNoMapa(r){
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
const TAGS=[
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
const corDaTag=id=>TAG_POR_ID[id]?.cor||"#94a3b8";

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
const TAGS_DA_OS=["CONVIAS","GEOINFRA"];
// As etiquetas de OS que estão em QUALQUER nota desta OS e que esta
// nota ainda não tem. `lista` são todas as notas da mesma OS.
function herdadasDaOS(lista,propria){
  const minhas=new Set(propria?.tags||[]);
  const out=new Set();
  for(const d of lista||[]) if(d!==propria)
    for(const t of d.tags||[]) if(TAGS_DA_OS.includes(t)&&!minhas.has(t)) out.add(t);
  return [...out];
}
const fmtDia=iso=>{try{const[a,m,d]=String(iso).slice(0,10).split("-");return `${d}/${m}`;}catch{return iso;}};

// Uma etiqueta. "vencido" so existe no AGENDADO: data que ja passou
// quer dizer que a equipe nao foi no dia marcado, e isso e
// justamente o que alguem precisa ver.
function Etiqueta({id,dia,quem,pequena}){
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

const COR_NOTA="#e9b949";
const FUNDO_NOTA="rgba(233,185,73,0.055)";
// Equivalentes ambar do sideActive/sideHover, que sao azuis.
const FUNDO_NOTA_ATIVO="rgba(233,185,73,0.14)";
const HOVER_NOTA="rgba(233,185,73,0.07)";
// Colunas que lemos de os_nota. prioridade_por pode nao existir ainda
// (sql/os_nota_prioridade.sql): no primeiro 400 a coluna sai da lista e
// nao volta a ser pedida — sem isso a falha derrubaria TODAS as notas,
// que e o oposto do que a nota existe para fazer.
/* AS NOTAS DA REGIONAL MORAM NA `regional_nota`, não na `os_nota`
   (sql/regional.sql): uma etiqueta CONVIAS de Santo Amaro na `os_nota`
   entraria na aba CONVIAS do polo e no robô de fotos. Quem troca a
   tabela é a troca de vista (`usarNotasDe`), no mesmo molde do
   `usarSessao`: todas as leituras e gravações de nota passam por aqui. */
let NOTA_TAB="os_nota", NOTA_REG=null;
const filtroNotaReg=()=>NOTA_REG?`&regional=eq.${NOTA_REG}`:"";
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
const notaCache=new Map();   // numero_os -> [ {tss, nota, autor_nome, atualizado_em} ]
function usarNotasDe(reg){
  NOTA_TAB=reg?"regional_nota":"os_nota"; NOTA_REG=reg||null;
  notaCache.clear(); cacheNomesPrio=null;
}
async function carregarNotas(numeros){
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
/* ── HISTÓRICO DO PONTO (PDE) ──────────────────────────────────
   O que já foi executado no mesmo PDE de um serviço aberto. Alimenta
   o botão que fica embaixo do "+" nos modais da Pendente.

   *(Bryan, 08/12/2026: "abaixo do símbolo + [...] ter um botão, e ele
   aparece em todos os serviços que temos em aberto, que já teve algum
   serviço no mesmo PDE".)*

   É PELO PDE, não pelo endereço nem pela coordenada — as coordenadas
   do export servem à base de endereços, que é outra parte do projeto.
   A carteira já traz o PDE em cada linha (`r["PDE"]`), então não há
   casamento nenhum para fazer: é o mesmo número dos dois lados.

   A função do banco devolve UM JSON, e não linhas: o PostgREST corta
   em 1.000, e lista cortada viraria "este ponto não tem histórico".

   `pontoCache` guarda também o PDE que veio VAZIO (lista []), para
   não perguntar de novo. Já a FALHA não entra no cache: senão um erro
   de rede ficaria gravado como "sem histórico" até recarregar a
   página — e o botão sumiria calado, que é o pior jeito de errar
   aqui. */
const pontoCache=new Map();   // pde -> [{os,dia,tss,tse,fam,eq,ex,res}]
// Quando cada PDE foi lido. A `execucao` cresce todo dia e a página
// fica aberta por horas: sem prazo de validade, o botão continuaria
// mostrando o histórico de quando o primeiro modal foi aberto.
const pontoLidoEm=new Map();
const PONTO_VALE_MS=30*60000;
const pdeDe=r=>String(r?.["PDE"]??"").trim();
const chavePonto=r=>String(r?.["Número OS"]??"").trim()+"|"+String(r?.["TSS"]??"").trim();
async function carregarPontos(pdes){
  const agora=Date.now();
  const faltam=[...new Set(pdes.filter(Boolean))]
    .filter(p=>!pontoCache.has(p)||agora-(pontoLidoEm.get(p)||0)>PONTO_VALE_MS);
  if(!faltam.length) return true;
  for(let i=0;i<faltam.length;i+=300){
    const lote=faltam.slice(i,i+300);
    try{
      const res=await fetch(SUPABASE_URL+"/rest/v1/rpc/historico_do_ponto",
        {method:"POST",headers:{...HEADERS,"Content-Type":"application/json"},
         body:JSON.stringify({p_pdes:lote})});
      if(!res.ok) throw new Error("HTTP "+res.status);
      const j=await res.json()||{};
      for(const p of lote){ pontoCache.set(p,Array.isArray(j[p])?j[p]:[]); pontoLidoEm.set(p,Date.now()); }
    }catch(e){
      console.warn("historico_do_ponto:",e.message||e);
      return false;
    }
  }
  return true;
}
/* As OUTRAS OS do mesmo ponto, agrupadas, da mais recente para a mais
   antiga. A própria OS da linha sai da conta: um serviço que já teve
   uma passagem (FIM DO DIA, CONTINUA) tem linha na `execucao`, e
   contá-la faria o botão dizer "este ponto já teve 1 serviço" falando
   do próprio serviço que está aberto. */
function historicoDoPonto(r){
  const pde=pdeDe(r); if(!pde) return null;
  const linhas=pontoCache.get(pde); if(!linhas||!linhas.length) return null;
  const propria=String(r["Número OS"]||"").trim();
  const porOS=new Map();
  for(const l of linhas){
    if(String(l.os)===propria) continue;
    if(!porOS.has(l.os)) porOS.set(l.os,[]);
    porOS.get(l.os).push(l);
  }
  if(!porOS.size) return null;
  // A função já manda da mais recente para a mais antiga, então a
  // ordem das OS sai certa só de agrupar. O "desde" é o menor dia de
  // TODAS as linhas: a OS mais antiga na lista não é necessariamente
  // a que tem a passagem mais antiga.
  const os=[...porOS.entries()].map(([numero,ls])=>({numero,linhas:ls,ultimo:ls[0].dia}));
  let desde=null;
  for(const o of os) for(const l of o.linhas) if(!desde||l.dia<desde) desde=l.dia;
  return {pde,os,n:os.length,desde,ate:os[0].ultimo};
}

// Devolve a nota DESTA OS+TSS, e so dela. A nota e do servico, nao
// da OS: quando a OS migra (o vazamento e resolvido e ela vira
// reposicao), a nota do vazamento fica para tras. Antes ela seguia
// a OS para a TSS nova, e a lista de notas so crescia.
// A nota continua sendo só do par exato. O que atravessa a OS são as
// etiquetas de impedimento (TAGS_DA_OS), e elas vêm separadas em
// `herdadas` — misturá-las com as próprias faria a etapa parecer
// marcada por alguém, e ninguém a marcou.
function acharNota(numeroOS,tss){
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
async function nomesPrioridade(){
  if(cacheNomesPrio) return cacheNomesPrio;
  try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select=prioridade_por&prioridade_por=not.is.null"+filtroNotaReg(),{headers:HEADERS});
    if(!r.ok) return (cacheNomesPrio=[]);
    const s=new Set();for(const x of await r.json()) if(x.prioridade_por) s.add(String(x.prioridade_por).trim().toUpperCase());
    return (cacheNomesPrio=[...s].sort());
  }catch{ return (cacheNomesPrio=[]); }
}
async function salvarNota(numeroOS,tss,texto,sess,linha,tags,dia,quem){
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
async function apagarNota(numeroOS,tss,sess){
  const cab=sess?.access_token?authHeaders(await tokenFresco(sess)):HEADERS;
  const res=await fetch(SUPABASE_URL+`/rest/v1/${NOTA_TAB}?numero_os=eq.${encodeURIComponent(String(numeroOS).trim())}&tss=eq.${encodeURIComponent(String(tss).trim())}`,
    {method:"DELETE",headers:cab});
  if(!res.ok) throw new Error(`${res.status} ${await res.text()}`);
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
function padronizarNota(txt){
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
async function fetchTodasNotas(){
  const todas=[];let de=0;const ps=1000;
  while(true){
    let res=await fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select="+SEL_NOTA+filtroNotaReg()+"&order=atualizado_em.desc,numero_os.asc,tss.asc",
      {headers:{...HEADERS,"Range":de+"-"+(de+ps-1)}});
    if(!res.ok&&res.status!==206&&SEL_NOTA!==SEL_NOTA_ANTIGO){
      SEL_NOTA=SEL_NOTA_ANTIGO;
      res=await fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select="+SEL_NOTA+filtroNotaReg()+"&order=atualizado_em.desc,numero_os.asc,tss.asc",
        {headers:{...HEADERS,"Range":de+"-"+(de+ps-1)}});
    }
    if(!res.ok&&res.status!==206) throw new Error("Erro notas "+res.status);
    const d=await res.json();
    if(!d?.length) break;
    for(const x of d) todas.push(x);
    if(d.length<ps) break;
    de+=ps;
  }
  return todas;
}

/* ── Modal de Notas ───────────────────────────────────────
   Todas as observacoes num lugar so: o que esta travado na
   carteira inteira, sem precisar abrir familia por familia.

   A nota vive enquanto o SERVICO (par OS+TSS) esta no pendente.
   Resolvida aquela TSS, a nota sai da lista junto — mesmo que a
   OS continue aberta em outra TSS, como o vazamento que vira
   reposicao. Ninguem precisa arrumar nada.

   O perigo dessa regra e confundir "OS resolvida" com "casamento
   falhou": nos dois casos a nota some do mesmo jeito, e no segundo
   e informacao perdida. Por isso o casamento compara so os DIGITOS
   do numero da OS — espaco sobrando e numero gravado como texto ja
   apareceram aqui, e nenhum dos dois pode decidir se a informacao
   chega em quem le.

   A linha continua na tabela os_nota, com endereco e tudo, caso um
   dia valha montar uma visao de historico.
   ───────────────────────────────────────────────────────── */
function NotasModal({notas,rows,onClose,onEditar,filtroInicial}){
  const [filtro,setFiltro]=useState(filtroInicial||null);   // etiqueta escolhida, ou nenhuma
  // Casa pelos digitos: numero de OS ja apareceu com espaco sobrando
  // e ja veio como numero em vez de texto, e um espaco nao pode
  // decidir se a informacao chega ou nao em quem le.
  const soDigitos=v=>String(v??"").replace(/\D/g,"");
  const porOS=useMemo(()=>{
    const m=new Map();
    for(const r of rows||[]){
      const os=soDigitos(r["Número OS"]);
      if(!os) continue;
      if(!m.has(os)) m.set(os,[]);
      m.get(os).push(r);
    }
    return m;
  },[rows]);
  const lista=useMemo(()=>(notas||[]).map(n=>{
    // So o par exato: nota de TSS que ja saiu do pendente nao aparece,
    // mesmo que a OS continue aberta em outra TSS.
    const cands=porOS.get(soDigitos(n.numero_os))||[];
    const linha=cands.find(r=>String(r["TSS"]||"").trim()===String(n.tss).trim())||null;
    return {n,linha,outraTss:false};
  }).filter(x=>x.linha),[notas,porOS]);
  // Contagem por etiqueta, sobre o que esta na tela. E a resposta
  // para "o que esta travando a carteira" — que o texto livre
  // nunca deu.
  const porTag=useMemo(()=>{
    const m=new Map();
    for(const {n} of lista) for(const t of [...(n.tags||[]),...(n.herdadas||[])]) m.set(t,(m.get(t)||0)+1);
    return m;
  },[lista]);
  /* Sem filtro a lista é a das OBSERVAÇÕES, como sempre foi. Com uma
     etiqueta escolhida ela é a dos SERVIÇOS com aquela etiqueta, e aí
     entram os que só a herdaram da OS — é o que o número ao lado da
     etiqueta promete, e lista que não bate com o número é pior que
     não ter número. O cabeçalho já diz qual das duas está na tela. */
  const visiveis=useMemo(()=>filtro
    ?lista.filter(({n})=>(n.tags||[]).includes(filtro)||(n.herdadas||[]).includes(filtro))
    :lista.filter(({n})=>!n.soHerdada),[lista,filtro]);

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,width:"100%",maxWidth:1100,maxHeight:"82vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Observações</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            <span style={{color:COR_NOTA,fontWeight:700,...numStyle}}>{visiveis.length}</span> serviço{visiveis.length===1?"":"s"}
            {filtro?<> com a etiqueta <b style={{color:corDaTag(filtro)}}>{filtro}</b></>:" com observação"}
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>
      {porTag.size>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",padding:"11px 20px",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
        <span onClick={()=>setFiltro(null)}
          style={{cursor:"pointer",userSelect:"none",padding:"4px 11px",borderRadius:RAIO,fontSize:11,fontWeight:700,
            letterSpacing:"0.05em",color:filtro?C.textDim:C.text,
            border:`1px solid ${filtro?C.border:C.textDim}`}}>TODAS</span>
        {TAGS.filter(t=>porTag.get(t.id)).map(t=>{const on=filtro===t.id;
          return <span key={t.id} onClick={()=>setFiltro(on?null:t.id)}
            style={{cursor:"pointer",userSelect:"none",padding:"4px 11px",borderRadius:RAIO,fontSize:11,fontWeight:700,
              letterSpacing:"0.05em",display:"inline-flex",gap:6,alignItems:"center",
              color:on?t.cor:C.textDim,border:`1px solid ${on?t.cor:C.border}`,background:on?A(t.cor,"14"):"transparent"}}>
            {t.id}<span style={{...numStyle,color:on?t.cor:C.textDim}}>{porTag.get(t.id)}</span></span>;})}
      </div>}
      <div style={{overflowY:"auto",flex:1,padding:"10px 14px 16px"}}>
        {visiveis.length===0&&<div style={{padding:"28px 6px",textAlign:"center",color:C.textDim,fontSize:13}}>
          Nenhuma observação em OS do pendente de hoje. Abra uma família, clique no + ao lado de uma OS e escreva.
        </div>}
        {visiveis.map(({n,linha,outraTss})=>
            <div key={n.numero_os+"|"+n.tss}
              onClick={()=>onEditar({linha,nota:{...n,outraTss:outraTss?n.tss:null}})}
              style={{display:"flex",flexDirection:"column",gap:4,padding:"10px 12px",marginBottom:6,cursor:"pointer",
                background:FUNDO_NOTA,borderLeft:`3px solid ${COR_NOTA}`}}>
              <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"baseline",fontSize:12.5}}>
                <span style={{color:C.accent,fontWeight:600,...numStyle}}>{n.numero_os}</span>
                <span style={{color:C.textMuted}}>{n.tss}</span>
                {(()=>{
                  // O pendente e mais fresco, entao vem primeiro; o que
                  // a nota guardou e a reserva de quando a OS ja saiu.
                  const e=linha?[String(linha["Endereço"]||"").trim(),linha["Número"]].filter(x=>x!==""&&x!=null).join(", "):n.endereco;
                  const b=linha?linha["Bairro"]:n.bairro;
                  return e?<span style={{color:C.textDim}}>· {e}{b?" — "+b:""}</span>:null;
                })()}
                <span style={{color:tempo(linha["Tempo Residual"])==="fora"?C.red:C.green,fontWeight:600}}>{linha["Tempo Residual"]}</span>
                {linha.__regua==="IDG"&&<span style={{marginLeft:6,fontSize:10,color:C.textDim}}>
                  prazo do contrato: {linha.__prazoIsap} ({linha.__indicador})</span>}
                {outraTss&&<span style={{color:C.amber,fontSize:11}}>a OS está hoje como {String(linha["TSS"]||"").trim()}</span>}
              </div>
              <div style={{display:"flex",gap:9,flexWrap:"wrap",alignItems:"center"}}>
                {(n.tags||[]).map(t=><Etiqueta key={t} id={t} dia={t==="AGENDADO"?n.agendado_para:null} quem={t==="PRIORIDADE"?n.prioridade_por:null}/>)}
                {(n.herdadas||[]).map(t=><span key={t} title={`Etiqueta da OS ${n.numero_os} — marcada em outro serviço dela`} style={{opacity:.85}}><Etiqueta id={t}/></span>)}
                {n.nota&&<span style={{fontSize:13,color:C.text,lineHeight:1.45,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{n.nota}</span>}
                <span style={{fontSize:11,color:C.textDim}}>{n.soHerdada
                  ?<>| etiqueta da OS · sem observação neste serviço</>
                  :<>| {n.autor_nome||n.autor_email||"autor não registrado"} · {fmtDate(n.atualizado_em)}</>}</span>
              </div>
            </div>)}
      </div>
    </div>
  </div>;
}

/* ── Rodar a leitura de ouvidorias sob pedido ─────────────
   Só aparece para quem tem pode_importar (o Bryan). Escolhe o
   período e os e-mails; o site chama /api/ouvidoria (função da
   Vercel, que guarda o token) e ela dispara a tarefa que lê esses
   e-mails e marca OUVIDORIA nas OS que estão no pendente.
   Os remetentes ficam guardados neste navegador para a próxima vez.
   ───────────────────────────────────────────────────────── */
const OUV_REMETENTES_PADRAO=["amichael@sabesp.com.br","snmsilva@sabesp.com.br"];
const diaISO=d=>new Date(d.getTime()-d.getTimezoneOffset()*6e4).toISOString().slice(0,10);
function OuvidoriaRodarModal({sess,onClose}){
  const hoje=diaISO(new Date());
  const [de,setDe]=useState(diaISO(new Date(Date.now()-864e5)));
  const [ate,setAte]=useState(hoje);
  const [lista,setLista]=useState(()=>{try{const v=JSON.parse(localStorage.getItem("ouv-remetentes")||"null");return Array.isArray(v)&&v.length?v:OUV_REMETENTES_PADRAO;}catch{return OUV_REMETENTES_PADRAO;}});
  const [novo,setNovo]=useState("");
  const [estado,setEstado]=useState(null);   // {tipo:"ok"|"erro"|"indo", msg, link}
  const emailOk=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  const guardar=l=>{setLista(l);try{localStorage.setItem("ouv-remetentes",JSON.stringify(l));}catch{}};
  const add=()=>{const e=novo.trim().toLowerCase();if(!emailOk(e))return;if(!lista.includes(e))guardar([...lista,e]);setNovo("");};
  const rodar=async()=>{
    setEstado({tipo:"indo",msg:"Disparando…"});
    try{
      const res=await fetch("/api/ouvidoria",{method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+await tokenFresco(sess)},
        body:JSON.stringify({de,ate,remetentes:lista})});
      const j=await res.json().catch(()=>({}));
      if(!res.ok) throw new Error(j.erro||("HTTP "+res.status));
      setEstado({tipo:"ok",msg:"Rodando. Leva alguns minutos; as etiquetas aparecem ao clicar em ↻ Atualizar.",link:j.sessao});
    }catch(e){setEstado({tipo:"erro",msg:String(e.message||e)});}
  };
  const campo={padding:"7px 10px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  const pode=lista.length>0&&de&&ate&&de<=ate&&estado?.tipo!=="indo";
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,width:"100%",maxWidth:480,padding:20,display:"flex",flexDirection:"column",gap:14}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Ler ouvidorias do e-mail</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>Procura as OS nos e-mails desses remetentes, no período escolhido, e marca <Etiqueta id="OUVIDORIA" pequena/> nas que estão no pendente.</div>
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",fontSize:12.5,color:C.textMuted}}>
        De <input type="date" value={de} max={ate} onChange={e=>setDe(e.target.value)} style={campo}/>
        até <input type="date" value={ate} min={de} max={hoje} onChange={e=>setAte(e.target.value)} style={campo}/>
      </div>
      <div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>E-mails de quem</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
          {lista.map(e=><span key={e} style={{display:"inline-flex",alignItems:"center",gap:6,padding:"4px 8px",borderRadius:RAIO,border:`1px solid ${C.border}`,fontSize:12,color:C.text}}>
            {e}<span onClick={()=>guardar(lista.filter(x=>x!==e))} title="Tirar" style={{cursor:"pointer",color:C.textDim}}>✕</span></span>)}
        </div>
        <div style={{display:"flex",gap:6,marginTop:8}}>
          <input value={novo} onChange={e=>setNovo(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add();}} placeholder="acrescentar e-mail" style={{...campo,flex:1,minWidth:0}}/>
          <button onClick={add} disabled={!emailOk(novo.trim())} style={{...campo,cursor:"pointer",color:C.accent}}>+</button>
        </div>
      </div>
      {estado&&<div style={{fontSize:12.5,lineHeight:1.5,color:estado.tipo==="erro"?C.red:estado.tipo==="ok"?C.green:C.textMuted}}>
        {estado.msg}{estado.link&&<> <a href={estado.link} target="_blank" rel="noreferrer" style={{color:C.accent}}>ver execução</a></>}</div>}
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
        <button onClick={rodar} disabled={!pode} style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,cursor:pode?"pointer":"default",
          border:`1px solid ${corDaTag("OUVIDORIA")}`,background:A(corDaTag("OUVIDORIA"),"1a"),color:corDaTag("OUVIDORIA"),opacity:pode?1:0.5}}>Rodar</button>
      </div>
    </div>
  </div>;
}

/* ── Itinerário ───────────────────────────────────────────
   O que esta tela faz: separa o que PODE ser feito no dia,
   distribui entre as equipes daquele tipo de serviço juntando o que
   é perto, e põe em ordem de visita. A palavra final é sua: tudo
   que ela sugere pode ser tirado, trocado de equipe e reordenado.

   Três coisas nunca entram, e isso é regra dura, não preferência:
   OS com impedimento na nota (LAJE, GEOINFRA, CONVIAS), OS marcada
   para outro dia (AGENDADO), e OS que já está no itinerário de
   outra equipe no mesmo dia. Itinerário que manda equipe para um
   serviço travado perde a confiança da turma no primeiro dia.

   O que está guardado é o par (numero_os, tss) — o mesmo do resto
   do sistema — porque a mesma OS pode ter o vazamento com uma
   equipe e a reposição com outra.
   ───────────────────────────────────────────────────────── */
const TAGS_TRAVA=["LAJE","GEOINFRA","CONVIAS"];
const TIPOS_FAM=[            // usado quando a TSS ainda não tem tipo medido
  [/DESOBSTR/,"DESOBSTRUÇÃO"],[/ASFALT|CAPA|FRESAR/,"ASFALTO"],[/REPOR|REPOSI|PASSEIO|PISO|CONCRETO|BLOQUETE|GUIA|SARJETA/,"REPOSIÇÃO"],
  [/LIGAÇÃO DE ÁGUA|TRANSFORMAÇÃO|CAVALETE MULTIPLO|CAV MÚLTIPLO/,"LIGAÇÃO"],[/ESGOTO|POÇO|CAIXA/,"ESGOTO"],
  [/SUPRIMIR|REATIVAR|RELIGAR|HIDRÔMETRO|FALTA DE ÁGUA|REGISTRO DO CAVALETE/,"MOTO"],[/VAZAMENTO|RAMAL|REDE DE ÁGUA|CAVALETE/,"VAZAMENTO"],
];
const tipoDoServico=(tss,familia,mapa)=>mapa?.[String(tss||"").trim()]
  ||(TIPOS_FAM.find(([re])=>re.test(String(tss||"")+" "+String(familia||"")))||[])[1]||"OUTROS";

/* ── De que frente é cada TSS ──────────────────────────────
   Três informações dizem coisas diferentes e por isso entram em
   ordem diferente:

   1. O NOME DA TSS não deixa dúvida em alguns casos. "TRANSFORMAÇÃO
      LIG ..." é ligação, "DESOBSTRUIR ..." é desobstrução, "REPOR
      CAPA ASFALTICA" é asfalto — não importa quem executou. Essas
      valem sempre.
   2. A MEDIÇÃO (tss_tipo: que tipo de equipe mais fechou a TSS) vale
      quando é firme. FALTA DE ÁGUA LOCAL foi 100% da MOTO em 438
      execuções; PASSAR RAMAL DE ESGOTO PARA NOVA REDE, 100% de
      OBRAS. Palpite por família não tem o que corrigir nisso.
   3. A FAMÍLIA entra quando a medição está dividida, que é justo
      onde ela errava: LIGAÇÃO DE ÁGUA S/V aparecia como VAZAMENTO
      com 0,69 de confiança só porque a equipe de vazamento fecha
      ligação no meio do caminho.

   Acima de tudo isso vem a sua correção à mão (tss_tipo.tipo_manual,
   editada no botão Frentes): medição e família são palpite, e palpite
   não discute com quem viu o serviço.

   CAVALETE e HIDRÔMETRO ficam de fora das regras de família de
   propósito: são MOTO para umas equipes e VAZAMENTO para outras, e
   a medição resolve melhor (0,85 a 1,00 de confiança).
   ───────────────────────────────────────────────────────── */
const MEDICAO_FIRME=0.8;
// Vale sempre — o nome da TSS já diz o que o serviço é.
function tipoPorTss(tss){
  const t=String(tss||""), n=norm(t);
  if(matchTssLigacao(t)) return "LIGAÇÃO";
  if(/DESOBSTR/.test(n)) return "DESOBSTRUÇÃO";
  if(matchTssAsfalto(t)) return "ASFALTO";
  // NIVELAR POÇO / NIVELAR CAIXA DE PARADA: a frente das equipes NPV.
  // Só o que começa com NIVELAR, que não deixa dúvida — CONSTRUIR e
  // RECONSTRUIR POÇO são obras (8 de 9 execuções), e DESCOBRIR,
  // CONSERTAR e TAMPÃO você marca no botão Frentes se quiser.
  if(/^NIVELAR /.test(n)) return "NIVELAMENTO";
  return null;
}
// Só quando a medição está dividida (ou não existe).
function tipoPorFamilia(familia){
  if(matchFamiliaReposicao(familia)) return "REPOSIÇÃO";
  if(matchFamiliaEsgoto(familia)) return "ESGOTO";
  if(matchFamiliaVazamento(familia)) return "VAZAMENTO";
  return null;
}
// med = {tipo,conf,manual} da tabela tss_tipo, ou nada.
function frenteDaTss(tss,familia,med){
  return med?.manual                                   // sua correção manda
    || tipoPorTss(tss)
    || (med && med.conf>=MEDICAO_FIRME ? med.tipo : null)
    || tipoPorFamilia(familia)
    || med?.tipo
    || null;
}
// De onde veio a frente — para a tela dizer por que a TSS está ali.
function origemDaFrente(tss,familia,med){
  if(med?.manual) return "sua correção";
  if(tipoPorTss(tss)) return "nome do serviço";
  if(med&&med.conf>=MEDICAO_FIRME) return `medido ${Math.round(med.conf*100)}%`;
  if(tipoPorFamilia(familia)) return "família";
  if(med?.tipo) return `medido ${Math.round((med.conf??1)*100)}%`;
  return "—";
}

// "-3d,4h,10m" vira minutos (negativo = fora do prazo). Serve para
// ordenar por urgência de verdade, não pelo texto.
function minutosResiduais(txt){
  const s=String(txt??"");const neg=s.trim().startsWith("-");
  const g=n=>{const m=s.match(new RegExp("(\\d+)"+n));return m?+m[1]:0;};
  const v=g("d")*1440+g("h")*60+g("m");
  return neg?-v:v;
}
const distKm=(a,b)=>{const R=6371,r=x=>x*Math.PI/180;
  const h=Math.sin(r(b.lat-a.lat)/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(r(b.lon-a.lon)/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));};

async function fetchEquipes(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/equipe?select=*&order=tipo.asc,nome.asc",{headers:HEADERS});
  if(r.status===404) return null;                 // tabela ainda não criada
  if(!r.ok) throw new Error("equipe "+r.status);
  return r.json();
}
async function fetchTssTipo(){
  // tipo_manual pode não existir ainda (sql/frente_tss.sql): se a coluna
  // faltar o PostgREST devolve 400, e aí lemos sem ela.
  let r=await fetch(SUPABASE_URL+"/rest/v1/tss_tipo?select=tss,tipo,confianca,tipo_manual",{headers:HEADERS});
  if(!r.ok) r=await fetch(SUPABASE_URL+"/rest/v1/tss_tipo?select=tss,tipo,confianca",{headers:HEADERS});
  if(!r.ok) return {};
  // A confiança vem junto: é ela que decide quando a medição manda.
  const out={};for(const x of await r.json())
    out[String(x.tss).trim()]={tipo:x.tipo,conf:x.confianca==null?1:+x.confianca,manual:x.tipo_manual||null};
  return out;
}
// Grava (ou apaga, com tipo=null) a frente escolhida à mão para uma TSS.
// Upsert porque a TSS pode nunca ter sido executada e portanto não ter
// linha em tss_tipo — é justamente o caso das que chegam novas.
async function salvarFrenteTss(tss,tipo,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const nome=String(tss).trim();
  // PATCH primeiro, e só na coluna manual: a medição fica intacta, para
  // você poder voltar atrás sem perder o que foi contado no campo.
  const r=await fetch(SUPABASE_URL+`/rest/v1/tss_tipo?tss=eq.${encodeURIComponent(nome)}`,
    {method:"PATCH",headers:{...cab,"Prefer":"return=representation"},
     body:JSON.stringify({tipo_manual:tipo||null})});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  if((await r.json()).length||!tipo) return;
  // TSS que nunca foi executada não tem linha: nasce agora, sem medição
  // (confiança 0), só com a sua escolha.
  const p=await fetch(SUPABASE_URL+"/rest/v1/tss_tipo",{method:"POST",
    headers:{...cab,"Prefer":"return=minimal"},
    body:JSON.stringify([{tss:nome,tipo,confianca:0,execucoes:0,tipo_manual:tipo}])});
  if(!p.ok) throw new Error(`${p.status} ${await p.text()}`);
}
async function fetchCanteiros(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/canteiro?select=*&order=nome.asc",{headers:HEADERS});
  if(!r.ok) return [];                            // tabela ainda nao criada: segue sem canteiro
  return r.json();
}
async function salvarCanteiro(id,campos,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+`/rest/v1/canteiro?id=eq.${encodeURIComponent(id)}`,
    {method:"PATCH",headers:{...cab,"Prefer":"return=representation"},
     body:JSON.stringify({...campos,atualizado_em:new Date().toISOString()})});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json())[0]||null;
}
// Lido até o fim: com todo serviço itinerado o dia passa fácil de mil
// linhas, e o PostgREST cortaria em mil sem avisar. A ordem termina na
// chave da tabela (dia, numero_os, tss).
async function fetchItinerario(dia){
  return lerAteOFim(SUPABASE_URL+`/rest/v1/itinerario?dia=eq.${dia}&select=*&order=equipe.asc,ordem.asc,numero_os.asc,tss.asc`);
}
async function salvarItinerario(dia,linhas,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const del=await fetch(SUPABASE_URL+`/rest/v1/itinerario?dia=eq.${dia}`,{method:"DELETE",headers:cab});
  if(!del.ok) throw new Error(`${del.status} ${await del.text()}`);
  if(!linhas.length) return;
  const res=await fetch(SUPABASE_URL+"/rest/v1/itinerario",{method:"POST",headers:{...cab,"Prefer":"return=minimal"},
    body:JSON.stringify(linhas)});
  if(!res.ok) throw new Error(`${res.status} ${await res.text()}`);
}

// Frentes na ordem em que a operação pensa nelas. OUTROS não entra:
// é o estado de "ainda não definido", não uma frente de verdade.
const TIPOS_ORD=["VAZAMENTO","LIGAÇÃO","ESGOTO","DESOBSTRUÇÃO","NIVELAMENTO","REPOSIÇÃO","ASFALTO","OBRAS","MOTO"];

/* ── ORDEM DAS ETAPAS DENTRO DA MESMA OS ──────────────────
   A OS entra na carteira com UMA TSS; executar essa TSS gera outra
   com o mesmo número de OS. Enquanto as duas estão abertas, a de
   baixo não pode ir antes da de cima — não se repõe o asfalto de um
   buraco que ainda está aberto.

   Os três níveis saíram da tabela execucao (ago/set, 1.083 OS que
   tiveram mais de uma frente executada), não de palpite. Contando
   em quantas OS a primeira frente veio antes da segunda:
     VAZAMENTO   -> ASFALTO      508   (ao contrário: 0)
     ESGOTO      -> ASFALTO      165   (ao contrário: 1)
     NIVELAMENTO -> ASFALTO      121   (ao contrário: 0)
     VAZAMENTO   -> REPOSIÇÃO    322   (ao contrário: 10)
     REPOSIÇÃO   -> ASFALTO       98   (ao contrário: 30)
   Entre os serviços do nível 1 NÃO há ordem: ESGOTO e VAZAMENTO se
   invertem 175 x 58, MOTO e VAZAMENTO 35 x 23. Ali quem entra
   primeiro é quem tem o prazo pior, e disso o passo do PRAZO já
   cuida. Só o que é acabamento de buraco tem ordem obrigatória.

   REPOSIÇÃO -> ASFALTO tem 30 inversões em 128 — acontece de verdade,
   mas a maioria manda. Quem discordar tira a OS da espera na mão, que
   o botão + da lista continua aceitando.

   Medido na carteira de 25/09: segura 2 pares OS+TSS em 764, os dois
   capa asfáltica atrás da base (REPOR CONCRETO num, REPOR SARJETA e
   REPOR GUIA no outro). É pouco porque é raro a OS ter duas etapas
   abertas ao mesmo tempo — 10 OS em 752. O valor da trava não é o
   volume: é não mandar a equipe de asfalto para um buraco aberto.
   ───────────────────────────────────────────────────────── */
// As frentes que abrem o buraco. OUTROS fica FORA de propósito: frente
// não resolvida não é etapa anterior conhecida, e 117 das 764 linhas da
// carteira caem em OUTROS hoje — deixá-las segurando a reposição
// travaria serviço à toa. Etapa 0 = não segura ninguém e não é segurada.
const ABRE=new Set(["VAZAMENTO","LIGAÇÃO","ESGOTO","DESOBSTRUÇÃO","NIVELAMENTO","OBRAS","MOTO"]);
// A etapa sai do NOME da TSS, não da frente — e isso é de propósito.
// A frente responde "de que turma é o serviço" e está medida em quem
// executou; a etapa responde "que lugar ele ocupa na obra". As duas
// discordam num caso real: REPOR PASSEIO ADJACENTE CIMENTADO, REPOR
// PISO INTERNO CIMENTADO e REPOR ASFALTO A FRIO estão medidos como
// VAZAMENTO, porque é a turma do vazamento que os executa — o que é
// verdade sobre a turma e errado sobre a etapa. Se a etapa saísse da
// frente, esses três iriam segurar a reposição da própria OS.
// Os dois subgrupos de REPOSIÇÃO já são a lista curada: ASFALTO é
// acabamento, PISO é base.
const etapaDaTss=(tss,familia,tipo)=>{
  if(matchTssAsfalto(tss)) return 3;                       // acabamento
  if(/^REPOR /.test(norm(tss))) return 2;                  // base
  if(matchFamiliaReposicao(familia)) return 2;             // família da Sabesp
  if(tipo==="ASFALTO") return 3;                           // só se o nome não disse nada
  if(tipo==="REPOSIÇÃO") return 2;
  return ABRE.has(tipo)?1:0;
};

async function salvarEquipe(nome,campos,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+`/rest/v1/equipe?nome=eq.${encodeURIComponent(nome)}`,
    {method:"PATCH",headers:{...cab,"Prefer":"return=representation"},body:JSON.stringify(campos)});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  const j=await r.json();
  return j[0]||null;
}

/* ── Cadastro da equipe ───────────────────────────────────
   O que a equipe atende sai daqui, e é o que o Sugerir obedece.

   Dois níveis, de propósito. A FRENTE é o que resolve 95% dos
   casos: marcou VAZAMENTO, a equipe recebe todas as TSS de
   vazamento, inclusive as que forem cadastradas amanhã. A exceção
   por TSS é para o resto: a equipe de asfalto que também faz
   passeio, a de ligação que não faz cavalete múltiplo. Cadastrar
   153 TSS na mão em 59 equipes ninguém faz duas vezes — por isso a
   frente é a base e a TSS é o remendo.
   ───────────────────────────────────────────────────────── */
function EquipeModal({equipe,equipes,canteiros,tssTipo,sess,onClose,onSalvou,modoNovo,aoAbrirServicos}){
  const [tipos,setTipos]=useState(()=>Array.isArray(equipe.tipos)&&equipe.tipos.length
    ?[...equipe.tipos]:(equipe.tipo&&equipe.tipo!=="OUTROS"?[equipe.tipo]:[]));
  const [extra,setExtra]=useState(()=>[...(equipe.tss_extra||[])]);
  const [bloq,setBloq]=useState(()=>[...(equipe.tss_bloqueado||[])]);
  const [osDia,setOsDia]=useState(equipe.os_por_dia||4);
  const [cant,setCant]=useState(equipe.canteiro_id||"");
  const [lider,setLider]=useState(equipe.lider||"");
  const [zap,setZap]=useState(equipe.whatsapp||"");
  const [ativa,setAtiva]=useState(equipe.ativa!==false);
  const [busca,setBusca]=useState("");
  const [copia,setCopia]=useState([]);            // outras equipes que recebem a mesma cobertura
  const [mostrarCopia,setMostrarCopia]=useState(false);
  const [erro,setErro]=useState("");
  const [indo,setIndo]=useState(false);

  const todasTss=useMemo(()=>Object.entries(tssTipo||{}).map(([tss,tipo])=>({tss,tipo}))
    .sort((a,b)=>a.tipo.localeCompare(b.tipo)||a.tss.localeCompare(b.tss)),[tssTipo]);
  const cobre=t=>(tipos.includes(t.tipo)&&!bloq.includes(t.tss))||extra.includes(t.tss);
  const virar=t=>{
    const daFrente=tipos.includes(t.tipo);
    if(cobre(t)){
      if(daFrente) setBloq(b=>[...new Set([...b,t.tss])]);
      setExtra(e=>e.filter(x=>x!==t.tss));
    }else{
      if(daFrente) setBloq(b=>b.filter(x=>x!==t.tss));
      else setExtra(e=>[...new Set([...e,t.tss])]);
    }
  };
  // Sem busca, mostra o que a equipe atende hoje. Com busca, mostra
  // tudo — é assim que se acrescenta TSS de outra frente.
  const visiveis=useMemo(()=>{
    const q=busca.trim().toUpperCase();
    const base=q?todasTss.filter(t=>t.tss.toUpperCase().includes(q)||t.tipo.includes(q))
      :todasTss.filter(t=>tipos.includes(t.tipo)||extra.includes(t.tss));
    return base.slice(0,400);
  },[todasTss,busca,tipos,extra]);
  const nCobertas=todasTss.filter(cobre).length;
  // Grupo = quem tem HOJE a mesma cobertura desta equipe. É o mesmo
  // critério que o Sugerir usa para agrupar, então o que aparece
  // marcado aqui é o grupo de verdade, não um rótulo à parte.
  const assinatura=eq=>{
    const tp=(Array.isArray(eq?.tipos)&&eq.tipos.length?eq.tipos:[eq?.tipo]).filter(Boolean);
    return [...tp].sort().join("|")+"§"+[...(eq?.tss_extra||[])].sort().join("|")
      +"§"+[...(eq?.tss_bloqueado||[])].sort().join("|");
  };
  const outras=useMemo(()=>(equipes||[]).filter(e=>e.nome!==equipe.nome&&e.ativa!==false)
    .sort((a,b)=>String(a.tipo).localeCompare(String(b.tipo))||a.nome.localeCompare(b.nome)),[equipes,equipe]);
  const mesmaAssinatura=useMemo(()=>{const alvo=assinatura(equipe);
    return outras.filter(e=>assinatura(e)===alvo).map(e=>e.nome);},[outras,equipe]);

  const gravar=async()=>{
    setIndo(true);setErro("");
    try{
      // MODO NOVO: o que o login faz é marcado em "Logins e serviços", e
      // este cadastro NÃO toca nisso. `tss_bloqueado` é a mesma coluna dos
      // serviços desmarcados lá: gravá-la daqui, pela conta das frentes,
      // desfaria calado o que foi marcado. Só vai o que é da equipe.
      if(modoNovo){
        const campos={os_por_dia:Math.max(1,+osDia||1),canteiro_id:cant||null,
          lider:lider.trim()||null,whatsapp:zap.trim()||null,ativa,atualizado_em:new Date().toISOString()};
        const eq=await salvarEquipe(equipe.nome,campos,sess);
        onSalvou([{...equipe,...(eq||{}),...campos}]);setIndo(false);return;
      }
      // A cobertura é o que se copia. Quanto cabe no dia, canteiro,
      // líder e whatsapp são de cada equipe e ficam de fora da cópia.
      const cobertura={tipos,tss_extra:extra,tss_bloqueado:bloq,
        tipo:tipos[0]||"OUTROS",               // frente principal: só agrupa a lista da tela
        atualizado_em:new Date().toISOString()};
      const eq=await salvarEquipe(equipe.nome,{...cobertura,
        os_por_dia:Math.max(1,+osDia||1),canteiro_id:cant||null,
        lider:lider.trim()||null,whatsapp:zap.trim()||null,ativa},sess);
      const salvas=[{...equipe,...(eq||{}),...cobertura}];
      for(const nome of copia){
        const o=await salvarEquipe(nome,cobertura,sess);
        const base=outras.find(x=>x.nome===nome)||{nome};
        salvas.push({...base,...(o||{}),...cobertura});
      }
      onSalvou(salvas);
    }catch(e){setErro(String(e.message||e)+(copia.length?" — confira quais equipes chegaram a ser salvas":""));}
    setIndo(false);
  };

  const campo={padding:"7px 10px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:620,maxHeight:"90vh",padding:20,display:"flex",flexDirection:"column",gap:14,overflow:"hidden"}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>{equipe.nome}</div>
        {modoNovo?<div data-cadastro-novo="1" style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          Aqui fica o que é da equipe: de onde sai, quanto aguenta no dia, líder e whatsapp.</div>
        :<div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          O Sugerir só oferece a esta equipe o que estiver marcado aqui. {nCobertas} serviços atendidos hoje.</div>}
      </div>

      <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",fontSize:12.5,color:C.textMuted}}>
        <label title={modoNovo?"Não é limite: é o peso do login na divisão. Quem aguenta mais fica com região maior.":""}
          style={{display:"flex",alignItems:"center",gap:6}}>Cabe no dia
          <input type="number" min={1} max={30} value={osDia} onChange={e=>setOsDia(e.target.value)} style={{...campo,width:64}}/></label>
        <label style={{display:"flex",alignItems:"center",gap:6}}>Sai de
          <select value={cant} onChange={e=>setCant(e.target.value)} style={campo}>
            <option value="">— sem canteiro —</option>
            {(canteiros||[]).map(k=><option key={k.id} value={k.id}>{k.nome}</option>)}
          </select></label>
        <label style={{display:"flex",alignItems:"center",gap:6}}>
          <input type="checkbox" checked={ativa} onChange={e=>setAtiva(e.target.checked)}/>ativa</label>
      </div>
      <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
        <input value={lider} onChange={e=>setLider(e.target.value)} placeholder="líder" style={{...campo,flex:1,minWidth:140}}/>
        <input value={zap} onChange={e=>setZap(e.target.value)} placeholder="whatsapp" style={{...campo,flex:1,minWidth:140}}/>
      </div>

      {modoNovo&&<div data-faz="1" style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"10px 12px",
        borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt}}>
        <div style={{flex:1,minWidth:200,fontSize:12.5,lineHeight:1.5,color:C.textMuted}}>
          <span style={{color:C.textDim}}>O que este login faz: </span>
          {Array.isArray(equipe.familias)&&equipe.familias.length
            ?<b style={{color:C.text}}>{equipe.familias.join(" · ")}</b>
            :<b style={{color:C.amber}}>sem família marcada — não recebe serviço do Sugerir</b>}
        </div>
        <button onClick={aoAbrirServicos} style={{fontSize:12.5,fontWeight:700,padding:"6px 12px",borderRadius:RAIO,cursor:"pointer",
          border:`1px solid ${A(C.accent,"55")}`,background:A(C.accent,"14"),color:C.accent}}>Mudar em Logins e serviços</button>
      </div>}

      {!modoNovo&&<div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>Frentes que esta equipe atende</div>
        <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
          {TIPOS_ORD.map(t=>{const on=tipos.includes(t);
            return <span key={t} onClick={()=>setTipos(l=>on?l.filter(x=>x!==t):[...l,t])}
              style={{cursor:"pointer",padding:"4px 10px",borderRadius:RAIO,fontSize:12,userSelect:"none",
                border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentBg:"transparent",color:on?C.accent:C.textDim}}>{t}</span>;})}
        </div>
        {!tipos.length&&<div style={{fontSize:11.5,color:C.amber,marginTop:7}}>
          Sem frente marcada a equipe fica de fora do Sugerir e só recebe serviço na mão.</div>}
      </div>}

      {!modoNovo&&<div style={{display:"flex",flexDirection:"column",minHeight:0,flex:1}}>
        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:7}}>
          <div style={{fontSize:11.5,color:C.textDim,flex:1}}>Serviços — desmarque o que ela não faz, ou busque para acrescentar de outra frente</div>
          <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="buscar TSS" style={{...campo,width:180,padding:"5px 8px",fontSize:12}}/>
        </div>
        <div style={{overflowY:"auto",border:`1px solid ${C.border}`,borderRadius:RAIO,minHeight:120}}>
          {visiveis.map(t=>{const on=cobre(t);const fora=!tipos.includes(t.tipo);
            return <div key={t.tss} onClick={()=>virar(t)}
              style={{display:"flex",gap:8,alignItems:"center",padding:"6px 10px",cursor:"pointer",
                borderBottom:`1px solid ${C.border}`,fontSize:12.5,color:on?C.text:C.textDim}}>
              <input type="checkbox" readOnly checked={on} style={{pointerEvents:"none"}}/>
              <span style={{flex:1,minWidth:0}}>{t.tss}</span>
              <span style={{fontSize:10.5,color:fora?C.amber:C.textDim}}>{t.tipo}{fora&&on?" · exceção":""}</span>
            </div>;})}
          {!visiveis.length&&<div style={{padding:12,fontSize:12.5,color:C.textDim}}>
            {busca?"Nenhuma TSS com esse texto.":"Marque uma frente acima para ver os serviços."}</div>}
        </div>
        {(bloq.length>0||extra.length>0)&&<div style={{fontSize:11.5,color:C.textDim,marginTop:7}}>
          {extra.length>0&&<>{extra.length} exceção(ões) de outra frente</>}
          {extra.length>0&&bloq.length>0&&" · "}
          {bloq.length>0&&<>{bloq.length} TSS da frente desmarcada(s)</>}
        </div>}
      </div>}

      {!modoNovo&&tipos.length>0&&<div>
        <div onClick={()=>setMostrarCopia(v=>!v)} style={{cursor:"pointer",fontSize:11.5,color:C.accent,userSelect:"none"}}>
          {mostrarCopia?"▾":"▸"} Aplicar esta cobertura a outras equipes{copia.length?` — ${copia.length} marcada(s)`:""}</div>
        {mostrarCopia&&<div style={{marginTop:7}}>
          <div style={{display:"flex",gap:8,marginBottom:6,fontSize:11.5,alignItems:"center"}}>
            <span onClick={()=>setCopia(mesmaAssinatura)} style={{cursor:"pointer",color:mesmaAssinatura.length?C.accent:C.textDim}}>
              marcar as {mesmaAssinatura.length} que tinham a mesma cobertura</span>
            <span style={{color:C.border}}>|</span>
            <span onClick={()=>setCopia(outras.map(e=>e.nome))} style={{cursor:"pointer",color:C.textDim}}>todas</span>
            <span style={{color:C.border}}>|</span>
            <span onClick={()=>setCopia([])} style={{cursor:"pointer",color:C.textDim}}>limpar</span>
          </div>
          <div style={{maxHeight:150,overflowY:"auto",border:`1px solid ${C.border}`,borderRadius:RAIO}}>
            {outras.map(e=>{const on=copia.includes(e.nome);const igual=mesmaAssinatura.includes(e.nome);
              const cob=Array.isArray(e.tipos)&&e.tipos.length?e.tipos.join(", "):(e.tipo||"sem frente");
              return <div key={e.nome} onClick={()=>setCopia(l=>on?l.filter(x=>x!==e.nome):[...l,e.nome])}
                style={{display:"flex",gap:8,alignItems:"center",padding:"5px 10px",cursor:"pointer",
                  borderBottom:`1px solid ${C.border}`,fontSize:12.5,color:on?C.text:C.textDim}}>
                <input type="checkbox" readOnly checked={on} style={{pointerEvents:"none"}}/>
                <span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{e.nome}</span>
                <span style={{fontSize:10.5,color:igual?C.green:C.textDim,whiteSpace:"nowrap"}}>{igual?"mesma cobertura":cob}</span>
              </div>;})}
            {!outras.length&&<div style={{padding:10,fontSize:12.5,color:C.textDim}}>Nenhuma outra equipe ativa.</div>}
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:6,lineHeight:1.5}}>
            Copia só o que a equipe atende. Quanto cabe no dia, canteiro, líder e whatsapp continuam de cada uma.</div>
        </div>}
      </div>}
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>Erro ao salvar: {erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
        <button onClick={gravar} disabled={indo||!sess} title={sess?"":"Precisa estar logado"}
          style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,cursor:indo||!sess?"default":"pointer",
            border:`1px solid ${A(C.green,"55")}`,background:A(C.green,"14"),color:C.green,opacity:indo||!sess?0.5:1}}>{indo?"Salvando…":"Salvar"}</button>
      </div>
    </div>
  </div>;
}

/* ── Frente de cada serviço ────────────────────────────────
   A família continua sendo a que a Sabesp manda: a aba Pendente não
   muda uma linha. O que se corrige aqui é só a FRENTE — de que
   equipe é aquele serviço no itinerário. São duas perguntas
   diferentes que estavam presas numa só: NIVELAR POÇO DE
   INSPEÇÃO/VISITA é família de esgoto e frente de nivelamento, e
   antes disso não havia como dizer as duas coisas.

   A correção vale para o sistema todo, não para uma equipe: se você
   marcou que a TSS é de NIVELAMENTO, ela é de nivelamento para todas.
   A exceção de uma equipe só continua sendo no cadastro dela.
   ───────────────────────────────────────────────────────── */
function FrenteTssModal({linhas,sess,onClose,onSalvou}){
  const [busca,setBusca]=useState("");
  const [so,setSo]=useState(false);               // só as corrigidas à mão
  const [indo,setIndo]=useState(null);
  const [erro,setErro]=useState("");
  const visiveis=useMemo(()=>{
    const q=busca.trim().toUpperCase();
    return linhas.filter(l=>(!so||l.manual)
      &&(!q||l.tss.toUpperCase().includes(q)||String(l.familia||"").toUpperCase().includes(q)||l.frente.includes(q)))
      .sort((a,b)=>a.frente.localeCompare(b.frente)||a.tss.localeCompare(b.tss)).slice(0,400);
  },[linhas,busca,so]);
  const trocar=async(l,valor)=>{
    setIndo(l.tss);setErro("");
    try{ await salvarFrenteTss(l.tss,valor||null,sess); onSalvou(l.tss,valor||null); }
    catch(e){ setErro(`${l.tss}: ${e.message||e}`); }
    setIndo(null);
  };
  const campo={padding:"4px 7px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:12,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  const nMan=linhas.filter(l=>l.manual).length;
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:760,maxHeight:"90vh",padding:20,display:"flex",flexDirection:"column",gap:12,overflow:"hidden"}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Frente de cada serviço</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          A família fica como a Sabesp manda — a aba Pendente não muda. Aqui você só diz de que
          equipe é o serviço no itinerário. {linhas.length} serviços{nMan?`, ${nMan} corrigido(s) por você`:""}.</div>
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="buscar TSS, família ou frente"
          style={{...campo,flex:1,minWidth:200,padding:"6px 10px",fontSize:12.5}}/>
        <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>
          <input type="checkbox" checked={so} onChange={e=>setSo(e.target.checked)}/>só as que eu corrigi</label>
      </div>
      <div style={{overflowY:"auto",border:`1px solid ${C.border}`,borderRadius:RAIO,minHeight:140}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <tbody>{visiveis.map(l=><tr key={l.tss} style={{borderBottom:`1px solid ${C.border}`}}>
            <td style={{padding:"6px 10px",fontSize:12.5,color:C.text}}>{l.tss}</td>
            <td style={{padding:"6px 10px",fontSize:11,color:C.textDim,whiteSpace:"nowrap"}}>{l.familia||"—"}</td>
            <td style={{padding:"6px 10px",fontSize:10.5,color:l.manual?C.amber:C.textDim,whiteSpace:"nowrap"}}>{l.origem}</td>
            <td style={{padding:"6px 10px",width:150}}>
              <select value={l.manual||""} disabled={indo===l.tss||!sess}
                onChange={e=>trocar(l,e.target.value)}
                style={{...campo,width:"100%",color:l.manual?C.amber:C.textMuted}}>
                <option value="">{l.frente} (automático)</option>
                {[...TIPOS_ORD,"OUTROS"].map(t=><option key={t} value={t}>{t}</option>)}
              </select>
            </td>
          </tr>)}
          {!visiveis.length&&<tr><td style={{padding:12,fontSize:12.5,color:C.textDim}}>Nenhum serviço com esse texto.</td></tr>}
          </tbody>
        </table>
      </div>
      {!sess&&<div style={{fontSize:11.5,color:C.amber}}>Entre com sua conta para corrigir.</div>}
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>Erro ao salvar {erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
      </div>
    </div>
  </div>;
}

/* ── Canteiros ────────────────────────────────────────────
   Duas coisas dependem da coordenada do canteiro e nenhuma das duas
   avisa quando ela falta: a ordem de visita, que sem ponto de partida
   fica na ordem em que a OS foi escolhida, e o link de rota do
   WhatsApp, que simplesmente não aparece.

   Estava só no SQL (UPDATE canteiro SET lat=…), e por isso ficou
   parado. Aqui dá para resolver de duas formas: procurar o endereço
   na biblioteca do próprio sistema — que é o certo, porque ela sabe
   das ruas homônimas e das vielas que o Google não acha — ou colar a
   coordenada à mão quando o canteiro não tem ligação cadastrada, que
   é o caso provável de um pátio.
   ───────────────────────────────────────────────────────── */
function CanteiroModal({canteiros,sess,onClose,onSalvou}){
  const [erro,setErro]=useState("");
  const [indo,setIndo]=useState(null);
  const [form,setForm]=useState(()=>Object.fromEntries((canteiros||[]).map(k=>
    [k.id,{endereco:k.endereco||"",numero:"",lat:k.lat??"",lon:k.lon??"",colar:"",aviso:""}])));
  const mexer=(id,campos)=>setForm(f=>({...f,[id]:{...f[id],...campos}}));

  // A biblioteca é a fonte certa: mesma conta que o painel usa para
  // pôr a OS no mapa, com o mesmo acerto nas ruas de nome repetido.
  const buscar=id=>{
    const v=form[id];
    const c=acharCoord(v.endereco,v.numero);
    if(!c) return mexer(id,{aviso:"Esse endereço não está na biblioteca. Cole a coordenada do pátio à mão, embaixo."});
    mexer(id,{lat:c.lat,lon:c.lon,aviso:`Achei na biblioteca (${c.tipo}) — confira no mapa antes de salvar.`});
  };
  const colar=id=>{
    const c=lerCoord(form[id].colar);
    const e=conferirCoord(c);
    if(e==="trocado") return mexer(id,{lat:c.lon,lon:c.lat,aviso:"Latitude e longitude estavam trocadas — arrumei."});
    if(e) return mexer(id,{aviso:e});
    mexer(id,{lat:c.lat,lon:c.lon,aviso:"Coordenada lida."});
  };
  const gravar=async id=>{
    const v=form[id];
    setIndo(id);setErro("");
    try{
      const lat=v.lat===""?null:+v.lat, lon=v.lon===""?null:+v.lon;
      if(lat!=null&&lon!=null){
        const e=conferirCoord({lat,lon});
        if(e){ setErro(e==="trocado"?"Latitude e longitude parecem trocadas.":e); setIndo(null); return; }
      }
      const salvo=await salvarCanteiro(id,{endereco:v.endereco.trim()||null,lat,lon},sess);
      if(salvo) onSalvou(salvo);
      mexer(id,{aviso:"Salvo ✓"});
    }catch(e){ setErro(e.message||String(e)); }
    setIndo(null);
  };
  const campo={padding:"5px 8px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,
    color:C.text,fontSize:12,fontFamily:"inherit",colorScheme:"var(--c-scheme)"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:700,maxHeight:"90vh",padding:20,display:"flex",flexDirection:"column",gap:14,overflowY:"auto"}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Canteiros</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          De onde cada equipe sai de manhã. Sem a coordenada, a ordem de visita não sai do canteiro
          e o link de rota do WhatsApp não aparece — o resto do itinerário continua funcionando.</div>
      </div>
      {(canteiros||[]).map(k=>{const v=form[k.id]||{};const pronto=v.lat!==""&&v.lon!=="";
        return <div key={k.id} style={{border:`1px solid ${C.border}`,borderRadius:RAIO,padding:14,display:"flex",flexDirection:"column",gap:9}}>
        <div style={{display:"flex",alignItems:"baseline",gap:8}}>
          <div style={{fontSize:13.5,fontWeight:700,color:C.text}}>{k.nome}</div>
          <div style={{fontSize:11,color:pronto?C.green:C.amber}}>{pronto?"com coordenada":"sem coordenada"}</div>
          <div style={{flex:1}}/>
          <div style={{fontSize:11,color:C.textDim}}>atende {(k.municipios||[]).join(", ")||"todos"}</div>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          <input value={v.endereco||""} onChange={e=>mexer(k.id,{endereco:e.target.value})} placeholder="rua do canteiro"
            style={{...campo,flex:1,minWidth:200}}/>
          <input value={v.numero||""} onChange={e=>mexer(k.id,{numero:e.target.value})} placeholder="nº"
            style={{...campo,width:70}}/>
          <button onClick={()=>buscar(k.id)} style={{...campo,cursor:"pointer",color:C.accent,borderColor:A(C.accent,"55"),background:C.accentBg,fontWeight:700}}>Buscar na biblioteca</button>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          <input value={v.colar||""} onChange={e=>mexer(k.id,{colar:e.target.value})}
            placeholder="ou cole a coordenada / o link do Google Maps"
            style={{...campo,flex:1,minWidth:220}}/>
          <button onClick={()=>colar(k.id)} style={{...campo,cursor:"pointer",color:C.textMuted}}>Ler</button>
        </div>
        <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
          <input value={v.lat??""} onChange={e=>mexer(k.id,{lat:e.target.value})} placeholder="lat"
            style={{...campo,...numStyle,width:120}}/>
          <input value={v.lon??""} onChange={e=>mexer(k.id,{lon:e.target.value})} placeholder="lon"
            style={{...campo,...numStyle,width:120}}/>
          {pronto&&<a href={`https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lon}`} target="_blank" rel="noreferrer"
            style={{fontSize:11.5,color:C.accent}}>ver no mapa</a>}
          <div style={{flex:1}}/>
          <button onClick={()=>gravar(k.id)} disabled={indo===k.id||!sess}
            style={{...campo,cursor:sess?"pointer":"default",color:C.green,borderColor:A(C.green,"55"),background:A(C.green,"14"),
              fontWeight:700,opacity:sess?1:.45}}>{indo===k.id?"Salvando…":"Salvar"}</button>
        </div>
        {v.aviso&&<div style={{fontSize:11.5,color:v.aviso.includes("não está")?C.amber:C.green}}>{v.aviso}</div>}
      </div>;})}
      {!canteiros?.length&&<div style={{fontSize:12.5,color:C.textDim}}>
        A tabela <code>canteiro</code> ainda não existe no banco. Rode <code>sql/canteiro.sql</code> no Supabase.</div>}
      {!sess&&<div style={{fontSize:11.5,color:C.amber}}>Entre com sua conta para salvar.</div>}
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>Erro ao salvar: {erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end"}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Fechar</button>
      </div>
    </div>
  </div>;
}

/* ── LOGINS E SERVIÇOS: QUEM FAZ O QUÊ ─────────────────────
   (Bryan, 11/12/2026: "a questão dos logins aqui é muito confusa...
   o dono do login é demitido, a Sabesp não cancela o login dele nem
   cria um novo pra quem assumir, daí quem usa o login é de uma equipe
   que executa serviço diferente... minha ideia é selecionar o login e
   depois a família".)

   O NOME DO LOGIN NÃO DIZ MAIS O QUE ELE FAZ, então isso deixa de sair
   do nome e passa a ser MARCADO aqui, por FAMÍLIA — a família da
   Sabesp, a mesma do Pendente e do Mapa, e não a "frente" que o
   cadastro antigo deduzia.

   A TELA É A IDEIA DELE, EM DOIS PASSOS: a lista de logins à esquerda,
   e à direita as famílias do login escolhido, cada uma um botão de
   marcar. A primeira versão era uma GRADE (login × família, com
   números nos quadrados, botão Salvar e "marcar pelo que fizeram") e
   ele recusou no mesmo dia: "achei bem confuso... não gostei, tenta
   simplificar". NÃO TRAZER A GRADE DE VOLTA.

   O que sobrou de apoio é texto, não número solto: quem está usando o
   login, e em cada família "fez N nos últimos 5 dias" (Resumo do Dia,
   `escala_pistas`). Marca-se olhando o fato, não o nome.

   `familias` NULL = login que ainda não foi marcado aqui. Ele continua
   valendo pelo cadastro antigo (frentes) até o primeiro clique — nada
   muda sozinho no dia em que esta tela entra. Desmarcar tudo devolve
   o login a esse estado. */
async function fetchEscalaPistas(sess,dias=15){
  try{
    const cab=authHeaders(await tokenFresco(sess));
    const r=await fetch(SUPABASE_URL+`/rest/v1/rpc/escala_pistas?p_dias=${dias}`,{headers:cab});
    if(!r.ok) return null;                 // função ainda não instalada: a tela segue sem as pistas
    const j=await r.json();
    return j&&Array.isArray(j.logins)?j:null;
  }catch{ return null; }
}
async function criarEquipe(nome,campos,sess){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+"/rest/v1/equipe",{method:"POST",
    headers:{...cab,"Prefer":"return=representation"},
    body:JSON.stringify([{nome,tipo:"OUTROS",...campos}])});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json())[0]||null;
}
// O que o login atende, pela marcação nova. Uma regra só, usada pela
// janela e pelo Sugerir.
// MARCADO = tem pelo menos uma família. Lista vazia é o mesmo que nada:
// login sem família não faz serviço nenhum.
const loginMarcado=eq=>Array.isArray(eq?.familias)&&eq.familias.length>0;
// Só a família e os serviços desmarcados dela. O `tss_extra` do cadastro
// antigo NÃO vale aqui: a janela não o mostra, e regra que ninguém vê na
// tela dá serviço a login que parece não fazer aquilo.
const atendePorFamilia=(eq,familia,tss)=>{
  const t=norm(tss);
  if((eq.tss_bloqueado||[]).some(x=>norm(x)===t)) return false;
  return (eq.familias||[]).some(f=>norm(f)===norm(familia));
};
// a malha de ruas, lida e montada uma vez só (é meio mega)
let _rede=null;
const redeDeRuas=()=>_rede||(_rede=import("./data/ruasGrafo.json").then(m=>criarRede(m.default||m)).catch(e=>{_rede=null;throw e;}));

function EscalaLoginsModal({equipes,candidatos,famDeTss,atende,sess,onClose,onSalvou,inicial}){
  const [pistas,setPistas]=useState(undefined);       // undefined = carregando · null = sem a função
  const [loc,setLoc]=useState({});                    // nome → {familias,bloq}: o que foi clicado aqui (já a caminho do banco)
  const [sel,setSel]=useState(inicial||null);         // o login escolhido na lista (vindo do Cadastro, já abre nele)
  const [busca,setBusca]=useState("");
  const [verParados,setVerParados]=useState(false);
  const [tssHist,setTssHist]=useState([]);            // todo serviço que a carteira já teve (v_tss_familia)
  const [famAberta,setFamAberta]=useState(null);      // a família cujos serviços estão sendo escolhidos
  const [marc,setMarc]=useState(()=>new Set());       // norm(serviço) marcado nessa janelinha
  const [gravando,setGravando]=useState(0);
  const [salvo,setSalvo]=useState(null);              // último login gravado, para o "salvo ✓"
  const [erro,setErro]=useState("");
  const fila=useRef(Promise.resolve());               // um pedido de cada vez, na ordem dos cliques
  const criados=useRef(new Set());
  useEffect(()=>{let vivo=true;fetchEscalaPistas(sess).then(p=>{if(vivo)setPistas(p);});return()=>{vivo=false;};},[sess]);
  const famRef=useRef(null);famRef.current=famAberta;
  useEffect(()=>{const t=e=>{if(e.key!=="Escape")return;if(famRef.current)setFamAberta(null);else onClose();};
    window.addEventListener("keydown",t);return()=>window.removeEventListener("keydown",t);},[onClose]);
  // Os serviços de cada família, inclusive os que não têm nada aberto hoje:
  // sem isso só daria para desmarcar o que está na carteira neste momento.
  // São umas centenas de linhas (uma por serviço). Falhando, a lista fica
  // só com o que está aberto e o que os logins levaram para a rua.
  useEffect(()=>{let vivo=true;(async()=>{try{
    const r=await fetch(SUPABASE_URL+"/rest/v1/v_tss_familia?select=tss&order=tss.asc",{headers:authHeaders(await tokenFresco(sess))});
    if(r.ok){const d=await r.json();if(vivo&&Array.isArray(d))setTssHist(d.map(x=>String(x.tss||"").trim()).filter(Boolean));}
  }catch{}})();return()=>{vivo=false;};},[sess]);

  const semColuna=equipes.length>0&&!("familias" in equipes[0]);
  const famDe=useCallback(tss=>famDeTss.get(norm(tss))||null,[famDeTss]);

  // uma linha por login: os do cadastro e os que foram para a rua sem estar nele
  const linhas=useMemo(()=>{
    const m=new Map();
    for(const e of equipes) m.set(e.nome,{nome:e.nome,eq:e,pista:null});
    for(const p of pistas?.logins||[]){const x=m.get(p.login)||{nome:p.login,eq:null,pista:null};x.pista=p;m.set(p.login,x);}
    return [...m.values()].map(x=>{
      const porFam=new Map();let total=0,recente=0;
      for(const [tss,v] of Object.entries(x.pista?.tss||{})){
        const f=famDe(tss);const [a,b]=Array.isArray(v)?v:[v,0];total+=a;recente+=b;
        if(!f) continue;const o=porFam.get(f)||{n:0,r:0};o.n+=a;o.r+=b;porFam.set(f,o);
      }
      // não foi para a rua na janela do resumo — só dá para dizer isso com o resumo lido
      return {...x,porFam,total,recente,parado:!!pistas&&!x.pista};
    }).sort((a,b)=>(a.parado?1:0)-(b.parado?1:0)||a.nome.localeCompare(b.nome));
  },[equipes,pistas,famDe]);

  // o estado de um login: o que foi clicado aqui, senão o que está no banco
  const est=useCallback(l=>loc[l.nome]||{familias:Array.isArray(l.eq?.familias)&&l.eq.familias.length?l.eq.familias:null,
    bloq:l.eq?.tss_bloqueado||[]},[loc]);
  const comoEquipe=useCallback(l=>{const s=est(l);
    return {...(l.eq||{nome:l.nome,tipo:"OUTROS",tipos:[],ativa:true}),familias:s.familias,tss_bloqueado:s.bloq};},[est]);
  const temFam=(s,f)=>(s.familias||[]).some(x=>norm(x)===norm(f));

  // as famílias que viram botão: as que têm serviço aberto (da maior para a
  // menor) e as que algum login já tem marcada
  const familias=useMemo(()=>{
    const n=new Map();
    for(const c of candidatos){const f=String(c.r["Família"]||"").trim();if(f)n.set(f,(n.get(f)||0)+1);}
    for(const l of linhas) for(const f of est(l).familias||[]) if(![...n.keys()].some(x=>norm(x)===norm(f))) n.set(f,0);
    return [...n.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([f,q])=>({f,q}));
  },[candidatos,linhas,est]);
  // os serviços de cada família: norm(família) → [{k: norm(serviço), nome, abertos}].
  // A grafia que fica é a da carteira; depois a do resumo do dia, depois a do histórico.
  const tssDaFam=useMemo(()=>{
    const m=new Map();
    const poe=(f,tss,aberto)=>{if(!f||!tss)return;const kf=norm(f),k=norm(tss);
      if(!m.has(kf))m.set(kf,new Map());const o=m.get(kf).get(k)||{k,nome:tss,abertos:0};o.abertos+=aberto;m.get(kf).set(k,o);};
    for(const c of candidatos) poe(String(c.r["Família"]||"").trim(),c.tss,1);
    for(const p of pistas?.logins||[]) for(const tss of Object.keys(p.tss||{})) poe(famDe(tss),tss,0);
    for(const tss of tssHist) poe(famDe(tss),tss,0);
    const o=new Map();
    for(const [kf,mm] of m) o.set(kf,[...mm.values()].sort((a,b)=>b.abertos-a.abertos||a.nome.localeCompare(b.nome)));
    return o;
  },[candidatos,pistas,tssHist,famDe]);
  const servicosDa=f=>tssDaFam.get(norm(f))||[];
  const bloqDa=(s,f)=>{const ks=new Set(servicosDa(f).map(x=>x.k));return s.bloq.filter(t=>ks.has(norm(t)));};

  /* NÃO HÁ BOTÃO SALVAR NA JANELA: o que grava é o "Confirmar" da
     janelinha de serviços (e o "Tirar esta família"). A grade tinha
     "mudança ainda não salva", "Salvar (3)" e "Fechar sem salvar?", e
     era mais uma coisa para entender. Os pedidos vão em fila, um de
     cada vez, na ordem — dois seguidos no mesmo login não podem chegar
     ao banco trocados. Falhando, o login volta ao que estava gravado e
     a tela diz o motivo. */
  const mexer=(l,novo)=>{
    if(semColuna||!sess) return;
    setErro("");setSalvo(null);
    const s={...est(l),...novo};
    if(!s.familias||!s.familias.length) s.familias=null;        // nada marcado = login ainda não marcado
    const nome=l.nome,tinha=!!l.eq;
    setLoc(m=>({...m,[nome]:s}));
    setGravando(n=>n+1);
    fila.current=fila.current.then(async()=>{
      try{
        const campos={familias:s.familias,tss_bloqueado:s.bloq};
        const r=(tinha||criados.current.has(nome))?await salvarEquipe(nome,campos,sess):await criarEquipe(nome,campos,sess);
        criados.current.add(nome);
        if(r) onSalvou([r]);
        setSalvo(nome);
      }catch(e){
        setLoc(m=>{const o={...m};delete o[nome];return o;});
        setErro(/familias|PGRST204|42703/.test(String(e.message))?"O banco ainda não tem a coluna nova. Rode o sql/escala_logins.sql no Supabase."
          :"Não gravou "+nome+": "+(e.message||e));
      }
      setGravando(n=>n-1);
    });
  };
  /* CLICAR NA FAMÍLIA ABRE OS SERVIÇOS DELA. (Bryan, 11/12/2026: "assim
     ficará muito generalizado... ao selecionar uma família, deve abrir
     um modal com as tss, porque nem sempre uma equipe faz todas as tss
     da família".) Família nova abre com tudo marcado; a já marcada abre
     como está. O que fica gravado é a família + os serviços DESMARCADOS
     (`tss_bloqueado`) — então serviço novo que a Sabesp criar dentro da
     família entra sozinho para quem faz a família, em vez de ficar sem
     ninguém. */
  const abrirFamilia=(l,f)=>{
    const s=est(l),todos=servicosDa(f);
    const fora=new Set(temFam(s,f)?s.bloq.map(norm):[]);
    setMarc(new Set(todos.filter(x=>!fora.has(x.k)).map(x=>x.k)));
    setFamAberta(f);
  };
  const tirarFamilia=(l,f)=>{const s=est(l),meus=new Set(bloqDa(s,f));
    mexer(l,{familias:(s.familias||[]).filter(x=>norm(x)!==norm(f)),bloq:s.bloq.filter(t=>!meus.has(t))});setFamAberta(null);};
  const confirmarFamilia=(l,f)=>{
    const s=est(l),todos=servicosDa(f);
    if(todos.length&&!todos.some(x=>marc.has(x.k))) return tirarFamilia(l,f);   // nada marcado = não faz a família
    const meus=new Set(bloqDa(s,f));
    mexer(l,{familias:temFam(s,f)?s.familias:[...(s.familias||[]),f],
      bloq:[...s.bloq.filter(t=>!meus.has(t)),...todos.filter(x=>!marc.has(x.k)).map(x=>x.nome)]});
    setFamAberta(null);
  };

  /* A MÁXIMA: serviço aberto que nenhum login faz.
     LOGIN PARADO E NÃO MARCADO NÃO CONTA. Está no cadastro, ativo, com
     a frente antiga — e não vai para a rua há duas semanas. Contá-lo
     daria "todo serviço tem login" para uma família que só tem login
     morto. Marcou aqui (ou foi para a rua), conta. */
  const semLogin=useMemo(()=>{
    const eqs=linhas.filter(l=>l.eq?.ativa!==false&&!(l.parado&&est(l).familias===null)).map(comoEquipe);
    const sem=new Map();let total=0;                      // família → {n, tss: serviço → n}
    for(const c of candidatos){
      if(eqs.some(e=>atende(e,c))) continue;
      const f=String(c.r["Família"]||"").trim();const o=sem.get(f)||{n:0,tss:new Map()};
      o.n++;o.tss.set(c.tss,(o.tss.get(c.tss)||0)+1);sem.set(f,o);total++;
    }
    return {porFam:sem,total};
  },[linhas,est,comoEquipe,candidatos,atende]);

  const q=norm(busca.trim());
  const casa=l=>!q||norm(l.nome).includes(q)||norm(l.pista?.lider||"").includes(q);
  const naRua=linhas.filter(l=>!l.parado||est(l).familias!==null);
  const parados=linhas.filter(l=>l.parado&&est(l).familias===null);
  const visiveis=[...naRua,...(verParados||q?parados:[])].filter(casa);
  const marcados=naRua.filter(l=>est(l).familias!==null).length;
  const atual=linhas.find(l=>l.nome===sel)||null;
  const sA=atual?est(atual):null;
  const dm=d=>d?fmtDiaShort(String(d).slice(0,10)):"";
  const resumoDe=l=>{const s=est(l);if(s.familias===null) return null;
    return s.familias.map(f=>{const tot=servicosDa(f).length,nb=bloqDa(s,f).length;return nb?`${f} (${tot-nb} de ${tot})`:f;}).join(" · ");};
  const escolher=nome=>{setSel(nome);setFamAberta(null);setSalvo(null);};
  const trava=semColuna||!sess;
  const rot={fontSize:11,fontWeight:700,letterSpacing:"0.08em",color:C.textDim,textTransform:"uppercase"};

  return <div style={{position:"fixed",inset:0,zIndex:1100,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center"}}>
    <div data-escala="1" style={{width:"min(1020px,96vw)",height:"min(740px,94vh)",background:C.bg,
      border:`1px solid ${C.border}`,borderRadius:14,boxShadow:"0 24px 80px rgba(0,0,0,0.6)",display:"flex",flexDirection:"column",overflow:"hidden"}}>
      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",gap:12,alignItems:"center"}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Logins e serviços</div>
          <div style={{fontSize:12.5,color:C.textMuted,marginTop:2}}>Escolha o login, clique na família e marque os serviços que ele faz.</div>
        </div>
        <button onClick={onClose} style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,cursor:"pointer",
          border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text}}>✕ Fechar</button>
      </div>
      {(semColuna||erro)&&<div style={{padding:"8px 18px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,color:erro?C.red:C.amber}}>
        {erro||<>O banco ainda não tem a coluna nova: rode o <code>sql/escala_logins.sql</code> no Supabase. Dá para olhar, mas não para marcar.</>}</div>}
      {candidatos.length>0&&<div data-sem-login={semLogin.total} style={{padding:"8px 18px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,
        color:semLogin.total?C.red:C.green}}>
        {semLogin.total?<><b>Sem nenhum login que faça:</b> {[...semLogin.porFam.entries()].sort((a,b)=>b[1].n-a[1].n)
          // família inteira sem login: o nome dela. Só alguns serviços dela: o nome de cada um —
          // senão a faixa acusa uma família que tem login marcado e ninguém entende por quê.
          .map(([f,o])=>o.n===(familias.find(x=>x.f===f)?.q||0)?`${f} (${o.n} serviço${o.n===1?"":"s"})`
            :`${f}: ${[...o.tss.entries()].sort((a,b)=>b[1]-a[1]).map(([t,n])=>`${t} (${n})`).join(", ")}`).join(" · ")}</>
          :"Todo serviço aberto tem pelo menos um login que faz."}</div>}
      <div style={{flex:1,minHeight:0,display:"grid",gridTemplateColumns:"340px minmax(0,1fr)"}}>
        {/* 1 · o login */}
        <div style={{borderRight:`1px solid ${C.border}`,display:"flex",flexDirection:"column",minHeight:0}}>
          <div style={{padding:"12px 14px 8px"}}>
            <div style={{...rot,display:"flex",justifyContent:"space-between"}}><span>1 · Login</span>
              <span style={{...numStyle,letterSpacing:0,textTransform:"none",fontWeight:400}}>{marcados} de {naRua.length} marcados</span></div>
            <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="procurar login ou pessoa"
              style={{marginTop:8,width:"100%",boxSizing:"border-box",fontSize:13,padding:"7px 10px",borderRadius:RAIO,
                border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontFamily:"inherit",colorScheme:"var(--c-scheme)"}}/>
          </div>
          <div style={{flex:1,overflowY:"auto",padding:"0 8px 10px"}}>
            {visiveis.map(l=>{const r=resumoDe(l),on=sel===l.nome;
              return <div key={l.nome} data-login={l.nome} data-marcado={r===null?"0":"1"} onClick={()=>escolher(l.nome)}
                style={{cursor:"pointer",padding:"8px 10px",borderRadius:RAIO,marginBottom:2,
                  border:`1px solid ${on?C.accent:"transparent"}`,background:on?C.sideActive:"transparent",opacity:l.parado?.6:1}}>
                <div style={{fontSize:13,fontWeight:600,color:C.text,overflowWrap:"anywhere"}}>{l.nome}</div>
                {l.pista?.lider&&<div style={{fontSize:11.5,color:C.textDim,marginTop:1}}>{l.pista.lider}</div>}
                <div style={{fontSize:11.5,marginTop:2,fontWeight:600,color:r===null?C.textDim:C.accent}}>{r===null?"sem família":r}</div>
              </div>;})}
            {!visiveis.length&&<div style={{padding:14,fontSize:12.5,color:C.textDim}}>{pistas===undefined?"Lendo os logins…":"Nenhum login com esse nome."}</div>}
            {parados.length>0&&!q&&<div onClick={()=>setVerParados(v=>!v)} style={{cursor:"pointer",padding:"10px 10px 4px",fontSize:12,color:C.textDim,
              textDecoration:"underline",textUnderlineOffset:3}}>
              {verParados?"esconder":"mostrar"} {parados.length} login{parados.length===1?"":"s"} que não {parados.length===1?"foi":"foram"} para a rua em 15 dias</div>}
          </div>
        </div>
        {/* 2 · o que ele faz */}
        <div style={{overflowY:"auto",padding:"14px 20px 20px"}}>
          {!atual?<div style={{height:"100%",display:"flex",alignItems:"center",justifyContent:"center",color:C.textDim,fontSize:14}}>
            ← Escolha um login na lista</div>
          :<>
            <div style={rot}>2 · O que este login faz?</div>
            <div data-atual={atual.nome} style={{fontSize:17,fontWeight:700,color:C.text,marginTop:8,overflowWrap:"anywhere"}}>{atual.nome}</div>
            <div style={{fontSize:12.5,color:C.textMuted,marginTop:3,minHeight:18}}>
              {atual.pista?<>Quem está usando: <b style={{color:C.text}}>{atual.pista.lider||"sem nome no resumo do dia"}</b>
                {atual.pista.trocou&&<span style={{color:C.amber}}> — assumiu em {dm(atual.pista.lider_desde)}</span>}</>
                :pistas?"Não foi para a rua nos últimos 15 dias.":""}
              {salvo===atual.nome&&!gravando&&<span data-salvo="1" style={{color:C.green,marginLeft:10}}>salvo ✓</span>}
              {gravando>0&&<span style={{color:C.textDim,marginLeft:10}}>salvando…</span>}
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(250px,1fr))",gap:8,marginTop:14}}>
              {familias.map(({f})=>{const on=temFam(sA,f),h=atual.porFam.get(f);
                const fez=h?(atual.recente>0?h.r:h.n):0,tot=servicosDa(f).length,nb=on?bloqDa(sA,f).length:0;
                return <button key={f} data-fam={f} data-on={on?"1":"0"} disabled={trava} onClick={()=>abrirFamilia(atual,f)}
                  style={{display:"flex",gap:10,alignItems:"center",textAlign:"left",padding:"10px 12px",borderRadius:RAIO,
                    cursor:trava?"default":"pointer",fontFamily:"inherit",opacity:trava?.6:1,
                    border:`1.5px solid ${on?C.accent:C.border}`,background:on?C.sideActive:C.cardAlt,color:C.text}}>
                  <span style={{flex:"0 0 20px",height:20,borderRadius:5,display:"flex",alignItems:"center",justifyContent:"center",
                    fontSize:13,fontWeight:700,color:"#fff",background:on?C.accent:"transparent",border:`1.5px solid ${on?C.accent:C.textDim}`}}>{on?"✓":""}</span>
                  <span style={{minWidth:0}}>
                    <span style={{display:"block",fontSize:13.5,fontWeight:600}}>{f}</span>
                    {on&&<span style={{display:"block",fontSize:11.5,color:nb?C.amber:C.accent,marginTop:1}}>
                      {nb?`${tot-nb} de ${tot} serviços`:"todos os serviços"}</span>}
                    {fez>0&&<span style={{display:"block",fontSize:11.5,color:C.textMuted,marginTop:1}}>
                      fez {fez} {atual.recente>0?"nos últimos 5 dias":"em 15 dias"}</span>}
                  </span>
                </button>;})}
            </div>
            {!familias.length&&<div style={{marginTop:14,fontSize:12.5,color:C.textDim}}>Não há serviço aberto na carteira para listar as famílias.</div>}
            {sA.familias===null&&<div data-sem-familia="1" style={{marginTop:14,fontSize:12,color:C.textDim}}>
              Sem família marcada, este login não recebe serviço nenhum do Sugerir.</div>}
          </>}
        </div>
      </div>
    </div>
    {atual&&famAberta&&(()=>{
      const f=famAberta,todos=servicosDa(f),ja=temFam(sA,f),nm=todos.filter(x=>marc.has(x.k)).length;
      const feito=new Map(Object.entries(atual.pista?.tss||{}).map(([t,v])=>[norm(t),Array.isArray(v)?v:[v,0]]));
      const fezDe=k=>{const v=feito.get(k);return v?(atual.recente>0?v[1]:v[0]):0;};
      const tem=todos.some(x=>fezDe(x.k)>0);
      const virar=k=>setMarc(m=>{const o=new Set(m);o.has(k)?o.delete(k):o.add(k);return o;});
      const lk={cursor:"pointer",color:C.accent,textDecoration:"underline",textUnderlineOffset:3};
      const bt=(txt,fn,cor,cheio,dt)=><button data-acao={dt} onClick={fn} style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,
        cursor:"pointer",fontFamily:"inherit",border:`1px solid ${cheio?cor:A(cor,"55")}`,background:cheio?cor:"transparent",color:cheio?"#fff":cor}}>{txt}</button>;
      return <div style={{position:"fixed",inset:0,zIndex:1200,background:"rgba(0,0,0,0.55)",display:"flex",alignItems:"center",justifyContent:"center"}}>
        <div data-servicos={f} style={{width:"min(560px,94vw)",maxHeight:"86vh",background:C.bg,border:`1px solid ${C.border}`,borderRadius:14,
          boxShadow:"0 24px 80px rgba(0,0,0,0.6)",display:"flex",flexDirection:"column",overflow:"hidden"}}>
          <div style={{padding:"14px 18px 10px",borderBottom:`1px solid ${C.border}`}}>
            <div style={{fontSize:16,fontWeight:700,color:C.text}}>{f}</div>
            <div style={{fontSize:12.5,color:C.textMuted,marginTop:2,overflowWrap:"anywhere"}}>{atual.nome}</div>
            <div style={{fontSize:12.5,color:C.text,marginTop:10}}>Marque os serviços que este login faz:</div>
            {todos.length>1&&<div style={{fontSize:12,marginTop:6,display:"flex",gap:14,flexWrap:"wrap"}}>
              <span data-acao="todos" style={lk} onClick={()=>setMarc(new Set(todos.map(x=>x.k)))}>marcar todos</span>
              <span data-acao="nenhum" style={lk} onClick={()=>setMarc(new Set())}>desmarcar todos</span>
              {tem&&<span data-acao="fez" style={lk} onClick={()=>setMarc(new Set(todos.filter(x=>fezDe(x.k)>0).map(x=>x.k)))}>só os que ele fez</span>}
            </div>}
          </div>
          <div style={{flex:1,overflowY:"auto",padding:"8px 18px"}}>
            {todos.map(x=>{const on=marc.has(x.k),fz=fezDe(x.k);
              return <label key={x.k} data-tss={x.nome} data-faz={on?"1":"0"} style={{display:"flex",gap:10,alignItems:"center",padding:"6px 0",
                fontSize:13.5,color:on?C.text:C.textDim,cursor:"pointer",borderBottom:`1px solid ${C.border}`}}>
                <input type="checkbox" checked={on} onChange={()=>virar(x.k)} style={{accentColor:C.accent,width:16,height:16,flex:"0 0 auto"}}/>
                <span style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}>{x.nome}</span>
                <span style={{fontSize:11.5,color:C.textMuted,whiteSpace:"nowrap",textAlign:"right"}}>
                  {x.abertos>0&&<>{x.abertos} aberto{x.abertos===1?"":"s"}</>}{x.abertos>0&&fz>0?" · ":""}{fz>0&&<>fez {fz}</>}</span>
              </label>;})}
            {!todos.length&&<div style={{padding:"10px 0",fontSize:12.5,color:C.textDim}}>
              Não conheço os serviços desta família. Confirmando, o login passa a fazer a família inteira.</div>}
          </div>
          <div style={{padding:"12px 18px",borderTop:`1px solid ${C.border}`,display:"flex",gap:8,alignItems:"center"}}>
            {ja&&bt("Tirar esta família",()=>tirarFamilia(atual,f),C.red,false,"tirar")}
            <span style={{flex:1}}/>
            {bt("Cancelar",()=>setFamAberta(null),C.textMuted,false,"cancelar")}
            {bt(todos.length?(nm?`Confirmar (${nm} de ${todos.length})`:(ja?"Confirmar: não faz nenhum":"Nenhum marcado")):"Confirmar",
              ()=>(todos.length&&!nm&&!ja)?setFamAberta(null):confirmarFamilia(atual,f),C.accent,true,"confirmar")}
          </div>
        </div>
      </div>;})()}
  </div>;
}

function ItinerarioView({rawRows,notas,sess}){
  const amanha=()=>{const d=new Date();d.setDate(d.getDate()+1);return diaISO(d);};
  const [dia,setDia]=useState(amanha);
  const [equipes,setEquipes]=useState(null);      // null = carregando; [] = tabela vazia
  const [semTabela,setSemTabela]=useState(false);
  const [tssTipo,setTssTipo]=useState({});
  const [plano,setPlano]=useState([]);            // [{equipe,numero_os,tss,ordem,...}]
  const [sel,setSel]=useState(null);              // equipe selecionada
  const [aviso,setAviso]=useState("");
  const [salvando,setSalvando]=useState(false);
  const [coordVer,setCoordVer]=useState(0);
  const [canteiros,setCanteiros]=useState([]);
  const [reserva,setReserva]=useState(0);         // % do dia guardado para urgencia da Sabesp
  const [editando,setEditando]=useState(null);   // equipe aberta no cadastro
  const [vendoFrentes,setVendoFrentes]=useState(false);
  const [vendoCanteiros,setVendoCanteiros]=useState(false);
  const [vendoEscala,setVendoEscala]=useState(false);
  const [famPorTss,setFamPorTss]=useState({});   // norm(TSS) → família, do histórico do pendente
  useEffect(()=>{let vivo=true;fetchTssToFamiliaMap().then(m=>{if(vivo)setFamPorTss(m||{});}).catch(()=>{});
    return()=>{vivo=false;};},[]);

  useEffect(()=>{(async()=>{
    try{const [e,t,k]=await Promise.all([fetchEquipes(),fetchTssTipo(),fetchCanteiros()]);
      if(e===null){setSemTabela(true);setEquipes([]);return;}
      setEquipes(e);setTssTipo(t);setCanteiros(k||[]);setSel(s=>s||e.find(x=>x.ativa)?.nome||null);
    }catch(err){setAviso("Erro ao carregar equipes: "+err.message);setEquipes([]);}
  })();},[]);
  useEffect(()=>{(async()=>{try{setPlano(await fetchItinerario(dia));}catch{}})();},[dia]);
  // Coordenadas das ruas em jogo, para agrupar por proximidade.
  useEffect(()=>{if(!rawRows?.length)return;let vivo=true;
    carregarRuas(rawRows.map(r=>ruaKey(r["Endereço"]))).finally(()=>{if(vivo)setCoordVer(v=>v+1);});
    return()=>{vivo=false;};},[rawRows]);

  // Frente de cada TSS, pela regra do frenteDaTss: nome da TSS, depois
  // medição firme, depois família. É este mapa que o Sugerir e o
  // cadastro da equipe usam.
  // Família de cada TSS: o histórico do pendente, atualizado pelo pendente
  // de hoje. É a família da Sabesp — não é tocada em lugar nenhum.
  const famDeTss=useMemo(()=>{
    const fam=new Map(Object.entries(famPorTss||{}));
    for(const r of rawRows||[]){
      const t=String(r["TSS"]||"").trim();
      if(t&&r["Família"]) fam.set(norm(t),r["Família"]);
    }
    return fam;
  },[famPorTss,rawRows]);
  const tssTipoEf=useMemo(()=>{
    const nomes=new Set(Object.keys(tssTipo||{}));
    for(const r of rawRows||[]){
      const t=String(r["TSS"]||"").trim();if(!t) continue;
      if(familiaTssVisivel(r["Família"],t)) nomes.add(t);
    }
    const out={};
    for(const t of nomes){const n=frenteDaTss(t,famDeTss.get(norm(t)),tssTipo?.[t]);if(n) out[t]=n;}
    return out;
  },[famDeTss,tssTipo,rawRows]);
  // Uma linha por TSS para a tela de frentes: o que ela é hoje e por quê.
  const linhasFrente=useMemo(()=>Object.keys(tssTipoEf).map(t=>{
    const familia=famDeTss.get(norm(t))||null, med=tssTipo?.[t];
    return {tss:t,familia,frente:tssTipoEf[t],manual:med?.manual||null,
      origem:origemDaFrente(t,familia,med)};
  }),[tssTipoEf,famDeTss,tssTipo]);
  const notaDe=useMemo(()=>{
    const m=new Map();const dig=v=>String(v??"").replace(/\D/g,"");
    for(const n of notas||[]) m.set(dig(n.numero_os)+"§"+String(n.tss).trim(),n);
    return m;},[notas]);
  /* O IMPEDIMENTO É DA OS, e por isso tem mapa próprio, por número.
     Antes a trava era lida só da nota daquele par: marcada a CONVIAS
     no vazamento, a reposição da MESMA OS entrava no itinerário
     limpa, e a equipe ia para um buraco que a prefeitura mandou
     parar. É o mesmo que a tabela e a lateral passaram a enxergar
     em 07/12/2026. */
  const travaDaOS=useMemo(()=>{
    const m=new Map();const dig=v=>String(v??"").replace(/\D/g,"");
    for(const n of notas||[]){
      // TAGS_DA_OS, não TAGS_TRAVA: a LAJE trava o serviço em que foi
      // marcada e só ele — quem atravessa para os irmãos é o dono do
      // buraco (CONVIAS, GEOINFRA).
      const t=(n.tags||[]).find(x=>TAGS_DA_OS.includes(x));
      if(t&&!m.has(dig(n.numero_os))) m.set(dig(n.numero_os),t);
    }
    return m;},[notas]);

  // Cada linha do pendente vira um candidato com o que a decisão precisa.
  const candidatos=useMemo(()=>{
    const dig=v=>String(v??"").replace(/\D/g,"");
    return (rawRows||[]).filter(r=>VALID_ATCS.includes(Number(r["ATC"]))&&familiaTssVisivel(r["Família"],r["TSS"]))
      .map(r=>{
        const os=String(r["Número OS"]||"").trim(),tss=String(r["TSS"]||"").trim();
        const n=notaDe.get(dig(os)+"§"+tss);
        const tags=n?.tags||[];
        const trava=tags.find(t=>TAGS_TRAVA.includes(t))||travaDaOS.get(dig(os))||null;
        const agendado=tags.includes("AGENDADO")?String(n.agendado_para||"").slice(0,10):null;
        const c=acharCoord(r["Endereço"],r["Número"],r["SF"]);
        return {r,os,tss,tags,trava,agendado,nota:n?.nota||null,
          setor:String(r["SF"]??"").trim(),
          tipo:tipoDoServico(tss,r["Família"],tssTipoEf),
          etapa:etapaDaTss(tss,r["Família"],tipoDoServico(tss,r["Família"],tssTipoEf)),
          min:minutosResiduais(r["Tempo Residual"]),
          coord:c?{lat:c.lat,lon:c.lon,exata:c.tipo==="exato"||c.ligacao}:null};
      });
  },[rawRows,notaDe,travaDaOS,tssTipoEf,coordVer]);

  const chave=x=>x.os+"§"+x.tss;
  const noPlano=useMemo(()=>new Set(plano.map(p=>String(p.numero_os).trim()+"§"+String(p.tss).trim())),[plano]);
  const disponiveis=useMemo(()=>candidatos.filter(c=>
    !c.trava && (!c.agendado||c.agendado===dia) && !noPlano.has(chave(c))),[candidatos,noPlano,dia]);
  const travadas=useMemo(()=>candidatos.filter(c=>c.trava||(c.agendado&&c.agendado!==dia)),[candidatos,dia]);

  // ---- etapa anterior da mesma OS ainda aberta ----
  // Vale por número de OS, não por endereço: é o mesmo buraco. Guarda
  // qual TSS está segurando, para a tela poder dizer o motivo em vez
  // de só esconder a linha.
  const esperando=useMemo(()=>{
    const porOS=new Map();
    for(const c of candidatos){
      if(!porOS.has(c.os)) porOS.set(c.os,[]);
      porOS.get(c.os).push(c);
    }
    const m=new Map();
    for(const lista of porOS.values()){
      if(lista.length<2) continue;
      for(const c of lista){
        if(c.etapa<2) continue;              // só reposição e asfalto esperam alguém
        const antes=lista.filter(o=>o.etapa>=1&&o.etapa<c.etapa);
        if(antes.length) m.set(chave(c),antes.map(o=>o.tss).join(", "));
      }
    }
    return m;
  },[candidatos]);
  const segurada=c=>esperando.get(chave(c))||null;
  // O que o Sugerir pode distribuir: livre e com a etapa anterior já
  // fechada. As em espera continuam na lista de baixo, marcadas.
  const prontas=useMemo(()=>disponiveis.filter(c=>!esperando.has(chave(c))),[disponiveis,esperando]);
  const emEspera=useMemo(()=>disponiveis.filter(c=>esperando.has(chave(c))),[disponiveis,esperando]);
  // Etapa fora de ordem dentro do dia de uma equipe: só acontece se
  // ele puser as duas na mão. Não corrige sozinho — avisa na linha.
  const foraDeOrdem=useMemo(()=>{
    const etapaDe=new Map(candidatos.map(c=>[chave(c),c.etapa]));
    const etapaP=p=>etapaDe.get(String(p.numero_os).trim()+"§"+String(p.tss).trim())||0;
    const fora=new Set(),porEquipe=new Map();
    for(const p of plano){
      if(!porEquipe.has(p.equipe)) porEquipe.set(p.equipe,[]);
      porEquipe.get(p.equipe).push(p);
    }
    for(const lista of porEquipe.values()){
      const ord=[...lista].sort((a,b)=>a.ordem-b.ordem);
      for(let i=0;i<ord.length;i++) for(let j=i+1;j<ord.length;j++){
        if(String(ord[i].numero_os).trim()!==String(ord[j].numero_os).trim()) continue;
        if(etapaP(ord[i])>etapaP(ord[j])) fora.add(String(ord[i].numero_os).trim()+"§"+String(ord[i].tss).trim());
      }
    }
    return fora;
  },[plano,candidatos]);
  const porChave=useMemo(()=>{const m=new Map();for(const c of candidatos)m.set(chave(c),c);return m;},[candidatos]);

  const ativas=useMemo(()=>(equipes||[]).filter(e=>e.ativa),[equipes]);
  const equipeSel=ativas.find(e=>e.nome===sel)||null;
  const daEquipe=nome=>plano.filter(p=>p.equipe===nome).sort((a,b)=>a.ordem-b.ordem);

  // ---- a sugestão ----
  // A ordem das decisões aqui é a da operação, não a do código:
  //
  //  1. FRENTE — equipe só recebe serviço do tipo dela. Equipe
  //     cadastrada como OUTROS fica de fora da distribuição
  //     automática: enquanto o tipo dela não for corrigido, é na mão.
  //     Sem isso o itinerário mistura frente, coisa que na prática
  //     quase não acontece.
  //  2. CANTEIRO — equipe do canteiro de Embu-Guaçu só pega OS dos
  //     municípios daquele canteiro; a de Interlagos, dos dela.
  //  3. SETOR — as livres são agrupadas por SF e as equipes são
  //     repartidas proporcionalmente ao volume: 15 serviços num setor
  //     e 3 em outro dão 2 ou 3 equipes no primeiro e 1 no segundo,
  //     mesmo que a segunda trabalhe menos. Equipe atravessando o
  //     polo perde o dia no trânsito.
  //  4. PRAZO — dentro do setor entra primeiro o que ainda está
  //     DENTRO do prazo e mais perto de estourar, que é o que ainda
  //     dá para salvar. O atrasado entra por cota (COTA_ATRASO por
  //     equipe): sem cota nenhuma a fila de atrasadas só cresce e
  //     volta como ouvidoria.
  //  5. SEQUÊNCIA — escolhido o pacote, a ordem de visita é calculada
  //     saindo do canteiro, não da primeira OS da lista.
  //
  // Sem a tabela canteiro no banco, os passos 2 e 5 simplesmente não
  // acontecem e o resto continua funcionando.
  const COTA_ATRASO=1;
  const capacidade=eq=>Math.max(1,Math.round((eq.os_por_dia||4)*(1-(reserva||0)/100)));
  const semAcento=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toUpperCase();
  const canteiroDe=eq=>(canteiros||[]).find(k=>k.id===eq?.canteiro_id)||null;
  // O que a equipe atende: as frentes marcadas no cadastro, mais as
  // exceções TSS a TSS. Equipe sem frente nenhuma fica de fora do
  // Sugerir — é o caso das que ainda estão como OUTROS.
  const tiposDe=eq=>{
    const t=Array.isArray(eq?.tipos)&&eq.tipos.length?eq.tipos:[eq?.tipo];
    return t.filter(x=>x&&x!=="OUTROS");
  };
  // LOGIN JÁ MARCADO na janela "Logins e serviços" vale pela FAMÍLIA
  // marcada lá. O que ainda não foi marcado (`familias` nulo) continua
  // pelo cadastro antigo, de frentes — os dois convivem até ele marcar
  // todos, e nenhum login muda de serviço sozinho.
  /* HAVENDO UM LOGIN MARCADO, LOGIN SEM FAMÍLIA NÃO FAZ NADA — nem pelo
     cadastro antigo. (Bryan, 11/12/2026: "tem logins que eu deixei sem
     famílias propositalmente, e o sistema está jogando serviço para
     eles", ENCARREGADO e PROGRAMAÇÃO.) Deixar sem família É a marcação
     dele. O cadastro antigo (frentes) só vale no banco em que ninguém
     foi marcado ainda. */
  const modoNovo=ativas.some(loginMarcado);
  const atende=(eq,c)=>{
    if(!eq) return false;
    if(loginMarcado(eq)) return atendePorFamilia(eq,c.r["Família"],c.tss);
    if(modoNovo) return false;
    if((eq.tss_bloqueado||[]).includes(c.tss)) return false;
    return tiposDe(eq).includes(c.tipo)||(eq.tss_extra||[]).includes(c.tss);
  };
  // o que junta logins num mesmo grupo de trabalho no Sugerir antigo
  const grupoDe=eq=>loginMarcado(eq)?eq.familias.map(f=>"F§"+norm(f)):tiposDe(eq);
  const atendeCanteiro=(k,c)=>{
    if(!k||!Array.isArray(k.municipios)||!k.municipios.length) return true;
    return k.municipios.some(m=>semAcento(m)===semAcento(c.r["Município"]));
  };
  // Urgência primeiro, depois prazo. AGENDADO para hoje e OUVIDORIA
  // furam a fila; atrasada vai para o fim.
  const ordemPrazo=(a,b)=>
    (b.agendado===dia?1:0)-(a.agendado===dia?1:0)
    ||(b.tags.includes("OUVIDORIA")?1:0)-(a.tags.includes("OUVIDORIA")?1:0)
    ||(a.min<0?1:0)-(b.min<0?1:0)
    ||a.min-b.min;
  // Ordem de visita a partir de um ponto de partida (o canteiro).
  // Sem coordenada de partida, mantém a ordem em que foi escolhido.
  const sequenciar=(lista,origem)=>{
    if(!origem) return lista;
    const resto=[...lista],out=[];let ref=origem;
    while(resto.length){
      let i=0,melhor=Infinity;
      resto.forEach((c,j)=>{if(!c.coord)return;const d=distKm(ref,c.coord);if(d<melhor){melhor=d;i=j;}});
      if(melhor===Infinity) i=0;
      const c=resto.splice(i,1)[0];out.push(c);if(c.coord) ref=c.coord;
    }
    return out;
  };

  /* ── O SUGERIR NOVO: ITINERA TUDO, POR PROXIMIDADE ──
     Vale assim que existir UM login marcado em "Logins e serviços"; sem
     nenhum (ou sem a coluna no banco) roda o de sempre, logo abaixo.
     A conta está no src/itinerarioDistribuir.js. O que é decidido aqui:
       · SÓ LOGIN MARCADO RECEBE. O não marcado ainda está no cadastro
         antigo, pelo NOME — e login parado com frente antiga receberia
         serviço que ninguém vai fazer. Ele fica de fora e a tela diz
         quantos são.
       · O QUE ENTRA: as `prontas` — sem impedimento (LAJE, GEOINFRA,
         CONVIAS), sem agendamento para outro dia e sem etapa anterior
         aberta na mesma OS. O resto continua de fora, com o motivo.
       · NÃO HÁ TETO. O "cabe no dia" do cadastro vira só o PESO do
         login na divisão; a reserva (%) não se aplica.
       · CANTEIRO: o login só recebe dos municípios do canteiro dele, e
         a rota sai de lá.
       · PRAZO NÃO DECIDE NADA AQUI: nem quem recebe, nem a ordem. A
         primeira versão punha na frente o que vencia no dia, e a rota
         ia, atravessava e voltava. A ORDEM É SÓ PROXIMIDADE, e
         proximidade é PELA RUA (src/itinerarioRede.js). */
  const marcados=useMemo(()=>ativas.filter(loginMarcado),[ativas]);
  const podeFazer=(e,c)=>atende(e,c)&&atendeCanteiro(canteiroDe(e),c);
  // serviço pronto que nenhum login marcado faz: é o que a máxima acusa
  const semLoginN=modoNovo?prontas.filter(c=>!marcados.some(e=>podeFazer(e,c))).length:0;
  const [sugerindo,setSugerindo]=useState(false);
  const sugerirTudo=async()=>{
    if(sugerindo) return;
    setSugerindo(true);
    try{
      const servicos=prontas.map(c=>({id:chave(c),c,lat:c.coord?.lat??null,lon:c.coord?.lon??null,setor:c.setor,bairro:String(c.r["Bairro"]||"").trim(),
        elig:marcados.map((e,i)=>podeFazer(e,c)?i:-1).filter(i=>i>=0)}));
      const logins=marcados.map(e=>({peso:e.os_por_dia||4,fixos:daEquipe(e.nome).map(p=>p.lat!=null?{lat:p.lat,lon:p.lon}:null)}));
      const partidas=marcados.map(e=>{const k=canteiroDe(e);return (k&&k.lat!=null&&k.lon!=null)?{lat:k.lat,lon:k.lon}:null;});
      // PERTO É PELA RUA. Todo ponto que entra na conta (serviço, o que já
      // está no dia de cada login, canteiro) ganha um número na tabela de
      // distâncias. Sem a malha (arquivo que não carregou), cai para linha
      // reta e a tela DIZ — plano B mudo esconde plano A quebrado.
      const pts=[...servicos.filter(x=>x.lat!=null),...logins.flatMap(l=>l.fixos.filter(Boolean)),...partidas.filter(Boolean)];
      pts.forEach((p,i)=>{p.i=i;});
      let dist,pelaRua=false;
      try{
        setAviso("Medindo as distâncias pelas ruas…");
        const rede=await redeDeRuas();
        const {K,T}=await rede.tabela(pts,f=>setAviso(`Medindo as distâncias pelas ruas… ${Math.round(f*100)}%`));
        dist=(a,b)=>T[a.i*K+b.i];pelaRua=true;
      }catch(e){ console.warn("malha de ruas:",e?.message||e); dist=undefined; }
      const {dono,semLogin}=distribuir(servicos,logins,dist?{dist}:{});
      const porLogin=marcados.map(()=>[]);
      for(const x of servicos){const i=dono.get(x.id);if(i!=null) porLogin[i].push(x);}
      const novas=[...plano];let quantos=0,comServico=0,nSoltos=0,nOutros=0;
      marcados.forEach((eq,i)=>{
        if(!porLogin[i].length) return;
        comServico++;
        let ordem=daEquipe(eq.nome).length;
        const poe=(x,origem)=>{const c=x.c;quantos++;novas.push({dia,equipe:eq.nome,numero_os:c.os,tss:c.tss,ordem:ordem++,origem,
          endereco:[String(c.r["Endereço"]||"").trim(),c.r["Número"]].filter(Boolean).join(", "),
          bairro:c.r["Bairro"]||null,lat:c.coord?.lat??null,lon:c.coord?.lon??null,familia:c.r["Família"]||null,
          autor_email:sess?.perfil?.email||null});};
        // A lista sai EM GRUPOS, não num caminho só: o grupo principal (o
        // maior, saindo do canteiro), depois os outros grupos, e por último
        // os soltos. O pedaço de cada linha fica no `origem` — é o que a
        // tela e o link do Maps leem para separar.
        const {grupos,soltos,sem}=gruposDaRota(porLogin[i],partidas[i],dist);
        (grupos[0]||[]).forEach(x=>poe(x,"sugerido"));
        sem.forEach(x=>poe(x,"sugerido"));                     // sem ponto no mapa: no fim do grupo principal
        grupos.slice(1).forEach((g,k)=>{nOutros+=g.length;g.forEach(x=>poe(x,"grupo"+(k+2)));});
        soltos.forEach(x=>poe(x,"solto"));nSoltos+=soltos.length;
      });
      setPlano(novas);
      const semFam=ativas.length-marcados.length;
      const fora=[semLogin.length?`${semLogin.length} sem nenhum login que faça (veja em Logins e serviços)`:"",
        emEspera.length?`${emEspera.length} esperando a etapa anterior da mesma OS`:"",
        travadas.length?`${travadas.length} travados ou agendados para outro dia`:""].filter(Boolean);
      setAviso((quantos?`${quantos} serviços distribuídos entre ${comServico} logins, ${pelaRua?"pela distância de rua":"EM LINHA RETA (a malha de ruas não carregou — recarregue a página e sugira de novo)"} — confira e salve`:"Nada novo para distribuir")
        +(nOutros||nSoltos?` · ${nOutros+nSoltos} ficaram fora do grupo principal do login (${nOutros} em outros grupos, ${nSoltos} soltos): aparecem separados, no fim da lista`:"")
        +(fora.length?` · Ficaram de fora: ${fora.join("; ")}`:"")
        +(semFam?` · ${semFam} login(s) sem família marcada não recebem nada`:""));
    }catch(e){ setAviso("Erro ao sugerir: "+(e?.message||e)); }
    setSugerindo(false);
  };

  const sugerir=()=>{
    if(modoNovo) return sugerirTudo();
    const usados=new Set(noPlano);
    const novas=[...plano];
    // grupo de trabalho = mesma cobertura de serviço saindo do mesmo canteiro
    const grupos=new Map();
    for(const e of ativas){
      const tp=grupoDe(e);
      if(!tp.length) continue;                      // sem serviço definido: só na mão
      const g=[...tp].sort().join("|")+"§"+(e.canteiro_id||"");
      if(!grupos.has(g)) grupos.set(g,[]);
      grupos.get(g).push(e);
    }
    // especialista antes de polivalente: quem só faz uma frente escolhe
    // primeiro, quem faz várias completa o dia com o que sobrou
    const ordemGrupos=[...grupos.values()].sort((a,b)=>grupoDe(a[0]).length-grupoDe(b[0]).length);
    for(const equipesG of ordemGrupos){
      const livres=equipesG.filter(e=>capacidade(e)-daEquipe(e.nome).length>0);
      if(!livres.length) continue;
      const k=canteiroDe(livres[0]);
      const partida=(k&&k.lat!=null&&k.lon!=null)?{lat:k.lat,lon:k.lon}:null;
      const pool=prontas.filter(c=>!usados.has(chave(c))&&atendeCanteiro(k,c)&&equipesG.some(e=>atende(e,c)));
      if(!pool.length) continue;

      const porSetor=new Map();
      for(const c of pool){const s=c.setor||"—";if(!porSetor.has(s))porSetor.set(s,[]);porSetor.get(s).push(c);}
      const setores=[...porSetor.entries()].map(([s,lista])=>({s,lista:lista.sort(ordemPrazo),eq:[]}));
      // reparte as equipes pelo volume: a próxima vai para o setor com
      // mais serviço por equipe já alocada
      for(const eq of livres){
        const alvo=setores.reduce((a,b)=>
          (b.lista.length/(b.eq.length+1))>(a.lista.length/(a.eq.length+1))?b:a);
        alvo.eq.push(eq);
      }

      for(const st of setores){
        for(const eq of st.eq){
          const jaTem=daEquipe(eq.nome).length;
          const cabe=Math.max(0,capacidade(eq)-jaTem);
          if(!cabe) continue;
          const escolhidas=[];let atrasadas=0;
          while(escolhidas.length<cabe){
            const resto=st.lista.filter(c=>!usados.has(chave(c))&&atende(eq,c)&&!(c.min<0&&atrasadas>=COTA_ATRASO));
            if(!resto.length) break;
            let prox;
            if(!escolhidas.length){
              prox=resto.find(c=>c.coord)||resto[0];        // semente: a mais urgente do setor
            }else{
              const ult=[...escolhidas].reverse().find(c=>c.coord);
              const comCoord=ult?resto.filter(c=>c.coord):[];
              prox=comCoord.length
                ? comCoord.reduce((a,b)=>distKm(ult.coord,b.coord)<distKm(ult.coord,a.coord)?b:a)
                : resto[0];
            }
            escolhidas.push(prox);usados.add(chave(prox));if(prox.min<0) atrasadas++;
          }
          sequenciar(escolhidas,partida).forEach((c,i)=>novas.push({dia,equipe:eq.nome,numero_os:c.os,tss:c.tss,ordem:jaTem+i,origem:"sugerido",
            endereco:[String(c.r["Endereço"]||"").trim(),c.r["Número"]].filter(Boolean).join(", "),
            bairro:c.r["Bairro"]||null,lat:c.coord?.lat??null,lon:c.coord?.lon??null,familia:c.r["Família"]||null,
            autor_email:sess?.perfil?.email||null}));
        }
      }
    }
    setPlano(novas);
    const n=novas.length-plano.length;
    const nOutros=ativas.filter(e=>!grupoDe(e).length).length;
    setAviso((n?`${n} serviços distribuídos — confira antes de salvar`:"Nada novo para distribuir")
      +(emEspera.length?` · ${emEspera.length} esperando a etapa anterior da mesma OS`:"")
      +(nOutros?` · ${nOutros} equipe(s) sem frente definida ficaram de fora — abra o cadastro delas`:""));
  };

  const acrescentar=c=>{
    if(!equipeSel) return;
    const n=daEquipe(equipeSel.nome).length;
    setPlano(p=>[...p,{dia,equipe:equipeSel.nome,numero_os:c.os,tss:c.tss,ordem:n,origem:"mao",
      endereco:[String(c.r["Endereço"]||"").trim(),c.r["Número"]].filter(Boolean).join(", "),
      bairro:c.r["Bairro"]||null,lat:c.coord?.lat??null,lon:c.coord?.lon??null,familia:c.r["Família"]||null,
      autor_email:sess?.perfil?.email||null}]);
  };
  const tirar=p=>setPlano(l=>l.filter(x=>!(x.equipe===p.equipe&&x.numero_os===p.numero_os&&x.tss===p.tss)));
  const mover=(p,d)=>setPlano(l=>{
    const lista=l.filter(x=>x.equipe===p.equipe).sort((a,b)=>a.ordem-b.ordem);
    const i=lista.findIndex(x=>x.numero_os===p.numero_os&&x.tss===p.tss);
    const j=i+d; if(j<0||j>=lista.length) return l;
    [lista[i],lista[j]]=[lista[j],lista[i]];
    lista.forEach((x,k)=>x.ordem=k);
    return [...l.filter(x=>x.equipe!==p.equipe),...lista];
  });
  const salvar=async()=>{
    setSalvando(true);setAviso("");
    try{
      const limpo=plano.map(p=>({dia,equipe:p.equipe,numero_os:p.numero_os,tss:p.tss,ordem:p.ordem,origem:p.origem||"mao",
        endereco:p.endereco||null,bairro:p.bairro||null,lat:p.lat??null,lon:p.lon??null,familia:p.familia||null,
        autor_email:sess?.perfil?.email||null}));
      await salvarItinerario(dia,limpo,sess);
      setAviso("Itinerário salvo ✓");
    }catch(e){setAviso("Erro ao salvar: "+(e.message||e));}
    setSalvando(false);
  };
  /* A ROTA NO GOOGLE MAPS, pronta. (Bryan, 11/12/2026, com o print de uma
     rota de três paradas: "tem como montar a lista de serviços já dessa
     forma? ao invés de endereço por endereço, tive que montar isso
     manualmente".) O Maps aceita origem + 9 paradas + destino num link só
     — e 2.048 caracteres —, então a rota longa vira vários links de 10
     paradas, cada um saindo de onde o anterior terminou. Sai do canteiro;
     sem canteiro com ponto no mapa, sai da primeira parada. Parada com
     ponto vai pela coordenada (é a casa certa); sem ponto, pelo endereço. */
  const PARADAS_POR_LINK=10;
  // de que pedaço da lista é a linha: o grupo principal, outro grupo, ou solto
  const pedacoDe=p=>/^grupo\d+$/.test(p?.origem||"")?p.origem:(p?.origem==="solto"?"solto":"principal");
  const nomeDoPedaco=k=>k==="principal"?"":k==="solto"?"soltos":"grupo "+k.slice(5);
  const linksDaRota=eq=>{
    const l=daEquipe(eq.nome),k=canteiroDe(eq);
    const ponto=p=>{
      if(p.lat!=null) return `${p.lat},${p.lon}`;
      const c=porChave.get(String(p.numero_os)+"§"+String(p.tss));
      return encodeURIComponent([p.endereco,p.bairro,String(c?.r?.["Município"]||"").trim()||"São Paulo","SP"].filter(Boolean).join(", "));
    };
    // CADA PEDAÇO TEM A ROTA DELE. Um link só, costurando o grupo com os
    // soltos, é a rota de 16 km que ele recusou. Só o grupo principal sai
    // do canteiro; os outros saem da primeira parada deles.
    const out=[];let a=0;
    while(a<l.length){
      const ped=pedacoDe(l[a]);let b=a;while(b<l.length&&pedacoDe(l[b])===ped) b++;
      const pts=l.slice(a,b).map(ponto);
      let origem=(ped==="principal"&&k&&k.lat!=null&&k.lon!=null)?`${k.lat},${k.lon}`:null,i=0,de=a+1;
      if(!origem){
        if(pts.length<2){ out.push({pedaco:ped,de:a+1,ate:a+1,url:"https://www.google.com/maps/search/?api=1&query="+pts[0]});a=b;continue; }
        origem=pts[0];i=1;
      }
      while(i<pts.length){
        const bloco=pts.slice(i,i+PARADAS_POR_LINK);
        out.push({pedaco:ped,de,ate:a+i+bloco.length,url:`https://www.google.com/maps/dir/?api=1&origin=${origem}&destination=${bloco[bloco.length-1]}`
          +(bloco.length>1?`&waypoints=${bloco.slice(0,-1).join("%7C")}`:"")+"&travelmode=driving"});
        origem=bloco[bloco.length-1];i+=bloco.length;de=a+i+1;
      }
      a=b;
    }
    return out;
  };
  const rotuloDaRota=(r,todas)=>{
    const n=nomeDoPedaco(r.pedaco),faixa=r.de===r.ate?`parada ${r.de}`:`paradas ${r.de} a ${r.ate}`;
    return n?`${n} · ${faixa}`:(todas.length>1?faixa:"abrir a rota");
  };
  // Texto para mandar ao líder: a rota pronta em cima, e embaixo cada
  // parada com o link dela (com coordenada abre no ponto, sem coordenada
  // abre a busca por texto).
  const copiar=eq=>{
    const l=daEquipe(eq.nome);
    const k=canteiroDe(eq);
    const rotas=linksDaRota(eq);
    const txt=[`*${eq.nome}* — ${fmtDiaShort(dia)}`+(k?`\nSaída: ${k.nome}`:""),
      ...rotas.map(r=>(rotas.length>1?`Rota (${rotuloDaRota(r,rotas)}): `:"Rota do dia: ")+r.url),
      ...l.map((p,i)=>{
      const ped=pedacoDe(p),virou=ped!=="principal"&&ped!==pedacoDe(l[i-1]);
      const cab=virou?(ped==="solto"?"— SOLTOS (longe dos outros, por último) —\n":`— ${nomeDoPedaco(ped).toUpperCase()} (longe do grupo principal) —\n`):"";
      const link=p.lat?`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`
        :`https://www.google.com/maps/search/?api=1&query=`+encodeURIComponent(`${p.endereco}, ${p.bairro||""}, SAO PAULO`);
      const c=porChave.get(String(p.numero_os)+"§"+String(p.tss));
      return `${cab}${i+1}. OS ${p.numero_os} — ${p.tss}\n${p.endereco}${p.bairro?" — "+p.bairro:""}\n${link}${c?.nota?"\n⚠ "+c.nota:""}`;
    })].join("\n\n");
    navigator.clipboard?.writeText(txt).then(()=>setAviso(`Itinerário de ${eq.nome} copiado`),()=>setAviso("Não consegui copiar"));
  };

  if(semTabela) return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:24,color:C.textMuted,fontSize:13,lineHeight:1.6}}>
    As tabelas do itinerário ainda não existem no banco. Rode <code>sql/itinerario.sql</code> no Supabase e depois <code>python3 scripts/semear_itinerario.py</code>, que cadastra as equipes a partir do que elas executaram.
  </div>;
  if(!equipes) return <div style={{color:C.textDim,fontSize:13,padding:24}}>Carregando equipes…</div>;

  const bt=(txt,fn,cor,on=true)=><button onClick={fn} disabled={!on}
    style={{fontSize:12,fontWeight:700,padding:"6px 14px",borderRadius:RAIO,cursor:on?"pointer":"default",
      border:`1px solid ${A(cor,"55")}`,background:A(cor,"14"),color:cor,opacity:on?1:.45}}>{txt}</button>;
  const td={padding:"7px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12.5};

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"10px 16px",background:C.card,
      borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>Dia
        <input type="date" value={dia} onChange={e=>setDia(e.target.value)}
          style={{fontSize:12,fontFamily:FONTE_UI,color:C.accent,background:C.accentBg,border:"1px solid rgba(59,130,246,0.35)",
            borderRadius:RAIO,padding:"3px 8px",colorScheme:"var(--c-scheme)"}}/></label>
      <span style={{width:1,height:14,background:C.border}}/>
      <span style={{fontSize:12,color:C.textDim}}>{plano.length} serviços em {new Set(plano.map(p=>p.equipe)).size} equipes ·
        {" "}{prontas.length} livres ·{" "}
        {emEspera.length>0&&<><span style={{color:COR_NOTA}} title="Etapa posterior de uma OS que ainda tem etapa aberta">{emEspera.length} em espera</span> · </>}
        <span style={{color:C.amber}}>{travadas.length} travadas</span>
        {semLoginN>0&&<> · <span data-sem-login-dia={semLoginN} style={{color:C.red,fontWeight:700}}
          title="Serviço livre que nenhum login marcado faz. Marque em Logins e serviços.">{semLoginN} sem login que faça</span></>}</span>
      <div style={{flex:1}}/>
      {!modoNovo&&<label title="Parte do dia guardada para as prioridades que a Sabesp manda no meio do dia"
        style={{display:"flex",alignItems:"center",gap:5,fontSize:12,color:C.textDim}}>Reserva
        <input type="number" min={0} max={80} step={5} value={reserva}
          onChange={e=>setReserva(Math.max(0,Math.min(80,+e.target.value||0)))}
          style={{width:50,fontSize:12,fontFamily:FONTE_UI,color:C.amber,background:"transparent",
            border:`1px solid ${C.border}`,borderRadius:RAIO,padding:"3px 6px"}}/>%</label>}
      {bt("Logins e serviços",()=>setVendoEscala(true),C.accent)}
      {/* No modo novo o que cada login faz vem de "Logins e serviços"; a
          frente de cada serviço não decide mais nada, e duas telas para a
          mesma coisa confundem (Bryan, 11/12/2026). Fica para o banco em
          que ninguém foi marcado, onde o Sugerir antigo ainda roda. */}
      {!modoNovo&&bt("Frentes",()=>setVendoFrentes(true),C.textMuted)}
      {bt(canteiros.some(k=>k.lat==null)?"Canteiros ⚠":"Canteiros",()=>setVendoCanteiros(true),
        canteiros.some(k=>k.lat==null)?C.amber:C.textMuted)}
      {bt(sugerindo?"Sugerindo…":"Sugerir",sugerir,C.accent,!sugerindo)}
      {bt(salvando?"Salvando…":"Salvar",salvar,C.green,!salvando&&!!sess)}
      {bt("Limpar",()=>setPlano([]),C.red,plano.length>0)}
    </div>
    {aviso&&<div style={{fontSize:12.5,marginBottom:12,color:aviso.startsWith("Erro")?C.red:C.green}}>{aviso}</div>}

    <div style={{display:"grid",gridTemplateColumns:"260px 1fr",gap:14,alignItems:"start"}}>
      {/* equipes */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
        <div style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,fontSize:10,letterSpacing:"0.18em",
          textTransform:"uppercase",color:C.textDim}}>Equipes</div>
        {ativas.length===0&&<div style={{padding:14,fontSize:12.5,color:C.textDim}}>Nenhuma equipe ativa cadastrada.</div>}
        {/* No Sugerir novo a lista não é mais por frente (que saía do nome do
            login): é por quem TEM serviço no dia, quem não tem e quem ainda
            falta marcar. Sem teto, o número é só quantos ele tem. */}
        {modoNovo&&[["COM SERVIÇO NO DIA",e=>daEquipe(e.nome).length>0],
          ["SEM SERVIÇO NO DIA",e=>!daEquipe(e.nome).length&&loginMarcado(e)],
          ["SEM FAMÍLIA MARCADA · não recebem",e=>!daEquipe(e.nome).length&&!loginMarcado(e)]].map(([tit,cabe])=>{
          const lista=ativas.filter(cabe).sort((a,b)=>a.nome.localeCompare(b.nome));
          if(!lista.length) return null;
          return <div key={tit} data-grupo={tit}>
            <div style={{padding:"6px 14px",fontSize:10.5,letterSpacing:"0.08em",color:C.textDim,background:C.headerBg}}>{tit} · {lista.length}</div>
            {lista.map(e=>{const n=daEquipe(e.nome).length;
              return <div key={e.nome} data-equipe={e.nome} onClick={()=>setSel(e.nome)}
                style={{padding:"8px 14px",cursor:"pointer",display:"flex",gap:8,alignItems:"center",
                  background:sel===e.nome?C.sideActive:"transparent",borderLeft:`2px solid ${sel===e.nome?C.accent:"transparent"}`}}>
                <span style={{flex:1,minWidth:0,fontSize:12.5,color:sel===e.nome?C.text:C.textMuted,overflow:"hidden",
                  textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={e.nome}>{e.nome.replace(/^.*?-\s*/,"")}</span>
                <span style={{...numStyle,fontSize:11.5,color:n?C.text:C.textDim}}>{n||""}</span>
              </div>;})}
          </div>;})}
        {!modoNovo&&[...TIPOS_ORD,"OUTROS"]
          .filter(t=>ativas.some(e=>e.tipo===t)).map(t=><div key={t}>
          <div style={{padding:"6px 14px",fontSize:10.5,letterSpacing:"0.1em",color:C.textDim,background:C.headerBg}}>{t}</div>
          {ativas.filter(e=>e.tipo===t).map(e=>{const n=daEquipe(e.nome).length;const cap=capacidade(e);const cheio=n>=cap;
            return <div key={e.nome} onClick={()=>setSel(e.nome)}
              style={{padding:"8px 14px",cursor:"pointer",display:"flex",gap:8,alignItems:"center",
                background:sel===e.nome?C.sideActive:"transparent",borderLeft:`2px solid ${sel===e.nome?C.accent:"transparent"}`}}>
              <span style={{flex:1,minWidth:0,fontSize:12.5,color:sel===e.nome?C.text:C.textMuted,overflow:"hidden",
                textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={e.nome}>{e.nome.replace(/^.*?-\s*/,"")}</span>
              <span style={{...numStyle,fontSize:11.5,color:n?(cheio?C.green:C.amber):C.textDim}}>{n}/{cap}</span>
            </div>;})}
        </div>)}
      </div>

      {/* o dia da equipe escolhida */}
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
          <div style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:10}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:13.5,fontWeight:700,color:C.text}}>{equipeSel?equipeSel.nome:"Escolha uma equipe"}</div>
              {equipeSel&&<div style={{fontSize:11.5,color:C.textDim}}>{loginMarcado(equipeSel)?"faz: "+equipeSel.familias.join(" · ")
                :modoNovo?"sem família marcada: não recebe do Sugerir (Logins e serviços)":equipeSel.tipo+" · cabe "+capacidade(equipeSel)+" no dia"}{canteiroDe(equipeSel)?" · sai de "+canteiroDe(equipeSel).nome:""}{equipeSel.lider?" · "+equipeSel.lider:""}</div>}
            </div>
            {equipeSel&&bt("Cadastro",()=>setEditando(equipeSel),C.accent)}
            {equipeSel&&daEquipe(equipeSel.nome).length>0&&bt("Copiar para o WhatsApp",()=>copiar(equipeSel),C.green)}
          </div>
          {equipeSel&&(()=>{const rotas=linksDaRota(equipeSel);if(!rotas.length) return null;
            return <div data-rota-maps={rotas.length} style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",fontSize:12,color:C.textDim}}>
              <span>Rota no Google Maps:</span>
              {rotas.map(r=>{const cor=r.pedaco==="principal"?C.accent:C.amber;
                return <a key={r.de} href={r.url} target="_blank" rel="noreferrer" data-pedaco={r.pedaco}
                  style={{fontSize:12,fontWeight:700,padding:"4px 12px",borderRadius:RAIO,textDecoration:"none",
                    border:`1px solid ${A(cor,"55")}`,background:A(cor,"14"),color:cor}}>
                  {rotuloDaRota(r,rotas)}</a>;})}
            </div>;})()}
          {equipeSel&&<table style={{width:"100%",borderCollapse:"collapse"}}>
            <tbody>{daEquipe(equipeSel.nome).map((p,i,l)=>{
              const c=porChave.get(String(p.numero_os)+"§"+String(p.tss));
              const ped=pedacoDe(p),virou=ped!=="principal"&&ped!==pedacoDe(l[i-1]);
              const quantosNoPedaco=virou?l.filter(x=>pedacoDe(x)===ped).length:0;
              return <React.Fragment key={p.numero_os+p.tss}>
              {virou&&<tr data-divisa={ped}><td colSpan={5} style={{padding:"7px 12px",fontSize:11,letterSpacing:"0.06em",fontWeight:700,
                color:C.amber,background:A(C.amber,"10"),borderBottom:`1px solid ${C.border}`}}>
                {ped==="solto"?`SOLTOS · ${quantosNoPedaco} serviço${quantosNoPedaco===1?"":"s"} longe dos outros — nenhum outro login tem serviço mais perto. Ficam por último, fora da rota do grupo.`
                  :`${nomeDoPedaco(ped).toUpperCase()} · ${quantosNoPedaco} serviços juntos, longe do grupo de cima. Têm a rota deles.`}</td></tr>}
              <tr>
                <td style={{...td,...numStyle,width:28,color:C.textDim}}>{i+1}</td>
                <td style={{...td,...numStyle,color:C.accent,fontWeight:600,whiteSpace:"nowrap"}}>{p.numero_os}</td>
                <td style={td}>{p.tss}
                  <div style={{fontSize:11.5,color:C.textDim}}>
                    <span onClick={()=>c&&abrirNoMapa(c.r)} style={{cursor:c?"pointer":"default",textDecoration:c?"underline":"none",
                      textDecorationColor:p.lat?C.green:C.textDim,textUnderlineOffset:3}}>
                      {p.lat?"📍":"🔍"} {p.endereco}</span>{p.bairro?" — "+p.bairro:""}</div>
                  {c?.nota&&<div style={{fontSize:11.5,color:COR_NOTA}}>⚠ {c.nota}</div>}
                  {foraDeOrdem.has(String(p.numero_os).trim()+"§"+String(p.tss).trim())&&
                    <div style={{fontSize:11,color:C.amber}}>⚠ etapa posterior de uma OS que aparece mais abaixo neste mesmo dia — use ↓ para pôr depois dela</div>}</td>
                <td style={{...td,...numStyle,whiteSpace:"nowrap",color:c&&c.min<0?C.red:C.textMuted}}>{c?c.r["Tempo Residual"]:""}</td>
                <td style={{...td,whiteSpace:"nowrap",color:C.textDim}}>
                  <span onClick={()=>mover(p,-1)} style={{cursor:"pointer",padding:"0 4px"}}>↑</span>
                  <span onClick={()=>mover(p,1)} style={{cursor:"pointer",padding:"0 4px"}}>↓</span>
                  <span onClick={()=>tirar(p)} title="Tirar do itinerário" style={{cursor:"pointer",padding:"0 4px",color:C.red}}>✕</span>
                </td></tr></React.Fragment>;})}
              {daEquipe(equipeSel.nome).length===0&&<tr><td style={{...td,color:C.textDim}} colSpan={5}>Nada no dia ainda. Use Sugerir, ou acrescente da lista abaixo.</td></tr>}
            </tbody></table>}
        </div>

        {/* candidatas do tipo da equipe */}
        {equipeSel&&<div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
          <div style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,fontSize:10,letterSpacing:"0.18em",
            textTransform:"uppercase",color:C.textDim}}>Livres para esta equipe — as mais urgentes primeiro</div>
          <div style={{maxHeight:420,overflowY:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse"}}>
              <tbody>{disponiveis.filter(c=>atende(equipeSel,c))
                .sort((a,b)=>(segurada(a)?1:0)-(segurada(b)?1:0)||ordemPrazo(a,b)).slice(0,60).map(c=>
                <tr key={chave(c)} style={{opacity:segurada(c)?.55:1}}>
                  <td style={{...td,width:28}}><span onClick={()=>acrescentar(c)}
                    title={segurada(c)?"Espera a etapa anterior — põe na mão se souber que já foi feita":"Pôr nesta equipe"}
                    style={{cursor:"pointer",color:segurada(c)?COR_NOTA:C.accent,border:`1px solid ${C.border}`,borderRadius:RAIO,padding:"0 6px"}}>+</span></td>
                  <td style={{...td,...numStyle,color:C.accent,fontWeight:600,whiteSpace:"nowrap"}}>{c.os}</td>
                  <td style={td}>{c.tss}<div style={{fontSize:11.5,color:C.textDim}}>
                    {c.coord?"📍":"🔍"} {String(c.r["Endereço"]).trim()}, {c.r["Número"]} — {c.r["Bairro"]}</div>
                    {c.agendado===dia&&<div style={{fontSize:11,color:"#34d399"}}>AGENDADO para hoje</div>}
                    {segurada(c)&&<div style={{fontSize:11,color:COR_NOTA}}>⏳ espera terminar: {segurada(c)}</div>}</td>
                  <td style={{...td,...numStyle,whiteSpace:"nowrap",color:c.min<0?C.red:C.green}}>{c.r["Tempo Residual"]}</td>
                </tr>)}
                {disponiveis.filter(c=>atende(equipeSel,c)).length===0&&
                  <tr><td style={{...td,color:C.textDim}} colSpan={4}>Nenhuma OS livre que esta equipe atenda hoje.</td></tr>}
              </tbody></table>
          </div>
        </div>}

        {(travadas.length>0||emEspera.length>0)&&<div style={{fontSize:11.5,color:C.textDim,lineHeight:1.6}}>
          <b style={{color:C.amber}}>Fora do Sugerir de propósito:</b> {travadas.filter(c=>c.trava).length} com impedimento na nota
          (LAJE, GEOINFRA, CONVIAS), {travadas.filter(c=>!c.trava).length} agendadas para outro dia
          {emEspera.length>0&&<> e <span style={{color:COR_NOTA}}>{emEspera.length} esperando a etapa anterior da mesma OS</span> —
            reposição e asfalto não entram enquanto o serviço que abriu o buraco continua na carteira. Aparecem no fim da lista acima,
            para você pôr na mão quando souber que a etapa de trás já foi feita</>}.
        </div>}
      </div>
    </div>
    {vendoEscala&&<EscalaLoginsModal equipes={equipes} candidatos={candidatos} famDeTss={famDeTss} atende={atende} sess={sess}
      inicial={typeof vendoEscala==="string"?vendoEscala:null}
      onClose={()=>setVendoEscala(false)}
      onSalvou={lista=>{
        const m=new Map(lista.map(e=>[e.nome,e]));
        setEquipes(l=>[...l.map(x=>m.get(x.nome)||x),...lista.filter(e=>!l.some(x=>x.nome===e.nome))]);
        setAviso(`${lista.length} login(s) salvos ✓ — o Sugerir já usa o que foi marcado`);}}/>}
    {vendoCanteiros&&<CanteiroModal canteiros={canteiros} sess={sess}
      onClose={()=>setVendoCanteiros(false)}
      onSalvou={k=>setCanteiros(l=>l.map(x=>x.id===k.id?k:x))}/>}
    {vendoFrentes&&<FrenteTssModal linhas={linhasFrente} sess={sess}
      onClose={()=>setVendoFrentes(false)}
      onSalvou={(tss,tipo)=>setTssTipo(m=>({...m,[tss]:{...(m[tss]||{tipo:tipo||"OUTROS",conf:0}),manual:tipo}}))}/>}
    {editando&&<EquipeModal equipe={editando} equipes={ativas} canteiros={canteiros} tssTipo={tssTipoEf} sess={sess}
      modoNovo={modoNovo} aoAbrirServicos={()=>{const n=editando.nome;setEditando(null);setVendoEscala(n);}}
      onClose={()=>setEditando(null)}
      onSalvou={lista=>{
        const m=new Map(lista.map(e=>[e.nome,e]));
        setEquipes(l=>l.map(x=>m.get(x.nome)||x));setEditando(null);setSel(lista[0].nome);
        setAviso(lista.length>1?`Cadastro salvo e aplicado a ${lista.length-1} outra(s) equipe(s) ✓`
          :`Cadastro de ${lista[0].nome} salvo ✓`);}}/>}
  </div>;
}

/* AS FOTOS DA VISTORIA APARECEM NA OBSERVAÇÃO DO PENDENTE. (Bryan,
   24/12/2026: "mostrar também as fotos ao clicar".) Procura pela OS — o
   serviço da lista do robô vem sem acento e o da carteira com, e foto de
   vistoria só existe em vazamento. Sem a tabela, sem foto ou na vista de
   uma regional não desenha nada: é um extra, não pode travar a nota. */
function FotosDaVistoria({os}){
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  useEffect(()=>{
    let vivo=true;
    if(!os||NOTA_REG) return;
    (async()=>{ try{
      const fs=await lerFotosVist([os]); if(!vivo||!fs.length) return;
      const m=await assinarFotosVist(fs.map(f=>f.caminho)); if(vivo){ setFotos(fs); setUrls(m); }
    }catch{ /* sem o sql/vistoria.sql no banco: fica sem as fotos */ } })();
    return ()=>{ vivo=false; };
  },[os]);
  if(!fotos.length) return null;
  const quem=[...new Set(fotos.map(f=>f.enviado_nome).filter(Boolean))].join(", ");
  return (
    <div data-fotos-vistoria>
      <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>Fotos da vistoria ({fotos.length}){quem?" — "+quem:""} · clique para abrir</div>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(84px,1fr))",gap:7}}>
        {fotos.map(f=><a key={f.id} href={urls[f.caminho]} target="_blank" rel="noreferrer" style={{aspectRatio:"1",display:"block",background:C.cardAlt,borderRadius:6,overflow:"hidden",border:"1px solid "+C.border}}>
          {urls[f.caminho]&&<img src={urls[f.caminho]} alt="foto da vistoria" style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/>}
        </a>)}
      </div>
    </div>
  );
}
function NotaModal({linha,nota,sess,onClose,onSalvou}){
  const os=String(linha["Número OS"]||"").trim();
  const tss=String(linha["TSS"]||"").trim();
  const [txt,setTxt]=useState(nota?.nota||"");
  const [tags,setTags]=useState(nota?.tags||[]);
  const [dia,setDia]=useState(nota?.agendado_para?String(nota.agendado_para).slice(0,10):"");
  const [quem,setQuem]=useState(nota?.prioridade_por||"");
  const [nomes,setNomes]=useState([]);
  const [salvando,setSalvando]=useState(false);
  const [erro,setErro]=useState("");
  const marcar=id=>setTags(t=>t.includes(id)?t.filter(x=>x!==id):[...t,id]);
  const precisaData=tags.includes("AGENDADO")&&!dia;
  const precisaQuem=tags.includes("PRIORIDADE")&&!quem.trim();
  // Carrega os nomes já usados só quando a etiqueta é marcada.
  useEffect(()=>{if(tags.includes("PRIORIDADE")&&!nomes.length) nomesPrioridade().then(setNomes);},[tags,nomes.length]);
  const vazia=!txt.trim()&&tags.length===0;
  const gravar=async(apagar)=>{
    setSalvando(true);setErro("");
    try{
      if(apagar) await apagarNota(os,nota.outraTss||tss,sess);
      else await salvarNota(os,tss,padronizarNota(txt),sess,linha,tags,dia,quem);
      onSalvou();
    }catch(e){setErro(String(e.message||e));setSalvando(false);}
  };
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,width:"100%",maxWidth:540,padding:20,display:"flex",flexDirection:"column",gap:13}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>{nota?"Editar observação":"Adicionar observação"}</div>
        <div style={{fontSize:12.5,color:C.textMuted,marginTop:4}}>OS {os} · {tss}</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:2}}>{String(linha["Endereço"]||"").trim()}, {linha["Número"]}{linha["Bairro"]?" — "+linha["Bairro"]:""}</div>
      </div>
      <FotosDaVistoria os={os}/>
      <div style={{fontSize:12,color:C.textDim,lineHeight:1.55,background:C.cardAlt,padding:"9px 12px",borderRadius:8,border:`1px solid ${C.border}`}}>
        Escreva o que a próxima pessoa precisa saber para não perder viagem.
        Ex.: <i>precisa de laje pronta antes de nivelar o PV — obra do cliente</i>.
      </div>
      <div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>Etiquetas — o que classifica esta OS</div>
        <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
          {TAGS.map(t=>{const on=tags.includes(t.id);
            return <span key={t.id} onClick={()=>marcar(t.id)}
              style={{cursor:"pointer",userSelect:"none",padding:"5px 11px",borderRadius:RAIO,
                fontSize:11.5,fontWeight:700,letterSpacing:"0.05em",transition:"all 0.12s",
                color:on?t.cor:C.textDim,border:`1px solid ${on?t.cor:C.border}`,
                background:on?A(t.cor,"14"):"transparent"}}>{t.id}</span>;})}
        </div>
        {tags.includes("AGENDADO")&&<div style={{marginTop:9,display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
          <span style={{fontSize:12,color:C.textMuted}}>Agendado para</span>
          <input type="date" value={dia} onChange={e=>setDia(e.target.value)}
            style={{padding:"7px 10px",borderRadius:RAIO,border:`1px solid ${precisaData?C.redBorder:C.border}`,
              background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",colorScheme:"var(--c-scheme)"}}/>
          {precisaData&&<span style={{fontSize:11.5,color:C.red}}>AGENDADO sem data não diz nada — escolha o dia</span>}
        </div>}
        {/* PRIORIDADE sem dono é pressão sem responsável: daqui a um mês
            ninguém lembra quem mandou furar a fila. Por isso o nome é
            obrigatório, e sempre gravado em caixa alta. */}
        {tags.includes("PRIORIDADE")&&<div style={{marginTop:9}}>
          <div style={{display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
            <span style={{fontSize:12,color:C.textMuted}}>Quem pediu</span>
            <input value={quem} onChange={e=>setQuem(e.target.value.toUpperCase())}
              placeholder="NOME DE QUEM PASSOU A PRIORIDADE" maxLength={60}
              style={{flex:1,minWidth:200,padding:"7px 10px",borderRadius:RAIO,
                border:`1px solid ${precisaQuem?C.redBorder:C.border}`,background:C.cardAlt,
                color:C.text,fontSize:13,fontFamily:"inherit",textTransform:"uppercase"}}/>
          </div>
          {nomes.length>0&&<div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:7}}>
            {nomes.filter(n=>!quem.trim()||n.includes(quem.trim())).slice(0,8).map(n=>
              <span key={n} onClick={()=>setQuem(n)} style={{cursor:"pointer",userSelect:"none",
                padding:"2px 8px",borderRadius:RAIO,fontSize:11,color:C.textDim,
                border:`1px solid ${C.border}`}}>{n}</span>)}
          </div>}
          {precisaQuem&&<div style={{fontSize:11.5,color:C.red,marginTop:6}}>
            PRIORIDADE sem nome não se cobra de ninguém — escreva quem pediu</div>}
        </div>}
      </div>
      <textarea value={txt} onChange={e=>setTxt(e.target.value)} rows={3}
        placeholder="Detalhe que a etiqueta não cobre: com quem falar, o que falta…"
        style={{width:"100%",padding:"10px 12px",borderRadius:8,border:`1px solid ${C.border}`,
          background:C.cardAlt,color:C.text,fontSize:13.5,fontFamily:"inherit",resize:"vertical",boxSizing:"border-box"}}/>
      {nota&&<div style={{fontSize:11.5,color:C.textDim}}>
        Última alteração por {nota.autor_nome||nota.autor_email||"alguém"} em {fmtDate(nota.atualizado_em)}
      </div>}
      {erro&&<div style={{fontSize:12,color:C.red,background:C.redBg,padding:"9px 12px",borderRadius:8,border:`1px solid ${C.redBorder}`,wordBreak:"break-word"}}>{erro}</div>}
      <div style={{display:"flex",gap:10,justifyContent:"flex-end",alignItems:"center"}}>
        {nota&&<button onClick={()=>gravar(true)} disabled={salvando}
          style={{marginRight:"auto",padding:"9px 14px",borderRadius:8,border:`1px solid ${C.redBorder}`,background:"transparent",color:C.red,fontSize:12.5,cursor:"pointer"}}>Apagar</button>}
        <button onClick={onClose} style={{padding:"9px 16px",borderRadius:8,border:`1px solid ${C.border}`,background:"transparent",color:C.textDim,fontSize:13,cursor:"pointer"}}>Cancelar</button>
        {(()=>{const ok=!vazia&&!precisaData&&!precisaQuem&&!salvando;
          return <button onClick={()=>gravar(false)} disabled={!ok}
            style={{padding:"9px 18px",borderRadius:RAIO,border:"none",fontSize:13,fontWeight:700,
              background:ok?C.accent:C.border,color:ok?"#0b1220":C.textDim,
              cursor:ok?"pointer":"default"}}>{salvando?"Salvando...":"Salvar"}</button>;})()}
      </div>
    </div>
  </div>;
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
function lerCoord(txt){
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
const CENTRO=[-23.7537,-46.7004];   // centro da operacao, medido nos 13 meses
function conferirCoord(c){
  if(!c) return "Nao consegui ler uma coordenada nesse texto. Cole algo como -23.749291, -46.703112";
  const dentro=v=>v.lat>=REGIAO.latMin&&v.lat<=REGIAO.latMax&&v.lon>=REGIAO.lonMin&&v.lon<=REGIAO.lonMax;
  if(dentro(c)) return null;
  // O erro mais comum de todos: latitude e longitude trocadas.
  if(dentro({lat:c.lon,lon:c.lat})) return "trocado";
  return `Essa coordenada cai fora da regiao de trabalho (${c.lat}, ${c.lon}). Confira se copiou do lugar certo.`;
}
async function salvarCoordManual(reg,sess){
  const manda=tok=>fetch(SUPABASE_URL+"/rest/v1/coord_manual?on_conflict=rua,numero",{
    method:"POST",
    headers:{...authHeaders(tok),"Prefer":"return=minimal,resolution=merge-duplicates"},
    body:JSON.stringify([reg]),
  });
  let res=await manda(await tokenFresco(sess));
  // Cinto e suspensorio: se ainda assim vier 401 (relogio do PC
  // adiantado, token revogado no painel), força a renovacao e tenta
  // uma vez. Perder o cadastro por causa disso seria perder o
  // trabalho de garimpar a coordenada no mapa.
  if(res.status===401&&sess?.refresh_token){
    sess.expires_at=0;
    res=await manda(await tokenFresco(sess));
  }
  if(!res.ok){
    const txt=await res.text();
    if(res.status===401) throw new Error("Sua sessão expirou. Entre de novo para gravar.");
    if(res.status===403) throw new Error("Seu usuário não tem permissão para cadastrar coordenada.");
    throw new Error(`${res.status} ${txt}`);
  }
  coordCache.delete(reg.rua);   // forca reler na proxima consulta
}

function CoordModal({linha,sess,onClose,onSalvou}){
  const endereco=String(linha["Endereço"]||"").trim();
  const numTxt=String(linha["Número"]??"").trim();
  const num=parseInt(numTxt.replace(/\D/g,""),10);
  const temNum=Number.isFinite(num);
  const [txt,setTxt]=useState("");
  const [soRua,setSoRua]=useState(!temNum);
  const [erro,setErro]=useState("");
  const [salvando,setSalvando]=useState(false);
  const lido=lerCoord(txt);
  const problema=txt?conferirCoord(lido):null;
  const trocado=problema==="trocado";
  const valido=lido&&!problema;
  const dist=valido?Math.round(distM(CENTRO,[lido.lat,lido.lon])/100)/10:null;

  const buscar=()=>window.open("https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(
    [endereco,numTxt,linha["Bairro"],linha["Município"]||"SAO PAULO"].filter(Boolean).join(", ")),
    "_blank","noopener,noreferrer");

  const salvar=async()=>{
    const c=trocado?{lat:lido.lon,lon:lido.lat}:lido;
    setSalvando(true); setErro("");
    try{
      await salvarCoordManual({
        rua:ruaKey(endereco),
        numero:soRua?-1:num,
        lat:+c.lat.toFixed(6), lon:+c.lon.toFixed(6),
        endereco_original:endereco+(temNum?", "+num:""),
        bairro:linha["Bairro"]||null,
      },sess);
      onSalvou();
    }catch(e){ setErro(String(e.message||e)); setSalvando(false); }
  };

  const campo={width:"100%",padding:"10px 12px",borderRadius:8,border:`1px solid ${C.border}`,
    background:C.cardAlt,color:C.text,fontSize:13,fontFamily:"inherit",boxSizing:"border-box"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,width:"100%",maxWidth:520,padding:20,display:"flex",flexDirection:"column",gap:14}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>Cadastrar coordenada</div>
        <div style={{fontSize:13,color:C.textMuted,marginTop:4}}>{endereco}{temNum?", "+num:""}{linha["Bairro"]?" — "+linha["Bairro"]:""}</div>
      </div>

      <div style={{fontSize:12,color:C.textDim,lineHeight:1.6,background:C.cardAlt,padding:"10px 12px",borderRadius:8,border:`1px solid ${C.border}`}}>
        1. Abra o mapa e ache o lugar certo<br/>
        2. Clique com o <b>botão direito</b> em cima do ponto<br/>
        3. O primeiro item do menu são as coordenadas — clicar nele copia<br/>
        4. Cole aqui embaixo
      </div>

      <button onClick={buscar} style={{padding:"9px 14px",borderRadius:8,border:`1px solid ${C.accent}`,background:"transparent",color:C.accent,fontSize:13,fontWeight:600,cursor:"pointer"}}>
        🗺️ Abrir no Google Maps
      </button>

      <div>
        <input autoFocus value={txt} onChange={e=>setTxt(e.target.value)} placeholder="-23.749291, -46.703112" style={campo}/>
        {txt&&!valido&&!trocado&&<div style={{fontSize:12,color:C.red,marginTop:6}}>{problema}</div>}
        {trocado&&<div style={{fontSize:12,color:C.amber,marginTop:6}}>
          Latitude e longitude parecem trocadas — vou gravar como {lido.lon.toFixed(6)}, {lido.lat.toFixed(6)}.
        </div>}
        {valido&&<div style={{fontSize:12,color:C.green,marginTop:6}}>
          {lido.lat.toFixed(6)}, {lido.lon.toFixed(6)} · a {dist} km do centro da operação
        </div>}
      </div>

      {temNum&&<label style={{display:"flex",alignItems:"center",gap:9,fontSize:13,color:C.textMuted,cursor:"pointer"}}>
        <Check checked={soRua} onChange={()=>setSoRua(v=>!v)}/>
        Vale para a rua inteira, não só o nº {num}
      </label>}

      {erro&&<div style={{fontSize:12,color:C.red,background:C.redBg,padding:"9px 12px",borderRadius:8,border:`1px solid ${C.redBorder}`,wordBreak:"break-word"}}>{erro}</div>}

      <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
        <button onClick={onClose} style={{padding:"9px 16px",borderRadius:8,border:`1px solid ${C.border}`,background:"transparent",color:C.textDim,fontSize:13,cursor:"pointer"}}>Cancelar</button>
        <button onClick={salvar} disabled={(!valido&&!trocado)||salvando}
          style={{padding:"9px 18px",borderRadius:8,border:"none",fontSize:13,fontWeight:700,
            background:(valido||trocado)&&!salvando?C.accent:C.border,
            color:(valido||trocado)&&!salvando?"#0b1220":C.textDim,
            cursor:(valido||trocado)&&!salvando?"pointer":"default"}}>
          {salvando?"Salvando...":"Salvar"}
        </button>
      </div>
    </div>
  </div>;
}

/* ── Pill / Bar / SummaryCard / Check ── */
function Pill({value,color,bg,border,onClick,clickable}){
  return <span onClick={onClick} style={{...numStyle,textShadow:color===C.red?`0 0 14px ${A(C.red,"55")}`:undefined,display:"inline-flex",alignItems:"center",justifyContent:"center",minWidth:46,padding:"5px 14px",borderRadius:RAIO,fontSize:15,fontWeight:600,color,background:bg,border:`1px solid ${border}`,cursor:clickable?"pointer":"default",transition:"transform 0.1s,box-shadow 0.15s"}}
    onMouseEnter={e=>{if(clickable){e.currentTarget.style.transform="scale(1.08)";e.currentTarget.style.boxShadow=`0 0 12px ${A(color,"33")}`;}}}
    onMouseLeave={e=>{if(clickable){e.currentTarget.style.transform="scale(1)";e.currentTarget.style.boxShadow="none";}}}>{value}</span>;
}
function Bar({prazo,fora,total}){if(!total)return null;const pP=(prazo/total)*100,pF=(fora/total)*100;
  // No painel a barra ganha escala atrás: dez traços de 10%, como
  // instrumento marca. Sem ela "42%" é um número que se lê; com
  // ela, é uma posição que se vê. E as cores ficam chapadas, que o
  // gradiente borra justamente a divisa entre os dois pedaços.
  return <div style={{display:"flex",alignItems:"center",gap:10,width:"100%"}}>
    <div style={{flex:1,position:"relative"}}>
      <div style={{height:7,borderRadius:1,background:C.cardAlt,overflow:"hidden",display:"flex"}}>
        <div style={{width:`${pP}%`,background:C.green,transition:"width 0.5s"}}/>
        <div style={{width:`${pF}%`,background:C.red,transition:"width 0.5s",boxShadow:`0 0 10px ${A(C.red,"66")}`}}/>
      </div>
      <div style={{position:"absolute",inset:0,pointerEvents:"none",opacity:.5,
        backgroundImage:`repeating-linear-gradient(90deg,${C.border} 0 1px,transparent 1px 10%)`}}/>
    </div>
    <span style={{fontSize:12,color:pF>=50?C.red:C.textDim,minWidth:36,textAlign:"right",...numStyle}}>{pF.toFixed(0)}%</span></div>;
}
function SummaryCard({label,value,color,icon,onClick}){
  // No painel o cartão não fecha: só dois colchetes de canto em fio
  // de 1px. E o brilho sai do próprio número, e só do vermelho —
  // moldura brilhando em todo bloco é enfeite, e enfeite em tela de
  // trabalho vira ruído.
  const alerta=color===C.red;
  return <div onClick={onClick} style={{flex:1,minWidth:120,background:C.card,
    borderRadius:RAIO,padding:"14px 16px",border:`1px solid ${C.border}`,
    display:"flex",flexDirection:"column",gap:2,cursor:onClick?"pointer":"default",
    position:"relative",overflow:"hidden"}}>
    <><span style={{position:"absolute",top:0,left:0,width:11,height:1,background:color,opacity:.8}}/>
              <span style={{position:"absolute",top:0,left:0,width:1,height:11,background:color,opacity:.8}}/>
              <span style={{position:"absolute",bottom:0,right:0,width:11,height:1,background:C.border}}/>
              <span style={{position:"absolute",bottom:0,right:0,width:1,height:11,background:C.border}}/></>
    <span style={{fontSize:9.5,color:C.textDim,letterSpacing:"0.2em",textTransform:"uppercase"}}>{label}</span>
    <div style={{display:"flex",alignItems:"baseline",gap:6}}>
      <span style={{fontSize:30,fontWeight:500,color,...numStyle,
        textShadow:alerta?`0 0 18px ${A(C.red,"55")}`:undefined}}>{value.toLocaleString("pt-BR")}</span>
      </div>
  </div>;
}
function Check({checked,onChange}){
  return <div onClick={e=>{e.stopPropagation();onChange();}} style={{width:16,height:16,borderRadius:4,flexShrink:0,cursor:"pointer",border:checked?`2px solid ${C.accent}`:"2px solid #475569",background:checked?C.accent:"transparent",display:"flex",alignItems:"center",justifyContent:"center",transition:"all 0.12s"}}>
    {checked&&<svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}</div>;
}

/* ── OS Modal ── */
/* ── BUSCA NOS EXECUTADOS ──────────────────────────────────────
   As duas buscas da lateral (OS e endereço) só olhavam a carteira
   ABERTA. Agora olham também o histórico de execuções — ~232 mil
   passagens desde a carga de 07/12/2026.

   *(Bryan, 09/12/2026: "pesquisar um serviço por OS ou endereço,
   igual as buscas que já tem no menu principal, porém esse buscará
   também nos executados, no geocall essa função é hiper lerda".)*

   A carteira aberta está na memória do navegador; o histórico não
   cabe, então a pergunta vai ao banco (`buscar_executados`, em
   sql/busca_executados.sql), que responde por índice de trigramas —
   sem ele seria reler a tabela inteira, o defeito que derrubava a aba
   CONVIAS.

   É POST e MESMO ASSIM ganha a segunda tentativa quando o banco
   demora. A regra do `fetch` do topo é não repetir POST porque POST
   pode gravar; este só lê (a função é STABLE), e repetir uma leitura
   não tem como gravar duas vezes. É a única exceção, e está aqui
   escrita para não virar costume.

   Três respostas ruins que NÃO são "nada encontrado", e a tela diz
   qual foi: a função não existe no banco (arquivo não rodado), o
   banco demorou duas vezes, ou outro erro — este com o texto do
   banco. Lista vazia por falha seria o pior jeito de errar aqui:
   "essa OS nunca foi executada" é uma afirmação. */
async function buscarExecutados(c){
  const corpo=JSON.stringify(c.os?{p_os:c.os}:{p_rua:c.rua||null,p_num:c.num||null});
  for(let tentativa=1;;tentativa++){
    let r,txt;
    try{
      r=await fetch(SUPABASE_URL+"/rest/v1/rpc/buscar_executados",
        {method:"POST",headers:{...HEADERS,"Content-Type":"application/json"},body:corpo});
      txt=await r.text();
    }catch(e){
      if(tentativa<2){ await new Promise(ok=>setTimeout(ok,2000)); continue; }
      return {falha:"rede",msg:String(e?.message||e)};
    }
    if(r.ok){
      try{ const d=JSON.parse(txt); return {linhas:d.linhas||[],total:Number(d.total)||0,modo:d.modo||"",teto:d.teto||300}; }
      catch{ return {falha:"outro",msg:"resposta que não é JSON"}; }
    }
    let cod="",msg=txt; try{const j=JSON.parse(txt);cod=j.code||"";msg=j.message||txt;}catch{/* fica o texto */}
    if(r.status===404||cod==="PGRST202") return {falha:"ausente"};
    const demora=cod==="57014"||cod==="PGRST003"||r.status===502||r.status===503||r.status===504;
    if(demora&&tentativa<2){ await new Promise(ok=>setTimeout(ok,2000)); continue; }
    return {falha:demora?"demora":"outro",msg:`${r.status}${cod?" "+cod:""}: ${String(msg).slice(0,160)}`};
  }
}

/* A seção "Já executados" dentro do modal da busca. Uma linha por
   PASSAGEM (OS, serviço, dia), da mais recente para a mais antiga —
   inclusive as que não encerram a OS (FIM DO DIA, CONTINUA), porque
   quem procura uma OS quer ver tudo o que houve nela. Não filtra
   família: é ferramenta de achar, e esconder linha aqui seria decidir
   calado o que "não interessa".

   O número da OS é clicável e refaz a busca por ela: é o passo
   seguinte natural de quem achou um serviço pelo endereço. */
function ExecutadosDaBusca({consulta,onBuscarOS}){
  const [dados,setDados]=useState(null);       // null = procurando
  const chave=JSON.stringify(consulta);
  useEffect(()=>{
    let vivo=true; setDados(null);
    buscarExecutados(consulta).then(d=>{if(vivo)setDados(d);});
    return()=>{vivo=false;};
  },[chave]);   // eslint-disable-line react-hooks/exhaustive-deps
  const th={padding:"8px 12px",textAlign:"left",fontSize:9.5,fontWeight:500,color:C.textDim,textTransform:"uppercase",
    letterSpacing:"0.18em",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",background:C.headerBg};
  const td={padding:"7px 12px",borderBottom:`1px solid ${C.border}`,verticalAlign:"top"};
  const cor="#5eead4";
  const como=!dados||dados.falha?"":
    dados.modo==="os-pedaco"?" · OS que contêm esses dígitos":
    dados.modo==="endereco-comeco"?" · nenhum número exato: mostrando os que COMEÇAM com ele":"";
  return <div style={{borderTop:`2px solid ${C.border}`}}>
    <div style={{padding:"11px 20px 9px",display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",background:"rgba(45,212,191,0.05)",
      boxShadow:`inset 3px 0 0 ${cor}`}}>
      <span style={{fontSize:13,fontWeight:700,color:cor,letterSpacing:"0.04em"}}>JÁ EXECUTADOS</span>
      <span style={{fontSize:12,color:C.textDim}}>
        {!dados?"procurando no histórico de execuções…"
          :dados.falha?""
          :dados.total===0?"nada no histórico"
          :<>{dados.total.toLocaleString("pt-BR")} passage{dados.total>1?"ns":"m"}{como}</>}
      </span>
      {dados&&!dados.falha&&dados.total>dados.linhas.length&&
        <span style={{fontSize:12,color:C.amber,fontWeight:600}}>
          mostrando as {dados.linhas.length} mais recentes — detalhe a rua ou o número para ver as outras</span>}
    </div>
    {dados?.falha&&<div style={{padding:"10px 20px 14px",fontSize:12.5,color:C.amber,lineHeight:1.5}}>
      {dados.falha==="ausente"?"A busca nos executados ainda não está ligada no banco. Rode o sql/busca_executados.sql no Supabase."
        :dados.falha==="demora"?"O banco demorou demais para responder, nas duas tentativas. Não quer dizer que não há execução — feche e busque de novo em um instante."
        :dados.falha==="rede"?"Não consegui falar com o banco (conexão). Não quer dizer que não há execução — busque de novo."
        :`O banco recusou a busca (${dados.msg}). Me mande esta frase.`}</div>}
    {dados&&!dados.falha&&dados.modo==="os-curto"&&<div style={{padding:"10px 20px 14px",fontSize:12.5,color:C.textDim}}>
      Para procurar por um pedaço do número, digite pelo menos os 5 últimos dígitos.</div>}
    {dados&&!dados.falha&&dados.linhas.length>0&&<table style={{width:"100%",borderCollapse:"collapse",fontSize:12.5}}>
      <thead><tr>
        <th style={th}>Data</th><th style={th}>Nº OS</th><th style={th}>Serviço (TSS)</th><th style={th}>O que foi feito</th>
        <th style={th}>Equipe</th><th style={th}>Endereço</th><th style={th}>Bairro</th>
      </tr></thead>
      <tbody>{dados.linhas.map((l,i)=>{
        const nao=l.ex===false;
        const feito=nao?(l.res||l.tse||"não executado"):(l.tse||l.res||"—");
        return <tr key={l.os+"|"+l.tss+"|"+l.dia} style={{background:i%2?C.cardAlt:"transparent"}}>
          <td style={{...td,whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{fmtDiaFull(l.dia)}</td>
          <td style={{...td,whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",fontWeight:600}}>
            <span onClick={()=>onBuscarOS&&onBuscarOS(String(l.os).replace(/\D/g,""))}
              title="Ver tudo desta OS — o que está aberto e o que já foi executado"
              style={{color:C.accent,cursor:onBuscarOS?"pointer":"default"}}>{l.os}</span></td>
          <td style={{...td,maxWidth:230}}>{l.tss||"—"}
            {l.fam&&<div style={{fontSize:10.5,color:C.textDim,marginTop:1}}>{l.fam}</div>}</td>
          <td title={l.obs||undefined} style={{...td,maxWidth:300,color:nao?C.amber:C.text}}>
            {feito}{nao&&l.res&&l.tse&&l.tse!==l.res?<span style={{color:C.textDim}}> · {l.tse}</span>:null}
            {l.obs&&<div style={{fontSize:11,color:C.textDim,marginTop:2,overflow:"hidden",textOverflow:"ellipsis",
              whiteSpace:"nowrap",maxWidth:290}}>{l.obs}</div>}</td>
          <td style={{...td,whiteSpace:"nowrap",color:C.textMuted}}>{l.eq||"—"}</td>
          <td style={{...td,whiteSpace:"nowrap"}}>{l.end||"—"}</td>
          <td style={{...td,color:C.textMuted}}>{l.bairro||""}</td>
        </tr>;})}</tbody>
    </table>}
  </div>;
}

function OSModal({rows,familia,tssName,tipo,unidadeLabel,onClose,exec,aviso,onBuscarOS}){
  // "busca" vem do campo de pesquisa da lateral: a OS pode ter linhas
  // no prazo e fora, entao o cabecalho nao afirma nenhum dos dois.
  const label=tipo==="prazo"?"No Prazo":tipo==="fora"?"Fora do Prazo"
    :tipo==="total"?"Carteira aberta"
    :tipo==="endereco"?"Busca por endereço":"Busca por OS";
  const color=tipo==="prazo"?C.green:tipo==="fora"?C.red:tipo==="total"?C.textMuted:C.accent;
  const [modalSort,setModalSort]=useState({col:null,asc:true});
  const cols=[
    {key:"os",label:"Nº OS",get:r=>r["Número OS"]},{key:"tss",label:"TSS",get:r=>r["TSS"]},{key:"sf",label:"SF",get:r=>r["SF"]},
    {key:"end",label:"Endereço",get:r=>String(r["Endereço"]).trim()+", "+r["Número"]+(r["Complemento"]?" - "+String(r["Complemento"]).trim():"")},
    {key:"bairro",label:"Bairro",get:r=>r["Bairro"]},{key:"mun",label:"Município",get:r=>r["Município"]},
    {key:"tempo",label:"Tempo Residual",get:r=>r["Tempo Residual"],sort:r=>minutosResiduais(r["Tempo Residual"])},{key:"status",label:"Status",get:r=>r["Status da OS"]},
  ];
  const sorted=useMemo(()=>{if(!modalSort.col)return rows;const def=cols.find(c=>c.key===modalSort.col);if(!def)return rows;const fn=def.sort||def.get;
    return[...rows].sort((a,b)=>{let va=fn(a),vb=fn(b);if(typeof va==="string")va=va.toLowerCase();if(typeof vb==="string")vb=vb.toLowerCase();const cmp=va<vb?-1:va>vb?1:0;return modalSort.asc?cmp:-cmp;});},[rows,modalSort]);
  const toggleSort=(key)=>setModalSort(prev=>prev.col===key?{col:key,asc:!prev.asc}:{col:key,asc:true});
  // Rua com rede de gas da Comgas. So marca — nao reordena nem filtra nada.
  const gasPorLinha=useMemo(()=>sorted.map(r=>
    matchGasStreet(String(r["Endereço"]||"").trim())
  ),[sorted]);
  const totalGas=gasPorLinha.filter(Boolean).length;
  // O mapa comecou so no vazamento, para medir a cobertura da base num
  // universo pequeno. Medida, passou a valer para todas as familias.
  // Em ligacao NOVA a casa muitas vezes ainda nao tem ligacao cadastrada:
  // ai nao existe ponto exato, e o endereco abre pelo vizinho conhecido
  // mais proximo ou pela rua. O icone e o texto ao passar o mouse dizem
  // qual e o caso — e o que impede de mandar equipe achando que o ponto
  // e certo.
  const mostraMapa=true;
  // A base agora esta no Supabase, entao pedir as ruas deste modal
  // antes de calcular. coordVer so existe para recalcular o memo
  // quando a resposta chega.
  const [coordVer,setCoordVer]=useState(0);
  const [coordCarregando,setCoordCarregando]=useState(false);
  useEffect(()=>{
    if(!mostraMapa) return;
    let vivo=true; setCoordCarregando(true);
    carregarRuas(sorted.map(r=>ruaKey(r["Endereço"])))
      .finally(()=>{if(vivo){setCoordCarregando(false);setCoordVer(v=>v+1);}});
    return()=>{vivo=false;};
  },[sorted,mostraMapa]);
  const coordPorLinha=useMemo(()=>mostraMapa
    ? sorted.map(r=>acharCoord(r["Endereço"],r["Número"],r["SF"]))
    : [],[sorted,mostraMapa,coordVer]);
  const nExato=coordPorLinha.filter(c=>c?.tipo==="exato").length;
  const nInterp=coordPorLinha.filter(c=>c?.tipo==="interpolado").length;
  const nAprox=coordPorLinha.filter(c=>c?.tipo==="vizinho"||c?.tipo==="rua").length;
  // Observações: valem para TODOS os serviços, não só vazamento.
  const sess=React.useContext(SessaoCtx);
  const [notaVer,setNotaVer]=useState(0);
  const [editando,setEditando]=useState(null);   // {linha, nota}
  useEffect(()=>{
    let vivo=true;
    carregarNotas(sorted.map(r=>String(r["Número OS"]||"").trim()))
      .finally(()=>{if(vivo)setNotaVer(v=>v+1);});
    return()=>{vivo=false;};
  },[sorted]);
  // A atualização automática reescreve o cache e avisa; o modal aberto
  // redesenha com as etiquetas novas sem precisar fechar e abrir.
  useEffect(()=>{const f=()=>setNotaVer(v=>v+1);window.addEventListener("notas-mudaram",f);
    return()=>window.removeEventListener("notas-mudaram",f);},[]);
  const notaPorLinha=useMemo(()=>sorted.map(r=>acharNota(r["Número OS"],r["TSS"])),[sorted,notaVer]);
  // Só as observações de verdade. A linha que existe apenas para
  // carregar a etiqueta da OS não é "com observação" — contá-la aqui
  // faria o cabeçalho prometer um texto que não existe.
  const nNotas=notaPorLinha.filter(n=>n&&!n.soHerdada).length;
  /* HISTÓRICO DO PONTO — o botão embaixo do "+".
     Para toda conta liberada. Nasceu só para o admin em 08/12/2026
     ("por enquanto só eu vou ver") e foi aberto no dia seguinte:
     "pode liberar o que fizemos para reincidência para todo mundo que
     tem login" (Bryan, 09/12/2026).

     A regra é a do banco (`conta_liberada()`, dentro da
     `historico_do_ponto`); o `vePonto` daqui só evita uma consulta que
     voltaria vazia. É a mesma lista `PERMISSOES` que decide quem está
     "liberado para alguma coisa" no resto do site — escrita uma vez.

     `pontoFalhou` existe para a falha aparecer: sem ele, a consulta
     que não respondeu deixaria o modal igual ao de um dia em que
     nenhum ponto tem histórico, e não há como distinguir os dois
     olhando. */
  const vePonto=!!sess?.perfil&&PERMISSOES.some(x=>sess.perfil[x.k]);
  const [pontoVer,setPontoVer]=useState(0);
  const [pontoFalhou,setPontoFalhou]=useState(false);
  const [pontoAberto,setPontoAberto]=useState(null);   // chave "OS|TSS" da linha expandida
  useEffect(()=>{
    if(!vePonto) return;
    let vivo=true;
    carregarPontos(sorted.map(pdeDe))
      .then(ok=>{if(vivo){setPontoFalhou(!ok);setPontoVer(v=>v+1);}});
    return()=>{vivo=false;};
  },[sorted,vePonto]);
  const pontoPorLinha=useMemo(()=>vePonto?sorted.map(historicoDoPonto):[],[sorted,vePonto,pontoVer]);
  const nPonto=pontoPorLinha.filter(Boolean).length;
  const nMao=coordPorLinha.filter(c=>c?.tipo==="manual"||c?.tipo==="manual-rua").length;
  const nMapa=coordPorLinha.filter(c=>c?.tipo==="osm"&&!c.longa).length;
  const nLonga=coordPorLinha.filter(c=>c?.tipo==="osm"&&c.longa).length;
  // Cadastro manual de coordenada: so para quem importa. A TV roda
  // sem login e nem ve o lapis. (sess ja foi lido acima, para as
  // observacoes.)
  const podeCadastrar=mostraMapa&&!!sess?.perfil?.pode_importar;
  const [cadastrando,setCadastrando]=useState(null);   // a linha aberta no formulario

  /* PLANILHA DA LISTA QUE ESTÁ NA TELA. O modal mostrava e parava aí:
     quem era questionado sobre o número precisava mandar a lista, e
     não tinha como. Manda as linhas JÁ ordenadas (`sorted`), para o
     arquivo sair na mesma ordem em que a pessoa viu — inclusive se
     ela tiver clicado numa coluna para reordenar.

     O exceljs tem uns 940 KB: entra por import() dinâmico, só no
     clique, senão todo mundo que abre o site paga por ele.
     *(Bryan, 27/11/2026)* */
  const [baixandoXls,setBaixandoXls]=useState(false);
  const [erroXls,setErroXls]=useState(null);
  const baixarPlanilha=async()=>{
    if(baixandoXls||!sorted.length)return;
    setBaixandoXls(true);setErroXls(null);
    try{
      const {gerarPlanilhaCarteira}=await import("./relatorioCarteira.js");
      const blob=await gerarPlanilhaCarteira({rows:sorted,familia,tssName,tipo,unidadeLabel,
        usuario:sess?.perfil?.nome||sess?.perfil?.email||""});
      const pedaco=(t)=>String(t||"").normalize("NFD").replace(/[̀-ͯ]/g,"")
        .replace(/[^A-Za-z0-9]+/g,"_").replace(/^_|_$/g,"").toLowerCase();
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=["carteira",pedaco(familia),pedaco(tssName),
        tipo==="fora"?"fora_do_prazo":tipo==="prazo"?"no_prazo":"total"]
        .filter(Boolean).join("_")+".xlsx";
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){ setErroXls("Não consegui montar o Excel: "+String(e?.message||e)); }
    setBaixandoXls(false);
  };
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:1400,maxHeight:"80vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div><div style={{fontSize:16,fontWeight:700,color:C.text}}>{familia}</div><div style={{fontSize:13,color:C.textDim,marginTop:2}}>{tssName?tssName+" · ":""}<span style={{color}}>{label}</span> · {rows.length} {exec?(rows.length===1?"serviço aberto":"serviços abertos"):"OS"}
          {totalGas>0&&<span style={{marginLeft:8,fontSize:12,color:C.amber,fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}}>🔥 {totalGas} com rede de gás</span>}
          {nNotas>0&&<span title="Serviços com observação registrada por alguém da equipe"
            style={{marginLeft:8,fontSize:12,color:"#e9b949",fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(233,185,73,0.35)",background:"rgba(233,185,73,0.08)"}}>
            📝 {nNotas} com observação</span>}
          {vePonto&&nPonto>0&&<span title="Serviços cujo ponto (PDE) já teve outra OS executada. O botão fica embaixo do + de cada linha."
            style={{marginLeft:8,fontSize:12,color:"#c4b5fd",fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(167,139,250,0.35)",background:"rgba(167,139,250,0.08)"}}>
            {nPonto} com histórico no ponto</span>}
          {vePonto&&pontoFalhou&&<span title="A consulta do histórico por PDE não respondeu. Os botões de histórico podem estar faltando nesta lista — feche e abra o modal para tentar de novo."
            style={{marginLeft:8,fontSize:12,color:C.amber,fontWeight:700,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}}>
            ⚠ histórico do ponto não carregou</span>}
          {mostraMapa&&rows.length>0&&<span title="Clique no endereço para abrir no Google Maps. Verde: a turma já executou nesse número. Âmbar: só a rua está mapeada, abre no meio dela. Cinza: fora da base, abre uma busca por texto."
            style={{marginLeft:8,fontSize:12,fontWeight:700,padding:"2px 9px",borderRadius:6,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.textMuted,cursor:"help"}}>
            {coordCarregando?<span style={{color:C.textDim}}>📍 consultando a biblioteca…</span>
             :<>📍 <span style={{color:C.green}}>{nExato} exatos</span> · <span style={{color:"#38bdf8"}}>{nInterp} interpolados</span> · <span style={{color:C.amber}}>{nAprox} aproximados</span>
               {nMao>0&&<> · <span style={{color:"#a78bfa"}}>{nMao} à mão</span></>}
               {nMapa>0&&<> · <span style={{color:"#2dd4bf"}}>{nMapa} do mapa</span></>}
               {nLonga>0&&<> · <span style={{color:C.amber}}>{nLonga} em via longa</span></>}
               · <span style={{color:C.textDim}}>{rows.length-nExato-nInterp-nAprox-nMao-nMapa-nLonga} sem base</span></>}
          </span>}
        </div></div>
        <div style={{display:"flex",alignItems:"center",gap:8,flexShrink:0}}>
          <button onClick={baixarPlanilha} disabled={baixandoXls||!sorted.length}
            title={`Baixar estes ${sorted.length} serviços em Excel`}
            style={{display:"flex",alignItems:"center",gap:7,padding:"7px 13px",borderRadius:8,fontSize:12.5,
              fontWeight:600,cursor:baixandoXls?"default":"pointer",opacity:baixandoXls?0.6:1,
              border:`1px solid ${C.greenBorder}`,background:C.greenBg,color:C.green}}>
            <span style={{fontSize:14}}>⤓</span>{baixandoXls?"montando…":"Planilha"}
          </button>
          <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
        </div>
      </div>
      {erroXls&&<div style={{padding:"8px 20px",fontSize:12.5,color:C.red,background:"rgba(239,68,68,0.08)",
        borderBottom:`1px solid ${C.redBorder}`,flexShrink:0}}>{erroXls}</div>}
      <div style={{overflowY:"auto",flex:1}}>
        {/* Busca que não achou nada ABERTO ainda abre o modal: o que a
            pessoa procura pode estar nos executados, logo abaixo. A
            frase diz o que não foi achado NA CARTEIRA, sem afirmar
            nada sobre o resto. */}
        {!rows.length&&<div style={{padding:"14px 20px",fontSize:13,color:C.textDim}}>
          {aviso||"Nenhum serviço aberto com isso no pendente."}</div>}
        {rows.length>0&&<table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
            <th title="Observação do serviço" style={{padding:"10px 6px 10px 12px",width:30,borderBottom:`1px solid ${C.border}`}}/>
            {cols.map(col=><th key={col.key} onClick={()=>toggleSort(col.key)} style={{padding:"10px 12px",textAlign:"left",fontSize:9.5,fontWeight:500,color:modalSort.col===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:"0.18em",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",cursor:"pointer",userSelect:"none"}}>{col.label}{modalSort.col===col.key?(modalSort.asc?" ↑":" ↓"):""}</th>)}
          </tr></thead>
          <tbody>{sorted.map((r,i)=>{
            const nt=notaPorLinha[i];
            return <React.Fragment key={i}>
            <tr style={{background:nt?FUNDO_NOTA:(i%2?C.cardAlt:"transparent")}}
              onMouseEnter={e=>{if(!nt)e.currentTarget.style.background=C.rowHover;}}
              onMouseLeave={e=>{if(!nt)e.currentTarget.style.background=i%2?C.cardAlt:"transparent";}}>
              {/* Botao da observacao. Sempre presente, nunca escondido
                  atras de hover: quem precisa da nota e quem nao sabe
                  que ela existe. */}
              <td style={{padding:"8px 6px 8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,verticalAlign:"top",
                ...(nt?{boxShadow:`inset 3px 0 0 ${COR_NOTA}`}:{})}}>
                {nt
                  ? <span onClick={e=>{e.stopPropagation();setEditando({linha:r,nota:nt});}} title="Editar a observação"
                      style={{cursor:"pointer",fontSize:13,userSelect:"none"}}>📝</span>
                  : <span onClick={e=>{e.stopPropagation();setEditando({linha:r,nota:null});}} title="Adicionar uma observação"
                      style={{cursor:"pointer",userSelect:"none",display:"inline-flex",alignItems:"center",
                        justifyContent:"center",width:20,height:20,borderRadius:6,fontSize:14,lineHeight:1,
                        color:C.accent,border:`1px solid ${C.border}`,background:C.cardAlt,transition:"all 0.12s"}}
                      onMouseEnter={e=>{e.currentTarget.style.background=C.accentBg;e.currentTarget.style.borderColor="rgba(59,130,246,0.45)";}}
                      onMouseLeave={e=>{e.currentTarget.style.background=C.cardAlt;e.currentTarget.style.borderColor=C.border;}}>+</span>}
                {/* HISTÓRICO DO PONTO. Só aparece na linha cujo PDE já
                    teve OUTRA OS executada; o número é quantas. O
                    desenho é provisório de propósito — "pode ser
                    qualquer um por enquanto, depois definimos o
                    design" (Bryan, 08/12/2026). */}
                {pontoPorLinha[i]&&(()=>{const h=pontoPorLinha[i];const ch=chavePonto(r);const ab=pontoAberto===ch;
                  return <span onClick={e=>{e.stopPropagation();setPontoAberto(ab?null:ch);}}
                    title={`Este ponto (PDE ${h.pde}) já teve ${h.n} outra${h.n>1?"s":""} OS — de ${fmtDiaFull(h.desde)} a ${fmtDiaFull(h.ate)}. Clique para ver.`}
                    style={{cursor:"pointer",userSelect:"none",display:"flex",alignItems:"center",justifyContent:"center",
                      marginTop:5,minWidth:20,height:18,padding:"0 3px",borderRadius:6,fontSize:10.5,fontWeight:700,lineHeight:1,
                      fontVariantNumeric:"tabular-nums",color:ab?"#1b1530":"#c4b5fd",
                      border:"1px solid rgba(167,139,250,0.5)",background:ab?"#a78bfa":"rgba(167,139,250,0.10)"}}>
                    {h.n}</span>;})()}
              </td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,fontVariantNumeric:"tabular-nums",fontWeight:600,color:C.accent}}>{r["Número OS"]}</td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r["TSS"]}</td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,fontWeight:600,color:C.textMuted}}>{r["SF"]}</td>
              <td title={gasPorLinha[i]?"Rua com rede de gás Comgás: "+gasPorLinha[i]:undefined}
                style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,whiteSpace:"nowrap",
                  ...(gasPorLinha[i]?{color:C.amber,fontWeight:700,background:C.amberBg,boxShadow:"inset 3px 0 0 "+C.amber}:{})}}>
                {gasPorLinha[i]&&<span style={{marginRight:6}}>🔥</span>}
                {mostraMapa?(()=>{const c=coordPorLinha[i];
                  const manual=c?.tipo==="manual"||c?.tipo==="manual-rua";
                  const doMapa=c?.tipo==="osm";
                  const cor=manual?"#a78bfa":doMapa?(c.longa?C.amber:"#2dd4bf"):c?.tipo==="exato"?C.green:c?.tipo==="interpolado"?"#38bdf8":c?C.amber:C.textDim;
                  const quando=c?.quando?new Date(c.quando).toLocaleDateString("pt-BR"):"";
                  const kmTxt=c?.ext?(c.ext>=1000?(c.ext/1000).toFixed(1)+" km":c.ext+" m"):"";
                  const dica=doMapa&&c.longa?`ATENÇÃO — via de ${kmTxt}. Do mapa do OpenStreetMap: a via é esta, mas o ponto é o MEIO dela e pode estar longe da OS. Confira antes de mandar equipe, ou cadastre o ponto certo no ✏️.`
                            :doMapa?`Tirada do mapa do OpenStreetMap — o nome aparece em um só lugar na região, então a rua é esta (${kmTxt}). Abre no meio dela, sem o número.`
                            :c?.tipo==="manual"?`Cadastrada à mão neste número${quando?" em "+quando:""}`
                            :c?.tipo==="manual-rua"?`Rua cadastrada à mão${quando?" em "+quando:""} — abre no ponto marcado, o número não foi informado`
                            :c?.ligacao?`Coordenada exata — ligação da Sabesp neste número, setor ${c.sf}`
                            :c?.tipo==="exato"?`Coordenada exata — ${c.obs} execução${c.obs>1?"ões":""} neste número, dispersão ${c.desvio} m`
                            :c?.tipo==="interpolado"?`Número não mapeado — posição calculada entre os nº ${c.entre[0]} e ${c.entre[1]}, que já foram executados`
                            :c?.tipo==="vizinho"?`Número não mapeado — abre no vizinho conhecido mais próximo, ${c.casas} número${c.casas>1?"s":""} de distância`
                            :c?.tipo==="rua"?`Número não mapeado e a rua não tem número na base — abre no meio dela (${c.obs} execuções, dispersão ${c.desvio} m)`
                            :"Fora da base — abre uma busca por texto no Google Maps";
                  return <>
                    <span onClick={e=>{e.stopPropagation();abrirNoMapa(r);}} title={dica}
                      style={{cursor:"pointer",textDecoration:"underline",textDecorationStyle:c?.tipo==="exato"||manual?"solid":"dotted",textDecorationColor:cor,textUnderlineOffset:3}}>
                      <span style={{color:cor,marginRight:4}}>{manual?"📌":doMapa?(c.longa?"⚠️":"🗺️"):c?"📍":"🔍"}</span>
                      {String(r["Endereço"]).trim()}, {r["Número"]}{r["Complemento"]?" - "+String(r["Complemento"]).trim():""}
                    </span>
                    {podeCadastrar&&<span onClick={e=>{e.stopPropagation();setCadastrando(r);}}
                      title={c?"Corrigir esta coordenada à mão":"Cadastrar a coordenada desta rua à mão"}
                      style={{cursor:"pointer",marginLeft:7,fontSize:11,opacity:c?0.35:0.85,userSelect:"none"}}
                      onMouseEnter={e=>(e.currentTarget.style.opacity=1)}
                      onMouseLeave={e=>(e.currentTarget.style.opacity=c?0.35:0.85)}>✏️</span>}
                  </>;})()
                 :<>{String(r["Endereço"]).trim()}, {r["Número"]}{r["Complemento"]?" - "+String(r["Complemento"]).trim():""}</>}</td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`}}>{r["Bairro"]}</td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`}}>{r["Município"]}</td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`,fontWeight:600,color:tempo(r["Tempo Residual"])==="fora"?C.red:C.green}}>
                {r["Tempo Residual"]}
                {/* de qual régua veio o prazo. Só a sigla, sem tooltip:
                    o Bryan pediu assim em 15/10 — a marca basta, a
                    explicação em cima do mouse só atrapalhava a leitura. */}
                {r.__regua==="IDG"
                  ? <span style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super",letterSpacing:0.3}}>IDG</span>
                  : <span style={{marginLeft:5,fontSize:9,color:C.textDim,opacity:.5,verticalAlign:"super"}}>G</span>}
              </td>
              <td style={{padding:"8px 12px",borderBottom:nt?"none":`1px solid ${C.border}`}}>{r["Status da OS"]}</td>
            </tr>
            {/* A nota ocupa uma linha inteira, com faixa ambar na borda.
                Ela nao some nem encolhe: e o unico jeito de alcancar
                quem abriu a tela sem saber que havia algo a saber. */}
            {nt&&<tr style={{background:FUNDO_NOTA}}>
              <td colSpan={cols.length+1} onClick={()=>setEditando({linha:r,nota:nt})}
                style={{padding:"0 12px 8px 12px",borderBottom:`1px solid ${C.border}`,cursor:"pointer",
                  boxShadow:`inset 3px 0 0 ${COR_NOTA}`}}>
                {/* Nota costuma ser curta. Autor e data vao na mesma
                    linha, depois de uma barra, para o bloco nao ficar
                    mais alto que a propria OS. */}
                <div style={{display:"flex",gap:9,flexWrap:"wrap",alignItems:"center",paddingLeft:2}}>
                  {(nt.tags||[]).map(t=><Etiqueta key={t} id={t} dia={t==="AGENDADO"?nt.agendado_para:null} quem={t==="PRIORIDADE"?nt.prioridade_por:null} pequena/>)}
                  {/* As herdadas vêm depois das próprias e dizem de onde
                      vieram no título: a etiqueta é verdadeira, mas
                      ninguém a pôs nesta etapa, e quem for desmarcar
                      precisa saber que o lugar é a outra. */}
                  {(nt.herdadas||[]).map(t=><span key={t} title={`Etiqueta da OS ${nt.numero_os} — marcada em outro serviço dela`} style={{opacity:.85}}><Etiqueta id={t} pequena/></span>)}
                  {nt.nota&&<span style={{fontSize:13,color:C.text,lineHeight:1.45,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{nt.nota}</span>}
                  <span style={{fontSize:11,color:C.textDim}}>
                    {nt.soHerdada
                      ? <>| etiqueta da OS · sem observação neste serviço</>
                      : <>| {nt.autor_nome||nt.autor_email||"autor não registrado"} · {fmtDate(nt.atualizado_em)}</>}
                    {nt.outraTss&&<span style={{color:C.amber}}> · registrada em {nt.outraTss}</span>}
                  </span>
                </div>
              </td>
            </tr>}
            {/* O histórico do ponto, aberto pelo botão do número. Uma linha por
                passagem da `execucao`, agrupada por OS, da mais recente
                para a mais antiga. Mostra TUDO que passou pelo ponto,
                sem filtrar família: o que conta como reincidência de
                verdade ainda não foi decidido, e esconder linha aqui
                seria decidir calado. O que não foi executado aparece
                apagado, com o motivo. */}
            {pontoAberto===chavePonto(r)&&pontoPorLinha[i]&&(()=>{const h=pontoPorLinha[i];
              return <tr style={{background:"rgba(167,139,250,0.05)"}}>
              <td colSpan={cols.length+1} style={{padding:"9px 14px 12px 44px",borderBottom:`1px solid ${C.border}`,
                boxShadow:"inset 3px 0 0 #a78bfa"}}>
                <div style={{fontSize:11.5,color:C.textDim,marginBottom:7}}>
                  <span style={{color:"#c4b5fd",fontWeight:700}}>PDE {h.pde}</span>
                  {" · "}{h.n} outra{h.n>1?"s":""} OS neste ponto
                  {" · "}de {fmtDiaFull(h.desde)} a {fmtDiaFull(h.ate)}
                  <span style={{opacity:.7}}> · só o que já teve baixa; serviço ainda aberto em outra OS não aparece aqui</span>
                </div>
                <table style={{borderCollapse:"collapse",fontSize:12}}>
                  <tbody>{h.os.map(o=>o.linhas.map((l,k)=>
                    <tr key={o.numero+"|"+k} style={{opacity:l.ex===false?0.6:1}}>
                      <td style={{padding:"2px 14px 2px 0",whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{fmtDiaFull(l.dia)}</td>
                      <td style={{padding:"2px 14px 2px 0",whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums",color:k===0?C.accent:C.textDim,fontWeight:k===0?600:400}}>{o.numero}</td>
                      <td style={{padding:"2px 14px 2px 0",color:C.text}}>{l.tss||"—"}</td>
                      <td style={{padding:"2px 14px 2px 0",color:l.ex===false?C.amber:C.textMuted}}>
                        {l.ex===false?(l.res||l.tse||"não executado"):(l.tse||l.res||"—")}</td>
                      <td style={{padding:"2px 0",whiteSpace:"nowrap",color:C.textDim}}>{l.eq||""}</td>
                    </tr>))}</tbody>
                </table>
              </td>
            </tr>;})()}
            </React.Fragment>;})}</tbody>
        </table>}
        {exec&&<ExecutadosDaBusca consulta={exec} onBuscarOS={onBuscarOS}/>}
      </div>
    </div>
    {cadastrando&&<CoordModal linha={cadastrando} sess={sess}
      onClose={()=>setCadastrando(null)}
      onSalvou={()=>{
        setCadastrando(null);
        // A rua saiu do cache ao salvar; recarrega e repinta a tabela.
        carregarRuas(sorted.map(r=>ruaKey(r["Endereço"]))).then(()=>setCoordVer(v=>v+1));
      }}/>}
    {editando&&<NotaModal linha={editando.linha} nota={editando.nota} sess={sess}
      onClose={()=>setEditando(null)}
      onSalvou={()=>{
        setEditando(null);
        // A OS saiu do cache ao gravar; recarrega e repinta a tabela.
        carregarNotas(sorted.map(r=>String(r["Número OS"]||"").trim())).then(()=>setNotaVer(v=>v+1));
      }}/>}
  </div>;
}

/* ── Diff Modal (comparação dia a dia) ── */
function DiffModal({historico,dia,prevDia,activeUnit,familyFilter,abrirPlanilhaEntradas,onClose}){
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];
  const diffColor = (v) => v < 0 ? C.green : v > 0 ? C.red : C.textDim;
  const diffText = (v) => v > 0 ? "+"+v : String(v);

  const diffData = useMemo(()=>{
    const agrupar = (d) => {
      const m = {};
      historico.forEach(r => {
        if (r.dia !== d) return;
        if (unidadeFilter !== null && r.unidade !== unidadeFilter) return;
        if (familyFilter.size > 0 && !familyFilter.has(r.familia)) return;
        if (!m[r.familia]) m[r.familia] = { no_prazo:0, fora_prazo:0, total:0 };
        m[r.familia].no_prazo += r.no_prazo;
        m[r.familia].fora_prazo += r.fora_prazo;
        m[r.familia].total += r.total;
      });
      return m;
    };
    const atual = agrupar(dia);
    const anterior = prevDia ? agrupar(prevDia) : {};
    const allFams = new Set([...Object.keys(atual), ...Object.keys(anterior)]);
    const rows = [];
    allFams.forEach(fam => {
      const a = anterior[fam] || { total:0, no_prazo:0, fora_prazo:0 };
      const b = atual[fam] || { total:0, no_prazo:0, fora_prazo:0 };
      rows.push({ familia:fam, anterior:a.total, atual:b.total, diff:b.total-a.total,
        antFora:a.fora_prazo, atualFora:b.fora_prazo, diffFora:b.fora_prazo-a.fora_prazo });
    });
    rows.sort((a,b) => a.diff - b.diff);
    return rows;
  },[historico,dia,prevDia,unidadeFilter,familyFilter]);

  const totais = useMemo(()=> diffData.reduce((acc,r) => ({
    anterior:acc.anterior+r.anterior, atual:acc.atual+r.atual, diff:acc.diff+r.diff,
    antFora:acc.antFora+r.antFora, atualFora:acc.atualFora+r.atualFora, diffFora:acc.diffFora+r.diffFora,
  }),{anterior:0,atual:0,diff:0,antFora:0,atualFora:0,diffFora:0}),[diffData]);

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:900,maxHeight:"80vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Variação da Carteira</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            {prevDia ? fmtDiaFull(prevDia)+" → "+fmtDiaFull(dia) : fmtDiaFull(dia)+" (sem dia anterior)"}
            {" · "}<span style={{color:diffColor(totais.diff),fontWeight:700}}>{diffText(totais.diff)} OS</span>
          </div>
        </div>
        {/* O CAMINHO DO GRÁFICO PARA A PLANILHA. Clicar na barra já
            abria esta tela desde antes, então o botão entra AQUI em
            vez de o clique ganhar um segundo significado — duas coisas
            no mesmo clique seria um jeito de nunca saber qual vai
            acontecer. (26/11/2026) */}
        {abrirPlanilhaEntradas&&<button onClick={()=>{abrirPlanilhaEntradas(dia,dia);onClose();}}
          title="Quais serviços entraram neste dia, para conferir no GEOCALL — abre a planilha de entradas"
          style={{background:C.accentBg,border:"1px solid rgba(59,130,246,0.35)",color:C.accent,
            fontSize:11.5,fontWeight:700,cursor:"pointer",padding:"5px 12px",borderRadius:RAIO,marginRight:6}}>
          ⤓ Entradas em planilha
        </button>}
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>
      <div style={{padding:"12px 20px",display:"flex",gap:16,borderBottom:`1px solid ${C.border}`,background:C.cardAlt}}>
        <div style={{flex:1,textAlign:"center"}}><div style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5}}>Total</div><div style={{fontSize:22,fontWeight:800,color:diffColor(totais.diff)}}>{diffText(totais.diff)}</div></div>
        <div style={{flex:1,textAlign:"center"}}><div style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5}}>Fora do Prazo</div><div style={{fontSize:22,fontWeight:800,color:diffColor(totais.diffFora)}}>{diffText(totais.diffFora)}</div></div>
        <div style={{flex:1,textAlign:"center"}}><div style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5}}>Reduziram</div><div style={{fontSize:22,fontWeight:800,color:C.green}}>{diffData.filter(r=>r.diff<0).length}</div></div>
      </div>
      <div style={{overflowY:"auto",flex:1}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
            <th style={thStyle}>Família</th>
            <th style={{...thStyle,textAlign:"center"}}>{prevDia?fmtDiaShort(prevDia):"—"}</th>
            <th style={{...thStyle,textAlign:"center"}}>{fmtDiaShort(dia)}</th>
            <th style={{...thStyle,textAlign:"center"}}>Diferença</th>
            <th style={{...thStyle,textAlign:"center"}}>Fora Prazo</th>
          </tr></thead>
          <tbody>
            {diffData.map((r,i)=>(
              <tr key={r.familia} style={{background:i%2?C.cardAlt:"transparent"}} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,fontWeight:600}}>{r.familia}</td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{r.anterior}</td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",fontWeight:600}}>{r.atual}</td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",fontWeight:700,color:diffColor(r.diff)}}>
                  {r.diff!==0?<span style={{display:"inline-flex",alignItems:"center",gap:4,padding:"2px 10px",borderRadius:6,background:r.diff<0?C.greenBg:C.redBg,border:`1px solid ${r.diff<0?C.greenBorder:C.redBorder}`}}>{r.diff<0?"↓":"↑"} {diffText(r.diff)}</span>:<span style={{color:C.textDim}}>—</span>}
                </td>
                <td style={{padding:"10px 14px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>
                  {r.diffFora!==0?<span style={{fontWeight:600,color:diffColor(r.diffFora)}}>{diffText(r.diffFora)}</span>:<span style={{color:C.textDim}}>—</span>}
                </td>
              </tr>))}
            <tr style={{background:C.headerBg,fontWeight:800}}>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`}}>TOTAL</td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:C.textMuted}}>{totais.anterior}</td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums"}}>{totais.atual}</td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:diffColor(totais.diff)}}>
                <span style={{padding:"3px 12px",borderRadius:6,background:totais.diff<0?C.greenBg:totais.diff>0?C.redBg:"transparent",border:`1px solid ${totais.diff<0?C.greenBorder:totais.diff>0?C.redBorder:C.border}`}}>{totais.diff<0?"↓":"↑"} {diffText(totais.diff)}</span>
              </td>
              <td style={{padding:"12px 14px",borderTop:`2px solid ${C.accent}`,textAlign:"center",fontVariantNumeric:"tabular-nums",color:diffColor(totais.diffFora)}}>{diffText(totais.diffFora)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}
const thStyle = {padding:"10px 14px",textAlign:"left",fontSize:11,fontWeight:700,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"};

/* ── Family Dropdown (multi-select) ── */
function FamilyDropdown({allFamilies,selected,onChange}){
  const [open,setOpen]=useState(false);
  const ref=useRef();
  const allSelected = selected.size===0;
  const label = allSelected ? "Todas as famílias" : selected.size===1 ? [...selected][0] : selected.size+" famílias";

  useEffect(()=>{
    const close=(e)=>{if(ref.current&&!ref.current.contains(e.target))setOpen(false);};
    document.addEventListener("mousedown",close);return()=>document.removeEventListener("mousedown",close);
  },[]);

  const toggle=(fam)=>{
    const n=new Set(selected);
    if(n.has(fam)) n.delete(fam); else n.add(fam);
    if(n.size===allFamilies.length) onChange(new Set());
    else onChange(n);
  };
  const selectAll=()=>onChange(new Set());

  return <div ref={ref} style={{position:"relative"}}>
    <div onClick={()=>setOpen(!open)} style={{display:"flex",alignItems:"center",gap:6,padding:"5px 12px",borderRadius:8,border:`1px solid ${C.border}`,background:C.cardAlt,cursor:"pointer",fontSize:12,color:allSelected?C.textDim:C.accent,fontWeight:600,whiteSpace:"nowrap",maxWidth:220,overflow:"hidden",textOverflow:"ellipsis"}}>
      <span style={{flex:1,overflow:"hidden",textOverflow:"ellipsis"}}>{label}</span>
      <span style={{fontSize:8,color:C.textDim}}>{open?"▲":"▼"}</span>
    </div>
    {open&&<div style={{position:"absolute",top:"100%",left:0,marginTop:4,background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"6px 0",zIndex:100,minWidth:260,maxHeight:300,overflowY:"auto",boxShadow:"0 8px 32px rgba(0,0,0,0.5)"}}>
      <div onClick={selectAll} style={{display:"flex",alignItems:"center",gap:8,padding:"7px 14px",cursor:"pointer",fontSize:12,fontWeight:700,color:allSelected?C.accent:C.textMuted,borderBottom:`1px solid ${C.border}`}}
        onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
        <Check checked={allSelected} onChange={selectAll}/> Todas
      </div>
      {allFamilies.map(fam=>{
        const on = selected.size===0 || selected.has(fam);
        return <div key={fam} onClick={()=>toggle(fam)} style={{display:"flex",alignItems:"center",gap:8,padding:"6px 14px",cursor:"pointer",fontSize:12,color:on?C.text:C.textDim,opacity:on?1:0.5}}
          onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
          <Check checked={on} onChange={()=>toggle(fam)}/> {fam}
        </div>;
      })}
    </div>}
  </div>;
}

/* ── Historico Chart com filtros ── */
function CustomTooltip({active,payload,label}){
  if(!active||!payload?.length)return null;
  return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 14px",fontSize:12,boxShadow:"0 8px 24px rgba(0,0,0,0.4)"}}>
    <div style={{fontWeight:700,color:C.text,marginBottom:6}}>{label}</div>
    {/* value nulo acontece no primeiro dia da série, onde "saíram" não
        tem dia anterior com que comparar. Sem a guarda, o toLocaleString
        derrubava o tooltip inteiro. */}
    {/* "Saíram" é a soma das duas partes da barra empilhada. A
        primeira pergunta diante da coluna é quanto saiu da carteira
        naquele dia; a divisão entre executado e não executado é a
        segunda. O gráfico mostra a altura, o tooltip dá o número. */}
    {(()=>{const v=k=>payload.find(p=>p.dataKey===k)?.value;
           const e=v("executados"), n=v("nao_executados"), o=v("outro_motivo"), s=v("sumiram");
           if(e==null&&n==null&&o==null&&s==null) return null;
           return <div style={{display:"flex",alignItems:"center",gap:8,padding:"2px 0",borderBottom:`1px solid ${C.border}`,marginBottom:4,paddingBottom:5}}>
             <span style={{width:8,height:8,borderRadius:2,background:C.textMuted,flexShrink:0}}/><span style={{color:C.textMuted}}>Saíram:</span>
             <span style={{fontWeight:700,color:C.text,fontVariantNumeric:"tabular-nums"}}>{((e||0)+(n||0)+(o||0)+(s||0)).toLocaleString("pt-BR")}</span>
           </div>;})()}
    {payload.filter(p=>p.value!=null).map((p,i)=>(<div key={i} style={{display:"flex",alignItems:"center",gap:8,padding:"2px 0"}}>
      <span style={{width:8,height:8,borderRadius:"50%",background:p.color,flexShrink:0}}/><span style={{color:C.textMuted}}>{p.name}:</span>
      <span style={{fontWeight:700,color:p.color,fontVariantNumeric:"tabular-nums"}}>{Number(p.value).toLocaleString("pt-BR")}</span>
    </div>))}
    {/* A CONTA ESCRITA. Sem ela, quem lê o tooltip de um dia só compara
        a carteira DELE com o movimento DELE e encontra um buraco que
        não existe — a barra do dia D é o que entrou e saiu de D−1 para
        D. Escrever `ontem − saíram + entraram = hoje` encerra a dúvida
        sem precisar de explicação ao lado. */}
    {(()=>{const row=payload[0]?.payload;
           if(row?.ontem==null||row?.entraram==null) return null;
           const v=k=>payload.find(p=>p.dataKey===k)?.value;
           const e=v("executados"), n=v("nao_executados"), o=v("outro_motivo"), s=v("sumiram");
           if(e==null&&n==null&&o==null&&s==null) return null;
           const sai=(e||0)+(n||0)+(o||0)+(s||0), ent=row.entraram;
           return <div style={{fontSize:10,color:C.textDim,marginTop:5,borderTop:`1px solid ${C.border}`,paddingTop:5,lineHeight:1.5}}>
             <div style={{fontVariantNumeric:"tabular-nums",color:C.textMuted}}>
               {row.ontem.toLocaleString("pt-BR")} − {sai.toLocaleString("pt-BR")} + {ent.toLocaleString("pt-BR")} = <strong style={{color:C.text}}>{(row.ontem-sai+ent).toLocaleString("pt-BR")}</strong>
             </div>
             <div>carteira de {fmtDiaShort(row.diaAnt)}, movimento até {label}</div>
           </div>;})()}
    <div style={{fontSize:10,color:C.textDim,marginTop:4,borderTop:`1px solid ${C.border}`,paddingTop:4}}>Clique para ver variação</div>
  </div>;
}

const dateInputStyle = {padding:"4px 8px",borderRadius:6,fontSize:12,fontWeight:600,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,cursor:"pointer",colorScheme:"var(--c-scheme)"};

/* ── Modal dos que SUMIRAM da carteira ──
   Abre ao clicar na faixa cinza do gráfico. São os serviços que
   deixaram de estar na foto sem baixa nenhuma: nem executado, nem
   improdutiva. Existe porque "sumiram 6" é um número que ninguém
   consegue conferir — com a OS na mão dá para abrir no GEOCALL e ver
   o motivo. E se a maioria tiver baixa lá e não aqui, o defeito é do
   robô de execuções, não do gráfico. (19/11/2026) */
function SumiramModal({dia,sess,activeUnit,familyFilter,onClose}){
  const [loading,setLoading]=useState(true);
  const [linhas,setLinhas]=useState(null);   // null = a view não respondeu
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];

  useEffect(()=>{let vivo=true;
    (async()=>{
      const r=await fetchSumiram(sess?.access_token,dia).catch(()=>null);
      if(!vivo) return;
      if(!r){setLinhas(null);setLoading(false);return;}
      let f=r;
      if(unidadeFilter) f=f.filter(x=>x.unidade===unidadeFilter);
      if(familyFilter?.size>0) f=f.filter(x=>familyFilter.has(x.familia));
      setLinhas(f);setLoading(false);
    })();
    return()=>{vivo=false;};
  },[dia,sess?.access_token,unidadeFilter,familyFilter]);

  const th={padding:"8px 12px",textAlign:"left",fontSize:11,fontWeight:600,color:C.textDim,
            borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};
  const td={padding:"7px 12px",borderBottom:`1px solid ${C.border}`,fontSize:12,color:C.text};

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:760,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Sumiram da carteira</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            {fmtDiaFull(dia)} · estavam na foto anterior e saíram sem baixa nenhuma
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>
      <div style={{overflow:"auto",flex:1}}>
        {loading&&<div style={{padding:24,color:C.textDim,fontSize:13}}>Carregando…</div>}
        {!loading&&linhas===null&&<div style={{padding:24,color:C.textDim,fontSize:13}}>
          A lista não respondeu. Rode o <code>sql/producao_dia.sql</code> no Supabase.
        </div>}
        {!loading&&linhas?.length===0&&<div style={{padding:24,color:C.textDim,fontSize:13}}>
          Nenhum serviço neste recorte de unidade e família.
        </div>}
        {!loading&&linhas?.length>0&&<table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr>
            <th style={th}>OS</th><th style={th}>Serviço</th><th style={th}>Família</th>
            <th style={th}>Última foto</th><th style={{...th,textAlign:"right"}}>Na carteira</th>
          </tr></thead>
          <tbody>{linhas.map((r,i)=>
            <tr key={i}>
              <td style={{...td,fontVariantNumeric:"tabular-nums",fontWeight:600}}>{r.numero_os}</td>
              <td style={td}>{r.tss}</td>
              <td style={{...td,color:C.textMuted}}>{r.familia}</td>
              <td style={{...td,color:C.textMuted,fontVariantNumeric:"tabular-nums"}}>{fmtDiaShort(r.ultima_foto)}</td>
              <td style={{...td,textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{r.dias_na_carteira} d</td>
            </tr>)}
          </tbody>
        </table>}
      </div>
      {!loading&&linhas?.length>0&&<div style={{padding:"10px 20px",borderTop:`1px solid ${C.border}`,fontSize:11,color:C.textDim,flexShrink:0}}>
        {linhas.length} {linhas.length===1?"serviço":"serviços"} · confira no GEOCALL: tendo baixa lá e não aqui, o buraco é do robô de execuções
      </div>}
    </div>
  </div>;
}

/* ── Modal de OS que saíram do pendente ── */
function OSExitModal({diaA,diaB,activeUnit,familyFilter,onClose}){
  const [loading,setLoading]=useState(true);
  const [osExited,setOsExited]=useState([]);
  const [sortCol,setSortCol]=useState("familia");
  const [sortAsc,setSortAsc]=useState(true);
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];

  useEffect(()=>{
    (async()=>{
      try{
        const [osA,osB] = await Promise.all([fetchDiarioOS(diaA),fetchDiarioOS(diaB)]);
        const setB = new Set(osB.map(osKey));   // mesma chave (OS,TSS) usada na carteira
        let exited = osA.filter(r=>!setB.has(osKey(r))&&!isGloballyExcludedTss(r.tss));
        // Aplicar filtros
        if(unidadeFilter) exited=exited.filter(r=>r.unidade===unidadeFilter);
        if(familyFilter.size>0) exited=exited.filter(r=>familyFilter.has(r.familia));
        setOsExited(exited);
      }catch(e){console.error(e);}
      setLoading(false);
    })();
  },[diaA,diaB,unidadeFilter,familyFilter]);

  const sorted = useMemo(()=>{
    return [...osExited].sort((a,b)=>{
      let va=a[sortCol]||"",vb=b[sortCol]||"";
      if(typeof va==="string"){va=va.toLowerCase();vb=vb.toLowerCase();}
      const cmp=va<vb?-1:va>vb?1:0;
      return sortAsc?cmp:-cmp;
    });
  },[osExited,sortCol,sortAsc]);

  const byFamilia = useMemo(()=>{
    const m={};osExited.forEach(r=>{if(!m[r.familia])m[r.familia]=0;m[r.familia]++;});
    return Object.entries(m).sort((a,b)=>b[1]-a[1]);
  },[osExited]);

  const toggleSort=(col)=>setSortCol(prev=>prev===col?(setSortAsc(!sortAsc),col):(setSortAsc(true),col));

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:1000,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>OS que saíram do pendente</div>
          <div style={{fontSize:13,color:C.textDim,marginTop:2}}>
            {fmtDiaFull(diaA)} → {fmtDiaFull(diaB)} · <span style={{color:C.green,fontWeight:700}}>{osExited.length} OS resolvidas</span>
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>

      {loading?<div style={{padding:40,textAlign:"center",color:C.textDim}}>Carregando...</div>:<>
        {/* Resumo por família */}
        {byFamilia.length>0&&<div style={{padding:"12px 20px",borderBottom:`1px solid ${C.border}`,background:C.cardAlt}}>
          <div style={{display:"flex",gap:12,marginBottom:8}}>
            <span style={{fontSize:12,color:C.green,fontWeight:700}}>No prazo: {osExited.filter(r=>!r.fora_prazo).length}</span>
            <span style={{fontSize:12,color:C.red,fontWeight:700}}>Fora do prazo: {osExited.filter(r=>r.fora_prazo).length}</span>
          </div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {byFamilia.map(([fam,count])=>(
              <span key={fam} style={{fontSize:11,padding:"3px 10px",borderRadius:6,background:C.greenBg,color:C.green,border:`1px solid ${C.greenBorder}`,fontWeight:600}}>
                {fam}: {count}
              </span>
            ))}
          </div>
        </div>}

        {osExited.length===0?<div style={{padding:40,textAlign:"center",color:C.textDim}}>
          {`Nenhuma OS saiu do pendente entre ${fmtDiaFull(diaA)} e ${fmtDiaFull(diaB)}`}
          {familyFilter.size>0?" (com os filtros selecionados)":""}
        </div>:
        <div style={{overflowY:"auto",flex:1}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
              {[{key:"numero_os",label:"Nº OS"},{key:"familia",label:"Família"},{key:"tss",label:"TSS"},{key:"endereco",label:"Endereço"},{key:"unidade",label:"Unidade"},{key:"fora_prazo",label:"Prazo"}].map(col=>
                <th key={col.key} onClick={()=>toggleSort(col.key)} style={{padding:"10px 14px",textAlign:"left",fontSize:11,fontWeight:700,color:sortCol===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,cursor:"pointer",userSelect:"none"}}>{col.label}{sortCol===col.key?(sortAsc?" ↑":" ↓"):""}</th>
              )}
            </tr></thead>
            <tbody>{sorted.map((r,i)=>{
              const rowColor = r.fora_prazo ? C.red : C.green;
              const rowBg = r.fora_prazo ? C.redBg : C.greenBg;
              return <tr key={r.numero_os} style={{background:i%2?C.cardAlt:"transparent",borderLeft:`3px solid ${rowColor}`}} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,fontWeight:600,color:C.accent,fontVariantNumeric:"tabular-nums"}}>{r.numero_os}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,fontWeight:600}}>{r.familia}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.tss}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,whiteSpace:"nowrap"}}>{r.endereco}{r.numero_end?", "+r.numero_end:""}{r.complemento?" - "+r.complemento:""}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`,color:C.textMuted}}>{r.unidade}</td>
                <td style={{padding:"8px 14px",borderBottom:`1px solid ${C.border}`}}>
                  <span style={{fontSize:11,padding:"2px 8px",borderRadius:6,fontWeight:700,color:rowColor,background:rowBg,border:`1px solid ${r.fora_prazo?C.redBorder:C.greenBorder}`}}>{r.fora_prazo?"Fora":"OK"}</span>
                </td>
              </tr>;}
            )}</tbody>
          </table>
        </div>}
      </>}
    </div>
  </div>;
}

function HistoricoChart({historico,entradaSerie,execucaoSerie,movimentoSerie,producaoSerie,serieFalha,aoReler,sess,activeUnit,abrirPlanilhaEntradas,semSaidas}){
  const [showChart,setShowChart]=useState(true);
  const [diffModal,setDiffModal]=useState(null);
  const [exitModal,setExitModal]=useState(null);
  const [sumiuModal,setSumiuModal]=useState(null);
  /* O clique na faixa cinza e o clique no gráfico disparam os dois, e
     a ordem entre eles não é garantida pelo Recharts. Marcar a hora do
     clique no cinza e ignorar o do gráfico logo em seguida resolve sem
     depender dessa ordem. */
  const cliqueCinza=useRef(0);
  /* Abre nos últimos 15 dias. Com a série passando de 50 dias, abrir no
     período inteiro espremia o mês corrente — que é o que se olha todo
     dia — num terço da largura, e deixava as colunas finas demais para
     comparar um dia com o outro. Quem quiser mais, é o filtro de data,
     e o "Limpar" devolve a série inteira.

     O piso sai do 15º dia DE TRÁS PARA FRENTE na série, não de
     "hoje − 14": se o robô falhar um dia, ou a série tiver buraco, a
     conta pelo calendário mostraria menos de 15 pontos sem avisar. */
  const [dateFrom,setDateFrom]=useState(()=>{
    const d=[...new Set((historico||[]).map(r=>r.dia))].sort();
    return d.length>15 ? d[d.length-15] : "";
  });
  const [dateTo,setDateTo]=useState("");
  const [familyFilter,setFamilyFilter]=useState(new Set());
  const unidadeFilter = UNIT_TO_HISTORICO[activeUnit];

  const allFamilies = useMemo(()=>{
    if(!historico?.length) return [];
    const s = new Set();
    historico.forEach(r=>{
      if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
      s.add(r.familia);
    });
    return [...s].sort();
  },[historico,unidadeFilter]);

  useEffect(()=>{
    if(familyFilter.size>0){
      const valid = new Set([...familyFilter].filter(f=>allFamilies.includes(f)));
      if(valid.size!==familyFilter.size) setFamilyFilter(valid);
    }
  },[allFamilies]);

  const chartData = useMemo(()=>{
    if(!historico?.length)return[];
    const byDay={};
    historico.forEach(r=>{
      if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
      if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
      if(!byDay[r.dia]) byDay[r.dia]={dia:r.dia,no_prazo:0,fora_prazo:0,total:0};
      byDay[r.dia].no_prazo += r.no_prazo;
      byDay[r.dia].fora_prazo += r.fora_prazo;
      byDay[r.dia].total += r.total;
    });
    let data = Object.values(byDay).sort((a,b)=>a.dia.localeCompare(b.dia));

    /* ENTRADAS — as colunas.
       Vêm medidas da v_entrada_serie, com o MESMO filtro de unidade e
       família que o saldo acima. Isso importa: a os_entrada tem 6
       famílias que a pendente_historico não tem (o robô as exclui do
       histórico), e sem o filtro comum a coluna contaria entrada de
       família que não aparece em nenhuma das linhas.

       NÃO EXISTE MAIS COLUNA "SAÍRAM", e isso foi pedido. Ela era
       deduzida pela identidade do estoque (saíram = entraram − variação
       do saldo), desenhada em âmbar ao lado da azul. Se um dia fizer
       falta, é essa conta de uma linha, e ela precisa do dia anterior —
       por isso o primeiro dia da série ficava sem valor. */
    if(entradaSerie?.length){
      const ent={};
      entradaSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        // família que o histórico não cobre fica de fora: sem saldo
        // dela, a entrada dela não teria linha com que conversar
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        ent[d]=(ent[d]||0)+r.entradas;
      });
      data=data.map(d=>({...d,entraram:ent[d.dia]??null}));
    }

    /* MOVIMENTO — quando a série existe, ela manda nas DUAS colunas.

       Entrada e saída passam a sair das fotos, a mesma fonte do
       saldo, e aí `carteira(ontem) − saíram + entraram` fecha na
       tela. Enquanto vinham de fontes diferentes não fechava, e
       qualquer um que fizesse a conta de cabeça encontrava um buraco
       de 80 serviços — foi o que aconteceu.

       Repare que isto SUBSTITUI o `entraram` das entradas quando
       está presente: são perguntas diferentes. "Entraram na carteira"
       (aqui) não é "foram solicitados" (v_entrada_serie), que
       continua sendo o número da coluna Entradas da aba Carteira. */
    /* PRODUÇÃO — quando esta série existe, é ela que manda, e o
       movimento abaixo nem é consultado.

       Cada barra datada pelo próprio fato: entrou na data de criação,
       executado na data de execução. Assim o serviço que nasce e morre
       no mesmo dia aparece nas duas, em vez de sumir das duas — era o
       defeito que fazia a tela mostrar 10 executados num dia de muito
       mais. A quarta barra é quem saiu sem baixa nenhuma; sem ela a
       carteira encolhe sozinha e a conta do tooltip não fecha. */
    if(producaoSerie?.length){
      const pr={};
      producaoSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        if(!pr[d]) pr[d]={ent:0,ex:0,ne:0,su:0,baixa:false};
        pr[d].ent+=r.entraram||0;
        pr[d].ex +=r.executados||0;
        pr[d].ne +=r.nao_executados||0;
        pr[d].su +=r.sumiram||0;
        if(r.baixa_chegou===true) pr[d].baixa=true;
      });
      /* DIA SEM BAIXA NENHUMA NÃO DESENHA BARRA DE SAÍDA — nem de zero.

         As execuções só chegam no robô das 00:30 da madrugada
         seguinte, então o dia corrente está sempre assim. Zero seria
         mentira (a equipe trabalhou, o dado é que não chegou) e, pior,
         jogava TODO mundo que saiu da carteira no cinza: em 19/11 isso
         dava 300 "sumiram" contra uma mediana de 13. A entrada fica,
         porque não depende de baixa nenhuma. */
      data=data.map(d=>{
        const p=pr[d.dia];
        if(!p) return {...d,entraram:null,executados:null,nao_executados:null,sumiram:null};
        return p.baixa
          ? {...d,entraram:p.ent,executados:p.ex,nao_executados:p.ne,sumiram:p.su}
          : {...d,entraram:p.ent,executados:null,nao_executados:null,sumiram:null};
      });
      // o saldo de ontem viaja junto, para o tooltip escrever a conta
      const serieP=data;
      data=serieP.map((d,i)=>i>0?{...d,ontem:serieP[i-1].total,diaAnt:serieP[i-1].dia}:{...d});
      if(dateFrom) data=data.filter(d=>d.dia>=dateFrom);
      if(dateTo)   data=data.filter(d=>d.dia<=dateTo);
      return data.map(d=>({...d,label:fmtDiaShort(d.dia)}));
    }

    if(movimentoSerie?.length){
      const mv={};
      movimentoSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        if(!mv[d]) mv[d]={ent:0,ex:0,ne:0,ou:0};
        mv[d].ent+=r.entraram||0;
        mv[d].ex +=r.saiu_executado||0;
        mv[d].ne +=r.saiu_nao_executado||0;
        mv[d].ou +=r.saiu_outro_motivo||0;
      });
      data=data.map(d=>mv[d.dia]
        ?{...d,entraram:mv[d.dia].ent,executados:mv[d.dia].ex,
               nao_executados:mv[d.dia].ne,outro_motivo:mv[d.dia].ou}
        :{...d,entraram:null,executados:null,nao_executados:null,outro_motivo:null});
      /* O saldo do dia ANTERIOR viaja junto com o ponto, para o tooltip
         poder escrever a conta inteira.

         Isto existe porque a conta fecha e mesmo assim não parecia
         fechar: a barra do dia D é o movimento que aconteceu de D−1
         para D, então ela se compara com a carteira de ONTEM. Lendo o
         tooltip de um dia só — 730 − 220 + 242 — dá 752, e parece
         erro. É a mesma leitura deslocada que já custou duas voltas
         nesta conversa, e a correção é escrever a conta na tela em vez
         de esperar que quem olha adivinhe de qual dia é cada número.

         Calculado ANTES do filtro de data de propósito: senão o
         primeiro dia visível ficava sem "ontem" só porque o dia
         anterior está fora da janela escolhida. */
      const serie=data;
      data=serie.map((d,i)=>i>0?{...d,ontem:serie[i-1].total,diaAnt:serie[i-1].dia}:{...d});
      if(dateFrom) data=data.filter(d=>d.dia>=dateFrom);
      if(dateTo)   data=data.filter(d=>d.dia<=dateTo);
      return data.map(d=>({...d,label:fmtDiaShort(d.dia)}));
    }

    /* SAÍDAS — a coluna nova, e a diferença para a antiga é o método.
       A coluna "saíram" que existia aqui era DEDUZIDA pela identidade
       do estoque (saíram = entraram − variação do saldo) e por isso
       não sabia dizer o que tinha sido executado e o que tinha só
       saído. Esta é MEDIDA, serviço a serviço, e vem partida em dois.

       Mesmo filtro de unidade, família e cobertura das entradas: sem
       isso a barra contaria família que não tem linha com que
       conversar. */
    if(execucaoSerie?.length){
      const sai={};
      execucaoSerie.forEach(r=>{
        if(unidadeFilter!==null && r.unidade!==unidadeFilter) return;
        if(familyFilter.size>0 && !familyFilter.has(r.familia)) return;
        if(!allFamilies.includes(r.familia)) return;
        const d=String(r.dia).slice(0,10);
        if(!sai[d]) sai[d]={ex:0,ne:0};
        sai[d].ex+=r.executados||0;
        sai[d].ne+=r.nao_executados||0;
      });
      data=data.map(d=>sai[d.dia]
        ?{...d,executados:sai[d.dia].ex,nao_executados:sai[d.dia].ne}
        :{...d,executados:null,nao_executados:null});
    }

    if(dateFrom) data = data.filter(d => d.dia >= dateFrom);
    if(dateTo) data = data.filter(d => d.dia <= dateTo);
    return data.map(d=>({...d,label:fmtDiaShort(d.dia)}));
  },[historico,entradaSerie,execucaoSerie,movimentoSerie,producaoSerie,allFamilies,unidadeFilter,familyFilter,dateFrom,dateTo]);

  const handleChartClick = useCallback((e)=>{
    if(Date.now()-cliqueCinza.current<400) return;   // o clique foi na faixa cinza
    if(!e?.activePayload?.length) return;
    const clicked = e.activePayload[0].payload;
    const idx = chartData.findIndex(d=>d.dia===clicked.dia);
    const prevDia = idx > 0 ? chartData[idx-1].dia : null;
    setDiffModal({dia:clicked.dia, prevDia});
  },[chartData]);

  if(!historico?.length) return null;

  const primeiro = chartData[0];
  const ultimo = chartData[chartData.length-1];
  const varTotal = primeiro&&ultimo ? ultimo.total-primeiro.total : 0;
  const varFora = primeiro&&ultimo ? ultimo.fora_prazo-primeiro.fora_prazo : 0;
  // Só desenha as colunas se a série de entradas chegou. Sem a view no
  // banco o gráfico volta a ser o que era, em vez de mostrar barras
  // vazias ao longo de todo o período.
  const temMovimento = chartData.some(d=>d.entraram!=null);
  const somaEnt = chartData.reduce((a,d)=>a+(d.entraram||0),0);
  const temSaida = chartData.some(d=>d.executados!=null||d.nao_executados!=null);
  const somaExec = chartData.reduce((a,d)=>a+(d.executados||0),0);
  const somaNE   = chartData.reduce((a,d)=>a+(d.nao_executados||0),0);
  const temOutro = chartData.some(d=>d.outro_motivo!=null);
  const somaOU   = chartData.reduce((a,d)=>a+(d.outro_motivo||0),0);
  const temSumiu = chartData.some(d=>d.sumiram!=null);
  const somaSU   = chartData.reduce((a,d)=>a+(d.sumiram||0),0);

  return <div style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,marginBottom:16,overflow:"hidden"}}>
    <div onClick={()=>setShowChart(!showChart)} style={{padding:"14px 18px",display:"flex",alignItems:"center",justifyContent:"space-between",cursor:"pointer",borderBottom:showChart?`1px solid ${C.border}`:"none"}}
      onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
      <div style={{display:"flex",alignItems:"center",gap:10}}>
        <span style={{fontSize:10,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:showChart?"rotate(90deg)":"rotate(0deg)"}}>▶</span>
        <span style={{fontSize:13,fontWeight:700,color:C.text}}>Evolução da Carteira</span>
        <span style={{fontSize:11,color:C.textDim}}>({chartData.length} dias)</span>
      </div>
      {chartData.length>=2&&<div style={{display:"flex",gap:12,fontSize:12,alignItems:"baseline",flexWrap:"wrap"}}>
        {temMovimento&&<span style={{fontSize:11,color:C.textDim}}>
          <b style={{color:C.accent}}>{somaEnt}</b> entraram
        </span>}
        {temSaida&&<span style={{fontSize:11,color:C.textDim}}>
          <b style={{color:C.green}}>{somaExec}</b> executados · <b style={{color:C.amber}}>{somaNE}</b> não
          {temOutro&&somaOU>0&&<> · <b style={{color:C.textMuted}}>{somaOU}</b> outro motivo</>}
          {temSumiu&&somaSU>0&&<> · <b style={{color:C.textMuted}}>{somaSU}</b> sumiram</>}
        </span>}
        <span style={{color:varTotal>0?C.red:varTotal<0?C.green:C.textDim,fontWeight:600}}>{varTotal>0?"+":""}{varTotal} OS</span>
        <span style={{color:varFora>0?C.red:varFora<0?C.green:C.textDim,fontWeight:600}}>{varFora>0?"+":""}{varFora} fora</span>
      </div>}
    </div>

    {showChart&&<div style={{padding:"12px 16px 8px"}}>
      {/* O GRÁFICO ESTÁ NO DESENHO ANTIGO — e diz. As barras da reserva
          contam só o que saiu ENTRE DUAS FOTOS: quem entrou e foi
          baixado no mesmo dia não aparece, e o número fica abaixo do
          relatório do período e do painel das equipes. Sem esta faixa
          os dois números ficavam lado a lado sem nada dizendo que
          medem coisas diferentes. (Bryan, 11/12/2026) */}
      {serieFalha&&<div data-serie-falha={serieFalha.tipo} style={{display:"flex",alignItems:"flex-start",gap:10,flexWrap:"wrap",marginBottom:12,padding:"9px 12px",borderRadius:8,fontSize:12,lineHeight:1.5,
          border:`1px solid ${serieFalha.tipo==="ausente"?C.border:A(C.amber,"55")}`,background:serieFalha.tipo==="ausente"?"transparent":A(C.amber,"14"),color:C.text}}>
        <div style={{flex:"1 1 420px"}}>
          <b style={{color:serieFalha.tipo==="ausente"?C.textMuted:C.amber}}>{serieFalha.tipo==="ausente"?"":"⚠ "}As barras deste gráfico estão na contagem antiga.</b>{" "}
          Elas mostram só o que saiu da carteira de um dia para o outro: o serviço que entrou e foi baixado no mesmo dia não aparece,
          e por isso os executados e não executados daqui ficam <b>abaixo</b> do relatório do período e do painel das equipes. Vale o número de lá.{" "}
          <span style={{color:C.textMuted}}>
            {serieFalha.tipo==="demora"?"Motivo: o banco demorou para montar a contagem completa e cortou a leitura. Não há dado perdido."
            :serieFalha.tipo==="ausente"?"Motivo: a contagem completa (v_producao_dia) não está no banco."
            :serieFalha.tipo==="sessao"?"Motivo: a sessão venceu. Saia e entre de novo."
            :serieFalha.tipo==="conexao"?"Motivo: a conexão caiu durante a leitura."
            :serieFalha.tipo==="vazia"?"Motivo: a contagem completa respondeu sem nenhum dia."
            :"Motivo: o banco recusou a leitura ("+(serieFalha.detalhe||"sem detalhe")+")."}
          </span>
        </div>
        {aoReler&&serieFalha.tipo!=="ausente"&&<button data-serie-reler onClick={e=>{e.stopPropagation();aoReler();}} style={{padding:"5px 12px",borderRadius:6,fontSize:11,fontWeight:700,cursor:"pointer",border:`1px solid ${A(C.amber,"77")}`,background:"transparent",color:C.amber,whiteSpace:"nowrap"}}>Tentar de novo</button>}
      </div>}
      <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:14,flexWrap:"wrap"}}>
        <div style={{display:"flex",alignItems:"center",gap:6}}>
          <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>De:</span>
          <input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} style={dateInputStyle}/>
          <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>Até:</span>
          <input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} style={dateInputStyle}/>
          {(dateFrom||dateTo)&&<button onClick={()=>{setDateFrom("");setDateTo("");}} style={{padding:"4px 8px",borderRadius:6,fontSize:10,fontWeight:600,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",color:C.textDim}}>Limpar</button>}
        </div>
        <div style={{width:1,height:20,background:C.border}}/>
        <div style={{display:"flex",alignItems:"center",gap:6}}>
          <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>Família:</span>
          <FamilyDropdown allFamilies={allFamilies} selected={familyFilter} onChange={setFamilyFilter}/>
        </div>
      </div>

      {chartData.length>0 ? <>
        {/* Três linhas = saldo da carteira (eixo da esquerda).
            Uma coluna = entradas do dia (eixo da direita).
            Dois eixos porque as escalas não se parecem: o saldo anda
            na casa dos 700-1000 e a entrada diária entre 58 e 362.
            Num eixo só a coluna viraria um fio rente ao chão.
            A coluna vem antes das linhas no JSX para ficar ATRÁS
            delas — o saldo é a informação principal.

            O No Prazo é LINHA e não área: com a coluna atrás, dois
            gradientes empilhados sujavam a barra. Só a Carteira tem
            preenchimento.

            NÃO ESCREVA EXPLICAÇÃO NO RODAPÉ. Tinha ali um texto sobre
            o eixo da direita e a dica de clicar no ponto. Saíram os
            dois, a pedido. Ficou só a legenda, que é chave de leitura e
            não texto, e o botão, que é controle. A explicação mora
            neste comentário. */}
        <ResponsiveContainer width="100%" height={300}>
          <ComposedChart data={chartData} margin={{top:5,right:6,left:0,bottom:5}} onClick={handleChartClick} style={{cursor:"pointer"}}>
            <defs>
              <linearGradient id="gradTotal" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor={C.accent} stopOpacity={0.14}/><stop offset="95%" stopColor={C.accent} stopOpacity={0}/></linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={C.border} vertical={false}/>
            <XAxis dataKey="label" tick={{fill:C.textDim,fontSize:11}} tickLine={false} axisLine={{stroke:C.border}}/>
            <YAxis yAxisId="saldo" tick={{fill:C.textDim,fontSize:11}} tickLine={false} axisLine={false} width={45}/>
            <YAxis yAxisId="mov" orientation="right" tick={{fill:C.textDim,fontSize:11}} tickLine={false} axisLine={false} width={40}/>
            <Tooltip content={<CustomTooltip/>}/>
            {/* Entraram e Saíram, lado a lado no eixo da direita. As
                duas saídas dividem o mesmo stackId: é uma barra só,
                partida em duas cores — foi o pedido, e é a leitura
                certa, porque o que importa primeiro é quanto saiu da
                carteira; a divisão entre executado e não executado é
                a segunda pergunta, não a primeira.

                O executado vem embaixo do empilhamento de propósito:
                fica encostado no eixo, com a mesma base todo dia, e é
                a parte que se compara de um dia para o outro. */}
            {temMovimento&&<RBar yAxisId="mov" dataKey="entraram" name="Entraram" fill={C.accent} fillOpacity={0.5} radius={[2,2,0,0]} maxBarSize={14}/>}
            {temSaida&&<RBar yAxisId="mov" stackId="saiu" dataKey="executados" name="Executados" fill={C.green} fillOpacity={0.55} maxBarSize={14}/>}
            {temSaida&&<RBar yAxisId="mov" stackId="saiu" dataKey="nao_executados" name="Não executados" fill={C.amber} fillOpacity={0.55} radius={temOutro?undefined:[2,2,0,0]} maxBarSize={14}/>}
            {/* Terceira faixa: saiu da carteira SEM baixa — cancelada
                ou mudança de status. Cinza porque não é produção nem
                falha de produção; é a OS deixando de existir. Só
                aparece quando a série de movimento está ligada, que é
                a única que sabe distinguir isso. */}
            {temOutro&&<RBar yAxisId="mov" stackId="saiu" dataKey="outro_motivo" name="Outro motivo" fill={C.textDim} fillOpacity={0.55} radius={[2,2,0,0]} maxBarSize={14}/>}
            {/* SUMIRAM — saiu da carteira sem baixa nenhuma. É a única
                barra sem data própria (vale o dia em que deixou de
                estar na foto), e por isso é a única clicável: abre a
                lista das OS, para dar para conferir uma a uma no
                GEOCALL. Um número que ninguém consegue checar não
                merece estar num gráfico. */}
            {temSumiu&&<RBar yAxisId="mov" stackId="saiu" dataKey="sumiram" name="Sumiram" fill={C.textDim} fillOpacity={0.55} radius={[2,2,0,0]} maxBarSize={14}
              cursor="pointer"
              onClick={(p)=>{const dia=p?.payload?.dia; if(!dia||!p?.payload?.sumiram) return;
                             cliqueCinza.current=Date.now(); setSumiuModal({dia});}}/>}
            <Area yAxisId="saldo" type="monotone" dataKey="total" name="Carteira" stroke={C.accent} fill="url(#gradTotal)" strokeWidth={2.4} dot={false} activeDot={{r:6,stroke:C.accent,strokeWidth:2,fill:C.card}}/>
            <RLine yAxisId="saldo" type="monotone" dataKey="no_prazo" name="No Prazo" stroke={C.green} strokeWidth={2} dot={false} activeDot={{r:5,stroke:C.green,strokeWidth:2,fill:C.card}}/>
            <RLine yAxisId="saldo" type="monotone" dataKey="fora_prazo" name="Fora do Prazo" stroke={C.red} strokeWidth={2} dot={false} activeDot={{r:5,stroke:C.red,strokeWidth:2,fill:C.card}}/>
          </ComposedChart>
        </ResponsiveContainer>
        <div style={{display:"flex",justifyContent:"center",gap:18,padding:"4px 0 2px",flexWrap:"wrap"}}>
          {[{label:"Carteira",color:C.accent,barra:false},{label:"No Prazo",color:C.green,barra:false},{label:"Fora do Prazo",color:C.red,barra:false},
            ...(temMovimento?[{label:"Entraram",color:C.accent,barra:true}]:[]),
            ...(temSaida?[{label:"Executados",color:C.green,barra:true},{label:"Não executados",color:C.amber,barra:true}]:[]),
            ...(temOutro?[{label:"Outro motivo",color:C.textDim,barra:true}]:[]),
            ...(temSumiu?[{label:"Sumiram",color:C.textDim,barra:true}]:[])].map(l=>
            <div key={l.label} style={{display:"flex",alignItems:"center",gap:6,fontSize:11,color:C.textMuted}}>
              <span style={{width:l.barra?8:10,height:l.barra?9:3,borderRadius:2,background:l.color,opacity:l.barra?0.5:1}}/>{l.label}
            </div>
          )}
        </div>
        <div style={{display:"flex",justifyContent:"center",gap:12,padding:"6px 0 4px"}}>
          {/* Na regional não: a lista sai da `pendente_diario_os`, que é
              a foto do POLO, e mostraria OS de outro lugar. */}
          {chartData.length>=2&&!semSaidas&&<button onClick={()=>{
            const dA=chartData[0].dia, dB=chartData[chartData.length-1].dia;
            setExitModal({diaA:dA,diaB:dB});
          }} style={{fontSize:11,color:C.green,fontWeight:600,cursor:"pointer",padding:"3px 12px",borderRadius:6,border:`1px solid ${C.greenBorder}`,background:C.greenBg}}>
            OS que saíram do pendente
          </button>}
        </div>
      </> : <div style={{padding:"40px 20px",textAlign:"center",color:C.textDim,fontSize:13}}>Sem dados para o período selecionado</div>}
    </div>}

    {diffModal&&<DiffModal historico={historico} dia={diffModal.dia} prevDia={diffModal.prevDia} activeUnit={activeUnit} familyFilter={familyFilter}
      abrirPlanilhaEntradas={abrirPlanilhaEntradas} onClose={()=>setDiffModal(null)}/>}
    {exitModal&&<OSExitModal diaA={exitModal.diaA} diaB={exitModal.diaB} activeUnit={activeUnit} familyFilter={familyFilter} onClose={()=>setExitModal(null)}/>}
    {sumiuModal&&<SumiramModal dia={sumiuModal.dia} sess={sess} activeUnit={activeUnit} familyFilter={familyFilter} onClose={()=>setSumiuModal(null)}/>}
  </div>;
}
/* ── Family Row ── */
/* A lista do que foi solicitado no dia.
   Não dá para reaproveitar o OSModal: ele trabalha com as linhas do
   pendente, e boa parte destas já saiu da carteira. Os campos vêm da
   os_entrada, que guarda endereço por isso mesmo. */
/* PLANILHA DE ENTRADAS — o intervalo, a família e o Excel.

   Nasceu em 26/11/2026, quando o Bryan foi questionado se o número de
   entradas do dia é verdadeiro. A tela mostra o total; isto mostra
   QUAIS, serviço por serviço, para conferir no GEOCALL.

   O `filtrar` vem de fora de propósito: é a MESMA função que a coluna
   Entradas usa para contar (unidade, famílias visíveis, TSS
   excluídas). Filtrar por conta própria aqui faria a planilha, um dia,
   mostrar um número diferente do da tela — e ela existe justamente
   para defender aquele número. */
function PlanilhaEntradasModal({iniInicial,fimInicial,entradaMin,filtrar,unidadeLabel,usuario,onClose}){
  const hoje=diaISO(new Date());
  const [ini,setIni]=useState(iniInicial||hoje);
  const [fim,setFim]=useState(fimInicial||iniInicial||hoje);
  const [familia,setFamilia]=useState("TODAS");
  const [brutas,setBrutas]=useState(null);     // null = buscando
  const [erro,setErro]=useState(null);
  const [baixando,setBaixando]=useState(false);

  useEffect(()=>{
    if(!ini||!fim||ini>fim){setBrutas([]);return;}
    let vivo=true; setBrutas(null); setErro(null);
    (async()=>{
      try{
        const l=await fetchEntradasDoPeriodo(ini,fim);
        if(!vivo)return;
        if(l===null){setBrutas([]);setErro("Não consegui ler a tabela de entradas.");return;}
        setBrutas(l);
      }catch(e){ if(vivo){setBrutas([]);setErro(e.message);} }
    })();
    return()=>{vivo=false;};
  },[ini,fim]);

  // O mesmo filtro da tela primeiro; só depois o da família escolhida.
  const naUnidade=useMemo(()=>(brutas||[]).filter(e=>filtrar(e)),[brutas,filtrar]);
  const familias=useMemo(()=>[...new Set(naUnidade.map(e=>String(e.familia||"").trim()).filter(Boolean))].sort(),[naUnidade]);
  const linhas=useMemo(()=>familia==="TODAS"?naUnidade
    :naUnidade.filter(e=>String(e.familia||"").trim()===familia),[naUnidade,familia]);
  const aprox=linhas.filter(e=>String(e.origem||"").trim()==="foto").length;

  // Resumo por dia, que é o número que costuma ser questionado.
  const porDia=useMemo(()=>{
    const m=new Map();
    for(const e of linhas){const d=e.data_insercao||"";m.set(d,(m.get(d)||0)+1);}
    return [...m.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
  },[linhas]);

  const baixar=async()=>{
    if(baixando||!linhas.length)return;
    setBaixando(true); setErro(null);
    try{
      const {gerarPlanilhaEntradas}=await import("./relatorioEntradas.js");
      const blob=await gerarPlanilhaEntradas({linhas,ini,fim,
        familiaLabel:familia==="TODAS"?"Todas as famílias":familia,
        unidadeLabel,usuario});
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=`entradas_${ini}_a_${fim}.xlsx`;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){ setErro("Não consegui montar o Excel: "+String(e?.message||e)); }
    setBaixando(false);
  };

  const campo={fontSize:11.5,fontFamily:FONTE_UI,fontWeight:600,color:C.text,background:C.cardAlt,
    border:`1px solid ${C.border}`,borderRadius:RAIO,padding:"4px 7px",colorScheme:"var(--c-scheme)"};

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:720,maxHeight:"86vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>

      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:12}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:15,fontWeight:700,color:C.text}}>Entradas em planilha</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:3}}>
            Quais serviços foram solicitados no período — para conferir OS por OS no GEOCALL.
          </div>
        </div>
        <span onClick={onClose} style={{cursor:"pointer",fontSize:20,color:C.textDim,lineHeight:1,padding:"0 4px"}}>✕</span>
      </div>

      <div style={{padding:"12px 18px",borderBottom:`1px solid ${C.border}`,background:C.cardAlt,
        display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>De</span>
        <input type="date" value={ini} min={entradaMin||undefined} max={hoje}
          onChange={e=>setIni(e.target.value)} style={campo}/>
        <span style={{fontSize:11,color:C.textDim,fontWeight:600}}>até</span>
        <input type="date" value={fim} min={entradaMin||undefined} max={hoje}
          onChange={e=>setFim(e.target.value)} style={campo}/>
        <select value={familia} onChange={e=>setFamilia(e.target.value)} style={{...campo,maxWidth:260}}>
          <option value="TODAS">Todas as famílias</option>
          {familias.map(f=><option key={f} value={f}>{f}</option>)}
        </select>
      </div>

      <div style={{overflowY:"auto",flex:1,padding:"12px 18px"}}>
        {ini>fim&&<div style={{fontSize:12.5,color:C.amber}}>A data inicial está depois da final.</div>}
        {erro&&<div style={{fontSize:12.5,color:C.red,marginBottom:8}}>{erro}</div>}
        {brutas===null&&<div style={{fontSize:12.5,color:C.textDim}}>Buscando…</div>}
        {brutas!==null&&ini<=fim&&<>
          <div style={{fontSize:13,color:C.text,marginBottom:10}}>
            <b style={{color:C.accent,fontSize:18}}>{linhas.length}</b> serviço{linhas.length===1?"":"s"}
            {aprox>0&&<span style={{color:C.amber}}> · {aprox} com data aproximada</span>}
          </div>
          <table style={{width:"100%",borderCollapse:"collapse"}}>
            <tbody>{porDia.map(([d,q])=>
              <tr key={d}>
                <td style={{padding:"4px 8px",fontSize:12.5,color:C.textDim,borderBottom:`1px solid ${C.border}`}}>{fmtDiaFull(d)}</td>
                <td style={{...numStyle,padding:"4px 8px",fontSize:12.5,fontWeight:700,color:C.accent,textAlign:"right",borderBottom:`1px solid ${C.border}`}}>{q}</td>
              </tr>)}
            </tbody>
          </table>
          {aprox>0&&<div style={{fontSize:11.5,color:C.amber,marginTop:10,lineHeight:1.5}}>
            {aprox} linha{aprox===1?"":"s"} com data <b>aproximada</b>: a Data Inserção do GEOCALL
            não existia e usou-se o primeiro dia em que a OS apareceu na foto diária. A planilha
            diz isso linha a linha, na coluna Origem.
          </div>}
        </>}
      </div>

      <div style={{padding:"12px 18px",borderTop:`1px solid ${C.border}`,display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={baixar} disabled={baixando||!linhas.length}
          style={{padding:"7px 16px",borderRadius:RAIO,fontSize:12.5,fontWeight:700,
            cursor:(baixando||!linhas.length)?"default":"pointer",
            border:`1px solid ${linhas.length?"rgba(59,130,246,0.35)":C.border}`,
            background:linhas.length?C.accentBg:"transparent",
            color:linhas.length?C.accent:C.textDim}}>
          {baixando?"Montando…":"Baixar Excel"}
        </button>
      </div>
    </div>
  </div>;
}

function EntradaModal({titulo,dia,linhas,onClose}){
  const aprox=linhas.filter(l=>l.origem==="foto").length;
  const td={padding:"6px 10px",fontSize:12.5,borderBottom:`1px solid ${C.border}`};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:860,maxHeight:"86vh",display:"flex",flexDirection:"column",overflow:"hidden"}}>
      <div style={{padding:"14px 18px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:12}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={{fontSize:15,fontWeight:700,color:C.text}}>{titulo}</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:3}}>
            Solicitados em {fmtDiaFull(dia)} — {linhas.length} serviço{linhas.length>1?"s":""}
            {aprox>0&&<span style={{color:C.amber}}> · {aprox} com data aproximada</span>}
          </div>
        </div>
        <span onClick={onClose} style={{cursor:"pointer",fontSize:20,color:C.textDim,lineHeight:1,padding:"0 4px"}}>✕</span>
      </div>
      <div style={{overflowY:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <tbody>{linhas.map((l,i)=>
            <tr key={l.numero_os+"§"+l.tss+"§"+i}>
              <td style={{...td,...numStyle,color:C.accent,fontWeight:600,whiteSpace:"nowrap"}}>{l.numero_os}</td>
              <td style={{...td,color:C.text}}>{l.tss}</td>
              <td style={{...td,color:C.textDim,fontSize:11.5}}>
                {[l.endereco,l.bairro].filter(Boolean).join(" — ")||"—"}</td>
              <td style={{...td,whiteSpace:"nowrap",textAlign:"right"}}>
                {l.origem==="foto"&&<span title="A data veio do primeiro dia em que a OS apareceu na foto diária, não da Data Inserção do GEOCALL — é o máximo que se sabe de quem já saiu da carteira antes de começarmos a registrar."
                  style={{fontSize:10.5,fontWeight:700,color:C.amber,background:C.amberBg,border:"1px solid rgba(245,158,11,0.3)",borderRadius:8,padding:"1px 8px",cursor:"help"}}>aproximada</span>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  </div>;
}

function FamilyRow({fam,rows,excludedTSS,onToggleTSS,onToggleAll,idx,diaEntrada,entradaInfo,unidadeLabel}){
  const [expanded,setExpanded]=useState(false);const [modal,setModal]=useState(null);
  const [entradaModal,setEntradaModal]=useState(null);   // {titulo, linhas}
  const [subAberto,setSubAberto]=useState(()=>new Set());
  const activeRows=rows.filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()));
  // Os grupos guardam os MEMBROS, nao so o nome: o filtro de TSS e
  // o modal continuam trabalhando com a TSS crua do GEOCALL, que e
  // o que existe na linha. O agrupamento e so de apresentacao.
  /* A lista de TSS sai do pendente MAIS as TSS que tiveram entrada no
     dia e já não estão abertas.

     Sem a segunda parte, o total da família não fechava com a soma das
     linhas, e a diferença não tinha onde aparecer: a entrada não
     diminui quando a OS é executada (é o ponto da coluna), mas a lista
     de TSS vinha só da carteira de agora. Serviço pedido e executado no
     mesmo dia entrava no total da família e não tinha linha nenhuma.

     Elas entram com prazo e fora zerados, porque é isso que são: não há
     nada aberto para ter prazo. */
  const tssGroups=useMemo(()=>{
    const m={};
    const grupo=nome=>m[nome]||(m[nome]={all:[],prazo:[],fora:[],membros:new Set()});
    rows.forEach(r=>{
      const crua=String(r["TSS"]||"").trim();
      const g=grupo(grupoDaTss(crua));
      g.membros.add(crua);
      g.all.push(r);
      const st=tempo(r["Tempo Residual"]);if(st)g[st].push(r);
    });
    if(entradaInfo){
      const abertas=new Set(rows.map(r=>String(r["TSS"]||"").trim()));
      for(const e of entradaInfo.lista){
        if(String(e.familia||"").trim()!==fam) continue;
        const crua=String(e.tss||"").trim();
        if(!crua||abertas.has(crua)) continue;
        grupo(grupoDaTss(crua)).membros.add(crua);
      }
    }
    return Object.entries(m).sort(([a],[b])=>a.localeCompare(b))
      .map(([name,d])=>({name,...d,membros:[...d.membros]}));
  },[rows,entradaInfo,fam]);
  const prazo=activeRows.filter(r=>tempo(r["Tempo Residual"])==="prazo").length;
  const fora=activeRows.filter(r=>tempo(r["Tempo Residual"])==="fora").length;
  const total=prazo+fora;
  const allNames=tssGroups.flatMap(t=>t.membros);
  const allOff=allNames.every(n=>excludedTSS.has(n));const someOff=allNames.some(n=>excludedTSS.has(n));const filterActive=someOff&&!allOff;
  /* `tipo` pode ser "prazo", "fora" ou "total". O total é dentro MAIS
     fora, e não "tudo": serviço sem prazo nenhum (fora da régua do
     ISAP e sem prazo do GEOCALL) continua de fora, porque é assim que
     o número da linha foi somado — total = prazo + fora, logo acima.
     Contar diferente aqui faria a lista ter mais linhas do que o
     número em que a pessoa clicou. */
  const openModal=(tipo,tssName,membros)=>{let f=activeRows;
    if(membros)f=f.filter(r=>membros.includes(String(r["TSS"]).trim()));
    f=f.filter(r=>{const t=tempo(r["Tempo Residual"]);
                   return tipo==="total" ? (t==="prazo"||t==="fora") : t===tipo;})
       .sort((a,b)=>minutosResiduais(a["Tempo Residual"])-minutosResiduais(b["Tempo Residual"]));
    if(f.length>0)setModal({rows:f,tipo,tssName});};
  const entradas=entradaInfo?.porFam.get(fam)||0;
  // A lista de entradas NÃO sai do pendente: boa parte já foi executada
  // e não está mais lá. Sai da própria os_entrada, que guardou endereço
  // justamente para esta tela continuar legível depois da baixa.
  const abrirEntradas=(titulo,filtroTss)=>{
    if(!entradaInfo) return;
    const l=entradaInfo.lista.filter(e=>String(e.familia||"").trim()===fam
      &&(!filtroTss||filtroTss.includes(String(e.tss||"").trim())));
    if(l.length) setEntradaModal({titulo,linhas:l});
  };
  // Familia com subgrupos abre nos subitens, nao nas 45 TSS.
  // "Outros" recolhe o que nao esta em lista nenhuma — nunca some.
  const sub=SUB_POR_FAMILIA[String(fam||"").trim().toUpperCase()];
  const blocos=useMemo(()=>{
    if(!sub) return null;
    const porSub={};
    for(const g of tssGroups){
      const nome=sub.de[g.name]||"Outros";
      (porSub[nome]||(porSub[nome]=[])).push(g);
    }
    return [...sub.ordem,"Outros"].filter(n=>porSub[n]?.length).map(n=>{
      const gs=porSub[n];
      const membros=gs.flatMap(g=>g.membros);
      const ligados=gs.filter(g=>!g.membros.every(m=>excludedTSS.has(m)));
      return {nome:n,grupos:gs,membros,
        all:gs.reduce((a,g)=>a+g.all.length,0),
        prazo:ligados.reduce((a,g)=>a+g.prazo.length,0),
        fora:ligados.reduce((a,g)=>a+g.fora.length,0)};
    });
  },[sub,tssGroups,excludedTSS]);
  // Some so a familia que nao tem dado nenhum de prazo. Antes a regra
  // era "total===0", e total conta so as TSS marcadas: bastava clicar
  // "Nenhum" e recolher para a familia sumir — sem a linha, nao havia
  // onde clicar "Todos", e como o filtro fica salvo no navegador, ela
  // continuava sumida a cada visita.
  const semDado=rows.every(r=>!tempo(r["Tempo Residual"]));
  if(semDado&&!expanded)return null;
  return <>
    <tr style={{background:idx%2===0?"transparent":C.cardAlt,cursor:"pointer",opacity:allOff&&!expanded?0.5:1}} onClick={()=>setExpanded(!expanded)} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=idx%2===0?"transparent":C.cardAlt)}>
      <td style={{padding:"11px 10px",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}><div style={{display:"flex",alignItems:"center",gap:8}}>
        <span style={{fontSize:10,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:expanded?"rotate(90deg)":"rotate(0deg)"}}>▶</span>
        <span style={{fontSize:13,fontWeight:700}}>{fam}</span>
        {allOff&&<span title="Todas as TSS desta família estão desmarcadas. Abra e clique em Todos para voltar."
          style={{fontSize:10,padding:"1px 7px",borderRadius:8,background:"rgba(148,163,184,0.1)",color:C.textDim,border:`1px solid ${C.border}`,fontWeight:700}}>tudo desmarcado</span>}
        {filterActive&&<span style={{fontSize:10,padding:"1px 7px",borderRadius:8,background:C.amberBg,color:C.amber,border:"1px solid rgba(245,158,11,0.25)",fontWeight:700}}>filtrado</span>}
      </div></td>
      {entradaInfo&&<td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}>
        <Pill value={entradas} color={C.accent} bg={C.accentBg} border="rgba(59,130,246,0.3)"
          clickable={entradas>0} onClick={e=>{e.stopPropagation();abrirEntradas(fam);}}/></td>}
      <td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}><Pill value={prazo} color={C.green} bg={C.greenBg} border={C.greenBorder} clickable={prazo>0} onClick={e=>{e.stopPropagation();if(prazo>0)openModal("prazo");}}/></td>
      <td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}><Pill value={fora} color={C.red} bg={C.redBg} border={C.redBorder} clickable={fora>0} onClick={e=>{e.stopPropagation();if(fora>0)openModal("fora");}}/></td>
      {/* O TOTAL TAMBÉM ABRE. Era texto solto, e com isso a única
          lista que não dava para ver era justamente a da família
          inteira — para mandar a carteira de VAZAMENTO a alguém, era
          preciso abrir dois modais e juntar na mão. Cinza de
          propósito: verde e vermelho são vereditos, este é só a soma.
          *(Bryan, 27/11/2026)* */}
      <td style={{padding:"11px 10px",textAlign:"center",borderBottom:`1px solid ${C.border}`}}>
        <Pill value={total} color={C.textMuted} bg="rgba(148,163,184,0.08)" border={C.border}
          clickable={total>0} onClick={e=>{e.stopPropagation();if(total>0)openModal("total");}}/></td>
      <td style={{padding:"11px 10px",borderBottom:`1px solid ${C.border}`,minWidth:104}}><Bar prazo={prazo} fora={fora} total={total}/></td>
    </tr>
    {expanded&&<tr><td colSpan={entradaInfo?6:5} style={{padding:0,background:"rgba(15,23,42,0.5)",borderBottom:`1px solid ${C.border}`}}>
      <div style={{padding:"10px 16px 14px 40px"}}>
        <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
          <span style={{fontSize:12,color:C.textDim,fontWeight:600,textTransform:"uppercase",letterSpacing:0.5}}>Filtro de TSS</span>
          <button onClick={e=>{e.stopPropagation();onToggleAll(allNames,true);}} style={btnTiny}>Todos</button>
          <button onClick={e=>{e.stopPropagation();onToggleAll(allNames,false);}} style={btnTiny}>Nenhum</button>
        </div>
        {(()=>{
          const linhaTss=t=>{
            const on=!t.membros.every(m=>excludedTSS.has(m));
            const tP=on?t.prazo.length:0,tF=on?t.fora.length:0;
            const tE=on?t.membros.reduce((a,m)=>a+(entradaInfo?.porTss.get(fam+"\u0000"+m)||0),0):0;
            return <div key={t.name} style={{display:"flex",alignItems:"center",gap:10,padding:"5px 6px",borderRadius:RAIO,opacity:on?1:0.45,transition:"opacity 0.15s"}}
              onMouseEnter={e=>(e.currentTarget.style.background="rgba(255,255,255,0.02)")} onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
              <Check checked={on} onChange={()=>onToggleAll(t.membros,!on)}/>
              <span title={t.membros.length>1?"Reúne: "+t.membros.join(" · "):undefined}
                style={{fontSize:13,color:C.text,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                {t.name}{t.membros.length>1&&<span style={{color:C.textDim,fontSize:11,marginLeft:7}}>EXIST + NOVA</span>}
              </span>
              <span style={{fontSize:12,color:C.textDim,marginRight:4,...numStyle}}>{t.all.length}</span>
              {entradaInfo&&<Pill value={tE} color={C.accent} bg={C.accentBg} border="rgba(59,130,246,0.3)" clickable={on&&tE>0} onClick={e=>{e.stopPropagation();if(on&&tE>0)abrirEntradas(fam+" · "+t.name,t.membros);}}/>}
              <Pill value={tP} color={C.green} bg={C.greenBg} border={C.greenBorder} clickable={on&&tP>0} onClick={e=>{e.stopPropagation();if(on&&tP>0)openModal("prazo",t.name,t.membros);}}/>
              <Pill value={tF} color={C.red} bg={C.redBg} border={C.redBorder} clickable={on&&tF>0} onClick={e=>{e.stopPropagation();if(on&&tF>0)openModal("fora",t.name,t.membros);}}/>
            </div>;
          };
          if(!blocos) return tssGroups.map(linhaTss);
          return blocos.map(b=>{
            const aberto=subAberto.has(b.nome);
            const on=!b.membros.every(m=>excludedTSS.has(m));
            return <div key={b.nome} style={{marginBottom:4}}>
              <div onClick={()=>setSubAberto(s=>{const n=new Set(s);n.has(b.nome)?n.delete(b.nome):n.add(b.nome);return n;})}
                style={{display:"flex",alignItems:"center",gap:10,padding:"7px 6px",borderRadius:RAIO,cursor:"pointer",
                  background:aberto?"rgba(255,255,255,0.03)":"transparent",opacity:on?1:0.45}}
                onMouseEnter={e=>{if(!aberto)e.currentTarget.style.background="rgba(255,255,255,0.02)";}}
                onMouseLeave={e=>{if(!aberto)e.currentTarget.style.background="transparent";}}>
                <span style={{fontSize:10,color:C.textDim,width:10,display:"inline-block",transform:aberto?"rotate(90deg)":"none",transition:"transform 0.15s"}}>▶</span>
                <Check checked={on} onChange={()=>onToggleAll(b.membros,!on)}/>
                <span style={{fontSize:13,fontWeight:600,color:C.text,flex:1,minWidth:0}}>
                  {b.nome}<span style={{color:C.textDim,fontWeight:400,fontSize:11,marginLeft:8}}>{b.grupos.length} TSS</span>
                </span>
                <span style={{fontSize:12,color:C.textDim,marginRight:4,...numStyle}}>{b.all}</span>
                <Pill value={on?b.prazo:0} color={C.green} bg={C.greenBg} border={C.greenBorder} clickable={on&&b.prazo>0} onClick={e=>{e.stopPropagation();if(on&&b.prazo>0)openModal("prazo",b.nome,b.membros);}}/>
                <Pill value={on?b.fora:0} color={C.red} bg={C.redBg} border={C.redBorder} clickable={on&&b.fora>0} onClick={e=>{e.stopPropagation();if(on&&b.fora>0)openModal("fora",b.nome,b.membros);}}/>
              </div>
              {aberto&&<div style={{paddingLeft:26,borderLeft:`1px solid ${C.border}`,marginLeft:5}}>
                {b.grupos.map(linhaTss)}
              </div>}
            </div>;
          });
        })()}
      </div>
    </td></tr>}
    {modal&&<OSModal rows={modal.rows} familia={fam} tssName={modal.tssName} tipo={modal.tipo} unidadeLabel={unidadeLabel} onClose={()=>setModal(null)}/>}
    {entradaModal&&<EntradaModal titulo={entradaModal.titulo} dia={diaEntrada} linhas={entradaModal.linhas} onClose={()=>setEntradaModal(null)}/>}
  </>;
}
const btnTiny={padding:"3px 10px",borderRadius:6,fontSize:11,fontWeight:600,border:`1px solid ${C.border}`,background:"transparent",color:C.textDim,cursor:"pointer"};

/* ── Sidebar ── */
/* Os desenhos do menu do visual novo: traço simples, sem emoji. */
const ICONE_ABA={
  pendente:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M12 7v5l3.5 2", carteira:"M4 8h16v11H4z|M9 8V5h6v3|M4 13h16",
  etiquetas:"M3 11.5V4h7.5L21 14.5 14.5 21z|M7.5 8.5h.01", mapa:"M12 21s7-6.3 7-11.2A7 7 0 0 0 5 9.8C5 14.7 12 21 12 21z|M12 12a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z",
  producao:"M5 20V11|M12 20V4|M19 20v-6", itinerario:"M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M18 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z|M6 8v5a5 5 0 0 0 5 5h5",
  idg:"M4 17a8 8 0 1 1 16 0|M12 17l4.5-6", analise:"M4 8h3.5l1.5-2h6l1.5 2H20v11H4z|M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  convias:"M6 21L10 3|M18 21L14 3|M12 5v2|M12 11v2|M12 17v2", cadastro:"M4 11l8-7 8 7v9H4z|M10 20v-6h4v6",
  reincidencias:"M4 12a8 8 0 0 1 14-5.3|M18 3v4h-4|M20 12a8 8 0 0 1-14 5.3|M6 21v-4h4",
  lua:"M20 14.5A8 8 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5z", sol:"M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M12 2v2|M12 20v2|M2 12h2|M20 12h2|M5 5l1.4 1.4|M17.6 17.6L19 19|M5 19l1.4-1.4|M17.6 6.4L19 5",
};
function Icone({d,s=18}){
  return <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>{String(d||"").split("|").map((p,i)=><path key={i} d={p}/>)}</svg>;
}
/* O BOTÃO DE TEMA fica NA LINHA DO TÍTULO, encostado na borda direita
   dos painéis — e não no canto da janela. Terceira posição no mesmo
   dia: nasceu no rodapé da lateral; foi para o canto de cima da
   página ("vejo mais comumente assim"); e, vendo na tela, o Bryan
   pediu "na mesma linha do painel, no limite da direita". Numa tela
   larga o canto da janela fica longe do conteúdo, que é centrado. A
   escolha fica guardada neste navegador (`pt-tema`). */
function BotaoTema({tema,setTema}){
  return <div role="group" aria-label="Tema" style={{position:"absolute",top:2,right:0,zIndex:5,display:"flex",gap:2,padding:3,
    borderRadius:10,background:C.card,border:`1px solid ${C.border}`}}>
    {[["escuro","Escuro","lua"],["claro","Claro","sol"]].map(([k,rot,ic])=>{const on=tema===k;
      return <button key={k} onClick={()=>setTema(k)} aria-pressed={on}
        style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6,height:30,padding:"0 11px",border:0,borderRadius:7,cursor:"pointer",
          fontFamily:"inherit",fontSize:12,fontWeight:600,background:on?C.sideActive:"transparent",color:on?C.accent:C.textMuted}}>
        <Icone d={ICONE_ABA[ic]} s={14}/>{rot}</button>;})}
  </div>;
}
function Sidebar({novo,abas,activeTab,setActiveTab,activeUnit,setActiveUnit,unitCounts,collapsed,setCollapsed,nNotas,onNotas,tagsNotas,onBuscarOS,onBuscarEndereco,onSair,onAdmin,
                  regionais=[],regional=null,setRegional=()=>{},regCounts={}}){
  const [busca,setBusca]=useState("");
  const [avisoBusca,setAvisoBusca]=useState("");
  const [rua,setRua]=useState("");
  const [num,setNum]=useState("");
  const [avisoEnd,setAvisoEnd]=useState("");
  const buscar=()=>{
    const q=busca.replace(/\D/g,"");
    if(!q){setAvisoBusca("Digite o número da OS");return;}
    const aviso=onBuscarOS(q);          // null = achou e abriu o modal
    setAvisoBusca(aviso||"");
  };
  const buscarEnd=()=>setAvisoEnd(onBuscarEndereco(rua,num)||"");
  const sess=React.useContext(SessaoCtx);   /* `React.` porque `useContext` nao esta no import do topo: sem o prefixo isto quebraria em tempo de EXECUCAO, e o build passa limpo. */
  /* A LATERAL GRUDA NA TELA, e isso virou necessário quando o Sair e
     o Admin passaram a morar no rodapé dela: sem isto ela cresce até
     o fim da PÁGINA, e numa página de dez mil pixels os dois botões
     ficam onde ninguém chega. `height:100vh` + `sticky` a prendem na
     janela, e a rolagem passa a ser dela, por dentro.
     O `overflow` virou só `overflowX`: escondendo os dois eixos, o
     rodapé sumia em tela baixa. (04/12/2026) */
  return <div style={{width:collapsed?56:210,minWidth:collapsed?56:210,background:C.sidebar,borderRight:`1px solid ${C.border}`,display:"flex",flexDirection:"column",transition:"width 0.25s ease,min-width 0.25s ease",overflowX:"hidden",overflowY:"auto",flexShrink:0,position:"sticky",top:0,height:"100vh",alignSelf:"flex-start"}}>
    {/* QUEM ESTÁ LOGADO FICA NO TOPO, acima das Unidades: é
        identidade, não ação. As ações — Admin e Sair — continuam no
        rodapé. ("Essa parte do círculo do login deveria ficar lá em
        cima, em cima de unidades, o resto pode ficar embaixo mesmo"
        — Bryan, 04/12/2026) */}
    {sess&&<div style={{padding:novo?(collapsed?"9px 0":"9px 14px"):(collapsed?"14px 0":"14px 14px"),display:"flex",gap:9,
      alignItems:"center",borderBottom:`1px solid ${C.border}`,
      justifyContent:collapsed?"center":"flex-start",minWidth:0}}>
      <Inicial perfil={sess.perfil}/>
      {!collapsed&&<div style={{minWidth:0}}>
        <div style={{fontSize:12,color:C.text,fontWeight:700,whiteSpace:"nowrap",
          overflow:"hidden",textOverflow:"ellipsis"}}>
          {sess.perfil?.nome||sess.perfil?.email}</div>
        {sess.perfil?.nome&&<div style={{fontSize:10,color:C.textDim,whiteSpace:"nowrap",
          overflow:"hidden",textOverflow:"ellipsis",marginTop:1}}>{sess.perfil?.email}</div>}
      </div>}
    </div>}

    <div style={novo
      ? {padding:collapsed?"6px 0 0":"7px 12px 0 18px",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"space-between"}
      : {padding:collapsed?"16px 0":"16px 16px",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"space-between",borderBottom:`1px solid ${C.border}`,minHeight:56}}>
      {!collapsed&&<span style={novo
        ? {fontSize:11,fontWeight:600,color:C.textDim,letterSpacing:"0.04em",textTransform:"uppercase",whiteSpace:"nowrap"}
        : {fontSize:13,fontWeight:800,color:C.accent,letterSpacing:0.5,textTransform:"uppercase",whiteSpace:"nowrap"}}>Unidades</span>}
      <button onClick={()=>setCollapsed(!collapsed)} title={collapsed?"Abrir o menu":"Recolher o menu"} style={{background:"transparent",border:"none",color:C.textDim,cursor:"pointer",fontSize:novo?11:16,padding:4,display:"flex"}}>{collapsed?"▶":"◀"}</button>
    </div>
    <div style={{padding:novo?"2px 0 6px":"8px 0"}}>
      {UNITS.map(u=>{const active=!regional&&activeUnit===u.id;const counts=unitCounts[u.id]||{total:0,prazo:0,fora:0};
        return <div key={u.id} onClick={()=>setActiveUnit(u.id)} style={{padding:novo?(collapsed?"7px 0":"6px 10px"):(collapsed?"12px 0":"10px 16px"),margin:novo?(collapsed?"1px 6px":"1px 8px"):(collapsed?"2px 6px":"2px 8px"),borderRadius:RAIO,cursor:"pointer",background:active?C.sideActive:"transparent",borderLeft:`2px solid ${active?C.accent:"transparent"}`,transition:"all 0.15s",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"flex-start",gap:10}}
          onMouseEnter={e=>{if(!active)e.currentTarget.style.background=C.sideHover;}} onMouseLeave={e=>{if(!active)e.currentTarget.style.background="transparent";}}>
          {collapsed&&<span style={{fontSize:12,fontWeight:600,color:active?C.accent:C.textDim,...numStyle}}>{u.sigla}</span>}
          {/* No visual novo a unidade cabe numa linha só: o nome à
              esquerda e os três números à direita. Eram duas linhas,
              e quatro unidades ocupavam um terço da lateral. */}
          {!collapsed&&<div style={novo?{flex:1,minWidth:0,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8}:{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:novo?600:700,color:active?C.text:C.textMuted,whiteSpace:"nowrap"}}>{u.label}</div>
            <div style={{fontSize:11,color:C.textDim,marginTop:novo?0:2,display:"flex",gap:novo?6:8}}>
              <span style={{color:C.green,...numStyle}}>{counts.prazo}</span><span style={{color:C.red,...numStyle}}>{counts.fora}</span><span style={numStyle}>({counts.total})</span>
            </div>
          </div>}
        </div>;})}
    </div>
    {/* AS REGIONAIS À PARTE (Santo Amaro, 16/12/2026). Ficam num bloco
        PRÓPRIO, embaixo das unidades, com um traço separando: elas não
        entram no Geral, e a lateral tem de dizer isso sem palavra. Só
        aparece para quem tem a caixinha. */}
    {regionais.length>0&&<div data-regionais style={{borderTop:`1px solid ${C.border}`,padding:novo?"2px 0 6px":"6px 0 8px"}}>
      {!collapsed&&<div style={{padding:novo?"6px 18px 2px":"8px 16px 4px",fontSize:novo?11:11,fontWeight:600,color:C.textDim,letterSpacing:"0.04em",textTransform:"uppercase"}}>À parte</div>}
      {regionais.map(r=>{const active=regional===r.id;const counts=regCounts[r.id]||{total:0,prazo:0,fora:0};
        return <div key={r.id} data-regional={r.id} onClick={()=>setRegional(r.id)} title={`${r.label} — carteira à parte, não conta no Geral`}
          style={{padding:novo?(collapsed?"7px 0":"6px 10px"):(collapsed?"12px 0":"10px 16px"),margin:novo?(collapsed?"1px 6px":"1px 8px"):(collapsed?"2px 6px":"2px 8px"),borderRadius:RAIO,cursor:"pointer",
            background:active?C.sideActive:"transparent",borderLeft:`2px solid ${active?C.accent:"transparent"}`,transition:"all 0.15s",display:"flex",alignItems:"center",justifyContent:collapsed?"center":"flex-start",gap:10}}
          onMouseEnter={e=>{if(!active)e.currentTarget.style.background=C.sideHover;}} onMouseLeave={e=>{if(!active)e.currentTarget.style.background="transparent";}}>
          {collapsed&&<span style={{fontSize:12,fontWeight:600,color:active?C.accent:C.textDim,...numStyle}}>{r.sigla}</span>}
          {!collapsed&&<div style={novo?{flex:1,minWidth:0,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8}:{flex:1,minWidth:0}}>
            <div style={{fontSize:13,fontWeight:novo?600:700,color:active?C.text:C.textMuted,whiteSpace:"nowrap"}}>{r.label}</div>
            <div style={{fontSize:11,color:C.textDim,marginTop:novo?0:2,display:"flex",gap:novo?6:8}}>
              <span style={{color:C.green,...numStyle}}>{counts.prazo}</span><span style={{color:C.red,...numStyle}}>{counts.fora}</span><span style={numStyle}>({counts.total})</span>
            </div>
          </div>}
        </div>;})}
    </div>}
    {/* O MENU DO VISUAL NOVO. As abas saem da fileira do topo e vêm
        para cá — eram dez botões numa linha. É a MESMA lista
        (`abasVisiveis`), então quem não vê uma aba no topo também não
        a vê aqui. (10/12/2026)
        FICA ABAIXO DAS UNIDADES, e tudo aqui é apertado de propósito:
        "as unidades devem ficar acima das abas... diminuir para
        tentar caber todo o menu sem ter que scrollar" (Bryan,
        10/12/2026). */}
    {novo&&<nav aria-label="Seções" style={{padding:collapsed?"6px 6px":"6px 8px",display:"flex",flexDirection:"column",gap:1,borderTop:`1px solid ${C.border}`}}>
      {(abas||[]).map(t=>{const on=activeTab===t.id;
        return <button key={t.id} onClick={()=>setActiveTab(t.id)} title={t.label} aria-current={on?"page":undefined}
          style={{display:"flex",alignItems:"center",gap:10,justifyContent:collapsed?"center":"flex-start",width:"100%",
            padding:collapsed?"7px 0":"7px 10px",border:0,borderRadius:8,cursor:"pointer",fontFamily:"inherit",
            fontSize:13.5,fontWeight:on?600:500,textAlign:"left",background:on?C.sideActive:"transparent",color:on?C.accent:C.textMuted}}
          onMouseEnter={e=>{if(!on)e.currentTarget.style.background=C.sideHover;}}
          onMouseLeave={e=>{if(!on)e.currentTarget.style.background="transparent";}}>
          <Icone d={ICONE_ABA[t.id]}/>{!collapsed&&<span>{t.label}</span>}
        </button>;})}
    </nav>}
    {/* Notas tem exatamente a mesma forma de uma unidade — mesmo
        recuo, mesmo canto, mesma faixa na borda, mesmo fundo de
        selecionado. So a cor muda: ambar no lugar do azul, porque
        nao e uma unidade, e uma visao que atravessa todas.
        O traco em cima e do agrupador, nao do item, para o item
        manter o formato dos vizinhos. */}
    <div style={{borderTop:`1px solid ${C.border}`,marginTop:novo?0:6,paddingTop:novo?5:8}}>
      <div onClick={()=>onNotas(null)} title="Todos os serviços com observação"
        style={{padding:novo?(collapsed?"7px 0":"6px 10px"):(collapsed?"12px 0":"10px 16px"),margin:novo?(collapsed?"1px 6px":"1px 8px"):(collapsed?"2px 6px":"2px 8px"),
          borderRadius:RAIO,cursor:"pointer",
          background:nNotas>0?FUNDO_NOTA_ATIVO:"transparent",
          borderLeft:`2px solid ${nNotas>0?COR_NOTA:"transparent"}`,
          transition:"all 0.15s",display:"flex",alignItems:"center",
          justifyContent:collapsed?"center":"flex-start",gap:10,
          ...(nNotas>0?{animation:"gasPulse 2s infinite"}:{})}}
        onMouseEnter={e=>{if(!nNotas)e.currentTarget.style.background=HOVER_NOTA;}}
        onMouseLeave={e=>{if(!nNotas)e.currentTarget.style.background="transparent";}}>
        {collapsed
          ? <span style={{fontSize:12,fontWeight:600,color:nNotas>0?COR_NOTA:C.textDim,...numStyle}}>{nNotas>0?nNotas:"NT"}</span>
          : <div title={novo?`${nNotas} serviço(s) com observação`:undefined}
              style={novo?{flex:1,minWidth:0,display:"flex",alignItems:"baseline",justifyContent:"space-between",gap:8}:{flex:1,minWidth:0}}>
              <div style={{fontSize:13,fontWeight:novo?600:700,color:nNotas>0?C.text:C.textMuted,whiteSpace:"nowrap"}}>Notas</div>
              <div style={{fontSize:11,color:C.textDim,marginTop:novo?0:2,display:"flex",gap:novo?6:8}}>
                <span style={{color:nNotas>0?COR_NOTA:C.textDim,...numStyle}}>{nNotas}</span>
                <span>{novo?"com obs.":"com observação"}</span>
              </div>
            </div>}
      </div>
      {/* As etiquetas ficam subordinadas ao item Notas: recuadas,
          menores e sem faixa na borda. Sao um recorte do mesmo
          conteudo, nao itens de mesmo nivel. */}
      {!collapsed&&tagsNotas?.length>0&&<div style={{padding:"2px 8px 6px 8px",display:"flex",flexDirection:"column",gap:1}}>
        {tagsNotas.map(t=>
          <div key={t.id} onClick={()=>onNotas(t.id)} title={`Ver só as OS com a etiqueta ${t.id}`}
            style={{display:"flex",alignItems:"center",gap:8,padding:"4px 8px 4px 16px",borderRadius:RAIO,
              cursor:"pointer",transition:"background 0.12s"}}
            onMouseEnter={e=>(e.currentTarget.style.background=C.sideHover)}
            onMouseLeave={e=>(e.currentTarget.style.background="transparent")}>
            <span style={{width:6,height:6,borderRadius:"50%",background:t.cor,flexShrink:0}}/>
            <span style={{fontSize:11.5,color:C.textMuted,flex:1,minWidth:0,overflow:"hidden",
              textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.id}</span>
            <span style={{fontSize:11,color:t.cor,...numStyle}}>{t.n}</span>
          </div>)}
      </div>}
    </div>
    {/* Busca de OS: mesmo agrupador com traco em cima. Recolhida, a
        lateral mostra so a lupa — clicar nela abre a lateral com o
        cursor ja no campo. */}
    <div style={{borderTop:`1px solid ${C.border}`,marginTop:6,padding:collapsed?"10px 0":"10px 12px 6px"}}>
      {collapsed
        ? <div onClick={()=>{setCollapsed(false);setTimeout(()=>document.getElementById("busca-os")?.focus(),300);}}
            title="Buscar OS" style={{textAlign:"center",cursor:"pointer",fontSize:14,color:C.textDim,padding:"4px 0"}}>🔍</div>
        : <>
            <div style={{fontSize:10,color:C.textDim,letterSpacing:"0.15em",textTransform:"uppercase",marginBottom:6,paddingLeft:4}}>Buscar OS</div>
            <div style={{display:"flex",gap:4}}>
              <input id="busca-os" value={busca} inputMode="numeric" placeholder="Nº da OS" title="Procura no pendente e nos já executados"
                onChange={e=>{setBusca(e.target.value);if(avisoBusca)setAvisoBusca("");}}
                onKeyDown={e=>{if(e.key==="Enter")buscar();}}
                style={{flex:1,minWidth:0,fontSize:12,padding:"6px 8px",borderRadius:RAIO,border:`1px solid ${C.border}`,
                  background:C.card,color:C.text,outline:"none",...numStyle}}/>
              <button onClick={buscar} title="Buscar"
                style={{fontSize:12,padding:"0 9px",borderRadius:RAIO,border:"1px solid rgba(59,130,246,0.3)",
                  background:C.accentBg,color:C.accent,cursor:"pointer"}}>↵</button>
            </div>
            {avisoBusca&&<div style={{fontSize:11,color:C.amber,marginTop:6,paddingLeft:4,lineHeight:1.35}}>{avisoBusca}</div>}

            {/* Busca por endereço. Os dois campos são independentes: só a
                rua lista a rua inteira, só o número varre todas as ruas
                (útil quando se sabe o número e não o nome da via), e os
                dois juntos vão direto no ponto. */}
            <div style={{fontSize:10,color:C.textDim,letterSpacing:"0.15em",textTransform:"uppercase",margin:"12px 0 6px",paddingLeft:4}}>Buscar endereço</div>
            <input id="busca-rua" value={rua} placeholder="Rua, avenida…" title="Procura no pendente e nos já executados"
              onChange={e=>{setRua(e.target.value);if(avisoEnd)setAvisoEnd("");}}
              onKeyDown={e=>{if(e.key==="Enter")buscarEnd();}}
              style={{width:"100%",boxSizing:"border-box",fontSize:12,padding:"6px 8px",borderRadius:RAIO,
                border:`1px solid ${C.border}`,background:C.card,color:C.text,outline:"none"}}/>
            <div style={{display:"flex",gap:4,marginTop:4}}>
              <input value={num} inputMode="numeric" placeholder="Nº"
                onChange={e=>{setNum(e.target.value);if(avisoEnd)setAvisoEnd("");}}
                onKeyDown={e=>{if(e.key==="Enter")buscarEnd();}}
                style={{flex:1,minWidth:0,fontSize:12,padding:"6px 8px",borderRadius:RAIO,
                  border:`1px solid ${C.border}`,background:C.card,color:C.text,outline:"none",...numStyle}}/>
              <button onClick={buscarEnd} title="Buscar endereço"
                style={{fontSize:12,padding:"0 9px",borderRadius:RAIO,border:"1px solid rgba(59,130,246,0.3)",
                  background:C.accentBg,color:C.accent,cursor:"pointer"}}>↵</button>
            </div>
            {avisoEnd&&<div style={{fontSize:11,color:C.amber,marginTop:6,paddingLeft:4,lineHeight:1.35}}>{avisoEnd}</div>}
            {/* Diz o que as duas buscas alcançam: sem isto, quem
                sempre ouviu "não está no pendente" continuaria indo
                procurar o executado no GEOCALL. */}
            {/* No visual novo a frase sai para caber o menu inteiro
                sem rolar; o aviso de que a busca olha os executados
                fica no título dos dois campos. */}
            {!novo&&<div style={{fontSize:10.5,color:C.textDim,marginTop:8,paddingLeft:4,lineHeight:1.35}}>
              As duas buscas olham o pendente e os já executados.</div>}
          </>}
    </div>
    <div style={{flex:1}}/>

    {/* QUEM ESTÁ LOGADO, E O SAIR. O Sair vivia só dentro da aba
        Produção — quem não tinha aquela aba não tinha como sair, e
        agora que o site inteiro está atrás do login isso virou um
        beco. O lugar certo é aqui, visível de qualquer aba.
        (Bryan, 04/12/2026)
        Com a lateral fechada fica só o ícone, como o resto dela. */}
    {/* O ADMIN NÃO É ABA, e isso é decisão do Bryan: "o painel de
        admin deve surgir de um botão que fica naquele menu lateral,
        não deve ser uma aba como as outras tantas" (04/12/2026). As
        abas são os jeitos de olhar o trabalho; administrar quem entra
        é outra coisa, e misturar as duas faz a barra de abas virar
        gaveta de tudo. */}
    {/* A FOLGA DE BAIXO É MAIOR QUE A DE CIMA, de propósito: a lateral
        tem 100vh, então o rodapé dela encosta na borda da tela, e ali
        embaixo ainda passa a barra do Windows. "admin e sair tão no
        limite lá embaixo, melhor subir um pouquinho só"
        (Bryan, 04/12/2026). */}
    {sess&&<div style={{borderTop:`1px solid ${C.border}`,padding:collapsed?"10px 0 20px":(novo?"9px 12px 18px":"11px 12px 24px"),
      ...(novo&&!collapsed?{display:"flex",gap:8}:{})}}>
      {sess.perfil?.admin&&(collapsed
        ? <div onClick={onAdmin} title="Admin"
            style={{textAlign:"center",cursor:"pointer",fontSize:14,padding:"4px 0 8px"}}>🔑</div>
        : <button onClick={onAdmin} style={{width:"100%",padding:novo?"6px 0":"7px 0",marginBottom:novo?0:10,
            borderRadius:RAIO,fontSize:11.5,fontWeight:700,cursor:"pointer",
            background:C.accentBg,color:C.accent,border:"1px solid rgba(59,130,246,0.35)"}}>
            🔑 Admin
          </button>)}
      {collapsed
        ? <div onClick={onSair} title="Sair"
            style={{textAlign:"center",cursor:"pointer",fontSize:14,color:C.textDim,padding:"4px 0"}}>⎋</div>
        : <button onClick={onSair} style={{width:"100%",padding:"6px 0",borderRadius:RAIO,
            fontSize:11.5,fontWeight:600,cursor:"pointer",background:"transparent",color:C.textDim,
            border:`1px solid ${C.border}`}}>Sair</button>}
    </div>}
  </div>;
}

/* ── O CÍRCULO DE QUEM ESTÁ LOGADO ───────────────────────
   "Fique sempre um círculo com cara de login, com as iniciais do
    login, por exemplo: Bryan (fica B)" (Bryan, 04/12/2026)

   Duas letras quando há sobrenome, uma quando não há; sem nome
   nenhum, a primeira do e-mail — nunca um círculo vazio.

   A COR SAI DO PRÓPRIO NOME, e não é enfeite: com a lateral fechada
   o círculo é a única coisa que diz quem está logado, e numa máquina
   compartilhada a diferença de cor avisa antes de a pessoa ler. A
   mesma pessoa tem sempre a mesma cor porque a conta é do texto, não
   de sorteio. */
function Inicial({perfil,tam=30}){
  const nome=String(perfil?.nome||"").trim();
  const base=nome||String(perfil?.email||"?").trim();
  const partes=nome?nome.split(/\s+/).filter(Boolean):[];
  const letras=(partes.length>1
    ? partes[0][0]+partes[partes.length-1][0]
    : base[0]||"?").toUpperCase();
  let h=0; for(const c of base.toLowerCase()) h=(h*31+c.charCodeAt(0))%360;
  return <div title={perfil?.nome||perfil?.email||""} style={{
    width:tam,height:tam,flexShrink:0,borderRadius:"50%",
    display:"flex",alignItems:"center",justifyContent:"center",
    fontSize:tam*0.4,fontWeight:800,letterSpacing:.2,color:"#fff",
    background:`linear-gradient(145deg, hsl(${h} 62% 52%), hsl(${(h+28)%360} 62% 38%))`,
    boxShadow:`0 3px 10px -4px hsl(${h} 62% 45%)`}}>{letras}</div>;
}

/* ── Dashboard ── */
function Dashboard({rows,excludedTSS,sortBy,onToggleTSS,onToggleAll,onSort,unitLabel,historico,entradaSerie,activeUnit,
                    diaEntrada,setDiaEntrada,entradaInfo,entradaMin,abrirPlanilhaEntradas,semSaidas}){
  const totalEntradas=entradaInfo?.total??0;
  const {familyMap,totalPrazo,totalFora,total}=useMemo(()=>{
    const fm={};let tp=0,tf=0;
    rows.forEach(r=>{const fam=String(r["Família"]||"").trim();if(!fam)return;if(!fm[fam])fm[fam]=[];fm[fam].push(r);
      if(!excludedTSS.has(String(r["TSS"]||"").trim())){const st=tempo(r["Tempo Residual"]);if(st==="prazo")tp++;else if(st==="fora")tf++;}});
    return{familyMap:fm,totalPrazo:tp,totalFora:tf,total:tp+tf};
  },[rows,excludedTSS]);
  const sortedFams=useMemo(()=>{
    return Object.entries(familyMap).map(([name,rs])=>{const active=rs.filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()));const p=active.filter(r=>tempo(r["Tempo Residual"])==="prazo").length,f=active.filter(r=>tempo(r["Tempo Residual"])==="fora").length;
      const ent=entradaInfo?.porFam.get(name)||0;
      return{name,rows:rs,prazo:p,fora:f,entradas:ent,total:p+f,pctFora:(p+f)>0?f/(p+f):0};
    }).sort((a,b)=>{if(sortBy==="fora")return b.fora-a.fora;if(sortBy==="prazo")return b.prazo-a.prazo;if(sortBy==="entradas")return b.entradas-a.entradas;if(sortBy==="name")return a.name.localeCompare(b.name);if(sortBy==="pct")return b.pctFora-a.pctFora;return b.total-a.total;});
  },[familyMap,excludedTSS,sortBy,entradaInfo]);
  return <>
    <div style={{display:"flex",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <SummaryCard label="Total" value={total} color={C.accent} icon="📋"/>
      <SummaryCard label="No prazo" value={totalPrazo} color={C.green} icon="✅"/>
      <SummaryCard label="Fora do prazo" value={totalFora} color={C.red} icon="⚠️"/>
    </div>
    <div style={{background:C.card,borderRadius:RAIO,padding:"12px 18px",marginBottom:16,border:`1px solid ${C.border}`}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:6}}>
        <span style={{fontSize:12,color:C.textDim}}>Distribuição — {unitLabel}</span>
        <span style={{fontSize:12,color:C.red,fontWeight:700}}>{total>0?((totalFora/total)*100).toFixed(1):0}% fora</span>
      </div>
      <Bar prazo={totalPrazo} fora={totalFora} total={total}/>
    </div>
    {historico&&historico.length>0&&<HistoricoChart historico={historico} entradaSerie={entradaSerie} activeUnit={activeUnit}
      abrirPlanilhaEntradas={abrirPlanilhaEntradas} semSaidas={semSaidas}/>}
    <div style={{fontSize:12,color:C.textDim,marginBottom:10,padding:"0 4px",display:"flex",gap:16,flexWrap:"wrap"}}>
      <span>Clique na família para filtrar TSS</span>
      <span>Clique nos números para ver as OS</span>
    </div>
    <div style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,overflow:"hidden"}}>
      <div style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",minWidth:600}}>
          <thead><tr style={{background:C.headerBg}}>
            {/* Sem a tabela os_entrada no banco a coluna não aparece.
                Mostrá-la zerada seria pior do que não ter: zero é uma
                afirmação, e aqui seria uma afirmação falsa. */}
            {[{key:"name",label:"Família"},
              ...(entradaInfo?[{key:"entradas",label:"Entradas"}]:[]),
              {key:"prazo",label:"No Prazo"},{key:"fora",label:"Fora do Prazo"},{key:"total",label:"Total"},{key:"pct",label:"Proporção"}].map(col=>
              <th key={col.key} onClick={()=>onSort(col.key)} style={{padding:"11px 10px",textAlign:col.key==="name"?"left":"center",fontSize:9.5,fontWeight:500,color:sortBy===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:"0.12em",cursor:"pointer",userSelect:"none",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap",
                ...(col.key==="entradas"?{position:"relative"}:{})}}>
                {/* O rótulo fica SOZINHO no fluxo, para o text-align
                    center o deixar no mesmo eixo da pílula da coluna.

                    O campo de data e o total saem do fluxo e vão para a
                    ESQUERDA da coluna (right:100%), caindo na sobra da
                    coluna Família — ela é a mais larga da tabela e tem o
                    texto alinhado à esquerda, então aquele espaço está
                    vazio. As duas tentativas anteriores falharam por
                    disputar espaço DENTRO da coluna: no fluxo o grupo
                    empurrava o rótulo para fora do eixo, e com o total
                    jogado em right:10 ele passava por cima do "NO
                    PRAZO" da coluna seguinte.

                    O stopPropagation é necessário porque o <th> inteiro
                    ordena ao ser clicado. */}
                {col.key==="entradas"&&<span onClick={e=>e.stopPropagation()}
                  style={{position:"absolute",right:"100%",marginRight:6,top:"50%",transform:"translateY(-50%)",
                    display:"inline-flex",alignItems:"center",gap:5}}>
                  <input type="date" value={diaEntrada} min={entradaMin||undefined} max={diaISO(new Date())}
                    /* o min do <input> só marca como inválido; dá para digitar
                       uma data fora da faixa. Quem garante é este clamp. */
                    onChange={e=>{const v=e.target.value,h=diaISO(new Date());
                      setDiaEntrada(!v?h:(v>h?h:(entradaMin&&v<entradaMin?entradaMin:v)));}}
                    title={`Dia em que o serviço foi solicitado (Data Inserção do GEOCALL)${entradaMin?`. Há registro desde ${fmtDiaFull(entradaMin)}`:""}.`}
                    style={{fontSize:10.5,fontFamily:FONTE_UI,letterSpacing:0,textTransform:"none",fontWeight:600,
                      color:C.accent,background:C.accentBg,border:"1px solid rgba(59,130,246,0.35)",
                      borderRadius:RAIO,padding:"1px 3px",cursor:"pointer",colorScheme:"var(--c-scheme)"}}/>
                  <span title={`${totalEntradas} serviços foram solicitados neste dia. Não diminui quando a OS é executada.`
                      +(entradaInfo?.aproximadas?` ${entradaInfo.aproximadas} deles têm data aproximada, vinda da foto diária.`:"")}
                    style={{...numStyle,fontSize:11,fontWeight:700,letterSpacing:0,cursor:"help",
                      color:totalEntradas?C.accent:C.textDim}}>{totalEntradas}</span>
                  {/* Dia de antes de a lista começar a ser anotada: o
                      número aparece, e diz que falta coisa nele. */}
                  {entradaInfo?.incompleto&&<span data-entradas-incompleto
                    title={`Incompleto: a lista de entradas desta carteira começou a ser anotada em ${fmtDiaFull(entradaInfo.inicio)}. Até esse dia só aparecem os serviços que ainda estavam abertos naquele momento — os que entraram e já tinham saído não foram vistos. Do dia seguinte em diante a conta é completa.`}
                    style={{fontSize:9.5,fontWeight:700,letterSpacing:0,textTransform:"none",cursor:"help",
                      color:C.amber,border:`1px solid ${A(C.amber,"66")}`,borderRadius:RAIO,padding:"0 4px"}}>⚠ incompleto</span>}
                  {/* O caminho para a planilha fica COLADO no número que
                      ela defende. Quem duvidar do total está olhando
                      exatamente para aqui. (26/11/2026) */}
                  {abrirPlanilhaEntradas&&<span onClick={()=>abrirPlanilhaEntradas(diaEntrada,diaEntrada)}
                    title="Abrir a planilha de entradas — escolher o período e a família, e baixar em Excel"
                    style={{fontSize:11,cursor:"pointer",color:C.textDim,padding:"0 2px",userSelect:"none"}}>⤓</span>}
                </span>}
                {col.label}{sortBy===col.key?" ↓":""}
              </th>
            )}
          </tr></thead>
          <tbody>{sortedFams.map((f,i)=><FamilyRow key={f.name} fam={f.name} rows={f.rows} excludedTSS={excludedTSS} onToggleTSS={onToggleTSS} onToggleAll={onToggleAll} idx={i} diaEntrada={diaEntrada} entradaInfo={entradaInfo} unidadeLabel={unitLabel}/>)}</tbody>
        </table>
      </div>
    </div>
  </>;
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
const GAS_EXCLUDED_FAMILIES = ["OUTROS SERVIÇOS DE CAVALETE","REPOSIÇÃO","OUTROS SERVIÇOS DE REPOSIÇÃO","HIDRÔMETRO","CAVALETE"];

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
function loadIgnoredGas(){try{const d=localStorage.getItem("gas-ignored-v1");return d?new Set(JSON.parse(d)):new Set();}catch{return new Set();}}
function saveIgnoredGas(s){try{localStorage.setItem("gas-ignored-v1",JSON.stringify([...s]));}catch{}}

function matchGasStreet(endereco){
  const norm = normalizar(endereco);
  for(const street of GAS_STREETS_RAW){
    const ns = normalizar(street);
    if(norm.includes(ns) || ns.includes(norm)) return street;
  }
  return null;
}

function useGasAlerts(rows){
  const [ignored,setIgnored]=useState(()=>loadIgnoredGas());
  const alerts = useMemo(()=>{
    if(!rows) return [];
    const result = [];
    const seen = new Set();
    rows.forEach(r=>{
      const numOS = String(r["Número OS"]||"").trim();
      if(!numOS || ignored.has(numOS) || seen.has(numOS)) return;
      const familia = String(r["Família"]||"").trim();
      const tss = String(r["TSS"]||"").trim();
      // Aplicar mesmos filtros do dashboard
      if(!familiaTssVisivel(familia,tss)) return;
      if(GAS_EXCLUDED_FAMILIES.includes(familia)) return;
      const atc = Number(r["ATC"]);
      if(!VALID_ATCS.includes(atc)) return;
      const endereco = String(r["Endereço"]||"").trim();
      const matched = matchGasStreet(endereco);
      if(matched){
        seen.add(numOS);
        const numero = String(r["Número"]||"").trim();
        const comp = String(r["Complemento"]||"").trim();
        const fullAddr = endereco + (numero?", "+numero:"") + (comp?" - "+comp:"");
        result.push({
          numOS, endereco, numero, fullAddr, matched,
          familia,
          tss: String(r["TSS"]||"").trim(),
          bairro: String(r["Bairro"]||"").trim(),
          searchAddr: endereco + (numero?" "+numero:""),
        });
      }
    });
    return result;
  },[rows,ignored]);

  const doIgnore = (numOS)=>{
    const n = new Set(ignored);
    n.add(numOS);
    setIgnored(n);
    saveIgnoredGas(n);
  };

  return { alerts, ignored, doIgnore };
}

function openComgas(addr){
  const w = window.open("https://onetouch.comgas.com.br","_blank");
  // Tenta preencher o campo de busca após o site carregar
  const tryFill = () => {
    try {
      const input = w.document.querySelector('#query');
      if(input){
        input.value = addr;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
        input.focus();
      } else {
        setTimeout(tryFill, 500);
      }
    } catch(e) {
      // Cross-origin: copia pro clipboard como fallback
      navigator.clipboard.writeText(addr).catch(()=>{});
    }
  };
  setTimeout(tryFill, 2000);
}

/* ── PROJEÇÃO ─────────────────────────────────────────────
   "Um botão que só eu, walber e yuri vemos, que colocamos uma data e
    hora; essa data e hora compara com todos os serviços na carteira
    atual e diz quais estarão vencidos na data e hora escolhidos."
                                              (Bryan, 12/12/2026)

   A conta é a do `src/projecao.js`, com a MESMA régua da carteira.
   Recebe as linhas que a Pendente está mostrando (unidade da lateral,
   famílias da carteira, serviços desmarcados fora) — então "fora do
   prazo agora" daqui é o número da capa.

   Duas coisas a janela diz, porque são o limite da conta:
   · ela supõe que nada será executado até lá, e não sabe o que ainda
     vai entrar;
   · serviço fora da régua do contrato (o "G" da tabela) só tem o
     residual do GEOCALL — a hora dele é aproximada. */
function ProjecaoModal({rows,updatedAt,unidadeLabel,filtrado,onClose}){
  const agora=useMemo(()=>Date.now(),[]);
  /* DATA E HORA EM DOIS CAMPOS, e nenhuma hora pré-escolhida.
     (Bryan, 12/12/2026: "deve ser possível selecionar a hora e o
     minuto, não precisa pré estabelecer a hora como 07:00".) A
     primeira versão era um campo só, abrindo em "amanhã 07:00", com
     atalhos de hora fixa — a hora parecia decidida pela tela. Agora
     abre em amanhã NESTA MESMA hora e minuto, e os atalhos só somam
     tempo a partir de agora. */
  const partes=ms=>{const c=paraCampo(ms);return {dia:c.slice(0,10),hora:c.slice(11,16)};};
  const [dia,setDia]=useState(()=>partes(agora+86400000).dia);
  const [hora,setHora]=useState(()=>partes(agora+86400000).hora);
  const irPara=ms=>{const x=partes(ms);setDia(x.dia);setHora(x.hora);};
  /* VÁRIAS FAMÍLIAS DE UMA VEZ ("também deve ser possível selecionar
     mais de uma família"). Conjunto vazio = todas. Os quatro números
     de cima acompanham a escolha: número de todas as famílias em cima
     de uma lista de duas seria conta que não fecha. */
  const [fams,setFams]=useState(()=>new Set());
  const trocaFam=n=>setFams(a=>{const b=new Set(a);b.has(n)?b.delete(n):b.add(n);return b;});
  const alvo=useMemo(()=>{if(!dia||!hora)return null;const t=new Date(dia+"T"+hora).getTime();return Number.isFinite(t)?t:null;},[dia,hora]);
  const noPassado=alvo!==null&&alvo<=agora;

  useEffect(()=>{const esc=e=>{if(e.key==="Escape")onClose();};
    window.addEventListener("keydown",esc);return()=>window.removeEventListener("keydown",esc);},[onClose]);

  const p=useMemo(()=>{
    const gravada=Date.parse(updatedAt||"");
    return projetar(rows,alvo===null||noPassado?agora:alvo,
      {regua:REGUA_ISAP,norm,dataBR,gravadaMs:Number.isFinite(gravada)?gravada:agora});
  },[rows,alvo,noPassado,agora,updatedAt]);

  const famDe=r=>String(r["Família"]||"—").trim();
  const porFamilia=useMemo(()=>{
    const m=new Map();
    const g=n=>m.get(n)||(m.set(n,{nome:n,vencem:0,ja:0}),m.get(n));
    p.vencem.forEach(x=>g(famDe(x.r)).vencem++);
    p.jaFora.forEach(x=>g(famDe(x.r)).ja++);
    return [...m.values()].sort((a,b)=>(b.vencem+b.ja)-(a.vencem+a.ja)||a.nome.localeCompare(b.nome));
  },[p]);

  /* SÓ EXISTE UMA LISTA: todos os que estarão fora na data — os que já
     estão e os que vencem até lá, juntos, do que virou primeiro para o
     que vira por último. (Bryan, 12/12/2026: "sempre deve estar
     selecionada a opção 'Todos os que estarão fora', as outras duas
     opções podem ser excluídas".) Havia três abas, abrindo em "vencem
     até lá"; a coluna Situação é o que separa os dois grupos agora. */
  const sel=useMemo(()=>{
    const dentro=r=>!fams.size||fams.has(famDe(r));
    const vencem=p.vencem.filter(x=>dentro(x.r)), ja=p.jaFora.filter(x=>dentro(x.r));
    return {vencem,ja,seguem:p.seguemRows.filter(dentro).length,
      aproximados:vencem.filter(x=>x.regua!=="IDG").length,
      lista:[...ja,...vencem].sort((a,b)=>a.viraMs-b.viraMs)};
  },[p,fams]);
  const lista=sel.lista;

  const unidadeDe=r=>UNITS.find(u=>u.atc===Number(r["ATC"]))?.label||String(r["ATC"]||"");
  const enderecoDe=r=>`${String(r["Endereço"]||"").trim()}, ${r["Número"]??""}${r["Complemento"]?" - "+String(r["Complemento"]).trim():""}`;
  const quandoTxt=alvo!==null?dataHoraBR(alvo):"";
  const jaFora=x=>tempo(x.r["Tempo Residual"])==="fora";

  const baixar=async()=>{
    if(!lista.length) return;
    const XLSX=await lerXLSX();
    const linhas=lista.map(x=>({
      "Vence em":dataHoraBR(x.viraMs),
      "Situação":jaFora(x)?"já fora do prazo":"vence até "+quandoTxt,
      "OS":x.r["Número OS"],"Serviço":x.r["TSS"],"Família":x.r["Família"],
      "Endereço":enderecoDe(x.r),"Bairro":x.r["Bairro"],"Município":x.r["Município"],"Unidade":unidadeDe(x.r),"Setor":x.r["SF"],
      "Prazo de":x.regua==="IDG"?"contrato":"GEOCALL (hora aproximada)",
      "Falta agora":x.r["Tempo Residual"]}));
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(linhas),"Projeção");
    XLSX.writeFile(wb,`projecao_${dia}_${hora.replace(":","h")}.xlsx`);
  };

  const atalho=(rotulo,ms)=><button key={rotulo} data-atalho onClick={()=>irPara(ms)}
    title={"Põe a data e a hora em "+dataHoraBR(ms)}
    style={{fontSize:11.5,fontWeight:600,cursor:"pointer",padding:"4px 10px",borderRadius:6,
      border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted}}>{rotulo}</button>;
  const cartao=(rotulo,n,cor,sub,attr)=><div {...{[attr]:n}} style={{flex:"1 1 150px",padding:"10px 14px",borderRadius:10,border:`1px solid ${C.border}`,background:C.cardAlt}}>
    <div style={{fontSize:11,color:C.textDim,fontWeight:600}}>{rotulo}</div>
    <div style={{...numStyle,fontSize:26,fontWeight:700,color:cor,lineHeight:1.2}}>{n}</div>
    <div style={{fontSize:10.5,color:C.textDim}}>{sub}</div></div>;
  const chip=on=>({fontSize:11.5,fontWeight:on?700:600,cursor:"pointer",padding:"4px 10px",borderRadius:6,
    border:`1px solid ${on?A(C.accent,"77"):C.border}`,background:on?C.accentBg:"transparent",color:on?C.accent:C.text});
  const campoStyle={fontSize:14,fontFamily:FONTE_NUM,fontWeight:700,color:C.amber,background:C.amberBg,border:`1px solid ${A(C.amber,"66")}`,borderRadius:8,padding:"6px 10px",colorScheme:"var(--c-scheme)"};
  const td={padding:"7px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12};
  const th={padding:"6px 10px",fontSize:11,fontWeight:600,color:C.textDim,textAlign:"left",borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div data-projecao onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${A(C.amber,"44")}`,width:"100%",maxWidth:1220,maxHeight:"90vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease",fontFamily:FONTE_UI,color:C.text}}>
      <div style={{padding:"14px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexShrink:0}}>
        <div>
          <div style={{fontSize:16,fontWeight:700}}>Projeção de vencidos <span style={{fontSize:12,fontWeight:600,color:C.accent,marginLeft:6}}>{unidadeLabel}</span></div>
          <div style={{fontSize:12,color:C.textDim,marginTop:2}}>O que estará fora do prazo na data e hora escolhidas, se nada for executado até lá. O que entrar depois de agora não aparece aqui.</div>
        </div>
        <button onClick={onClose} style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>✕ Fechar</button>
      </div>

      <div style={{padding:"12px 20px",display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",borderBottom:`1px solid ${C.border}`,flexShrink:0}}>
        <label style={{display:"flex",alignItems:"center",gap:8,fontSize:13,fontWeight:600}}>Vencidos no dia
          <input data-projecao-dia type="date" value={dia} min={partes(agora).dia} onChange={e=>setDia(e.target.value)} style={campoStyle}/>
        </label>
        <label style={{display:"flex",alignItems:"center",gap:8,fontSize:13,fontWeight:600}}>às
          <input data-projecao-hora type="time" step="60" value={hora} onChange={e=>setHora(e.target.value)} style={campoStyle}/>
        </label>
        <span style={{fontSize:11,color:C.textDim,marginLeft:4}}>ou, a partir de agora:</span>
        {atalho("+12 h",agora+12*3600000)}{atalho("+24 h",agora+24*3600000)}{atalho("+48 h",agora+48*3600000)}{atalho("+7 dias",agora+7*86400000)}
        <button data-projecao-planilha onClick={baixar} disabled={!lista.length} style={{marginLeft:"auto",fontSize:12,fontWeight:700,cursor:lista.length?"pointer":"default",opacity:lista.length?1:.45,padding:"6px 14px",borderRadius:8,border:`1px solid ${A(C.green,"66")}`,background:"transparent",color:C.green,whiteSpace:"nowrap"}}>⤓ Planilha ({lista.length})</button>
      </div>

      <div style={{overflowY:"auto",padding:"14px 20px"}}>
        {alvo===null&&<div data-projecao-aviso style={{fontSize:13,color:C.amber,marginBottom:12}}>Escolha a data e a hora — abaixo está a carteira como está neste momento.</div>}
        {noPassado&&<div data-projecao-aviso style={{fontSize:13,color:C.amber,marginBottom:12}}>Essa data e hora já passaram. Escolha uma à frente de agora — abaixo está a carteira como está neste momento.</div>}
        <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:10}}>
          {cartao(noPassado||alvo===null?"Fora do prazo":"Fora do prazo em "+quandoTxt,sel.ja.length+sel.vencem.length,C.red,"é a lista abaixo","data-n-total")}
          {cartao("Já estão fora agora",sel.ja.length,C.red,"o mesmo número da tela","data-n-ja")}
          {cartao("Vencem até lá",sel.vencem.length,C.amber,"hoje estão dentro do prazo","data-n-vencem")}
          {cartao("Seguem no prazo",sel.seguem,C.green,"mesmo sem ninguém mexer","data-n-seguem")}
        </div>
        <div style={{fontSize:11.5,color:C.textDim,lineHeight:1.55,marginBottom:12}}>
          {fams.size>0&&<span data-projecao-recorte style={{color:C.accent}}>Números e lista só de: {[...fams].join(", ")}. </span>}
          {sel.aproximados>0&&<span data-projecao-aprox>{sel.aproximados} dos que vencem estão fora da régua do contrato (o <b style={{color:C.textMuted}}>G</b> da tabela): a hora deles sai do prazo do GEOCALL e é aproximada. </span>}
          {p.semPrazo>0&&<span>{p.semPrazo} serviço(s) sem prazo nenhum ficaram fora da conta. </span>}
          {filtrado&&<span style={{color:C.amber}}>A tela está com filtro (data de entrada ou serviço desmarcado): a projeção vale só para o que está aparecendo. </span>}
        </div>

        {porFamilia.length>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12,alignItems:"center"}}>
          <button data-fam="" onClick={()=>setFams(new Set())} style={chip(!fams.size)}>Todas as famílias</button>
          {porFamilia.map(f=>{const on=fams.has(f.nome);
            return <button key={f.nome} data-fam={f.nome} data-on={on?"1":"0"} onClick={()=>trocaFam(f.nome)}
              title={`${f.nome}: ${f.ja+f.vencem} estarão fora — ${f.ja} já estão, ${f.vencem} vencem até lá. Clique para ${on?"tirar":"somar"}; dá para marcar várias.`}
              style={chip(on)}>
              {on?"✓ ":""}{f.nome} <span style={{...numStyle,color:C.red,fontWeight:700,marginLeft:4}}>{f.ja+f.vencem}</span>
              {f.vencem>0&&<span style={{...numStyle,color:C.amber,marginLeft:6}}>+{f.vencem}</span>}</button>;})}
          <span style={{fontSize:11,color:C.textDim,marginLeft:4}}>
            marque quantas quiser · <b style={{color:C.red}}>N</b> estarão fora · <b style={{color:C.amber}}>+N</b> deles vencem até lá</span>
        </div>}

        {lista.length===0
          ? <div data-projecao-vazio style={{fontSize:13,color:C.textDim,padding:"18px 0"}}>Nenhum serviço fora do prazo nessa data e hora.</div>
          : <table data-projecao-lista style={{width:"100%",borderCollapse:"collapse"}}>
              <thead><tr>
                <th style={th}>Vence em</th><th style={th}>Situação</th><th style={th}>OS</th><th style={th}>Serviço</th><th style={th}>Família</th>
                <th style={th}>Endereço</th><th style={th}>Bairro</th><th style={th}>Unidade</th>
              </tr></thead>
              <tbody>{lista.map((x,i)=>{const ja=jaFora(x);
                return <tr key={i} data-linha={ja?"ja":"vence"}>
                  <td style={{...td,...numStyle,fontWeight:700,whiteSpace:"nowrap",color:ja?C.red:C.amber}}>
                    {dataHoraBR(x.viraMs)}
                    {x.regua==="IDG"
                      ? <span style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super",letterSpacing:0.3}}>IDG</span>
                      : <span title="Fora da régua do contrato: hora calculada pelo prazo do GEOCALL, aproximada" style={{marginLeft:5,fontSize:9,color:C.textDim,verticalAlign:"super"}}>G</span>}
                  </td>
                  <td style={{...td,fontWeight:600,whiteSpace:"nowrap",color:ja?C.red:C.amber}}>{ja?"já fora":"vence até lá"}</td>
                  <td style={{...td,...numStyle,fontWeight:600,color:C.accent,whiteSpace:"nowrap"}}>{x.r["Número OS"]}</td>
                  <td style={{...td,maxWidth:230,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={x.r["TSS"]}>{x.r["TSS"]}</td>
                  <td style={{...td,color:C.textMuted,whiteSpace:"nowrap"}}>{x.r["Família"]}</td>
                  <td style={td}>{enderecoDe(x.r)}</td>
                  <td style={{...td,color:C.textMuted}}>{x.r["Bairro"]}</td>
                  <td style={{...td,color:C.textMuted,whiteSpace:"nowrap"}}>{unidadeDe(x.r)}</td>
                </tr>;})}</tbody>
            </table>}
      </div>
    </div>
  </div>;
}

/* ── Vazamento de água novo: os links e o som. A janelinha e a tela
   das vistorias vêm logo abaixo (VISTORIA DE VAZAMENTO). ── */
/* Link do mapa: pelo NOSSO ponto (ligacao/PDE → lat,long) quando houver;
   senão cai no endereço escrito. A coordenada do GEOCALL não entra. */
function linkMapaVaz(a){
  if(a.latitude!=null && a.longitude!=null)
    return "https://www.google.com/maps/search/?api=1&query="+a.latitude+","+a.longitude;
  const end=[a.endereco,a.numero,a.bairro,a.municipio].filter(Boolean).join(", ");
  return end ? "https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(end) : "";
}
/* Mensagem pronta para o grupo do vistoriador. WhatsApp não deixa
   mandar direto para um grupo por link, então abre com o texto pronto
   e a pessoa escolhe o grupo. */
function textoWhatsVaz(a){
  const L=["💧 *Vazamento de água novo*"];
  const end=(a.endereco||"")+(a.numero?", "+a.numero:"");
  const loc=[a.bairro,a.municipio].filter(Boolean).join(" · ");
  if(end) L.push("📍 "+end+(loc?"  ("+loc+")":""));
  else if(loc) L.push("📍 "+loc);
  const l2=["OS "+a.numero_os];
  if(a.ato) l2.push("ATO "+a.ato);
  if(a.tempo_residual) l2.push("resta "+a.tempo_residual);
  L.push(l2.join(" · "));
  if(a.telefone) L.push("☎ "+a.telefone);
  const m=linkMapaVaz(a);
  if(m) L.push(m);
  return L.join("\n");
}
function linkWhatsVaz(a){ return "https://wa.me/?text="+encodeURIComponent(textoWhatsVaz(a)); }

/* Som curto estilo "mensagem nova", sintetizado — sem arquivo para
   hospedar. O navegador só deixa tocar depois de um clique na página;
   no uso normal a pessoa já clicou, então sai. Na prévia, se não soar,
   é só clicar uma vez na tela que o próximo toca. */
function tocarPloin(){
  /* TRÊS TOQUES RÁPIDOS E AGUDOS, NO VOLUME MÁXIMO. (Bryan, 26/12/2026:
     "gostei muito dele, mas está um pouco baixo para os vistoriadores";
     ouviu seis opções e escolheu a última, a "insistente".) O som de
     antes eram duas notas puras a um quarto do volume. Cada nota leva
     quatro harmônicos: é o que faz aparecer em alto-falante de celular.
     A soma dos pesos (1,95) vezes 0,48 fica logo abaixo do teto — subir
     daqui distorce em vez de aumentar. */
  try{
    const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
    const ac=new AC();
    const nota=(hz,t,dur)=>[[1,1],[2,0.5],[3,0.3],[4,0.15]].forEach(([k,peso])=>{
      const o=ac.createOscillator(), g=ac.createGain();
      o.type="sine"; o.frequency.value=hz*k; o.connect(g); g.connect(ac.destination);
      const s=ac.currentTime+t;
      g.gain.setValueAtTime(0.0001,s);
      g.gain.exponentialRampToValueAtTime(0.48*peso,s+0.01);
      g.gain.exponentialRampToValueAtTime(0.0015*peso,s+dur);
      o.start(s); o.stop(s+dur+0.01);
    });
    [0,0.45,0.9].forEach(t=>{ nota(988,t,0.16); nota(1319,t+0.16,0.22); });
    setTimeout(()=>{try{ac.close();}catch{}},1900);
  }catch{}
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
const veVistoria = perfil => !!(perfil?.pode_vistoria || perfil?.admin);
function loadAnunciadosVaz(){try{const d=localStorage.getItem("vaz-anunciados-v1");return d?new Set(JSON.parse(d)):new Set();}catch{return new Set();}}
function saveAnunciadosVaz(s){try{localStorage.setItem("vaz-anunciados-v1",JSON.stringify([...s].slice(-800)));}catch{}}

function useVistorias(ativo){
  const [lista,setLista]=useState([]);
  const [semEstado,setSemEstado]=useState(false);
  const [erro,setErro]=useState("");
  const [lido,setLido]=useState(false);
  const [pisca,setPisca]=useState(0);
  const anunciados=useRef(null);
  const teste=useMemo(()=>{try{return !!new URLSearchParams(location.search).get("testealerta");}catch{return false;}},[]);

  const recarregar=useCallback(async()=>{
    if(teste){
      // Prévia sem robô e sem banco: quatro vazamentos de mentira, um em cada estado.
      const h=n=>new Date(Date.now()+n*3600000).toISOString();
      setLista([
        {numero_os:"TESTE0001",tss:"VAZAMENTO DE AGUA LEITO PAVIMENTADO",ato:"32",endereco:"RUA MANGA NATAL",numero:"124",bairro:"V NATAL",municipio:"SÃO PAULO",telefone:"11977429090",latitude:-23.76077667,longitude:-46.70323167,detectado_em:h(-1),prazo_em:h(23)},
        {numero_os:"TESTE0002",tss:"VAZAMENTO DE AGUA NO PASSEIO",ato:"24",endereco:"AVENIDA DE MENTIRA",numero:"2500",bairro:"JD EMILIA",municipio:"EMBU-GUAÇU",telefone:"11988887777",detectado_em:h(-3),prazo_em:h(4),acatado_em:h(-0.5),acatado_nome:"VISTORIADOR"},
        {numero_os:"TESTE0003",tss:"VAZAMENTO DE AGUA NO PASSEIO",ato:"32",endereco:"RUA DE TESTE",numero:"7",bairro:"JD TESTE",municipio:"SÃO PAULO",detectado_em:h(-6),prazo_em:h(-2),vistoriado_em:h(-1),vistoriado_nome:"VISTORIADOR",resultado:"NAO_AGUA",observacao:"É ESGOTO, NÃO É ÁGUA."},
      ]);
      setLido(true); return;
    }
    try{
      const r=await lerVistorias();
      setLista(r.lista); setSemEstado(r.semEstado); setErro(""); setLido(true);
    }catch(e){ setErro(e.message||String(e)); }
  },[teste]);

  useEffect(()=>{
    if(!ativo) return;
    recarregar();
    const id=setInterval(recarregar,60000);   // de minuto em minuto, no NOSSO banco (barato)
    return ()=>clearInterval(id);
  },[ativo,recarregar]);

  useEffect(()=>{
    if(!lido) return;
    if(!anunciados.current) anunciados.current=loadAnunciadosVaz();
    const novos=paraAnunciar(lista,anunciados.current);
    if(!novos.length) return;
    novos.forEach(a=>anunciados.current.add(chaveVist(a)));
    saveAnunciadosVaz(anunciados.current);
    tocarPloin(); setPisca(Date.now());
  },[lista,lido]);

  return { lista, semEstado, erro, lido, recarregar, pisca, teste };
}

/* (Bryan, 26/12/2026: "as vezes ele atrapalha o modal, fica na frente, seria
   bom ter como minimizar ele ou deixar atrás do modal".) As duas coisas:
   camada 900, ABAIXO de todo modal (o menor é 1000), e o "–" que a encolhe
   para uma pastilha com o número. A escolha fica no navegador (vaz-min-v1);
   minimizada ela continua piscando e o som continua tocando. */
function JanelaVazamento({lista,pisca,onAbrir}){
  const c=useMemo(()=>contar(lista||[]),[lista]);
  const [min,setMin]=useState(()=>{try{return localStorage.getItem("vaz-min-v1")==="1";}catch{return false;}});
  const trocar=v=>{setMin(v);try{localStorage.setItem("vaz-min-v1",v?"1":"0");}catch{}};
  if(!(c.pendente+c.acatado)) return null;
  const vencidos=(lista||[]).filter(a=>aguardando(a)&&restaDe(a).vencido).length;
  const base={position:"fixed",right:16,bottom:16,zIndex:900,cursor:"pointer",background:C.card,border:"1px solid "+C.accent,
    boxShadow:"0 8px 24px rgba(0,0,0,0.45)",color:C.text,fontFamily:FONTE_UI,animation:"vazEntra .35s ease, vazPisca 1.4s ease-in-out "+(pisca?3:0)};
  if(min) return (
    <button key={"m"+pisca} data-vaz-min="1" onClick={()=>trocar(false)} title="Mostrar o aviso de vistoria"
      style={{...base,display:"flex",alignItems:"center",gap:6,padding:"6px 12px",borderRadius:999}}>
      <span style={{fontSize:14}}>💧</span>
      <span style={{...numStyle,fontSize:15,fontWeight:800,color:c.pendente?C.amber:C.text}}>{c.pendente}</span>
    </button>
  );
  return (
    <div key={pisca} data-vaz-janela="1" onClick={onAbrir} title="Abrir as vistorias" role="button"
      style={{...base,width:300,maxWidth:"calc(100vw - 32px)",textAlign:"left",borderRadius:8,overflow:"hidden"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,padding:"8px 12px",background:C.accentBg,borderBottom:"1px solid "+C.border}}>
        <span style={{fontSize:16}}>💧</span>
        <span style={{fontSize:13,fontWeight:800,color:C.accent,flex:1}}>Vistoria de vazamento</span>
        <span style={{fontSize:11,color:C.textMuted}}>abrir ›</span>
        <button data-vaz-minimizar="1" onClick={e=>{e.stopPropagation();trocar(true);}} title="Minimizar o aviso"
          style={{width:24,height:22,lineHeight:1,padding:0,borderRadius:5,border:"1px solid "+C.border,background:C.card,color:C.text,fontSize:15,fontWeight:800,cursor:"pointer",fontFamily:FONTE_UI}}>–</button>
      </div>
      <div style={{padding:"10px 12px",display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap"}}>
        <span style={{...numStyle,fontSize:26,fontWeight:800,color:c.pendente?C.amber:C.text,lineHeight:1}}>{c.pendente}</span>
        <span style={{fontSize:13,color:C.text,fontWeight:600}}>aguardando vistoria</span>
        <span style={{fontSize:12,color:C.textMuted,width:"100%"}}>
          {c.acatado>0&&<span>{c.acatado} com o vistoriador a caminho</span>}
          {c.acatado>0&&vencidos>0&&" · "}
          {vencidos>0&&<span style={{color:C.red,fontWeight:700}}>{vencidos} com o prazo vencido</span>}
        </span>
      </div>
    </div>
  );
}

/* ━━━ O AVISO DE ROBÔ PARADO (27/12/2026) ━━━
   (Bryan: "vamos fazer o aviso quando o robô para".) O site pergunta ao
   banco, de dois em dois minutos, como está cada robô (src/robos.js,
   sql/robo_batida.sql). Havendo um parado, uma faixa âmbar fica em cima
   da tela, para toda conta que entra — é ela que explica por que o
   número da tela está velho. Sem o SQL no banco não há faixa nem erro.
   Falha de leitura NÃO vira aviso de robô parado: "não consegui
   perguntar" não é "o robô parou". */
function useRobos(ativo){
  const [est,setEst]=useState({robos:[],lido:false,ausente:false,erro:""});
  const ler=useCallback(async()=>{
    try{
      const r=await lerRobos();
      setEst(r.ausente?{robos:[],lido:true,ausente:true,erro:""}:{robos:r.robos,lido:true,ausente:false,erro:""});
    }catch(e){ setEst(a=>({...a,erro:e.message||String(e)})); }
  },[]);
  useEffect(()=>{
    if(!ativo) return;
    ler(); const id=setInterval(ler,120000);
    return ()=>clearInterval(id);
  },[ativo,ler]);
  return {...est,recarregar:ler};
}
function FaixaRobos({robos}){
  const lista=robosParados(robos);
  if(!lista.length) return null;
  return <div data-robos-parados={lista.length} style={{margin:"0 0 12px",padding:"9px 14px",borderRadius:10,background:C.amberBg,
      border:"1px solid rgba(245,158,11,0.45)",color:C.amber,fontSize:13,fontWeight:600,lineHeight:1.5}}>
    <div>⚠ {lista.length===1?"Um robô está parado":lista.length+" robôs estão parados"} — o que depende dele{lista.length===1?"":"s"} pode estar desatualizado na tela.</div>
    {lista.map(r=><div key={r.robo} data-robo-parado={r.robo} style={{fontWeight:500,color:C.text,fontSize:12.5}}>• {fraseDoRobo(r)}</div>)}
  </div>;
}
/* O quadro do Admin: todos os robôs, parados ou não, com o erro da
   última tentativa — é onde se olha antes de abrir o log da nuvem. */
function QuadroRobos({est}){
  if(est.ausente) return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"12px 16px",marginBottom:16,fontSize:12.5,color:C.textDim}}>
    <b style={{color:C.text}}>Robôs</b> — o aviso de robô parado ainda não está no banco (falta rodar o <code>sql/robo_batida.sql</code>).</div>;
  const cel={padding:"6px 10px",fontSize:12.5,borderTop:`1px solid ${C.border}`,textAlign:"left",verticalAlign:"top"};
  const cab={...cel,borderTop:"none",fontSize:10.5,letterSpacing:.6,textTransform:"uppercase",color:C.textDim,fontWeight:700};
  return <div data-quadro-robos style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:"14px 16px",marginBottom:16,overflowX:"auto"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
      <b style={{fontSize:14}}>Robôs</b>
      <span style={{fontSize:12,color:C.textDim}}>a hora da última rodada de cada um</span>
      <button onClick={est.recarregar} style={{marginLeft:"auto",padding:"4px 10px",borderRadius:7,border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,fontSize:12,cursor:"pointer",fontFamily:FONTE_UI}}>Atualizar</button>
    </div>
    {est.erro&&<div style={{fontSize:12.5,color:C.amber,marginBottom:8}}>Não consegui ler agora ({est.erro}). O que está abaixo é da última leitura boa.</div>}
    {!est.robos.length?<div style={{fontSize:12.5,color:C.textDim}}>{est.lido?"Nenhum robô registrou rodada ainda. Eles começam a aparecer aqui depois de atualizados na nuvem.":"Lendo…"}</div>
    :<table style={{borderCollapse:"collapse",width:"100%",minWidth:620}}>
      <thead><tr><th style={cab}>Robô</th><th style={cab}>Situação</th><th style={cab}>Última rodada boa</th><th style={cab}>Última tentativa</th><th style={cab}>Avisa depois de</th></tr></thead>
      <tbody>{est.robos.map(r=><tr key={r.robo} data-robo={r.robo}>
        <td style={{...cel,fontWeight:700}}>{r.nome}</td>
        <td style={{...cel,fontWeight:700,color:r.atrasado?C.amber:C.green}}>{r.atrasado?"⚠ PARADO":"em dia"}</td>
        <td style={cel}>{r.ultima_ok?<>{horaRobo(r.ultima_ok)} <span style={{color:C.textDim}}>· há {duracaoRobo(r.minutos_sem_ok)}</span></>:<span style={{color:C.textDim}}>nenhuma</span>}</td>
        <td style={cel}>{horaRobo(r.ultima_tentativa)||"—"}{r.ultimo_resultado==="erro"&&<div style={{color:C.red,fontSize:12}}>falhou{r.falhas_seguidas>1?` (${r.falhas_seguidas} seguidas)`:""}: {r.ultimo_erro||"sem detalhe"}</div>}</td>
        <td style={{...cel,color:C.textDim}}>{duracaoRobo(r.tolerancia_min)} sem rodada boa</td>
      </tr>)}</tbody>
    </table>}
  </div>;
}

const COR_ESTADO={pendente:"amber",acatado:"accent",vistoriado:"green",fechado:"textDim"};
const NOME_ESTADO={pendente:"Pendente",acatado:"A caminho",vistoriado:"Vistoriado",fechado:"Saiu da lista"};
const fmtQuando=iso=>{try{const d=new Date(iso),p=n=>String(n).padStart(2,"0");return `${p(d.getDate())}/${p(d.getMonth()+1)} ${p(d.getHours())}:${p(d.getMinutes())}`;}catch{return "";}};
const botaoVist=(ativo,cor)=>({flex:"1 1 0",minWidth:96,minHeight:46,padding:"10px 12px",borderRadius:8,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:FONTE_UI,
  border:"1px solid "+(ativo?cor:C.border),background:ativo?A(cor,"22"):C.cardAlt,color:ativo?cor:C.text});

/* A VISTORIA VIRA A OBSERVAÇÃO E A ETIQUETA DO SERVIÇO NO PENDENTE.
   Um lugar só, usado na hora de concluir e no acerto automático (abaixo).
   Só a OBSERVAÇÃO passa pelo padronizador (caixa alta, acentos): passando
   a linha inteira, o "14:16" da hora virava "14: 16". */
async function gravarNotaDaVistoria(a,linha,sess,{resultado,veiculo,obs,quem,quando}){
  const os=String(a.numero_os).trim(), tssCart=String(linha["TSS"]).trim();
  notaCache.delete(os); await carregarNotas([os]);
  if(!notaCache.has(os)) throw new Error("não consegui ler as observações desta OS");
  const nota=acharNota(os,tssCart), propria=nota&&!nota.soHerdada?nota:null;
  const texto=juntarNota(propria?.nota,
    linhaDaNota({resultado,veiculo,observacao:String(obs||"").trim()?padronizarNota(obs).replace(/[.\s]+$/,""):"",quem,quando}));
  await salvarNota(os,tssCart,texto,sess,linha,tagsComVeiculo(propria?.tags,resultado,veiculo),propria?.agendado_para||null,propria?.prioridade_por||null);
}
/* O ACERTO: vistoria concluída cuja observação NÃO chegou ao Pendente.
   (Bryan, 25/12/2026: "o vistoriador correu uma vistoria, finalizou ela e
   a vistoria não subiu para o pendente".) A vistoria aparece em até 5
   minutos (robô próprio) e a carteira é de hora em hora: quem vistoria
   rápido conclui ANTES de a OS existir na carteira, e a nota não tinha
   onde ser escrita — o aviso só aparecia no celular dele. Agora quem
   pode vistoriar (ou é admin), com o site aberto, escreve a nota assim
   que a OS aparece na carteira, com o nome e a hora de quem vistoriou.
   Uma tentativa por vistoria por página aberta; nota que já tem a linha
   VISTORIA não é tocada. */
function useAcertoNotasVistoria({vist,rows,sess,ligado,aoGravar}){
  const feitos=useRef(new Set());
  useEffect(()=>{
    if(!ligado||!sess?.access_token||!veVistoria(sess?.perfil)||vist.semEstado||vist.teste||!rows?.length) return;
    const pend=vist.lista.filter(a=>estadoDe(a)==="vistoriado"&&a.resultado&&!feitos.current.has(chaveVist(a)))
      .map(a=>({a,linha:linhaDaCarteira(rows,a)})).filter(x=>x.linha);
    if(!pend.length) return;
    for(const {a} of pend) feitos.current.add(chaveVist(a));
    (async()=>{
      let gravou=0;
      for(const {a,linha} of pend){
        try{
          const os=String(a.numero_os).trim();
          notaCache.delete(os); await carregarNotas([os]);
          if(!notaCache.has(os)){ feitos.current.delete(chaveVist(a)); continue; }   // a leitura falhou: tenta na próxima
          const nota=acharNota(os,String(linha["TSS"]).trim()), propria=nota&&!nota.soHerdada?nota:null;
          if(temLinhaDeVistoria(propria?.nota)) continue;
          await gravarNotaDaVistoria(a,linha,sess,{resultado:a.resultado,veiculo:a.veiculo,obs:a.observacao,quem:a.vistoriado_nome,quando:a.vistoriado_em});
          gravou++;
        }catch(e){ console.warn("Nota da vistoria "+a.numero_os+":",e.message||e); }
      }
      if(gravou&&aoGravar) aoGravar();
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[vist.lista,rows,ligado,sess?.access_token]);
}
function VistoriaCartao({a,fotos,urls,podeAgir,semEstado,teste,sess,rows,aoMudar,aoAcatar,aoAviso}){
  const est=estadoDe(a), cor=C[COR_ESTADO[est]], resta=restaDe(a);
  /* O acatado já nasce ABERTO para quem age: é o serviço em que o
     vistoriador está trabalhando, e ao tocar em "Estou indo" o cartão
     muda de aba (é desenhado de novo) — fechado, ele teria de procurar. */
  const [aberto,setAberto]=useState(()=>est==="acatado"&&podeAgir&&!semEstado&&!teste&&String(a.acatado_por||"")===String(idDaSessao(sess)||"-"));
  const [editando,setEditando]=useState(false);
  const [resultado,setResultado]=useState(a.resultado||"");
  const [veiculo,setVeiculo]=useState(a.veiculo||"");
  const [obs,setObs]=useState(a.observacao||"");
  const [ocupado,setOcupado]=useState("");
  const [msg,setMsg]=useState(null);   // {erro?, texto}
  const agir=podeAgir&&!semEstado&&!teste;
  /* O SERVIÇO TEM DONO. (Bryan, 24/12/2026: "o que podemos fazer para
     dois vistoriadores não pegarem o mesmo serviço?") Quem manda é o
     banco (sql/vistoria_trava.sql): o primeiro que toca fica, o segundo
     é recusado. A tela só acompanha: no serviço que OUTRO pegou não há
     formulário; o administrador vê um "soltar", para o vistoriador que
     pegou e sumiu. */
  const meuId=idDaSessao(sess);
  const deOutro=(est==="acatado"&&!!a.acatado_por&&String(a.acatado_por)!==String(meuId||"-"))
              ||(est==="vistoriado"&&!!a.vistoriado_por&&String(a.vistoriado_por)!==String(meuId||"-"));
  const souAdmin=!!sess?.perfil?.admin;
  const formAberto=agir&&(aguardando(a)||editando)&&!(deOutro&&est==="acatado");
  const fazer=async(rotulo,fn)=>{ setOcupado(rotulo); setMsg(null); try{ await fn(); }catch(e){ setMsg({erro:true,texto:e.message||String(e)}); } setOcupado(""); };

  const enviarFotos=ev=>{
    const arqs=[...(ev.target.files||[])]; ev.target.value="";
    if(!arqs.length) return;
    fazer("foto",async()=>{
      let n=0;
      for(const f of arqs){ n++; setOcupado(`enviando foto ${n} de ${arqs.length}…`); await subirFotoVist(a,f,sess?.perfil?.nome||sess?.perfil?.email||null); }
      await aoMudar();
    });
  };
  const falta=!resultado?"escolha o resultado":(resultado==="AGUA"&&!veiculo)?"diga se é caminhão, carro ou moto":!fotos.length?"envie ao menos uma foto":"";
  const concluirAgora=()=>fazer("concluindo…",async()=>{
    await concluir(a,{resultado,veiculo,observacao:obs});
    /* A vistoria vira a OBSERVAÇÃO e a ETIQUETA do serviço no Pendente.
       É o segundo passo e pode falhar sem desfazer o primeiro: a vistoria
       já está gravada, e a tela diz que a nota não foi. */
    let aviso="";
    try{
      const linha=linhaDaCarteira(rows,a);
      if(NOTA_REG) aviso="A vistoria ficou gravada. A observação do Pendente não foi escrita porque a tela está numa regional à parte.";
      else if(!linha) aviso="A vistoria ficou gravada. Esta OS ainda não está na carteira do Pendente (ela é atualizada de hora em hora): a observação de lá será escrita sozinha quando a OS entrar.";
      else await gravarNotaDaVistoria(a,linha,sess,{resultado,veiculo,obs,quem:sess?.perfil?.nome,quando:Date.now()});
    }catch(e){ aviso="A vistoria ficou gravada, mas a observação do Pendente NÃO foi escrita: "+(e.message||e); }
    setEditando(false);
    await aoMudar(true);
    if(aviso) setMsg({erro:true,texto:aviso});
  });

  return (
    <div data-vist={a.numero_os} style={{background:C.card,border:"1px solid "+(est==="pendente"&&resta.vencido?C.redBorder:C.border),borderLeft:"4px solid "+cor,borderRadius:8,overflow:"hidden"}}>
      <button onClick={()=>setAberto(v=>!v)} style={{display:"block",width:"100%",textAlign:"left",background:"transparent",border:"none",padding:"12px 14px",cursor:"pointer",color:C.text,fontFamily:FONTE_UI}}>
        <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:16,fontWeight:700,lineHeight:1.25}}>{a.endereco?(a.endereco+(a.numero?", "+a.numero:"")):<span style={{color:C.textMuted}}>endereço ainda não lido — OS {a.numero_os}</span>}</div>
            <div style={{fontSize:13,color:C.textMuted,marginTop:2}}>{[a.bairro,a.municipio].filter(Boolean).join(" · ")}</div>
          </div>
          <span style={{fontSize:18,color:C.textDim,lineHeight:1}}>{aberto?"▾":"▸"}</span>
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginTop:8,fontSize:12}}>
          <span style={{padding:"2px 9px",borderRadius:99,fontWeight:800,color:cor,border:"1px solid "+cor,background:A(cor,"18")}}>{NOME_ESTADO[est]}</span>
          {aguardando(a)&&resta.texto&&<span style={{...numStyle,fontWeight:700,color:resta.vencido?C.red:C.text}}>{resta.vencido?"vencido há "+resta.texto.replace(/^-/,""):"resta "+resta.texto}{resta.aprox?" (na hora em que o robô viu)":""}</span>}
          {est==="acatado"&&<span style={{color:C.textMuted}}>{a.acatado_nome||"vistoriador"} desde {fmtQuando(a.acatado_em)}</span>}
          {est==="vistoriado"&&<span style={{fontWeight:800,color:a.resultado==="AGUA"?C.accent:C.amber}}>{(RESULTADOS.find(r=>r.id===a.resultado)||{}).curto}{a.veiculo?" — "+a.veiculo:""}</span>}
          {fotos.length>0&&<span style={{color:C.textMuted}}>📷 {fotos.length}</span>}
        </div>
      </button>

      {aberto&&<div style={{padding:"0 14px 14px",borderTop:"1px solid "+C.border}}>
        <div style={{fontSize:13,color:C.textMuted,marginTop:10,display:"flex",gap:"4px 14px",flexWrap:"wrap"}}>
          <span>OS <b style={{...numStyle,color:C.text}}>{a.numero_os}</b></span>
          {a.ato&&<span>ATO {a.ato}</span>}
          <span>{a.tss}</span>
          {a.complemento&&<span>compl. {a.complemento}</span>}
        </div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:10}}>
          {linkMapaVaz(a)&&<a href={linkMapaVaz(a)} target="_blank" rel="noreferrer" style={{...botaoVist(false,C.accent),flex:"0 1 auto",textDecoration:"none",display:"inline-flex",alignItems:"center",color:C.accent,borderColor:C.accent}}>📍 Abrir no mapa</a>}
          {a.telefone&&<a href={"tel:"+String(a.telefone).replace(/\D/g,"")} style={{...botaoVist(false,C.accent),flex:"0 1 auto",textDecoration:"none",display:"inline-flex",alignItems:"center"}}>☎ {a.telefone}{a.solicitante?" · "+String(a.solicitante).split(" ")[0]:""}</a>}
          {a.endereco&&<a href={linkWhatsVaz(a)} target="_blank" rel="noreferrer" style={{...botaoVist(false,C.accent),flex:"0 1 auto",textDecoration:"none",display:"inline-flex",alignItems:"center",color:C.textMuted}}>📲 WhatsApp</a>}
        </div>

        {est==="acatado"&&a.fechado_em&&<div data-saiu-geocall style={{marginTop:12,padding:"8px 10px",borderRadius:6,border:"1px solid "+C.amber,color:C.amber,fontSize:13,fontWeight:700}}>⚠ Este serviço saiu da lista do GEOCALL em {fmtQuando(a.fechado_em)} (executado, cancelado ou mudou de situação). A vistoria ainda pode ser concluída aqui.</div>}
        {est==="fechado"&&<div style={{marginTop:12,fontSize:13,color:C.textMuted}}>Saiu da lista do GEOCALL em {fmtQuando(a.fechado_em)} sem vistoria (executado, cancelado ou mudou de situação).</div>}

        {est==="vistoriado"&&!editando&&<div style={{marginTop:12,fontSize:14}}>
          <div><b>{(RESULTADOS.find(r=>r.id===a.resultado)||{}).rotulo}</b>{a.veiculo?" — resolve com "+a.veiculo:""}</div>
          {a.observacao&&<div style={{marginTop:4,color:C.text,whiteSpace:"pre-wrap"}}>{a.observacao}</div>}
          <div style={{marginTop:6,fontSize:13,color:C.textMuted}}>Vistoriador: <b style={{color:C.text}}>{a.vistoriado_nome||"—"}</b> · {fmtQuando(a.vistoriado_em)}{a.fechado_em?" · já saiu da lista do GEOCALL":""}</div>
        </div>}

        {(fotos.length>0||formAberto)&&<div style={{marginTop:12}}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(92px,1fr))",gap:8}}>
            {fotos.map(f=><div key={f.id} style={{position:"relative",aspectRatio:"1",background:C.cardAlt,borderRadius:6,overflow:"hidden",border:"1px solid "+C.border}}>
              {urls[f.caminho]?<a href={urls[f.caminho]} target="_blank" rel="noreferrer"><img src={urls[f.caminho]} alt="foto da vistoria" style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/></a>
                :<div style={{display:"flex",alignItems:"center",justifyContent:"center",height:"100%",fontSize:11,color:C.textDim}}>abrindo…</div>}
              {formAberto&&<button onClick={()=>fazer("apagando…",async()=>{await apagarFotoVist(f);await aoMudar();})} title="apagar esta foto"
                style={{position:"absolute",top:3,right:3,width:26,height:26,borderRadius:99,border:"none",background:"rgba(0,0,0,0.65)",color:"#fff",fontSize:15,cursor:"pointer",lineHeight:1}}>×</button>}
            </div>)}
            {/* DOIS BOTÕES (Bryan, 24/12/2026: "acessar a câmera para tirar a
                foto da vistoria na hora"). O capture="environment" abre a
                câmera de trás direto; sem ele o celular oferece a galeria.
                No computador os dois abrem a escolha de arquivo. */}
            {formAberto&&<label data-foto="camera" style={{aspectRatio:"1",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,border:"2px solid "+C.accent,background:C.accentBg,borderRadius:6,color:C.accent,fontSize:12,fontWeight:700,cursor:"pointer",textAlign:"center",padding:4}}>
              <span style={{fontSize:24}}>📷</span>Tirar foto
              <input type="file" accept="image/*" capture="environment" onChange={enviarFotos} disabled={!!ocupado} style={{display:"none"}}/>
            </label>}
            {formAberto&&<label data-foto="galeria" style={{aspectRatio:"1",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4,border:"2px dashed "+C.border,borderRadius:6,color:C.textMuted,fontSize:12,fontWeight:700,cursor:"pointer",textAlign:"center",padding:4}}>
              <span style={{fontSize:22}}>🖼</span>Galeria
              <input type="file" accept="image/*" multiple onChange={enviarFotos} disabled={!!ocupado} style={{display:"none"}}/>
            </label>}
          </div>
        </div>}

        {agir&&est==="acatado"&&deOutro&&<div data-de-outro style={{marginTop:12,fontSize:13,color:C.textMuted}}>
          Este serviço está com <b style={{color:C.text}}>{a.acatado_nome||"outro vistoriador"}</b> desde {fmtQuando(a.acatado_em)}.
          {souAdmin&&<> <button onClick={()=>fazer("soltando…",async()=>{await acatar(a,true);await aoMudar();})} disabled={!!ocupado} style={{background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,padding:0,textDecoration:"underline"}}>soltar para outro pegar</button></>}
        </div>}
        {formAberto&&<div style={{marginTop:14,display:"flex",flexDirection:"column",gap:12}}>
          {est==="pendente"&&<button onClick={()=>fazer("marcando…",async()=>{
              try{ await acatar(a); }
              catch(e){ if(aoAviso) aoAviso(e.message||String(e)); await aoMudar(); throw e; }
              await aoMudar(); if(aoAcatar)aoAcatar(); })} disabled={!!ocupado} style={{...botaoVist(false,C.accent),flex:"none",borderColor:C.accent,color:C.accent}}>🚗 Estou indo</button>}
          {est==="acatado"&&<div style={{fontSize:13,color:C.textMuted}}>A caminho desde {fmtQuando(a.acatado_em)} ({a.acatado_nome||"—"}) · <button onClick={()=>fazer("desfazendo…",async()=>{await acatar(a,true);await aoMudar();})} disabled={!!ocupado} style={{background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,padding:0,textDecoration:"underline"}}>não vou mais</button></div>}
          <div>
            <div style={{fontSize:12,fontWeight:700,color:C.textMuted,marginBottom:6,letterSpacing:"0.04em"}}>O QUE É?</div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              {RESULTADOS.map(r=><button key={r.id} onClick={()=>{setResultado(r.id);if(r.id!=="AGUA")setVeiculo("");}} style={botaoVist(resultado===r.id,r.id==="AGUA"?C.accent:C.amber)}>{r.rotulo}</button>)}
            </div>
          </div>
          {resultado==="AGUA"&&<div>
            <div style={{fontSize:12,fontWeight:700,color:C.textMuted,marginBottom:6,letterSpacing:"0.04em"}}>RESOLVE COM</div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              {VEICULOS.map(v=><button key={v} onClick={()=>setVeiculo(v)} style={botaoVist(veiculo===v,corDaTag(v))}>{v==="CARRO PEQUENO"?"CARRO":v}</button>)}
            </div>
          </div>}
          <textarea value={obs} onChange={e=>setObs(e.target.value)} placeholder="Observação (opcional)" rows={3}
            style={{width:"100%",boxSizing:"border-box",padding:"10px 12px",borderRadius:8,border:"1px solid "+C.border,background:C.cardAlt,color:C.text,fontSize:15,fontFamily:FONTE_UI,resize:"vertical"}}/>
          <button onClick={concluirAgora} disabled={!!falta||!!ocupado}
            style={{minHeight:50,borderRadius:8,border:"none",fontSize:16,fontWeight:800,fontFamily:FONTE_UI,cursor:falta||ocupado?"default":"pointer",
              background:falta||ocupado?C.border:C.green,color:falta||ocupado?C.textMuted:"#04130c"}}>
            {ocupado||(falta?"Para concluir: "+falta:(editando?"Gravar a correção":"Concluir vistoria"))}</button>
          {editando&&<button onClick={()=>{setEditando(false);setResultado(a.resultado||"");setVeiculo(a.veiculo||"");setObs(a.observacao||"");}} style={{background:"none",border:"none",color:C.textMuted,cursor:"pointer",fontSize:13}}>cancelar a correção</button>}
        </div>}

        {agir&&est==="vistoriado"&&!editando&&(!deOutro||souAdmin)&&<button onClick={()=>setEditando(true)} style={{marginTop:10,background:"none",border:"none",color:C.accent,cursor:"pointer",fontSize:13,padding:0,textDecoration:"underline"}}>corrigir esta vistoria</button>}
        {ocupado&&!formAberto&&<div style={{marginTop:8,fontSize:13,color:C.textMuted}}>{ocupado}</div>}
        {msg&&<div style={{marginTop:10,padding:"8px 10px",borderRadius:6,fontSize:13,background:msg.erro?C.redBg:C.greenBg,border:"1px solid "+(msg.erro?C.redBorder:C.greenBorder),color:msg.erro?C.red:C.green}}>{msg.texto}</div>}
      </div>}
    </div>
  );
}

/* A tela das vistorias: ocupa a janela inteira, como o Mapa, porque é
   usada no celular — sem a lateral e sem as tabelas do site em volta. */
/* A NOTIFICAÇÃO NO CELULAR ("estilo WhatsApp"). (Bryan, 25/12/2026: "no
   celular do vistoriador, aparecer uma notificação estilo whatsapp quando
   sair uma vistoria nova".) Uma linha em cima da lista, só para quem pode
   vistoriar: o botão de ativar NESTE aparelho, ou a frase de que está
   ligada. Cada aparelho ativa o seu. Quem manda o aviso é o robô. */
function SinoVistoria(){
  const [est,setEst]=useState(null);
  const [ocupado,setOcupado]=useState(false);
  const [erro,setErro]=useState("");
  useEffect(()=>{ let vivo=true; situacaoPush().then(e=>{ if(vivo) setEst(e); }).catch(()=>{ if(vivo) setEst("desligado"); }); return ()=>{ vivo=false; }; },[]);
  const fazer=async f=>{ setOcupado(true); setErro(""); try{ setEst(await f()); }catch(e){ setErro(e.message||String(e)); try{ setEst(await situacaoPush()); }catch{} } setOcupado(false); };
  if(!est||est==="nao-instalado"||est==="sem-chave") return null;
  const caixa={padding:"10px 12px",borderRadius:8,fontSize:13,border:"1px solid "+C.border,background:C.card,color:C.textMuted,display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"};
  return (
    <div data-sino={est} style={caixa}>
      {est==="ligado"&&<><span style={{flex:1,minWidth:180,color:C.text}}>🔔 Notificações <b>ligadas</b> neste aparelho.</span>
        <button onClick={()=>fazer(desligarPush)} disabled={ocupado} style={{background:"none",border:"none",color:C.textMuted,textDecoration:"underline",cursor:"pointer",fontSize:13,padding:0}}>desligar</button></>}
      {est==="desligado"&&<><span style={{flex:1,minWidth:180}}>Receba um aviso no celular quando sair vistoria nova, mesmo com o site fechado.</span>
        <button data-sino-ativar onClick={()=>fazer(ligarPush)} disabled={ocupado} style={{minHeight:42,padding:"8px 14px",borderRadius:8,border:"1px solid "+C.accent,background:C.accentBg,color:C.accent,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:FONTE_UI}}>{ocupado?"ativando…":"🔔 Ativar notificações"}</button></>}
      {est==="ios-instalar"&&<span>🔔 Para receber notificação no iPhone: toque em <b>Compartilhar</b> (o quadrado com a seta), depois em <b>Adicionar à Tela de Início</b>. Abra o site pelo ícone novo, entre de novo e ative aqui.</span>}
      {est==="bloqueado"&&<span>🔕 As notificações estão <b>bloqueadas</b> para este site neste aparelho. Libere nas configurações do navegador e volte aqui.</span>}
      {est==="sem-suporte"&&<span>🔕 Este navegador não recebe notificação{ehIOS()?" (o iPhone precisa do iOS 16.4 ou mais novo)":""}.</span>}
      {erro&&<span style={{flexBasis:"100%",color:C.red}}>{erro}</span>}
    </div>
  );
}

function VistoriaTela({vist,roboParado,sess,rows,particular,aoFechar,aoSair,aoGravarNota}){
  const podeAgir=veVistoria(sess?.perfil);
  const [filtro,setFiltro]=useState("aguardando");
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  const [erroFotos,setErroFotos]=useState("");
  const [aviso,setAviso]=useState("");
  /* Voltou para a tela (o celular estava no mapa, no telefone): relê a
     lista na hora, em vez de esperar o minuto — é quando o serviço que
     outro pegou ainda estaria aparecendo. */
  useEffect(()=>{ const f=()=>{ if(document.visibilityState==="visible") vist.recarregar(); };
    document.addEventListener("visibilitychange",f); window.addEventListener("focus",f);
    return ()=>{ document.removeEventListener("visibilitychange",f); window.removeEventListener("focus",f); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[vist.recarregar]);
  /* TRÊS ABAS: Aguardando (ninguém pegou) · Acatados · Vistoriados.
     (Bryan, 24/12/2026: "ter a aba Acatados e essa PARA O VISTORIADOR, ser
     particular, para um não ficar vendo o do outro".) Para o login que só
     tem a Vistoria (`particular`), o que OUTRO vistoriador acatou some da
     tela: não é dele e ninguém mais precisa pegar. O escritório vê todos,
     com o nome de quem acatou. É trava de TELA: pelo banco a lista é a
     mesma para toda conta liberada. */
  const meuId=idDaSessao(sess);
  const lista=useMemo(()=>ordenar(vist.lista).filter(a=>!(particular&&estadoDe(a)==="acatado"&&String(a.acatado_por||"")!==String(meuId||"-"))),[vist.lista,particular,meuId]);
  const c=useMemo(()=>contar(lista),[lista]);
  const chaveOs=useMemo(()=>lista.map(a=>a.numero_os).sort().join(","),[lista]);

  const lerAsFotos=useCallback(async()=>{
    if(vist.semEstado||vist.teste){ setFotos([]); return; }
    try{
      const fs=await lerFotosVist(lista.map(a=>a.numero_os));
      setFotos(fs); setErroFotos("");
      const faltam=fs.map(f=>f.caminho).filter(p=>!urls[p]);
      if(faltam.length){ const m=await assinarFotosVist(faltam); setUrls(u=>({...u,...m})); }
    }catch(e){ setErroFotos(e.message||String(e)); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[chaveOs,vist.semEstado,vist.teste]);
  useEffect(()=>{ lerAsFotos(); },[lerAsFotos]);
  useEffect(()=>{ const f=e=>{ if(e.key==="Escape"&&aoFechar) aoFechar(); }; window.addEventListener("keydown",f); return ()=>window.removeEventListener("keydown",f); },[aoFechar]);

  const fotosDe=a=>fotos.filter(f=>String(f.numero_os)===String(a.numero_os)&&String(f.tss)===String(a.tss));
  const aoMudar=async(gravouNota)=>{ await vist.recarregar(); await lerAsFotos(); if(gravouNota&&aoGravarNota) aoGravarNota(); };
  const FILTROS=[["aguardando","Aguardando",c.pendente],["acatado",particular?"Meus acatados":"Acatados",c.acatado],["vistoriado","Vistoriados",c.vistoriado]];
  const visiveis=lista.filter(a=>estadoDe(a)===(filtro==="aguardando"?"pendente":filtro));

  return (
    <div style={{position:"fixed",inset:0,zIndex:3500,background:C.bg,color:C.text,fontFamily:FONTE_UI,overflowY:"auto"}}>
      <div style={{position:"sticky",top:0,zIndex:2,background:C.headerBg,borderBottom:"1px solid "+C.border}}>
        <div style={{maxWidth:760,margin:"0 auto",padding:"10px 14px",display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:20}}>💧</span>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:16,fontWeight:800}}>Vistoria de vazamento</div>
            <div style={{fontSize:12,color:C.textMuted,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{sess?.perfil?.nome||sess?.perfil?.email||""}{podeAgir?"":" · só leitura"}</div>
          </div>
          {aoFechar&&<button onClick={aoFechar} style={{background:C.card,border:"1px solid "+C.border,borderRadius:8,padding:"8px 12px",color:C.text,fontSize:13,cursor:"pointer",fontFamily:FONTE_UI}}>✕ Fechar</button>}
          {aoSair&&<button onClick={aoSair} style={{background:"transparent",border:"1px solid "+C.border,borderRadius:8,padding:"8px 12px",color:C.textMuted,fontSize:13,cursor:"pointer",fontFamily:FONTE_UI}}>Sair</button>}
        </div>
        <div style={{maxWidth:760,margin:"0 auto",padding:"0 14px 10px",display:"flex",gap:8}}>
          {FILTROS.map(([id,nome,n])=><button key={id} onClick={()=>setFiltro(id)} style={{flex:1,minHeight:42,borderRadius:8,cursor:"pointer",fontFamily:FONTE_UI,fontSize:14,fontWeight:700,
            border:"1px solid "+(filtro===id?C.accent:C.border),background:filtro===id?C.accentBg:"transparent",color:filtro===id?C.accent:C.textMuted}}>{nome} <span style={numStyle}>{n}</span></button>)}
        </div>
      </div>
      <div style={{maxWidth:760,margin:"0 auto",padding:"12px 14px 40px",display:"flex",flexDirection:"column",gap:10}}>
        {podeAgir&&!vist.teste&&!vist.semEstado&&<SinoVistoria/>}
        {vist.teste&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.amberBg,border:"1px solid "+C.amber,color:C.amber}}>Prévia com vazamentos de mentira (?testealerta=1). Os botões de agir ficam desligados.</div>}
        {roboParado&&<div data-vistoria-robo-parado style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.amberBg,border:"1px solid "+C.amber,color:C.amber}}>⚠ O robô que traz as vistorias está parado{roboParado.ultima_ok?` desde ${horaRobo(roboParado.ultima_ok)}`:""}. Vistoria nova pode não estar aparecendo aqui — avise o escritório.</div>}
        {vist.semEstado&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.amberBg,border:"1px solid "+C.amber,color:C.amber}}>A vistoria ainda não foi instalada no banco (sql/vistoria.sql). Por enquanto esta lista só mostra os vazamentos das últimas 12 horas, sem estado e sem botões.</div>}
        {vist.erro&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.redBg,border:"1px solid "+C.redBorder,color:C.red}}>{vist.erro} <button onClick={vist.recarregar} style={{background:"none",border:"none",color:C.red,textDecoration:"underline",cursor:"pointer",fontSize:13}}>tentar de novo</button></div>}
        {aviso&&<div data-aviso-vist onClick={()=>setAviso("")} style={{padding:"10px 12px",borderRadius:6,fontSize:14,fontWeight:700,background:C.amberBg||C.redBg,border:"1px solid "+(C.amber||C.red),color:C.amber||C.red,cursor:"pointer"}}>{aviso} <span style={{fontWeight:400,opacity:.8}}>· a lista foi atualizada · toque para fechar</span></div>}
        {erroFotos&&<div style={{padding:"8px 10px",borderRadius:6,fontSize:13,background:C.redBg,border:"1px solid "+C.redBorder,color:C.red}}>{erroFotos}</div>}
        {!vist.lido&&!vist.erro&&<div style={{padding:24,textAlign:"center",color:C.textMuted}}>Lendo os vazamentos…</div>}
        {vist.lido&&!visiveis.length&&<div style={{padding:32,textAlign:"center",color:C.textMuted,fontSize:15}}>{filtro==="aguardando"?"Nenhum vazamento aguardando vistoria.":"Nenhuma vistoria feita nos últimos 3 dias."}</div>}
        {visiveis.map(a=><VistoriaCartao key={chaveVist(a)} a={a} fotos={fotosDe(a)} urls={urls} podeAgir={podeAgir} semEstado={vist.semEstado} teste={vist.teste} sess={sess} rows={rows} aoMudar={aoMudar} aoAcatar={()=>{setAviso("");setFiltro("acatado");}} aoAviso={setAviso}/>)}
        {c.fechado>0&&filtro==="aguardando"&&<div style={{fontSize:12,color:C.textDim,textAlign:"center",marginTop:6}}>{c.fechado} saíram da lista do GEOCALL sem vistoria e não aparecem aqui.</div>}
      </div>
    </div>
  );
}

function GasAlertModal({alerts,onIgnore,onClose}){
  const [sortCol,setSortCol]=useState("matched");
  const [sortAsc,setSortAsc]=useState(true);
  const toggleSort=(col)=>{if(sortCol===col)setSortAsc(!sortAsc);else{setSortCol(col);setSortAsc(true);}};

  const sorted = useMemo(()=>{
    return [...alerts].sort((a,b)=>{
      let va=a[sortCol]||"",vb=b[sortCol]||"";
      if(typeof va==="string"){va=va.toLowerCase();vb=vb.toLowerCase();}
      const cmp=va<vb?-1:va>vb?1:0;
      return sortAsc?cmp:-cmp;
    });
  },[alerts,sortCol,sortAsc]);

  const byStreet = useMemo(()=>{
    const m={};alerts.forEach(a=>{if(!m[a.matched])m[a.matched]=0;m[a.matched]++;});
    return Object.entries(m).sort((a,b)=>b[1]-a[1]);
  },[alerts]);

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid rgba(245,158,11,0.3)`,width:"100%",maxWidth:1100,maxHeight:"85vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>
      <div style={{padding:"16px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",justifyContent:"space-between",flexShrink:0}}>
        <div style={{display:"flex",alignItems:"center",gap:10}}>
          <span style={{fontSize:22}}>🔥</span>
          <div>
            <div style={{fontSize:16,fontWeight:700,color:C.amber}}>Rede de Gás — Alerta Comgás</div>
            <div style={{fontSize:12,color:C.textDim,marginTop:2}}>{alerts.length} OS em ruas com tubulação de gás</div>
          </div>
        </div>
        <button onClick={onClose} style={{background:"transparent",border:"none",color:C.textDim,fontSize:22,cursor:"pointer",padding:"4px 8px"}}>✕</button>
      </div>

      {/* Resumo por rua */}
      <div style={{padding:"10px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",gap:6,flexWrap:"wrap",background:C.cardAlt}}>
        {byStreet.map(([street,count])=>(
          <span key={street} style={{fontSize:10,padding:"3px 8px",borderRadius:6,background:C.amberBg,color:C.amber,border:"1px solid rgba(245,158,11,0.25)",fontWeight:600}}>
            {street}: {count}
          </span>
        ))}
      </div>

      <div style={{overflowY:"auto",flex:1}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
          <thead><tr style={{background:C.headerBg,position:"sticky",top:0,zIndex:1}}>
            {[{key:"numOS",label:"Nº OS"},{key:"matched",label:"Rua com Gás"},{key:"familia",label:"Família"},{key:"tss",label:"TSS"},{key:"fullAddr",label:"Endereço"}].map(col=>
              <th key={col.key} onClick={()=>toggleSort(col.key)} style={{padding:"10px 12px",textAlign:"left",fontSize:11,fontWeight:700,color:sortCol===col.key?C.accent:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,cursor:"pointer",userSelect:"none"}}>{col.label}{sortCol===col.key?(sortAsc?" ↑":" ↓"):""}</th>
            )}
            <th style={{padding:"10px 12px",textAlign:"center",fontSize:11,fontWeight:700,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>Ações</th>
          </tr></thead>
          <tbody>{sorted.map((a,i)=>(
            <tr key={a.numOS} style={{background:i%2?C.cardAlt:"transparent",borderLeft:`3px solid ${C.amber}`}} onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,fontWeight:600,color:C.accent,fontVariantNumeric:"tabular-nums"}}>{a.numOS}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`}}>
                <span style={{fontSize:11,padding:"2px 8px",borderRadius:6,background:C.amberBg,color:C.amber,border:"1px solid rgba(245,158,11,0.25)",fontWeight:600}}>{a.matched}</span>
              </td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,fontWeight:600}}>{a.familia}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,maxWidth:200,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{a.tss}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,whiteSpace:"nowrap"}}>{a.fullAddr}</td>
              <td style={{padding:"8px 12px",borderBottom:`1px solid ${C.border}`,textAlign:"center",whiteSpace:"nowrap"}}>
                <div style={{display:"flex",gap:4,justifyContent:"center"}}>
                  <button onClick={()=>openComgas(a.searchAddr)}
                    style={{fontSize:10,color:"#fff",fontWeight:600,padding:"4px 10px",borderRadius:6,background:"linear-gradient(135deg,#f59e0b,#d97706)",border:"none",cursor:"pointer"}}>
                    🔥 Comgás
                  </button>
                  <button onClick={()=>onIgnore(a.numOS)}
                    style={{fontSize:10,color:C.textDim,fontWeight:600,padding:"4px 8px",borderRadius:6,background:"transparent",border:`1px solid ${C.border}`,cursor:"pointer"}}>
                    Ignorar
                  </button>
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  </div>;
}

/* ── Carteira View ── */
function CarteiraView({rawRows,sess}){
  // Os robôs cobrem EM RUA (08:30) e Execução (00:30) todo dia. Os botões
  // continuam existindo como reserva, mas só para quem tem pode_importar —
  // e a gravação usa o token do login, não a chave anônima do bundle.
  const podeImportar=!!sess?.perfil?.pode_importar;
  const today=new Date();
  const fmt=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const daysAgo=(n)=>{const d=new Date(today);d.setDate(d.getDate()-n);return fmt(d);};

  const [diaD1,setDiaD1]=useState(daysAgo(1));
  const [diaD2,setDiaD2]=useState(daysAgo(2));
  const [diaD3,setDiaD3]=useState(daysAgo(3));
  const [emRuaData,setEmRuaData]=useState([]);
  const [osD1,setOsD1]=useState([]);
  /* A foto de ONTEM (a carteira do fim do dia anterior), sempre, mesmo
     que o D-1 da tela tenha sido trocado no calendário. É ela que diz o
     que já estava na carteira às 08:30, para a coluna "Na rua 8h30"
     (Bryan, 21/12/2026). null = ainda não leu; [] = não existe foto. */
  const [osOntem,setOsOntem]=useState(null);
  const [osD2,setOsD2]=useState([]);
  const [osD3,setOsD3]=useState([]);
  const [execSet,setExecSet]=useState(new Set()); // "OS|TSS|dia" das execucoes confirmadas
  const [globalTssMap,setGlobalTssMap]=useState({}); // TSS→família de todo histórico
  const [loadingCarteira,setLoadingCarteira]=useState(true);
  const [uploadingEmRua,setUploadingEmRua]=useState(false);
  const [uploadingExec,setUploadingExec]=useState(false);
  const [execInfo,setExecInfo]=useState(null); // {n, ini, fim}
  const [emRuaToast,setEmRuaToast]=useState("");
  const [expandedFrente,setExpandedFrente]=useState(null);
  const [expandedFamilia,setExpandedFamilia]=useState(null);
  const [excludedCarteira,setExcludedCarteira]=useState(new Set());
  const [equipeModal,setEquipeModal]=useState(null); // {frente, equipes:[]}
  const [showAllEquipesModal,setShowAllEquipesModal]=useState(false);
  const [naRuaModal,setNaRuaModal]=useState(null); // {label, rows:[{numero_os,tss,endereco,bairro,equipe}]}
  const emRuaInputRef=useRef();
  const execInputRef=useRef();

  const toggleExcluded=useCallback((name)=>{
    const key=norm(name);
    setExcludedCarteira(prev=>{
      const next=new Set(prev);
      if(next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  },[]);

  const flashEmRua=(msg)=>{setEmRuaToast(msg);setTimeout(()=>setEmRuaToast(""),4000);};

  // Load data
  useEffect(()=>{
    (async()=>{
      setLoadingCarteira(true);
      try{
        const [d3,d2,d1,er,tssMap,exe]=await Promise.all([
          fetchDiarioOS(diaD3),
          fetchDiarioOS(diaD2),
          fetchDiarioOS(diaD1),
          fetchEmRua(fmt(today)),  // EM RUA é sempre do dia atual
          fetchTssToFamiliaMap(),
          fetchExecucao(diaD3,fmt(today)),
        ]);
        // Regra do casamento, medida sobre 20 dias de histórico: o robô puxa o
        // pendente no FIM do dia, então o par OS+TSS que está no snapshot de D e
        // some no de D+1 foi executado em D+1. A janela [D, D+1] cobre os poucos
        // casos de virada (era 202 contra 4 a favor de D+1 em 16/08, e assim
        // em todos os 20 dias medidos).
        setExecSet(new Set(exe.map(r=>osKey(r)+"|"+r.dia)));
        // Filtrar TSS globalmente excluídas de todos os conjuntos
        setOsD3(d3.filter(r=>!isGloballyExcludedTss(r.tss)));
        setOsD2(d2.filter(r=>!isGloballyExcludedTss(r.tss)));
        setOsD1(d1.filter(r=>!isGloballyExcludedTss(r.tss)));
        setEmRuaData(er.filter(r=>!isGloballyExcludedTss(r.tss)));
        setGlobalTssMap(tssMap);
        const ontem=daysAgo(1);
        setOsOntem(diaD1===ontem?d1:await fetchDiarioOS(ontem).catch(()=>[]));
      }catch(e){console.error("Erro carteira:",e);flashEmRua("Erro ao carregar dados: "+e.message);}
      setLoadingCarteira(false);
    })();
  },[diaD1,diaD2,diaD3]);

  // Handle EM RUA file import
  const handleEmRuaFile=useCallback(async(file)=>{
    if(!file)return;
    setUploadingEmRua(true);
    try{
      flashEmRua("Processando EM RUA...");
      const{dia,records}=await parseEmRuaFile(file);
      flashEmRua(`Enviando ${records.length} registros (${fmtDiaFull(dia)})...`);
      const count=await uploadEmRua(dia,records,authHeaders(await tokenFresco(sess)));
      flashEmRua(`EM RUA importado ✓ (${count} registros, dia ${fmtDiaFull(dia)})`);
      // Reload em_rua do dia importado
      const er=await fetchEmRua(dia);
      setEmRuaData(er.filter(r=>!isGloballyExcludedTss(r.tss)));
    }catch(e){flashEmRua("Erro: "+e.message);}
    setUploadingEmRua(false);
  },[diaD1,sess]);

  // Importar relatório de execução (cobre um período inteiro)
  const handleExecFile=useCallback(async(file)=>{
    if(!file)return;
    setUploadingExec(true);
    try{
      flashEmRua("Lendo relatório de execução...");
      const{records,ini,fim,ignoradas}=await parseExecucaoFile(file);
      flashEmRua(`Enviando ${records.length} execuções (${fmtDiaFull(ini)} a ${fmtDiaFull(fim)})...`);
      await uploadExecucao(records,ini,fim,authHeaders(await tokenFresco(sess)));
      flashEmRua(`Execuções importadas ✓ ${records.length} registros${ignoradas?`, ${ignoradas} ignoradas`:""}`);
      const exe=await fetchExecucao(diaD3,fmt(today));
      setExecSet(new Set(exe.map(r=>osKey(r)+"|"+r.dia)));
      setExecInfo({n:records.length,ini,fim});
    }catch(e){flashEmRua("Erro: "+e.message);}
    setUploadingExec(false);
  },[diaD3,sess]);

  // Converter rawRows (pendente_os, campos do Excel) para formato normalizado (D-0)
  const osD0=useMemo(()=>{
    if(!rawRows) return [];
    return rawRows.filter(r=>{
      const tss=String(r["TSS"]||"").trim();
      const fam=String(r["Família"]||"").trim();
      if(!familiaTssVisivel(fam,tss)) return false;
      if(isGloballyExcludedTss(tss)) return false;
      const atc=Number(r["ATC"]);
      if(!VALID_ATCS.includes(atc)) return false;
      return true;
    }).map(r=>({
      numero_os:String(r["Número OS"]||"").trim(),
      familia:String(r["Família"]||"").trim(),
      tss:String(r["TSS"]||"").trim(),
    }));
  },[rawRows]);

  // Compute carteira data by frente/TSS
  const carteiraData=useMemo(()=>{
    /* "Na rua 8h30": o que o Resumo do Dia pôs na rua E estava na carteira
       naquela hora. A carteira das 08:30 não é guardada; o que existe é a
       foto de ontem (fim do dia) e a carteira de agora. Quem está em uma
       das duas estava na carteira de manhã. Por construção a coluna "agora"
       é um pedaço desta, e a diferença é quem saiu durante o dia. */
    const chavesOntem=new Set((osOntem||[]).map(osKey));
    const daManha=(rows,setD0)=>rows.filter(r=>{const k=osKey(r);return setD0.has(k)||chavesOntem.has(k);});
    // Mapa TSS→família: usa globalTssMap (todo histórico) + complementa com D-3/D-2/D-1
    const globalTssToFamilia={...globalTssMap};
    [...osD3,...osD2,...osD1].forEach(r=>{
      if(r.tss&&r.familia) globalTssToFamilia[norm(r.tss)]=r.familia;
    });

    // Divide um conjunto de baixas em executadas x nao executadas.
    // "saiu" = par OS+TSS presente no dia anterior e ausente no seguinte.
    // Se existe execucao confirmada na janela [diaAnt, diaSeg] -> executada.
    // Senao -> encerrada sem execucao (cancelamento, erro de base, etc).
    const splitBaixas=(saiuRows,diaAnt,diaSeg)=>{
      let ex=0;
      const rowsEx=[],rowsNao=[];
      saiuRows.forEach(r=>{
        const k=osKey(r);
        const hit=execSet.has(k+"|"+diaSeg)||execSet.has(k+"|"+diaAnt);
        if(hit){ex++;rowsEx.push(r);}else rowsNao.push(r);
      });
      return{baixas:saiuRows.length,executadas:ex,naoExecutadas:saiuRows.length-ex,rowsEx,rowsNao};
    };

    // PASSO 1: Atribuição exclusiva de equipes — cada equipe pertence a UMA frente
    // Critério: frente com mais OS da equipe; empate → frente com menos equipes no total
    const equipeOsCountByFrente={}; // {equipe: {frente: count}}
    FRENTE_ORDER.forEach(frenteName=>{
      const matchFn=FRENTES[frenteName];
      const frenteFamilias=FRENTE_FAMILIAS[frenteName];
      emRuaData.forEach(r=>{
        const eq=r.equipe;
        if(!eq) return;
        const mappedFamilia=globalTssToFamilia[norm(r.tss||"")]||"";
        if(!matchFn({familia:mappedFamilia,tss:r.tss||"",numero_os:r.numero_os})) return;
        // Não aplicar exclusões aqui — a atribuição é baseada em dados brutos
        if(!equipeOsCountByFrente[eq]) equipeOsCountByFrente[eq]={};
        equipeOsCountByFrente[eq][frenteName]=(equipeOsCountByFrente[eq][frenteName]||0)+1;
      });
    });
    // Contar total de equipes por frente (antes de desempatar) para tiebreaker
    const equipesTotalByFrente={};
    FRENTE_ORDER.forEach(f=>{equipesTotalByFrente[f]=0;});
    Object.keys(equipeOsCountByFrente).forEach(eq=>{
      const counts=equipeOsCountByFrente[eq];
      Object.keys(counts).forEach(f=>{equipesTotalByFrente[f]++;});
    });
    // Atribuir cada equipe à frente com mais OS; empate → frente com menos equipes totais
    const equipeToFrente={}; // {equipe: frenteName}
    Object.entries(equipeOsCountByFrente).forEach(([eq,counts])=>{
      const frentes=Object.entries(counts).sort((a,b)=>{
        if(b[1]!==a[1]) return b[1]-a[1]; // mais OS primeiro
        return (equipesTotalByFrente[a[0]]||0)-(equipesTotalByFrente[b[0]]||0); // menos equipes totais primeiro
      });
      equipeToFrente[eq]=frentes[0][0];
    });

    // PASSO 2: Computar métricas por frente
    return FRENTE_ORDER.map(frenteName=>{
      const matchFn=FRENTES[frenteName];
      const frenteFamilias=FRENTE_FAMILIAS[frenteName];

      // Função para checar se uma OS está excluída
      const isOsExcluded=r=>{
        if(frenteFamilias&&excludedCarteira.has(norm(r.familia||""))) return true;
        if(excludedCarteira.has(norm(r.tss||""))) return true;
        return false;
      };

      // FULL OS sets (para breakdowns com números completos)
      const osD3Frente=osD3.filter(matchFn);
      const osD2Frente=osD2.filter(matchFn);
      const osD1Frente=osD1.filter(matchFn);

      // Coletar numero_os excluídos em QUALQUER dia — se a OS tem família/TSS excluído
      // em D-3, D-2 OU D-1, remove de TODOS os conjuntos para não distorcer novas/executadas
      const excludedOsNumbers=new Set();
      [...osD3Frente,...osD2Frente,...osD1Frente].forEach(r=>{
        if(isOsExcluded(r)) excludedOsNumbers.add(r.numero_os);
      });
      // FILTERED OS sets (excluindo famílias/TSS ocultos) para métricas da frente
      const osD3Filtered=osD3Frente.filter(r=>!excludedOsNumbers.has(osKey(r)));
      const osD2Filtered=osD2Frente.filter(r=>!excludedOsNumbers.has(osKey(r)));
      const osD1Filtered=osD1Frente.filter(r=>!excludedOsNumbers.has(osKey(r)));
      const carteiraD3Count=osD3Filtered.length;
      const setD3Frente=new Set(osD3Filtered.map(osKey));
      const carteiraD2Count=osD2Filtered.length;
      const setD2Frente=new Set(osD2Filtered.map(osKey));
      const setD1Frente=new Set(osD1Filtered.map(osKey));
      // Novas/Exec D-3→D-2
      const novasD3=osD2Filtered.filter(r=>!setD3Frente.has(osKey(r))).length;
      const bxD3=splitBaixas(osD3Filtered.filter(r=>!setD2Frente.has(osKey(r))),diaD3,diaD2);
      const execD3=bxD3.baixas;
      // Novas/Exec D-2→D-1
      const novas=osD1Filtered.filter(r=>!setD2Frente.has(osKey(r))).length;
      const bxD2=splitBaixas(osD2Filtered.filter(r=>!setD1Frente.has(osKey(r))),diaD2,diaD1);
      const executadas=bxD2.baixas;
      const carteiraD1Count=osD1Filtered.length;

      // D-0 (pendente atual — mesmos dados da aba Pendentes)
      const osD0Frente=osD0.filter(matchFn);
      const osD0Filtered=osD0Frente.filter(r=>!excludedOsNumbers.has(osKey(r))&&!isOsExcluded(r));
      const carteiraD0Count=osD0Filtered.length;
      const setD0Frente=new Set(osD0Filtered.map(osKey));

      // EM RUA FILTERED (para métricas da frente)
      const emRuaFrente=emRuaData.filter(r=>{
        const mappedFamilia=globalTssToFamilia[norm(r.tss||"")]||"";
        if(!matchFn({familia:mappedFamilia,tss:r.tss||"",numero_os:r.numero_os})) return false;
        if(frenteFamilias&&excludedCarteira.has(norm(mappedFamilia))) return false;
        if(excludedCarteira.has(norm(r.tss||""))) return false;
        return true;
      });
      // Equipes: apenas as atribuídas exclusivamente a ESTA frente
      const equipesSet=new Set(emRuaFrente.map(r=>r.equipe).filter(eq=>eq&&equipeToFrente[eq]===frenteName));
      const equipes=equipesSet.size;
      const equipesNomes=[...equipesSet].sort();
      const osEmCampo=emRuaFrente.length;
      // Separar EM RUA: OS que estão na Cart. D-0 vs extras
      const naRuaRows=emRuaFrente.filter(r=>setD0Frente.has(osKey(r)));
      const naRuaCarteira=naRuaRows.length;
      const naRuaExtras=osEmCampo-naRuaCarteira;
      const naRuaManhaRows=daManha(emRuaFrente,setD0Frente);
      const pctEmCampo=carteiraD0Count>0?((naRuaCarteira/carteiraD0Count)*100):0;

      // TSS breakdown (for ligação água) — usa dados FULL, marca excluídos
      let tssBreakdown=null;
      if(frenteName==="LIGAÇÃO ÁGUA"){
        tssBreakdown=LIGACAO_AGUA_TSS.map(tssName=>{
          const tssNorm=norm(tssName);
          const excluded=excludedCarteira.has(tssNorm);
          const d3Tss=osD3.filter(r=>norm(r.tss)===tssNorm);
          const d2Tss=osD2.filter(r=>norm(r.tss)===tssNorm);
          const d1Tss=osD1.filter(r=>norm(r.tss)===tssNorm);
          const d3Count=d3Tss.length;
          const d2Count=d2Tss.length;
          const d1Count=d1Tss.length;
          const setD3Tss=new Set(d3Tss.map(osKey));
          const setD2Tss=new Set(d2Tss.map(osKey));
          const setD1Tss=new Set(d1Tss.map(osKey));
          const tssNovasD3=d2Tss.filter(r=>!setD3Tss.has(osKey(r))).length;
          const tBx3=splitBaixas(d3Tss.filter(r=>!setD2Tss.has(osKey(r))),diaD3,diaD2);
          const tssExecD3=tBx3.baixas;
          const tssNovas=d1Tss.filter(r=>!setD2Tss.has(osKey(r))).length;
          const tBx2=splitBaixas(d2Tss.filter(r=>!setD1Tss.has(osKey(r))),diaD2,diaD1);
          const tssExec=tBx2.baixas;
          const d0Tss=osD0.filter(r=>norm(r.tss)===tssNorm);
          const d0Count=d0Tss.length;
          const setD0Tss=new Set(d0Tss.map(osKey));
          const tssEmRua=emRuaData.filter(r=>norm(r.tss)===tssNorm);
          const tssEquipes=new Set(tssEmRua.map(r=>r.equipe).filter(Boolean)).size;
          const tssOsCampo=tssEmRua.length;
          const tssNaRuaRows=tssEmRua.filter(r=>setD0Tss.has(osKey(r)));
          const tssNaRuaCart=tssNaRuaRows.length;
          const tssNaRuaExtras=tssOsCampo-tssNaRuaCart;
          const tssPct=d0Count>0?((tssNaRuaCart/d0Count)*100):0;
          return{tss:tssName,excluded,bx3:tBx3,bx2:tBx2,carteiraD3:d3Count,novasD3:tssNovasD3,execD3:tssExecD3,carteiraD2:d2Count,novas:tssNovas,executadas:tssExec,carteiraD1:d1Count,carteiraD0:d0Count,equipes:tssEquipes,osCampo:tssOsCampo,naRuaCarteira:tssNaRuaCart,naRuaRows:tssNaRuaRows,naRuaExtras:tssNaRuaExtras,...(m=>({naRuaManha:m.length,naRuaManhaRows:m}))(daManha(tssEmRua,setD0Tss)),pctCampo:tssPct};
        }).filter(t=>t.carteiraD3>0||t.carteiraD2>0||t.carteiraD1>0||t.osCampo>0);
      }

      // Família breakdown com TSS aninhado (para frentes com famílias definidas) — usa dados FULL
      let familiaBreakdown=null;
      if(frenteFamilias){
        const tssToFamilia={};
        [...osD3Frente,...osD2Frente,...osD1Frente].forEach(r=>{
          if(r.tss&&r.familia) tssToFamilia[norm(r.tss)]=norm(r.familia);
        });

        familiaBreakdown=frenteFamilias.map(famName=>{
          const famNorm=norm(famName);
          const famExcluded=excludedCarteira.has(famNorm);
          const d3Fam=osD3.filter(r=>norm(r.familia)===famNorm);
          const d2Fam=osD2.filter(r=>norm(r.familia)===famNorm);
          const d1Fam=osD1.filter(r=>norm(r.familia)===famNorm);
          const d3Count=d3Fam.length;
          const d2Count=d2Fam.length;
          const d1Count=d1Fam.length;
          const setD3Fam=new Set(d3Fam.map(osKey));
          const setD2Fam=new Set(d2Fam.map(osKey));
          const setD1Fam=new Set(d1Fam.map(osKey));
          const famNovasD3=d2Fam.filter(r=>!setD3Fam.has(osKey(r))).length;
          const fBx3=splitBaixas(d3Fam.filter(r=>!setD2Fam.has(osKey(r))),diaD3,diaD2);
          const famExecD3=fBx3.baixas;
          const famNovas=d1Fam.filter(r=>!setD2Fam.has(osKey(r))).length;
          const fBx2=splitBaixas(d2Fam.filter(r=>!setD1Fam.has(osKey(r))),diaD2,diaD1);
          const famExec=fBx2.baixas;
          const d0Fam=osD0.filter(r=>norm(r.familia)===famNorm);
          const d0Count=d0Fam.length;
          const setD0Fam=new Set(d0Fam.map(osKey));
          const emRuaFam=emRuaData.filter(r=>{
            const tFam=tssToFamilia[norm(r.tss||"")];
            return tFam===famNorm;
          });
          const famEquipes=new Set(emRuaFam.map(r=>r.equipe).filter(Boolean)).size;
          const famOsCampo=emRuaFam.length;
          const famNaRuaRows=emRuaFam.filter(r=>setD0Fam.has(osKey(r)));
          const famNaRuaCart=famNaRuaRows.length;
          const famNaRuaExtras=famOsCampo-famNaRuaCart;
          const famPct=d0Count>0?((famNaRuaCart/d0Count)*100):0;

          // TSS dentro desta família
          const tssSet=new Set();
          [...d3Fam,...d2Fam,...d1Fam,...emRuaFam].forEach(r=>{if(r.tss)tssSet.add(norm(r.tss));});
          const tssNames=[...tssSet].sort();
          const famTssBreakdown=tssNames.map(tssNorm=>{
            const tssExcluded=famExcluded||excludedCarteira.has(tssNorm);
            const d3Tss=d3Fam.filter(r=>norm(r.tss)===tssNorm);
            const d2Tss=d2Fam.filter(r=>norm(r.tss)===tssNorm);
            const d1Tss=d1Fam.filter(r=>norm(r.tss)===tssNorm);
            const td3=d3Tss.length;
            const td2=d2Tss.length;
            const td1=d1Tss.length;
            const sD3=new Set(d3Tss.map(osKey));
            const sD2=new Set(d2Tss.map(osKey));
            const sD1=new Set(d1Tss.map(osKey));
            const tNovasD3=d2Tss.filter(r=>!sD3.has(osKey(r))).length;
            const nBx3=splitBaixas(d3Tss.filter(r=>!sD2.has(osKey(r))),diaD3,diaD2);
            const tExecD3=nBx3.baixas;
            const tNovas=d1Tss.filter(r=>!sD2.has(osKey(r))).length;
            const nBx2=splitBaixas(d2Tss.filter(r=>!sD1.has(osKey(r))),diaD2,diaD1);
            const tExec=nBx2.baixas;
            const td0Tss=d0Fam.filter(r=>norm(r.tss)===tssNorm);
            const td0=td0Tss.length;
            const sD0=new Set(td0Tss.map(osKey));
            const tEmRua=emRuaFam.filter(r=>norm(r.tss||"")===tssNorm);
            const tEquipes=new Set(tEmRua.map(r=>r.equipe).filter(Boolean)).size;
            const tOsCampo=tEmRua.length;
            const tNaRuaRows=tEmRua.filter(r=>sD0.has(osKey(r)));
            const tNaRuaCart=tNaRuaRows.length;
            const tNaRuaExtras=tOsCampo-tNaRuaCart;
            const tPct=td0>0?((tNaRuaCart/td0)*100):0;
            const origRec=[...d2Fam,...d1Fam,...emRuaFam].find(r=>norm(r.tss)===tssNorm);
            const tssLabel=origRec?origRec.tss:tssNorm;
            return{tss:tssLabel,excluded:tssExcluded,bx3:nBx3,bx2:nBx2,carteiraD3:td3,novasD3:tNovasD3,execD3:tExecD3,carteiraD2:td2,novas:tNovas,executadas:tExec,carteiraD1:td1,carteiraD0:td0,equipes:tEquipes,osCampo:tOsCampo,naRuaCarteira:tNaRuaCart,naRuaRows:tNaRuaRows,naRuaExtras:tNaRuaExtras,...(m=>({naRuaManha:m.length,naRuaManhaRows:m}))(daManha(tEmRua,sD0)),pctCampo:tPct};
          }).filter(t=>t.carteiraD3>0||t.carteiraD2>0||t.carteiraD1>0||t.osCampo>0);

          return{familia:famName,excluded:famExcluded,bx3:fBx3,bx2:fBx2,carteiraD3:d3Count,novasD3:famNovasD3,execD3:famExecD3,carteiraD2:d2Count,novas:famNovas,executadas:famExec,carteiraD1:d1Count,carteiraD0:d0Count,equipes:famEquipes,osCampo:famOsCampo,naRuaCarteira:famNaRuaCart,naRuaRows:famNaRuaRows,naRuaExtras:famNaRuaExtras,...(m=>({naRuaManha:m.length,naRuaManhaRows:m}))(daManha(emRuaFam,setD0Fam)),pctCampo:famPct,tssBreakdown:famTssBreakdown};
        }).filter(f=>f.carteiraD3>0||f.carteiraD2>0||f.carteiraD1>0||f.osCampo>0);
      }

      return{frente:frenteName,bx3:bxD3,bx2:bxD2,carteiraD3:carteiraD3Count,novasD3,execD3,carteiraD2:carteiraD2Count,novas,executadas,carteiraD1:carteiraD1Count,carteiraD0:carteiraD0Count,equipes,equipesNomes,osCampo:osEmCampo,naRuaCarteira,naRuaRows,naRuaExtras,naRuaManha:naRuaManhaRows.length,naRuaManhaRows,pctCampo:pctEmCampo,tssBreakdown,familiaBreakdown};
    });
  },[osD3,osD2,osD1,osD0,osOntem,emRuaData,excludedCarteira,globalTssMap,execSet,diaD3,diaD2,diaD1]);

  // Totals
  const totals=useMemo(()=>carteiraData.reduce((acc,r)=>({
    carteiraD3:acc.carteiraD3+r.carteiraD3,novasD3:acc.novasD3+r.novasD3,execD3:acc.execD3+r.execD3,
    ex3:acc.ex3+(r.bx3?.executadas||0),ne3:acc.ne3+(r.bx3?.naoExecutadas||0),
    ex2:acc.ex2+(r.bx2?.executadas||0),ne2:acc.ne2+(r.bx2?.naoExecutadas||0),
    carteiraD2:acc.carteiraD2+r.carteiraD2,novas:acc.novas+r.novas,executadas:acc.executadas+r.executadas,
    carteiraD1:acc.carteiraD1+r.carteiraD1,carteiraD0:acc.carteiraD0+r.carteiraD0,equipes:acc.equipes+r.equipes,
    osCampo:acc.osCampo+r.osCampo,naRuaCarteira:acc.naRuaCarteira+r.naRuaCarteira,naRuaExtras:acc.naRuaExtras+r.naRuaExtras,
    naRuaManha:acc.naRuaManha+(r.naRuaManha||0),
  }),{naRuaManha:0,carteiraD3:0,novasD3:0,execD3:0,ex3:0,ne3:0,ex2:0,ne2:0,carteiraD2:0,novas:0,executadas:0,carteiraD1:0,carteiraD0:0,equipes:0,osCampo:0,naRuaCarteira:0,naRuaExtras:0}),[carteiraData]);
  const semFotoOntem=Array.isArray(osOntem)&&osOntem.length===0;
  const totalPct=totals.carteiraD0>0?((totals.naRuaCarteira/totals.carteiraD0)*100):0;

  // Celula dividida "executadas / nao executadas" da coluna Baixas.
  // O total continua sendo o que fecha a conta da carteira; o split so
  // diz quanto daquilo teve execucao confirmada no relatorio.
  const Baixa=({bx,fs=12,onOpen})=>{
    if(!bx||!bx.baixas) return <span style={{color:C.textDim}}>0</span>;
    return <span onClick={onOpen?e=>{e.stopPropagation();onOpen();}:undefined}
      style={{cursor:onOpen?"pointer":"default",fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>
      <span style={{color:C.green,fontWeight:700,fontSize:fs}}>{bx.executadas}</span>
      <span style={{color:C.textDim,fontSize:fs-2,margin:"0 2px"}}>/</span>
      <span style={{color:bx.naoExecutadas>0?C.red:C.textDim,fontWeight:600,fontSize:fs-1}}>{bx.naoExecutadas}</span>
    </span>;
  };

  const cellStyle={padding:"8px 4px",borderBottom:`1px solid ${C.border}`,textAlign:"center",fontVariantNumeric:"tabular-nums",fontSize:12};
  const hdrCell={padding:"6px 3px",textAlign:"center",fontSize:9,fontWeight:700,color:C.textDim,textTransform:"uppercase",letterSpacing:0.3,borderBottom:`2px solid rgba(100,116,139,0.4)`,whiteSpace:"nowrap"};
  // Divisores espessos entre grupos de colunas
  const colDiv="2px solid rgba(100,116,139,0.4)";
  // Tints sutis por grupo (dark theme friendly)
  const grpD3={bg:"rgba(148,163,184,0.04)",hdr:"rgba(148,163,184,0.10)"};
  const grpMov1={bg:"rgba(220,80,80,0.04)",hdr:"rgba(220,80,80,0.10)"}; // D-3→D-2
  const grpMov2={bg:"rgba(245,158,11,0.04)",hdr:"rgba(245,158,11,0.10)"}; // D-2→D-1
  const grpCampo={bg:"rgba(16,185,129,0.04)",hdr:"rgba(16,185,129,0.10)"};

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    {/* Toast */}
    {emRuaToast&&<div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",zIndex:2000,padding:"10px 24px",borderRadius:10,fontSize:13,fontWeight:600,maxWidth:"90vw",wordBreak:"break-word",background:emRuaToast.includes("Erro")?"rgba(239,68,68,0.15)":"rgba(16,185,129,0.15)",color:emRuaToast.includes("Erro")?C.red:C.green,border:`1px solid ${emRuaToast.includes("Erro")?C.redBorder:C.greenBorder}`,backdropFilter:"blur(8px)",animation:"fadeIn 0.2s ease"}}>{emRuaToast}</div>}

    {/* Header com seleção de datas e importação */}
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"12px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:16,flexWrap:"wrap",gap:10}}>
      <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
        <span style={{fontSize:12,color:C.textDim,fontWeight:600}}>D-3:</span>
        <input type="date" value={diaD3} onChange={e=>setDiaD3(e.target.value)} style={dateInputStyle}/>
        <span style={{fontSize:12,color:C.textDim,fontWeight:600}}>D-2:</span>
        <input type="date" value={diaD2} onChange={e=>setDiaD2(e.target.value)} style={dateInputStyle}/>
        <span style={{fontSize:12,color:C.textDim,fontWeight:600}}>D-1:</span>
        <input type="date" value={diaD1} onChange={e=>setDiaD1(e.target.value)} style={dateInputStyle}/>
      </div>
      <div style={{display:"flex",gap:8,alignItems:"center"}}>
        <span style={{fontSize:11,color:C.textDim}}>Execuções: {execSet.size>0?<span style={{color:C.green,fontWeight:600}}>{execSet.size}</span>:<span style={{color:C.amber}}>não importado</span>}</span>
        <span style={{fontSize:11,color:C.textDim}}>EM RUA: {emRuaData.length>0?<span style={{color:C.green,fontWeight:600}}>{emRuaData.length} OS</span>:<span style={{color:C.amber}}>não importado</span>}</span>
        {podeImportar&&<><input ref={emRuaInputRef} type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>{handleEmRuaFile(e.target.files[0]);e.target.value="";}}/>
        <button onClick={()=>emRuaInputRef.current?.click()} disabled={uploadingEmRua}
          style={{fontSize:12,color:"#fff",fontWeight:600,padding:"6px 16px",borderRadius:8,background:uploadingEmRua?"#475569":"linear-gradient(135deg,#3b82f6,#6366f1)",border:"none",cursor:uploadingEmRua?"wait":"pointer",display:"flex",alignItems:"center",gap:6}}>
          {uploadingEmRua?"Importando...":"📥 Importar EM RUA"}
        </button>
        <input ref={execInputRef} type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>{handleExecFile(e.target.files[0]);e.target.value="";}}/>
        <button onClick={()=>execInputRef.current?.click()} disabled={uploadingExec}
          title="Relatório Dados Operacionais — pode cobrir um mês inteiro; reimportar o mesmo período substitui, não duplica"
          style={{fontSize:12,color:"#fff",fontWeight:600,padding:"6px 16px",borderRadius:8,background:uploadingExec?"#475569":"linear-gradient(135deg,#10b981,#059669)",border:"none",cursor:uploadingExec?"wait":"pointer",display:"flex",alignItems:"center",gap:6}}>
          {uploadingExec?"Importando...":"✅ Importar Execução"}
        </button></>}
      </div>
    </div>

    {/* Summary cards */}
    <div style={{display:"flex",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <SummaryCard label={`Cart. ${fmtDiaShort(diaD3)}`} value={totals.carteiraD3} color={C.accent} icon="📋"/>
      <SummaryCard label={`Cart. ${fmtDiaShort(diaD2)}`} value={totals.carteiraD2} color={C.accent} icon="📊"/>
      <SummaryCard label={`Cart. ${fmtDiaShort(diaD1)}`} value={totals.carteiraD1} color={C.accent} icon="📈"/>
      <SummaryCard label="Cart. Atual" value={totals.carteiraD0} color="#6366f1" icon="📌"/>
    </div>
    <div style={{display:"flex",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <SummaryCard label="Equipes" value={totals.equipes} color="#8b5cf6" icon="👷" onClick={()=>setShowAllEquipesModal(true)}/>
      <SummaryCard label="Na Rua" value={totals.naRuaCarteira} color={C.green} icon="🚧" onClick={()=>{const allRows=carteiraData.flatMap(r=>r.naRuaRows||[]);if(allRows.length>0)setNaRuaModal({label:"TOTAL",rows:allRows});}}/>
      <div style={{flex:1,minWidth:120,background:C.card,borderRadius:14,padding:"16px 18px",border:`1px solid ${C.border}`,display:"flex",flexDirection:"column",gap:4}}>
        <span style={{fontSize:11,color:C.textDim,letterSpacing:0.5,textTransform:"uppercase"}}>% em Campo</span>
        <div style={{display:"flex",alignItems:"baseline",gap:6}}>
          <span style={{fontSize:28,fontWeight:800,color:totalPct>=70?C.green:totalPct>=40?C.amber:C.red,fontVariantNumeric:"tabular-nums"}}>{totalPct.toFixed(1)}%</span>
        </div>
      </div>
    </div>

    {/* Equipe Modal */}
    {equipeModal&&<div onClick={()=>setEquipeModal(null)} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",animation:"fadeIn 0.15s ease"}}>
      <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,padding:"24px 28px",minWidth:280,maxWidth:420,maxHeight:"70vh",display:"flex",flexDirection:"column",gap:12,boxShadow:"0 20px 60px rgba(0,0,0,0.5)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <h3 style={{margin:0,fontSize:16,fontWeight:700}}>Equipes — {equipeModal.frente}</h3>
          <button onClick={()=>setEquipeModal(null)} style={{background:"none",border:"none",color:C.textDim,fontSize:20,cursor:"pointer",padding:"0 4px",lineHeight:1}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1}}>
          {equipeModal.equipes.length===0?<p style={{color:C.textDim,fontSize:13,margin:0}}>Nenhuma equipe em campo</p>:
          equipeModal.equipes.map((eq,i)=><div key={i} style={{padding:"8px 12px",borderRadius:8,background:i%2?"rgba(15,23,42,0.4)":"transparent",fontSize:13,fontWeight:500,color:C.text}}>{eq}</div>)}
        </div>
        <div style={{fontSize:11,color:C.textDim,textAlign:"right"}}>{equipeModal.equipes.length} equipe{equipeModal.equipes.length!==1?"s":""}</div>
      </div>
    </div>}

    {/* Modal Todas as Equipes (por frente) */}
    {showAllEquipesModal&&<div onClick={()=>setShowAllEquipesModal(false)} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",animation:"fadeIn 0.15s ease"}}>
      <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,padding:"24px 28px",minWidth:340,maxWidth:520,maxHeight:"80vh",display:"flex",flexDirection:"column",gap:16,boxShadow:"0 20px 60px rgba(0,0,0,0.5)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <h3 style={{margin:0,fontSize:16,fontWeight:700}}>Todas as Equipes ({totals.equipes})</h3>
          <button onClick={()=>setShowAllEquipesModal(false)} style={{background:"none",border:"none",color:C.textDim,fontSize:20,cursor:"pointer",padding:"0 4px",lineHeight:1}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1}}>
          {carteiraData.filter(r=>r.equipesNomes&&r.equipesNomes.length>0).map(r=>
            <div key={r.frente} style={{marginBottom:12}}>
              <div style={{fontSize:12,fontWeight:700,color:"#8b5cf6",textTransform:"uppercase",letterSpacing:0.5,marginBottom:6,paddingBottom:4,borderBottom:`1px solid ${C.border}`}}>{r.frente} ({r.equipesNomes.length})</div>
              {r.equipesNomes.map((eq,i)=>
                <div key={i} style={{padding:"6px 12px",fontSize:13,color:C.text,background:i%2?"rgba(15,23,42,0.4)":"transparent",borderRadius:6}}>{eq}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>}

    {/* Modal Na Rua (OS em campo) */}
    {naRuaModal&&<div onClick={()=>setNaRuaModal(null)} style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.6)",backdropFilter:"blur(4px)",display:"flex",alignItems:"center",justifyContent:"center",animation:"fadeIn 0.15s ease"}}>
      <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,padding:"24px 28px",minWidth:360,maxWidth:"90vw",width:700,maxHeight:"80vh",display:"flex",flexDirection:"column",gap:12,boxShadow:"0 20px 60px rgba(0,0,0,0.5)"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <h3 style={{margin:0,fontSize:16,fontWeight:700}}>Na Rua — {naRuaModal.label} <span style={{fontSize:13,fontWeight:400,color:C.textDim}}>({naRuaModal.rows.length} OS{naRuaModal.agora?` · ${naRuaModal.rows.filter(r=>!naRuaModal.agora.has(osKey(r))).length} já saíram da carteira`:""})</span></h3>
          <button onClick={()=>setNaRuaModal(null)} style={{background:"none",border:"none",color:C.textDim,fontSize:20,cursor:"pointer",padding:"0 4px",lineHeight:1}}>✕</button>
        </div>
        <div style={{overflowY:"auto",flex:1}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
            <thead><tr style={{background:C.headerBg}}>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>Nº OS</th>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>TSS</th>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>Endereço</th>
              <th style={{padding:"8px 10px",textAlign:"left",color:C.textDim,fontWeight:700,fontSize:10,textTransform:"uppercase",borderBottom:`2px solid ${C.border}`}}>Equipe</th>
            </tr></thead>
            <tbody>{naRuaModal.rows.map((r,i)=><tr key={i} style={{background:i%2?"rgba(15,23,42,0.4)":"transparent"}}>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:C.text,fontWeight:600,whiteSpace:"nowrap"}}>{r.numero_os}{naRuaModal.agora&&!naRuaModal.agora.has(osKey(r))&&<span style={{marginLeft:6,fontSize:9,fontWeight:700,color:C.green,border:`1px solid ${C.greenBorder}`,borderRadius:4,padding:"0 4px"}}>saiu</span>}</td>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,fontSize:11}}>{r.tss||"—"}</td>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:C.textMuted,fontSize:11}}>{[r.endereco,r.bairro].filter(Boolean).join(", ")||"—"}</td>
              <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,color:"#8b5cf6",fontWeight:600,fontSize:11,whiteSpace:"nowrap"}}>{r.equipe||"—"}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>}

    {loadingCarteira?<div style={{padding:40,textAlign:"center",color:C.textDim}}>Carregando dados da carteira...</div>:
    <div style={{background:C.card,borderRadius:RAIO,border:`1px solid ${C.border}`,overflow:"hidden"}}>
      <div>
        <table style={{width:"100%",borderCollapse:"collapse",tableLayout:"fixed"}}>
          <colgroup>
            <col style={{width:"14%"}}/>
            <col style={{width:"6.5%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"5.5%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"8%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"7%"}}/>
            <col style={{width:"6%"}}/>
            <col style={{width:"7%"}}/>
          </colgroup>
          <thead><tr style={{background:C.headerBg}}>
            <th style={{...hdrCell,textAlign:"left",paddingLeft:10,borderRight:colDiv}}>Frente / TSS</th>
            <th style={{...hdrCell,background:grpD3.hdr,borderRight:colDiv}}>Cart. {fmtDiaShort(diaD3)}</th>
            <th style={{...hdrCell,background:grpMov1.hdr}}>Novas</th>
            <th style={{...hdrCell,background:grpMov1.hdr}}>Baixas<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>exec / não</span></th>
            <th style={{...hdrCell,background:grpMov1.hdr,borderRight:colDiv}}>Cart. {fmtDiaShort(diaD2)}</th>
            <th style={{...hdrCell,background:grpMov2.hdr}}>Novas</th>
            <th style={{...hdrCell,background:grpMov2.hdr}}>Baixas<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>exec / não</span></th>
            <th style={{...hdrCell,background:grpMov2.hdr,borderRight:colDiv}}>Cart. {fmtDiaShort(diaD1)}</th>
            <th style={{...hdrCell,background:"rgba(99,102,241,0.10)",borderRight:colDiv}}>Cart. Atual</th>
            <th style={{...hdrCell,background:grpCampo.hdr}}>Equipes</th>
            <th style={{...hdrCell,background:grpCampo.hdr}} title={semFotoOntem?"Não existe a foto da carteira de ontem: esta coluna só sabe o que ainda está na carteira, e fica igual à de agora.":"O que o Resumo do Dia das 08:30 pôs na rua e estava na carteira naquela hora. Não muda durante o dia."}>Na Rua<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>8h30{semFotoOntem?" ⚠":""}</span></th>
            <th style={{...hdrCell,background:grpCampo.hdr}} title="Os da coluna 8h30 que ainda estão na carteira. Cai conforme os serviços são baixados e saem dela (a carteira é lida de hora em hora).">Na Rua<br/><span style={{fontSize:7,opacity:.75,letterSpacing:0}}>agora</span></th>
            <th style={{...hdrCell,background:grpCampo.hdr}}>% Campo</th>
          </tr></thead>
          <tbody>
            {carteiraData.map((row,i)=>{
              const hasFamilias=!!row.familiaBreakdown;
              const hasTssOnly=!!row.tssBreakdown&&!hasFamilias;
              const hasChildren=hasFamilias||hasTssOnly;
              const expanded=expandedFrente===row.frente;
              return <React.Fragment key={row.frente}>
                <tr style={{background:i%2?C.cardAlt:"transparent",cursor:hasChildren?"pointer":"default"}}
                  onClick={()=>{if(hasChildren){setExpandedFrente(expanded?null:row.frente);if(expanded)setExpandedFamilia(null);}}}
                  onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
                  <td style={{padding:"12px 16px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontWeight:700,fontSize:14}}>
                    <div style={{display:"flex",alignItems:"center",gap:8}}>
                      {hasChildren&&<span style={{fontSize:10,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:expanded?"rotate(90deg)":"rotate(0deg)"}}>▶</span>}
                      {row.frente}
                    </div>
                  </td>
                  <td style={{...cellStyle,background:grpD3.bg,borderRight:colDiv}}>{row.carteiraD3}</td>
                  <td style={{...cellStyle,background:grpMov1.bg,color:row.novasD3>0?C.amber:C.textDim,fontWeight:row.novasD3>0?700:400}}>{row.novasD3>0?"+"+row.novasD3:"0"}</td>
                  <td style={{...cellStyle,background:grpMov1.bg}}><Baixa bx={row.bx3}/></td>
                  <td style={{...cellStyle,background:grpMov1.bg,fontWeight:700,borderRight:colDiv}}>{row.carteiraD2}</td>
                  <td style={{...cellStyle,background:grpMov2.bg,color:row.novas>0?C.amber:C.textDim,fontWeight:row.novas>0?700:400}}>{row.novas>0?"+"+row.novas:"0"}</td>
                  <td style={{...cellStyle,background:grpMov2.bg}}><Baixa bx={row.bx2}/></td>
                  <td style={{...cellStyle,background:grpMov2.bg,fontWeight:700,borderRight:colDiv}}>{row.carteiraD1}</td>
                  <td style={{...cellStyle,background:"rgba(99,102,241,0.04)",fontWeight:700,color:"#6366f1",borderRight:colDiv}}>{row.carteiraD0}</td>
                  <td onClick={e=>{e.stopPropagation();if(row.equipesNomes&&row.equipesNomes.length>0)setEquipeModal({frente:row.frente,equipes:row.equipesNomes});}}
                    style={{...cellStyle,background:grpCampo.bg,color:"#8b5cf6",fontWeight:600,cursor:row.equipes>0?"pointer":"default",textDecoration:row.equipes>0?"underline":"none",textUnderlineOffset:3}}>{row.equipes||"—"}</td>
<td onClick={e=>{e.stopPropagation();if(row.naRuaManhaRows&&row.naRuaManhaRows.length>0)setNaRuaModal({label:row.frente+" — 8h30",rows:row.naRuaManhaRows,agora:new Set((row.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,color:C.textMuted,background:grpCampo.bg,fontWeight:600,cursor:row.naRuaManha>0?"pointer":"default",textDecoration:row.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{row.naRuaManha||"—"}</td>
                  <td onClick={e=>{e.stopPropagation();if(row.naRuaRows&&row.naRuaRows.length>0)setNaRuaModal({label:row.frente,rows:row.naRuaRows});}}
                    style={{...cellStyle,background:grpCampo.bg,color:C.green,fontWeight:600,cursor:row.naRuaCarteira>0?"pointer":"default",textDecoration:row.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{row.naRuaCarteira||"—"}</td>
                  <td style={{...cellStyle,background:grpCampo.bg}}>
                    <span style={{padding:"3px 10px",borderRadius:6,fontSize:12,fontWeight:700,
                      color:row.pctCampo>=70?C.green:row.pctCampo>=40?C.amber:C.red,
                      background:row.pctCampo>=70?C.greenBg:row.pctCampo>=40?C.amberBg:C.redBg,
                      border:`1px solid ${row.pctCampo>=70?C.greenBorder:row.pctCampo>=40?"rgba(245,158,11,0.25)":C.redBorder}`
                    }}>{row.pctCampo.toFixed(1)}%</span>
                  </td>
                </tr>
                {/* LIGAÇÃO ÁGUA: sub-rows por TSS (nível 2) */}
                {expanded&&hasTssOnly&&row.tssBreakdown.map((t,j)=>
                  <tr key={t.tss} style={{background:"rgba(15,23,42,0.5)",opacity:t.excluded?0.4:1}}>
                    <td onClick={e=>{e.stopPropagation();toggleExcluded(t.tss);}}
                      style={{padding:"8px 16px 8px 44px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontSize:12,color:C.textMuted,cursor:"pointer",textDecoration:t.excluded?"line-through":"none",userSelect:"none"}}
                      title={t.excluded?"Clique para incluir":"Clique para excluir"}>{t.tss}</td>
                    <td style={{...cellStyle,fontSize:11,color:C.textMuted,background:grpD3.bg,borderRight:colDiv}}>{t.carteiraD3}</td>
                    <td style={{...cellStyle,fontSize:11,color:t.novasD3>0?C.amber:C.textDim,background:grpMov1.bg}}>{t.novasD3>0?"+"+t.novasD3:"0"}</td>
                    <td style={{...cellStyle,fontSize:11,background:grpMov1.bg}}><Baixa bx={t.bx3} fs={10}/></td>
                    <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov1.bg,borderRight:colDiv}}>{t.carteiraD2}</td>
                    <td style={{...cellStyle,fontSize:11,color:t.novas>0?C.amber:C.textDim,background:grpMov2.bg}}>{t.novas>0?"+"+t.novas:"0"}</td>
                    <td style={{...cellStyle,fontSize:11,background:grpMov2.bg}}><Baixa bx={t.bx2} fs={10}/></td>
                    <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov2.bg,borderRight:colDiv}}>{t.carteiraD1}</td>
                    <td style={{...cellStyle,fontSize:11,fontWeight:600,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{t.carteiraD0}</td>
                    <td style={{...cellStyle,fontSize:11,color:"#8b5cf6",background:grpCampo.bg}}>{t.equipes||"—"}</td>
                    <td onClick={e=>{e.stopPropagation();if(t.naRuaManhaRows&&t.naRuaManhaRows.length>0)setNaRuaModal({label:t.tss+" — 8h30",rows:t.naRuaManhaRows,agora:new Set((t.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,fontSize:11,color:C.textMuted,background:grpCampo.bg,cursor:t.naRuaManha>0?"pointer":"default",textDecoration:t.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaManha||"—"}</td>
                    <td onClick={e=>{e.stopPropagation();if(t.naRuaRows&&t.naRuaRows.length>0)setNaRuaModal({label:t.tss,rows:t.naRuaRows});}}
                      style={{...cellStyle,fontSize:11,color:C.green,background:grpCampo.bg,cursor:t.naRuaCarteira>0?"pointer":"default",textDecoration:t.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaCarteira||"—"}</td>
                    <td style={{...cellStyle,fontSize:11,background:grpCampo.bg}}>
                      <span style={{padding:"2px 6px",borderRadius:5,fontSize:10,fontWeight:600,
                        color:t.pctCampo>=70?C.green:t.pctCampo>=40?C.amber:C.red,
                        background:t.pctCampo>=70?C.greenBg:t.pctCampo>=40?C.amberBg:C.redBg,
                      }}>{t.pctCampo.toFixed(1)}%</span>
                    </td>
                  </tr>
                )}
                {/* Frentes com famílias: sub-rows por Família (nível 2) com TSS aninhado (nível 3) */}
                {expanded&&hasFamilias&&row.familiaBreakdown.map((fam,fi)=>{
                  const famExpanded=expandedFamilia===fam.familia;
                  const hasTss=fam.tssBreakdown&&fam.tssBreakdown.length>0;
                  return <React.Fragment key={fam.familia}>
                    <tr style={{background:"rgba(15,23,42,0.5)",cursor:hasTss?"pointer":"default",opacity:fam.excluded?0.4:1}}
                      onClick={e=>{e.stopPropagation();if(hasTss)setExpandedFamilia(famExpanded?null:fam.familia);}}
                      onMouseEnter={e=>(e.currentTarget.style.background="rgba(30,41,59,0.7)")} onMouseLeave={e=>(e.currentTarget.style.background="rgba(15,23,42,0.5)")}>
                      <td style={{padding:"8px 16px 8px 36px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontSize:13,fontWeight:600,color:C.text}}>
                        <div style={{display:"flex",alignItems:"center",gap:6}}>
                          {hasTss&&<span style={{fontSize:9,color:C.textDim,transition:"transform 0.15s",display:"inline-block",transform:famExpanded?"rotate(90deg)":"rotate(0deg)"}}>▶</span>}
                          <span onClick={e=>{e.stopPropagation();toggleExcluded(fam.familia);}}
                            style={{cursor:"pointer",textDecoration:fam.excluded?"line-through":"none",userSelect:"none"}}
                            title={fam.excluded?"Clique para incluir":"Clique para excluir"}>{fam.familia}</span>
                        </div>
                      </td>
                      <td style={{...cellStyle,fontSize:11,background:grpD3.bg,borderRight:colDiv}}>{fam.carteiraD3}</td>
                      <td style={{...cellStyle,fontSize:11,color:fam.novasD3>0?C.amber:C.textDim,background:grpMov1.bg}}>{fam.novasD3>0?"+"+fam.novasD3:"0"}</td>
                      <td style={{...cellStyle,fontSize:11,background:grpMov1.bg}}><Baixa bx={fam.bx3} fs={10}/></td>
                      <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov1.bg,borderRight:colDiv}}>{fam.carteiraD2}</td>
                      <td style={{...cellStyle,fontSize:11,color:fam.novas>0?C.amber:C.textDim,background:grpMov2.bg}}>{fam.novas>0?"+"+fam.novas:"0"}</td>
                      <td style={{...cellStyle,fontSize:11,background:grpMov2.bg}}><Baixa bx={fam.bx2} fs={10}/></td>
                      <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov2.bg,borderRight:colDiv}}>{fam.carteiraD1}</td>
                      <td style={{...cellStyle,fontSize:11,fontWeight:600,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{fam.carteiraD0}</td>
                      <td style={{...cellStyle,fontSize:12,color:"#8b5cf6",background:grpCampo.bg}}>{fam.equipes||"—"}</td>
                      <td onClick={e=>{e.stopPropagation();if(fam.naRuaManhaRows&&fam.naRuaManhaRows.length>0)setNaRuaModal({label:fam.familia+" — 8h30",rows:fam.naRuaManhaRows,agora:new Set((fam.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,fontSize:12,color:C.textMuted,background:grpCampo.bg,cursor:fam.naRuaManha>0?"pointer":"default",textDecoration:fam.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{fam.naRuaManha||"—"}</td>
                      <td onClick={e=>{e.stopPropagation();if(fam.naRuaRows&&fam.naRuaRows.length>0)setNaRuaModal({label:fam.familia,rows:fam.naRuaRows});}}
                        style={{...cellStyle,fontSize:12,color:C.green,background:grpCampo.bg,cursor:fam.naRuaCarteira>0?"pointer":"default",textDecoration:fam.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{fam.naRuaCarteira||"—"}</td>
                      <td style={{...cellStyle,fontSize:12,background:grpCampo.bg}}>
                        <span style={{padding:"2px 8px",borderRadius:5,fontSize:11,fontWeight:600,
                          color:fam.pctCampo>=70?C.green:fam.pctCampo>=40?C.amber:C.red,
                          background:fam.pctCampo>=70?C.greenBg:fam.pctCampo>=40?C.amberBg:C.redBg,
                        }}>{fam.pctCampo.toFixed(1)}%</span>
                      </td>
                    </tr>
                    {/* Nível 3: TSS dentro da família */}
                    {famExpanded&&fam.tssBreakdown&&fam.tssBreakdown.map(t=>
                      <tr key={t.tss} style={{background:"rgba(10,15,30,0.6)",opacity:t.excluded?0.4:1}}>
                        <td onClick={e=>{e.stopPropagation();toggleExcluded(t.tss);}}
                          style={{padding:"6px 16px 6px 64px",borderBottom:`1px solid ${C.border}`,borderRight:colDiv,fontSize:11,color:C.textDim,cursor:"pointer",textDecoration:t.excluded?"line-through":"none",userSelect:"none"}}
                          title={t.excluded?"Clique para incluir":"Clique para excluir"}>{t.tss}</td>
                        <td style={{...cellStyle,fontSize:11,color:C.textDim,background:grpD3.bg,borderRight:colDiv}}>{t.carteiraD3}</td>
                        <td style={{...cellStyle,fontSize:11,color:t.novasD3>0?C.amber:C.textDim,background:grpMov1.bg}}>{t.novasD3>0?"+"+t.novasD3:"0"}</td>
                        <td style={{...cellStyle,fontSize:11,background:grpMov1.bg}}><Baixa bx={t.bx3} fs={10}/></td>
                        <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov1.bg,borderRight:colDiv}}>{t.carteiraD2}</td>
                        <td style={{...cellStyle,fontSize:11,color:t.novas>0?C.amber:C.textDim,background:grpMov2.bg}}>{t.novas>0?"+"+t.novas:"0"}</td>
                        <td style={{...cellStyle,fontSize:11,background:grpMov2.bg}}><Baixa bx={t.bx2} fs={10}/></td>
                        <td style={{...cellStyle,fontSize:11,fontWeight:600,background:grpMov2.bg,borderRight:colDiv}}>{t.carteiraD1}</td>
                        <td style={{...cellStyle,fontSize:11,fontWeight:600,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{t.carteiraD0}</td>
                        <td style={{...cellStyle,fontSize:11,color:"#8b5cf6",background:grpCampo.bg}}>{t.equipes||"—"}</td>
                        <td onClick={e=>{e.stopPropagation();if(t.naRuaManhaRows&&t.naRuaManhaRows.length>0)setNaRuaModal({label:t.tss+" — 8h30",rows:t.naRuaManhaRows,agora:new Set((t.naRuaRows||[]).map(osKey))});}}
                    style={{...cellStyle,fontSize:11,color:C.textMuted,background:grpCampo.bg,cursor:t.naRuaManha>0?"pointer":"default",textDecoration:t.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaManha||"—"}</td>
                    <td onClick={e=>{e.stopPropagation();if(t.naRuaRows&&t.naRuaRows.length>0)setNaRuaModal({label:t.tss,rows:t.naRuaRows});}}
                          style={{...cellStyle,fontSize:11,color:C.green,background:grpCampo.bg,cursor:t.naRuaCarteira>0?"pointer":"default",textDecoration:t.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{t.naRuaCarteira||"—"}</td>
                        <td style={{...cellStyle,fontSize:11,background:grpCampo.bg}}>
                          <span style={{padding:"2px 6px",borderRadius:4,fontSize:10,fontWeight:600,
                            color:t.pctCampo>=70?C.green:t.pctCampo>=40?C.amber:C.red,
                            background:t.pctCampo>=70?C.greenBg:t.pctCampo>=40?C.amberBg:C.redBg,
                          }}>{t.pctCampo.toFixed(1)}%</span>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>;
                })}
              </React.Fragment>;
            })}
            {/* Total row */}
            <tr style={{background:C.headerBg,fontWeight:800}}>
              <td style={{padding:"14px 16px",borderTop:`2px solid ${C.accent}`,borderRight:colDiv,fontSize:14}}>TOTAL</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,background:grpD3.bg,borderRight:colDiv}}>{totals.carteiraD3}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.amber,background:grpMov1.bg}}>{totals.novasD3>0?"+"+totals.novasD3:"0"}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,background:grpMov1.bg}}><Baixa bx={{baixas:totals.execD3,executadas:totals.ex3,naoExecutadas:totals.ne3}} fs={13}/></td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,background:grpMov1.bg,borderRight:colDiv}}>{totals.carteiraD2}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.amber,background:grpMov2.bg}}>{totals.novas>0?"+"+totals.novas:"0"}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,background:grpMov2.bg}}><Baixa bx={{baixas:totals.executadas,executadas:totals.ex2,naoExecutadas:totals.ne2}} fs={13}/></td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,background:grpMov2.bg,borderRight:colDiv}}>{totals.carteiraD1}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:"#6366f1",background:"rgba(99,102,241,0.04)",borderRight:colDiv}}>{totals.carteiraD0}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:"#8b5cf6",background:grpCampo.bg}}>{totals.equipes}</td>
              <td onClick={()=>{const m=carteiraData.flatMap(r=>r.naRuaManhaRows||[]);if(m.length>0)setNaRuaModal({label:"TOTAL — 8h30",rows:m,agora:new Set(carteiraData.flatMap(r=>r.naRuaRows||[]).map(osKey))});}}
                style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.textMuted,background:grpCampo.bg,cursor:totals.naRuaManha>0?"pointer":"default",textDecoration:totals.naRuaManha>0?"underline":"none",textUnderlineOffset:3}}>{totals.naRuaManha}</td>
              <td onClick={()=>{const allRows=carteiraData.flatMap(r=>r.naRuaRows||[]);if(allRows.length>0)setNaRuaModal({label:"TOTAL",rows:allRows});}}
                style={{...cellStyle,borderTop:`2px solid ${C.accent}`,fontWeight:800,color:C.green,background:grpCampo.bg,cursor:totals.naRuaCarteira>0?"pointer":"default",textDecoration:totals.naRuaCarteira>0?"underline":"none",textUnderlineOffset:3}}>{totals.naRuaCarteira}</td>
              <td style={{...cellStyle,borderTop:`2px solid ${C.accent}`,background:grpCampo.bg}}>
                <span style={{padding:"3px 12px",borderRadius:6,fontSize:13,fontWeight:800,
                  color:totalPct>=70?C.green:totalPct>=40?C.amber:C.red,
                  background:totalPct>=70?C.greenBg:totalPct>=40?C.amberBg:C.redBg,
                  border:`1px solid ${totalPct>=70?C.greenBorder:totalPct>=40?"rgba(245,158,11,0.25)":C.redBorder}`
                }}>{totalPct.toFixed(1)}%</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>}
  </div>;
}

/* ── Main ── */
/* ══════════════════════════════════════════════════════════
   PRODUÇÃO POR EQUIPES — aba restrita
   Fonte: tabela `execucao` (Relatório de Dados Operacionais,
   robô das 00:30). Nenhuma coleta nova.
   ══════════════════════════════════════════════════════════ */

const fmtISO=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const diasAtras=n=>{const d=new Date();d.setDate(d.getDate()-n);return fmtISO(d);};

/* A LISTA DE PERMISSÕES MORA AQUI, e em nenhum outro lugar. Ela
   manda em três coisas: no que a tela de login considera "liberado
   para alguma coisa", nas caixinhas da aba Admin e nas do convite.
   Escrita três vezes, uma permissão nova entraria em duas e sumiria
   na terceira sem ninguém perceber — regra copiada é regra que
   diverge. */
const PERMISSOES=[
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

/* ── A ABA ADMIN ──────────────────────────────────────────
   "Preciso de um painel admin, principalmente para criar logins e
    nele poder selecionar qual login consegue enxergar o que."
   (Bryan, 04/12/2026)

   O LOGIN NASCE EM DOIS PASSOS, e não é capricho: criar usuário no
   Supabase exige a chave de SERVIÇO, que não pode estar dentro do
   site — o site roda no navegador de quem abrir a página. Então aqui
   se AUTORIZA um e-mail com as permissões já marcadas, e a pessoa
   entra pelo "primeiro acesso" e escolhe a própria senha. Ninguém da
   empresa precisa saber a senha de ninguém.

   Quem pode abrir esta aba é o banco que diz (`perfis.admin`), e as
   políticas de RLS é que deixam o admin ler e mudar a linha dos
   outros. Esconder a aba na tela não protegeria nada. */
/* A MOLDURA DO ADMIN. Ele abre por cima do site, pelo botão da
   lateral, e não como aba — ver a nota no rodapé da Sidebar.
   `AdminView` continua separada porque é ela que tem o conteúdo; a
   moldura só cuida de abrir, fechar e rolar. */
function AdminPainel({sess,robos,onFechar}){
  React.useEffect(()=>{
    const esc=e=>{if(e.key==="Escape")onFechar();};
    window.addEventListener("keydown",esc);
    /* Trava a rolagem do site atrás: sem isto a roda do mouse rola a
       página de baixo quando o painel acaba. */
    const antes=document.body.style.overflow; document.body.style.overflow="hidden";
    return()=>{window.removeEventListener("keydown",esc);document.body.style.overflow=antes;};
  },[onFechar]);

  return <div onClick={onFechar} style={{position:"fixed",inset:0,zIndex:3200,
      background:"rgba(2,6,16,0.8)",backdropFilter:"blur(5px)",overflowY:"auto",
      padding:"28px 16px",fontFamily:FONTE_UI,color:C.text}}>
    <div onClick={e=>e.stopPropagation()} style={{maxWidth:1080,margin:"0 auto"}}>
      <div style={{display:"flex",alignItems:"baseline",gap:12,marginBottom:16,flexWrap:"wrap"}}>
        <div>
          <div style={{fontSize:17,fontWeight:800,letterSpacing:-.2}}>🔑 Admin</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:2}}>
            Quem entra e o que cada um enxerga</div>
        </div>
        <button onClick={onFechar} style={{marginLeft:"auto",padding:"7px 14px",borderRadius:9,
          fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,
          border:`1px solid ${C.border}`}}>fechar</button>
      </div>
      <AdminView sess={sess} robos={robos}/>
    </div>
  </div>;
}

function AdminView({sess,robos}){
  const [gente,setGente]=useState(null);
  const [convites,setConvites]=useState([]);
  const [erro,setErro]=useState(""); const [recado,setRecado]=useState("");
  const [salvando,setSalvando]=useState(null);
  const [novo,setNovo]=useState({email:"",nome:""});
  const [colunasFora,setColunasFora]=useState([]);
  /* O MAPA VEM MARCADO E NÃO DESMARCA NO CONVITE: toda conta nasce
     com ele (gatilho do sql/mapa_padrao.sql), então caixinha
     desmarcável aqui seria uma promessa que o banco não cumpre. É o
     Mapa que faz a conta ser "liberada" (`conta_liberada()`) e ler o
     Pendente e a reincidência. Para cortar alguém, é desmarcar tudo
     na lista de cima, depois de a conta existir. */
  const PERM_DO_CONVITE={pode_mapa:true};
  const [novoPerm,setNovoPerm]=useState(PERM_DO_CONVITE);

  const ler=useCallback(async()=>{
    setErro("");
    try{
      const h=authHeaders(sess?.access_token);
      const colsDe=lista=>"id,email,nome,criado_em,"+lista.map(p=>p.k).join(",");
      let [a,b]=await Promise.all([
        fetch(`${SUPABASE_URL}/rest/v1/perfis?select=${colsDe(PERMISSOES)}&order=email.asc`,{headers:h}),
        fetch(`${SUPABASE_URL}/rest/v1/convite?select=*&order=criado_em.desc`,{headers:h}),
      ]);
      /* Coluna que não existe faz o PostgREST recusar a lista INTEIRA.
         Uma caixinha nova não pode derrubar o Admin de quem ainda não
         rodou o SQL dela: lê de novo só com as de sempre, e a caixinha
         some da tabela até a coluna existir. */
      /* UMA A UMA (14/12/2026): eram todas ou nenhuma, e com duas
         caixinhas opcionais isso escondia a Projeção de quem só não
         tinha rodado o SQL do Itinerário. Pergunta por cada coluna
         opcional sozinha (uma linha, barato) e tira só as que o banco
         não tem. */
      let fora=[];
      if(!a.ok&&PERMISSOES.some(p=>p.opcional)){
        const tem=await Promise.all(PERMISSOES.filter(p=>p.opcional).map(async p=>{
          const r=await fetch(`${SUPABASE_URL}/rest/v1/perfis?select=id,${p.k}&limit=1`,{headers:h}).catch(()=>null);
          return [p.k,!!r?.ok];
        }));
        fora=tem.filter(([,ok])=>!ok).map(([k])=>k);
        if(fora.length){
          const a2=await fetch(`${SUPABASE_URL}/rest/v1/perfis?select=${colsDe(PERMISSOES.filter(p=>!fora.includes(p.k)))}&order=email.asc`,{headers:h});
          if(a2.ok) a=a2; else fora=[];
        }
      }
      setColunasFora(fora);
      if(!a.ok) throw new Error("não consegui ler a lista — rode o sql/admin_acesso.sql");
      setGente(await a.json());
      setConvites(b.ok?await b.json():[]);
    }catch(e){ setErro(String(e.message||e)); setGente([]); }
  },[sess?.access_token]);
  useEffect(()=>{ler();},[ler]);

  async function mudar(pessoa,chave,valor){
    setSalvando(pessoa.id); setErro(""); setRecado("");
    /* Mostra a mudança antes de o banco responder, mas guarda o valor
       antigo: dando erro — e dá, no caso do último admin —, a
       caixinha volta sozinha em vez de ficar mentindo na tela. */
    const antes=pessoa[chave];
    setGente(g=>g.map(x=>x.id===pessoa.id?{...x,[chave]:valor}:x));
    try{
      const r=await fetch(`${SUPABASE_URL}/rest/v1/perfis?id=eq.${pessoa.id}`,
        {method:"PATCH",headers:{...authHeaders(sess?.access_token),"Content-Type":"application/json"},
         body:JSON.stringify({[chave]:valor})});
      if(!r.ok){
        const t=await r.text();
        throw new Error(/último admin/i.test(t)
          ? "Não dá para tirar o último admin — promova outra pessoa antes."
          : t.slice(0,180));
      }
      setRecado(`${pessoa.nome||pessoa.email}: ${chave} agora é ${valor?"sim":"não"}`);
    }catch(e){
      setGente(g=>g.map(x=>x.id===pessoa.id?{...x,[chave]:antes}:x));
      setErro(String(e.message||e));
    }
    setSalvando(null);
  }

  async function autorizar(){
    const email=novo.email.trim().toLowerCase();
    if(!email.includes("@")){ setErro("Digite um e-mail."); return; }
    setErro(""); setRecado("");
    try{
      const r=await fetch(`${SUPABASE_URL}/rest/v1/convite?on_conflict=email`,
        {method:"POST",headers:{...authHeaders(sess?.access_token),"Content-Type":"application/json",
          Prefer:"resolution=merge-duplicates"},
         body:JSON.stringify([{email,nome:novo.nome.trim()||null,...novoPerm,...PERM_DO_CONVITE,
           criado_por_nome:sess?.perfil?.nome||sess?.perfil?.email,usado_em:null}])});
      if(!r.ok) throw new Error((await r.text()).slice(0,180));
      setNovo({email:"",nome:""}); setNovoPerm(PERM_DO_CONVITE);
      setRecado(`${email} autorizado. Peça para a pessoa abrir o site e clicar em “primeiro acesso”.`);
      await ler();
    }catch(e){ setErro(String(e.message||e)); }
  }

  async function apagarConvite(email){
    try{
      await fetch(`${SUPABASE_URL}/rest/v1/convite?email=eq.${encodeURIComponent(email)}`,
        {method:"DELETE",headers:authHeaders(sess?.access_token)});
      await ler();
    }catch(e){ setErro(String(e.message||e)); }
  }

  const cx=(on,aoMudar,tit)=><input type="checkbox" checked={!!on} title={tit}
    onChange={e=>aoMudar(e.target.checked)} style={{cursor:"pointer",accentColor:C.accent}}/>;
  const pendentes=convites.filter(c=>!c.usado_em);
  const semConvite=(gente||[]).filter(p=>!PERMISSOES.some(x=>p[x.k]));
  const permTabela=PERMISSOES.filter(p=>!colunasFora.includes(p.k));
  const permConvite=PERMISSOES.filter(p=>!p.soConta);

  return <div>
    {erro&&<div style={{fontSize:12.5,color:C.red,background:C.redBg,border:`1px solid ${C.redBorder}`,
      borderRadius:9,padding:"9px 12px",marginBottom:12}}>{erro}</div>}
    {recado&&<div style={{fontSize:12.5,color:C.green,marginBottom:12}}>{recado}</div>}

    {robos&&<QuadroRobos est={robos}/>}

    {/* ── quem já entra ── */}
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
      padding:"14px 16px",marginBottom:16,overflowX:"auto"}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>Quem tem conta</div>
      <div style={{fontSize:11,color:C.textDim,marginBottom:11}}>
        Marque e desmarque à vontade — vale na hora, sem precisar avisar a pessoa.
        Quem está com tudo desmarcado consegue entrar mas não vê nada.
      </div>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:11.5,minWidth:720}}>
        <thead><tr style={{color:C.textDim,textAlign:"left"}}>
          <th style={{padding:"4px 8px 8px 0",fontWeight:600}}>pessoa</th>
          {permTabela.map(p=><th key={p.k} title={p.d}
            style={{padding:"4px 6px 8px",fontWeight:600,textAlign:"center",whiteSpace:"nowrap"}}>
            {p.t}</th>)}
        </tr></thead>
        <tbody>
          {(gente||[]).map(p=><tr key={p.id} style={{borderTop:`1px solid ${C.border}`,
            opacity:salvando===p.id?.55:1}}>
            <td style={{padding:"7px 8px 7px 0"}}>
              <div style={{color:C.text}}>{p.nome||"—"}</div>
              <div style={{color:C.textDim,fontSize:10.5}}>{p.email}</div>
            </td>
            {permTabela.map(x=><td key={x.k} data-perm={x.k} style={{textAlign:"center",padding:"7px 6px"}}>
              {cx(p[x.k],v=>mudar(p,x.k,v),`${x.t} — ${x.d}`)}</td>)}
          </tr>)}
          {gente&&!gente.length&&<tr><td colSpan={permTabela.length+1}
            style={{padding:"10px 0",color:C.textDim}}>Ninguém ainda.</td></tr>}
        </tbody>
      </table>
      {!!semConvite.length&&<div style={{fontSize:10.5,color:C.textDim,marginTop:9,lineHeight:1.45}}>
        {semConvite.length} conta(s) sem permissão nenhuma — entram e não veem dado nenhum.
        Conta nova já nasce com o Mapa; estas estão assim porque alguém desmarcou tudo
        (é como se corta um acesso) ou porque são de antes dessa regra.
      </div>}
    </div>

    {/* ── autorizar e-mail novo ── */}
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,
      padding:"14px 16px",marginBottom:16}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>Autorizar um e-mail novo</div>
      <div style={{fontSize:11,color:C.textDim,marginBottom:11,lineHeight:1.5}}>
        Toda conta já vê o Pendente e o Mapa. Você marca aqui o que ela vai ver além disso; ela abre o site, clica em <b>primeiro acesso</b>,
        escolhe a própria senha e já entra com isso pronto. A senha é dela — você nunca a vê.
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
        <input placeholder="e-mail" value={novo.email} onChange={e=>setNovo(n=>({...n,email:e.target.value}))}
          style={{flex:"2 1 220px",padding:"7px 9px",borderRadius:7,fontSize:12,background:C.cardAlt,
            color:C.text,border:`1px solid ${C.border}`}}/>
        <input placeholder="nome (opcional)" value={novo.nome} onChange={e=>setNovo(n=>({...n,nome:e.target.value}))}
          style={{flex:"1 1 140px",padding:"7px 9px",borderRadius:7,fontSize:12,background:C.cardAlt,
            color:C.text,border:`1px solid ${C.border}`}}/>
      </div>
      <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:11}}>
        {permConvite.map(p=>p.k==="pode_mapa"
          ? <label key={p.k} title="Toda conta já nasce vendo o Pendente e o Mapa"
              style={{display:"flex",gap:5,alignItems:"center",fontSize:11.5,color:C.textDim}}>
              <input type="checkbox" checked readOnly disabled style={{accentColor:C.accent}}/> {p.t}
            </label>
          : <label key={p.k} title={p.d}
              style={{display:"flex",gap:5,alignItems:"center",fontSize:11.5,color:C.textMuted,cursor:"pointer"}}>
              {cx(novoPerm[p.k],v=>setNovoPerm(n=>({...n,[p.k]:v})))} {p.t}
            </label>)}
      </div>
      <button onClick={autorizar} disabled={!novo.email.includes("@")}
        style={{padding:"8px 15px",borderRadius:9,fontSize:12.5,fontWeight:700,
          cursor:novo.email.includes("@")?"pointer":"not-allowed",background:C.accent,color:"#fff",
          border:"none",opacity:novo.email.includes("@")?1:.5}}>autorizar</button>
    </div>

    {/* ── convites esperando ── */}
    {!!pendentes.length&&<div style={{background:C.card,border:`1px solid ${C.border}`,
      borderRadius:12,padding:"14px 16px"}}>
      <div style={{fontSize:13,fontWeight:700,marginBottom:3}}>
        Esperando o primeiro acesso ({pendentes.length})</div>
      <div style={{fontSize:11,color:C.textDim,marginBottom:10}}>
        Autorizados que ainda não criaram a senha. Somem desta lista sozinhos quando entrarem.
      </div>
      {pendentes.map(c=><div key={c.email} style={{display:"flex",gap:10,alignItems:"center",
        padding:"6px 0",borderTop:`1px solid ${C.border}`,fontSize:11.5,flexWrap:"wrap"}}>
        <span style={{color:C.text}}>{c.email}</span>
        <span style={{color:C.textDim}}>{c.nome||""}</span>
        <span style={{color:C.textDim,fontSize:10.5}}>
          {PERMISSOES.filter(p=>c[p.k]).map(p=>p.t).join(", ")||"sem permissão nenhuma"}</span>
        <button onClick={()=>apagarConvite(c.email)} style={{marginLeft:"auto",fontSize:10.5,
          padding:"3px 9px",borderRadius:6,cursor:"pointer",background:"transparent",
          color:C.textDim,border:`1px solid ${C.border}`}}>cancelar</button>
      </div>)}
    </div>}
  </div>;
}

/* A TELA DE LOGIN É A PRIMEIRA PÁGINA, e o site inteiro fica atrás
   dela. Antes a Pendente era aberta a quem chegasse e o login existia
   só para as abas restritas.
     (Bryan, 04/12/2026: "a primeira página tem que ser um painel de
      login, e depois que a pessoa digitar, daí sim libera o
      pendente-tv")
   Sem `onClose`, ela não fecha: não há para onde voltar. */
function LoginModal({onClose,onOk,avisoInicial}){
  const [email,setEmail]=useState("");
  const [senha,setSenha]=useState("");
  const [nome,setNome]=useState("");
  const [senha2,setSenha2]=useState("");
  const [erro,setErro]=useState("");
  const [busy,setBusy]=useState(false);
  const [criando,setCriando]=useState(false);   // modo criar conta
  const [foco,setFoco]=useState("");            // qual campo está em foco, para o anel
  const [aviso,setAviso]=useState(avisoInicial||"");
  /* ESPERANDO A CONFIRMAÇÃO DO E-MAIL (27/12/2026). Guarda o e-mail
     que está esperando; a tela troca para "confira o seu e-mail", com
     o reenviar e o campo do código. Só acontece com a confirmação
     LIGADA no Supabase — desligada, a conta entra direto como antes. */
  const [esperando,setEsperando]=useState("");
  const [codigo,setCodigo]=useState("");
  const [reenviadoEm,setReenviadoEm]=useState(0);
  const [agoraSeg,setAgoraSeg]=useState(0);
  useEffect(()=>{ if(!esperando) return; const id=setInterval(()=>setAgoraSeg(Date.now()),1000); return ()=>clearInterval(id); },[esperando]);
  const faltaReenviar=Math.max(0,60-Math.floor(((agoraSeg||Date.now())-reenviadoEm)/1000));
  const aquiMesmo=()=>{try{return window.location.origin+window.location.pathname;}catch{return undefined;}};

  const concluir=async sessao=>{
    const perfil=await fetchPerfil(sessao.access_token);
    if(!perfil) throw new Error("A conta existe, mas o perfil dela não apareceu no banco. Avise quem administra o sistema.");
    onOk({access_token:sessao.access_token,refresh_token:sessao.refresh_token,expires_at:sessao.expires_at,perfil});
  };

  const criarConta=async()=>{
    if(busy)return;
    setErro("");setAviso("");
    const falta=validarCadastro({nome,email,senha,senha2});
    if(falta){setErro(falta);return;}
    setBusy(true);
    try{
      const r=await criarContaNoBanco({nome,email,senha,voltarPara:aquiMesmo()});
      if(r.confirmar){ setEsperando(r.email); setReenviadoEm(Date.now()); setCodigo(""); }
      else await concluir(r.sessao);
    }catch(e){setErro(e.message);}
    setBusy(false);
  };

  const entrar=async()=>{
    if(busy)return;
    setErro("");setBusy(true);
    try{
      /* NÃO EXIGE PERMISSÃO NENHUMA PARA ENTRAR: quem tem conta vê a
         Pendente; as outras abas dependem do que estiver marcado.
         (Bryan, 04/12/2026) */
      await concluir(await entrarComSenha(email,senha));
    }catch(e){
      // conta criada e ainda não confirmada: leva para a tela de confirmar, em vez de só dizer não
      if(e.codigo==="email_not_confirmed"){ setEsperando(email.trim().toLowerCase()); setCodigo(""); setAviso(""); }
      else setErro(e.message);
    }
    setBusy(false);
  };

  const reenviar=async()=>{
    if(busy||faltaReenviar>0)return;
    setErro("");setAviso("");setBusy(true);
    try{ await reenviarConfirmacao(esperando,aquiMesmo()); setReenviadoEm(Date.now()); setAviso("E-mail enviado de novo. Olhe também a caixa de spam."); }
    catch(e){setErro(e.message);}
    setBusy(false);
  };
  const confirmar=async()=>{
    if(busy||codigo.replace(/\D/g,"").length<6)return;
    setErro("");setAviso("");setBusy(true);
    try{ await concluir(await confirmarCodigo(esperando,codigo)); }
    catch(e){setErro(e.message);}
    setBusy(false);
  };
  /* "Já confirmei": quem clicou no link em OUTRO aparelho (o e-mail
     aberto no celular, o site no computador) volta aqui e entra com a
     senha que acabou de criar — ela ainda está na tela. */
  const jaConfirmei=async()=>{
    if(busy)return;
    if(!senha){ setEsperando(""); setCriando(false); setAviso("Agora é só entrar com o seu e-mail e a sua senha."); return; }
    setErro("");setAviso("");setBusy(true);
    try{ await concluir(await entrarComSenha(esperando,senha)); }
    catch(e){ setErro(e.codigo==="email_not_confirmed"?"Ainda não está confirmado. Abra o e-mail e clique no link (olhe também o spam).":e.message); }
    setBusy(false);
  };

  const inp={width:"100%",boxSizing:"border-box",padding:"11px 13px",borderRadius:10,fontSize:13.5,
    border:`1px solid ${C.border}`,background:C.cardAlt,color:C.text,outline:"none",
    transition:"border-color .15s, box-shadow .15s"};

  const campo=(props)=><div style={{display:"flex",flexDirection:"column",gap:5}}>
    <span style={{fontSize:10,letterSpacing:.8,textTransform:"uppercase",color:C.textDim,
      fontWeight:600}}>{props.rotulo}</span>
    <input {...props.input} style={{...inp,
      borderColor:props.foco?C.accent:C.border,
      boxShadow:props.foco?`0 0 0 3px ${C.accentBg}`:"none"}}/>
  </div>;

  return <div onClick={onClose||undefined} style={{position:"fixed",inset:0,zIndex:3000,
      display:"flex",alignItems:"center",justifyContent:"center",padding:"24px 16px",
      overflowY:"auto",
      /* FONTE E COR AQUI, e não herdadas: como modal, esta tela ficava
         DENTRO do site e pegava as duas do contêiner de fora. Virando
         a primeira página, não há mais de quem herdar — e o resultado
         era texto quase invisível em serifa, no padrão do navegador.
         Só aparece olhando. (04/12/2026) */
      fontFamily:FONTE_UI, color:C.text,
      /* O FUNDO É O DA PORTA DE ENTRADA, não um véu por cima do site:
         desde 04/12/2026 esta tela é a primeira página, e não mais um
         modal. Com `onClose` ela ainda é usada como modal (quando
         alguém troca de conta), e aí volta a escurecer o que está
         atrás. */
      background:onClose?"rgba(2,6,16,0.78)":
        `radial-gradient(1100px 620px at 50% -12%, #16304f 0%, ${C.bg} 62%)`,
      backdropFilter:onClose?"blur(4px)":"none"}}>
    <div onClick={e=>e.stopPropagation()} style={{width:392,maxWidth:"100%"}}>

      {/* A MARCA. Um relógio porque o que este site faz é contar
          prazo — e desenhado aqui, em SVG, para não depender de
          arquivo nem de fonte de emoji, que muda de forma conforme o
          sistema de quem abre. */}
      <div style={{textAlign:"center",marginBottom:20}}>
        <div style={{width:54,height:54,margin:"0 auto 13px",borderRadius:16,
          display:"flex",alignItems:"center",justifyContent:"center",
          background:"linear-gradient(145deg,#3b82f6,#1d4ed8)",
          boxShadow:"0 10px 30px -10px rgba(59,130,246,.65)"}}>
          <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="#fff"
            strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9"/><path d="M12 7.2V12l3.1 1.9"/>
          </svg>
        </div>
        <h3 style={{margin:0,fontSize:21,fontWeight:800,letterSpacing:-.3}}>Pendente TV</h3>
        <p style={{margin:"5px 0 0",fontSize:12,color:C.textDim}}>
          Controle de prazos · Polo Interlagos</p>
      </div>

      <div style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,
        padding:"24px 24px 20px",boxShadow:"0 24px 60px -24px rgba(0,0,0,.75)"}}>
        {esperando?<div data-espera-email>
          {/* A CONTA FOI CRIADA E FALTA CONFIRMAR O E-MAIL. */}
          <div style={{fontSize:13.5,fontWeight:700,marginBottom:3}}>Confira o seu e-mail</div>
          <div style={{fontSize:12,color:C.textDim,marginBottom:14,lineHeight:1.55}}>
            Enviamos um e-mail para <b style={{color:C.text}}>{esperando}</b>. Abra e clique no link para confirmar a conta.
            Se não achar, olhe a caixa de <b style={{color:C.text}}>spam</b>.
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:11}}>
            {aviso&&<div style={{fontSize:12,color:C.green,lineHeight:1.45}}>{aviso}</div>}
            {erro&&<div style={{fontSize:12,color:C.red,background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:9,padding:"9px 11px",lineHeight:1.45}}>{erro}</div>}
            <button data-ja-confirmei onClick={jaConfirmei} disabled={busy}
              style={{padding:"11px 0",borderRadius:10,fontSize:13,fontWeight:700,cursor:busy?"not-allowed":"pointer",border:"none",color:"#fff",background:busy?"#1e3a68":C.accent}}>
              {busy?"Conferindo…":"Já cliquei no link — entrar"}</button>
            <button data-reenviar onClick={reenviar} disabled={busy||faltaReenviar>0}
              style={{padding:"9px 0",borderRadius:10,fontSize:12.5,fontWeight:600,cursor:(busy||faltaReenviar>0)?"not-allowed":"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:faltaReenviar>0?C.textDim:C.text}}>
              {faltaReenviar>0?`Reenviar o e-mail (em ${faltaReenviar} s)`:"Reenviar o e-mail"}</button>
            <div style={{borderTop:`1px solid ${C.border}`,paddingTop:11}}>
              <div style={{fontSize:11.5,color:C.textDim,marginBottom:6}}>O e-mail veio com um código de 6 números? Digite aqui:</div>
              <div style={{display:"flex",gap:8}}>
                <input data-codigo value={codigo} inputMode="numeric" maxLength={8} placeholder="000000"
                  onChange={e=>setCodigo(e.target.value.replace(/\D/g,"").slice(0,6))} onKeyDown={e=>e.key==="Enter"&&confirmar()}
                  style={{...inp,flex:1,letterSpacing:4,textAlign:"center",fontSize:16,fontFamily:FONTE_NUM}}/>
                <button data-confirmar-codigo onClick={confirmar} disabled={busy||codigo.length<6}
                  style={{padding:"0 14px",borderRadius:10,fontSize:12.5,fontWeight:700,cursor:(busy||codigo.length<6)?"not-allowed":"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:codigo.length<6?C.textDim:C.text}}>Confirmar</button>
              </div>
            </div>
          </div>
        </div>
        :<>
        <div style={{fontSize:13.5,fontWeight:700,marginBottom:3}}>
          {criando?"Criar conta":"Entrar"}</div>
        <div style={{fontSize:11.5,color:C.textDim,marginBottom:17,lineHeight:1.5}}>
          {criando
            ? "Preencha os quatro campos. A senha é sua: ninguém da empresa a vê — nem quem administra o sistema."
            : "Use o e-mail e a senha da sua conta."}
        </div>

        <div style={{display:"flex",flexDirection:"column",gap:13}}>
          {criando&&campo({rotulo:"Nome",foco:foco==="nome",input:{
            type:"text",placeholder:"nome e sobrenome",value:nome,autoFocus:true,autoComplete:"name","data-campo":"nome",
            onFocus:()=>setFoco("nome"),onBlur:()=>setFoco(""),
            onChange:e=>setNome(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&criarConta()}})}
          {campo({rotulo:"E-mail",foco:foco==="email",input:{
            type:"email",placeholder:"nome@empresa.com",value:email,autoFocus:!criando,autoComplete:"email","data-campo":"email",
            onFocus:()=>setFoco("email"),onBlur:()=>setFoco(""),
            onChange:e=>setEmail(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&(criando?criarConta():entrar())}})}
          {campo({rotulo:"Senha",foco:foco==="senha",input:{
            type:"password",placeholder:criando?"pelo menos 6 caracteres":"••••••••",value:senha,
            autoComplete:criando?"new-password":"current-password","data-campo":"senha",
            onFocus:()=>setFoco("senha"),onBlur:()=>setFoco(""),
            onChange:e=>setSenha(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&(criando?criarConta():entrar())}})}
          {criando&&campo({rotulo:"Confirmar a senha",foco:foco==="senha2",input:{
            type:"password",placeholder:"a mesma senha, de novo",value:senha2,autoComplete:"new-password","data-campo":"senha2",
            onFocus:()=>setFoco("senha2"),onBlur:()=>setFoco(""),
            onChange:e=>setSenha2(e.target.value),
            onKeyDown:e=>e.key==="Enter"&&criarConta()}})}

          {aviso&&<div style={{fontSize:12,color:C.amber,background:C.amberBg,
            border:`1px solid rgba(245,158,11,.3)`,borderRadius:9,padding:"9px 11px",
            lineHeight:1.45}}>{aviso}</div>}
          {erro&&<div data-erro-login style={{fontSize:12,color:C.red,background:C.redBg,
            border:`1px solid ${C.redBorder}`,borderRadius:9,padding:"9px 11px",
            lineHeight:1.45}}>{erro}</div>}

          {(()=>{const falta=busy||!email||!senha||(criando&&(!nome||!senha2));
            return <button data-enviar onClick={criando?criarConta:entrar} disabled={falta}
            style={{padding:"11px 0",borderRadius:10,fontSize:13,fontWeight:700,marginTop:2,
              cursor:falta?"not-allowed":"pointer",border:"none",color:"#fff",
              background:falta?"#1e3a68":C.accent,
              boxShadow:falta?"none":"0 8px 22px -10px rgba(59,130,246,.9)",
              transition:"background .15s"}}>
            {busy?(criando?"Criando…":"Entrando…"):(criando?"Criar conta":"Entrar")}
          </button>;})()}
        </div>
        </>}
      </div>

      {/* O CAMINHO DE QUEM NÃO TEM CONTA FICA FORA DO CARTÃO, com uma
          linha dizendo o que acontece — senão "criar conta" parece
          outro jeito de entrar, e a pessoa tenta ali com uma senha que
          ainda não existe. */}
      <div style={{textAlign:"center",marginTop:15,fontSize:12,color:C.textDim}}>
        {esperando?"E-mail errado? ":criando?"Já tem conta? ":"Primeira vez aqui? "}
        <button data-trocar-modo onClick={()=>{ if(esperando){setEsperando("");setCriando(true);} else setCriando(c=>!c); setErro("");setAviso("");}}
          style={{background:"none",border:"none",padding:0,cursor:"pointer",fontSize:12,
            fontWeight:700,color:C.accent}}>
          {esperando?"voltar e corrigir":criando?"entrar":"criar conta"}
        </button>
        {!criando&&!esperando&&<div style={{fontSize:11,marginTop:4,color:C.textDim,opacity:.85}}>
          Conta nova enxerga só o Pendente e o Mapa até ser liberada.
        </div>}
      </div>

      {onClose&&<div style={{textAlign:"center",marginTop:14}}>
        <button onClick={onClose} style={{background:"none",border:"none",cursor:"pointer",
          fontSize:12,color:C.textDim}}>cancelar</button>
      </div>}

      <div style={{textAlign:"center",marginTop:22,fontSize:10.5,color:C.textDim,opacity:.6}}>
        Desenvolvido por Bryan Mendes Deodato
      </div>
    </div>
  </div>;
}

function BarraProp({valor,max,cor}){
  const pct=max>0?(valor/max)*100:0;
  return <div style={{height:6,borderRadius:3,background:C.border,overflow:"hidden",width:"100%"}}>
    <div style={{width:`${pct}%`,height:"100%",background:cor,transition:"width 0.35s"}}/>
  </div>;
}

const tdFora={padding:"6px 12px",borderBottom:`1px solid ${C.border}`,verticalAlign:"top"};

/* ══════════════════════════════════════════════════════════
   RELATÓRIO DO PERÍODO — tela própria

   O PEDIDO: "quantos foram abertos nesse período e quantos foram
   executados nesse período (não importando se foram abertos ou não
   nesse mesmo período) e também selecionando as famílias."
   (Bryan, 02/12/2026)

   DOIS LADOS INDEPENDENTES, E ELES NÃO FECHAM ENTRE SI
   O serviço aberto em 20/11 e executado em 25/11 conta na execução da
   semana e não na abertura; o aberto em 28/11 e ainda na carteira
   conta na abertura e em execução nenhuma. Em 23 a 30/11/2026, nas
   quatro famílias de água: 334 abertos, 371 baixas, 99 serviços em
   comum. Querer que as duas colunas fechem é o erro — a tela diz isso
   em uma linha, porque é a primeira pergunta de quem olha.

   POR QUE UMA TELA PRÓPRIA, E NÃO MAIS FILTROS NA PRODUÇÃO
   Para a aba não passar a ter duas contas de executados com nomes
   parecidos. O painel de equipes continua exatamente como está; isto
   abre por cima, mostra o recorte e fecha. É o mesmo desenho que o
   Bryan escolheu para as frentes na aba Análise: um botão que abre
   uma tela, deixando a principal limpa.
   ══════════════════════════════════════════════════════════ */
function PeriodoModal({sess,iniPadrao,fimPadrao,unidade,onFechar}){
  const [ini,setIni]=useState(iniPadrao);
  const [fim,setFim]=useState(fimPadrao);
  const [dados,setDados]=useState(null);
  const [loading,setLoading]=useState(true);
  const [erro,setErro]=useState("");
  const [fams,setFams]=useState(null);       // null ou vazio = todas
  const [uni,setUni]=useState(unidade||"geral");
  const [baixando,setBaixando]=useState(false);
  const [lidoEm,setLidoEm]=useState(null);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setLoading(true);setErro("");
      const r=await fetchProducaoPeriodo(sess?.access_token,ini,fim);
      if(!vivo) return;
      if(!r){setDados(null);setErro("A view não respondeu. Rode o sql/producao_periodo.sql no Supabase.");}
      else {setDados(r);setLidoEm(new Date());}
      setLoading(false);
    })();
    return()=>{vivo=false;};
  },[sess?.access_token,ini,fim]);

  const atcAlvo=UNITS.find(u=>u.id===uni)?.atc??null;
  /* A MESMA EXCLUSÃO DAS OUTRAS ABAS, e não uma lista própria daqui.
     `familiaTssVisivel` é a função única do projeto: ela tira
     VISTORIA, FISCALIZAÇÃO, GARANTIA, QUALIDADE DE ÁGUA e as demais,
     mas pelo NOME DO SERVIÇO, porque o GEOCALL acerta o nome e erra a
     família. É por isso que a view carrega a TSS: excluindo por
     família, GARANTIA sumiria inteira e levaria junto o "VERIFICAR
     SERVIÇO EM GARANTIA OP", que é nosso desde 18/11/2026.

     Medido em novembro: a exclusão tira 997 abertos e 31 baixas no
     mês, e some com 6 famílias da lista. Nas quatro famílias de água
     não tira NADA — 998 de 998 e 1.024 de 1.024 —, então o relatório
     que já está com o gerente não muda.

     O ATC também segue o resto do site: "Geral" são os três ATCs do
     contrato, não qualquer número que apareça na base. */
  const naUnidade=useMemo(()=>
    !dados?[]:dados.filter(l=>
      (atcAlvo===null ? VALID_ATCS.includes(Number(l.atc)) : Number(l.atc)===atcAlvo) &&
      familiaTssVisivel(l.familia,l.tss)),[dados,atcAlvo]);

  /* As famílias que EXISTEM no período lido, com os dois números de
     cada uma. A lista sai do dado, não de uma lista escrita à mão que
     envelhece — e mostra os dois lados porque há família que quase só
     abre e família que quase só baixa. */
  const famsDoPeriodo=useMemo(()=>{
    const m=new Map();
    for(const l of naUnidade){
      const f=m.get(l.familia)||{familia:l.familia,abertos:0,baixas:0};
      if(l.tipo==="aberto") f.abertos+=l.qtd; else f.baixas+=l.qtd;
      m.set(l.familia,f);
    }
    /* Ordem alfabética, e não por tamanho: a lista é para PROCURAR
       uma família, e procurar numa ordem que muda com o período é
       procurar duas vezes. (Bryan, 02/12/2026) */
    return [...m.values()].sort((a,b)=>a.familia.localeCompare(b.familia,"pt-BR"));
  },[naUnidade]);

  /* O agregado que a tela desenha E que o Excel recebe. Um só, de
     propósito: o arquivo não refaz conta nenhuma, só formata. Se o
     número do anexo discordasse do da tela, seria uma reunião inteira
     discutindo qual dos dois está certo. */
  const ag=useMemo(()=>{
    const sel=naUnidade.filter(l=>!fams||fams.size===0||fams.has(l.familia));
    let abertos=0,executados=0,naoExecutados=0;
    const familias=new Map(),dias=new Map(),equipes=new Map();
    for(const l of sel){
      const campo=l.tipo==="aberto"?"abertos":l.tipo==="executado"?"ex":"ne";
      if(campo==="abertos")abertos+=l.qtd; else if(campo==="ex")executados+=l.qtd;
      else naoExecutados+=l.qtd;
      const f=familias.get(l.familia)||{familia:l.familia,abertos:0,ex:0,ne:0};
      f[campo]+=l.qtd; familias.set(l.familia,f);
      const d=dias.get(l.data)||{dia:l.data,abertos:0,ex:0,ne:0};
      d[campo]+=l.qtd; dias.set(l.data,d);
      if(l.equipe&&campo!=="abertos"){
        const q=equipes.get(l.equipe)||{equipe:l.equipe,ex:0,ne:0};
        q[campo]+=l.qtd; equipes.set(l.equipe,q);
      }
    }
    return {
      abertos,executados,naoExecutados,
      baixas:executados+naoExecutados,
      // mesma ordem das etiquetas, senão a tela tem duas ordens
      familias:[...familias.values()].sort((a,b)=>a.familia.localeCompare(b.familia,"pt-BR")),
      dias:[...dias.values()].sort((a,b)=>a.dia.localeCompare(b.dia)),
      equipes:[...equipes.values()].sort((a,b)=>
        b.ex-a.ex||b.ne-a.ne||a.equipe.localeCompare(b.equipe)),
    };
  },[naUnidade,fams]);

  const baixar=async()=>{
    if(baixando||!ag.abertos&&!ag.baixas) return;
    setBaixando(true);setErro("");
    try{
      /* O detalhe só agora, e só das famílias marcadas. A tela já
         estava pronta sem ele; carregá-lo na abertura deixaria o
         relatório lento para quem só quer o número. */
      const cru=await fetchDetalhePeriodo(sess?.access_token,ini,fim,fams);
      /* O MESMO filtro da tela, aplicado ao detalhe. Sem isto a
         planilha traria linhas que a tela não contou, e o total das
         abas de conferência não bateria com o do Resumo. */
      const passa=r=>(atcAlvo===null?VALID_ATCS.includes(Number(r.atc)):Number(r.atc)===atcAlvo)
                     &&familiaTssVisivel(r.familia,r.tss);
      const det={abertos:cru.abertos.filter(passa),baixas:cru.baixas.filter(passa)};
      const {gerarRelatorioPeriodo}=await import("./relatorioProducao.js");
      const blob=await gerarRelatorioPeriodo({
        ag, det, ini, fim,
        unidadeLabel: uni==="geral"?"Geral (todas as unidades)"
                                   :(UNITS.find(u=>u.id===uni)?.label||uni),
        familiasLabel: (!fams||fams.size===0)?"Todas as famílias"
                      :(fams.size<=4?[...fams].join(" · "):`${fams.size} famílias`),
        usuario: sess.perfil?.nome||sess.perfil?.email||"",
      });
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=`periodo_${ini}_a_${fim}.xlsx`;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){
      const msg=String(e?.message||e);
      /* Aba aberta de antes de uma publicação: o gerador é carregado só
         no clique e cada publicação renomeia o arquivo. Mesmo caso já
         tratado no botão da Produção. */
      setErro(/dynamically imported module|importing a module script failed/i.test(msg)
        ? "A aba está aberta desde antes da última publicação. Recarregue a página (Ctrl+F5) e clique de novo."
        : "Não consegui gerar o arquivo: "+msg);
    }
    setBaixando(false);
  };

  const toggleFam=f=>setFams(p=>{
    const s=new Set(p||[]);
    s.has(f)?s.delete(f):s.add(f);
    return s;
  });

  const th={padding:"7px 10px",textAlign:"left",fontSize:11,fontWeight:600,color:C.textDim,
            borderBottom:`1px solid ${C.border}`};
  const td={padding:"6px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12,color:C.text};
  const num={...td,textAlign:"right",fontVariantNumeric:"tabular-nums"};
  const campoData={background:C.cardAlt,border:`1px solid ${C.border}`,color:C.text,
                   borderRadius:8,padding:"5px 8px",fontSize:12,colorScheme:"var(--c-scheme)"};

  const kpi=(rot,val,cor,sub)=>
    <div style={{flex:"1 1 130px",minWidth:0,background:C.cardAlt,border:`1px solid ${C.border}`,
                 borderRadius:10,padding:"8px 11px"}}>
      <div style={{fontSize:10,color:C.textDim,fontWeight:600,textTransform:"uppercase",
                   letterSpacing:0.3,whiteSpace:"nowrap",overflow:"hidden",
                   textOverflow:"ellipsis"}}>{rot}</div>
      <div style={{fontSize:21,fontWeight:800,color:cor,fontVariantNumeric:"tabular-nums",
                   marginTop:1}}>{val}</div>
      {sub&&<div style={{fontSize:10,color:C.textDim,marginTop:1}}>{sub}</div>}
    </div>;

  const vazio=!ag.abertos&&!ag.baixas;

  return <div onClick={onFechar} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.72)",
      zIndex:1100,display:"flex",alignItems:"center",justifyContent:"center",padding:16,
      backdropFilter:"blur(4px)"}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,
        border:`1px solid ${C.border}`,width:"100%",maxWidth:980,maxHeight:"88vh",display:"flex",
        flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease"}}>

      <div style={{padding:"15px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",
          alignItems:"flex-start",justifyContent:"space-between",gap:12,flexShrink:0}}>
        <div style={{minWidth:0}}>
          <div style={{fontSize:16,fontWeight:700,color:C.text}}>Abertos e executados no período</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:3,lineHeight:1.45}}>
            Duas contas independentes, pelas famílias marcadas: o que foi <b>aberto</b> no período
            e o que foi <b>baixado</b> no período, tenha sido aberto quando for. Elas não fecham
            entre si, e não devem.
          </div>
        </div>
        <button onClick={onFechar} style={{background:"transparent",border:"none",color:C.textDim,
            fontSize:22,cursor:"pointer",padding:"0 4px",lineHeight:1,flexShrink:0}}>✕</button>
      </div>

      {/* ── filtros ── */}
      <div style={{padding:"11px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",
          gap:14,alignItems:"center",flexWrap:"wrap",flexShrink:0}}>
        <label style={{fontSize:12,color:C.textMuted,display:"flex",gap:6,alignItems:"center"}}>
          De
          <input type="date" value={ini} max={fim} onChange={e=>setIni(e.target.value)} style={campoData}/>
        </label>
        <label style={{fontSize:12,color:C.textMuted,display:"flex",gap:6,alignItems:"center"}}>
          até
          <input type="date" value={fim} min={ini} onChange={e=>setFim(e.target.value)} style={campoData}/>
        </label>
        <select value={uni} onChange={e=>setUni(e.target.value)} style={{...campoData,cursor:"pointer"}}>
          {UNITS.map(u=><option key={u.id} value={u.id}>{u.label}</option>)}
        </select>
        <button onClick={baixar} disabled={vazio||baixando}
          style={{marginLeft:"auto",padding:"6px 14px",borderRadius:9,fontSize:12,fontWeight:700,
            cursor:vazio?"default":(baixando?"wait":"pointer"),
            border:`1px solid ${vazio?C.border:"rgba(16,185,129,0.45)"}`,
            background:vazio?"transparent":C.greenBg,
            color:vazio?C.textDim:C.green}}>
          {baixando?"Montando…":"⤓ Planilha"}
        </button>
      </div>

      <div style={{overflow:"auto",flex:1,padding:"14px 20px 18px"}}>
        {loading&&<div style={{color:C.textDim,fontSize:13,padding:"18px 0"}}>Carregando…</div>}
        {!loading&&erro&&<div style={{color:C.amber,fontSize:13,padding:"12px 0"}}>{erro}</div>}

        {!loading&&dados&&<>
          <div style={{fontSize:11,color:C.textDim,fontWeight:600,textTransform:"uppercase",
              letterSpacing:0.3,marginBottom:7}}>
            Famílias {(!fams||fams.size===0)
              ? <span style={{fontWeight:400,textTransform:"none",letterSpacing:0}}>
                  — nenhuma marcada: contando todas</span>
              : <span style={{fontWeight:400,textTransform:"none",letterSpacing:0}}>
                  — {fams.size} marcada(s) · <span onClick={()=>setFams(new Set())}
                  style={{color:C.accent,cursor:"pointer"}}>limpar</span></span>}
          </div>
          {/* GRADE, E NÃO ETIQUETAS SOLTAS.
              Em bolinhas de largura variável, vinte famílias viram uma
              parede irregular: os nomes começam em posições diferentes
              em cada fileira e a ordem alfabética some no meio da
              bagunça. Em colunas iguais, o olho desce pela coluna e
              acha o nome. Os dois números ficam encostados à direita,
              alinhados entre si. (Bryan, 02/12/2026) */}
          <div style={{display:"grid",gap:5,marginBottom:14,
              gridTemplateColumns:"repeat(auto-fill,minmax(248px,1fr))"}}>
            {famsDoPeriodo.map(f=>{
              const on=fams?.has(f.familia);
              return <div key={f.familia} onClick={()=>toggleFam(f.familia)}
                title={`${f.familia} — ${f.abertos} abertos · ${f.baixas} baixados`}
                style={{display:"flex",alignItems:"center",gap:7,padding:"5px 9px",
                  borderRadius:8,fontSize:11.5,cursor:"pointer",minWidth:0,
                  border:`1px solid ${on?"rgba(59,130,246,0.5)":C.border}`,
                  background:on?C.accentBg:"transparent",
                  color:on?C.accent:C.textMuted}}>
                {/* Quadradinho em vez de só a cor da borda: marcado e
                    desmarcado têm de se separar num relance, e azul
                    contra cinza-escuro é pouco. */}
                <span style={{width:12,height:12,borderRadius:3,flexShrink:0,
                  border:`1px solid ${on?C.accent:C.border}`,background:on?C.accent:"transparent",
                  color:"#0b1220",fontSize:9,lineHeight:"11px",textAlign:"center",
                  fontWeight:900}}>{on?"✓":""}</span>
                <span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",
                  whiteSpace:"nowrap"}}>{f.familia}</span>
                <span style={{flexShrink:0,opacity:0.65,fontVariantNumeric:"tabular-nums",
                  fontSize:10.5}}>{f.abertos}·{f.baixas}</span>
              </div>;
            })}
          </div>

          <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:6}}>
            {kpi("Abertos no período",ag.abertos,C.text,"pedidos que entraram")}
            {kpi("Executados",ag.executados,C.green,"baixados no período")}
            {kpi("Não executados",ag.naoExecutados,C.amber,"improdutivas")}
            {kpi("Equipes",ag.equipes.length,"#8b5cf6","que baixaram algo")}
          </div>
          <div style={{fontSize:11,color:C.textDim,marginBottom:16,lineHeight:1.5}}>
            {ag.baixas>0&&<>{((100*ag.executados)/ag.baixas).toFixed(1).replace(".",",")}% das baixas do período
              foram execução. </>}
            {lidoEm&&<>Lido em {lidoEm.toLocaleString("pt-BR")}.</>}
          </div>

          {vazio
            ? <div style={{color:C.textDim,fontSize:13}}>Nada neste recorte.</div>
            : <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(330px,1fr))",gap:18}}>

            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.text,marginBottom:6}}>Por família</div>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr>
                  <th style={th}>Família</th><th style={{...th,textAlign:"right"}}>Abertos</th>
                  <th style={{...th,textAlign:"right"}}>Exec.</th>
                  <th style={{...th,textAlign:"right"}}>Improd.</th>
                  {/* Soma só das BAIXAS (executados + improdutivas). Os
                      abertos ficam de fora de propósito: são outra
                      conta, e as duas não fecham entre si. É a coluna
                      "Total baixado" da planilha. (Bryan, 10/12/2026) */}
                  <th style={{...th,textAlign:"right"}} title="Total baixado: executados + improdutivas">Total</th>
                </tr></thead>
                <tbody>{ag.familias.map(f=>
                  <tr key={f.familia}>
                    <td style={{...td,fontSize:11.5}}>{f.familia}</td>
                    <td style={{...num,fontWeight:700}}>{f.abertos}</td>
                    <td style={{...num,color:C.green}}>{f.ex}</td>
                    <td style={{...num,color:C.amber}}>{f.ne}</td>
                    <td style={{...num,fontWeight:700}}>{f.ex+f.ne}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>

            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.text,marginBottom:6}}>
                Ranking das equipes
                <span style={{fontWeight:400,color:C.textDim,fontSize:11}}> · pelo que baixaram
                  no período</span>
              </div>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <thead><tr>
                  <th style={th}>#</th><th style={th}>Quem baixou</th>
                  <th style={{...th,textAlign:"right"}}>Exec.</th>
                  <th style={{...th,textAlign:"right"}}>Improd.</th>
                  <th style={{...th,textAlign:"right"}} title="Total baixado: executados + improdutivas">Total</th>
                </tr></thead>
                <tbody>{ag.equipes.map((e,i)=>
                  <tr key={e.equipe}>
                    <td style={{...td,color:C.textDim,width:26}}>{i+1}</td>
                    <td style={{...td,fontSize:11.5}}>{e.equipe}</td>
                    <td style={{...num,fontWeight:700,color:C.green}}>{e.ex}</td>
                    <td style={{...num,color:C.amber}}>{e.ne}</td>
                    <td style={{...num,fontWeight:700}}>{e.ex+e.ne}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </div>}
        </>}
      </div>

      {!loading&&dados&&!vazio&&
        <div style={{padding:"9px 20px",borderTop:`1px solid ${C.border}`,fontSize:11,
            color:C.textDim,flexShrink:0,lineHeight:1.5}}>
          A planilha traz estas mesmas contas em abas separadas, mais uma linha por serviço dos
          dois lados — OS, endereço, quem baixou e o resultado —, que é por onde se confere no
          GEOCALL. {/* A diferença existe e é conhecida: escrever é mais barato que
                       alguém descobrir sozinho numa reunião. */}
          Os executados podem ficar 4 a 6 abaixo do painel de equipes num mês inteiro: lá a OS
          executada em dois dias conta duas passagens, aqui conta uma.
        </div>}
    </div>
  </div>;
}

/* ══════════════════════════════════════════════════════════
   ABA CONVIAS — os buracos que a prefeitura cobra

   A tag CONVIAS já existia e marcava 52 OS, sem tela nenhuma que
   mostrasse o que aconteceu com elas. Esta aba é essa tela.

   AGRUPA POR ENDEREÇO porque a prefeitura cobra o BURACO, não a OS:
   em 7 dos 43 endereços marcados existe mais de uma OS, quase sempre
   retrabalho. Quem forma o grupo é a v_convias_caso, no banco.

   A ABA SÓ EXISTE PARA QUEM TEM `pode_convias`, e a trava de verdade
   está no banco — esconder o botão não impediria ninguém de chamar o
   banco direto com a chave que está dentro do bundle.
   (Bryan, 02/12/2026)
   ══════════════════════════════════════════════════════════ */
function ConviasView({sess}){
  const [casos,setCasos]=useState(null);
  const [falha,setFalha]=useState(null);     // o MOTIVO da última leitura ruim; a frase sai no desenho
  const [carregando,setCarregando]=useState(true);
  const [busca,setBusca]=useState("");
  const [aberto,setAberto]=useState(null);   // caso_chave aberto, ou null = lista

  const [robo,setRobo]=useState(undefined);  // undefined=lendo, null=sem as tabelas

  const recarregar=useCallback(async()=>{
    setCarregando(true);
    const [r,rb]=await Promise.all([
      fetchConviasCasos(sess?.access_token),
      fetchConviasRobo(sess?.access_token).catch(()=>null),
    ]);
    /* FALHOU: a lista que já estava na tela FICA, e a frase diz o
       motivo de verdade. Antes toda falha apagava a lista e mandava
       rodar o sql/convias_casos.sql — inclusive quando o banco só
       tinha demorado, com as views no lugar havia uma semana.
       (Bryan, 09/12/2026: "algumas vezes está acontecendo isso") */
    if(r.falha) setFalha(r.falha);
    else{ setCasos(r.linhas); setFalha(null); }
    /* A faixa do robô segue a mesma regra: leitura ruim agora não
       apaga a boa de antes. Sem isso um soluço trocava a faixa por
       "a coleta automática não está ligada — rode o SQL". */
    setRobo(prev=>rb??prev??null);
    setCarregando(false);
  },[sess?.access_token]);

  useEffect(()=>{recarregar();},[recarregar]);

  const lista=useMemo(()=>{
    if(!casos) return [];
    const q=busca.trim().toUpperCase();
    const bate=c=>!q||String(c.endereco||"").toUpperCase().includes(q)
                 ||String(c.bairro||"").toUpperCase().includes(q)
                 ||String(c.caso_chave||"").toUpperCase().includes(q);
    /* Em aberto primeiro, e dentro de cada grupo o mais recente no
       topo: quem abre esta aba quer o que ainda deve resposta. */
    return casos.filter(bate).sort((a,b)=>
      (b.em_aberto?1:0)-(a.em_aberto?1:0)
      || String(b.ultima_baixa||b.marcada_em||"").localeCompare(String(a.ultima_baixa||a.marcada_em||""))
      || String(a.endereco||a.caso_chave).localeCompare(String(b.endereco||b.caso_chave),"pt-BR"));
  },[casos,busca]);

  const emAberto=lista.filter(c=>c.em_aberto).length;

  if(aberto) return <ConviasCaso sess={sess} casoChave={aberto}
    caso={casos?.find(c=>c.caso_chave===aberto)}
    outrosCasos={(casos||[]).filter(c=>c.caso_chave!==aberto)}
    onVoltar={()=>{setAberto(null);recarregar();}}/>;

  const cartao=c=>{
    const semEndereco=c.agrupamento_falhou;
    return <div key={c.caso_chave} onClick={()=>setAberto(c.caso_chave)}
      style={{padding:"11px 14px",borderRadius:11,cursor:"pointer",background:C.card,
        border:`1px solid ${c.em_aberto?"rgba(245,158,11,0.35)":C.border}`,
        display:"flex",alignItems:"center",gap:12,transition:"background 0.15s"}}
      onMouseEnter={e=>{e.currentTarget.style.background=C.rowHover;}}
      onMouseLeave={e=>{e.currentTarget.style.background=C.card;}}>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:13.5,fontWeight:600,color:C.text,overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
          {c.endereco||<span style={{color:C.amber}}>sem endereço na base</span>}
        </div>
        <div style={{fontSize:11,color:C.textDim,marginTop:2,overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
          {c.bairro||"—"}{c.atc?` · ATC ${c.atc}`:""}
          {c.os_count>1&&<span style={{color:C.accent}}> · {c.os_count} OS no mesmo lugar</span>}
          {c.pde?` · PDE ${c.pde}`:""}
        </div>
        {semEndereco&&<div style={{fontSize:10.5,color:C.amber,marginTop:3}}>
          O endereço não serviu para agrupar — esta OS está sozinha. Dá para juntá-la à mão lá dentro.
        </div>}
      </div>
      <div style={{textAlign:"right",flexShrink:0}}>
        <div style={{fontSize:11,fontWeight:700,color:c.em_aberto?C.amber:C.green}}>
          {c.em_aberto?"em aberto":"tudo baixado"}
        </div>
        <div style={{fontSize:10.5,color:C.textDim,marginTop:2}}>
          {c.ultima_baixa?`última baixa ${fmtDia(c.ultima_baixa)}`
                         :`marcada ${fmtDia(c.marcada_em)}`}
        </div>
      </div>
    </div>;
  };

  return <div>
    <div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap",marginBottom:14}}>
      <input value={busca} onChange={e=>setBusca(e.target.value)}
        placeholder="filtrar por endereço, bairro ou número da OS…"
        style={{flex:"1 1 280px",minWidth:0,background:C.cardAlt,border:`1px solid ${C.border}`,
          color:C.text,borderRadius:9,padding:"8px 12px",fontSize:13}}/>
      <div style={{fontSize:12,color:C.textDim,whiteSpace:"nowrap"}}>
        {carregando?"carregando…":casos?`${lista.length} caso(s)`:"lista não carregada"}
        {!carregando&&emAberto>0&&<span style={{color:C.amber}}> · {emAberto} em aberto</span>}
      </div>
      <button onClick={recarregar} style={{padding:"7px 13px",borderRadius:9,fontSize:12,
        fontWeight:700,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",
        color:C.textMuted}}>↻</button>
    </div>

    {/* O QUE O ROBÔ FEZ SOZINHO. Antes de 04/12/2026 só havia o botão
        "buscar fotos" dentro de cada caso, e quem abria a aba não
        tinha como saber se alguém já tinha ido buscar. Agora o robô
        vai sozinho, e a faixa é onde isso aparece — senão a coleta
        automática seria invisível e indistinguível de não existir.

        "Nunca coletada" é dito como DÍVIDA e não como defeito: são as
        OS que o robô ainda vai visitar, 8 por varredura, de propósito
        (ver o teto no sql/convias_coleta.sql). */}
    {robo&&<ConviasFaixaRobo robo={robo} tok={sess?.access_token} aoVarrer={recarregar}
      totalOS={casos?casos.reduce((s,c)=>s+(c.os_count||0),0):0}/>}
    {robo===null&&!carregando&&
      <div style={{fontSize:11.5,color:C.textDim,marginBottom:12,padding:"8px 11px",
        borderRadius:9,background:C.cardAlt,border:`1px solid ${C.border}`}}>
        🤖 A coleta automática não está ligada — rode o <b>sql/convias_coleta.sql</b> no
        Supabase. Até lá as fotos só chegam pelo botão de cada OS.
      </div>}

    {falha&&!carregando&&<div style={{color:C.amber,fontSize:12.5,padding:"10px 12px",marginBottom:10,
      borderRadius:9,background:"rgba(245,158,11,0.08)",border:"1px solid rgba(245,158,11,0.3)",lineHeight:1.5}}>
      ⚠ {fraseDaFalha(falha,!!casos?.length)}</div>}
    {!falha&&!carregando&&!lista.length&&
      <div style={{color:C.textDim,fontSize:13,padding:"14px 0"}}>
        {busca?"Nenhum caso com esse filtro.":"Nenhuma OS marcada com a etiqueta CONVIAS ainda."}
      </div>}

    <div style={{display:"grid",gap:7}}>{lista.map(cartao)}</div>
  </div>;
}

/* ── A faixa do robô ──────────────────────────────────────
   Quatro números, e cada um responde a uma pergunta diferente de quem
   abre a aba: ele foi? o que falta? o que está esperando a equipe? o
   que ele não conseguiu?

   O "esperando a equipe terminar" é o adendo do Bryan virado número:
   "algumas vezes quando a equipe está executando o serviço, eles
   sincronizam na rua, mas as fotos ainda não aparecem no GEOCALL".
   Essas OS não são dadas por encerradas, e dizer isso na tela é o que
   separa "sem foto porque não tem" de "sem foto porque ainda não". */
function ConviasFaixaRobo({robo,totalOS,tok,aoVarrer}){
  const [varrendo,setVarrendo]=useState(false);
  const [recado,setRecado]=useState("");
  const v=robo.varredura, cs=robo.coletas||[];
  const coletadas=cs.filter(c=>c.coletada_em);
  /* AS TRÊS RAZÕES DE VOLTAR CONTAM SEPARADO. Juntas num número só,
     o tropeço do robô era apresentado como "esperando a equipe
     terminar" — não-problema no lugar de defeito nosso. O texto para
     separar já está gravado no `motivo`. */
  const razao=c=>porqueVolta(c);
  const esperando=coletadas.filter(c=>razao(c)==="espera").length;
  const tropecou=cs.filter(c=>["defeito","leitura"].includes(razao(c))).length;
  const emDia=coletadas.filter(c=>!razao(c)).length;
  const travadas=cs.filter(c=>!c.coletada_em&&(c.tentativas||0)>=3).length;
  const faltam=Math.max(0,totalOS-coletadas.length);
  const nunca=!v||v.resumo==="ainda não rodou";

  const n=(valor,texto,cor)=><span style={{whiteSpace:"nowrap"}}>
    <b style={{color:cor||C.text}}>{valor}</b>{" "}
    <span style={{color:C.textDim}}>{texto}</span></span>;

  return <div style={{marginBottom:12,padding:"9px 12px",borderRadius:9,
    background:C.cardAlt,border:`1px solid ${C.border}`,fontSize:11.5,
    display:"flex",gap:14,alignItems:"center",flexWrap:"wrap"}}>
    <span style={{whiteSpace:"nowrap",color:C.textMuted}}>
      🤖 {nunca?"a varredura ainda não rodou"
            :`varreu ${fmtDate(v.quando)}`}
    </span>
    {!nunca&&<>
      {n(emDia,"em dia",C.green)}
      {esperando>0&&n(esperando,"esperando a equipe terminar",C.amber)}
      {tropecou>0&&n(tropecou,"o robô não conseguiu ler",C.red)}
      {faltam>0&&n(faltam,"ainda sem primeira coleta",C.accent)}
      {travadas>0&&n(travadas,"desistiu depois de 3 tentativas",C.red)}
      {v.enfileiradas>0&&n(v.enfileiradas,"na fila agora")}
    </>}
    {esperando>0&&<span style={{color:C.textDim,flexBasis:"100%",fontSize:10.5}}>
      Etapa sincronizada na rua e ainda sem resultado não tem foto no GEOCALL — o robô
      volta nessas OS em vez de dá-las por prontas.
    </span>}
    {tropecou>0&&<span style={{color:C.textDim,flexBasis:"100%",fontSize:10.5}}>
      Nessas, a foto está no GEOCALL e não veio — etapa que não abriu ou download que falhou.
      O robô insiste, mas vale conferir no GEOCALL se continuar aparecendo.
    </span>}

    {/* VARRER AGORA, À MÃO. A varredura automática só enfileira das
        19h às 7h: o robô entra no GEOCALL com o login do Bryan, e
        sessão de robô disputando com sessão de gente derruba a coleta
        (medido em 26/11, e de novo na primeira rodada automática, em
        04/12 às 09:21). O botão existe porque testar precisa ser
        possível na hora — e o aviso ao lado existe porque usá-lo às
        2h da tarde põe o robô dentro do GEOCALL junto com quem
        clicou. (Bryan, 04/12/2026) */}
    <span style={{flexBasis:"100%",display:"flex",gap:9,alignItems:"center",flexWrap:"wrap",marginTop:2}}>
      <button onClick={async()=>{
        setVarrendo(true);setRecado("");
        try{
          const n=await varrerConviasAgora(tok);
          setRecado(n.length
            ? `${n.length} OS na fila: ${n.map(x=>`${x.numero_os} (${x.motivo})`).join(", ")}`
            : "nada novo para coletar agora");
          await aoVarrer?.();
        }catch(e){ setRecado("não deu: "+String(e.message||e)); }
        setVarrendo(false);
      }} disabled={varrendo}
        style={{fontSize:10.5,padding:"4px 10px",borderRadius:7,cursor:varrendo?"wait":"pointer",
          background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`}}>
        {varrendo?"varrendo…":"varrer agora"}
      </button>
      <span style={{fontSize:10,color:C.textDim}}>
        Sozinho, o robô só busca das 19h às 7h, para não disputar o GEOCALL com você.
        Forçando agora, saia do GEOCALL enquanto ele coleta.
      </span>
    </span>
    {recado&&<span style={{flexBasis:"100%",fontSize:10.5,color:C.textMuted}}>{recado}</span>}
  </div>;
}

/* ── A tela de um caso: a história de cada OS daquele buraco ──
   Duas exceções conscientes do projeto aparecem AQUI, e a tela as diz
   em voz alta porque quem olha vai comparar com as outras abas:
   entram as passagens que não encerram a OS (fim do dia, serviço não
   concluído), e a OS aparece com todos os seus serviços, não só o
   marcado. O porquê das duas está no sql/convias_etapa.sql. */
function ConviasCaso({sess,casoChave,caso,outrosCasos,onVoltar}){
  const [dados,setDados]=useState(null);
  const [erro,setErro]=useState("");
  const [carregando,setCarregando]=useState(true);
  const [criando,setCriando]=useState(null);     // numero_os com o formulário aberto
  const [salvando,setSalvando]=useState(false);
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  const [pedidos,setPedidos]=useState([]);
  const [lupa,setLupa]=useState(null);
  const [subindo,setSubindo]=useState(null);     // etapa_chave recebendo foto
  const [robo,setRobo]=useState(undefined);      // undefined=lendo, null=sem as tabelas
  const [relatorio,setRelatorio]=useState(null); // null=sem as tabelas do relatório
  const [montando,setMontando]=useState(false);
  const arrastada=useRef(null);

  const recarregar=useCallback(async()=>{
    setCarregando(true);setErro("");
    const r=await fetchConviasCaso(sess?.access_token,casoChave);
    if(!r) setErro("Não consegui ler este caso.");
    else setDados(r);
    setCarregando(false);
  },[sess?.access_token,casoChave]);
  useEffect(()=>{recarregar();},[recarregar]);

  /* As fotos vêm depois das etapas, numa busca própria: a tela já
     serve sem elas, e esperar o bucket assinar dezenas de URLs antes
     de desenhar a história deixaria a aba lenta à toa. */
  const recarregarFotos=useCallback(async(listaOS)=>{
    if(!listaOS?.length) return;
    try{
      const f=await fetchConviasFotos(sess?.access_token,listaOS);
      setFotos(f||[]);
      const caminhos=(f||[]).map(x=>x.caminho_min||x.caminho);
      if(caminhos.length) setUrls(await assinarConvias(sess.access_token,caminhos));
      setPedidos(await fetchPedidosConvias(sess.access_token,listaOS));
      /* A MEMÓRIA DO ROBÔ VEM NA MESMA LEVADA das fotos, e não num
         efeito próprio: as duas mudam juntas (o robô grava a memória
         no fim da coleta), e um efeito separado leria uma das duas
         velha. É o mesmo defeito da coluna Entradas de 30/11 —
         número velho encostado em número novo. */
      setRobo(await fetchConviasRobo(sess.access_token));
    }catch(e){ setErro(String(e.message||e)); }
  },[sess?.access_token]);

  /* O relatório é lido uma vez, com o caso. `null` quer dizer que o
     sql/convias_relatorio.sql ainda não foi rodado — e aí o botão nem
     aparece, em vez de aparecer e dar erro ao clicar. */
  useEffect(()=>{let vivo=true;
    (async()=>{ const r=await fetchRelatorio(sess?.access_token,casoChave);
                if(vivo) setRelatorio(r); })();
    return()=>{vivo=false;};
  },[sess?.access_token,casoChave]);

  useEffect(()=>{ if(dados?.os?.length) recarregarFotos(dados.os.map(o=>o.numero_os)); },
    [dados,recarregarFotos]);

  /* O VIGIA DA COLETA. Sem ele, clicar em "buscar fotos" não mudava
     mais nada na tela: o robô levava uns minutos, terminava, e a
     única forma de saber era sair da página e entrar de novo.
     (Bryan, 04/12/2026)

     Só roda enquanto há pedido na fila — tela parada não fica
     batendo no banco —, e quando o último sai da fila ele busca as
     fotos UMA vez e para sozinho. 15 segundos porque a coleta leva
     minutos: olhar mais rápido não adianta e só gasta. */
  const listaOS=useMemo(()=>(dados?.os||[]).map(o=>o.numero_os).join(","),[dados]);
  const coletando=useMemo(()=>pedidos.some(p=>["na_fila","coletando"].includes(p.estado)
    &&listaOS.split(",").includes(String(p.numero_os))),[pedidos,listaOS]);

  useEffect(()=>{
    if(!coletando||!listaOS) return;
    let vivo=true;
    const t=setInterval(async()=>{
      try{
        const ps=await fetchPedidosConvias(sess.access_token,listaOS.split(","));
        if(!vivo) return;
        setPedidos(ps);
        const aindaNaFila=ps.some(p=>["na_fila","coletando"].includes(p.estado)
          &&listaOS.split(",").includes(String(p.numero_os)));
        /* Terminou: as fotos novas só existem depois disto. Recarregar
           a cada volta do vigia faria as miniaturas piscarem à toa. */
        if(!aindaNaFila) await recarregarFotos(listaOS.split(","));
      }catch{ /* a próxima volta tenta de novo */ }
    },15000);
    return()=>{vivo=false;clearInterval(t);};
  },[coletando,listaOS,sess?.access_token,recarregarFotos]);

  const porOS=useMemo(()=>{
    if(!dados) return [];
    return dados.os.map(o=>{
      const etapas=ordenarEtapas(dados.etapas.filter(e=>e.numero_os===o.numero_os));
      const {porEtapa,soltas}=casarFotosComEtapas(etapas,fotos.filter(f=>f.numero_os===o.numero_os));
      const meus=pedidos.filter(p=>p.numero_os===o.numero_os);
      return {...o,etapas,porEtapa,soltas,
        pedido:meus.find(p=>["na_fila","coletando"].includes(p.estado)),
        ultimo:meus[0]};   // a busca já vem em ordem de pedido_em desc
    });
  },[dados,fotos,pedidos]);

  const aviso=(txt,cor=C.textDim)=>
    <div style={{fontSize:11,color:cor,marginTop:4,lineHeight:1.45}}>{txt}</div>;

  async function criar(numero_os,form){
    setSalvando(true);
    try{
      await criarEtapa(sess.access_token,{numero_os,...form,
        usuarioId:idDaSessao(sess),usuarioNome:sess.perfil?.nome||sess.perfil?.email});
      setCriando(null); await recarregar();
    }catch(e){ setErro(String(e.message||e)); }
    setSalvando(false);
  }

  async function soltar(numero_os,alvoChave){
    const de=arrastada.current; arrastada.current=null;
    if(!de||de===alvoChave) return;
    const atual=porOS.find(o=>o.numero_os===numero_os);
    if(!atual) return;
    const chaves=atual.etapas.map(e=>e.etapa_chave);
    const i=chaves.indexOf(de), j=chaves.indexOf(alvoChave);
    if(i<0||j<0) return;
    chaves.splice(j,0,chaves.splice(i,1)[0]);
    /* Desenha a ordem nova antes de o banco responder: arrastar que
       demora meio segundo para mexer parece que não funcionou, e a
       pessoa arrasta de novo. */
    setDados(d=>({...d,etapas:d.etapas.map(e=>e.numero_os===numero_os
      ?{...e,posicao:chaves.indexOf(e.etapa_chave)+1}:e)}));
    try{ await salvarOrdem(sess.access_token,numero_os,chaves,idDaSessao(sess)); }
    catch(e){ setErro(String(e.message||e)); recarregar(); }
  }

  async function subir(numero_os,etapa_chave,arquivos){
    if(!arquivos?.length) return;
    setSubindo(etapa_chave);setErro("");
    try{
      for(const f of arquivos)
        await subirFotoConvias(sess.access_token,{numero_os,etapa_chave,arquivo:f.name,
          blob:f,usuarioId:idDaSessao(sess)});
      await recarregarFotos(dados.os.map(o=>o.numero_os));
    }catch(err){ setErro(String(err.message||err)); }
    setSubindo(null);
  }

  const tira=(lista,numero_os,etapa_chave)=>
    <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:6,paddingLeft:24}}>
      {lista.map(f=>{
        const u=urls[f.caminho_min]||urls[f.caminho];
        return <span key={f.id} onClick={()=>setLupa({...f,numero_os})}
          title={`${f.arquivo}${f.tirada_em?" · "+String(f.tirada_em).slice(0,5):""} · ${f.origem}`}
          style={{position:"relative",width:52,height:52,borderRadius:7,overflow:"hidden",
            cursor:"zoom-in",border:`1px solid ${C.border}`,background:C.cardAlt,flexShrink:0}}>
          {u&&<img src={u} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>}
          {/* A foto de álbum não passou pelo PDA no campo: alguém a
              subiu à mão e ela pode ser de outro dia. A de origem
              'manual' veio por aqui. As três não valem o mesmo, e a
              etiqueta é a mesma regra que a aba Análise já usa. */}
          {f.origem!=="geocall"&&<span style={{position:"absolute",top:2,right:2,fontSize:8,
            fontWeight:900,padding:"0 3px",borderRadius:4,color:"#0b1220",
            background:f.origem==="album"?"#60a5fa":"#34d399"}}>
            {f.origem==="album"?"G":"M"}</span>}
        </span>;
      })}
      <label style={{width:52,height:52,borderRadius:7,border:`1px dashed ${C.border}`,
        display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",
        color:C.textDim,fontSize:18,flexShrink:0}}
        title="subir foto nesta etapa">
        {subindo===etapa_chave?"…":"+"}
        <input type="file" accept="image/*" multiple style={{display:"none"}}
          onChange={ev=>{subir(numero_os,etapa_chave,[...ev.target.files]);ev.target.value="";}}/>
      </label>
    </div>;

  const linha=(e,numero_os)=>{
    const manual=e.origem==="manual";
    const naoEncerra=["FJL","901200","902900"].includes(String(e.cod_resultado||""));
    return <div key={e.etapa_chave} draggable
      onDragStart={()=>{arrastada.current=e.etapa_chave;}}
      onDragOver={ev=>ev.preventDefault()}
      onDrop={()=>soltar(numero_os,e.etapa_chave)}
      style={{display:"flex",gap:10,padding:"8px 11px",borderRadius:9,cursor:"grab",
        background:manual?"rgba(59,130,246,0.06)":C.cardAlt,
        border:`1px solid ${manual?"rgba(59,130,246,0.3)":C.border}`}}>
      <span style={{color:C.textDim,fontSize:13,flexShrink:0,cursor:"grab"}}
        title="arraste para mudar a ordem">⠿</span>
      <span style={{flexShrink:0,width:52,fontSize:11.5,color:C.textDim,
        fontVariantNumeric:"tabular-nums"}}>{e.data?fmtDia(e.data):"—"}</span>
      <span style={{flex:1,minWidth:0}}>
        <span style={{fontSize:12.5,color:C.text,display:"block"}}>
          {e.tse||e.tss||"(sem nome)"}
          {manual&&<span style={{marginLeft:7,fontSize:10,fontWeight:700,color:C.accent,
            padding:"1px 6px",borderRadius:20,border:`1px solid rgba(59,130,246,0.4)`}}>à mão</span>}
        </span>
        <span style={{fontSize:11,color:C.textDim,display:"block",marginTop:1}}>
          {manual
            ? `${e.criado_por_nome||"—"}${e.texto?" · "+e.texto:""}`
            : `${e.equipe||"—"}${e.resultado?" · "+e.resultado:""}`}
        </span>
        {/* O ROBÔ NÃO FOTOGRAFA PASSAGEM QUE NÃO ENCERRA A OS, e o
            Bryan decidiu manter assim no CONVIAS também ("pode pular
            como no robô das fotos", 04/12/2026). Medido no mesmo dia:
            34 das 76 etapas das OS marcadas são FIM DO DIA ou
            CONTINUA, em 17 OS, e cinco dessas OS têm só etapas
            dessas. Então esta linha é o que sobra — e é necessária:
            etapa vazia sem explicação faria quem monta o relatório da
            prefeitura concluir que a equipe não registrou nada. */}
        {naoEncerra&&<span style={{fontSize:10,color:C.textDim,display:"block",marginTop:2,
          fontStyle:"italic"}}>
          o robô não busca foto de passagem que não encerra a OS — havendo foto aqui, suba-a pelo +
        </span>}
      </span>
      {!manual&&<span style={{flexShrink:0,fontSize:10.5,fontWeight:700,alignSelf:"center",
        color:e.executado?C.green:(naoEncerra?C.textDim:C.amber)}}>
        {e.executado?"executado":(naoEncerra?"passou":"improdutiva")}
      </span>}
      {manual&&<span onClick={async ev=>{ev.stopPropagation();
          if(!window.confirm("Apagar esta etapa?"))return;
          try{await apagarEtapa(sess.access_token,e.etapa_id);await recarregar();}
          catch(err){setErro(String(err.message||err));}}}
        style={{flexShrink:0,alignSelf:"center",color:C.textDim,fontSize:13,cursor:"pointer"}}
        title="apagar esta etapa">✕</span>}
    </div>;
  };

  /* A etapa e as fotos dela, juntas. Separado da `linha` porque a
     linha é arrastável e a tira de fotos não pode ser: arrastar uma
     foto sairia movendo a etapa inteira. */
  const bloco=(e,o)=>{
    const lista=o.porEtapa?.get(e.etapa_chave)||[];
    return <div key={e.etapa_chave}>
      {linha(e,o.numero_os)}
      {tira(lista,o.numero_os,e.etapa_chave)}
    </div>;
  };

  return <div>
    <div style={{display:"flex",alignItems:"flex-start",gap:12,marginBottom:16,flexWrap:"wrap"}}>
      <button onClick={onVoltar} style={{padding:"7px 13px",borderRadius:9,fontSize:12,
        fontWeight:700,cursor:"pointer",border:`1px solid ${C.border}`,background:"transparent",
        color:C.textMuted}}>← casos</button>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>
          {caso?.endereco||casoChave}</div>
        <div style={{fontSize:12,color:C.textDim,marginTop:2}}>
          {caso?.bairro||"—"}{caso?.atc?` · ATC ${caso.atc}`:""} · {porOS.length} OS marcada(s)
          {caso?.pde?` · PDE ${caso.pde}`:""}
        </div>
      </div>
      {/* O BOTÃO FICA NO CASO, NÃO NA OS, porque o relatório é do
          endereço: o cabeçalho do modelo traz as duas OS do mesmo
          buraco numa linha só. (Bryan, 04/12/2026) */}
      {relatorio!==null&&<button onClick={()=>setMontando(m=>!m)}
        style={{padding:"7px 13px",borderRadius:9,fontSize:12,fontWeight:700,cursor:"pointer",
          border:`1px solid ${montando?C.accent:C.border}`,background:montando?C.accentBg:"transparent",
          color:montando?C.accent:C.textMuted}}>
        📄 {montando?"fechar o relatório":"montar relatório"}
      </button>}
    </div>

    {montando&&relatorio&&<RelatorioConvias
      casoChave={casoChave} caso={caso} porOS={porOS} fotos={fotos} urls={urls}
      inicial={relatorio} sess={sess}
      onFechar={()=>setMontando(false)}
      onGravou={async()=>setRelatorio(await fetchRelatorio(sess?.access_token,casoChave))}/>}

    {erro&&<div style={{color:C.amber,fontSize:13,marginBottom:12}}>{erro}</div>}
    {carregando&&<div style={{color:C.textDim,fontSize:13}}>Carregando…</div>}

    {coletando&&<div style={{marginBottom:12,padding:"8px 12px",borderRadius:9,fontSize:12,
        border:`1px solid rgba(59,130,246,0.4)`,background:C.accentBg,color:C.accent}}>
      🤖 O robô está buscando as fotos no GEOCALL. Leva alguns minutos e a tela se atualiza
      sozinha quando ele terminar — não precisa sair e voltar.
    </div>}

    {lupa&&<LupaConvias foto={lupa} urls={urls} sess={sess} onFechar={()=>setLupa(null)}
      onApagou={async()=>{setLupa(null);await recarregarFotos(dados.os.map(o=>o.numero_os));}}/>}

    {porOS.map(o=><div key={o.numero_os} style={{marginBottom:18,background:C.card,
        border:`1px solid ${C.border}`,borderRadius:12,padding:"13px 15px"}}>
      <div style={{display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",marginBottom:8}}>
        <span style={{fontSize:13.5,fontWeight:700,color:C.text,
          fontVariantNumeric:"tabular-nums"}}>OS {o.numero_os}</span>
        <span style={{fontSize:11.5,color:C.textDim,flex:1,minWidth:0,overflow:"hidden",
          textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{o.tss_marcado}</span>
        <span style={{fontSize:11,color:C.textDim}}>entrou {fmtDia(o.primeira_entrada)}</span>
        <button disabled={!!o.pedido} onClick={async()=>{
            try{
              const r=await pedirFotosConvias(sess.access_token,o.numero_os,idDaSessao(sess));
              setErro(r.jaExistia?"Já existe um pedido na fila para esta OS — o robô vai chegar nela.":"");
              setPedidos(await fetchPedidosConvias(sess.access_token,dados.os.map(x=>x.numero_os)));
            }catch(err){ setErro(String(err.message||err)); }}}
          title={o.pedido?"o robô já tem esta OS na fila":"o robô abre esta OS no GEOCALL e baixa as fotos de cada etapa"}
          style={{padding:"4px 11px",borderRadius:8,fontSize:11.5,fontWeight:700,
            cursor:o.pedido?"default":"pointer",border:`1px solid ${C.border}`,
            background:"transparent",color:o.pedido?C.textDim:C.textMuted}}>
          {o.pedido?(o.pedido.estado==="coletando"?"🤖 coletando…":"🤖 na fila")
            :(robo?.porOS?.get(String(o.numero_os))?.coletada_em?"🤖 buscar de novo":"🤖 buscar fotos")}
        </button>
        <button onClick={()=>setCriando(criando===o.numero_os?null:o.numero_os)}
          style={{padding:"4px 11px",borderRadius:8,fontSize:11.5,fontWeight:700,cursor:"pointer",
            border:`1px solid rgba(59,130,246,0.4)`,background:C.accentBg,color:C.accent}}>
          + etapa à mão
        </button>
        {/* A SAÍDA PARA QUANDO O ENDEREÇO MENTIR, que o cartão da lista
            promete. É também o que separa duas cobranças diferentes no
            mesmo lugar, enquanto não guardamos o protocolo. */}
        <select value="" onChange={async ev=>{
            const v=ev.target.value; ev.target.value="";
            if(!v) return;
            try{
              await moverOS(sess.access_token,o.numero_os,
                v==="auto"?null:(v==="sozinha"?`SEPARADA ${o.numero_os}`:v),idDaSessao(sess));
              onVoltar();     // o grupo mudou: a lista de casos é quem sabe desenhar isso
            }catch(err){ setErro(String(err.message||err)); }}}
          title="tirar esta OS deste caso, ou juntá-la a outro"
          style={{background:C.cardAlt,border:`1px solid ${C.border}`,color:C.textDim,
            borderRadius:8,padding:"4px 7px",fontSize:11,cursor:"pointer"}}>
          <option value="">mover…</option>
          <option value="sozinha">deixar sozinha num caso só dela</option>
          <option value="auto">voltar ao automático (pelo endereço)</option>
          {(outrosCasos||[]).map(c=>
            <option key={c.caso_chave} value={c.caso_chave}>
              juntar a: {String(c.endereco||c.caso_chave).slice(0,44)}
            </option>)}
        </select>
      </div>

      {/* O ESTADO DA COLETA AUTOMÁTICA, por OS. Esta linha responde a
          pergunta que a grade de fotos não responde: "está sem foto
          porque não tem, ou porque ainda não foi?". Sem ela, a coleta
          automática seria um robô invisível — e quem monta o
          relatório para a prefeitura decidiria com a grade vazia sem
          saber que o robô ainda vai voltar ali. (04/12/2026) */}
      {/* O ESTADO DO ROBÔ SÓ APARECE SE A OS JÁ TEM ETAPA.
          Numa OS sem etapa nenhuma, o que o robô fez não interessa a
          quem olha: não havia o que buscar. Liderar com "desistiu
          depois de 3 tentativas" numa OS que entrou hoje põe o
          encanamento na frente do fato, e o fato é que ninguém
          executou nada ainda. O recado passa a sair embaixo, junto da
          lista vazia, com o robô rebaixado a nota de rodapé.
          (Bryan, 04/12/2026: "o mais correto para o usuário final
           seria um aviso mostrando que ainda não foi finalizada
           nenhuma etapa ainda nessa OS") */}
      {!!o.etapas.length&&(()=>{
        /* `trim()` porque as chaves do Map são trimadas: um espaço no
            numero_os faria a busca errar e a linha ficaria para
            sempre em "o robô ainda não visitou". */
        const k=robo?.porOS?.get(String(o.numero_os).trim());
        if(!k) return robo?<div style={{fontSize:10.5,color:C.textDim,marginBottom:7}}>
            🤖 o robô ainda não visitou esta OS — ele vai, sem precisar de clique.
          </div>:null;
        const razao=porqueVolta(k);
        /* A LEITURA SUSPEITA É VERMELHA, não âmbar: o robô leu zero
            etapa numa OS que tem etapa na execução, e isso é tela
            quebrada — não a OS estando vazia. Era o caminho em que a
            OS saía selada "em dia", em cinza. */
        if(razao==="leitura") return <div style={{fontSize:10.5,color:C.red,marginBottom:7,lineHeight:1.45}}>
            ⚠ A última leitura do GEOCALL veio sem etapa nenhuma, mas a execução tem{" "}
            {k.etapas_execucao} — quem falhou foi a leitura, não a OS. O robô volta nela.
          </div>;
        if(!k.coletada_em) return <div style={{fontSize:10.5,color:C.accent,marginBottom:7}}>
            🤖 na vez dela{(k.tentativas||0)>=3?" — desistiu depois de 3 tentativas; o botão força outra"
                                              :` (${k.motivo||"na fila"})`}
          </div>;
        if(razao) return <div style={{fontSize:10.5,marginBottom:7,
          color:razao==="defeito"?C.red:C.amber}}>
          🤖 o robô volta nesta OS: {k.motivo}
          {(k.revisitas||0)>=10&&" (10 voltas já dadas — agora só volta se algo mudar)"}
        </div>;
        /* Os dois números vêm da MESMA contagem no banco, feita no fim
            da coleta. Antes um era o total da OS e o outro as etapas
            daquela rodada, e uma revisita sem foto nova escrevia "10
            foto(s) em 0 etapa(s)". */
        return <div style={{fontSize:10.5,marginBottom:7,color:C.textDim}}>
          🤖 coletada {fmtDate(k.coletada_em)} · {k.fotos} foto(s) em {k.etapas_com_foto} etapa(s)
        </div>;
      })()}

      {/* O QUE O ROBÔ DISSE, NA TELA. O número de fotos que ele não
          conseguiu baixar vivia só no `erro` do pedido, que ninguém
          abre — e quem monta o relatório para a prefeitura olha a
          grade, vê as fotos que estão lá e não tem como saber que
          faltam três. O anti-objetivo deste projeto é taxativo sobre
          isso. (03/12/2026) */}
      {/* "NENHUMA FOTO" NÃO É DEFEITO DO ROBÔ. O GEOCALL guarda foto
          de baixa feita pelo PDA, no campo; baixa interna não carrega
          foto nenhuma, e é o que a bolinha verde do Status de
          Validação indica. O robô marca o pedido como falhou porque,
          para o orquestrador, pedido sem resultado é falha — mas na
          tela isso aparecia como "a coleta falhou", e quem lê conclui
          que o robô está quebrado. (04/12/2026) */}
      {/* E DESDE 04/12/2026 ELE SAI COMO "PRONTO, SEM FOTO", não como
          falha: com o robô varrendo sozinho, as 29 OS que não têm uma
          linha na `execucao` dariam 29 alarmes por dia para 29
          não-problemas. O texto do próprio robô diz qual é o caso
          (OS sem etapa, etapa sem resultado, fim do dia), e é melhor
          que a frase genérica de antes. */}
      {!!o.etapas.length&&o.ultimo&&!o.ultimo.fotos&&o.ultimo.erro&&
       (o.ultimo.estado==="pronto"||/nenhuma foto/i.test(String(o.ultimo.erro||"")))&&
        <div style={{fontSize:11,color:C.textDim,marginBottom:7,lineHeight:1.45}}>
          {o.ultimo.estado==="pronto"?o.ultimo.erro
            :"O GEOCALL não tem foto desta OS — costuma ser baixa feita internamente, que não carrega foto."}
          {" "}Havendo foto noutro lugar, suba-a pelo + da etapa.
        </div>}
      {!!o.etapas.length&&o.ultimo&&o.ultimo.estado==="falhou"&&
       !/nenhuma foto/i.test(String(o.ultimo.erro||""))&&
        <div style={{fontSize:11,color:C.red,marginBottom:7,lineHeight:1.45}}>
          ⚠ A última coleta do robô falhou{o.ultimo.erro?`: ${o.ultimo.erro}`:"."} Clique em buscar
          fotos para tentar de novo.
        </div>}
      {/* `fotos>0`: ressalva é para quando VEIO foto e falta alguma.
          Sem isto, a OS que saiu "pronto, sem foto" mostraria o mesmo
          texto duas vezes — em cinza acima e em âmbar aqui. */}
      {o.ultimo&&o.ultimo.estado==="pronto"&&o.ultimo.erro&&o.ultimo.fotos>0&&
        <div style={{fontSize:11,color:C.amber,marginBottom:7,lineHeight:1.45}}>
          ⚠ A coleta terminou, mas com perda: {o.ultimo.erro}
        </div>}

      {criando===o.numero_os&&<FormEtapa salvando={salvando}
        onCancelar={()=>setCriando(null)} onSalvar={f=>criar(o.numero_os,f)}/>}

      <div style={{display:"grid",gap:5}}>
        {o.etapas.length?o.etapas.map(e=>bloco(e,o))
          /* O FATO É O TEXTO MAIS CLARO DA CAIXA, e a ressalva do robô
             o mais apagado. Na primeira versão era o contrário (o
             rodapé em `textMuted`, mais claro que a mensagem em
             `textDim`), e o olho ia para a nota de rodapé. */
          :<div style={{fontSize:12,color:C.textMuted,padding:"6px 2px",lineHeight:1.5}}>
             {/* "FINALIZADA" E "ATÉ AGORA" SÃO AS DUAS PALAVRAS QUE
                 FAZEM ESTA FRASE SER VERDADE, e nenhuma é enfeite.
                 A linha do tempo é montada da tabela `execucao`, que o
                 `robo-execucoes` atualiza de madrugada (medido: rodou
                 às 00:30 em 17 e 18/11). Então um serviço executado
                 HOJE ainda não está aqui. Escrever "nenhuma etapa"
                 seco afirmaria coisa sobre o GEOCALL que esta tela não
                 tem como saber — e quem monta o relatório da
                 prefeitura decidiria com base nisso. */}
             Nenhuma etapa finalizada nesta OS até agora, e nenhuma criada à mão aqui.
             Quando a equipe finalizar o serviço, a etapa e as fotos aparecem sozinhas —
             a lista de execuções é atualizada de madrugada, então o que foi feito hoje
             entra amanhã.
             {/* O ROBÔ VIRA NOTA DE RODAPÉ, MAS NÃO SOME. Numa OS sem
                 etapa ele não perdeu nada — exceto no caso de cima, o
                 serviço executado hoje: aí o GEOCALL já tem foto que a
                 nossa tabela ainda não conhece, e aí a falha dele
                 custa. Cinza e miúdo porque é ressalva, não alarme. */}
             {(()=>{
               const k=robo?.porOS?.get(String(o.numero_os).trim());
               const tropecou=(k&&!k.coletada_em&&(k.tentativas||0)>=3)
                           || o.ultimo?.estado==="falhou";
               return tropecou?<div style={{marginTop:6,fontSize:10.5,color:C.textDim}}>
                 O robô não conseguiu abrir esta OS no GEOCALL nas últimas tentativas. Se a
                 equipe executou hoje, pode haver foto lá que ainda não veio — o botão
                 “buscar fotos” tenta de novo na hora.
               </div>:null;
             })()}
           </div>}
      </div>

      {/* FOTO SEM DONO APARECE ASSIM MESMO, e não chutada numa etapa.
          O robô lê na tela do GEOCALL o serviço e o resultado da
          etapa, mas não a data — e a chave de uma etapa é (OS,
          serviço, dia). Quando o mesmo serviço foi feito em dois
          dias, não dá para saber de qual passagem é a foto. Chutar
          poria a foto na passagem errada de um relatório que vai
          para a prefeitura; aqui ela fica visível e honesta. */}
      {o.soltas?.length>0&&<div style={{marginTop:10,padding:"9px 11px",borderRadius:9,
          border:`1px dashed ${C.border}`,background:C.cardAlt}}>
        <div style={{fontSize:11.5,color:C.textMuted,fontWeight:600}}>
          {o.soltas.length} foto(s) desta OS sem etapa certa
        </div>
        {/* O MOTIVO DE CADA UMA, e não uma frase fixa. A mensagem era
            sempre "o mesmo serviço aparece em mais de uma passagem" —
            falsa quando o motivo real é que nenhuma etapa casou, e aí
            ela escondia um problema de dado atrás de uma explicação
            tranquilizadora. (03/12/2026) */}
        {[...new Set(o.soltas.map(f=>f._motivo))].map(m=>
          <div key={m} style={{fontSize:10.5,color:C.textDim,marginTop:2,lineHeight:1.45}}>
            {m==="mais de uma etapa com este serviço"
              ? "· O mesmo serviço aparece em mais de uma passagem, então não dá para saber de qual delas é a foto."
              : m==="a etapa em que ela estava foi apagada"
              ? "· A etapa em que ela estava foi apagada; a foto continua aqui."
              : "· Nenhuma etapa desta OS casa com o serviço que veio na foto — pode ser rótulo diferente entre a tela do GEOCALL e a base de execuções."}
          </div>)}
        <div style={{fontSize:10.5,color:C.textDim,marginTop:3,lineHeight:1.45}}>
          Sabendo a etapa certa, suba a foto nela pelo + e apague esta.
        </div>
        {tira(o.soltas,o.numero_os,"")}
      </div>}

      {/* As três coisas que a tela precisa dizer em voz alta, para
          ninguém ler o número errado comparando com as outras abas. */}
      {/* O TESTE É NO NÍVEL DA OS, e não nas etapas dela. Era
          `o.etapas.some(...)`, e aí a OS de agosto SEM nenhuma linha
          na execucao — exatamente o caso para o qual o aviso foi
          escrito — não tinha etapa para carregar a marca, o aviso
          não aparecia, e o que sobrava na tela era "Nenhuma etapa
          ainda", que é "a equipe nunca foi". (03/12/2026) */}
      {o.primeira_entrada&&String(o.primeira_entrada)<"2026-09-01"&&
        aviso("⚠ Esta OS começou antes de 01/09/2026, e a base de execuções só tem de setembro em diante — pode faltar etapa aqui que aconteceu de verdade.",C.amber)}
      {aviso("As passagens que não encerram a OS (fim do dia, serviço não concluído) entram aqui de propósito: são a prova de que a equipe esteve no local. As outras abas do site não as contam.")}
      {aviso("A contagem é por dia e serviço: duas passagens da mesma equipe no mesmo dia e serviço aparecem como uma.")}
    </div>)}
  </div>;
}

/* O formulário da etapa à mão. VISTORIA vem preenchido porque é o que
   ela é em quase todo caso — o motoboy vai, fotografa para demarcar o
   serviço, e só então a OS é pedida. */
function FormEtapa({onSalvar,onCancelar,salvando}){
  const [nome,setNome]=useState("VISTORIA");
  const [data,setData]=useState(new Date().toISOString().slice(0,10));
  const [texto,setTexto]=useState("");
  const campo={background:C.cardAlt,border:`1px solid ${C.border}`,color:C.text,
    borderRadius:8,padding:"6px 9px",fontSize:12.5,colorScheme:"var(--c-scheme)"};
  return <div style={{padding:"11px 12px",borderRadius:10,marginBottom:9,
      border:`1px solid rgba(59,130,246,0.4)`,background:"rgba(59,130,246,0.05)"}}>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>
      <input value={nome} onChange={e=>setNome(e.target.value)} placeholder="nome da etapa"
        style={{...campo,flex:"1 1 180px",minWidth:0}}/>
      <input type="date" value={data} onChange={e=>setData(e.target.value)} style={campo}/>
    </div>
    <textarea value={texto} onChange={e=>setTexto(e.target.value)} rows={2}
      placeholder="o que foi visto, o que precisa ser feito…"
      style={{...campo,width:"100%",boxSizing:"border-box",resize:"vertical",marginBottom:8}}/>
    <div style={{display:"flex",gap:8,alignItems:"center"}}>
      <button disabled={salvando||!nome.trim()} onClick={()=>onSalvar({nome,data,texto})}
        style={{padding:"5px 13px",borderRadius:8,fontSize:12,fontWeight:700,
          cursor:salvando?"wait":"pointer",border:`1px solid ${C.greenBorder}`,
          background:C.greenBg,color:C.green,opacity:nome.trim()?1:0.45}}>
        {salvando?"salvando…":"criar etapa"}</button>
      <span onClick={onCancelar} style={{fontSize:12,color:C.textDim,cursor:"pointer"}}>cancelar</span>
      <span style={{fontSize:10.5,color:C.textDim,marginLeft:"auto"}}>
        quem criou e quando ficam gravados sozinhos</span>
    </div>
  </div>;
}

/* A foto grande. Abre a ORIGINAL, não a miniatura: a miniatura serve
   para a grade carregar rápido, e quem clica quer ver o recorte da
   vala de perto. A etiqueta de origem aparece aqui também, porque é
   na foto grande que alguém decide se ela serve de prova. */
/* ── O RELATÓRIO TÉCNICO DE VISTORIA ──────────────────────
   Tudo aqui é cópia do modelo que o Bryan mandou em 04/12/2026
   (`DI - ESTRADA DO PORTO 98 - POLO INTERLAGOS.pdf`). Nada foi
   inventado sobre como um relatório deveria ser: o cabeçalho tem os
   sete campos que ele tem, as faixas são LOCAL e DEPOIS porque são
   essas duas que aparecem lá, e a Nota se repete no rodapé de toda
   página porque é assim que o documento chega hoje à prefeitura.

   "TEM QUE FICAR CLARO PARA QUEM FOR CONFIGURAR O RELATÓRIO" (Bryan).
   Daí os três passos numerados, cada um com uma linha dizendo o que
   acontece ali, e a lista da direita ser literalmente a ordem das
   páginas do PDF — quem monta vê o sumário do documento enquanto
   escolhe, em vez de descobrir no fim. */
function RelatorioConvias({casoChave,caso,porOS,fotos,urls,inicial,sess,onFechar,onGravou}){
  const d=inicial?.dados||{};
  const partido=partirEndereco(caso?.endereco);
  const [cab,setCab]=useState({
    endereco: d.endereco ?? partido.rua,
    numero:   d.numero   ?? partido.numero,
    processo: d.processo ?? "",
    asfalto:  d.asfalto  ?? "",
    metragem: d.metragem ?? "",
    data_relatorio: d.data_relatorio ?? new Date().toISOString().slice(0,10),
  });
  const [nota,setNota]=useState(d.nota ?? (inicial?.modelos?.[0]?.texto||""));
  /* A ESCOLHA COMEÇA DO QUE FOI GRAVADO, e não vazia: o documento vai
     para a prefeitura e volta, e quem reabre precisa ver o que foi
     enviado, não uma grade em branco. Fotos que sumiram do banco
     desde então caem fora sozinhas no `filter`. */
  /* SEM FILTRAR CONTRA `fotos`, e isso é conserto de um defeito meu:
     as fotos chegam do banco depois do relatório, então abrir o
     painel cedo e apertar "guardar" gravaria uma escolha VAZIA por
     cima da que estava salva. Foto apagada já não aparece aqui — o
     ON DELETE CASCADE tira a linha —, então não havia o que filtrar.
     O que falta carregar aparece sem miniatura e volta ao normal
     sozinho. */
  const [escolhidas,setEscolhidas]=useState(()=>
    (inicial?.fotos||[]).map(f=>({foto_id:f.foto_id,rotulo:f.rotulo})));
  const [salvando,setSalvando]=useState(false);
  const [erro,setErro]=useState("");
  const [recado,setRecado]=useState("");

  const porId=useMemo(()=>new Map(fotos.map(f=>[f.id,f])),[fotos]);
  const osTexto=porOS.map(o=>o.numero_os).join(" e ");   // o modelo escreve assim
  const marcada=id=>escolhidas.some(e=>e.foto_id===id);

  function alternar(f){
    setEscolhidas(a=>a.some(e=>e.foto_id===f.id)
      ? a.filter(e=>e.foto_id!==f.id)
      /* A PRIMEIRA ESCOLHIDA NASCE "LOCAL" e as outras "DEPOIS", que é
         a ordem do modelo: a primeira foto é o estado em que a equipe
         encontrou, o resto é o serviço feito. É palpite com base, não
         regra — por isso cada uma tem o botão para trocar. */
      : [...a,{foto_id:f.id,rotulo:a.length?"DEPOIS":"LOCAL"}]);
  }
  const mover=(i,d)=>setEscolhidas(a=>{
    const j=i+d; if(j<0||j>=a.length) return a;
    const n=[...a]; [n[i],n[j]]=[n[j],n[i]]; return n;
  });
  const trocarRotulo=i=>setEscolhidas(a=>a.map((e,k)=>
    k===i?{...e,rotulo:e.rotulo==="LOCAL"?"DEPOIS":"LOCAL"}:e));

  async function gravar(){
    setSalvando(true);setErro("");setRecado("");
    try{
      /* Campo apagado vira NULO, não "" — a coluna `data_relatorio` é
         DATE e o PostgREST recusa string vazia, o que derrubaria o
         salvamento inteiro por causa de um campo que a pessoa só
         limpou. */
      const limpo=Object.fromEntries(Object.entries({...cab,nota})
        .map(([k,v])=>[k,typeof v==="string"&&!v.trim()?null:v]));
      await salvarRelatorio(sess?.access_token,casoChave,limpo,
        idDaSessao(sess),sess?.perfil?.nome||sess?.perfil?.email);
      await salvarRelatorioFotos(sess?.access_token,casoChave,escolhidas);
      await onGravou?.();
      setRecado("guardado — o cabeçalho e a escolha das fotos ficam salvos neste endereço");
    }catch(e){ setErro("não deu para guardar: "+String(e.message||e)); }
    setSalvando(false);
  }

  async function verPDF(){
    setErro("");
    const faltando=[];
    if(!escolhidas.length) faltando.push("escolher pelo menos uma foto");
    if(!cab.endereco) faltando.push("preencher o endereço");
    if(faltando.length){ setErro("Antes de gerar: "+faltando.join(" e ")+"."); return; }
    try{
      /* ASSINA DE NOVO, E GRANDE. As miniaturas da tela chegam pelo
         `caminho_min`; no papel elas sairiam borradas. E a assinatura
         da tela pode já estar perto de vencer quando alguém abre o
         relatório depois de uma hora mexendo nele. */
      const caminhos=escolhidas.map(e=>porId.get(e.foto_id)?.caminho).filter(Boolean);
      const m=await assinarConvias(sess.access_token,caminhos,3600);
      imprimirRelatorio({
        cab, nota, osTexto, bairro:caso?.bairro,
        blocos: escolhidas.map(e=>({rotulo:e.rotulo, url:m[porId.get(e.foto_id)?.caminho]}))
                          .filter(b=>b.url),
      });
    }catch(e){ setErro("não deu para abrir o PDF: "+String(e.message||e)); }
  }

  const campo=(rotulo,chave,dica)=><label style={{display:"block"}}>
    <span style={{fontSize:10,color:C.textDim,textTransform:"uppercase",letterSpacing:.6}}>{rotulo}</span>
    <input value={cab[chave]||""} onChange={e=>setCab(c=>({...c,[chave]:e.target.value}))}
      placeholder={dica||""} type={chave==="data_relatorio"?"date":"text"}
      style={{width:"100%",marginTop:3,padding:"6px 8px",borderRadius:7,fontSize:12,
        background:C.cardAlt,color:C.text,border:`1px solid ${C.border}`}}/>
  </label>;

  const passo=(n,titulo,explica)=><div style={{marginBottom:9}}>
    <div style={{fontSize:12,fontWeight:700,color:C.text}}>
      <span style={{color:C.accent}}>{n} ·</span> {titulo}</div>
    <div style={{fontSize:10.5,color:C.textDim,marginTop:2,lineHeight:1.45}}>{explica}</div>
  </div>;

  return <div style={{marginBottom:18,background:C.card,border:`1px solid ${A(C.accent,"44")}`,
      borderRadius:12,padding:"15px 16px"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14,flexWrap:"wrap"}}>
      <div style={{fontSize:13,fontWeight:700}}>📄 Relatório técnico de vistoria</div>
      <div style={{fontSize:10.5,color:C.textDim,flex:1,minWidth:200}}>
        Sai no mesmo formato do que vocês mandam hoje para a prefeitura. O que muda de um
        relatório para outro é o cabeçalho, as fotos e a Nota.
      </div>
      <button onClick={onFechar} style={{fontSize:11,padding:"4px 10px",borderRadius:7,
        cursor:"pointer",background:"transparent",color:C.textMuted,
        border:`1px solid ${C.border}`}}>fechar</button>
    </div>

    {/* ── 1 ── */}
    {passo(1,"Cabeçalho",
      "Endereço, nº e as OS vêm do caso e dá para corrigir — o endereço nasce da digitação do "+
      "GEOCALL. Processo, metragem e asfalto não existem no nosso banco: digite uma vez e "+
      "eles ficam guardados neste endereço para o próximo relatório.")}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",
      gap:9,marginBottom:8}}>
      {campo("Endereço","endereco")}
      {campo("Nº","numero")}
      {campo("Asfalto","asfalto","CBUQ")}
      {campo("Processo","processo")}
      {campo("Data","data_relatorio")}
      {campo("Metragem","metragem","4,00 x 4,00")}
    </div>
    <div style={{fontSize:10.5,color:C.textMuted,marginBottom:8}}>
      <b>O.S:</b> {osTexto||"—"} <span style={{color:C.textDim}}>
      (entram sozinhas, todas as OS marcadas deste endereço)</span>
    </div>
    <div style={{marginBottom:16}}/>
    {/* A marca do cabeçalho não aparece aqui porque não há o que
        configurar: ela vem junto com o site e é a mesma em todo
        relatório. (Bryan, 04/12/2026) */}
    {/* ── 2 ── */}
    {passo(2,"Fotos",
      "Clique numa foto para pôr no relatório. A lista da direita é a ORDEM DAS PÁGINAS do "+
      "PDF, uma foto por bloco. Cada uma leva uma faixa azul: LOCAL é o estado em que se "+
      "encontrou, DEPOIS é o serviço feito — clique na faixa para trocar.")}
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginBottom:16}}>
      <div>
        <div style={{fontSize:10.5,color:C.textDim,marginBottom:5}}>
          Fotos deste endereço ({fotos.length}) — as marcadas estão no relatório
        </div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(74px,1fr))",
          gap:5,maxHeight:300,overflowY:"auto"}}>
          {fotos.map(f=>{
            const u=urls[f.caminho_min]||urls[f.caminho]; const m=marcada(f.id);
            return <button key={f.id} onClick={()=>alternar(f)} title={`${f.numero_os} · ${f.tse||""}`}
              style={{position:"relative",padding:0,cursor:"pointer",borderRadius:7,
                overflow:"hidden",aspectRatio:"3/4",background:C.cardAlt,
                border:m?`2px solid ${C.accent}`:`1px solid ${C.border}`,opacity:m?1:.72}}>
              {u&&<img src={u} alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/>}
              {m&&<span style={{position:"absolute",top:3,left:3,background:C.accent,color:"#fff",
                fontSize:9,fontWeight:700,borderRadius:4,padding:"1px 4px"}}>
                {escolhidas.findIndex(e=>e.foto_id===f.id)+1}</span>}
            </button>;
          })}
          {!fotos.length&&<div style={{fontSize:11,color:C.textDim,gridColumn:"1/-1"}}>
            Nenhuma foto neste endereço ainda.</div>}
        </div>
      </div>
      <div>
        <div style={{fontSize:10.5,color:C.textDim,marginBottom:5}}>
          No relatório, nesta ordem ({escolhidas.length})
        </div>
        <div style={{display:"grid",gap:5,maxHeight:300,overflowY:"auto"}}>
          {escolhidas.map((e,i)=>{
            const f=porId.get(e.foto_id); const u=f&&(urls[f.caminho_min]||urls[f.caminho]);
            return <div key={e.foto_id} style={{display:"flex",gap:7,alignItems:"center",
              background:C.cardAlt,border:`1px solid ${C.border}`,borderRadius:7,padding:4}}>
              <span style={{fontSize:10,color:C.textDim,width:16,textAlign:"right"}}>{i+1}</span>
              {u&&<img src={u} alt="" style={{width:34,height:44,objectFit:"cover",borderRadius:4}}/>}
              <button onClick={()=>trocarRotulo(i)} title="clique para trocar"
                style={{flex:1,cursor:"pointer",fontSize:10,fontWeight:700,letterSpacing:.6,
                  padding:"4px 6px",borderRadius:5,color:"#fff",border:"none",
                  /* A MESMA COR DA FAIXA DO PDF (#4c94d8, medida no
                     modelo): o botão aqui é a prévia dela. LOCAL fica
                     cinza só na tela, para separar o que já foi
                     marcado — no papel as duas faixas são azuis. */
                  background:e.rotulo==="LOCAL"?"#64748b":"#4c94d8"}}>{e.rotulo}</button>
              <div style={{display:"grid",gap:2}}>
                <button onClick={()=>mover(i,-1)} disabled={!i} style={bt0}>▲</button>
                <button onClick={()=>mover(i,1)} disabled={i===escolhidas.length-1} style={bt0}>▼</button>
              </div>
              <button onClick={()=>setEscolhidas(a=>a.filter(x=>x.foto_id!==e.foto_id))}
                style={{...bt0,color:C.red}}>✕</button>
            </div>;
          })}
          {!escolhidas.length&&<div style={{fontSize:11,color:C.textDim,padding:"10px 2px"}}>
            Nenhuma foto escolhida — clique nas da esquerda. A primeira entra como LOCAL.</div>}
        </div>
      </div>
    </div>

    {/* ── 3 ── */}
    {passo(3,"Nota do rodapé",
      "Aparece no pé de TODAS as páginas, como no modelo. Escolha um texto pronto e ajuste o "+
      "que precisar — as linhas de metragem e revestimento o PDF escreve sozinho, a partir do "+
      "cabeçalho, para a medida não ser digitada duas vezes.")}
    <div style={{display:"flex",gap:8,marginBottom:6,flexWrap:"wrap"}}>
      <select onChange={e=>{const m=inicial.modelos.find(x=>String(x.id)===e.target.value);
                            if(m) setNota(m.texto);}} defaultValue=""
        style={{padding:"6px 8px",borderRadius:7,fontSize:11.5,background:C.cardAlt,
          color:C.text,border:`1px solid ${C.border}`,maxWidth:"100%"}}>
        <option value="">usar um texto pronto…</option>
        {(inicial.modelos||[]).map(m=><option key={m.id} value={m.id}>{m.titulo}</option>)}
      </select>
      <button onClick={async()=>{
        const t=prompt("Nome deste modelo, para achar depois:");
        if(!t) return;
        try{ await salvarNotaModelo(sess?.access_token,t,nota,sess?.perfil?.nome);
             await onGravou?.(); setRecado("modelo guardado"); }
        catch(err){ setErro(String(err.message||err)); }
      }} style={{fontSize:11,padding:"5px 10px",borderRadius:7,cursor:"pointer",
        background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`}}>
        guardar este texto como modelo
      </button>
    </div>
    <textarea value={nota} onChange={e=>setNota(e.target.value)} rows={4}
      style={{width:"100%",padding:"8px 9px",borderRadius:7,fontSize:12,lineHeight:1.5,
        background:C.cardAlt,color:C.text,border:`1px solid ${C.border}`,resize:"vertical"}}/>
    <div style={{fontSize:10.5,color:C.textDim,marginTop:4,marginBottom:16}}>
      O PDF acrescenta embaixo: <b>Metragem executada: {cab.metragem||"—"}</b> e{" "}
      <b>Revestimento: {cab.asfalto||"—"}</b>
    </div>

    {erro&&<div style={{fontSize:11.5,color:C.red,marginBottom:9}}>{erro}</div>}
    {recado&&<div style={{fontSize:11.5,color:C.green,marginBottom:9}}>{recado}</div>}
    <div style={{display:"flex",gap:9,alignItems:"center",flexWrap:"wrap"}}>
      <button onClick={verPDF} style={{padding:"8px 15px",borderRadius:9,fontSize:12.5,
        fontWeight:700,cursor:"pointer",background:C.accent,color:"#fff",border:"none"}}>
        ver o PDF
      </button>
      <button onClick={gravar} disabled={salvando} style={{padding:"8px 14px",borderRadius:9,
        fontSize:12,cursor:salvando?"wait":"pointer",background:"transparent",color:C.textMuted,
        border:`1px solid ${C.border}`}}>{salvando?"guardando…":"guardar como está"}</button>
      <span style={{fontSize:10.5,color:C.textDim}}>
        O PDF abre numa aba nova com a janela de impressão — escolha “Salvar como PDF”.
      </span>
    </div>
  </div>;
}
const bt0={fontSize:9,lineHeight:1,padding:"2px 4px",borderRadius:4,cursor:"pointer",
  background:"transparent",color:"#94a3b8",border:"1px solid #1e293b"};

function LupaConvias({foto,urls,sess,onFechar,onApagou}){
  const [grande,setGrande]=useState(null);
  const [erro,setErro]=useState("");
  useEffect(()=>{let vivo=true;
    (async()=>{
      try{
        const m=await assinarConvias(sess.access_token,[foto.caminho]);
        if(vivo) setGrande(m[foto.caminho]||urls[foto.caminho_min]||null);
      }catch(e){ if(vivo) setErro(String(e.message||e)); }
    })();
    return()=>{vivo=false;};
  },[foto,sess,urls]);

  const rotulo={geocall:"do GEOCALL — passou pelo PDA, no campo",
                album:"do álbum do Google — alguém subiu à mão, pode ser de outro dia",
                manual:"subida aqui pelo site"}[foto.origem]||foto.origem;

  return <div onClick={onFechar} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.88)",
      zIndex:1200,display:"flex",alignItems:"center",justifyContent:"center",padding:18,
      flexDirection:"column",gap:10}}>
    {erro&&<div style={{color:C.amber,fontSize:13}}>{erro}</div>}
    {grande&&<img src={grande} alt="" onClick={e=>e.stopPropagation()}
      style={{maxWidth:"94vw",maxHeight:"80vh",objectFit:"contain",borderRadius:10}}/>}
    <div onClick={e=>e.stopPropagation()} style={{display:"flex",gap:14,alignItems:"center",
        flexWrap:"wrap",justifyContent:"center",fontSize:12,color:C.textMuted}}>
      <span>OS {foto.numero_os}</span>
      <span>{foto.arquivo}</span>
      {foto.tirada_em&&<span>{String(foto.tirada_em).slice(0,8)}</span>}
      <span style={{color:foto.origem==="geocall"?C.green:C.accent}}>{rotulo}</span>
      <span onClick={async()=>{
          if(!window.confirm("Apagar esta foto? O arquivo sai junto."))return;
          try{ await apagarFotoConvias(sess.access_token,foto); onApagou(); }
          catch(e){ setErro(String(e.message||e)); }}}
        style={{color:C.red,cursor:"pointer"}}>apagar</span>
      <span onClick={onFechar} style={{color:C.textDim,cursor:"pointer"}}>fechar</span>
    </div>
  </div>;
}

function ProducaoView({sess,onLogout,historico,entradaSerie,activeUnit}){
  /* A série de saídas vem da v_execucao_serie, que é de `authenticated`
     — por isso é buscada AQUI, com o token da sessão, e não lá em cima
     com a chave anônima do bundle. O gráfico mudou de aba a pedido:
     por enquanto só o Bryan e o gerente veem. */
  const [execucaoSerie,setExecucaoSerie]=useState(null);
  const [movimentoSerie,setMovimentoSerie]=useState(null);
  /* O saldo desta aba sai da v_carteira_foto, não da pendente_historico:
     é a mesma foto de onde saem a entrada e a saída, e só assim a conta
     fecha na tela. Enquanto a view não existir no banco, fica null e a
     aba usa o histórico de sempre. */
  const [fotoSerie,setFotoSerie]=useState(null);
  /* A série nova, da v_producao_dia. Existindo, ela manda no gráfico e
     o movimento acima vira só reserva: é o desfazer desta mudança —
     derrubando a view no banco, a aba volta sozinha ao desenho antigo,
     sem precisar reverter o site. (19/11/2026) */
  const [producaoSerie,setProducaoSerie]=useState(null);
  /* Por que a série de cima não veio (null = veio, ou ainda lendo), e
     o contador que manda ler de novo. Ver `motivoDaSerie`. */
  const [serieFalha,setSerieFalha]=useState(null);
  const [relerSerie,setRelerSerie]=useState(0);
  /* O histórico chega por prop e pode chegar depois desta aba montar.
     O efeito abaixo só o usa como reserva do piso, e não deve rodar de
     novo por causa dele — por isso vai por ref, não por dependência. */
  const historicoRef=useRef(historico); historicoRef.current=historico;
  useEffect(()=>{let vivo=true;
    const tk=sess?.access_token;
    /* O BOTÃO DO RELATÓRIO NÃO ESPERA AS SÉRIES. A pergunta "a view
       existe?" é uma linha e não depende de nada daqui — mas estava no
       FIM de uma fila de quatro leituras, cada uma esperando a
       anterior, e o botão só aparecia quando a última página da
       última série chegava. Com o histórico de execuções cinco vezes
       maior (07/12/2026), essa fila passou a levar dezenas de
       segundos. (Bryan, 10/12/2026: "o botão demora demais para
       aparecer".) Só perguntar se a view EXISTE, uma linha: a busca de
       verdade acontece quando a tela do relatório abre, com o período
       que o usuário escolher. */
    (async()=>{
      try{
        const r=await fetch(SUPABASE_URL+"/rest/v1/v_producao_periodo?select=tipo&limit=1",
                            {headers:{...authHeaders(tk)}});
        if(vivo&&(r.ok||r.status===206))setTemAbertos(true);
      }catch{}
    })();
    /* AS SÉRIES DO GRÁFICO: SÓ A QUE ELE VAI USAR. O gráfico desenha
       com UMA das três — a `v_producao_dia` manda; o movimento e a
       série de execuções são reserva, para o banco que ainda não tem a
       de cima (é o desfazer de 19/11). Antes as três eram lidas
       sempre, uma depois da outra, e duas iam para o lixo. Agora a
       reserva só é lida se a de cima não vier.

       A foto vem primeiro porque é a base do desenho e é ela que diz
       de que dia em diante vale a pena pedir o resto (`pisoDaSerie`). */
    (async()=>{
      let ft=null;
      try{ft=await fetchCarteiraFoto(tk);
        if(vivo&&ft?.length>0)setFotoSerie(ft);}catch{}
      if(!vivo)return;
      const desde=pisoDaSerie(ft,historicoRef.current);
      let pd=null;
      try{pd=await fetchProducaoDia(tk,desde);}
      catch{pd={falha:{tipo:"conexao"}};}
      if(!vivo)return;
      if(Array.isArray(pd)&&pd.length>0){setProducaoSerie(pd);setSerieFalha(null);return;}
      /* Não veio: a reserva abaixo desenha o gráfico ANTIGO, e a tela
         passa a dizer isso e o porquê. Lista vazia sem erro também
         conta — a view respondeu e não trouxe um dia sequer. */
      setSerieFalha(pd?.falha||{tipo:"vazia"});
      let mv=null;
      try{mv=await fetchMovimento(tk);
        if(vivo&&mv?.length>0)setMovimentoSerie(mv);}catch{}
      if(!vivo||mv?.length>0)return;
      try{const xs=await fetchExecucaoSerie(tk,desde);
        if(vivo&&xs?.length>0)setExecucaoSerie(xs);}catch{}
    })();
    return()=>{vivo=false;};
  },[sess?.access_token,relerSerie]);
  const saldoSerie = fotoSerie?.length ? fotoSerie : historico;

  const primeiroDoMes=()=>{const d=new Date();return fmtISO(new Date(d.getFullYear(),d.getMonth(),1));};
  const [ini,setIni]=useState(primeiroDoMes());
  const [fim,setFim]=useState(fmtISO(new Date()));
  // TSE por padrão: é o serviço que a equipe efetivamente executou, que é o
  // que responde "o que essa equipe fez". O TSS (solicitado) fica no botão.
  const [modo,setModo]=useState("tse");      // tss = pedido | tse = executado
  const [unidade,setUnidade]=useState("geral");
  const [equipeSel,setEquipeSel]=useState(null);
  const [busca,setBusca]=useState("");
  const [data,setData]=useState(null);
  const [loading,setLoading]=useState(true);
  const [erro,setErro]=useState("");
  const [fora,setFora]=useState(null);       // null = a view não respondeu
  const [verFora,setVerFora]=useState(false);
  /* O relatório do período (sql/producao_periodo.sql). O botão
     só aparece se a view existir: assim quem ainda não rodou o SQL não
     encontra um botão que abre uma tela de erro — e derrubar a view é o
     desfazer, sem reverter o site. */
  const [temAbertos,setTemAbertos]=useState(false);
  const [verAbertos,setVerAbertos]=useState(false);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setLoading(true);setErro("");
      try{
        const d=await fetchProducao(sess.access_token,ini,fim);
        if(vivo){setData(d);setEquipeSel(null);}
      }catch(e){
        if(vivo){setErro("Não consegui ler a produção: "+String(e.message||e));setData(null);}
      }
      // Busca à parte e sem try/catch em volta: se esta falhar, a
      // Produção inteira continua de pé e só o cartão some.
      const f=await fetchForaCarteira(sess.access_token,ini,fim);
      if(vivo){setFora(f);setVerFora(false);}
      if(vivo)setLoading(false);
    })();
    return()=>{vivo=false;};
  },[sess.access_token,ini,fim]);

  const atcAlvo=UNITS.find(u=>u.id===unidade)?.atc??null;

  /* null enquanto a view não existir — e aí o cartão nem é desenhado.
     Dia sem foto fica FORA da conta: se o robô não tirou o retrato
     naquele dia, nenhum serviço dele está em foto nenhuma e todos
     pareceriam "fora da carteira". Em 18/11/2026 isso faria o número
     saltar de ~26% para 71,6% das execuções — número falso, e logo
     num dia em que o robô estava com problema. Os dias assim viram
     aviso, não viram contagem. */
  const foraFiltrada=useMemo(()=>{
    if(!fora) return null;
    const f=atcAlvo===null?fora:fora.filter(r=>Number(r.atc)===atcAlvo);
    const semFotoTodos=[...new Set(f.filter(r=>r.dia_tem_foto===false).map(r=>r.dia))].sort();
    /* HOJE SEM FOTO NÃO É DEFEITO, É HORÁRIO. A foto do dia é tirada
       nas rodadas das 17h em diante, então toda manhã o dia de hoje
       está "sem foto" — e o aviso âmbar o listava junto com os buracos
       de verdade, dizendo "o robô não rodou". Em 09/12/2026, com os
       três robôs recém-rodados e certos, a tela acusava 08/12 (buraco
       real: a senha caiu às 15:54) e 09/12 (nada errado) na mesma
       frase, e o Bryan leu, com razão, como "ainda está quebrado".
       Alarme que toca todo dia de manhã é alarme que ninguém lê à
       tarde. Até as 19h, hoje sai da lista e vira uma linha neutra;
       passando das 19h sem foto, volta a ser aviso — aí já são duas
       rodadas perdidas. */
    const agoraD=new Date();
    const hojeISO=fmtISO(agoraD);
    const hojeAguardando=semFotoTodos.includes(hojeISO)&&agoraD.getHours()<19;
    const semFoto=hojeAguardando?semFotoTodos.filter(d=>d!==hojeISO):semFotoTodos;
    const linhas=f.filter(r=>r.dia_tem_foto!==false);
    /* `semBase`: existe execução no período e NENHUM dia dele tem foto.
       Acontece em todo mês anterior às fotos — o histórico de execuções
       vai até agosto/2025 e a primeira foto é bem depois. Aí o cartão
       não pode ser desenhado nem com o número cheio (seria 100%, como
       em 07/12/2026) nem com zero, que diria o contrário: que todas
       passaram pela carteira. Os dois são falsos, e a resposta certa é
       dizer que não há base. Sem linha nenhuma é outra coisa — é um
       zero verdadeiro, e esse o cartão mostra. */
    const comFoto=new Set(linhas.map(r=>r.dia)).size;
    /* `soHoje`: o período escolhido é só o dia de hoje, antes da foto.
       Cairia no `semBase` e sairia com o aviso âmbar de "não existe
       foto em nenhum dia" — o mesmo alarme falso, pelo outro caminho. */
    const semBase=f.length>0&&comFoto===0;
    return {linhas,semFoto,hojeAguardando,semBase,soHoje:semBase&&hojeAguardando&&semFoto.length===0};
  },[fora,atcAlvo]);

  const ag=useMemo(()=>{
    if(!data)return null;
    const campo=modo==="tss"?"tss":"tse";
    const linhas=data.rows.filter(r=>atcAlvo===null?true:Number(r.atc)===atcAlvo);

    const equipes=new Map();  // equipe -> {total, tipos:Map}
    const dias=new Map();
    let total=0;
    linhas.forEach(r=>{
      const eq=String(r.equipe||"").trim()||"(sem equipe)";
      const tp=String(r[campo]||"").trim()||(modo==="tss"?"(sem TSS)":"(sem TSE)");
      const q=Number(r.qtd)||1;
      total+=q;
      if(!equipes.has(eq))equipes.set(eq,{equipe:eq,total:0,tipos:new Map(),osPorTipo:new Map()});
      const e=equipes.get(eq);
      e.total+=q;
      e.tipos.set(tp,(e.tipos.get(tp)||0)+q);
      dias.set(r.dia,(dias.get(r.dia)||0)+q);
      /* Os números por trás de cada contagem, para a aba "OS
         executadas" do Excel. Vêm do `os_lista` da MESMA linha que
         produziu o `qtd`, então a lista não tem como discordar do
         número. A chave é OS + dia: a mesma OS executada em dois dias
         são duas passagens da equipe, e as duas interessam para
         conferir foto. */
      if(Array.isArray(r.os_lista)&&r.os_lista.length){
        if(!e.osPorTipo.has(tp))e.osPorTipo.set(tp,new Map());
        const m=e.osPorTipo.get(tp);
        r.os_lista.forEach(os=>{
          const n=String(os||"").trim();
          if(!n)return;
          const k=n+"|"+r.dia;
          if(!m.has(k))m.set(k,{os:n,dia:r.dia,municipio:String(r.municipio||"").trim()});
        });
      }
    });

    const listaEquipes=[...equipes.values()].sort((a,b)=>b.total-a.total||a.equipe.localeCompare(b.equipe));

    // tipos do recorte atual (equipe selecionada ou todas)
    const tiposMap=new Map();
    const fonte=equipeSel?listaEquipes.filter(e=>e.equipe===equipeSel):listaEquipes;
    fonte.forEach(e=>e.tipos.forEach((q,tp)=>tiposMap.set(tp,(tiposMap.get(tp)||0)+q)));
    const listaTipos=[...tiposMap.entries()].map(([tipo,qtd])=>({tipo,qtd}))
      .sort((a,b)=>b.qtd-a.qtd||a.tipo.localeCompare(b.tipo));

    const listaDias=[...dias.entries()].map(([dia,qtd])=>({dia,qtd})).sort((a,b)=>a.dia.localeCompare(b.dia));

    return {
      total,
      equipes:listaEquipes,
      tipos:listaTipos,
      dias:listaDias,
      totalRecorte:listaTipos.reduce((s,t)=>s+t.qtd,0),
      nTiposGeral:new Set(listaEquipes.flatMap(e=>[...e.tipos.keys()])).size,
      // false quando o banco ainda não tem a coluna os_lista: aí o Excel
      // sai sem a aba das OS, em vez de sair com uma aba vazia.
      temOS:listaEquipes.some(e=>e.osPorTipo.size>0),
    };
  },[data,modo,atcAlvo,equipeSel]);

  const equipesFiltradas=useMemo(()=>{
    if(!ag)return[];
    const b=norm(busca);
    return b?ag.equipes.filter(e=>norm(e.equipe).includes(b)):ag.equipes;
  },[ag,busca]);

  const tiposFiltrados=useMemo(()=>{
    if(!ag)return[];
    const b=norm(busca);
    return (b&&!equipeSel)?ag.tipos.filter(t=>norm(t.tipo).includes(b)):ag.tipos;
  },[ag,busca,equipeSel]);

  /* O relatório sai do `ag`, que é o mesmo objeto que desenha a tela:
     o Excel não refaz conta nenhuma, só formata. Se o número do
     arquivo discordasse do número da tela, seria uma reunião inteira
     discutindo qual dos dois está certo.

     O gerador mora em src/relatorioProducao.js e é carregado só aqui
     dentro, com import(): a biblioteca que escreve estilo pesa ~940 KB
     e não tem por que entrar no carregamento da tela de quem nunca
     exporta. O primeiro clique demora um instante a mais; os
     seguintes, não. */
  const [baixando,setBaixando]=useState(false);
  const baixarExcel=async()=>{
    if(!ag||baixando)return;
    setBaixando(true);
    try{
      const {gerarRelatorioProducao}=await import("./relatorioProducao.js");
      // Carregou: a aba está com o código da publicação atual.
      try{ sessionStorage.removeItem("recarga_chunk"); }catch{}
      const blob=await gerarRelatorioProducao({
        ag, modo, ini, fim,
        unidadeLabel: unidade==="geral" ? "Geral (todas as unidades)"
                                        : (UNITS.find(u=>u.id===unidade)?.label||unidade),
        usuario: sess.perfil?.nome||sess.perfil?.email||"",
      });
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob);
      a.download=`producao_${modo}_${ini}_a_${fim}.xlsx`;
      a.click();
      // revoga no próximo tick: revogar antes do clique ser processado
      // deixa o download pela metade em alguns navegadores
      setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }catch(e){
      const msg=String(e?.message||e);
      /* ABA ABERTA DE ANTES DE UMA PUBLICAÇÃO.

         O gerador do Excel é carregado só no clique, e cada publicação
         renomeia os arquivos (`relatorioProducao-C-zdut1v.js`). Então a
         aba que ficou aberta desde ontem pede um nome que não existe
         mais, e o clique falha com "Failed to fetch dynamically
         imported module" — nada a ver com permissão nem com o Supabase.
         Aconteceu em 23/11/2026, depois das publicações de quinta.

         Recarregar resolve, porque a página nova aponta para os nomes
         novos. O `sessionStorage` existe para não entrar em laço: se já
         recarregou uma vez e continua falhando, a causa é outra e a
         mensagem passa a dizer isso. */
      if(/dynamically imported module|importing a module script failed|error loading dynamically/i.test(msg)){
        let jaTentou=false;
        try{ jaTentou=sessionStorage.getItem("recarga_chunk")==="1"; }catch{}
        if(!jaTentou){
          try{ sessionStorage.setItem("recarga_chunk","1"); }catch{}
          setErro("O site foi atualizado desde que esta aba abriu. Recarregando…");
          setTimeout(()=>location.reload(),700);
          return;   // não tira o "baixando": a página vai embora
        }
        setErro("O site foi atualizado e a aba continua com a versão antiga. "
              + "Feche a aba e abra de novo, ou aperte Ctrl+Shift+R.");
      } else {
        setErro("Não consegui montar o Excel: "+msg);
      }
    }
    setBaixando(false);
  };

  const presets=[
    {rot:"Hoje",     ini:fmtISO(new Date()),fim:fmtISO(new Date())},
    {rot:"7 dias",   ini:diasAtras(6),      fim:fmtISO(new Date())},
    {rot:"30 dias",  ini:diasAtras(29),     fim:fmtISO(new Date())},
    {rot:"Mês atual",ini:fmtISO(new Date(new Date().getFullYear(),new Date().getMonth(),1)),fim:fmtISO(new Date())},
  ];
  const ativoPreset=p=>p.ini===ini&&p.fim===fim;

  const btn=(on)=>({padding:"5px 12px",borderRadius:7,fontSize:12,fontWeight:700,cursor:"pointer",
    border:on?"1px solid rgba(59,130,246,0.4)":`1px solid ${C.border}`,
    background:on?C.accentBg:"transparent",color:on?C.accent:C.textMuted,transition:"all 0.15s"});

  const maxEq=ag?.equipes[0]?.total||0;
  const maxTp=tiposFiltrados[0]?.qtd||0;
  const nDias=ag?.dias.length||0;
  const rotuloTipo=modo==="tss"?"TSS":"TSE";

  return <div style={{animation:"fadeIn 0.35s ease"}}>

    {/* barra superior */}
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap",
      padding:"10px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:"rgba(139,92,246,0.1)",color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.25)",fontWeight:700}}>🔒 restrito</span>
        <span style={{fontSize:12,color:C.textDim}}>{sess.perfil?.nome||sess.perfil?.email}</span>
      </div>
      <div style={{display:"flex",gap:8}}>
        {/* Tela própria, e não mais filtros aqui, para a aba não passar
            a ter duas contas de executados com nomes parecidos. O
            painel de equipes abaixo fica exatamente como está. Ver a
            nota no PeriodoModal. */}
        {temAbertos&&<button onClick={()=>setVerAbertos(true)}
          title="Quantos foram abertos e quantos foram executados no período, pelas famílias que escolher"
          style={{...btn(false)}}>
          📋 Relatório do período
        </button>}
        <button onClick={baixarExcel} disabled={baixando||!ag?.total}
          title="Relatório formatado, com resumo, equipes, serviços, o cruzamento e o por dia"
          style={{...btn(false),color:C.green,border:`1px solid ${C.greenBorder}`,
            cursor:baixando?"wait":"pointer",opacity:(!ag?.total)?0.45:1}}>
          {baixando?"Montando…":"⬇ Excel"}
        </button>
        <button onClick={onLogout} style={btn(false)}>Sair</button>
      </div>
    </div>

    {verAbertos&&<PeriodoModal sess={sess} iniPadrao={ini} fimPadrao={fim} unidade={unidade}
      onFechar={()=>setVerAbertos(false)}/>}

    {/* O MESMO componente do gráfico da aba Pendente, com uma coluna a
        mais — não uma cópia. Regra copiada é regra que diverge, e este
        projeto já pagou por isso mais de uma vez. A coluna nova nasce
        da prop `execucaoSerie`, que só esta aba passa; a Pendente
        continua exatamente como estava.

        Ele traz os próprios filtros de período e família, separados
        dos filtros de Produção logo abaixo — são duas perguntas
        diferentes na mesma tela. */}
    {saldoSerie&&saldoSerie.length>0&&<HistoricoChart historico={saldoSerie} entradaSerie={entradaSerie} execucaoSerie={execucaoSerie} movimentoSerie={movimentoSerie} producaoSerie={producaoSerie} serieFalha={producaoSerie?.length?null:serieFalha} aoReler={()=>setRelerSerie(n=>n+1)} sess={sess} activeUnit={activeUnit}/>}

    {/* filtros */}
    <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"12px 16px",marginBottom:14,display:"flex",flexDirection:"column",gap:10}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Período</span>
        {presets.map(p=><button key={p.rot} onClick={()=>{setIni(p.ini);setFim(p.fim);}} style={btn(ativoPreset(p))}>{p.rot}</button>)}
        <span style={{width:1,height:18,background:C.border,margin:"0 2px"}}/>
        <input type="date" value={ini} max={fim} onChange={e=>setIni(e.target.value)} style={dateInputStyle}/>
        <span style={{color:C.textDim,fontSize:12}}>até</span>
        <input type="date" value={fim} min={ini} onChange={e=>setFim(e.target.value)} style={dateInputStyle}/>
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Serviço</span>
        <button onClick={()=>setModo("tss")} style={btn(modo==="tss")} title="TSS — serviço que foi solicitado na abertura da OS">TSS · solicitado</button>
        <button onClick={()=>setModo("tse")} style={btn(modo==="tse")} title="TSE — serviço que a equipe efetivamente executou">TSE · executado</button>
        <span style={{width:1,height:18,background:C.border,margin:"0 2px"}}/>
        {UNITS.map(u=><button key={u.id} onClick={()=>setUnidade(u.id)} style={btn(unidade===u.id)}>{u.icon} {u.label}</button>)}
      </div>
    </div>

    {/* A mensagem é a do próprio erro: antes vinha com "Não consegui ler
        a produção:" grudado na frente de TODOS, então uma falha ao
        montar o Excel aparecia como erro de leitura. E a dica de
        permissão aparecia sempre, mandando procurar no lugar errado
        quem tinha outro problema — foi o que aconteceu em 23/11/2026,
        com um erro que era de código velho em cache. Agora ela só
        aparece quando a mensagem é mesmo de permissão. */}
    {erro&&<div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,padding:"12px 16px",marginBottom:14,fontSize:12,color:C.red,lineHeight:1.5}}>
      {erro}
      {/permiss|permission|denied|401|403|policy|row-level/i.test(erro)&&
        <div style={{color:C.textMuted,marginTop:6}}>Falta rodar a etapa 1 de <code>sql/producao.sql</code> ou marcar <code>pode_producao = true</code> no seu perfil.</div>}
    </div>}

    {loading&&<div style={{textAlign:"center",padding:"40px 0",color:C.textDim,fontSize:13}}>Carregando produção…</div>}

    {!loading&&ag&&<>
      {/* cartões */}
      <div style={{display:"flex",gap:12,marginBottom:14,flexWrap:"wrap"}}>
        <SummaryCard label="Execuções"        value={ag.total}                                   color={C.green}  icon="✅"/>
        <SummaryCard label="Equipes"          value={ag.equipes.length}                          color="#8b5cf6"  icon="👷"/>
        <SummaryCard label={`Tipos de ${rotuloTipo}`} value={ag.nTiposGeral}                     color={C.accent} icon="🔧"/>
        <SummaryCard label="Média por dia"    value={nDias?Math.round(ag.total/nDias):0}          color={C.amber}  icon="📅"/>
        {foraFiltrada&&!foraFiltrada.semBase&&<SummaryCard label="Fora da carteira"
          value={foraFiltrada.linhas.length}
          color="#06b6d4" icon="👻" onClick={()=>setVerFora(v=>!v)}/>}
      </div>

      {/* O grupo que explica por que este painel e o gráfico lá de cima
          não batem — e que até agora não aparecia em lugar nenhum. */}
      {foraFiltrada&&foraFiltrada.soHoje&&<div style={{marginBottom:14,padding:"10px 16px",
        background:C.card,borderRadius:12,fontSize:12.5,
        border:`1px solid ${C.border}`,color:C.textDim}}>
        O que ficou fora da carteira hoje só dá para dizer depois das 17h, quando a foto da
        carteira é tirada. Não é falha — as execuções do painel abaixo estão inteiras.
      </div>}
      {foraFiltrada&&foraFiltrada.semBase&&!foraFiltrada.soHoje&&<div style={{marginBottom:14,padding:"10px 16px",
        background:"rgba(245,158,11,0.07)",borderRadius:12,fontSize:12.5,
        border:`1px solid ${C.border}`,color:C.amber}}>
        ⚠ Não dá para dizer o que ficou fora da carteira neste período: não existe foto da
        carteira em nenhum dia dele. As execuções do painel abaixo estão inteiras — é só a
        comparação com a carteira que não tem base.
      </div>}

      {foraFiltrada&&!foraFiltrada.semBase&&<div style={{marginBottom:14,background:C.card,borderRadius:12,
        border:`1px solid ${C.border}`,overflow:"hidden"}}>
        <div onClick={()=>setVerFora(v=>!v)} style={{padding:"10px 16px",cursor:"pointer",
          display:"flex",alignItems:"center",gap:8,fontSize:12.5,color:C.textMuted}}>
          <span style={{color:"#06b6d4",fontWeight:800}}>{foraFiltrada.linhas.length}</span>
          <span>das {ag.total} execuções nunca passaram pela carteira — abriram e foram baixadas
            entre duas fotos, então a equipe trabalhou e a carteira não chegou a vê-las.</span>
          <span style={{marginLeft:"auto",color:C.textDim,whiteSpace:"nowrap"}}>
            {verFora?"esconder ▲":"ver a lista ▼"}</span>
        </div>
        {foraFiltrada.semFoto.length>0&&<div style={{padding:"9px 16px",fontSize:12,
          borderTop:`1px solid ${C.border}`,background:"rgba(245,158,11,0.07)",color:C.amber}}>
          {/* A lista é cortada em 5 porque um período que começa antes
              das fotos traz o mês inteiro aqui, e trinta datas em fila
              não se leem. E o texto diz o FATO (não há foto), não a
              causa: pode ser o robô que não rodou ou período anterior
              às fotos, e o cartão não tem como saber qual. */}
          ⚠ {foraFiltrada.semFoto.length===1?"O dia":`${foraFiltrada.semFoto.length} dias`}{" "}
          {foraFiltrada.semFoto.slice(0,5).map(d=>d.slice(8,10)+"/"+d.slice(5,7)).join(", ")}
          {foraFiltrada.semFoto.length>5?` e mais ${foraFiltrada.semFoto.length-5}`:""}{" "}
          {foraFiltrada.semFoto.length===1?"ficou":"ficaram"} de fora desta conta: não existe foto
          da carteira{foraFiltrada.semFoto.length===1?" nesse dia":" nesses dias"} — o robô não
          rodou, ou o período começa antes de a carteira ser fotografada. Sem a foto, toda execução
          pareceria estar fora da carteira. A produção do painel acima continua inteira.
        </div>}
        {foraFiltrada.hojeAguardando&&<div style={{padding:"9px 16px",fontSize:12,
          borderTop:`1px solid ${C.border}`,color:C.textDim}}>
          Hoje ainda não entra nesta conta: a foto da carteira é tirada a partir das 17h, e é
          com ela que dá para dizer o que ficou fora. Não é falha.
        </div>}
        {verFora&&<div style={{borderTop:`1px solid ${C.border}`,maxHeight:360,overflowY:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
            <thead><tr>{["Dia","OS","Serviço solicitado","Executado","Equipe","Família"].map(h=>
              <th key={h} style={{position:"sticky",top:0,background:C.cardAlt,textAlign:"left",
                padding:"7px 12px",color:C.textDim,fontSize:10.5,letterSpacing:"0.08em",
                textTransform:"uppercase",borderBottom:`1px solid ${C.border}`}}>{h}</th>)}</tr></thead>
            <tbody>{foraFiltrada.linhas.slice(0,400).map((r,i)=>
              <tr key={i}>
                <td style={tdFora}>{String(r.dia||"").slice(8,10)}/{String(r.dia||"").slice(5,7)}</td>
                <td style={{...tdFora,fontFamily:FONTE_NUM}}>{r.numero_os}</td>
                <td style={tdFora}>{r.tss}</td>
                <td style={tdFora}>{r.tse}</td>
                <td style={tdFora}>{r.equipe}</td>
                <td style={tdFora}>{r.familia}</td>
              </tr>)}</tbody>
          </table>
          {foraFiltrada.linhas.length>400&&<div style={{padding:"8px 12px",fontSize:11.5,color:C.textDim}}>
            mostrando as 400 primeiras de {foraFiltrada.linhas.length}.</div>}
        </div>}
      </div>}

      {ag.total===0&&<div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"40px 20px",textAlign:"center",color:C.textDim,fontSize:13}}>
        Nenhuma execução nesse período{unidade!=="geral"?" para esta unidade":""}.
      </div>}

      {ag.total>0&&<>
        <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder={`buscar equipe ou ${rotuloTipo}…`}
          style={{width:"100%",boxSizing:"border-box",padding:"9px 14px",borderRadius:10,fontSize:13,marginBottom:14,
            border:`1px solid ${C.border}`,background:C.card,color:C.text,outline:"none"}}/>

        <div style={{display:"flex",gap:14,alignItems:"flex-start",flexWrap:"wrap"}}>

          {/* equipes */}
          <div style={{flex:"1 1 320px",minWidth:300,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
            <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{fontSize:12,fontWeight:800,color:C.text}}>Equipes ({equipesFiltradas.length})</span>
              {equipeSel&&<button onClick={()=>setEquipeSel(null)} style={{...btn(false),padding:"3px 10px",fontSize:11}}>limpar seleção</button>}
            </div>
            <div style={{maxHeight:520,overflowY:"auto"}}>
              {equipesFiltradas.map((e,i)=>{
                const on=equipeSel===e.equipe;
                return <div key={e.equipe} onClick={()=>setEquipeSel(on?null:e.equipe)}
                  style={{padding:"9px 16px",cursor:"pointer",borderBottom:`1px solid ${C.border}`,
                    background:on?C.accentBg:(i%2?"rgba(15,23,42,0.35)":"transparent"),
                    borderLeft:on?`3px solid ${C.accent}`:"3px solid transparent",transition:"background 0.12s"}}
                  onMouseEnter={ev=>{if(!on)ev.currentTarget.style.background=C.rowHover;}}
                  onMouseLeave={ev=>{if(!on)ev.currentTarget.style.background=i%2?"rgba(15,23,42,0.35)":"transparent";}}>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,marginBottom:5}}>
                    <span style={{fontSize:12,fontWeight:600,color:on?C.accent:"#8b5cf6",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{e.equipe}</span>
                    <span style={{fontSize:13,fontWeight:800,color:C.text,fontVariantNumeric:"tabular-nums"}}>{e.total.toLocaleString("pt-BR")}</span>
                  </div>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <BarraProp valor={e.total} max={maxEq} cor="linear-gradient(90deg,#8b5cf6,#a78bfa)"/>
                    <span style={{fontSize:10,color:C.textDim,minWidth:56,textAlign:"right",whiteSpace:"nowrap"}}>{e.tipos.size} {rotuloTipo}</span>
                  </div>
                </div>;
              })}
              {equipesFiltradas.length===0&&<div style={{padding:"24px 16px",textAlign:"center",color:C.textDim,fontSize:12}}>nenhuma equipe com esse nome</div>}
            </div>
          </div>

          {/* tipos de serviço */}
          <div style={{flex:"1 1 380px",minWidth:320,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
            <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`}}>
              <div style={{fontSize:12,fontWeight:800,color:C.text}}>
                {equipeSel?<>{rotuloTipo} de <span style={{color:"#8b5cf6"}}>{equipeSel}</span></>:`${rotuloTipo} — todas as equipes`}
              </div>
              <div style={{fontSize:11,color:C.textDim,marginTop:2}}>
                {ag.totalRecorte.toLocaleString("pt-BR")} execuções · {tiposFiltrados.length} tipos
              </div>
            </div>
            <div style={{maxHeight:520,overflowY:"auto"}}>
              <table style={{width:"100%",borderCollapse:"collapse"}}>
                <tbody>
                  {tiposFiltrados.map((t,i)=>
                    <tr key={t.tipo} style={{background:i%2?"rgba(15,23,42,0.35)":"transparent"}}>
                      <td style={{padding:"8px 16px",fontSize:12,color:C.text,borderBottom:`1px solid ${C.border}`,lineHeight:1.35}}>
                        {t.tipo}
                        <div style={{marginTop:5,display:"flex",alignItems:"center",gap:8}}>
                          <BarraProp valor={t.qtd} max={maxTp} cor={`linear-gradient(90deg,${C.accent},#60a5fa)`}/>
                          <span style={{fontSize:10,color:C.textDim,minWidth:38,textAlign:"right"}}>
                            {ag.totalRecorte?((t.qtd/ag.totalRecorte)*100).toFixed(1):0}%
                          </span>
                        </div>
                      </td>
                      <td style={{padding:"8px 16px",fontSize:14,fontWeight:800,color:C.green,textAlign:"right",verticalAlign:"top",
                        borderBottom:`1px solid ${C.border}`,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap"}}>{t.qtd.toLocaleString("pt-BR")}</td>
                    </tr>)}
                  {tiposFiltrados.length===0&&<tr><td style={{padding:"24px 16px",textAlign:"center",color:C.textDim,fontSize:12}}>nada aqui</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* por dia */}
        {ag.dias.length>1&&<div style={{marginTop:14,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"12px 16px"}}>
          <div style={{fontSize:12,fontWeight:800,color:C.text,marginBottom:10}}>Execuções por dia</div>
          <div style={{display:"flex",alignItems:"flex-end",gap:3,height:80}}>
            {ag.dias.map(d=>{
              const mx=Math.max(...ag.dias.map(x=>x.qtd))||1;
              return <div key={d.dia} title={`${fmtDiaFull(d.dia)} — ${d.qtd} execuções`}
                style={{flex:1,minWidth:4,height:`${Math.max((d.qtd/mx)*100,2)}%`,borderRadius:"3px 3px 0 0",
                  background:`linear-gradient(180deg,${C.accent},rgba(59,130,246,0.25))`,cursor:"default"}}/>;
            })}
          </div>
          <div style={{display:"flex",justifyContent:"space-between",marginTop:6,fontSize:10,color:C.textDim}}>
            <span>{fmtDiaShort(ag.dias[0].dia)}</span><span>{fmtDiaShort(ag.dias[ag.dias.length-1].dia)}</span>
          </div>
        </div>}

        <div style={{marginTop:12,fontSize:11,color:C.textDim,lineHeight:1.6}}>
          Contagem de execuções confirmadas (Relatório de Dados Operacionais), não de OS distintas —
          uma OS que gera duas etapas conta duas vezes, que é como a equipe é medida.
          {" "}<strong style={{color:C.textMuted}}>TSS</strong> é o serviço solicitado na abertura;
          {" "}<strong style={{color:C.textMuted}}>TSE</strong> é o que foi feito. Eles divergem na maioria das linhas.
        </div>
      </>}
    </>}
  </div>;
}

/* ══════════════════════════════════════════════════════════
   CADASTRO — quem é o imóvel deste endereço, e os vizinhos

   Responde a pergunta que aparece quando o vazamento sai na rua: o
   RGI, o fornecimento e o hidrômetro do imóvel ao lado. Vem do
   pacote SignosMobile da Sabesp, 318 mil ligações do polo, na tabela
   `ligacao` (sql/ligacao.sql).

   RESTRITO DE VERDADE, não escondido. A tabela não tem policy para
   `anon`: a chave que vai no site não lê, nem pelo console. Só
   usuário logado com pode_cadastro. É uma permissão separada da
   Produção de propósito — liberar uma não libera a outra.
   ══════════════════════════════════════════════════════════ */

/* Tira acento e o tipo de logradouro. O GEOCALL escreve "AVENIDA
   GUARAPIRANGA", o cadastro da Sabesp escreve "AV GUARAPIRANGA", e
   os dois querem dizer a mesma rua. Comparar só o nome resolve. */
const TIPOS_LOGRADOURO=["RUA","AVENIDA","AV","TRAVESSA","PRACA","ALAMEDA","ESTRADA",
  "RODOVIA","VIELA","LARGO","R","TV","PC","AL","EST","ROD","CAMINHO","ESTR","VIA"];
function chaveRua(s){
  const base=String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"")
    .toUpperCase().replace(/[^A-Z0-9 ]/g," ").replace(/\s+/g," ").trim();
  const p=base.split(" ");
  while(p.length&&TIPOS_LOGRADOURO.includes(p[0])) p.shift();
  return p.join(" ");
}

/* LEITURA DO CADASTRO QUE NÃO MORRE NA PRIMEIRA DEMORA.

   Em 09/12/2026, às 10:50, a aba abriu com
   "Cadastro: 500 ... canceling statement due to statement timeout" e
   funcionou sozinha minutos depois. O banco corta qualquer consulta
   de conta logada que passe de 8 segundos; com ele ocupado (era a
   rodada do robô, e o Bryan tinha acabado de abrir todas as abas em
   seguida), a consulta mais pesada da tela estourou. Nada estava
   quebrado — e a tela dizia que estava, em inglês, com um JSON.

   Duas coisas saem disso. Uma demora passageira ganha UMA segunda
   chance, 2 segundos depois, antes de virar erro. E quando vira, a
   mensagem diz o fato em português: o banco demorou, tente de novo.
   "Robô que não sabe falhar" tem um irmão: tela que falha por um
   soluço e fala como se fosse defeito. */
const EH_DEMORA=txt=>/57014|statement timeout/i.test(String(txt||""));
async function lerCadastro(url,cab){
  // A segunda chance é do `fetch` do topo do arquivo (vale para todas
  // as abas desde 09/12/2026); aqui fica só a frase em português para
  // quando as DUAS tentativas demoraram.
  const r=await fetch(url,{headers:cab});
  if(r.ok||r.status===206) return r;
  const txt=await r.text();
  if(EH_DEMORA(txt))
    throw new Error("O banco demorou demais para responder agora. Tente de novo em um instante — não há nada quebrado.");
  const e=new Error("Cadastro: "+r.status+" "+txt.slice(0,140));
  e.status=r.status; e.corpo=txt;
  throw e;
}

/* A LISTA DE RUAS — de uma tabela pronta, não de uma conta refeita.

   A `v_ligacao_rua` agrupa a tabela de ligações INTEIRA. A lista tem
   ~5,7 mil ruas e vem em seis páginas: eram seis contagens completas
   da tabela a cada abertura da aba, para devolver um dado que só muda
   quando o cadastro da Sabesp é reimportado. Foi essa a consulta que
   estourou os 8 segundos.

   A `ligacao_rua` (sql/ligacao_rua_pronta.sql) é o resultado dessa
   conta guardado. Ler seis páginas dela não conta nada.

   O DESFAZER ESTÁ AQUI, não no banco: enquanto a tabela não existir —
   ou se alguém a apagar —, a leitura cai na view antiga sozinha, como
   sempre foi.

   E a lista fica em memória por 6 horas. O efeito que a busca depende
   do token da sessão, que é renovado de hora em hora: sem isto, a aba
   aberta refazia a leitura inteira a cada renovação. */
const CAMPOS_RUA="rua,rua_busca,rua_geocall,rua_geocall_busca,ligacoes,menor_numero,maior_numero";
let ruasCadastroCache=null;   // {lista, quando}
async function fetchRuasCadastro(sess){
  if(ruasCadastroCache&&Date.now()-ruasCadastroCache.quando<6*3600000) return ruasCadastroCache.lista;
  const cab=authHeaders(await tokenFresco(sess));
  const paginar=async caminho=>{
    const out=[];const ps=1000;
    for(let from=0;;from+=ps){
      const r=await lerCadastro(SUPABASE_URL+caminho,{...cab,"Range":from+"-"+(from+ps-1)});
      const d=await r.json();
      if(!d?.length) break;
      out.push(...d);
      if(d.length<ps) break;
    }
    return out;
  };
  let lista;
  try{
    lista=await paginar(`/rest/v1/ligacao_rua?select=${CAMPOS_RUA}&order=rua.asc,id.asc`);
  }catch(e){
    // Tabela que não existe: 404 do PostgREST (PGRST205) ou 42P01 do
    // Postgres. Qualquer OUTRO erro é erro de verdade e sobe.
    const semTabela=e.status===404||/PGRST205|42P01/.test(e.corpo||"");
    if(!semTabela) throw e;
    // A ordem termina em colunas que tornam a linha única: `rua` sozinha
    // empata quando a mesma rua tem dois apelidos, e empate em consulta
    // paginada troca linha de página (regra do PostgREST no CLAUDE.md).
    lista=await paginar(`/rest/v1/v_ligacao_rua?select=${CAMPOS_RUA}`+
      `&order=rua.asc,rua_busca.asc,rua_geocall.asc,rua_geocall_busca.asc`);
  }
  ruasCadastroCache={lista,quando:Date.now()};
  return lista;
}

const CAMPOS_LIG="rgi,rua,imovel,complemento,setor,numero_sab,num_hidro,categoria,status,x,y";

/* Procura o número pedido e, se ele não existir, uma faixa em volta:
   o número da porta falta no cadastro com frequência, e cair em
   "não achei" quando o 1000 não existe mas o 998 existe seria
   desistir cedo demais. */
async function fetchEnderecoCadastro(sess,ruaBusca,numero){
  const cab=authHeaders(await tokenFresco(sess));
  // or= para achar tanto pelo nome do cadastro quanto pelo nosso
  const k=encodeURIComponent(ruaBusca);
  const q=`or=(rua_busca.eq.${k},rua_geocall_busca.eq.${k})&imovel=gte.${numero-30}&imovel=lte.${numero+30}`;
  const r=await lerCadastro(SUPABASE_URL+`/rest/v1/ligacao?${q}&select=${CAMPOS_LIG}&order=imovel.asc&limit=400`,cab);
  return r.json();
}

/* BUSCA PELO RGI — a porta de entrada que não erra.

   POR QUE ELA EXISTE. O nome da rua DESTA tabela não é dado original
   da Sabesp: foi deduzido pela posição, no voto do trecho de via mais
   próximo (ver o cabeçalho do sql/ligacao.sql). Ou seja, a busca por
   endereço depende justamente do campo mais frágil que ela tem — e
   "RUA DOIS" existe várias vezes no polo, então nem o nome certo
   resolve. O RGI é a CHAVE PRIMÁRIA: um por imóvel, sem grafia, sem
   repetição. E o Bryan sempre o tem, porque é o número que ele usa
   para abrir a OS no imóvel do vizinho. (Bryan, 30/11/2026)

   ACEITA COM E SEM O ZERO DA FRENTE. O RGI que ele digita tem dez
   dígitos e começa com zero — `0566413035`. Mas quem escreveu esta
   tabela foi a importação do CSV, e importador que trata a coluna
   como número engole o zero. Em vez de adivinhar qual das duas formas
   ficou gravada, pergunta pelas duas na mesma consulta: é chave
   primária, custa o mesmo, e erra zero. */
async function fetchLigacaoPorRgi(sess,rgi){
  const so=String(rgi).replace(/\D/g,"");
  if(!so) return null;
  const formas=[...new Set([so,so.replace(/^0+/,""),so.padStart(10,"0")])].filter(Boolean);
  const cab=authHeaders(await tokenFresco(sess));
  const q="or=("+formas.map(f=>`rgi.eq.${f}`).join(",")+")";
  const r=await lerCadastro(SUPABASE_URL+`/rest/v1/ligacao?${q}&select=${CAMPOS_LIG}&limit=5`,cab);
  const d=await r.json();
  return d?.[0]||null;
}

/* Vizinhos pela POSIÇÃO, não pelo número da porta. O número pula,
   repete e às vezes não existe; a coordenada do cavalete não mente.
   A caixa é quadrada e o filtro redondo vem depois, no navegador. */
async function fetchLigacoesPerto(sess,x,y,raio=45){
  const cab=authHeaders(await tokenFresco(sess));
  const q=`x=gte.${x-raio}&x=lte.${x+raio}&y=gte.${y-raio}&y=lte.${y+raio}`;
  const r=await lerCadastro(SUPABASE_URL+`/rest/v1/ligacao?${q}&select=${CAMPOS_LIG}&limit=600`,cab);
  return r.json();
}

/* QUANDO O CADASTRO NÃO CONHECE O NOME DA RUA.
   A Sabesp não tem "ESTRADA ECOTURISTICA DE PARELHEIROS" na camada de
   vias dela — e é a rua com mais serviço nosso. O que resolve é o
   NÚMERO DA PORTA: uma rua com OS no 6959, no 5350 e no 212 só pode
   ser o trecho que tem ligação nesses três números.

   Cada número vale pelo inverso de quantos trechos o têm. O 10 existe
   em quase toda rua e não decide nada; o 6959 existe em pouquíssimas e
   decide quase sozinho. Sem esse peso a conta erra: medido aqui, ela
   resolvia 85 ruas; com o peso, resolve o que importa e com folga.

   A raridade é calculada do próprio resultado da consulta, então não
   precisa de tabela auxiliar nenhuma. */
async function acharCodlogPorNumeros(sess,numeros){
  if(!numeros.length) return null;
  const cab=authHeaders(await tokenFresco(sess));
  const lista=numeros.slice(0,40).join(",");
  const r=await fetch(SUPABASE_URL+`/rest/v1/ligacao?imovel=in.(${lista})&select=codlog,imovel,rua&limit=4000`,{headers:cab});
  if(!r.ok) return null;
  const linhas=await r.json();
  if(!linhas?.length) return null;

  const codsDoNumero=new Map();     // número -> conjunto de codlogs
  const nomeDoCod=new Map();
  for(const l of linhas){
    const c=String(l.codlog||"").trim(); if(!c) continue;
    if(!codsDoNumero.has(l.imovel)) codsDoNumero.set(l.imovel,new Set());
    codsDoNumero.get(l.imovel).add(c);
    if(l.rua) nomeDoCod.set(c,l.rua);
  }
  const nCods=new Set([...codsDoNumero.values()].flatMap(s=>[...s])).size||1;
  const voto=new Map(); let totalPeso=0;
  for(const [,cods] of codsDoNumero){
    const peso=Math.log(1+nCods/cods.size);
    totalPeso+=peso;
    for(const c of cods) voto.set(c,(voto.get(c)||0)+peso);
  }
  const ord=[...voto.entries()].sort((a,b)=>b[1]-a[1]);
  if(!ord.length||!totalPeso) return null;
  const [cod,v]=ord[0];
  const segundo=ord[1]?.[1]||0;
  // mesma régua do sql/ligacao_apelidos.sql: cobre metade do peso e
  // ganha do segundo com folga. Sem isso ela chuta, e chutar aqui
  // significa mostrar a rua errada com cara de certeza.
  if(v/totalPeso<0.5||(segundo&&v/segundo<1.3)) return null;
  return {codlog:cod,ruaCadastro:nomeDoCod.get(cod)||null,confianca:v/totalPeso};
}

async function fetchPorCodlog(sess,codlog,numero){
  const cab=authHeaders(await tokenFresco(sess));
  const r=await fetch(SUPABASE_URL+`/rest/v1/ligacao?codlog=eq.${encodeURIComponent(codlog)}`
    +`&imovel=gte.${numero-60}&imovel=lte.${numero+60}&select=${CAMPOS_LIG}&order=imovel.asc&limit=400`,{headers:cab});
  if(!r.ok) return [];
  return r.json();
}

/* A direção da rua sai da NUVEM de pontos, não do vizinho mais
   próximo: em vila, o vizinho mais próximo está a 1 m e a direção
   vira ruído. Isto é o eixo principal da nuvem — a mesma conta de
   uma regressão, resolvida de uma vez. */
function eixoDaRua(pontos,cx,cy){
  let sxx=0,sxy=0,syy=0;
  pontos.forEach(p=>{const a=p.x-cx,b=p.y-cy;sxx+=a*a;sxy+=a*b;syy+=b*b;});
  const th=0.5*Math.atan2(2*sxy,sxx-syy);
  return [Math.cos(th),Math.sin(th)];
}

const LARGURA_CALCADA=7;   // metros até o eixo: além disso, é o outro lado

function arrumarVizinhos(alvo,todas){
  const outras=todas.filter(l=>l.rgi!==alvo.rgi);
  if(!outras.length) return {esq:[],dir:[],frente:[],mesmoNumero:[],todas:[]};
  const [ux,uy]=eixoDaRua(outras,alvo.x,alvo.y);
  const com=outras.map(l=>{
    const a=l.x-alvo.x,b=l.y-alvo.y;
    return {...l,
      ao:a*ux+b*uy,            // ao longo da rua
      tr:a*(-uy)+b*ux,         // atravessando a rua
      dist:Math.hypot(a,b)};
  }).filter(l=>l.dist<=45).sort((a,b)=>a.dist-b.dist);

  const mesmoLado=com.filter(l=>Math.abs(l.tr)<=LARGURA_CALCADA);
  return {
    esq:    mesmoLado.filter(l=>l.ao<0).sort((a,b)=>b.ao-a.ao),
    dir:    mesmoLado.filter(l=>l.ao>0).sort((a,b)=>a.ao-b.ao),
    frente: com.filter(l=>Math.abs(l.tr)>LARGURA_CALCADA).sort((a,b)=>Math.abs(a.ao)-Math.abs(b.ao)),
    mesmoNumero: com.filter(l=>l.imovel===alvo.imovel),
    todas: com,
  };
}

/* ── O desenho ──
   Uma casa por posição. O cavalete fica do lado de fora porque é
   onde ele fica na rua, e é o ponto que a base realmente guarda. */
function Casa({cor,espelhada,grande}){
  const t=grande?3:2.5, w=grande?170:150, h=grande?112:104;
  const s=grande?1.12:1;
  const g=cor;
  return <svg viewBox={`0 0 ${w} ${h}`} style={{display:"block",width:"100%",height:"auto",
    transform:espelhada?"scaleX(-1)":"none"}} aria-hidden="true">
    <path d={`M8 14 L${w-8} 14`} stroke={C.border} strokeWidth="5" strokeLinecap="round"/>
    <path d={`M${w-20} 14 L${w-20} ${30+4*s}`} stroke={g} strokeWidth={t} strokeLinecap="round"/>
    <rect x={w-27} y={29+4*s} width={14} height={12} rx="2.5" fill={C.cardAlt} stroke={g} strokeWidth={t-0.3}/>
    <circle cx={w-20} cy={35+4*s} r="2.3" fill={g}/>
    <path d={`M${0.12*w} ${0.56*h} L${w/2} ${0.26*h} L${0.88*w} ${0.56*h}`} fill="none"
      stroke={g} strokeWidth={t+1} strokeLinejoin="round" strokeLinecap="round"/>
    <path d={`M${0.18*w} ${0.56*h} L${0.82*w} ${0.56*h} L${0.82*w} ${0.885*h} L${0.18*w} ${0.885*h} Z`}
      fill={grande?"rgba(59,130,246,0.1)":"#161f31"} stroke={g} strokeWidth={t} strokeLinejoin="round"/>
    <rect x={0.30*w} y={0.635*h} width={0.145*w} height={0.165*h} rx="2.5" fill={C.cardAlt} stroke={g} strokeWidth={t-0.3}/>
    <path d={`M${0.575*w} ${0.885*h} L${0.575*w} ${0.615*h} L${0.70*w} ${0.615*h} L${0.70*w} ${0.885*h}`}
      fill={C.cardAlt} stroke={g} strokeWidth={t-0.3} strokeLinejoin="round"/>
    <circle cx={0.60*w} cy={0.76*h} r="1.8" fill={g}/>
  </svg>;
}

function FichaLigacao({l,rotulo,destaque,extra,dist}){
  const cor=destaque?C.accent:C.textDim;
  return <div style={{width:destaque?190:168,flex:"0 0 auto",maxWidth:"100%"}}>
    <div style={{fontSize:10,letterSpacing:"0.12em",textTransform:"uppercase",fontWeight:700,
      color:destaque?C.accent:C.textDim,marginBottom:6,textAlign:"center"}}>{rotulo}</div>
    <Casa cor={destaque?C.accent:"#475569"} espelhada={extra?.espelhada} grande={destaque}/>
    <div style={{marginTop:8,background:destaque?"rgba(59,130,246,0.07)":C.cardAlt,
      border:`1px solid ${destaque?"rgba(59,130,246,0.45)":C.border}`,borderRadius:10,padding:"9px 11px"}}>
      <div style={{fontSize:17,fontWeight:700,fontFamily:FONTE_UI,letterSpacing:"-0.02em",
        color:destaque?C.accent:C.text}}>
        {l.imovel??"—"}{l.complemento?<span style={{fontSize:10.5,color:C.textDim,fontWeight:600,marginLeft:5}}>{l.complemento}</span>:null}
      </div>
      {[["RGI",l.rgi],["Hidrômetro",l.num_hidro||"sem hidrômetro"],["Setor",l.setor]].map(([k,v])=>
        <div key={k} style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,marginTop:5,alignItems:"baseline"}}>
          <span style={{color:C.textDim,flex:"0 0 auto"}}>{k}</span>
          <b style={{fontFamily:FONTE_UI,fontWeight:500,fontSize:11,minWidth:0,overflow:"hidden",
            textOverflow:"ellipsis",whiteSpace:"nowrap",color:destaque?C.text:C.textMuted}}>{v??"—"}</b>
        </div>)}
      {destaque&&<div style={{display:"flex",justifyContent:"space-between",gap:8,fontSize:11,marginTop:5,alignItems:"baseline"}}>
        <span style={{color:C.textDim}}>Fornecimento</span>
        <b title={l.numero_sab} style={{fontFamily:FONTE_UI,fontWeight:500,fontSize:11,minWidth:0,
          overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:C.text}}>{l.numero_sab}</b>
      </div>}
      {extra?.mais>0&&<div style={{fontSize:10.5,color:C.amber,marginTop:6,fontWeight:600}}>
        +{extra.mais} ligação{extra.mais>1?"ões":""} no mesmo número</div>}
      <div style={{fontSize:10,color:C.textDim,marginTop:7,paddingTop:6,borderTop:`1px solid ${C.border}`}}>
        {dist}
      </div>
    </div>
  </div>;
}

/* ══════════════════════════════════════════════════════════
   ABA IDG — o índice da Sabesp, calculado por nós

   O IDG é a média de três frentes: ISAPa (água), ISAPe (esgoto) e
   ISAPr (reposição). Cada uma é `dentro / (dentro + fora)`, com o
   expurgo fora das duas pontas. Média SIMPLES, não ponderada por
   volume: o ISAPr pesa igual ao ISAPa apesar de ter cinco vezes
   menos serviços. Foi a única forma que reproduziu o número deles.

   A conta inteira foi decifrada da planilha ISAP e conferida linha
   a linha — 1.256 vereditos iguais em 1.259. O caminho está no
   ANALISE_IDG_ISAP.md; aqui a view v_idg já entrega mastigado.

   O QUE ESTA TELA FAZ QUE A PLANILHA DELES NÃO FAZ: mostra a dívida
   da carteira. Serviço aberto que já passou do prazo é um "fora"
   contratado — ele vai entrar no índice no dia em que for baixado,
   faça o que fizer. Esse número não existe no relatório da Sabesp
   porque lá só entra o que já fechou.
   ══════════════════════════════════════════════════════════ */
/* ============================================================
   ANÁLISE DAS FOTOS DAS VALAS   (aba restrita — perfis.pode_analise)

   A pessoa escolhe um dia passado e as equipes, o robô vai ao
   GEOCALL buscar as fotos daquelas equipes, e aqui ela julga uma a
   uma. Quem julga é gente; nada aqui é automático.

   POR QUE PELA EQUIPE, E NÃO PELA FRENTE: uma equipe de vazamento
   às vezes baixa um cavalete ou uma reposição. O que a gente quer
   olhar é o que a EQUIPE fez no dia, qualquer que seja a família —
   então a frente não entra nesta conta. (Bryan, 24/11/2026)

   POR QUE O DIA TEM DE SER PASSADO: a equipe ainda está em campo
   hoje; julgar meio serviço é reprovar quem não terminou. A trava
   está no banco também (CHECK dia < CURRENT_DATE), porque esconder
   o botão não protegeria a tabela que a chave do navegador alcança.

   AS FOTOS SÃO PRIVADAS. O bucket é privado e a imagem só chega ao
   navegador por URL assinada, pedida com o token da sessão — mesmo
   motivo de a Produção buscar a série com o token e não com a chave
   anônima do bundle.
   ============================================================ */

/* O que conta como etapa de REPOSIÇÃO. Não é chute: saiu de contar
   as 164 etapas das 36 OS de pavimento de 19/11/2026. As famílias
   que apareceram foram REPOSIÇÃO DE (ASFALTO, CAPA ASFALTICA, PA
   CIMENTADO, CONCRETO, BLOQUETE, SARJETA, GUIA), RECOMPOSTA
   SINALIZAÇÃO VIARIA e FRESADO E RECAPEADO PAVIMENTO. O sufixo
   " INV" é a mesma etapa invertida e entra junto. */
const REPOSICAO_TSE=/REPOSI|RECOMPOST|FRESAD|RECAPEAD/i;

const VEREDITOS=[
  {id:"CONFORME",      label:"Conforme",          cor:"green", dica:"recorte com costura — serra"},
  {id:"NAO_CONFORME",  label:"Não conforme",      cor:"red",   dica:"sem costura — marreta/rompedor"},
  {id:"NAO_DA_PARA_JULGAR",label:"Não dá p/ julgar",cor:"amber",dica:"escura, de longe, sem a borda"},
  {id:"NAO_SERVE",     label:"Não serve",         cor:"muted", dica:"antes do serviço, meio de obra, outra coisa"},
];

async function fetchEquipesDoDia(tok,dia){
  // Sai da mesma view da aba Produção. É instantâneo e não depende do
  // robô: a equipe aparece aqui no momento em que a baixa existe.
  const res=await fetch(SUPABASE_URL+`/rest/v1/v_producao_detalhe?dia=eq.${dia}`+
    `&select=equipe,qtd,os_distintas&order=equipe.asc`,{headers:authHeaders(tok)});
  if(!res.ok) throw new Error("Não consegui ler as equipes do dia ("+res.status+")");
  const j=await res.json();
  const m=new Map();
  for(const r of j){
    const e=m.get(r.equipe)||{equipe:r.equipe,qtd:0,os:0};
    e.qtd+=Number(r.qtd)||0; e.os+=Number(r.os_distintas)||0; m.set(r.equipe,e);
  }
  return [...m.values()].sort((a,b)=>b.qtd-a.qtd);
}

async function fetchPedidos(tok){
  /* `tipo=eq.dia` para o pedido de CONVIAS não aparecer aqui. Sem o
     filtro ele vinha como um cartão SEM título, sem data e sem equipe
     — porque `dia` agora é nulo — e ainda ocupava uma das 40 vagas da
     lista, empurrando pedido de verdade para fora. (03/12/2026) */
  const res=await fetch(SUPABASE_URL+"/rest/v1/analise_pedido?select=*&tipo=eq.dia&order=pedido_em.desc&limit=40",
    {headers:authHeaders(tok)});
  if(!res.ok) throw new Error("Não consegui ler os pedidos ("+res.status+")");
  return res.json();
}

/* Quanto de cada pedido já foi julgado — uma linha por pedido, da
   `v_analise_andamento` (sql/analise_andamento.sql). A conta é no
   banco porque fazê-la aqui exigiria baixar fotos e vereditos de
   TODOS os pedidos da lista só para desenhar uma caixinha, e a lista
   recarrega de 20 em 20 segundos enquanto há coleta andando.

   View que ainda não existe devolve `null`, e quem chama avisa na
   tela — plano B calado já escondeu defeito por quatro dias aqui. */
async function fetchAndamento(tok){
  const res=await fetch(SUPABASE_URL+
    "/rest/v1/v_analise_andamento?select=pedido_id,fotos,julgadas,ultimo_julgado_em&order=pedido_id.asc&limit=500",
    {headers:authHeaders(tok)});
  if(!res.ok) return null;
  const m={};for(const r of await res.json())m[r.pedido_id]=r;return m;
}

async function criarPedido(tok,dia,equipes,uid,nome){
  /* O nome vai junto, no momento do pedido. Buscar depois pelo uuid
     daria o nome de hoje; o que interessa é quem pediu naquele dia. */
  const res=await fetch(SUPABASE_URL+"/rest/v1/analise_pedido",
    {method:"POST",headers:{...authHeaders(tok),"Prefer":"return=representation"},
     body:JSON.stringify({dia,equipes,pedido_por:uid,pedido_por_nome:nome||null})});
  const t=await res.text();
  if(!res.ok){
    // 23505 = esse dia com essas equipes já está na fila.
    if(t.includes("23505")) throw new Error("Esse mesmo dia com essas mesmas equipes já está na fila.");
    if(t.includes("dia_passado")) throw new Error("O dia tem de ser anterior a hoje.");
    throw new Error("Não consegui criar o pedido: "+t.slice(0,140));
  }
  return JSON.parse(t)[0];
}

/* APAGAR UM PEDIDO pela tela. Tira as imagens do bucket ANTES da
   linha: apagando a linha primeiro, os caminhos somem junto (o
   CASCADE leva a analise_foto) e os arquivos ficam órfãos no bucket,
   ocupando espaço que ninguém mais sabe de quem é.
   Quem pode isso é decidido no banco, não aqui. */
/* DEVOLVE O PEDIDO PARA A FILA. O robô pega o mais antigo que esteja
   em "na_fila", então isto é tudo que uma segunda tentativa precisa.

   Não apaga o que já veio: ele pula as OS que já têm foto e continua
   de onde parou — num pedido de 60 OS que morreu na 50ª, a segunda
   tentativa faz 10, não 60. Por isso o botão aparece também quando a
   falha deixou fotos para trás. */
async function reenfileirarPedido(tok,pedidoId){
  const r=await fetch(SUPABASE_URL+`/rest/v1/analise_pedido?id=eq.${pedidoId}`,
    {method:"PATCH",headers:{...authHeaders(tok),"Prefer":"return=representation"},
     body:JSON.stringify({estado:"na_fila",erro:null,comecou_em:null})});
  if(!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0,160)}`);
  /* LISTA VAZIA AQUI NÃO É SUCESSO. Um UPDATE que o RLS esconde não
     dá erro: o PostgREST responde 200 e devolve `[]`, porque para ele
     "nenhuma linha visível mudou" é um resultado normal. Foi
     exatamente o que aconteceu em 01/12/2026 — a tabela não tinha
     política de UPDATE, o botão voltava na hora e nada acontecia, sem
     uma mensagem sequer. */
  const linhas=await r.json();
  if(!linhas.length) throw new Error(
    "O pedido não voltou para a fila: o banco não deixou alterar. "
    +"Falta rodar o sql/analise_retentar.sql no Supabase.");
  return linhas[0];
}

async function apagarPedido(tok,pedidoId){
  const r=await fetch(SUPABASE_URL+`/rest/v1/analise_foto?pedido_id=eq.${pedidoId}`+
    `&select=caminho,caminho_min`,{headers:authHeaders(tok)});
  const chaves=[];
  if(r.ok) for(const f of await r.json()){
    if(f.caminho)chaves.push(f.caminho);
    if(f.caminho_min)chaves.push(f.caminho_min);
  }
  for(let i=0;i<chaves.length;i+=100){
    await fetch(SUPABASE_URL+"/storage/v1/object/analise-fotos",
      {method:"DELETE",headers:authHeaders(tok),
       body:JSON.stringify({prefixes:chaves.slice(i,i+100)})}).catch(()=>{});
  }
  const d=await fetch(SUPABASE_URL+`/rest/v1/analise_pedido?id=eq.${pedidoId}`,
    {method:"DELETE",headers:authHeaders(tok)});
  if(!d.ok) throw new Error("não consegui apagar: "+(await d.text()).slice(0,140));
  return chaves.length;
}

/* As equipes e a frente de cada uma saem da tabela `equipe`, a mesma
   que o Sugerir usa. Agrupar por frente aqui com uma regra própria
   seria uma segunda definição de "equipe de vazamento" para divergir
   da primeira. */
/* A FRENTE DE QUEM DEU A BAIXA.

   Esta tela lista a PESSOA (`execucao.equipe` — "JOSUE RODRIGUES DE
   SOUSA") e o cadastro de frentes é por TURMA (`equipe.nome` —
   "SAN INT - VAZAMENTO - JOSUE RODRIGUES"). Até 01/12/2026 isto lia a
   tabela `equipe` direto e cruzava um nome com o outro: das 20
   equipes de 01/11, ZERO casavam, e a tela inteira caía em
   "sem frente".

   Casar por semelhança de nome está fora de questão — medido nos
   pares de verdade, "AILSON DA SILVA ARAUJO" lidera a turma
   "SAN INT - VAZAMENTO - GUSTAVO" e "FERNANDA DE SOUZA INACIO" a
   "SAN INT-PROG - TIAGO ALVES (PROVISORIO)". A ponte verdadeira está
   no Resumo do Dia, que grava turma e líder na mesma linha, e é ela
   que as views do `sql/frente_das_equipes.sql` fazem.

   Pede as duas: a do DIA (a turma em que a pessoa estava naquele dia)
   e a de sempre, para o dia em que o Resumo do Dia falhou. */
async function fetchFrentesDasEquipes(tok,dia){
  const h=authHeaders(tok);
  const cols="lider,turma,frente,cadastrada";
  const [rg,rd]=await Promise.all([
    fetch(SUPABASE_URL+`/rest/v1/v_lider_frente?select=${cols}&limit=1000`,{headers:h}),
    dia?fetch(SUPABASE_URL+`/rest/v1/v_lider_frente_dia?dia=eq.${dia}&select=${cols}&limit=1000`,
      {headers:h}):Promise.resolve(null),
  ]);
  if(!rg.ok) return null;   // view ainda não criada: quem chama avisa na tela
  const m={};
  const põe=(x,doDia)=>{m[x.lider]={turma:x.turma,frente:x.frente,cadastrada:!!x.cadastrada,doDia};};
  for(const x of await rg.json()) põe(x,false);
  if(rd&&rd.ok) for(const x of await rd.json()) põe(x,true);
  return m;
}

async function fetchFotos(tok,pedidoId){
  const out=[];let from=0;const ps=1000;
  while(true){
    // order único (id) junto com Range — sem isso o PostgREST repete e
    // omite linhas entre uma página e outra.
    const res=await fetch(SUPABASE_URL+`/rest/v1/analise_foto?pedido_id=eq.${pedidoId}`+
      `&select=*&order=numero_os.asc,tse.asc,arquivo.asc,id.asc`,
      {headers:{...authHeaders(tok),"Range":from+"-"+(from+ps-1)}});
    if(!res.ok&&res.status!==206) throw new Error("Não consegui ler as fotos ("+res.status+")");
    const d=await res.json();
    if(!d?.length)break;
    out.push(...d);
    if(d.length<ps)break;
    from+=ps;
  }
  return out;
}

async function fetchVereditos(tok,pedidoId){
  // Lido até o fim: o veredito é uma linha por FOTO e por PESSOA. Um
  // pedido de 863 fotos julgado por duas pessoas tem 1.726 linhas, e
  // sem paginar o PostgREST devolvia as primeiras mil com cara de
  // resposta inteira — as fotos do fim apareciam como não julgadas.
  return lerAteOFim(SUPABASE_URL+`/rest/v1/analise_veredito?select=*,analise_foto!inner(pedido_id)`+
    `&analise_foto.pedido_id=eq.${pedidoId}&order=id.asc`,authHeaders(tok));
}

/* As URLs assinadas vêm em lote: uma chamada para cada 200 fotos, em
   vez de 863 chamadas. Valem 8 horas — o suficiente para uma sessão
   de análise sem a imagem morrer no meio. */
async function assinarFotos(tok,caminhos,segundos=8*3600){
  const mapa={};
  for(let i=0;i<caminhos.length;i+=200){
    const lote=caminhos.slice(i,i+200);
    const res=await fetch(SUPABASE_URL+"/storage/v1/object/sign/analise-fotos",
      {method:"POST",headers:authHeaders(tok),
       body:JSON.stringify({expiresIn:segundos,paths:lote})});
    if(!res.ok) throw new Error("Não consegui abrir as fotos ("+res.status+")");
    for(const r of await res.json()){
      if(r.signedURL) mapa[r.path]=SUPABASE_URL+"/storage/v1"+r.signedURL;
    }
  }
  return mapa;
}

/* O GABARITO PARA O TESTE DA IA (14/12/2026).
   "Já julguei mais de mil fotos... conseguimos fazer testes para ver
    o que a IA diria das que eu já julguei?"            (Bryan)

   Devolve um arquivo pequeno com TUDO o que a pessoa logada julgou:
   o veredito dela, a superfície, o piso, a observação, de qual OS e
   etapa é a foto — e um LINK TEMPORÁRIO para a foto original, que
   vale dois dias. É por esse link que as fotos chegam a quem vai
   rodar o teste, sem ninguém ter de baixar e juntar mil arquivos.

   O link dá a foto a quem o tiver, sem login, até vencer. Por isso o
   arquivo é para ser entregue a quem vai fazer o teste e não
   espalhado — e por isso vence em dois dias, não em um mês.

   Só o que EU julguei: duas pessoas podem discordar na mesma foto, e
   gabarito misturado mediria a IA contra uma régua que muda. */
async function exportarJulgadas(sess){
  const tok=sess.access_token, uid=idDaSessao(sess);
  if(!uid) throw new Error("Não achei a sua conta na sessão. Saia e entre de novo.");
  const linhas=await lerAteOFim(SUPABASE_URL+"/rest/v1/analise_veredito?select=id,foto_id,veredito,superficie,piso_especial,observacao,julgado_em,analise_foto!inner(*)"+
    `&julgado_por=eq.${uid}&order=id.asc`,authHeaders(tok));
  if(!linhas.length) return 0;
  const DOIS_DIAS=48*3600;
  const urls=await assinarFotos(tok,[...new Set(linhas.map(l=>l.analise_foto?.caminho).filter(Boolean))],DOIS_DIAS);
  const fotos=linhas.map(l=>{const f=l.analise_foto||{};return {
    foto_id:l.foto_id,veredito:l.veredito,superficie:l.superficie,piso_especial:l.piso_especial,
    observacao:l.observacao,julgado_em:l.julgado_em,
    pedido_id:f.pedido_id,numero_os:f.numero_os,tss:f.tss,tse:f.tse,equipe:f.equipe,
    data_execucao:f.data_execucao,arquivo:f.arquivo,tirada_em:f.tirada_em,origem:f.origem??null,bytes:f.bytes??null,
    url:urls[f.caminho]||null};});
  const pacote={feito_em:new Date().toISOString(),vence_em:new Date(Date.now()+DOIS_DIAS*1000).toISOString(),
    julgado_por:sess.perfil?.nome||sess.perfil?.email||uid,total:fotos.length,
    sem_link:fotos.filter(f=>!f.url).length,fotos};
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([JSON.stringify(pacote)],{type:"application/json"}));
  a.download=`julgadas_${fmtISO(new Date())}.json`;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  return fotos.length;
}

/* ── Frentes das equipes ──────────────────────────────────
   Tela à parte, aberta por um botão da aba Análise.

   POR QUE NÃO FICA NOS CARTÕES. Foi onde nasceu, e estava errado por
   duas razões que o Bryan apontou no mesmo dia (01/12/2026): o
   seletor espremia o nome da equipe, que é o que se precisa ler; e
   sugeria que a troca era daquele dia, quando a frente mora na TURMA
   e vale para todos os dias, para trás e para frente.

   Aqui ela também fica completa: a lista do dia mostra só quem baixou
   naquele dia, e esta mostra TODAS as turmas que já apareceram no
   Resumo do Dia — dá para arrumar as 12 que faltam de uma vez, em vez
   de esperar cada uma aparecer num dia.

   Não busca nada: recebe o mesmo mapa que a aba já carregou. */
function FrentesModal({frentes,canteiros,sess,onFechar,onMudou}){
  const [filtro,setFiltro]=useState("");
  const [trocando,setTrocando]=useState(null);
  const [criando,setCriando]=useState(null);    // {turma,frente}
  const [erro,setErro]=useState(null);
  const [feito,setFeito]=useState(null);        // {turma,de,para}

  const turmas=useMemo(()=>{
    const m=new Map();
    for(const [lider,i] of Object.entries(frentes||{})){
      if(!i?.turma) continue;
      if(!m.has(i.turma)) m.set(i.turma,{turma:i.turma,frente:i.frente,cadastrada:i.cadastrada,lideres:[]});
      m.get(i.turma).lideres.push(lider);
    }
    /* As que não estão no cadastro vêm primeiro: são as que exigem
       decisão, e as outras só estão aqui para conferência. */
    return [...m.values()].sort((a,b)=>
      Number(!!a.cadastrada)-Number(!!b.cadastrada)
      ||String(a.frente||"~").localeCompare(String(b.frente||"~"))
      ||a.turma.localeCompare(b.turma));
  },[frentes]);

  /* AS OPÇÕES SÃO A LISTA OFICIAL MAIS O QUE ESTÁ GRAVADO.
     A `TIPOS_ORD` não tem OUTROS — e OUTROS é o tipo de 15 das 59
     turmas, o mais comum de todos. Montando o seletor só com ela, a
     turma que é OUTROS apareceria como VAZAMENTO, que é a primeira
     opção: o seletor mentiria sobre o que está gravado, e em 25% dos
     casos. Isso apareceu desenhando a tela antes de subir. */
  const opcoes=useMemo(()=>{
    const s=new Set(TIPOS_ORD);
    for(const t of turmas) if(t.frente) s.add(t.frente);
    return [...s];
  },[turmas]);

  const norm=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase();
  const vistas=filtro.trim()
    ? turmas.filter(t=>norm(t.turma+" "+(t.frente||"")+" "+t.lideres.join(" ")).includes(norm(filtro)))
    : turmas;
  const faltando=turmas.filter(t=>!t.cadastrada).length;

  const trocar=async(t,nova_)=>{
    if(nova_===(t.frente||"")) return;
    if(!t.cadastrada){ setCriando({turma:t.turma,frente:nova_}); return; }
    setTrocando(t.turma); setErro(null);
    try{
      const r=await salvarEquipe(t.turma,{tipo:nova_,tipos:[nova_]},sess);
      if(!r) throw new Error(`A gravação não achou a turma "${t.turma}".`);
      setFeito({turma:t.turma,de:t.frente,para:nova_}); onMudou();
    }catch(e){ setErro(String(e.message||e)); }
    setTrocando(null);
  };

  /* A turma nasce INATIVA para o Itinerário: o que falta nela é o que
     o Sugerir usa (OS por dia, TSS bloqueadas), e entrar ativa com
     esses campos chutados encheria o Sugerir de equipe pela metade. */
  const criar=async(canteiro)=>{
    const c=criando; if(!c) return;
    setTrocando(c.turma); setErro(null);
    try{
      const cab=authHeaders(await tokenFresco(sess));
      const r=await fetch(SUPABASE_URL+"/rest/v1/equipe",
        {method:"POST",headers:{...cab,"Prefer":"return=representation"},
         body:JSON.stringify({nome:c.turma,tipo:c.frente,tipos:[c.frente],
           canteiro_id:canteiro,ativa:false,os_por_dia:0,
           tss_extra:[],tss_bloqueado:[],atualizado_em:new Date().toISOString()})});
      if(!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0,180)}`);
      setCriando(null); setFeito({turma:c.turma,de:null,para:c.frente}); onMudou();
    }catch(e){ setErro(String(e.message||e)); }
    setTrocando(null);
  };

  return <div onClick={onFechar} style={{position:"fixed",inset:0,zIndex:60,
    background:"rgba(2,6,16,0.72)",display:"flex",alignItems:"flex-start",
    justifyContent:"center",padding:"5vh 16px",overflowY:"auto"}}>
    <div onClick={e=>e.stopPropagation()} style={{width:"100%",maxWidth:720,
      border:`1px solid ${C.border}`,borderRadius:14,background:C.card,padding:18}}>

      <div style={{display:"flex",alignItems:"baseline",gap:10,marginBottom:4,flexWrap:"wrap"}}>
        <span style={{fontSize:15,fontWeight:700}}>Frentes das equipes</span>
        <span style={{fontSize:12,color:C.textDim}}>{turmas.length} turmas</span>
        <button onClick={onFechar} style={{marginLeft:"auto",fontSize:13,color:C.textDim,
          background:"none",border:"none",cursor:"pointer"}}>fechar</button>
      </div>
      <div style={{fontSize:11.5,color:C.textDim,marginBottom:12}}>
        A frente é da turma e vale para <b>todos os dias</b>, para trás e para frente —
        arrumar aqui conserta a tela de qualquer dia. Mexe no mesmo cadastro do Itinerário.
      </div>

      {faltando>0&&<div style={{fontSize:12,color:C.amber,marginBottom:10}}>
        {faltando} turma(s) aparecem no Resumo do Dia mas não estão no cadastro de equipes.
      </div>}
      {erro&&<div style={{fontSize:12,color:C.red,marginBottom:10}}>{erro}</div>}

      <input value={filtro} onChange={e=>setFiltro(e.target.value)}
        placeholder="filtrar por turma, frente ou nome do líder…"
        style={{width:"100%",boxSizing:"border-box",marginBottom:12,padding:"8px 11px",
          borderRadius:9,border:`1px solid ${C.border}`,background:C.bg,color:C.text,fontSize:13}}/>

      {vistas.map(t=>
        <div key={t.turma} style={{padding:"9px 11px",borderRadius:9,marginBottom:7,
          border:`1px solid ${t.cadastrada?C.border:"rgba(245,158,11,0.4)"}`,
          background:C.bg,opacity:trocando===t.turma?0.5:1}}>
          <div style={{display:"flex",alignItems:"center",gap:9,flexWrap:"wrap"}}>
            <span style={{flex:1,minWidth:160,fontSize:13,overflow:"hidden",
              textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.turma}</span>
            <select value={t.frente||""} disabled={trocando===t.turma}
              onChange={ev=>trocar(t,ev.target.value)}
              style={{fontSize:11.5,padding:"3px 6px",borderRadius:7,cursor:"pointer",
                border:`1px solid ${C.border}`,background:C.card,
                color:t.frente?C.text:C.amber}}>
              {!t.frente&&<option value="">sem frente</option>}
              {opcoes.map(x=><option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          {/* Quem lidera, para reconhecer a turma pelo nome de quem
              aparece na lista do dia — que é a pessoa, não a turma. */}
          <div style={{fontSize:10.5,color:C.textDim,marginTop:3,overflow:"hidden",
            textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
            {t.lideres.join(" · ")}
          </div>

          {criando?.turma===t.turma&&
            <div style={{marginTop:8,padding:"8px 10px",borderRadius:8,fontSize:12,
              border:`1px solid ${C.amber}`,background:C.card}}>
              <div style={{marginBottom:7}}>
                Não está no cadastro. Criar como <b>{criando.frente}</b>, em que canteiro?
              </div>
              <div style={{display:"flex",gap:7,alignItems:"center",flexWrap:"wrap"}}>
                {(canteiros?.length?canteiros:[{id:"INTERLAGOS",nome:"Interlagos"}]).map(c=>
                  <button key={c.id} disabled={!!trocando} onClick={()=>criar(c.id)}
                    style={{padding:"5px 11px",borderRadius:8,fontSize:12,fontWeight:700,
                      cursor:trocando?"wait":"pointer",border:"1px solid rgba(59,130,246,0.45)",
                      background:C.accentBg,color:C.accent}}>{c.nome||c.id}</button>)}
                <button onClick={()=>setCriando(null)} style={{fontSize:12,color:C.textDim,
                  background:"none",border:"none",cursor:"pointer"}}>cancelar</button>
              </div>
              <div style={{marginTop:6,color:C.textDim,fontSize:11}}>
                Entra inativa no Itinerário — o Sugerir só a usa depois que você completar
                quantas OS cabem no dia, lá.
              </div>
            </div>}

          {feito?.turma===t.turma&&
            <div style={{marginTop:7,fontSize:11.5,color:C.green,display:"flex",gap:9,
              alignItems:"center",flexWrap:"wrap"}}>
              <span>agora é {feito.para}{feito.de?` (era ${feito.de})`:""}</span>
              {feito.de&&<button onClick={async()=>{
                  const f=feito; setFeito(null);
                  try{ await salvarEquipe(f.turma,{tipo:f.de,tipos:[f.de]},sess); onMudou(); }
                  catch(e){ setErro(String(e.message||e)); }
                }} style={{fontSize:11.5,color:C.accent,background:"none",border:"none",
                  cursor:"pointer",textDecoration:"underline"}}>desfazer</button>}
            </div>}
        </div>)}

      {!vistas.length&&<div style={{fontSize:13,color:C.textDim}}>Nenhuma turma com esse texto.</div>}
    </div>
  </div>;
}

function AnaliseView({sess}){
  const ontem=()=>{const d=new Date();d.setDate(d.getDate()-1);return fmtISO(d);};
  const hojeISO=fmtISO(new Date());
  const tok=sess?.access_token;
  /* O TOKEN DURA UMA HORA, E ESTA ABA GUARDAVA UM SÓ. Numa coleta
     longa a barra de progresso simplesmente parava de andar: a busca
     de 20 em 20 segundos passava a voltar 401 e ninguém via por quê —
     a tela ficava mostrando o número da última vez que deu certo. Quem
     percebeu foi o Bryan, em 26/11/2026, numa rodada de 37 OS.
     O `tokenFresco` já existia e já era usado no resto do app; esta
     aba nasceu sem ele. Para o uid o token velho serve (só se lê o
     `sub`), mas toda busca pede um novo. */
  const nova=useCallback(()=>tokenFresco(sess),[sess]);
  // O id do usuário sai do próprio token (campo `sub` do JWT). A sessão
  // guardada no navegador nunca teve esse campo, e quem já está logado
  // não ia reaprender sozinho — lendo do token funciona para todo mundo
  // desde o primeiro carregamento.
  const uid=useMemo(()=>{
    try{return JSON.parse(atob(tok.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).sub||null;}
    catch{return null;}
  },[tok]);

  const [dia,setDia]=useState(ontem());
  const [equipes,setEquipes]=useState(null);
  const [frentes,setFrentes]=useState({});   // pessoa -> {turma,frente,doDia}
  const [semFrenteView,setSemFrenteView]=useState(false);
  const [busca,setBusca]=useState("");
  const [sel,setSel]=useState(new Set());
  const [pedidos,setPedidos]=useState([]);
  const [andamento,setAndamento]=useState({});  // pedido_id -> {fotos,julgadas}
  const [semAndamento,setSemAndamento]=useState(false);
  const [aberto,setAberto]=useState(null);      // pedido sendo julgado
  const [fotos,setFotos]=useState([]);
  const [urls,setUrls]=useState({});
  const [meus,setMeus]=useState({});            // foto_id -> veredito meu
  const [outros,setOutros]=useState({});        // foto_id -> [vereditos dos outros]
  const [erro,setErro]=useState(null);
  const [carregando,setCarregando]=useState(false);
  const [sóFaltando,setSóFaltando]=useState(false);
  const [lupa,setLupa]=useState(null);
  const [apagando,setApagando]=useState(null);
  const [tentando,setTentando]=useState(null);
  const admin=!!sess?.perfil?.analise_admin;
  const [exportando,setExportando]=useState(null);

  // ---------- lista de equipes do dia escolhido ----------
  /* `dia` entra na dependência porque a turma é do dia: a mesma
     pessoa pode ter liderado outra turma na semana passada. */
  const recarregarFrentes=useCallback(()=>{
    if(!tok)return;
    nova().then(t=>fetchFrentesDasEquipes(t,dia))
      .then(m=>{setSemFrenteView(m===null);setFrentes(m||{});}).catch(()=>{});
  },[tok,nova,dia]);
  useEffect(recarregarFrentes,[recarregarFrentes]);

  /* QUEM TROCA A FRENTE é quem administra esta aba, não quem só
     julga foto. O Bryan pediu que ficasse visível só para ele e o
     Yuri (01/12/2026), e `analise_admin` é exatamente essa chave —
     já é ela que libera apagar pedido e ver quem pediu cada um.
     Lista de e-mail no código seria a mesma regra em dois lugares, e
     quebraria calada no dia em que alguém mudasse de função. */
  const podeTrocar=!!sess?.perfil?.analise_admin;
  const [verFrentes,setVerFrentes]=useState(false);
  const [canteiros,setCanteiros]=useState([]);
  useEffect(()=>{if(podeTrocar)fetchCanteiros().then(c=>setCanteiros(c||[])).catch(()=>{});},[podeTrocar]);

  useEffect(()=>{
    if(!tok||!dia)return;
    let vivo=true; setEquipes(null); setSel(new Set()); setBusca(""); setErro(null);
    nova().then(t=>fetchEquipesDoDia(t,dia)).then(e=>{if(vivo)setEquipes(e);})
      .catch(e=>{if(vivo){setEquipes([]);setErro(e.message);}});
    return()=>{vivo=false;};
  },[tok,dia,nova]);

  // ---------- pedidos já feitos ----------
  const recarregarPedidos=useCallback(()=>{
    if(!tok)return;
    /* Os dois juntos, no mesmo token: a lista e o quanto já foi
       julgado de cada um. Buscar em momentos diferentes faria o
       cartão piscar de "julgado" para "julgar" entre uma resposta e
       outra. */
    nova().then(t=>Promise.all([fetchPedidos(t),fetchAndamento(t)]))
      .then(([ps,and])=>{setPedidos(ps);setSemAndamento(and===null);setAndamento(and||{});})
      .catch(e=>setErro(e.message));
  },[tok,nova]);
  useEffect(()=>{recarregarPedidos();},[recarregarPedidos]);

  // Enquanto houver pedido na fila ou coletando, pergunta de novo a cada
  // 20 segundos. Sem isso a pessoa fica olhando para "na fila" para
  // sempre, sem saber que já ficou pronto.
  useEffect(()=>{
    const andando=pedidos.some(p=>p.estado==="na_fila"||p.estado==="coletando");
    if(!andando)return;
    const t=setInterval(recarregarPedidos,20000);
    return()=>clearInterval(t);
  },[pedidos,recarregarPedidos]);

  // ---------- abrir um pedido pronto ----------
  const abrir=async(p)=>{
    setCarregando(true); setErro(null);
    try{
      const t=await nova();
      const f=await fetchFotos(t,p.id);
      /* Assina as duas: a miniatura para a grade e a original para a
         lupa. Quem não tem miniatura (coluna vazia) cai na original
         sozinho — a tela não quebra, só fica mais cara. */
      const u=await assinarFotos(t,[...new Set(f.flatMap(x=>[x.caminho_min,x.caminho].filter(Boolean)))]);
      const v=await fetchVereditos(t,p.id);
      const m={},o={};
      for(const x of v){
        if(uid&&x.julgado_por===uid) m[x.foto_id]=x;
        else (o[x.foto_id]=o[x.foto_id]||[]).push(x);
      }
      setFotos(f); setUrls(u); setMeus(m); setOutros(o); setAberto(p);
    }catch(e){setErro(e.message);}
    setCarregando(false);
  };

  // ---------- gravar um julgamento ----------
  const julgar=async(foto,campos)=>{
    const anterior=meus[foto.id];
    const corpo={foto_id:foto.id,julgado_por:uid,
      veredito:campos.veredito??anterior?.veredito??null,
      superficie:campos.superficie??anterior?.superficie??"LEITO",
      piso_especial:campos.piso_especial??anterior?.piso_especial??false,
      observacao:campos.observacao??anterior?.observacao??null};
    if(!corpo.veredito)return;
    // Pinta na hora e desfaz se o banco recusar: 863 fotos não podem
    // esperar a ida e volta da rede a cada clique.
    setMeus(s=>({...s,[foto.id]:{...(anterior||{}),...corpo}}));
    const res=await fetch(SUPABASE_URL+"/rest/v1/analise_veredito"+
      "?on_conflict=foto_id,julgado_por",
      {method:"POST",headers:{...authHeaders(await nova()),"Prefer":"resolution=merge-duplicates,return=representation"},
       body:JSON.stringify(corpo)});
    if(!res.ok){
      setMeus(s=>{const n={...s};anterior?n[foto.id]=anterior:delete n[foto.id];return n;});
      setErro("Não gravou: "+(await res.text()).slice(0,140));
    }
  };

  /* ---------- O RELATÓRIO DO PEDIDO JULGADO ----------
     "quando um pedido está julgado, as fotos que eu selecionar
      conforme e não conforme devem gerar um relatório em pdf e com
      planilha também mostrando qual equipe acertou e errou, como um
      ranking e também mostrando cada erro e acerto"
                                                 (Bryan, 15/12/2026)
     A conta e os dois documentos moram no src/relatorioAnalise.js —
     as regras (o que é um serviço, quem leva o erro) estão escritas
     lá. Aqui é só buscar e entregar.

     A ABA DO PDF ABRE NO CLIQUE, antes de buscar qualquer coisa: aba
     aberta depois de uma espera o navegador trata como pop-up e
     bloqueia. Ela nasce dizendo "montando" e recebe o documento
     quando as fotos têm link. */
  const [relat,setRelat]=useState(null);        // {id,tipo} enquanto monta
  const gerarRelatorio=async(p,tipo)=>{
    if(relat) return;
    let w=null;
    if(tipo==="pdf"){
      w=window.open("","_blank");
      if(!w){ setErro("O navegador bloqueou a aba do relatório. Libere o pop-up deste site e clique de novo."); return; }
      try{ w.document.write("<p style='font:15px sans-serif;padding:28px'>Montando o relatório…</p>"); }catch{}
    }
    setRelat({id:p.id,tipo}); setErro(null);
    try{
      const t=await nova();
      const [f,v,mod]=await Promise.all([fetchFotos(t,p.id),fetchVereditos(t,p.id),import("./relatorioAnalise.js")]);
      const rel=mod.montarRelatorioAnalise({pedido:p,fotos:f,vereditos:v,uid});
      if(!rel.totais.servicos) throw new Error("este pedido não tem nenhuma foto marcada como conforme ou não conforme.");
      const quem=sess?.perfil?.nome||sess?.perfil?.email||"";
      if(tipo==="pdf"){
        const u=await assinarFotos(t,mod.caminhosDoRelatorio(rel));
        w.document.open(); w.document.write(mod.htmlRelatorioAnalise(rel,{urls:u,quem})); w.document.close();
      }else{
        const blob=await mod.gerarPlanilhaAnalise(rel,{quem});
        const a=document.createElement("a");
        a.href=URL.createObjectURL(blob);
        a.download=`analise_reposicoes_${p.dia||("pedido_"+p.id)}.xlsx`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(()=>URL.revokeObjectURL(a.href),5000);
      }
    }catch(e){
      if(w) try{ w.close(); }catch{}
      setErro("Não consegui montar o relatório: "+(e?.message||e));
    }
    setRelat(null);
  };

  // ---------- agrupamento por OS ----------
  const porOS=useMemo(()=>{
    const m=new Map();
    for(const f of fotos){
      const g=m.get(f.numero_os)||{os:f.numero_os,equipe:f.equipe,etapas:new Map(),n:0};
      const e=g.etapas.get(f.tse||"(sem etapa)")||[];
      e.push(f); g.etapas.set(f.tse||"(sem etapa)",e); g.n++;
      m.set(f.numero_os,g);
    }
    for(const g of m.values()) g.temReposicao=[...g.etapas.keys()].some(t=>REPOSICAO_TSE.test(t));
    return [...m.values()];
  },[fotos]);

  const julgadas=Object.keys(meus).length;
  const semReposicao=porOS.filter(g=>!g.temReposicao);

  /* A ALTURA DA BARRA DE CIMA, MEDIDA — não chutada. O cabeçalho de
     cada OS gruda LOGO ABAIXO dela, e um número fixo aqui erraria no
     dia em que a barra quebrar em duas linhas (nome de três equipes
     numa tela estreita já faz isso): ou sobraria um vão, ou o
     cabeçalho da OS sumiria por baixo da barra. O ResizeObserver
     acompanha, inclusive quando a janela muda de tamanho. */
  const barraRef=useRef(null);
  const [altoBarra,setAltoBarra]=useState(58);
  useEffect(()=>{
    const el=barraRef.current; if(!el) return;
    const medir=()=>setAltoBarra(Math.round(el.getBoundingClientRect().height));
    medir();
    if(typeof ResizeObserver==="undefined") return;
    const ro=new ResizeObserver(medir); ro.observe(el);
    return()=>ro.disconnect();
  },[aberto,porOS.length]);

  /* ---------- UMA OS POR PÁGINA ----------
     A pergunta "em qual OS eu estou?" voltou três vezes em 27/11/2026,
     e cada conserto foi um sinal visual a mais: linha, faixa, bandeja,
     cabeçalho grudado. O Bryan propôs virar a mesa — e tem razão: a
     pergunta não existe quando só há uma OS na tela.

     UMA OS, não um número fixo de fotos. Fotos por página partiria uma
     OS ao meio e devolveria a confusão pela porta dos fundos, com o
     agravante de a segunda metade começar sem cabeçalho nenhum.

     Os blocos saem daqui de cima porque agora são duas coisas: a
     paginação precisa saber quantos são, e o desenho precisa saber
     qual mostrar. */
  const blocos=useMemo(()=>porOS.map(g=>{
    const visiveis=[...g.etapas.entries()]
      .map(([tse,fs])=>[tse,sóFaltando?fs.filter(f=>!meus[f.id]):fs])
      .filter(([,fs])=>fs.length);
    return visiveis.length?{g,visiveis}:null;
  }).filter(Boolean),[porOS,meus,sóFaltando]);

  const [pag,setPag]=useState(0);
  /* Volta para a primeira ao abrir outro pedido, e NÃO SAI DO LUGAR
     quando o número de blocos muda por outro motivo — julgar a última
     foto de uma OS com "mostrar só as que faltam" ligado tira o bloco
     da lista, e a pessoa seria jogada para outra OS no meio do
     trabalho. Só reposiciona quando a página atual deixa de existir. */
  useEffect(()=>{setPag(0);},[aberto?.id]);
  useEffect(()=>{
    if(blocos.length && pag>blocos.length-1) setPag(blocos.length-1);
  },[blocos.length,pag]);

  /* Trocar de página e continuar no meio da anterior seria começar a
     OS nova pelo fim. */
  /* A página efetiva, já limitada. O `pag` cru pode ficar um passo
     além por um instante — a lista encolhe no clique que julga a
     última foto, e o efeito que reposiciona só roda depois do
     desenho. Sem isto a barra mostraria "OS 7 de 5" nesse intervalo. */
  const irPara=useCallback((n)=>{
    setPag(n);
    try{window.scrollTo({top:0,behavior:"smooth"});}catch{window.scrollTo(0,0);}
  },[]);

  /* Setas do teclado, que é como se vira página em qualquer lugar.
     NÃO quando o foco está num campo de texto: a observação da foto é
     um input, e lá a seta tem de andar entre as letras. */
  useEffect(()=>{
    if(!aberto) return;
    const ouvir=(e)=>{
      if(e.ctrlKey||e.altKey||e.metaKey) return;
      const alvo=e.target, tag=String(alvo?.tagName||"").toLowerCase();
      if(tag==="input"||tag==="textarea"||alvo?.isContentEditable) return;
      if(e.key==="ArrowRight"&&pag<blocos.length-1) irPara(pag+1);
      if(e.key==="ArrowLeft" &&pag>0)               irPara(pag-1);
    };
    window.addEventListener("keydown",ouvir);
    return()=>window.removeEventListener("keydown",ouvir);
  },[aberto,pag,blocos.length,irPara]);

  // ====================== TELA DE JULGAR ======================
  if(aberto){
    return <div>
      {/* GRUDADO NO TOPO. São centenas de fotos numa página só; com o
          voltar lá em cima, sair da tela depois de rolar meia hora
          vira uma viagem de volta. O contador de julgadas também
          acompanha, que é o que diz onde a pessoa está. */}
      <div ref={barraRef} style={{display:"flex",alignItems:"center",gap:12,marginBottom:16,flexWrap:"wrap",
        position:"sticky",top:0,zIndex:20,padding:"10px 12px",marginLeft:-12,marginRight:-12,
        background:C.bg,borderBottom:`1px solid ${C.border}`}}>
        {/* Recarrega ao voltar, senão o cartão que acabou de ser
            terminado continua dizendo "julgar": a releitura de 20s só
            roda enquanto há coleta andando. (30/11/2026) */}
        <button onClick={()=>{setAberto(null);setFotos([]);setUrls({});recarregarPedidos();}}
          style={{padding:"8px 16px",borderRadius:8,border:`1px solid ${C.border}`,background:"transparent",
            color:C.textMuted,cursor:"pointer",fontSize:13}}>← voltar</button>
        {/* AS EQUIPES DO PEDIDO SAÍRAM DAQUI. Elas ficavam grudadas no
            topo e, estando logo acima da faixa azul da OS, pareciam
            ser a equipe daquela OS — o Bryan leu assim, e com razão:
            é o lugar onde o olho procura. Quem diz a equipe é a faixa
            da OS, que está sempre à vista e troca com a rolagem.
            Repetir o mesmo texto nas duas linhas seria pior que
            tirar. O dia fica, que é o único dado do pedido que não
            está em outro lugar da tela. *(Bryan, 27/11/2026)* */}
        <div>
          <div style={{fontSize:15,fontWeight:700}}>{fmtDiaFull(aberto.dia)}</div>
          <div style={{fontSize:12,color:C.textDim}}>
            {fotos.length} fotos em {porOS.length} OS · <b style={{color:C.accent}}>{julgadas} julgadas</b>
            {julgadas<fotos.length&&` · faltam ${fotos.length-julgadas}`}
          </div>
        </div>
        {blocos.length>1&&<div style={{marginLeft:16}}>
          <NavOS pag={Math.min(pag,blocos.length-1)} total={blocos.length} irPara={irPara} compacto/></div>}
        <label style={{marginLeft:"auto",fontSize:13,color:C.textMuted,cursor:"pointer",display:"flex",alignItems:"center",gap:6}}>
          <input type="checkbox" checked={sóFaltando} onChange={e=>setSóFaltando(e.target.checked)}/>
          mostrar só as que faltam
        </label>
      </div>

      {semReposicao.length>0&&
        <div style={{padding:"10px 14px",borderRadius:10,marginBottom:16,fontSize:13,
          background:"rgba(245,158,11,0.10)",border:"1px solid rgba(245,158,11,0.35)",color:C.amber}}>
          <b>{semReposicao.length} {semReposicao.length===1?"OS não tem":"OS não têm"} etapa de reposição neste dia.</b>{" "}
          A vala pode estar aberta ainda, esperando o pavimento — nesse caso não há o que reprovar hoje:{" "}
          {semReposicao.slice(0,8).map(g=>g.os).join(", ")}{semReposicao.length>8&&` e mais ${semReposicao.length-8}`}.
        </div>}

      {erro&&<div style={{padding:"10px 14px",borderRadius:10,marginBottom:16,fontSize:13,
        background:"rgba(239,68,68,0.10)",border:`1px solid ${C.redBorder}`,color:C.red}}>{erro}</div>}

      {/* UMA OS POR VEZ. A numeração conta só os blocos que REALMENTE
          aparecem: com "mostrar só as que faltam" ligado, metade das
          OS some, e "OS 3 de 7" contando as escondidas seria uma
          conta que a própria tela desmente. */}
      {(()=>{
        if(!blocos.length) return <div style={{padding:"28px 4px",fontSize:13,color:C.textDim}}>
          Nada para julgar aqui — todas as fotos já foram julgadas.</div>;
        const iOS=Math.min(pag,blocos.length-1);
        return [blocos[iOS]].map(({g,visiveis})=>{
        /* ONDE UMA OS ACABA E A OUTRA COMEÇA.

           O CABEÇALHO GRUDA, E TROCA SOZINHO. Ele fica preso logo
           abaixo da barra de cima enquanto a OS está na tela, e é
           EMPURRADO PARA FORA pelo cabeçalho da OS seguinte — que
           toma o lugar dele. É o comportamento que o Bryan pediu em
           27/11/2026: rolando trinta fotos, o número da OS que se
           está julgando continua à vista, e ele muda no instante em
           que a próxima começa. Antes só a barra de cima grudava, e
           o cabeçalho da primeira OS viajava junto com ela, dizendo
           a OS errada do meio da página para baixo.

           ELE PRECISA SER OPACO. Translúcido, as fotos passariam por
           baixo e seriam lidas através dele.

           E O BLOCO NÃO PODE TER `overflow:hidden`: ancestral com
           overflow vira a área de rolagem do sticky, e numa área que
           não rola o sticky não gruda — foi exatamente o defeito do
           botão "voltar" hoje de manhã. Por isso o arredondamento
           está no cabeçalho, e não recortado pelo bloco.

           Além do grudar, três sinais somados: faixa azul grossa na
           lateral, que acompanha a rolagem; o número da OS grande e
           azul; e um vão largo entre um bloco e outro. */
        return <div key={g.os} style={{marginBottom:48,border:`1px solid ${C.border}`,
          borderLeft:`5px solid ${C.accent}`,borderRadius:14,background:FUNDO_BLOCO_OS}}>
          <div style={{position:"sticky",top:altoBarra,zIndex:15,
            padding:"12px 16px",background:FUNDO_OS,borderBottom:`1px solid ${BORDA_OS}`,
            borderTopLeftRadius:10,borderTopRightRadius:13,
            display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
            <span style={{fontFamily:FONTE_NUM,fontWeight:700,fontSize:17,color:C.accent,letterSpacing:"0.02em"}}>OS {g.os}</span>
            {/* O "2 de 5" saiu daqui: quem conta agora é a navegação
                da barra, que está sempre à vista. Dois contadores
                iguais na mesma tela é um a mais para manter de pé. */}
            <span style={{fontSize:12,color:C.textDim}}>{g.equipe}</span>
            <span style={{marginLeft:"auto",fontSize:12,color:C.textDim}}>{g.n} fotos</span>
            {!g.temReposicao&&<span style={{fontSize:11,color:C.amber,border:`1px solid ${C.amber}`,
              borderRadius:6,padding:"1px 7px"}}>sem reposição</span>}
          </div>
          {visiveis.map(([tse,fs],iEtapa)=>{
            /* A EQUIPE DA ETAPA, não a da OS. Asfalto e calçada são
               turmas diferentes, e a reposição costuma ser dias depois
               da abertura, por outra equipe — julgar sem saber de quem
               é o serviço é o começo de cobrar a pessoa errada.
               (Bryan, 25/11/2026) */
            const equipeDaEtapa=[...new Set(fs.map(f=>f.equipe).filter(Boolean))].join(" · ");
            const doPedido=aberto.equipes.some(e=>equipeDaEtapa&&equipeDaEtapa.includes(e));
            return <div key={tse} style={{padding:"14px 16px",
              /* uma linha separando uma etapa da outra: sem ela as fotos
                 de duas etapas viram um bloco só na leitura.
                 Clareada junto com a bandeja: o `C.border` some em cima
                 do FUNDO_BLOCO_OS, que é quase a mesma cor — a linha
                 continuaria no código e sairia da tela. */
              borderTop:iEtapa?"1px solid rgba(148,163,184,0.20)":"none"}}>
              <div style={{display:"flex",alignItems:"baseline",gap:10,flexWrap:"wrap",marginBottom:10}}>
                <span style={{fontSize:12,fontWeight:700,color:C.textMuted,letterSpacing:"0.04em"}}>
                  {tse} <span style={{fontWeight:400,color:C.textDim}}>· {fs.length}</span>
                </span>
                {equipeDaEtapa&&<span style={{fontSize:12,color:doPedido?C.accent:C.textDim}}>
                  {equipeDaEtapa}
                  {doPedido&&<span style={{marginLeft:6,fontSize:10,border:`1px solid ${C.accent}`,
                    borderRadius:5,padding:"0 5px"}}>equipe do pedido</span>}
                </span>}
              </div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(230px,1fr))",gap:14}}>
                {fs.map(f=><CartaoFoto key={f.id} foto={f} meu={meus[f.id]}
                  url={urls[f.caminho_min]||urls[f.caminho]} outros={outros[f.id]} onJulgar={julgar}
                  onLupa={()=>setLupa({foto:f,url:urls[f.caminho]||urls[f.caminho_min]})}/>)}
              </div>
            </div>;
          })}
        </div>;
        });
      })()}

      {blocos.length>1&&<div style={{display:"flex",justifyContent:"center",alignItems:"center",
        gap:14,padding:"4px 0 32px"}}>
        <NavOS pag={Math.min(pag,blocos.length-1)} total={blocos.length} irPara={irPara}/>
      </div>}

      {lupa&&<div onClick={()=>setLupa(null)}
        style={{position:"fixed",inset:0,zIndex:3000,background:"rgba(0,0,0,0.88)",display:"flex",
          alignItems:"center",justifyContent:"center",padding:20,cursor:"zoom-out"}}>
        <img src={lupa.url} alt="" style={{maxWidth:"100%",maxHeight:"100%",objectFit:"contain",borderRadius:8}}/>
        {/* Na lupa também, porque é aqui que se olha a costura do
            recorte e se dá o veredito — e saber de onde a foto veio
            muda o peso dela. */}
        {(()=>{const e=etiquetaDaFoto(lupa.foto);return e&&
          <span style={{position:"fixed",top:16,left:16,padding:"4px 9px",borderRadius:6,fontSize:12,
            fontWeight:600,color:"#fff",background:e.cor}}>{e.texto}</span>;})()}
      </div>}
    </div>;
  }

  /* UM CARTÃO SÓ, usado nas duas listas. A lista de finalizados
     nasceu de uma reclamação do Bryan — pedido inteiro julgado
     ficava igualzinho a um intocado, e confundia —, mas desenhar
     dois cartões parecidos seria a mesma regra escrita duas vezes,
     e regra copiada é regra que diverge. O que muda é a moldura, o
     selo e o verbo do botão. (30/11/2026) */
  const cartaoPedido=(p)=>{
    const and=andamento[p.id];
    const feito=p.estado==="pronto"&&and&&and.fotos>0&&and.julgadas>=and.fotos;
    const cor=feito?C.green:({pronto:C.green,coletando:C.accent,na_fila:C.textDim,falhou:C.red}[p.estado]||C.textDim);
    /* Enquanto coleta, mostra em que OS está. Sem isso um pedido de
       200 OS fica meia hora dizendo só "buscando as fotos", e não há
       como saber se anda ou travou. O robô grava o andamento a cada
       OS, justamente para isto. */
    const andamentoTxt=p.estado==="coletando"&&p.os_previstas
      ? `buscando as fotos… ${p.os_coletadas||0} de ${p.os_previstas} OS`
      : null;
    const texto=feito?"julgado":(andamentoTxt||{pronto:"pronto",coletando:"buscando as fotos…",
      na_fila:"na fila — o robô pega em até 1 min",falhou:"falhou"}[p.estado]||p.estado);
    return <div key={p.id} style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",
      padding:"12px 16px",borderRadius:11,marginBottom:8,
      border:`1px solid ${feito?"rgba(34,197,94,0.35)":C.border}`,
      background:feito?"rgba(34,197,94,0.06)":C.card}}>
      <div style={{minWidth:0,flex:1}}>
        <div style={{fontSize:14,fontWeight:600}}>
          {feito&&<span style={{color:C.green,marginRight:7}}>✓</span>}
          {fmtDiaFull(p.dia)}
        </div>
        <div style={{fontSize:12,color:C.textDim,overflow:"hidden",textOverflow:"ellipsis"}}>{p.equipes.join(", ")}</div>
        {/* Quem pediu só aparece para quem administra. Vale dizer
            que isto é a TELA escondendo: o nome está numa coluna
            comum e quem consultar a tabela lê. Virar segredo de
            verdade pede uma view separada. */}
        {admin&&p.pedido_por_nome&&
          <div style={{fontSize:11,color:C.textDim,marginTop:2}}>pedido por {p.pedido_por_nome}</div>}
        {/* QUANTO FALTA JULGAR, no pedido pronto. É o que separa "não
            comecei" de "parei no meio" — sem isso, voltar no dia
            seguinte é abrir e procurar onde se estava. */}
        {p.estado==="pronto"&&and&&and.fotos>0&&
          <div style={{fontSize:12,marginTop:3,color:feito?C.green:C.textDim}}>
            {feito?`${and.fotos} fotos julgadas`
                  :`${and.julgadas} de ${and.fotos} fotos julgadas`}
          </div>}
        {/* A ressalva vale em qualquer estado, não só no falhou. Um
            pedido pronto onde 5 de 28 OS não abriram precisa dizer
            isso aqui, senão quem julga acha que viu o dia inteiro. */}
        {p.erro&&<div style={{fontSize:12,marginTop:3,
          color:p.estado==="falhou"?C.red:C.amber}}>{p.erro}</div>}
        {/* A BARRA. Um número que muda de 3 em 3 minutos não dá para
            distinguir de uma tela travada; a barra anda e se vê. Ela
            só aparece quando há o que medir — sem os_previstas não
            existe fração, e barra chutada é pior que número nenhum. */}
        {p.estado==="coletando"&&p.os_previstas>0&&
          <div style={{height:5,borderRadius:3,marginTop:7,background:C.border,overflow:"hidden"}}>
            <div style={{height:"100%",borderRadius:3,background:C.accent,
              width:`${Math.min(100,Math.round(100*(p.os_coletadas||0)/p.os_previstas))}%`,
              transition:"width .6s ease"}}/>
          </div>}
        {/* Na fila ainda não há fração nenhuma: uma barra que anda
            sozinha diz "estou vivo" sem fingir que sabe o quanto falta. */}
        {p.estado==="na_fila"&&
          <div style={{height:5,borderRadius:3,marginTop:7,background:C.border,overflow:"hidden"}}>
            <div style={{height:"100%",width:"30%",borderRadius:3,background:C.textDim,
              animation:"analiseFila 1.6s ease-in-out infinite"}}/>
          </div>}
      </div>
      <span style={{fontSize:12,color:cor,fontWeight:feito?700:400}}>{texto}</span>
      {/* TENTAR DE NOVO. Falha de coleta quase sempre é de fora — o
          GEOCALL fora do ar, a sessão disputada, o relatório que não
          saiu — e nisso a segunda tentativa costuma passar. Sem o
          botão, o jeito era apagar o pedido e refazer na mão,
          perdendo as fotos que já tinham vindo.

          Ele continua de onde parou: o robô pula as OS que já têm
          foto. (Bryan, 01/12/2026) */}
      {p.estado==="falhou"&&<button
        onClick={async()=>{
          setTentando(p.id);
          try{ await reenfileirarPedido(await nova(),p.id); recarregarPedidos(); }
          catch(e){ setErro(e.message); }
          setTentando(null);
        }}
        disabled={tentando===p.id}
        title="tentar de novo — põe o pedido de volta na fila, continuando de onde parou"
        aria-label="tentar de novo"
        style={{display:"flex",alignItems:"center",justifyContent:"center",width:30,height:30,
          borderRadius:8,cursor:tentando===p.id?"wait":"pointer",padding:0,
          border:"1px solid rgba(59,130,246,0.45)",background:C.accentBg,color:C.accent,
          opacity:tentando===p.id?0.5:1}}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>
        </svg>
      </button>}
      {admin&&<button
        onClick={async()=>{
          /* Duas etapas de propósito: o primeiro clique pergunta, o
             segundo faz. Não tem volta — leva as fotos do bucket e
             os vereditos junto. */
          if(apagando!==p.id){ setApagando(p.id); setTimeout(()=>setApagando(a=>a===p.id?null:a),5000); return; }
          setApagando("indo");
          try{ await apagarPedido(await nova(),p.id); recarregarPedidos(); }
          catch(e){ setErro(e.message); }
          setApagando(null);
        }}
        title="apaga o pedido, as fotos e os vereditos"
        style={{padding:"6px 11px",borderRadius:8,fontSize:12,cursor:"pointer",
          border:`1px solid ${apagando===p.id?C.redBorder:C.border}`,
          background:apagando===p.id?C.redBg:"transparent",
          color:apagando===p.id?C.red:C.textDim}}>
        {apagando===p.id?"apagar mesmo?":"apagar"}
      </button>}
      {/* O RELATÓRIO, só no pedido inteiro julgado: saindo antes, o
          ranking seria de meio pedido com cara de pedido inteiro. */}
      {feito&&[["pdf","Relatório PDF","Abre o relatório numa aba nova, com o ranking das equipes e cada foto conforme e não conforme. Na janela de impressão, escolha “Salvar como PDF”."],
               ["xlsx","Planilha","Baixa o Excel com o ranking, os serviços e as fotos avaliadas."]].map(([tipo,rot,dica])=>{
        const indo=relat?.id===p.id&&relat?.tipo===tipo;
        return <button key={tipo} data-relatorio={tipo} title={dica} disabled={!!relat}
          onClick={()=>gerarRelatorio(p,tipo)}
          style={{padding:"7px 13px",borderRadius:8,fontSize:12,fontWeight:600,
            cursor:relat?"default":"pointer",border:`1px solid ${C.border}`,background:"transparent",
            color:indo?C.textDim:C.text,opacity:relat&&!indo?0.5:1}}>
          {indo?"montando…":rot}
        </button>;})}
      {p.estado==="pronto"&&<>
        <span style={{fontSize:12,color:C.textDim,fontFamily:FONTE_NUM}}>{p.fotos??"?"} fotos</span>
        <button onClick={()=>abrir(p)} disabled={carregando}
          style={{padding:"7px 16px",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",
            border:`1px solid ${feito?"rgba(34,197,94,0.45)":"rgba(59,130,246,0.45)"}`,
            background:feito?"rgba(34,197,94,0.12)":C.accentBg,
            color:feito?C.green:C.accent}}>
          {carregando?"abrindo…":(feito?"rever":"julgar")}
        </button>
      </>}
    </div>;
  };

  const terminado=(p)=>{const a=andamento[p.id];
    return p.estado==="pronto"&&a&&a.fotos>0&&a.julgadas>=a.fotos;};
  /* DO DIA MAIS ANTIGO PARA O MAIS NOVO, que é a ordem em que se
     julga. (Bryan, 01/12/2026)

     A ordenação é AQUI e não na busca de propósito: a busca pega os
     40 pedidos mais RECENTES (`order=pedido_em.desc&limit=40`), e
     isso é o que decide quais aparecem. Virando a ordem lá, o limite
     passaria a guardar os 40 mais antigos e pedido novo sumiria da
     lista sem ninguém entender por quê.

     Dois pedidos do mesmo dia — um refeito, por exemplo — ficam na
     ordem em que foram pedidos. */
  const porDia=(a,b)=>String(a.dia).localeCompare(String(b.dia))
    ||String(a.pedido_em||"").localeCompare(String(b.pedido_em||""));
  const pedidosAbertos=pedidos.filter(p=>!terminado(p)).sort(porDia);
  const pedidosFeitos=pedidos.filter(terminado).sort(porDia);

  // ====================== TELA DE PEDIR ======================
  return <div>
    {erro&&<div style={{padding:"10px 14px",borderRadius:10,marginBottom:16,fontSize:13,
      background:"rgba(239,68,68,0.10)",border:`1px solid ${C.redBorder}`,color:C.red}}>{erro}</div>}

    <div style={{border:`1px solid ${C.border}`,borderRadius:14,padding:18,marginBottom:24,background:C.card}}>
      <div style={{display:"flex",alignItems:"center",gap:14,flexWrap:"wrap",marginBottom:14}}>
        <label style={{fontSize:13,color:C.textMuted}}>Dia</label>
        <input type="date" value={dia} max={(()=>{const d=new Date();d.setDate(d.getDate()-1);return fmtISO(d);})()}
          onChange={e=>setDia(e.target.value)}
          style={{padding:"7px 10px",borderRadius:8,border:`1px solid ${C.border}`,background:C.bg,
            color:C.text,fontSize:13,fontFamily:FONTE_NUM}}/>
        {dia>=hojeISO&&<span style={{fontSize:12,color:C.amber}}>o dia tem de ser anterior a hoje</span>}
        {/* O botão das frentes fica aqui e só para quem administra a
            aba. Quem só julga foto vê a tela inteira, menos ele. */}
        {podeTrocar&&<button onClick={()=>setVerFrentes(true)}
          style={{padding:"6px 13px",borderRadius:8,fontSize:12,cursor:"pointer",
            border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted}}>
          Frentes das equipes
        </button>}
        {/* O gabarito para o teste da IA: ver `exportarJulgadas`. */}
        {podeTrocar&&<button data-exportar-julgadas disabled={exportando==="indo"}
          title="Baixa um arquivo com tudo o que você julgou e um link temporário (2 dias) para cada foto. É o que o teste da IA usa como gabarito."
          onClick={async()=>{setExportando("indo");
            try{const n=await exportarJulgadas(sess);setExportando(n?`${n} fotos julgadas por você foram para o arquivo`:"você ainda não julgou nenhuma foto");}
            catch(e){setExportando("não deu: "+(e?.message||e));}}}
          style={{padding:"6px 13px",borderRadius:8,fontSize:12,cursor:exportando==="indo"?"default":"pointer",
            border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted}}>
          {exportando==="indo"?"juntando…":"Exportar as que eu julguei"}
        </button>}
        {exportando&&exportando!=="indo"&&<span data-exportar-aviso style={{fontSize:12,color:C.textDim}}>{exportando}</span>}
        <span style={{marginLeft:"auto",fontSize:12,color:C.textDim}}>
          {equipes===null?"procurando equipes…":`${equipes.length} equipes baixaram serviço neste dia`}
        </span>
      </div>

      {verFrentes&&<FrentesModal frentes={frentes} canteiros={canteiros} sess={sess}
        onFechar={()=>setVerFrentes(false)} onMudou={recarregarFrentes}/>}

      {equipes!==null&&equipes.length>0&&<>
        {/* Buscar por nome. Com 40 equipes no dia, varrer a lista com
            o olho é mais lento que digitar três letras. */}
        <input value={busca} onChange={e=>setBusca(e.target.value)}
          placeholder="filtrar pelo nome, pela turma ou pela frente…"
          style={{width:"100%",boxSizing:"border-box",marginBottom:12,padding:"8px 11px",
            borderRadius:9,border:`1px solid ${C.border}`,background:C.bg,color:C.text,fontSize:13}}/>

        {/* Sem as views, TODAS caem em "sem frente" — que foi
            exatamente o que a tela mostrou por semanas sem dizer o
            motivo. Melhor falar. */}
        {semFrenteView&&<div style={{fontSize:12,color:C.amber,marginBottom:10}}>
          Falta rodar o <code>sql/frente_das_equipes.sql</code> no Supabase — sem ele
          não dá para saber de que frente é cada equipe, e todas ficam em "sem frente".
        </div>}

        {(()=>{
          /* AGRUPADAS POR FRENTE, com a frente vinda da tabela
             `equipe` — a mesma que o Sugerir usa. Escrever aqui uma
             segunda regra de "o que é equipe de vazamento" criaria
             duas definições para divergirem depois.
             Equipe sem frente cadastrada cai em "sem frente", e isso
             é informação: é alguém que o Sugerir também não enxerga. */
          const alvo=norm(busca.trim());
          // casa pelo nome da equipe OU pela frente: digitar "reposicao"
          // traz a frente inteira, e "josue" traz uma pessoa só
          const vistas=alvo?equipes.filter(e=>
            norm(e.equipe).includes(alvo)||norm(frentes[e.equipe]?.frente||"").includes(alvo)
            ||norm(frentes[e.equipe]?.turma||"").includes(alvo)):equipes;
          if(!vistas.length) return <div style={{fontSize:13,color:C.textDim,marginBottom:14}}>
            Nenhuma equipe com esse nome neste dia.</div>;
          const grupos=new Map();
          for(const e of vistas){
            const f=frentes[e.equipe]?.frente||"sem frente";
            if(!grupos.has(f)) grupos.set(f,[]);
            grupos.get(f).push(e);
          }
          const ordem=[...FRENTE_ORDER,...[...grupos.keys()]
            .filter(f=>!FRENTE_ORDER.includes(f)&&f!=="sem frente").sort(),"sem frente"];
          return ordem.filter(f=>grupos.has(f)).map(f=>{
            const doGrupo=grupos.get(f);
            const todasMarcadas=doGrupo.every(e=>sel.has(e.equipe));
            return <div key={f} style={{marginBottom:14}}>
              <div style={{display:"flex",alignItems:"baseline",gap:10,marginBottom:6}}>
                <span style={{fontSize:11,fontWeight:700,letterSpacing:"0.06em",
                  color:f==="sem frente"?C.textDim:C.textMuted}}>{f}</span>
                <span style={{fontSize:11,color:C.textDim}}>{doGrupo.length}</span>
                <button onClick={()=>setSel(s=>{const n=new Set(s);
                  doGrupo.forEach(e=>todasMarcadas?n.delete(e.equipe):n.add(e.equipe));return n;})}
                  style={{fontSize:11,color:C.accent,background:"none",border:"none",cursor:"pointer"}}>
                  {todasMarcadas?"desmarcar":"marcar"} a frente
                </button>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(280px,1fr))",gap:8}}>
          {doGrupo.map(e=>{
            const on=sel.has(e.equipe);
            /* O CARTÃO VOLTOU A SER SÓ O NOME. O seletor de frente
               morou aqui por uma hora, em 01/12/2026, e saiu por dois
               motivos do Bryan: espremia o nome da equipe, que é o
               que se precisa ler, e dava a entender que a troca valia
               só para aquele dia. A frente é da turma e vale para
               todos os dias — então mora no botão "Frentes", em cima. */
            return <label key={e.equipe} style={{display:"flex",alignItems:"center",gap:9,
              padding:"8px 11px",borderRadius:9,cursor:"pointer",fontSize:13,
              border:`1px solid ${on?"rgba(59,130,246,0.45)":C.border}`,
              background:on?C.accentBg:"transparent"}}>
              <input type="checkbox" checked={on} onChange={()=>setSel(s=>{
                const n=new Set(s); n.has(e.equipe)?n.delete(e.equipe):n.add(e.equipe); return n;})}/>
              <span style={{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",
                whiteSpace:"nowrap"}}>{e.equipe}</span>
              <span style={{fontSize:11,color:C.textDim,fontFamily:FONTE_NUM,
                whiteSpace:"nowrap"}}>{e.qtd} serv · {e.os} OS</span>
            </label>;
          })}
              </div>
            </div>;
          });
        })()}
        <div style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap"}}>
          <button onClick={()=>setSel(new Set(equipes.map(e=>e.equipe)))}
            style={{fontSize:12,color:C.accent,background:"none",border:"none",cursor:"pointer"}}>marcar todas</button>
          <button onClick={()=>setSel(new Set())}
            style={{fontSize:12,color:C.textDim,background:"none",border:"none",cursor:"pointer"}}>limpar</button>
          <button disabled={!sel.size||dia>=hojeISO}
            onClick={async()=>{
              setErro(null);
              try{ await criarPedido(await nova(),dia,[...sel],uid,sess?.perfil?.nome||sess?.perfil?.email);
                   setSel(new Set()); recarregarPedidos(); }
              catch(e){setErro(e.message);}
            }}
            style={{marginLeft:"auto",padding:"9px 20px",borderRadius:9,fontSize:13,fontWeight:700,
              cursor:sel.size&&dia<hojeISO?"pointer":"not-allowed",
              border:`1px solid ${sel.size?"rgba(59,130,246,0.45)":C.border}`,
              background:sel.size&&dia<hojeISO?C.accentBg:"transparent",
              color:sel.size&&dia<hojeISO?C.accent:C.textDim}}>
            Pedir as fotos {sel.size>0&&`(${sel.size} ${sel.size===1?"equipe":"equipes"})`}
          </button>
        </div>
        <div style={{fontSize:12,color:C.textDim,marginTop:10}}>
          O robô vai ao GEOCALL buscar as fotos dessas equipes. Ele entra na fila dos outros robôs,
          então demora alguns minutos — dá para fechar a página e voltar depois.
        </div>
      </>}

      {equipes!==null&&equipes.length===0&&
        <div style={{fontSize:13,color:C.textDim}}>Nenhuma baixa registrada neste dia.</div>}
    </div>

    <div style={{fontSize:13,fontWeight:700,color:C.textMuted,marginBottom:10}}>Pedidos</div>
    {pedidos.length===0&&<div style={{fontSize:13,color:C.textDim}}>Nenhum pedido ainda.</div>}
    {pedidosAbertos.map(cartaoPedido)}

    {/* OS FINALIZADOS EM OUTRO CANTO. Pedido inteiro julgado no meio
        dos outros, com o mesmo botao "julgar", faz quem volta no dia
        seguinte reabrir o que ja acabou. (Bryan, 30/11/2026) */}
    {pedidosFeitos.length>0&&<>
      <div style={{fontSize:13,fontWeight:700,color:C.green,margin:"18px 0 10px"}}>
        Finalizados <span style={{fontWeight:400,color:C.textDim}}>· {pedidosFeitos.length}</span>
      </div>
      {pedidosFeitos.map(cartaoPedido)}
    </>}

    {/* Sem a view, NENHUM pedido e marcado como finalizado — e isso
        seria um plano B silencioso, do tipo que ja escondeu defeito
        por quatro dias neste projeto. Entao ele fala. */}
    {semAndamento&&pedidos.some(p=>p.estado==="pronto")&&
      <div style={{fontSize:12,color:C.amber,marginTop:8}}>
        Falta rodar o <code>sql/analise_andamento.sql</code> no Supabase — sem ele
        nao da para saber quais pedidos ja foram julgados por inteiro.
      </div>}
  </div>;
}

/* Um cartão por foto. A superfície já vem em LEITO porque é a imensa
   maioria; trocar para calçada é um clique. O veredito é por
   SUPERFÍCIE e não por OS — asfalto e calçada são equipes
   diferentes, e calçada mal feita não derruba o asfalto da mesma
   vala. (Bryan, 23/11/2026) */
/* A FAIXA DA OS, na tela de julgar. Cor OPACA e calculada, não um
   rgba: o cabeçalho gruda no topo e as fotos passam por baixo dele —
   com transparência, dá para ler a foto através da faixa. O valor é
   o C.card com 12% do azul por cima, que é como ela já estava
   desenhada antes de grudar; só que resolvida de antemão. */
const FUNDO_OS = "#162540";
const BORDA_OS = "rgba(59,130,246,0.35)";

/* A BANDEJA DO BLOCO. O bloco era vazado — só as fotos tinham cor, e
   o fundo da página aparecia entre elas, de modo que uma OS não era
   um conjunto, era um punhado de cartões soltos. Com a bandeja o
   bloco vira uma coisa só, e o vão escuro entre um bloco e outro
   passa a ser a divisória.

   Mais claro que o fundo da página (#0a0f1a) e que o cartão da foto,
   que segue escuro: assim a foto continua sendo a coisa mais escura
   da tela, e não é a bandeja que disputa o olho com ela. A cor saiu
   da imagem que o Bryan mandou em 27/11/2026. */
const FUNDO_BLOCO_OS = "#1b2436";

/* Virar página. Aparece em cima e embaixo do bloco: julgando a última
   foto de uma OS, voltar ao topo só para clicar em "próxima" é a
   mesma viagem que fez o botão "voltar" virar grudado. */
function NavOS({pag,total,irPara,compacto}){
  const estilo=(pode)=>({padding:compacto?"6px 12px":"10px 20px",borderRadius:8,
    fontSize:compacto?12.5:13.5,fontWeight:600,
    border:`1px solid ${pode?C.border:"transparent"}`,
    background:pode?C.card:"transparent",color:pode?C.textMuted:"rgba(100,116,139,0.45)",
    cursor:pode?"pointer":"default"});
  return <div style={{display:"flex",alignItems:"center",gap:8}}>
    <button disabled={pag<=0} onClick={()=>irPara(pag-1)} style={estilo(pag>0)}
      title="Tecla ←">‹ anterior</button>
    <span style={{fontSize:compacto?12.5:13.5,fontWeight:700,color:C.textMuted,
      minWidth:84,textAlign:"center",...numStyle}}>OS {pag+1} de {total}</span>
    <button disabled={pag>=total-1} onClick={()=>irPara(pag+1)} style={estilo(pag<total-1)}
      title="Tecla →">próxima ›</button>
  </div>;
}

/* A ETIQUETA DE ORIGEM, NUM LUGAR SÓ. Ela aparece na grade e na lupa;
   escrita duas vezes, um dia a cor de um lado muda e a do outro não.

   `origem` vazio é GEOCALL: foi assim para toda foto até 27/11/2026,
   e é assim também para quem ainda não rodou o
   sql/analise_foto_origem.sql.

   Por que as duas são marcadas, decisão do Bryan em 27/11/2026: as
   fotos não valem o mesmo. A do GEOCALL passou pelo PDA, no campo, na
   hora do serviço. A do álbum alguém subiu à mão e pode ser de outro
   dia — quem julga precisa saber qual está olhando, sem ter de
   lembrar que azul é a exceção. */
const ETIQUETA_ORIGEM={
  geocall:{texto:"GEOCALL",cor:"rgba(234,88,12,0.88)",
    dica:"Baixa pelo PDA, no campo: a foto veio do próprio GEOCALL."},
  google_fotos:{texto:"Google Fotos",cor:"rgba(37,99,235,0.88)",
    dica:"Baixa interna: as fotos não estão no GEOCALL, vieram do álbum do Google Fotos linkado na observação da execução."},
};
const etiquetaDaFoto=(f)=>ETIQUETA_ORIGEM[f?.origem||"geocall"]||null;

function CartaoFoto({foto,url,meu,outros,onJulgar,onLupa}){
  const [obs,setObs]=useState(meu?.observacao||"");
  /* A superfície e o piso especial moram AQUI na tela, e não só no que
     já foi gravado. O banco exige o veredito para gravar, então marcar
     "calçada" ANTES de julgar não gravava nada — e, sem guardar a
     escolha, o clique seguinte mandava LEITO. A pessoa escolhia
     calçada, o botão nem acendia, e a foto ia para o banco como leito,
     calada. Medido num navegador em 24/11/2026, antes de subir. */
  const [sup,setSup]=useState(meu?.superficie||"LEITO");
  const [piso,setPiso]=useState(!!meu?.piso_especial);
  useEffect(()=>{if(meu){setSup(meu.superficie||"LEITO");setPiso(!!meu.piso_especial);}},
            [meu?.superficie,meu?.piso_especial]);
  const hora=(foto.tirada_em||"").slice(0,8);
  const cores={green:[C.green,C.greenBorder,C.greenBg],red:[C.red,C.redBorder,C.redBg],
               amber:[C.amber,"rgba(245,158,11,0.3)",C.amberBg],
               muted:[C.textDim,C.border,"rgba(100,116,139,0.10)"]};
  return <div style={{border:`1px solid ${meu?({green:C.greenBorder,red:C.redBorder,amber:"rgba(245,158,11,0.3)",muted:C.border}[VEREDITOS.find(v=>v.id===meu.veredito)?.cor]||C.border):C.border}`,
    borderRadius:11,overflow:"hidden",background:C.bg}}>
    <div onClick={onLupa} style={{cursor:"zoom-in",aspectRatio:"3/4",background:"#000",overflow:"hidden",
      position:"relative"}}>
      {url?<img src={url} alt="" loading="lazy"
        style={{width:"100%",height:"100%",objectFit:"cover",display:"block"}}/>
        :<div style={{width:"100%",height:"100%",display:"flex",alignItems:"center",justifyContent:"center",
          color:C.textDim,fontSize:12}}>sem imagem</div>}
      {/* A etiqueta fica SOBRE a imagem porque é na grade que se
          decide o que abrir. No canto de cima à esquerda, pequena:
          estas fotos são julgadas pela costura do recorte, e tarja
          grande tapa justamente o que precisa ser visto. */}
      {(()=>{const e=etiquetaDaFoto(foto);return e&&
        <span title={e.dica}
          style={{position:"absolute",top:6,left:6,padding:"2px 6px",borderRadius:5,
            fontSize:10,fontWeight:600,color:"#fff",background:e.cor,
            border:"1px solid rgba(255,255,255,0.25)"}}>{e.texto}</span>;})()}
    </div>
    <div style={{padding:"8px 9px"}}>
      <div style={{fontSize:11,color:C.textDim,fontFamily:FONTE_NUM,marginBottom:7}}>
        {hora||foto.arquivo}
        {outros?.length>0&&<span style={{marginLeft:6,color:C.amber}}>
          · outro já julgou: {outros.map(o=>({CONFORME:"✓",NAO_CONFORME:"✗",NAO_DA_PARA_JULGAR:"?",NAO_SERVE:"—"}[o.veredito])).join(" ")}
        </span>}
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:4,marginBottom:6}}>
        {VEREDITOS.map(v=>{
          const on=meu?.veredito===v.id, [cf,cb,cbg]=cores[v.cor];
          return <button key={v.id} title={v.dica} onClick={()=>onJulgar(foto,{veredito:v.id,superficie:sup,piso_especial:piso,observacao:obs||null})}
            style={{padding:"6px 4px",borderRadius:7,fontSize:11,fontWeight:on?700:500,cursor:"pointer",
              border:`1px solid ${on?cb:C.border}`,background:on?cbg:"transparent",
              color:on?cf:C.textMuted}}>{v.label}</button>;
        })}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:6,fontSize:11,color:C.textDim}}>
        {["LEITO","CALCADA"].map(s=>{
          const on=sup===s;
          return <button key={s} onClick={()=>{setSup(s);if(meu)onJulgar(foto,{superficie:s});}}
            style={{padding:"3px 9px",borderRadius:6,fontSize:11,cursor:"pointer",
              border:`1px solid ${on?"rgba(59,130,246,0.45)":C.border}`,
              background:on?C.accentBg:"transparent",color:on?C.accent:C.textDim}}>
            {s==="LEITO"?"leito":"calçada"}</button>;
        })}
        <label style={{display:"flex",alignItems:"center",gap:4,cursor:"pointer",marginLeft:"auto"}}>
          <input type="checkbox" checked={piso}
            onChange={e=>{setPiso(e.target.checked);if(meu)onJulgar(foto,{piso_especial:e.target.checked});}}/>
          piso especial
        </label>
      </div>
      <input value={obs} placeholder="observação" onChange={e=>setObs(e.target.value)}
        onBlur={()=>{if(obs!==(meu?.observacao||""))onJulgar(foto,{observacao:obs||null});}}
        style={{width:"100%",marginTop:6,padding:"5px 7px",borderRadius:6,fontSize:11,
          border:`1px solid ${C.border}`,background:"transparent",color:C.text,boxSizing:"border-box"}}/>
    </div>
  </div>;
}

function IdgView({sess,rawRows}){
  const primeiroDoMes=()=>{const d=new Date();return fmtISO(new Date(d.getFullYear(),d.getMonth(),1));};
  const [ini,setIni]=useState(primeiroDoMes());
  const [fim,setFim]=useState(fmtISO(new Date()));
  const [unidade,setUnidade]=useState("geral");
  const [frenteSel,setFrenteSel]=useState(null);
  // Corte por hora. A planilha da Sabesp é tirada num INSTANTE, não num
  // dia: a de 13/10 terminava em 12/10 17:11. Sem poder cortar na hora, a
  // comparação sempre sobra um pedaço de dia e parece divergência de
  // regra quando é só de recorte.
  const [horaIni,setHoraIni]=useState("00:00");
  const [horaFim,setHoraFim]=useState("23:59");
  const [aba,setAba]=useState("FORA");          // qual lista aparece ao abrir uma frente
  const [verDivida,setVerDivida]=useState(false);
  const [verEscondido,setVerEscondido]=useState(false);
  // A aba mede de UM jeito só: o da Sabesp. Ter dois números na tela fazia
  // a conversa virar sobre qual deles valia, quando o que vale é sempre o
  // deles — é o que vai ser cobrado. O que a regra do espelho esconde
  // continua medido, no cartão de exposição, mas não como índice rival.
  const espelho=true;
  const [linhas,setLinhas]=useState(null);
  const [regua,setRegua]=useState(null);
  const [loading,setLoading]=useState(true);
  const [erro,setErro]=useState("");

  useEffect(()=>{let vivo=true;
    (async()=>{
      setLoading(true);setErro("");
      try{
        const [d,r]=await Promise.all([fetchIdg(sess.access_token,ini,fim),fetchReguaIsap(sess.access_token)]);
        if(vivo){setLinhas(d);setRegua(r);}
      }catch(e){ if(vivo){setErro(String(e.message||e));setLinhas(null);} }
      if(vivo)setLoading(false);
    })();
    return()=>{vivo=false;};
  },[sess.access_token,ini,fim]);

  const atcAlvo=UNITS.find(u=>u.id===unidade)?.atc??null;

  /* ── o índice ──────────────────────────────────────────── */
  const idg=useMemo(()=>{
    if(!linhas)return null;
    // O corte compara o TEXTO ISO, não `new Date()`. O banco guarda o
    // horário de parede com sufixo +00:00 — "2026-10-01T09:51:00+00:00" é
    // 09:51 na planilha da Sabesp, não 06:51. Convertendo para Date o
    // navegador aplicaria -03:00 e deslocaria o corte em três horas.
    // Comparar o texto ordena igual e não tem fuso para errar.
    const de =`${ini}T${(horaIni||"00:00")}`;
    const ate=`${fim}T${(horaFim||"23:59")}`;
    const dentroDoCorte=r=>{
      const q=String(r.data_execucao||"").slice(0,16);   // AAAA-MM-DDTHH:MM
      return q>=de && q<=ate;
    };
    const todas=linhas.filter(r=>(atcAlvo===null?true:Number(r.atc)===atcAlvo)&&dentroDoCorte(r));
    // `no_espelho` vem do banco: é false nas linhas que a Sabesp não
    // conta. A view guarda em vez de apagar, porque o que ela esconde
    // é justamente o que precisamos medir.
    const L=espelho?todas.filter(r=>r.no_espelho!==false):todas;
    const frentes=["ISAPa","ISAPe","ISAPr"].map(id=>{
      const g=L.filter(r=>r.indicador===id);
      const dentro=g.filter(r=>r.veredito==="DENTRO").length;
      const fora=g.filter(r=>r.veredito==="FORA").length;
      const exp=g.length-dentro-fora;
      // denominador zero existe de verdade: no dia 1 do mês uma frente
      // pode não ter fechado nada ainda. null, e não 0% nem 100%.
      const pct=(dentro+fora)?100*dentro/(dentro+fora):null;
      return {id,dentro,fora,exp,total:g.length,pct};
    });
    const validas=frentes.filter(f=>f.pct!==null);
    // A média é das frentes que têm serviço. Somar zero por uma frente
    // vazia derrubaria o IDG por falta de dado, não por desempenho.
    const media=validas.length?validas.reduce((s,f)=>s+f.pct,0)/validas.length:null;
    return {frentes,media,completo:validas.length===3,total:L.length,linhas:L,todas};
  },[linhas,atcAlvo,espelho,ini,fim,horaIni,horaFim]);

  /* ── o que o espelho esconde ────────────────────────────────
     Quando o vazamento é resolvido com troca de ramal, a etapa do
     vazamento some do ISAP da Sabesp — 45 de 45 casos conferidos em
     outubro. As reposições que vêm depois nascem com o relógio zerado
     no instante da baixa, então a espera do cliente desaparece.

     Isto não é um ajuste cosmético: é o tamanho da exposição se um dia
     a Sabesp fechar essa porta. */
  // true quando o sql/isap_espelho.sql ainda não rodou
  const semEspelho=useMemo(()=>!!linhas?.length&&linhas[0].no_espelho===undefined,[linhas]);

  const escondido=useMemo(()=>{
    if(!idg)return null;
    const f=idg.todas.filter(r=>r.no_espelho===false);
    if(!f.length)return null;
    const fora=f.filter(r=>r.veredito==="FORA");
    const horas=f.reduce((s,r)=>s+(Number(r.tempo_atendimento)||0),0);
    const pior=f.reduce((m,r)=>Math.max(m,Number(r.tempo_atendimento)||0),0);
    return {casos:f.length,fora:fora.length,horas,pior,
            media:Math.round(horas/f.length),lista:[...f].sort((a,b)=>b.tempo_atendimento-a.tempo_atendimento)};
  },[idg]);

  /* ── a dívida da carteira ──────────────────────────────────
     Cada serviço ainda aberto, medido contra o prazo do ISAP a
     partir da Data de Competência. O que já estourou é perda
     certa — só falta ser baixado para aparecer no índice.

     Casa pelo NOME sem acento porque o pendente não traz o código
     do serviço: a Sabesp escreve "VAZAMENTO DE AGUA" e o GEOCALL
     manda "VAZAMENTO DE ÁGUA".                                  */
  const divida=useMemo(()=>{
    if(!regua||!rawRows)return null;
    const semAcento=s=>String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toUpperCase().replace(/\s+/g," ").trim();
    const porNome=new Map(regua.map(r=>[r.tss_busca||semAcento(r.tss),r]));
    const agora=new Date();
    const conta={ISAPa:{venc:0,abertos:0},ISAPe:{venc:0,abertos:0},ISAPr:{venc:0,abertos:0}};
    const vencidos=[];
    let semRegua=0;
    for(const r of rawRows){
      if(atcAlvo!==null&&Number(r["ATC"])!==atcAlvo)continue;
      const ref=porNome.get(semAcento(r["TSS"]));
      if(!ref){semRegua++;continue;}
      const m=String(r["Data de Competência"]||"").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
      if(!m)continue;
      const comp=new Date(+m[3],+m[2]-1,+m[1],+(m[4]||0),+(m[5]||0));
      const unidadeMin=ref.tipo_prazo==="DC"?1440:60;
      const idade=Math.floor((agora-comp)/60000/unidadeMin);
      const c=conta[ref.indicador]; if(!c)continue;
      c.abertos++;
      if(idade>Number(ref.prazo)){
        c.venc++;
        vencidos.push({os:r["Número OS"],tss:r["TSS"],familia:r["Família"],indicador:ref.indicador,
          idade,prazo:Number(ref.prazo),unidade:ref.tipo_prazo==="DC"?"d":"h",
          excesso:idade-Number(ref.prazo),endereco:r["Endereço"],bairro:r["Bairro"]});
      }
    }
    vencidos.sort((a,b)=>b.excesso-a.excesso);
    const tot=Object.values(conta).reduce((s,c)=>s+c.venc,0);
    return {conta,vencidos,total:tot,semRegua};
  },[regua,rawRows,atcAlvo]);

  /* ── onde o índice está sendo perdido ──────────────────── */
  const ofensores=useMemo(()=>{
    if(!idg)return null;
    const base=frenteSel?idg.linhas.filter(r=>r.indicador===frenteSel):idg.linhas;
    const agrupa=(campo)=>{
      const m=new Map();
      for(const r of base){
        if(r.veredito==="DENTRO"||r.veredito==="FORA"){
          const k=String(r[campo]||"—").trim()||"—";
          if(!m.has(k))m.set(k,{nome:k,total:0,fora:0});
          const o=m.get(k); o.total++; if(r.veredito==="FORA")o.fora++;
        }
      }
      return [...m.values()].filter(o=>o.fora>0)
        .map(o=>({...o,pct:100*o.fora/o.total}))
        .sort((a,b)=>b.fora-a.fora);
    };
    return {porMotivo:agrupa("resultado").slice(0,12),porTss:agrupa("tss").slice(0,12)};
  },[idg,frenteSel]);

  /* quase deu: fora do prazo por uma unidade só. É a fila que mais
     responde a ação — uma hora de diferença, um dia de diferença. */
  const quaseDeu=useMemo(()=>{
    if(!idg)return 0;
    return idg.linhas.filter(r=>r.veredito==="FORA"&&(Number(r.tempo_atendimento)-Number(r.prazo))<=1).length;
  },[idg]);

  const btn=(on)=>({padding:"5px 12px",borderRadius:7,fontSize:12,fontWeight:700,cursor:"pointer",
    border:`1px solid ${on?C.accent:C.border}`,background:on?C.accentBg:C.cardAlt,color:on?C.accent:C.textMuted});
  const presets=[
    {rot:"Este mês",ini:primeiroDoMes(),fim:fmtISO(new Date())},
    {rot:"Mês passado",...(()=>{const h=new Date();return {ini:fmtISO(new Date(h.getFullYear(),h.getMonth()-1,1)),fim:fmtISO(new Date(h.getFullYear(),h.getMonth(),0))};})()},
    {rot:"Últimos 7 dias",ini:diasAtras(6),fim:fmtISO(new Date())},
  ];
  const corDoIndice=p=>p===null?C.textDim:p>=95?C.green:p>=85?C.amber:C.red;
  const ROTULO={ISAPa:"ISAPa · água",ISAPe:"ISAPe · esgoto",ISAPr:"ISAPr · reposição"};

  /* a lista que abre ao clicar numa frente */
  const listaFrente=useMemo(()=>{
    if(!idg||!frenteSel)return null;
    const g=idg.linhas.filter(r=>r.indicador===frenteSel);
    const sep=v=>g.filter(r=>v==="EXP"?(r.veredito!=="DENTRO"&&r.veredito!=="FORA"):r.veredito===v)
                  .sort((a,b)=>(Number(b.tempo_atendimento)-Number(b.prazo))-(Number(a.tempo_atendimento)-Number(a.prazo)));
    return {FORA:sep("FORA"),DENTRO:sep("DENTRO"),EXP:sep("EXP")};
  },[idg,frenteSel]);

  /* ── a árvore, no formato do painel da Sabesp ───────────────
     IDA = ISAPa, IDE = ISAPe, IDR = ISAPr: no nosso contrato os IQES e o
     ICERP não se aplicam (aparecem com X no painel deles), então cada ID
     é o seu ISAP. O IDG é a média simples dos três.

     O painel da Sabesp mostra um nó "Média ID" entre o IDG e os três, com
     o mesmo valor do IDG — porque o IRA, que seria o outro lado da conta,
     está zerado no nosso contrato. Dois nós com o mesmo número não dizem
     nada, então aqui ficou um só.                                       */
  const LIN="#334155";
  const pct=v=>v===null||v===undefined?"—":v.toFixed(2)+"%";
  const ID_DE={ISAPa:"IDA",ISAPe:"IDE",ISAPr:"IDR"};
  const SEM_USO={ISAPa:["IQESa"],ISAPe:["IQESe"],ISAPr:["IQESr","ICERP"]};

  const No=({cod,valor,sub,cor,ativo,onClick,w=152,alt})=>
    <div onClick={onClick} title={onClick?"ver os serviços":undefined}
      style={{width:w,borderRadius:8,overflow:"hidden",background:C.card,transition:"box-shadow .15s,border-color .15s",
        border:`1px solid ${ativo?C.accent:C.border}`,cursor:onClick?"pointer":"default",
        boxShadow:ativo?`0 0 0 3px ${A(C.accent,"22")}`:"none"}}>
      <div style={{background:ativo?C.accent:C.headerBg,color:ativo?"#fff":C.textMuted,
        fontSize:11,fontWeight:800,letterSpacing:.4,padding:"4px 0",textAlign:"center"}}>{cod}</div>
      <div style={{padding:alt?"7px 6px":"10px 6px",textAlign:"center"}}>
        <div style={{fontSize:alt?19:26,fontWeight:800,lineHeight:1.1,color:cor}}>{valor}</div>
        {sub&&<div style={{fontSize:10.5,color:C.textDim,marginTop:3,lineHeight:1.3}}>{sub}</div>}
      </div>
    </div>;

  const XNo=({cod})=>
    <div title="não se aplica neste contrato"
      style={{width:62,borderRadius:8,overflow:"hidden",border:`1px solid ${C.border}`,background:C.cardAlt,opacity:.55}}>
      <div style={{background:C.headerBg,color:C.textDim,fontSize:9.5,fontWeight:700,padding:"4px 0",textAlign:"center"}}>{cod}</div>
      <div style={{padding:"9px 0",textAlign:"center",fontSize:15,color:C.red,fontWeight:800}}>✕</div>
    </div>;

  const Tronco=({h=16})=><div style={{width:2,height:h,background:LIN,margin:"0 auto"}}/>;
  const Garfo=({h=18})=>
    <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",height:h}}>
      {[0,1,2].map(i=>
        <div key={i} style={{position:"relative"}}>
          <div style={{position:"absolute",top:0,left:i===0?"50%":0,right:i===2?"50%":0,height:2,background:LIN}}/>
          <div style={{position:"absolute",top:0,height:h,left:"calc(50% - 1px)",width:2,background:LIN}}/>
        </div>)}
    </div>;
  const Col3=({children})=><div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)"}}>{children}</div>;

  const VER={FORA:{rot:"Fora do prazo",cor:C.red},DENTRO:{rot:"Dentro do prazo",cor:C.green},
             EXP:{rot:"Expurgado",cor:C.textMuted}};

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14,flexWrap:"wrap"}}>
      <span style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:"rgba(139,92,246,0.1)",color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.25)",fontWeight:700}}>🔒 restrito</span>
      <span style={{fontSize:12,color:C.textDim}}>{sess.perfil?.nome||sess.perfil?.email}</span>
    </div>

    {/* filtros */}
    <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"12px 16px",marginBottom:14,display:"flex",flexDirection:"column",gap:10}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Período</span>
        {presets.map(p=><button key={p.rot} onClick={()=>{setIni(p.ini);setFim(p.fim);}} style={btn(ini===p.ini&&fim===p.fim)}>{p.rot}</button>)}
        <span style={{width:1,height:18,background:C.border,margin:"0 2px"}}/>
        <input type="date" value={ini} max={fim} onChange={e=>setIni(e.target.value)} style={dateInputStyle}/>
        <input type="time" value={horaIni} onChange={e=>setHoraIni(e.target.value)} style={{...dateInputStyle,width:84}} title="hora inicial do corte"/>
        <span style={{color:C.textDim,fontSize:12}}>até</span>
        <input type="date" value={fim} min={ini} onChange={e=>setFim(e.target.value)} style={dateInputStyle}/>
        <input type="time" value={horaFim} onChange={e=>setHoraFim(e.target.value)} style={{...dateInputStyle,width:84}} title="hora final do corte — a planilha da Sabesp é tirada num instante, não num dia"/>
        {(horaIni!=="00:00"||horaFim!=="23:59")&&
          <button onClick={()=>{setHoraIni("00:00");setHoraFim("23:59");}}
            style={{...btn(false),color:C.amber,borderColor:`${A(C.amber,"55")}`}}
            title="voltar ao dia inteiro">corte por hora ✕</button>}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:11,color:C.textDim,textTransform:"uppercase",letterSpacing:0.5,fontWeight:700,minWidth:56}}>Unidade</span>
        {UNITS.map(u=><button key={u.id} onClick={()=>setUnidade(u.id)} style={btn(unidade===u.id)}>{u.label}</button>)}
        {semEspelho&&<span style={{fontSize:11,color:C.amber}}>falta rodar o <code>sql/isap_espelho.sql</code></span>}
      </div>
    </div>

    {erro&&<div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,padding:"12px 16px",marginBottom:14,fontSize:12,color:C.red,lineHeight:1.5}}>
      Não consegui ler o IDG: {erro}
      <div style={{color:C.textMuted,marginTop:6}}>Se fala em relação inexistente, faltou rodar <code>sql/isap_regua.sql</code> e <code>sql/isap_execucao.sql</code>.</div>
    </div>}

    {loading&&<div style={{textAlign:"center",padding:"40px 0",color:C.textDim,fontSize:13}}>Calculando o IDG…</div>}

    {!loading&&idg&&<>
      {/* ── a árvore ── */}
      <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"22px 16px 18px",marginBottom:14,overflowX:"auto"}}>
        <div style={{minWidth:580,maxWidth:760,margin:"0 auto"}}>
          <div style={{display:"flex",justifyContent:"center"}}>
            <No cod="IDG" valor={pct(idg.media)} cor={corDoIndice(idg.media)} w={200}
                sub="como a Sabesp mede"/>
          </div>
          <Tronco h={18}/>
          <Garfo/>
          <Col3>{idg.frentes.map(f=>
            <div key={f.id} style={{display:"flex",justifyContent:"center"}}>
              <No cod={ID_DE[f.id]} valor={pct(f.pct)} cor={corDoIndice(f.pct)} w={120} alt/>
            </div>)}</Col3>
          <Col3>{idg.frentes.map(f=><div key={f.id}><Tronco h={16}/></div>)}</Col3>
          <Col3>{idg.frentes.map(f=>
            <div key={f.id} style={{display:"flex",justifyContent:"center",gap:6,alignItems:"flex-start"}}>
              <No cod={f.id} valor={pct(f.pct)} cor={corDoIndice(f.pct)} w={122} alt
                  sub={`${f.dentro} dentro · ${f.fora} fora`}
                  ativo={frenteSel===f.id}
                  onClick={()=>{setFrenteSel(frenteSel===f.id?null:f.id);setAba("FORA");}}/>
              {SEM_USO[f.id].map(x=><XNo key={x} cod={x}/>)}
            </div>)}</Col3>
          <div style={{textAlign:"center",fontSize:11,color:C.textDim,marginTop:14}}>
            clique em ISAPa, ISAPe ou ISAPr para ver os serviços
          </div>
        </div>
      </div>

      {/* ── a lista da frente escolhida ── */}
      {frenteSel&&listaFrente&&(()=>{
        const lista=listaFrente[aba]||[];
        const f=idg.frentes.find(x=>x.id===frenteSel);
        return <div style={{background:C.card,borderRadius:12,border:`1px solid ${A(C.accent,"55")}`,marginBottom:14,overflow:"hidden"}}>
          <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
            <span style={{fontSize:13,fontWeight:800,color:C.text}}>{ROTULO[frenteSel]}</span>
            <span style={{fontSize:12,color:corDoIndice(f?.pct??null),fontWeight:800}}>{pct(f?.pct??null)}</span>
            <span style={{flex:1}}/>
            {["FORA","DENTRO","EXP"].map(k=>{
              const on=aba===k,n=listaFrente[k].length;
              return <button key={k} onClick={()=>setAba(k)} disabled={!n}
                style={{padding:"4px 11px",borderRadius:7,fontSize:11.5,fontWeight:700,cursor:n?"pointer":"default",
                  border:`1px solid ${on?VER[k].cor:C.border}`,background:on?A(VER[k].cor,"18"):C.cardAlt,
                  color:on?VER[k].cor:C.textDim,opacity:n?1:.4}}>{VER[k].rot} · {n}</button>;
            })}
            <button onClick={()=>setFrenteSel(null)} style={{padding:"4px 9px",borderRadius:7,fontSize:12,fontWeight:700,
              cursor:"pointer",border:`1px solid ${C.border}`,background:C.cardAlt,color:C.textDim}}>fechar</button>
          </div>
          <div style={{maxHeight:460,overflowY:"auto"}}>
            <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
              <thead><tr style={{position:"sticky",top:0,background:C.headerBg,zIndex:1}}>
                {["Dia","OS","Serviço","Como encerrou","Tempo","Prazo","Bairro"].map((h,i)=>
                  <th key={h} style={{padding:"7px 10px",textAlign:i>=4&&i<=5?"right":"left",color:C.textDim,
                    fontSize:10.5,textTransform:"uppercase",letterSpacing:0.4,fontWeight:700,
                    borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{h}</th>)}
              </tr></thead>
              <tbody>
                {lista.slice(0,400).map((r,i)=>{
                  const u=r.tipo_prazo==="DC"?"d":"h";
                  const estourou=Number(r.tempo_atendimento)>Number(r.prazo);
                  return <tr key={r.numero_os+"-"+r.cod_tss+"-"+i} style={{borderBottom:`1px solid ${C.border}`}}>
                    <td style={{padding:"6px 10px",color:C.textDim,whiteSpace:"nowrap"}}>{String(r.dia||"").slice(8,10)}/{String(r.dia||"").slice(5,7)}</td>
                    <td style={{padding:"6px 10px",color:C.textMuted,whiteSpace:"nowrap",fontVariantNumeric:"tabular-nums"}}>{r.numero_os}</td>
                    <td style={{padding:"6px 10px",color:C.text,maxWidth:240,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={r.tss}>{r.tss}</td>
                    <td style={{padding:"6px 10px",color:C.textMuted,maxWidth:220,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}} title={r.resultado}>{r.resultado||"—"}</td>
                    <td style={{padding:"6px 10px",textAlign:"right",fontWeight:800,whiteSpace:"nowrap",
                      color:aba==="EXP"?C.textMuted:estourou?C.red:C.green}}>{r.tempo_atendimento}{u}</td>
                    <td style={{padding:"6px 10px",textAlign:"right",color:C.textDim,whiteSpace:"nowrap"}}>{r.prazo}{u}</td>
                    <td style={{padding:"6px 10px",color:C.textDim,maxWidth:140,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{r.bairro||""}</td>
                  </tr>;
                })}
              </tbody>
            </table>
            {!lista.length&&<div style={{padding:"26px",textAlign:"center",color:C.textDim,fontSize:12}}>nenhum serviço aqui</div>}
            {lista.length>400&&<div style={{padding:"8px 16px",fontSize:11,color:C.textDim,textAlign:"center"}}>
              mostrando 400 de {lista.length}
            </div>}
          </div>
        </div>;
      })()}

      {/* ── os dois números que a planilha deles não tem ── */}
      <div style={{display:"flex",gap:12,flexWrap:"wrap",marginBottom:14}}>
        {divida&&<div onClick={()=>setVerDivida(!verDivida)}
          style={{flex:"1 1 260px",minWidth:250,background:C.card,borderRadius:12,cursor:"pointer",
            border:`1px solid ${divida.total?C.redBorder:C.border}`,padding:"12px 16px"}}>
          <div style={{display:"flex",alignItems:"baseline",gap:9}}>
            <span style={{fontSize:24,fontWeight:800,color:divida.total?C.red:C.green,lineHeight:1}}>{divida.total}</span>
            <span style={{fontSize:12,fontWeight:700,color:C.text}}>na dívida da carteira</span>
            <span style={{flex:1}}/>
            <span style={{fontSize:14,color:C.textDim}}>{verDivida?"▾":"▸"}</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4}}>abertos que já passaram do prazo — perda certa quando baixarem</div>
          {verDivida&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:9}}>
            <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:8}}>
              {["ISAPa","ISAPe","ISAPr"].map(k=>divida.conta[k]&&
                <span key={k} style={{fontSize:11.5,color:C.textMuted}}>
                  <b style={{color:divida.conta[k].venc?C.red:C.textMuted,fontSize:14}}>{divida.conta[k].venc}</b>
                  {" de "}{divida.conta[k].abertos} · {k}
                </span>)}
            </div>
            {divida.vencidos.slice(0,8).map((v,i)=>
              <div key={i} style={{display:"flex",gap:8,alignItems:"baseline",padding:"3px 0",fontSize:11.5}}>
                <span style={{color:C.red,fontWeight:800,minWidth:52}}>+{v.excesso}{v.unidade}</span>
                <span style={{color:C.textMuted,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{v.tss}</span>
                <span style={{color:C.textDim,fontSize:10.5}}>{v.os}</span>
              </div>)}
          </div>}
        </div>}

        {espelho&&escondido&&<div onClick={()=>setVerEscondido(!verEscondido)}
          style={{flex:"1 1 260px",minWidth:250,background:C.card,borderRadius:12,cursor:"pointer",
            border:`1px solid ${A(C.amber,"44")}`,padding:"12px 16px"}}>
          <div style={{display:"flex",alignItems:"baseline",gap:9}}>
            <span style={{fontSize:24,fontWeight:800,color:C.amber,lineHeight:1}}>{escondido.casos}</span>
            <span style={{fontSize:12,fontWeight:700,color:C.text}}>que o espelho esconde</span>
            <span style={{flex:1}}/>
            <span style={{fontSize:14,color:C.textDim}}>{verEscondido?"▾":"▸"}</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4}}>
            vazamentos resolvidos com troca de ramal · {escondido.fora} fora do prazo · {Math.round(escondido.horas/24)} dias de espera
          </div>
          {verEscondido&&<div style={{marginTop:10,borderTop:`1px solid ${C.border}`,paddingTop:9}}>
            {escondido.lista.slice(0,8).map((v,i)=>
              <div key={i} style={{display:"flex",gap:8,alignItems:"baseline",padding:"3px 0",fontSize:11.5}}>
                <span style={{color:C.amber,fontWeight:800,minWidth:46}}>{v.tempo_atendimento}h</span>
                <span style={{color:C.textMuted,flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{v.tss}</span>
                <span style={{color:C.textDim,fontSize:10.5}}>{v.numero_os}</span>
              </div>)}
          </div>}
        </div>}

        {quaseDeu>0&&<div style={{flex:"1 1 200px",minWidth:190,background:C.card,borderRadius:12,
          border:`1px solid ${A(C.amber,"33")}`,padding:"12px 16px"}}>
          <div style={{display:"flex",alignItems:"baseline",gap:9}}>
            <span style={{fontSize:24,fontWeight:800,color:C.amber,lineHeight:1}}>{quaseDeu}</span>
            <span style={{fontSize:12,fontWeight:700,color:C.text}}>quase deram</span>
          </div>
          <div style={{fontSize:11,color:C.textDim,marginTop:4}}>estouraram por uma unidade só — um dia, uma hora</div>
        </div>}
      </div>

      {/* ── onde está sendo perdido ── */}
      {ofensores&&(ofensores.porMotivo.length>0||ofensores.porTss.length>0)&&
      <div style={{display:"flex",gap:14,flexWrap:"wrap",marginBottom:14}}>
        {[["Por que a OS encerrou",ofensores.porMotivo],["Por serviço",ofensores.porTss]].map(([titulo,lista])=>
          <div key={titulo} style={{flex:"1 1 340px",minWidth:300,background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
            <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{fontSize:12,fontWeight:800,color:C.text}}>{titulo}{frenteSel?` · ${frenteSel}`:""}</span>
              <span style={{fontSize:11,color:C.textDim}}>fora / total</span>
            </div>
            {lista.map((o,i)=>
              <div key={o.nome} style={{padding:"8px 16px",borderBottom:i<lista.length-1?`1px solid ${C.border}`:"none",
                display:"flex",alignItems:"center",gap:10,fontSize:12}}>
                <span style={{flex:1,minWidth:0,color:C.text,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{o.nome}</span>
                <span style={{color:C.red,fontWeight:800,minWidth:36,textAlign:"right"}}>{o.fora}</span>
                <span style={{color:C.textDim,minWidth:40,textAlign:"right"}}>/{o.total}</span>
                <span style={{color:o.pct>=30?C.red:C.textMuted,minWidth:46,textAlign:"right",fontWeight:700}}>{o.pct.toFixed(0)}%</span>
              </div>)}
            {!lista.length&&<div style={{padding:"20px",textAlign:"center",color:C.textDim,fontSize:12}}>nada fora do prazo</div>}
          </div>)}
      </div>}

    </>}
  </div>;
}


/* ══════════════════════════════════════════════════════════
   A ABA REINCIDÊNCIAS
   "preciso de uma aba que vamos chamar de reincidências... ruas que
    já tiveram muitas reclamações de vazamento de água, ou de esgoto,
    o intuito é mostrar para Sabesp que nesses lugares, compensa trocar
    a rede, porque fazer reparo não está compensando"
                                              (Bryan, 16/12/2026)

   UMA LEITURA, E O RESTO É CONTA NA TELA. O banco entrega um pacote
   pronto (sql/reincidencias.sql, refeito pelo robô de execuções a
   cada rodada); filtro, período, ordem e a rua aberta saem dele, no
   src/reincidencias.js. Trocar de "tudo" para "6 meses" não pergunta
   nada ao banco.

   A LEITURA É FEITA AQUI, e não no reincidencias.js, de propósito: o
   `fetch` do topo deste arquivo dá a segunda chance quando o banco
   demora, e ele só vale dentro deste arquivo.

   O PACOTE DIZ DE QUANDO É, e a tela fica âmbar quando ele passa de
   dois dias: quem o refaz é o robô, e pacote velho com cara de novo é
   o defeito que este projeto mais repetiu. */
async function fetchReincidencias(tok){
  let res;
  try{ res=await fetch(SUPABASE_URL+"/rest/v1/rpc/reincidencias_dados",{headers:authHeaders(tok)}); }
  catch(e){ return {ok:false,motivo:"conexao"}; }
  if(!res.ok){
    const txt=await res.text().catch(()=>"");
    if(res.status===404||/PGRST202/.test(txt)) return {ok:false,motivo:"ausente"};
    if(res.status===401||/JWT|PGRST301/.test(txt)) return {ok:false,motivo:"sessao"};
    if(/57014|PGRST003/.test(txt)||res.status>=502) return {ok:false,motivo:"demora"};
    return {ok:false,motivo:"outro",detalhe:res.status+" "+txt.slice(0,160)};
  }
  const p=await res.json().catch(()=>null);
  if(p&&p.vazio) return {ok:false,motivo:"vazio"};
  if(!pacoteValido(p)) return {ok:false,motivo:"semAcesso"};
  return {ok:true,pac:prepararPacote(p,SETORES_VIZINHOS)};
}
const FRASE_REINC={
  conexao:"Não consegui falar com o banco. Confira a internet e tente de novo.",
  ausente:"A aba ainda não foi ligada no banco: falta rodar o sql/reincidencias.sql no SQL Editor do Supabase.",
  sessao:"A sessão venceu. Saia e entre de novo.",
  demora:"O banco demorou para responder. Tente de novo — não há nada quebrado.",
  vazio:"O banco ainda não montou o pacote das reincidências. Ele é feito ao rodar o sql/reincidencias.sql e refeito pelo robô de execuções.",
  semAcesso:"Esta conta não tem a caixinha Reincidências marcada (aba Admin).",
};

function ReincidenciasView({sess}){
  const nova=useCallback(()=>tokenFresco(sess),[sess]);
  const [est,setEst]=useState({carregando:true});
  const [grupo,setGrupo]=useState("T");          // T, A (água), E (esgoto)
  const [meses,setMeses]=useState(0);            // 0 = tudo
  const [atc,setAtc]=useState(null);
  const [busca,setBusca]=useState("");
  const [ord,setOrd]=useState({col:"pedidos",desc:true});
  const [mostrar,setMostrar]=useState(100);
  const [aberta,setAberta]=useState(null);       // a chave da rua aberta
  const [baixando,setBaixando]=useState(false);
  const [erroPlan,setErroPlan]=useState(null);

  const ler=useCallback(async()=>{
    setEst(e=>({...e,carregando:true}));
    const t=await nova();
    const r=await fetchReincidencias(t);
    setEst(r.ok?{pac:r.pac}:{falha:r});
  },[nova]);
  useEffect(()=>{ler();},[ler]);

  const pac=est.pac;
  const filtro=useMemo(()=>({grupo,atc,desde:pac&&meses?mesesAntes(pac.exec_ate||pac.ate,meses):0}),[grupo,atc,meses,pac]);
  const rank=useMemo(()=>pac?montarRanking(pac,filtro):null,[pac,filtro]);
  const lista=useMemo(()=>{
    if(!rank) return [];
    const q=norm(busca).trim();
    const l=q?rank.linhas.filter(r=>r.nome.includes(q)||norm(r.bairro).includes(q)):rank.linhas;
    return ordenarRanking(l,ord.col,ord.desc);
  },[rank,busca,ord]);
  useEffect(()=>{setMostrar(100);},[grupo,meses,atc,busca,ord]);

  if(est.carregando&&!pac) return <div data-reinc-carregando style={{padding:"40px 0",color:C.textDim,fontSize:13}}>Lendo as reincidências…</div>;
  if(est.falha) return <div data-reinc-falha={est.falha.motivo} style={{padding:"16px 18px",borderRadius:12,border:`1px solid ${A(C.amber,"55")}`,background:C.amberBg,color:C.amber,fontSize:13,lineHeight:1.55}}>
    {FRASE_REINC[est.falha.motivo]||("O banco respondeu com um erro que eu não conheço: "+(est.falha.detalhe||""))}
    {["conexao","demora","outro"].includes(est.falha.motivo)&&<button onClick={ler} style={{marginLeft:12,padding:"4px 12px",borderRadius:7,fontSize:12,fontWeight:700,cursor:"pointer",border:`1px solid ${A(C.amber,"66")}`,background:"transparent",color:C.amber}}>Tentar de novo</button>}
  </div>;

  const t=rank.totais;
  const geradoMs=Date.parse(pac.gerado_em||"")||0;
  const velho=geradoMs&&Date.now()-geradoMs>48*3600000;
  const rotuloFiltro=[grupo==="A"?"só água":grupo==="E"?"só esgoto":"água e esgoto",
    meses?`pedidos dos últimos ${meses} meses (desde ${diaReinc(filtro.desde)})`:"todo o período",
    atc?UNITS.find(u=>u.atc===atc)?.label:null,busca.trim()?`busca “${busca.trim()}”`:null].filter(Boolean).join(" · ");

  const baixar=async()=>{
    if(baixando||!lista.length) return;
    setBaixando(true); setErroPlan(null);
    try{
      const blob=await gerarPlanilhaReincidencias(pac,lista,filtro,rotuloFiltro);
      const a=document.createElement("a");
      a.href=URL.createObjectURL(blob); a.download=`reincidencias_${new Date().toISOString().slice(0,10)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
    }catch(e){ setErroPlan("Não consegui montar a planilha: "+(e?.message||e)); }
    setBaixando(false);
  };

  const chip=on=>({fontSize:12,fontWeight:on?700:600,cursor:"pointer",padding:"5px 11px",borderRadius:7,
    border:`1px solid ${on?A(C.accent,"77"):C.border}`,background:on?C.accentBg:"transparent",color:on?C.accent:C.text,whiteSpace:"nowrap"});
  const grupoDe=(rot,itens)=><div style={{display:"flex",alignItems:"center",gap:5,flexWrap:"wrap"}}>
    <span style={{fontSize:11,color:C.textDim,fontWeight:600,marginRight:2}}>{rot}</span>{itens}</div>;
  const cartao=(rotulo,n,cor,sub,attr)=><div {...{[attr]:n}} style={{flex:"1 1 150px",padding:"10px 14px",borderRadius:10,border:`1px solid ${C.border}`,background:C.card}}>
    <div style={{fontSize:11,color:C.textDim,fontWeight:600}}>{rotulo}</div>
    <div style={{...numStyle,fontSize:26,fontWeight:700,color:cor,lineHeight:1.2}}>{n.toLocaleString("pt-BR")}</div>
    <div style={{fontSize:10.5,color:C.textDim}}>{sub}</div></div>;
  const td={padding:"8px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,verticalAlign:"middle"};
  const tdn={...td,...numStyle,textAlign:"right",fontWeight:600};
  const COLS=[["pedidos","Pedidos","Toda OS de vazamento ou esgoto aberta na rua. O mesmo vazamento pode aparecer em mais de um pedido."],
    ["agua","Água",null],["esgoto","Esgoto",null],
    ["reparos","Reparos","As OS em que a equipe consertou alguma coisa."],
    ["rede","Na rede","Reparo ou desobstrução de REDE."],["ramal","No ramal","Troca, reparo ou supressão de RAMAL."],
    ["sem","Sem exec.","Pedido encerrado sem serviço: outro serviço, duplicidade, nada consta…"],
    ["repetiram","Imóveis que repetiram","Imóveis (PDE) com dois ou mais pedidos."],
    ["trecho",`Trecho com mais reparos`,`A faixa de ${JANELA_TRECHO} números de porta, na mesma rua, com mais reparos.`]];
  const th=(col,rot,dica)=><th key={col} data-ordenar={col} title={(dica?dica+" ":"")+"Clique para ordenar."}
    onClick={()=>setOrd(o=>o.col===col?{col,desc:!o.desc}:{col,desc:col!=="nome"})}
    style={{padding:"7px 10px",fontSize:11,fontWeight:700,color:ord.col===col?C.accent:C.textDim,textAlign:col==="nome"||col==="trecho"?"left":"right",
      borderBottom:`1px solid ${C.border}`,cursor:"pointer",whiteSpace:"nowrap",userSelect:"none",background:C.card}}>
    {rot}{ord.col===col?(ord.desc?" ▾":" ▴"):""}</th>;

  return <div data-reinc style={{display:"flex",flexDirection:"column",gap:12}}>
    <div style={{fontSize:12,color:C.textDim,lineHeight:1.55}}>
      Execuções de <b style={{color:C.textMuted}}>{diaReinc(pac.exec_de)}</b> a <b style={{color:C.textMuted}}>{diaReinc(pac.exec_ate)}</b>
      {" · "}<span data-reinc-gerado style={{color:velho?C.amber:C.textDim,fontWeight:velho?700:400}}>
        {velho?"⚠ ":""}atualizado em {geradoMs?new Date(geradoMs).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"}):"?"}
        {velho?" — o robô de execuções não refez a conta desde então":""}</span>
      {est.carregando&&<span> · relendo…</span>}
    </div>
    {pac.comSetor<0.9&&<div data-reinc-sem-setor style={{padding:"9px 13px",borderRadius:9,border:`1px solid ${A(C.amber,"55")}`,background:C.amberBg,color:C.amber,fontSize:12.5,lineHeight:1.5}}>
      ⚠ Ruas de mesmo nome em lugares diferentes estão <b>somadas</b>: o setor das OS ainda não foi carregado
      ({Math.round(pac.comSetor*100)}% das OS têm setor). Falta importar o arquivo dos setores na tabela <b>os_setor</b>.</div>}

    <div style={{display:"flex",gap:14,flexWrap:"wrap",alignItems:"center"}}>
      {grupoDe("Tipo",[["T","Água e esgoto"],["A","Só água"],["E","Só esgoto"]].map(([k,r])=>
        <button key={k} data-grupo={k} data-on={grupo===k?"1":"0"} onClick={()=>setGrupo(k)} style={chip(grupo===k)}>{r}</button>))}
      {grupoDe("Pedidos de",[[0,"Todo o período"],[12,"12 meses"],[6,"6 meses"],[3,"3 meses"]].map(([k,r])=>
        <button key={k} data-meses={k} data-on={meses===k?"1":"0"} onClick={()=>setMeses(k)} style={chip(meses===k)}>{r}</button>))}
      {grupoDe("Unidade",UNITS.map(u=>
        <button key={u.id} data-atc={u.atc??""} data-on={atc===u.atc?"1":"0"} onClick={()=>setAtc(u.atc)} style={chip(atc===u.atc)}>{u.atc?u.label:"Todas"}</button>))}
    </div>

    <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
      {cartao("Ruas com pedido",t.ruas,C.text,"vazamento de água ou esgoto","data-n-ruas")}
      {cartao("Pedidos",t.pedidos,C.accent,`${t.agua.toLocaleString("pt-BR")} de água · ${t.esgoto.toLocaleString("pt-BR")} de esgoto`,"data-n-pedidos")}
      {cartao("Reparos feitos",t.reparos,C.red,`${t.rede.toLocaleString("pt-BR")} na rede · ${t.ramal.toLocaleString("pt-BR")} no ramal`,"data-n-reparos")}
      {cartao("Sem execução",t.sem,C.textMuted,"outro serviço, duplicidade, nada consta…","data-n-sem")}
    </div>

    <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
      <input data-reinc-busca value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Procurar rua ou bairro…"
        style={{flex:"1 1 260px",maxWidth:380,padding:"8px 12px",borderRadius:8,border:`1px solid ${C.border}`,background:C.card,color:C.text,fontSize:13,fontFamily:FONTE_UI}}/>
      <span data-reinc-nlista style={{fontSize:12,color:C.textDim}}>{lista.length.toLocaleString("pt-BR")} rua(s) na lista · clique numa rua para abrir, e no título de uma coluna para ordenar</span>
      <button data-reinc-planilha onClick={baixar} disabled={baixando||!lista.length}
        title="Baixa a lista como está na tela — as ruas, nesta ordem, e todas as OS delas."
        style={{marginLeft:"auto",fontSize:12,fontWeight:700,cursor:baixando||!lista.length?"default":"pointer",opacity:lista.length?1:.45,padding:"7px 14px",borderRadius:8,border:`1px solid ${A(C.green,"66")}`,background:"transparent",color:C.green,whiteSpace:"nowrap"}}>
        {baixando?"montando…":`⤓ Planilha (${lista.length.toLocaleString("pt-BR")} ruas)`}</button>
    </div>
    {erroPlan&&<div style={{fontSize:12,color:C.red}}>{erroPlan}</div>}

    {lista.length===0
      ? <div data-reinc-vazio style={{fontSize:13,color:C.textDim,padding:"18px 0"}}>Nenhuma rua com pedido nesse filtro.</div>
      : <div style={{border:`1px solid ${C.border}`,borderRadius:12,overflow:"auto",background:C.card}}>
        <table style={{width:"100%",borderCollapse:"collapse"}}>
          <thead><tr>
            <th style={{padding:"7px 10px",fontSize:11,fontWeight:700,color:C.textDim,textAlign:"right",borderBottom:`1px solid ${C.border}`,width:34}}>#</th>
            {th("nome","Rua",null)}
            {COLS.map(c=>th(...c))}
          </tr></thead>
          <tbody>
            {lista.slice(0,mostrar).map((r,i)=><tr key={r.chave} data-rua={r.nome} data-chave={r.chave} onClick={()=>setAberta(r.chave)}
              style={{cursor:"pointer",background:i%2?C.cardAlt:"transparent"}}
              onMouseEnter={e=>(e.currentTarget.style.background=C.rowHover)} onMouseLeave={e=>(e.currentTarget.style.background=i%2?C.cardAlt:"transparent")}>
              <td style={{...tdn,color:C.textDim,fontWeight:400}}>{i+1}</td>
              <td style={td}>
                <div style={{fontWeight:700,fontSize:13}}>{r.nome}</div>
                <div style={{fontSize:11,color:C.textDim,marginTop:1}}>
                  {r.bairro}{r.nBairros>1?` +${r.nBairros-1}`:""} · {r.mun}
                  {r.setores.length>0&&<span> · setor {r.setores.join(", ")}</span>}
                  {r.semSetor&&<span style={{color:C.amber}}> · sem setor</span>}
                  {r.homonimas>1&&<span data-homonima title="Existe mais de uma rua com este nome, em setores que não se encostam. Cada uma tem a sua linha." style={{color:C.amber}}> · {r.homonimas} ruas com este nome</span>}
                </div>
              </td>
              <td data-c="pedidos" style={{...tdn,color:C.accent,fontSize:14}}>{r.pedidos}</td>
              <td style={{...tdn,color:C.textMuted,fontWeight:400}}>{r.agua||"·"}</td>
              <td style={{...tdn,color:C.textMuted,fontWeight:400}}>{r.esgoto||"·"}</td>
              <td data-c="reparos" style={{...tdn,color:C.red,fontSize:14}}>{r.reparos||"·"}</td>
              <td data-c="rede" style={tdn}>{r.rede||"·"}</td>
              <td data-c="ramal" style={tdn}>{r.ramal||"·"}</td>
              <td style={{...tdn,color:C.textDim,fontWeight:400}}>{r.sem||"·"}</td>
              <td style={tdn} title={`${r.repetiram} de ${r.imoveis} imóveis pediram duas vezes ou mais`}>{r.repetiram||"·"}<span style={{color:C.textDim,fontWeight:400}}> / {r.imoveis}</span></td>
              <td data-c="trecho" style={{...td,whiteSpace:"nowrap"}}>{r.trecho
                ? <span><b style={{...numStyle,color:C.red}}>{r.trecho.n}</b> <span style={{color:C.textMuted}}>· nº {r.trecho.de} a {r.trecho.ate}</span></span>
                : <span style={{color:C.textDim}}>·</span>}</td>
            </tr>)}
          </tbody>
        </table>
        {lista.length>mostrar&&<button data-reinc-mais onClick={()=>setMostrar(m=>m+200)}
          style={{width:"100%",padding:"10px",fontSize:12,fontWeight:700,cursor:"pointer",border:"none",borderTop:`1px solid ${C.border}`,background:"transparent",color:C.accent}}>
          Mostrar mais 200 (estão aparecendo {mostrar} de {lista.length.toLocaleString("pt-BR")})</button>}
      </div>}

    {aberta&&<ReincidenciaRua pac={pac} chave={aberta} filtro={filtro} rotulo={rotuloFiltro} linha={rank.linhas.find(r=>r.chave===aberta)} onClose={()=>setAberta(null)}/>}
  </div>;
}

/* A RUA ABERTA. Tudo sai do mesmo pacote e do mesmo filtro da lista —
   os números de cima são os da linha clicada. */
function ReincidenciaRua({pac,chave,filtro,rotulo,linha,onClose}){
  const d=useMemo(()=>detalheDaRua(pac,chave,filtro),[pac,chave,filtro]);
  useEffect(()=>{
    const f=e=>{ if(e.key==="Escape") onClose(); };
    window.addEventListener("keydown",f); return ()=>window.removeEventListener("keydown",f);
  },[onClose]);
  if(!d||!linha) return null;
  const maxMes=Math.max(1,...d.meses.map(m=>m.agua+m.esgoto));
  const maxFx=Math.max(1,...d.faixas.map(f=>f.pedidos));
  const COR_DSF=[C.red,C.amber,C.textMuted,C.border];
  const td={padding:"6px 10px",borderBottom:`1px solid ${C.border}`,fontSize:12};
  const th={padding:"6px 10px",fontSize:11,fontWeight:600,color:C.textDim,textAlign:"left",borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,background:C.card};
  const tit=t=><div style={{fontSize:12,fontWeight:700,color:C.textMuted,margin:"18px 0 8px",letterSpacing:".02em"}}>{t}</div>;
  const leg=(cor,t)=><span style={{display:"inline-flex",alignItems:"center",gap:5,marginRight:12}}><span style={{width:10,height:10,borderRadius:2,background:cor,display:"inline-block",border:`1px solid ${C.border}`}}/>{t}</span>;
  const num=(rot,n,cor,sub)=><div style={{flex:"1 1 120px",padding:"9px 13px",borderRadius:10,border:`1px solid ${C.border}`,background:C.cardAlt}}>
    <div style={{fontSize:11,color:C.textDim,fontWeight:600}}>{rot}</div>
    <div style={{...numStyle,fontSize:22,fontWeight:700,color:cor,lineHeight:1.2}}>{n}</div>
    {sub&&<div style={{fontSize:10.5,color:C.textDim}}>{sub}</div>}</div>;

  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",zIndex:1000,display:"flex",alignItems:"center",justifyContent:"center",padding:16,backdropFilter:"blur(4px)"}}>
    <div data-reinc-rua={linha.nome} onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:16,border:`1px solid ${C.border}`,width:"100%",maxWidth:1120,maxHeight:"92vh",display:"flex",flexDirection:"column",overflow:"hidden",animation:"modalIn 0.2s ease",fontFamily:FONTE_UI,color:C.text}}>
      <div style={{padding:"14px 20px",borderBottom:`1px solid ${C.border}`,display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12,flexShrink:0}}>
        <div>
          <div style={{fontSize:17,fontWeight:700}}>{linha.nome}</div>
          <div style={{fontSize:12,color:C.textDim,marginTop:2}}>
            {linha.mun} · {d.bairros.map(b=>b.nome).slice(0,4).join(", ")}{d.bairros.length>4?` +${d.bairros.length-4}`:""}
            {linha.setores.length>0&&` · setor ${linha.setores.join(", ")}`} · {rotulo}</div>
        </div>
        <button data-reinc-fechar onClick={onClose} style={{padding:"6px 14px",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",background:"transparent",color:C.textMuted,border:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>✕ Fechar</button>
      </div>

      <div style={{overflowY:"auto",padding:"14px 20px 20px"}}>
        <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          {num("Pedidos",linha.pedidos,C.accent,`${linha.agua} água · ${linha.esgoto} esgoto`)}
          {num("Reparos feitos",linha.reparos,C.red,`${linha.rede} na rede · ${linha.ramal} no ramal`)}
          {num("Sem execução",linha.sem,C.textMuted,null)}
          {num("Imóveis que repetiram",linha.repetiram,C.amber,`de ${linha.imoveis} imóveis`)}
          {num("Trecho com mais reparos",d.trecho?d.trecho.n:"—",C.red,d.trecho?`nº ${d.trecho.de} a ${d.trecho.ate}`:"menos de 2 reparos com número")}
        </div>
        {linha.homonimas>1&&<div style={{fontSize:11.5,color:C.amber,marginTop:8}}>Existem {linha.homonimas} ruas com este nome em {linha.mun}, em setores que não se encostam. Esta é a {linha.semSetor?"parte sem setor informado":"do setor "+linha.setores.join(", ")}.</div>}

        {tit("MÊS A MÊS — quando pediram")}
        <div data-reinc-meses style={{display:"flex",alignItems:"flex-end",gap:3,height:120,padding:"0 2px"}}>
          {d.meses.map(m=>{const tot=m.agua+m.esgoto;
            return <div key={m.mes} data-mes={m.mes} data-n={tot} title={`${mesReinc(m.mes)}: ${tot} pedido(s) — ${m.agua} de água, ${m.esgoto} de esgoto; ${m.reparos} com reparo`}
              style={{flex:"1 1 0",minWidth:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"flex-end",height:"100%"}}>
              <div style={{...numStyle,fontSize:10,color:tot?C.textMuted:"transparent",marginBottom:2}}>{tot||0}</div>
              <div style={{width:"100%",maxWidth:38,display:"flex",flexDirection:"column",borderRadius:"3px 3px 0 0",overflow:"hidden"}}>
                <div style={{height:Math.round(86*m.esgoto/maxMes),background:C.amber}}/>
                <div style={{height:Math.round(86*m.agua/maxMes),background:C.accent}}/>
              </div>
              <div style={{width:"100%",maxWidth:38,height:1,background:C.border}}/>
            </div>;})}
        </div>
        <div style={{display:"flex",gap:3,padding:"3px 2px 0"}}>
          {d.meses.map(m=><div key={m.mes} style={{...numStyle,flex:"1 1 0",minWidth:0,textAlign:"center",fontSize:9.5,color:C.textDim,overflow:"hidden"}}>{String(m.mes).slice(4)}/{String(m.mes).slice(2,4)}</div>)}
        </div>
        <div style={{fontSize:11,color:C.textDim,marginTop:6}}>{leg(C.accent,"água")}{leg(C.amber,"esgoto")}
          {d.antesDoPeriodo>0&&<span>· {d.antesDoPeriodo} pedido(s) são de antes de {mesReinc(d.meses[0].mes)} e não aparecem no gráfico</span>}</div>

        {tit("POR NUMERAÇÃO — onde na rua")}
        <div data-reinc-faixas style={{display:"flex",flexDirection:"column",gap:3}}>
          {d.faixas.map(f=>{const noTrecho=d.trecho&&f.ate>=d.trecho.de&&f.de<=d.trecho.ate;
            return <div key={f.de} data-faixa={f.de} data-n={f.pedidos} style={{display:"flex",alignItems:"center",gap:8,fontSize:11.5}}>
              <div style={{...numStyle,width:104,textAlign:"right",color:noTrecho?C.red:C.textMuted,fontWeight:noTrecho?700:400}}>nº {f.de} a {f.ate}</div>
              <div style={{flex:1,display:"flex",height:14,borderRadius:3,overflow:"hidden",background:"transparent"}}>
                {[f.rede,f.ramal,f.outro,f.sem].map((n,k)=>n>0&&<div key={k} title={`${n} — ${DESFECHOS_REINC[k].toLowerCase()}`} style={{width:`${100*n/maxFx}%`,background:COR_DSF[k]}}/>)}
              </div>
              <div style={{...numStyle,width:150,color:C.textMuted,whiteSpace:"nowrap"}}><b style={{color:C.text}}>{f.pedidos}</b> pedidos · <b style={{color:C.red}}>{f.rede+f.ramal+f.outro}</b> reparos</div>
            </div>;})}
        </div>
        <div style={{fontSize:11,color:C.textDim,marginTop:6}}>{leg(C.red,"reparo na rede")}{leg(C.amber,"reparo no ramal")}{leg(C.border,"sem execução")}
          {d.trecho&&<span>· em vermelho, as faixas do trecho com mais reparos</span>}
          {d.semNumero>0&&<span> · {d.semNumero} pedido(s) sem número de porta</span>}</div>

        {d.repetiram.length>0&&<>
          {tit(`IMÓVEIS QUE REPETIRAM — ${d.repetiram.length}`)}
          <div style={{border:`1px solid ${C.border}`,borderRadius:10,overflow:"auto",maxHeight:220}}>
            <table data-reinc-repetiram style={{width:"100%",borderCollapse:"collapse"}}>
              <thead><tr><th style={th}>Nº</th><th style={th}>PDE</th><th style={{...th,textAlign:"right"}}>Pedidos</th><th style={{...th,textAlign:"right"}}>Reparos</th><th style={th}>Último pedido</th></tr></thead>
              <tbody>{d.repetiram.map(p=><tr key={p.pde}>
                <td style={{...td,...numStyle,fontWeight:700}}>{p.numero??"s/n"}</td><td style={{...td,...numStyle,color:C.textMuted}}>{p.pde}</td>
                <td style={{...td,...numStyle,textAlign:"right",color:C.accent,fontWeight:700}}>{p.pedidos}</td>
                <td style={{...td,...numStyle,textAlign:"right",color:C.red,fontWeight:700}}>{p.reparos||"·"}</td>
                <td style={{...td,...numStyle}}>{diaReinc(p.ultimo)}</td></tr>)}</tbody>
            </table>
          </div></>}

        {tit(`AS OS — ${d.lista.length}, pelo número da porta`)}
        <div style={{border:`1px solid ${C.border}`,borderRadius:10,overflow:"auto",maxHeight:360}}>
          <table data-reinc-os style={{width:"100%",borderCollapse:"collapse"}}>
            <thead><tr><th style={th}>Nº</th><th style={th}>Pedido em</th><th style={th}>Tipo</th><th style={th}>Serviço pedido</th><th style={th}>O que foi feito</th><th style={th}>Bairro</th><th style={th}>OS</th></tr></thead>
            <tbody>{d.lista.map(o=><tr key={o.os} data-os={o.os}>
              <td style={{...td,...numStyle,fontWeight:700}}>{o.numero??"s/n"}</td>
              <td style={{...td,...numStyle}}>{diaReinc(o.dia)}</td>
              <td style={{...td,color:o.grupo===0?C.accent:C.amber,fontWeight:600}}>{GRUPOS_REINC[o.grupo]}</td>
              <td style={td}>{o.tss}</td>
              <td style={{...td,color:o.desfecho===3?C.textDim:C.text,fontWeight:o.desfecho===0?700:400}}>
                {o.desfecho===0&&<span style={{color:C.red}}>● </span>}{o.desfecho===1&&<span style={{color:C.amber}}>● </span>}{o.res}</td>
              <td style={{...td,color:C.textDim}}>{o.bairro}</td>
              <td style={{...td,...numStyle,color:C.textMuted,userSelect:"all"}}>{o.os}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  </div>;
}

function CadastroView({sess,rawRows}){
  const [ruas,setRuas]=useState(null);
  const [rua,setRua]=useState("");
  const [numero,setNumero]=useState("");
  const [rgi,setRgi]=useState("");
  const [sug,setSug]=useState([]);
  const [res,setRes]=useState(null);
  const [busy,setBusy]=useState(false);
  const [erro,setErro]=useState("");

  // A lista de ruas vem inteira uma vez (~5,7 mil) e fica em memória:
  // é ela que resolve a grafia. Você escolhe o nome que existe no
  // cadastro em vez de adivinhar como a Sabesp escreveu.
  useEffect(()=>{let vivo=true;
    (async()=>{try{const r=await fetchRuasCadastro(sess);if(vivo)setRuas(r);}
      catch(e){if(vivo)setErro(String(e.message||e));}})();
    return()=>{vivo=false;};
  },[sess.access_token]);

  useEffect(()=>{
    if(!ruas||rua.trim().length<3){setSug([]);return;}
    const k=chaveRua(rua);
    if(!k){setSug([]);return;}
    const comeca=[],contem=[];
    for(const r of ruas){
      // procura pelos DOIS nomes: o do cadastro da Sabesp e o que a
      // gente usa. Quem digita "ECOTURISTICA" não tem como saber que
      // na Sabesp aquilo se chama outra coisa.
      const chaves=[r.rua_busca||"",r.rua_geocall_busca||""].filter(Boolean);
      if(chaves.some(c=>c===k)){comeca.unshift(r);continue;}
      if(chaves.some(c=>c.startsWith(k))) comeca.push(r);
      else if(chaves.some(c=>c.includes(k))) contem.push(r);
      if(comeca.length>=8) break;
    }
    setSug([...comeca,...contem].slice(0,8));
  },[rua,ruas]);

  /* O RGI MANDA, quando está preenchido. É o caminho mais curto e o
     que não erra, então não faz sentido exigir que ele apague a rua
     antes. A exceção é o clique na lista de sugestões, que passa o
     nome da rua: ali a pessoa escolheu o endereço de propósito. */
  const buscarPorRgi=async()=>{
    const so=String(rgi).replace(/\D/g,"");
    if(!so){setErro("Digite o RGI.");return;}
    setBusy(true);setErro("");setRes(null);setSug([]);
    try{
      const alvo=await fetchLigacaoPorRgi(sess,so);
      if(!alvo){
        setErro(`Não achei o RGI ${so} no cadastro. Confira os dígitos — `
          +`o zero da frente não faz diferença aqui, procuro com e sem ele.`);
        setBusy(false);return;
      }
      const perto=await fetchLigacoesPerto(sess,alvo.x,alvo.y,45);
      setRes({alvo,rua:alvo.rua||"(rua sem nome no cadastro)",pedido:alvo.imovel,
        viaCarteira:null,viaRgi:alvo.rgi,...arrumarVizinhos(alvo,perto)});
    }catch(e){setErro(String(e.message||e));}
    setBusy(false);
  };

  const buscar=async(nomeRua)=>{
    if(nomeRua==null&&String(rgi).replace(/\D/g,"")) return buscarPorRgi();
    const alvoRua=nomeRua??rua;
    const n=parseInt(String(numero).replace(/\D/g,""),10);
    if(!alvoRua||!Number.isFinite(n)){setErro("Preencha a rua e o número.");return;}
    setBusy(true);setErro("");setRes(null);setSug([]);
    try{
      let lista=await fetchEnderecoCadastro(sess,chaveRua(alvoRua),n);
      let viaCarteira=null;
      /* O cadastro da Sabesp não conhece todos os nomes que a gente
         usa. Quando o nome não acha nada, a carteira resolve: as OS
         dessa rua têm os números das portas, e são eles que apontam o
         trecho certo. */
      if(!lista.length&&rawRows?.length){
        const k=chaveRua(alvoRua);
        const nums=[...new Set(rawRows
          .filter(r=>chaveRua(r["Endereço"])===k)
          .map(r=>parseInt(String(r["Número"]||"").replace(/\D/g,""),10))
          .filter(v=>Number.isFinite(v)&&v>0))];
        if(nums.length>=2){
          const achado=await acharCodlogPorNumeros(sess,[n,...nums]);
          if(achado){
            lista=await fetchPorCodlog(sess,achado.codlog,n);
            viaCarteira=achado;
          }
        }
      }
      if(!lista.length){
        setErro(`Não achei nada perto do ${n} nessa rua. Confira o nome na lista que aparece ao digitar — `
          +`o cadastro da Sabesp às vezes usa outro nome, e a lista mostra os dois.`);
        setBusy(false);return;
      }
      // o mais perto do número pedido; empate fica com a primeira
      let alvo=lista[0];
      for(const l of lista) if(Math.abs((l.imovel??1e9)-n)<Math.abs((alvo.imovel??1e9)-n)) alvo=l;
      const perto=await fetchLigacoesPerto(sess,alvo.x,alvo.y,45);
      setRes({alvo,rua:alvoRua,pedido:n,viaCarteira,...arrumarVizinhos(alvo,perto)});
    }catch(e){setErro(String(e.message||e));}
    setBusy(false);
  };

  const inp={flex:"1 1 240px",minWidth:0,padding:"9px 13px",borderRadius:9,fontSize:13,
    border:`1px solid ${C.border}`,background:C.bg,color:C.text,outline:"none",fontFamily:FONTE_UI};

  const esq=res?.esq?.[0], dir=res?.dir?.[0], frente=res?.frente?.[0];
  const noMesmoNumero=(l)=>res?res.todas.filter(o=>o.imovel===l.imovel&&o.rgi!==l.rgi).length:0;

  return <div style={{animation:"fadeIn 0.35s ease"}}>

    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap",
      padding:"10px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
        <span style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:"rgba(139,92,246,0.1)",
          color:"#8b5cf6",border:"1px solid rgba(139,92,246,0.25)",fontWeight:700}}>🔒 restrito</span>
        <span style={{fontSize:12,color:C.textDim}}>{sess.perfil?.nome||sess.perfil?.email}</span>
      </div>
      {ruas&&<span style={{fontSize:11,color:C.textDim}}>{ruas.length.toLocaleString("pt-BR")} ruas no cadastro</span>}
    </div>

    <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,padding:"14px 16px",marginBottom:14,position:"relative"}}>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
        <input style={inp} value={rua} placeholder="rua — comece a digitar e escolha da lista"
          onChange={e=>setRua(e.target.value)} onKeyDown={e=>e.key==="Enter"&&buscar()}/>
        <input style={{...inp,flex:"0 0 92px"}} value={numero} placeholder="nº" inputMode="numeric"
          onChange={e=>setNumero(e.target.value)} onKeyDown={e=>e.key==="Enter"&&buscar()}/>
        <input style={{...inp,flex:"0 0 150px",
            borderColor:rgi.trim()?"rgba(59,130,246,0.45)":C.border}}
          value={rgi} placeholder="RGI" inputMode="numeric"
          onChange={e=>setRgi(e.target.value)} onKeyDown={e=>e.key==="Enter"&&buscarPorRgi()}/>
        <button onClick={()=>buscar()} disabled={busy||(!ruas&&!rgi.trim())}
          style={{padding:"9px 20px",borderRadius:9,fontSize:12.5,fontWeight:700,cursor:busy?"wait":"pointer",
            border:"1px solid rgba(59,130,246,0.4)",background:C.accentBg,color:C.accent,
            opacity:(ruas||rgi.trim())?1:0.5}}>
          {busy?"Procurando…":"Buscar"}
        </button>
      </div>
      <div style={{fontSize:11,color:rgi.trim()?C.accent:C.textDim,marginTop:8}}>
        {rgi.trim()
          ? "Com o RGI preenchido, a busca vai direto no imóvel e ignora a rua e o número."
          : "Tem o RGI do imóvel? Digite só ele — não depende do nome da rua."}
      </div>
      {!ruas&&!erro&&!rgi.trim()&&<div style={{fontSize:11,color:C.textDim,marginTop:4}}>carregando a lista de ruas…</div>}
      {sug.length>0&&<div style={{position:"absolute",left:16,right:16,top:"100%",marginTop:-6,zIndex:50,
        background:C.card,border:`1px solid ${C.border}`,borderRadius:10,overflow:"hidden",
        boxShadow:"0 18px 40px rgba(2,6,16,0.6)"}}>
        {sug.map(s=>
          <div key={s.rua} onClick={()=>{const n=s.rua_geocall||s.rua;setRua(n);setSug([]);buscar(n);}}
            style={{padding:"9px 13px",cursor:"pointer",borderBottom:`1px solid ${C.border}`,
              display:"flex",justifyContent:"space-between",gap:10,alignItems:"baseline"}}
            onMouseEnter={e=>e.currentTarget.style.background=C.rowHover}
            onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
            <span style={{fontSize:12.5,color:C.text,minWidth:0}}>
              {s.rua_geocall||s.rua}
              {s.rua_geocall&&<span style={{fontSize:10.5,color:C.textDim,marginLeft:7}}>no cadastro: {s.rua}</span>}
            </span>
            <span style={{fontSize:10.5,color:C.textDim,whiteSpace:"nowrap"}}>
              nº {s.menor_numero}–{s.maior_numero} · {s.ligacoes} lig.
            </span>
          </div>)}
      </div>}
    </div>

    {erro&&<div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,
      padding:"12px 16px",marginBottom:14,fontSize:12.5,color:C.red,lineHeight:1.5}}>
      {erro}
      {erro.includes("401")||erro.includes("permission")?
        <div style={{color:C.textMuted,marginTop:6}}>Falta rodar <code>sql/ligacao.sql</code> ou marcar <code>pode_cadastro = true</code> no seu perfil.</div>:null}
    </div>}

    {res&&<>
      <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden",marginBottom:14}}>
        <div style={{padding:"11px 16px",borderBottom:`1px solid ${C.border}`,display:"flex",
          justifyContent:"space-between",gap:10,flexWrap:"wrap",alignItems:"baseline"}}>
          <span style={{fontSize:13,fontWeight:700}}>
            {res.rua}
            {/* ENTROU PELO RGI: o endereço é a RESPOSTA, não a pergunta.
                É para isso que ele serve — "qual das RUA DOIS é essa"
                se responde aqui, com o número e o setor ao lado. */}
            {res.viaRgi&&<>
              <span style={{color:C.accent}}>, nº {res.alvo.imovel??"—"}</span>
              {res.alvo.setor!=null&&<span style={{fontSize:11,fontWeight:400,color:C.textDim,marginLeft:8}}>
                setor {res.alvo.setor}
              </span>}
            </>}
            {res.alvo.rua&&chaveRua(res.alvo.rua)!==chaveRua(res.rua)&&
              <span style={{fontSize:11,fontWeight:400,color:C.amber,marginLeft:8}}>
                no cadastro da Sabesp: {res.alvo.rua}
              </span>}
          </span>
          <span style={{fontSize:11,color:C.textDim}}>
            {res.viaRgi?`achado pelo RGI ${res.viaRgi} · `:""}
            {res.alvo.imovel!==res.pedido?`o ${res.pedido} não existe no cadastro — mostrando o ${res.alvo.imovel}, o mais próximo · `:""}
            {res.todas.length} ligações num raio de 45 m
          </span>
        </div>

        <div style={{padding:"18px 16px 6px"}}>
          {frente&&<div style={{display:"flex",gap:14,justifyContent:"center",flexWrap:"wrap"}}>
            <FichaLigacao l={frente} rotulo="Em frente" dist={`${frente.dist.toFixed(1)} m · do outro lado da rua`}
              extra={{mais:noMesmoNumero(frente)}}/>
          </div>}

          <div style={{position:"relative",height:56,margin:"14px 0",borderRadius:4,
            background:`repeating-linear-gradient(90deg,#151c2b 0 44px,#172032 44px 46px)`,
            borderTop:`3px solid #1b2437`,borderBottom:`3px solid #1b2437`}}>
            <div style={{position:"absolute",left:0,right:0,top:"50%",height:2,transform:"translateY(-50%)",
              background:"repeating-linear-gradient(90deg,rgba(245,158,11,0.55) 0 26px,transparent 26px 50px)"}}/>
            <div style={{position:"absolute",left:"50%",top:"50%",transform:"translate(-50%,-50%)",
              background:C.card,border:`1px solid ${C.border}`,borderRadius:6,padding:"3px 11px",
              fontSize:10.5,letterSpacing:"0.09em",fontWeight:700,color:C.textMuted,whiteSpace:"nowrap",
              maxWidth:"92%",overflow:"hidden",textOverflow:"ellipsis"}}>
              {res.alvo.rua||res.rua}
            </div>
          </div>

          <div style={{display:"flex",gap:14,justifyContent:"center",alignItems:"flex-start",flexWrap:"wrap"}}>
            {esq&&<FichaLigacao l={esq} rotulo="Vizinho ◀" dist={`${esq.dist.toFixed(1)} m à esquerda`}
              extra={{mais:noMesmoNumero(esq)}}/>}
            <FichaLigacao l={res.alvo} rotulo="◆ Endereço procurado" destaque
              dist={`${res.alvo.categoria||"—"}${res.alvo.status?` · status ${res.alvo.status}`:""}`}
              extra={{mais:res.mesmoNumero.length}}/>
            {dir&&<FichaLigacao l={dir} rotulo="▶ Vizinho" dist={`${dir.dist.toFixed(1)} m à direita`}
              extra={{mais:noMesmoNumero(dir),espelhada:true}}/>}
          </div>

          {!esq&&!dir&&!frente&&<div style={{textAlign:"center",padding:"20px 0",fontSize:12.5,color:C.textDim}}>
            Nenhuma outra ligação a até 45 m. Imóvel isolado, ou ponta de rua.
          </div>}
        </div>
      </div>

      <div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,overflow:"hidden"}}>
        <div style={{padding:"10px 16px",borderBottom:`1px solid ${C.border}`,fontSize:12,fontWeight:800}}>
          Todas as ligações a até 45 m ({res.todas.length})
        </div>
        <div style={{overflowX:"auto",maxHeight:420,overflowY:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:11.5}}>
            <thead><tr>{["Nº","Compl.","RGI","Fornecimento","Hidrômetro","Categoria","St","Distância","Posição"].map(h=>
              <th key={h} style={{position:"sticky",top:0,background:C.headerBg,textAlign:"left",fontSize:10,
                letterSpacing:"0.08em",textTransform:"uppercase",color:C.textDim,fontWeight:700,
                padding:"8px 10px",whiteSpace:"nowrap",borderBottom:`1px solid ${C.border}`}}>{h}</th>)}</tr></thead>
            <tbody>
              {[{...res.alvo,dist:0,ao:0,tr:0,_alvo:true},...res.todas].map((l,i)=>{
                const pos=l._alvo?"procurado":Math.abs(l.tr)>LARGURA_CALCADA?"em frente":l.ao<0?"esquerda":"direita";
                return <tr key={l.rgi} style={{background:i%2?"rgba(15,23,42,0.35)":"transparent"}}>
                  <td style={{padding:"6px 10px",fontWeight:700,color:l._alvo?C.accent:C.text,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.imovel??"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.complemento||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textMuted,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.rgi}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.numero_sab}</td>
                  <td style={{padding:"6px 10px",color:C.textMuted,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.num_hidro||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.categoria||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l.status||"—"}</td>
                  <td style={{padding:"6px 10px",color:C.textDim,borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>{l._alvo?"—":l.dist.toFixed(1)+" m"}</td>
                  <td style={{padding:"6px 10px",borderBottom:`1px solid ${C.border}`,whiteSpace:"nowrap"}}>
                    <span style={{fontSize:10,fontWeight:700,padding:"1px 7px",borderRadius:5,
                      ...(l._alvo?{background:C.accentBg,color:C.accent,border:"1px solid rgba(59,130,246,0.25)"}
                                :{color:C.textDim})}}>{pos}</span>
                  </td>
                </tr>;})}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{marginTop:12,fontSize:11,color:C.textDim,lineHeight:1.6}}>
        Lado e frente são calculados pela posição do cavalete, não pelo número da porta — o número pula,
        repete e às vezes não existe. O nome da rua foi deduzido da posição de cada ligação e pode errar;
        a vizinhança, não, porque ela não depende do nome.
      </div>
    </>}

    {!res&&!erro&&ruas&&<div style={{background:C.card,borderRadius:12,border:`1px solid ${C.border}`,
      padding:"44px 24px",textAlign:"center",color:C.textDim,fontSize:13,lineHeight:1.7}}>
      Digite a rua e o número.<br/>
      <span style={{fontSize:12}}>Sai o RGI, o fornecimento e o hidrômetro do imóvel e dos vizinhos dos lados e da frente.</span>
    </div>}
  </div>;
}

/* ── Etiquetas: o que foi fechado em cada uma ──────────────
   A pergunta que isso responde é "das que eu marquei, quantas
   morreram?" — e ela não se responde com uma soma só. Uma ouvidoria
   encerrada por imóvel fechado saiu da carteira mas não resolveu
   nada para o cliente, e é ela que volta como reclamação. Por isso a
   tabela separa o que foi EXECUTADO do que apenas SAIU.

   A data que manda é a do desfecho, não a da etiqueta: o período
   pergunta "o que fechou nesta semana", não "o que foi etiquetado".
   Serviço ainda sem baixa aparece à parte, porque não tem data — e
   é justamente a fila que alguém precisa cobrar.

   Fonte: os_nota (etiquetas) cruzada com os_desfecho (sql/desfecho.sql),
   pelo par (OS, TSS), que é a unidade de trabalho do sistema inteiro.
   ───────────────────────────────────────────────────────── */
/* ── O que aconteceu com UMA OS ───────────────────────────
   As três buscas abaixo são por NÚMERO DE OS, não por janela de
   datas, e isso é a correção de fundo da aba Etiquetas.

   Antes, desfecho e execução eram buscados dentro do período
   escolhido na tela. Quem olhava 30 dias só enxergava baixa
   daqueles 30 dias — e a OS que saiu da carteira em outra data
   caía num balde chamado "baixa fora do período", que na prática
   queria dizer três coisas diferentes ao mesmo tempo: fechou antes,
   fechou depois, ou ninguém sabe. São coisas distintas e ele
   precisa distinguir.

   Agora a pergunta é outra: dado este punhado de OS etiquetadas
   (dezenas, não milhares), o que se sabe sobre cada uma em TODO o
   histórico? Aí a janela volta a ser só um filtro de exibição, por
   data de saída da carteira, e não um limite do que se pode saber.

   Como são poucas OS, filtrar por in.(...) é barato — bem mais
   barato que baixar os 13 mil registros de execução do mês. */
const emLotes=async(numeros,fn,tam=120)=>{
  const out=[];
  for(let i=0;i<numeros.length;i+=tam){
    const parte=await fn(numeros.slice(i,i+tam));
    if(parte) out.push(...parte);
  }
  return out;
};
const listaIn=ns=>"("+ns.map(n=>`"${String(n).replace(/"/g,"")}"`).join(",")+")";

async function fetchDesfechosDeOS(numeros){
  if(!numeros.length) return [];
  return emLotes(numeros,async ns=>{
    // Uma linha por OS × serviço × dia: passa de mil sem avisar.
    return lerAteOFim(SUPABASE_URL+`/rest/v1/os_desfecho?select=*&numero_os=in.${listaIn(ns)}`+
      `&order=numero_os.asc,tss.asc,dia.asc`);
  });
}
/* LÊ ATÉ O FIM, de mil em mil. O `in.(...)` com 120 OS parece pequeno,
   mas o que volta não é uma linha por OS: é uma por OS × dia. O
   PostgREST corta em 1.000 devolvendo 200, e o pedaço que sobra vem em
   ordem arbitrária — a regra do CLAUDE.md, que estas duas leituras não
   seguiam. A ordenação termina na chave da tabela, para as páginas não
   repetirem nem pularem linha. Falha continua voltando [], como era. */
async function lerAteOFim(url,cab=HEADERS){
  const out=[];const ps=1000;
  for(let from=0;;from+=ps){
    const r=await fetch(url,{headers:{...cab,"Range":from+"-"+(from+ps-1)}});
    if(!r.ok&&r.status!==206) return [];
    const d=await r.json();
    if(!d?.length) break;
    out.push(...d);
    if(d.length<ps) break;
  }
  return out;
}
async function fetchExecucaoDeOS(numeros){
  if(!numeros.length) return [];
  return emLotes(numeros,ns=>lerAteOFim(SUPABASE_URL+
    `/rest/v1/execucao?select=numero_os,tss,dia,equipe&numero_os=in.${listaIn(ns)}`+
    `&order=numero_os.asc,tss.asc,dia.asc`));
}
// O DIA EM QUE A OS SAIU DA CARTEIRA.
// O pendente_diario_os é uma foto por dia de tudo que estava no
// pendente. O último dia em que a OS aparece é o último dia em que
// ela ainda estava lá: no dia seguinte, saiu. Isso é FATO, vem do
// próprio pendente e não depende do EM RUA ter sido importado.
// Testado nas 22 etiquetadas que o painel não sabia explicar: as 22
// têm data de saída. Ou seja, "não sei o que houve" nunca precisa
// significar "não sei nem quando".
/* ⚠ ESTA LEITURA ERA CORTADA, e o corte mudava a resposta. Ela traz
   uma linha por OS × dia de foto, e "o dia em que saiu" é o MAIOR dia
   que voltar. OS etiquetada é justamente a que fica muito tempo na
   carteira: 120 OS com nove dias cada já passam de mil linhas. Com a
   resposta cortada num pedaço arbitrário, o maior dia do pedaço é
   anterior ao verdadeiro — e a aba afirmava que a OS tinha saído da
   carteira num dia em que ela ainda estava lá. Achado lendo o código
   em 08/12/2026; a conferência no banco está no ONDE_PARAMOS. */
async function fetchSaidaDeOS(numeros){
  if(!numeros.length) return [];
  return emLotes(numeros,ns=>lerAteOFim(SUPABASE_URL+
    `/rest/v1/pendente_diario_os?select=numero_os,tss,dia&numero_os=in.${listaIn(ns)}`+
    `&order=dia.desc,numero_os.asc,tss.asc`));
}
// Classificação à mão, para o que saiu da carteira sem deixar
// registro. Grava com origem='manual', e o classificar_dia tem um
// "WHERE os_desfecho.origem='auto'" no ON CONFLICT justamente para
// nunca pisar nela: o robô pode rodar à vontade depois.
async function salvarDesfechoManual(reg,sess){
  const cab=authHeaders(await tokenFresco(sess));
  // classificado_por é UUID e não tem default nesta tabela (o os_nota
  // tem, por isso lá o autor_id aparece sozinho). Quem classificou vai
  // na observação, que é texto e já existe — melhor do que pedir uma
  // migração só para guardar um nome.
  const quem=sess?.perfil?.nome||sess?.perfil?.email||"";
  const corpo={numero_os:String(reg.numero_os).trim(),tss:String(reg.tss||"").trim(),
    dia:reg.dia,desfecho:reg.desfecho,
    status_os:"(classificado a mão)",resultado:null,causa_resultado:reg.causa||null,
    equipe:reg.equipe||null,lider:null,
    observacao:[reg.observacao||"",quem?`— ${quem}`:""].filter(Boolean).join(" ").trim()||null,
    origem:"manual",classificado_em:new Date().toISOString()};
  const r=await fetch(SUPABASE_URL+"/rest/v1/os_desfecho?on_conflict=numero_os,tss,dia",{
    method:"POST",
    headers:{...cab,"Prefer":"return=representation,resolution=merge-duplicates"},
    body:JSON.stringify([corpo])});
  if(!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json())[0]||null;
}

async function fetchDesfechoTipos(){
  const r=await fetch(SUPABASE_URL+"/rest/v1/desfecho_tipo?select=codigo,rotulo,conta_producao,sai_carteira,cor,ordem&order=ordem.asc",{headers:HEADERS});
  if(!r.ok) return null;
  return r.json();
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

/* ── Dizer à mão o que houve com a OS ─────────────────────
   Existe um caso que robô nenhum resolve: a OS que sai da carteira
   sem nunca ter sido despachada para uma equipe. CONVIAS e GEOINFRA
   são assim — ficam paradas esperando terceiro e um dia a Sabesp
   encerra. Nunca entram no EM RUA, porque o EM RUA é o plano das
   equipes; e nunca entram na execução, porque não foram executadas.
   Das 22 etiquetadas sem explicação em 02/10, 8 saíram todas no
   mesmo 30/09 e eram justamente FRESAR E RECAPEAR com CONVIAS e
   GEOINFRA. Para essas, só quem sabe é ele.

   A tabela já estava pronta para isso desde o começo: os_desfecho
   tem origem ('auto' | 'manual') e o classificar_dia só sobrescreve
   onde origem='auto'. Faltava a tela. */
function DesfechoManualModal({item,tipos,sess,onClose,onSalvou}){
  const padrao=item.saiuEm||item.dia||diaISO(new Date());
  const [cod,setCod]=useState("");
  const [dia,setDia]=useState(String(padrao).slice(0,10));
  const [causa,setCausa]=useState("");
  const [obs,setObs]=useState("");
  const [indo,setIndo]=useState(false);
  const [erro,setErro]=useState("");
  const opcoes=(tipos||[]).filter(t=>t.sai_carteira)
    .sort((a,b)=>(b.conta_producao?1:0)-(a.conta_producao?1:0)||a.ordem-b.ordem);
  const gravar=async()=>{
    if(!cod) return setErro("Escolha o que aconteceu.");
    setIndo(true);setErro("");
    try{
      const salvo=await salvarDesfechoManual({numero_os:item.numero_os,tss:item.tss,dia,
        desfecho:cod,causa:causa.trim()||null,observacao:obs.trim()||null},sess);
      onSalvou(salvo);
    }catch(e){setErro(e.message||String(e));setIndo(false);}
  };
  const campo={padding:"6px 9px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:C.cardAlt,
    color:C.text,fontSize:12.5,fontFamily:"inherit",colorScheme:"var(--c-scheme)",width:"100%"};
  return <div onClick={onClose} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:1200,display:"flex",alignItems:"center",justifyContent:"center",padding:16}}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.card,borderRadius:14,border:`1px solid ${C.border}`,
      width:"100%",maxWidth:520,padding:20,display:"flex",flexDirection:"column",gap:13}}>
      <div>
        <div style={{fontSize:15,fontWeight:700,color:C.text}}>O que aconteceu com esta OS?</div>
        <div style={{fontSize:12.5,color:C.textDim,marginTop:4,lineHeight:1.5}}>
          <span style={numStyle}>{item.numero_os}</span> · {item.tss}
          {item.endereco?<><br/>{item.endereco}{item.bairro?" — "+item.bairro:""}</>:null}
        </div>
        <div style={{fontSize:12,color:COR_NOTA,marginTop:6,lineHeight:1.5}}>
          Saiu da carteira em <b>{item.saiuEm?fmtDia(item.saiuEm):"data desconhecida"}</b> e o GEOCALL não
          deixou registro do motivo — nem no EM RUA, nem no relatório de execução.</div>
      </div>
      <label style={{fontSize:12,color:C.textDim}}>O que houve
        <select value={cod} onChange={e=>{setCod(e.target.value);setErro("");}} style={{...campo,marginTop:4,color:cod?C.text:C.textDim}}>
          <option value="">— escolha —</option>
          {opcoes.map(t=><option key={t.codigo} value={t.codigo}>{t.rotulo}{t.conta_producao?" (conta produção)":""}</option>)}
        </select></label>
      <label style={{fontSize:12,color:C.textDim}}>Dia da baixa
        <input type="date" value={dia} onChange={e=>setDia(e.target.value)} style={{...campo,marginTop:4}}/>
        <span style={{fontSize:11,color:C.textDim}}>Vem do último dia em que a OS apareceu no pendente. Corrija se souber a data certa.</span></label>
      <label style={{fontSize:12,color:C.textDim}}>Motivo, em uma linha (opcional)
        <input value={causa} onChange={e=>setCausa(e.target.value)} placeholder="ex: encerrada pela Sabesp, obra assumida pela CONVIAS"
          style={{...campo,marginTop:4}}/></label>
      <label style={{fontSize:12,color:C.textDim}}>Observação (opcional)
        <textarea value={obs} onChange={e=>setObs(e.target.value)} rows={2} style={{...campo,marginTop:4,resize:"vertical"}}/></label>
      <div style={{fontSize:11,color:C.textDim,lineHeight:1.5}}>
        Fica gravado como classificação manual. O robô que classifica o EM RUA nunca sobrescreve
        o que você marcou aqui.</div>
      {erro&&<div style={{fontSize:12.5,color:C.red,lineHeight:1.5}}>{erro}</div>}
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}>
        <button onClick={onClose} style={{fontSize:12.5,padding:"7px 14px",borderRadius:RAIO,border:`1px solid ${C.border}`,background:"transparent",color:C.textMuted,cursor:"pointer"}}>Cancelar</button>
        <button onClick={gravar} disabled={indo}
          style={{fontSize:12.5,fontWeight:700,padding:"7px 16px",borderRadius:RAIO,border:`1px solid ${A(C.green,"55")}`,
            background:A(C.green,"14"),color:C.green,cursor:indo?"default":"pointer",opacity:indo?.5:1}}>{indo?"Salvando…":"Salvar"}</button>
      </div>
    </div>
  </div>;
}

function EtiquetasView({notas,rawRows,sess}){
  const hoje=diaISO(new Date());
  const trintaDias=()=>{const d=new Date();d.setDate(d.getDate()-29);return diaISO(d);};
  const [de,setDe]=useState(trintaDias);
  const [ate,setAte]=useState(hoje);
  const [tipos,setTipos]=useState(null);
  const [desf,setDesf]=useState(null);
  const [exec,setExec]=useState(null);
  const [saida,setSaida]=useState(null);         // OS§TSS -> último dia na carteira
  const [erro,setErro]=useState("");
  const [carregando,setCarregando]=useState(true);
  const [aberta,setAberta]=useState(null);       // etiqueta cuja lista está aberta
  const [classificando,setClassificando]=useState(null);  // item aberto no modal manual
  const [ver,setVer]=useState(0);                // recarrega depois de classificar à mão

  // Os números de OS etiquetados. É a lista que manda nas três buscas:
  // em vez de "o que caiu neste período", a pergunta passa a ser "o que
  // se sabe sobre estas OS". São dezenas — cabe num in.(...).
  const numerosOS=useMemo(()=>[...new Set((notas||[]).filter(n=>(n.tags||[]).length)
    .map(n=>String(n.numero_os||"").trim()).filter(Boolean))],[notas]);

  useEffect(()=>{let vivo=true;
    (async()=>{
      setCarregando(true);setErro("");
      try{
        // Três fontes, e cada uma responde uma coisa:
        //   os_desfecho      POR QUE a OS saiu — só existe onde o EM RUA
        //                    foi importado COM resultado preenchido
        //   execucao         que foi executada — cobre o mês todo, mas
        //                    não sabe dizer mais nada
        //   pendente_diario  QUANDO ela saiu da carteira — sempre existe,
        //                    porque é o próprio pendente se olhando
        // A terceira é a novidade, e é ela que acaba com o balde de
        // "fora do período": agora o pior caso é "saiu em tal dia, motivo
        // não registrado", que já é uma frase acionável.
        const [t,d,e,s]=await Promise.all([
          fetchDesfechoTipos(),
          fetchDesfechosDeOS(numerosOS),
          fetchExecucaoDeOS(numerosOS).catch(()=>[]),
          fetchSaidaDeOS(numerosOS).catch(()=>[])]);
        if(!vivo) return;
        setExec(e||[]);
        const ult=new Map();
        for(const r of s||[]){
          const k=String(r.numero_os||"").replace(/\D/g,"")+"§"+norm(r.tss||"");
          const dia=String(r.dia||"").slice(0,10);
          if(!ult.has(k)||dia>ult.get(k)) ult.set(k,dia);
        }
        setSaida(ult);
        if(!t||!d){setErro("tabela");setTipos(null);setDesf(null);}
        else{setTipos(t);setDesf(d);}
      }catch(e){if(vivo) setErro(String(e.message||e));}
      if(vivo) setCarregando(false);
    })();
    return()=>{vivo=false;};
  },[numerosOS,ver]);

  // A chave é a mesma do resto do sistema: OS só com os dígitos e TSS
  // normalizada. Comparar o texto cru não casa — o em_rua, de onde sai
  // o desfecho, escreve a OS e a TSS com outra pontuação que o pendente.
  const dig=v=>String(v??"").replace(/\D/g,"");
  const chave=(os,tss)=>dig(os)+"§"+norm(tss||"");

  // (OS, TSS) -> desfecho do período. Se a mesma OS fechou duas vezes
  // no período (reabriu), vale a última: é o destino atual dela.
  // O mapa por OS sozinha cobre dois casos reais: o classificador grava
  // TSS vazia quando o em_rua não a trouxe, e a OS troca de TSS no meio
  // do caminho (o vazamento é resolvido e ela vira reposição), enquanto
  // a nota ficou na TSS antiga. Entre duas baixas da mesma OS vence a
  // que conta produção.
  const {porChave,porOS}=useMemo(()=>{
    const m=new Map(),o=new Map();
    for(const d of desf||[]){
      m.set(chave(d.numero_os,d.tss),d);
      const k=dig(d.numero_os),anterior=o.get(k);
      if(!anterior||(d.desfecho==="EXECUTADA"&&anterior.desfecho!=="EXECUTADA")) o.set(k,d);
    }
    return {porChave:m,porOS:o};
  },[desf]);
  // Execuções confirmadas, a segunda fonte. Só sabem dizer "executada".
  const {execChave,execOS}=useMemo(()=>{
    const m=new Map(),o=new Map();
    for(const x of exec||[]){
      m.set(chave(x.numero_os,x.tss),x);
      if(!o.has(dig(x.numero_os))) o.set(dig(x.numero_os),x);
    }
    return {execChave:m,execOS:o};
  },[exec]);
  const tipoPor=useMemo(()=>Object.fromEntries((tipos||[]).map(t=>[t.codigo,t])),[tipos]);
  const colunas=useMemo(()=>(tipos||[]).filter(t=>t.sai_carteira)
    .sort((a,b)=>(b.conta_producao?1:0)-(a.conta_producao?1:0)||a.ordem-b.ordem),[tipos]);

  // O que ainda está na carteira hoje. Sem isso não dá para separar
  // "não fechou" de "fechou antes do período": as duas apareceriam
  // como se estivessem em aberto, que foi o que confundiu a conta.
  const naCarteira=useMemo(()=>{
    if(!rawRows?.length) return null;              // null = pendente não carregado
    return new Set(rawRows.map(r=>chave(r["Número OS"],r["TSS"])));
  },[rawRows]);

  /* Uma linha por etiqueta. Um serviço com duas etiquetas conta nas duas
     — é o que se quer: a pergunta é sobre a etiqueta, não sobre a OS.

     QUATRO destinos, e eles são excludentes de propósito. O antigo
     "fora do período" juntava os três últimos num só, e por isso não
     respondia nada:

       na carteira    ainda no pendente de hoje — é a fila a cobrar
       com motivo     saiu E se sabe por quê, dentro do período
       sem motivo     saiu, sabemos o DIA, mas ninguém registrou o porquê
       fora do período  saiu (com ou sem motivo) em data fora da janela

     Agora "fora do período" quer dizer exatamente isso e nada mais: a
     data existe e está fora. E "sem motivo" é a única caixa de coisa
     desconhecida que sobrou — é onde ele clica para classificar à mão. */
  const linhas=useMemo(()=>{
    const dentro=d=>!!d&&d>=de&&d<=ate;
    return TAGS.map(t=>t.id).map(id=>{
      const minhas=(notas||[]).filter(n=>(n.tags||[]).includes(id));
      const porTipo={};let fechadas=0,carteira=0,fora=0,semMotivo=0;const itens=[];
      for(const n of minhas){
        const k=chave(n.numero_os,n.tss),os=dig(n.numero_os);
        const aberta=naCarteira?naCarteira.has(k):false;
        // A busca pela OS sozinha só vale para serviço que JÁ saiu da
        // carteira: se ele ainda está lá, a baixa é de outra TSS da
        // mesma OS e não fechou este.
        const d=porChave.get(k)||(aberta?null:porOS.get(os));
        const x=d?null:(execChave.get(k)||(aberta?null:execOS.get(os)));
        const cod=d?d.desfecho:(x?"EXECUTADA":null);
        // O dia que vale é o da baixa quando ela existe; senão, o
        // último dia em que a OS apareceu no pendente.
        const saiuEm=aberta?null:(saida?.get(k)||null);
        const dia=d?.dia||x?.dia||saiuEm||null;
        if(aberta) carteira++;
        else if(!dentro(dia)) fora++;
        else if(cod){porTipo[cod]=(porTipo[cod]||0)+1;fechadas++;}
        else semMotivo++;
        itens.push({...n,desfecho:cod,dia,saiuEm,equipe:d?.equipe||null,
          fonte:d?"desfecho":(x?"execucao":null),manual:d?.origem==="manual",
          aberta,noPeriodo:dentro(dia)});
      }
      return {id,cor:corDaTag(id),total:minhas.length,fechadas,carteira,fora,semMotivo,porTipo,itens};
    }).filter(l=>l.total>0);
  },[notas,porChave,porOS,execChave,execOS,naCarteira,saida,de,ate]);
  // Quantas das baixas do período pertencem a serviço etiquetado. Se dá
  // zero com baixa no período, o cruzamento não casou — e é melhor a
  // tela dizer isso do que mostrar uma coluna de zeros como se fosse
  // notícia.
  const casaram=useMemo(()=>linhas.reduce((a,l)=>a+l.fechadas,0),[linhas]);

  const baixar=async()=>{
    const linhasXls=[];
    for(const l of linhas) for(const it of l.itens)
      linhasXls.push({Etiqueta:l.id,OS:it.numero_os,TSS:it.tss,
        Endereço:it.endereco||"",Bairro:it.bairro||"",Família:it.familia||"",
        Desfecho:it.aberta?"na carteira"
          :it.desfecho?(tipoPor[it.desfecho]?.rotulo||it.desfecho)
          :"saiu sem motivo registrado",
        "No período":it.aberta?"":(it.noPeriodo?"sim":"não"),
        Fonte:it.manual?"classificado à mão"
          :it.fonte==="execucao"?"relatório de execução"
          :it.fonte==="desfecho"?"EM RUA classificado"
          :it.saiuEm?"saída do pendente":"",
        Dia:it.dia||"",Equipe:it.equipe||"",
        "Prioridade por":it.prioridade_por||"",Observação:it.nota||""});
    if(!linhasXls.length) return;
    const XLSX=await lerXLSX();
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(linhasXls),"Etiquetas");
    XLSX.writeFile(wb,`etiquetas_${de}_a_${ate}.xlsx`);
  };

  const campo={fontSize:12,fontFamily:FONTE_UI,color:C.accent,background:C.accentBg,
    border:"1px solid rgba(59,130,246,0.35)",borderRadius:RAIO,padding:"3px 8px",colorScheme:"var(--c-scheme)"};
  const th={padding:"8px 10px",fontSize:10,letterSpacing:"0.12em",textTransform:"uppercase",
    color:C.textDim,textAlign:"right",whiteSpace:"nowrap"};
  const td={padding:"8px 10px",fontSize:12.5,borderTop:`1px solid ${C.border}`,textAlign:"right"};

  if(erro==="tabela") return <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:24,color:C.textMuted,fontSize:13,lineHeight:1.6}}>
    A tabela de desfechos ainda não existe no banco. Rode <code>sql/desfecho.sql</code> no Supabase
    e depois <code>SELECT * FROM classificar_tudo();</code>, que classifica o histórico já importado.
  </div>;

  return <div style={{animation:"fadeIn 0.35s ease"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap",padding:"10px 16px",
      background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:14}}>
      <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>De
        <input type="date" value={de} max={ate} onChange={e=>setDe(e.target.value)} style={campo}/></label>
      <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>até
        <input type="date" value={ate} min={de} max={hoje} onChange={e=>setAte(e.target.value)} style={campo}/></label>
      <span style={{fontSize:12,color:C.textDim}}>
        {carregando?"carregando…"
          :`${numerosOS.length} OS etiquetadas · ${desf?.length??0} baixas e ${exec?.length??0} execuções encontradas no histórico delas · ${casaram} fechadas no período`}</span>
      <div style={{flex:1}}/>
      <button onClick={baixar} disabled={!linhas.length}
        style={{fontSize:12,fontWeight:700,padding:"6px 14px",borderRadius:RAIO,cursor:linhas.length?"pointer":"default",
          border:`1px solid ${A(C.green,"55")}`,background:A(C.green,"14"),color:C.green,opacity:linhas.length?1:.45}}>Baixar Excel</button>
    </div>

    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"}}>
      <table style={{width:"100%",borderCollapse:"collapse"}}>
        <thead><tr style={{background:C.headerBg}}>
          <th style={{...th,textAlign:"left"}}>Etiqueta</th>
          {colunas.map(c=><th key={c.codigo} style={{...th,color:c.cor||C.textDim}}>{c.rotulo}</th>)}
          <th style={th}>Fechadas</th>
          <th style={th} title="Ainda no pendente de hoje — é a fila a cobrar">Na carteira</th>
          <th style={{...th,color:COR_NOTA}} title="Saiu da carteira dentro do período e ninguém registrou o motivo. Abra a etiqueta e classifique à mão.">Sem motivo</th>
          <th style={th} title="Saiu da carteira em data fora desta janela — mude as datas acima para alcançá-la">Fora do período</th>
          <th style={th}>Total</th>
        </tr></thead>
        <tbody>
          {linhas.map(l=><React.Fragment key={l.id}>
            <tr onClick={()=>setAberta(a=>a===l.id?null:l.id)} style={{cursor:"pointer",background:aberta===l.id?C.rowHover:"transparent"}}>
              <td style={{...td,textAlign:"left"}}><Etiqueta id={l.id}/></td>
              {colunas.map(c=><td key={c.codigo} style={{...td,...numStyle,color:l.porTipo[c.codigo]?(c.cor||C.text):C.textDim}}>
                {l.porTipo[c.codigo]||"—"}</td>)}
              <td style={{...td,...numStyle,fontWeight:700,color:l.fechadas?C.text:C.textDim}}>{l.fechadas}</td>
              <td style={{...td,...numStyle,color:l.carteira?C.amber:C.textDim}}>{l.carteira}</td>
              <td style={{...td,...numStyle,color:l.semMotivo?COR_NOTA:C.textDim}}>{l.semMotivo}</td>
              <td style={{...td,...numStyle,color:C.textDim}}>{l.fora}</td>
              <td style={{...td,...numStyle,color:C.textMuted}}>{l.total}</td>
            </tr>
            {aberta===l.id&&<tr><td colSpan={colunas.length+6} style={{padding:0,borderTop:`1px solid ${C.border}`}}>
              <div style={{maxHeight:320,overflowY:"auto",background:C.cardAlt}}>
                <table style={{width:"100%",borderCollapse:"collapse"}}>
                  <tbody>{l.itens.sort((a,b)=>String(b.dia||"").localeCompare(String(a.dia||""))).map(it=>
                    <tr key={it.numero_os+"§"+it.tss} style={{borderBottom:`1px solid ${C.border}`}}>
                      <td style={{padding:"5px 10px",fontSize:12,...numStyle,color:C.textMuted,whiteSpace:"nowrap"}}>{it.numero_os}</td>
                      <td style={{padding:"5px 10px",fontSize:12,color:C.text}}>{it.tss}</td>
                      <td style={{padding:"5px 10px",fontSize:11.5,color:C.textDim}}>{it.endereco||"—"}</td>
                      <td style={{padding:"5px 10px",fontSize:11.5,whiteSpace:"nowrap",
                        color:it.desfecho?(tipoPor[it.desfecho]?.cor||C.textMuted)
                          :(it.aberta?C.amber:(it.noPeriodo?COR_NOTA:C.textDim))}}>
                        {it.aberta?"na carteira"
                          :it.desfecho?(tipoPor[it.desfecho]?.rotulo||it.desfecho)
                          :"saiu sem motivo registrado"}
                        {it.fonte==="execucao"&&<span title="Veio do relatório de execução; o EM RUA desse dia não foi importado, então não há o motivo da baixa"
                          style={{color:C.textDim,marginLeft:5}}>(exec.)</span>}
                        {it.manual&&<span title="Classificado à mão por você" style={{color:C.textDim,marginLeft:5}}>(à mão)</span>}
                        {!it.aberta&&!it.noPeriodo&&<span style={{color:C.textDim,marginLeft:5}}>· fora do período</span>}</td>
                      <td style={{padding:"5px 10px",fontSize:11.5,...numStyle,color:C.textDim,whiteSpace:"nowrap"}}
                        title={it.saiuEm&&!it.desfecho?"Último dia em que a OS apareceu no pendente — saiu no dia seguinte":""}>
                        {it.dia?fmtDia(it.dia):""}{it.saiuEm&&!it.desfecho&&!it.aberta?" (saída)":""}</td>
                      <td style={{padding:"5px 10px",whiteSpace:"nowrap"}}>
                        {!it.aberta&&!it.desfecho&&sess&&<span onClick={()=>setClassificando(it)}
                          title="Dizer o que aconteceu com esta OS"
                          style={{cursor:"pointer",fontSize:11,fontWeight:700,color:COR_NOTA,
                            border:`1px solid ${A(COR_NOTA,"55")}`,borderRadius:RAIO,padding:"1px 7px"}}>classificar</span>}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            </td></tr>}
          </React.Fragment>)}
          {!linhas.length&&!carregando&&<tr><td colSpan={colunas.length+6}
            style={{padding:20,fontSize:12.5,color:C.textDim,textAlign:"center"}}>Nenhum serviço etiquetado ainda.</td></tr>}
        </tbody>
      </table>
    </div>
    {/* Quando não cruza, o que resolve é ver os dois lados lado a lado.
        Pedir para alguém rodar SQL para descobrir isso é empurrar para
        o usuário um trabalho que a tela já tem os dados para fazer. */}
    {!carregando&&!!desf?.length&&casaram===0&&<div style={{fontSize:12.5,color:C.amber,marginTop:12,
      background:C.amberBg,border:`1px solid rgba(245,158,11,0.35)`,borderRadius:8,padding:"10px 13px",lineHeight:1.6}}>
      <div>Foram encontradas {desf.length} baixas no histórico destas OS e nenhuma bateu com serviço
        etiquetado. Como as duas tabelas estão gravadas hoje:</div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginTop:9}}>
        <div>
          <div style={{fontSize:11,color:C.textDim,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:4}}>os_desfecho (a baixa)</div>
          {(desf||[]).slice(0,5).map((d,i)=><div key={i} style={{fontSize:11.5,color:C.textMuted,...numStyle}}>
            «{String(d.numero_os)}» · «{String(d.tss??"")}»</div>)}
        </div>
        <div>
          <div style={{fontSize:11,color:C.textDim,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:4}}>os_nota (a etiqueta)</div>
          {(notas||[]).filter(n=>(n.tags||[]).length).slice(0,5).map((n,i)=><div key={i} style={{fontSize:11.5,color:C.textMuted,...numStyle}}>
            «{String(n.numero_os)}» · «{String(n.tss??"")}»</div>)}
        </div>
      </div>
      <div style={{marginTop:8}}>Se os números da OS têm tamanhos ou prefixos diferentes, o
        <code> os_desfecho</code> está guardando outro identificador — me mande este quadro que eu ajusto
        o cruzamento. Se forem iguais, então é o <code>em_rua</code> que ainda não cobre esses dias.</div>
    </div>}
    {!carregando&&!rawRows?.length&&<div style={{fontSize:12,color:C.textDim,marginTop:10}}>
      O pendente ainda não carregou, então "na carteira" fica zerado e tudo que não fechou no período
      cai em "fora do período".</div>}
    {classificando&&<DesfechoManualModal item={classificando} tipos={tipos} sess={sess}
      onClose={()=>setClassificando(null)}
      onSalvou={()=>{setClassificando(null);setVer(v=>v+1);}}/>}
    <div style={{fontSize:11.5,color:C.textDim,marginTop:10,lineHeight:1.6}}>
      Duas fontes: o <b>EM RUA classificado</b> diz por que a OS saiu, mas só existe nos dias em que ele
      foi importado; o <b>relatório de execução</b> cobre o mês todo e só sabe dizer que foi executada —
      essas aparecem com <i>(exec.)</i> na lista. Se muita coisa vem marcada assim, falta importar o EM RUA
      desses dias e rodar <code>classificar_tudo()</code>.
      <br/>
      A data do período é a da baixa — ou, quando não há baixa registrada, a da saída da carteira.
      <b style={{color:C.text}}> Fechadas</b> são as que saíram no período e se sabe por quê;
      <b style={{color:C.amber}}> na carteira</b> é o que ainda está no pendente de hoje, a fila a cobrar;
      <b style={{color:COR_NOTA}}> sem motivo</b> saiu no período mas o GEOCALL não registrou o porquê —
      clique em <i>classificar</i> na lista para dizer o que houve;
      <b> fora do período</b> saiu em outra data, mude as datas acima para alcançá-la.
      <br/>
      O dia da saída vem do <code>pendente_diario_os</code>: o último dia em que a OS apareceu no pendente.
      Por isso "não sei o que houve" nunca precisa mais significar "não sei nem quando".
      {" "}<b style={{color:C.text}}>Executada</b> é execução de verdade; o resto saiu da carteira sem resolver.
    </div>
  </div>;
}

/* ━━━ MAPA DE OCORRÊNCIAS ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   A carteira no desenho dos setores: escolha a família à esquerda,
   o mapa mostra onde estão os serviços e quantos há em cada setor.

   DE ONDE VEM CADA COISA

   O desenho dos 51 setores é o `src/data/mapaSetores.js`, cópia do
   que o controle-reposicao já usava. A coordenada de cada serviço
   vem da `v_pendente_mapa` (sql/mapa_ocorrencias.sql), que resolve o
   endereço dentro do banco — fazer isso aqui exigiria baixar os
   239.743 pontos da biblioteca a cada abertura da página, uns 12 MB.

   AS CONTAS SÃO COMPLETAS; O PINO NÃO

   O número de cada setor sai do campo SF, que vem preenchido em
   todas as linhas. Já o pino depende de a rua existir na biblioteca,
   e hoje 150 dos 772 serviços não têm ponto — quase todos em
   avenidas e estradas. Por isso a contagem do setor NUNCA é contada
   a partir dos pinos: é contada sobre as linhas. Se um dia alguém
   trocar isso por `pontos.length`, o mapa passa a mentir por 20%.

   AS LINHAS SÃO AS MESMAS DA ABA PENDENTE

   Esta aba recebe o `filteredRows` já pronto — mesma unidade, mesmo
   `familiaTssVisivel`, mesmo filtro de data. Não existe aqui nenhuma
   lista de exclusão própria, de propósito: regra copiada é regra que
   diverge na primeira mudança.

   FORA DO PRAZO É PONTO MAIOR, NÃO SÓ VERMELHO

   Verde e vermelho são as cores do resto do site e ficam. Mas elas
   são justamente o par que quem tem daltonismo não separa, e num
   mapa não há legenda ao lado de cada ponto. Por isso o fora do
   prazo é também MAIOR que o dentro — quem não vê a cor vê o
   tamanho. (16/11/2026) */

/* Cinco tons para a quantidade por setor. Eles sobem bem acima do
   fundo da página (#0a0f1a) de propósito: no primeiro teste a rampa
   começava em #131c2e e os setores vazios sumiam no fundo — o mapa
   aparecia como um recorte solto, sem a região em volta. */
const MAPA_FUNDO = ["#1a2437","#243048","#30405e","#3f5375","#51688d"];
const MAPA_TRACO = "#475569";

async function fetchCoordenadas(){
  const fora=[];let de=0;const passo=1000;
  while(true){
    // ordem única (numero_os, tss): paginar sem ela repete e omite linhas
    const res=await fetch(SUPABASE_URL+"/rest/v1/v_pendente_mapa?select=numero_os,tss,la,lo&order=numero_os.asc,tss.asc",
      {headers:{...HEADERS,"Range":de+"-"+(de+passo-1)}});
    if(!res.ok&&res.status!==206) throw new Error("Erro "+res.status);
    const d=await res.json();
    if(!d?.length) break;
    fora.push(...d);
    if(d.length<passo) break;
    de+=passo;
  }
  const m=new Map();
  fora.forEach(r=>m.set(String(r.numero_os)+"\u0000"+String(r.tss||"").trim(),[Number(r.la),Number(r.lo)]));
  return m;
}

/* ── AS RUAS NO MAPA ─────────────────────────────────────
   (Bryan, 10/12/2026: "conseguimos colocar o nome das ruas no mapa
   que temos? claro, só aparecem aproximando".)

   O traçado e os nomes vêm do OpenStreetMap, já recortados para o
   polo e postos nas coordenadas do desenho pelo scripts/ruas_mapa.cjs
   (src/data/ruasMapa.json, carregado só quando a aba Mapa abre).

   De longe o mapa é o de sempre. Aproximando, cada classe de via
   aparece a partir de um tanto de zoom — primeiro as grandes, por
   último as vielas — e o nome só é escrito quando CABE no pedaço da
   rua que está na tela. Nome espremido ou cortado é pior que nome
   nenhum: quem lê este site não pode ter de adivinhar letra.

   Tudo aqui é desenhado direto no SVG, fora do React, pelo mesmo
   motivo da câmera: arrastar o mapa não pode refazer a tela inteira.
   As linhas de cada classe vão num <path> só (quatro no total), e só
   as dos quadrados da grade que estão na tela. */
const RUAS_CEL=24;                       // lado do quadrado da grade, em unidades do desenho (~520 m)
const RUAS_APARECE=[1.5,2.4,3.4,6.5];    // px por unidade a partir de que a classe é desenhada (1 un. ≈ 22 m)
const RUAS_NOME   =[2.4,3.6,6.4,10];     // idem, para escrever o nome
const RUAS_TRACO  =[2.6,1.9,1.1,0.8];    // espessura, em px de tela
const RUAS_COR    =["rgba(255,255,255,0.46)","rgba(255,255,255,0.36)","rgba(255,255,255,0.24)","rgba(255,255,255,0.18)"];
const RUAS_LETRA  =[12.5,11.5,11,10.5];  // px
const RUAS_MAX_NOMES=150;
const RUAS_ZOOM_MAX=60;

function montarRuas(j){
  const casas=j.casas||10, linhas=[], grade=new Map();
  const marca=(cx,cy,i)=>{const k=cx+"_"+cy;let a=grade.get(k);if(!a){a=[];grade.set(k,a);}if(a[a.length-1]!==i)a.push(i);};
  (j.r||[]).forEach(([c,ni,d])=>{
    const n=d.length>>1,p=new Float32Array(n*2);let x=0,y=0,txt="";
    for(let q=0;q<n;q++){x+=d[2*q];y+=d[2*q+1];p[2*q]=x/casas;p[2*q+1]=y/casas;
      txt+=(q?"L":"M")+(x/casas)+" "+(y/casas);}
    const i=linhas.push({c,nome:j.n[ni]||"",p,d:txt})-1;
    for(let q=0;q<n;q++){
      const ax=p[2*q],ay=p[2*q+1];marca(Math.floor(ax/RUAS_CEL),Math.floor(ay/RUAS_CEL),i);
      if(q+1<n){               // trecho comprido atravessa quadrados sem ter ponto dentro deles
        const bx=p[2*q+2],by=p[2*q+3],passos=Math.ceil(Math.hypot(bx-ax,by-ay)/(RUAS_CEL/2));
        for(let t=1;t<passos;t++)marca(Math.floor((ax+(bx-ax)*t/passos)/RUAS_CEL),Math.floor((ay+(by-ay)*t/passos)/RUAS_CEL),i);
      }
    }
  });
  return {linhas,grade,fonte:j.fonte||"© OpenStreetMap"};
}

/* O pedaço mais comprido da rua que está DENTRO do retângulo da tela.
   Recorta trecho a trecho: rua reta e longa tem dois pontos só, os
   dois fora da tela, e ainda assim atravessa a tela inteira. */
function maiorTrechoVisivel(p,x0,y0,x1,y1){
  let melhor=null,melhorL=0,atual=null,atualL=0;
  const fecha=()=>{if(atual&&atualL>melhorL){melhor=atual;melhorL=atualL;}atual=null;atualL=0;};
  for(let q=0;q+3<p.length;q+=2){
    let ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3];
    const dx=bx-ax,dy=by-ay;let t0=0,t1=1,ok=true;
    for(const [pp,qq] of [[-dx,ax-x0],[dx,x1-ax],[-dy,ay-y0],[dy,y1-ay]]){
      if(pp===0){if(qq<0){ok=false;break;}}
      else{const r=qq/pp;if(pp<0){if(r>t1){ok=false;break;}if(r>t0)t0=r;}else{if(r<t0){ok=false;break;}if(r<t1)t1=r;}}
    }
    if(!ok){fecha();continue;}
    const sx=ax+dx*t0,sy=ay+dy*t0,ex=ax+dx*t1,ey=ay+dy*t1;
    if(!atual||t0>0)   {fecha();atual=[sx,sy];}
    atual.push(ex,ey);atualL+=Math.hypot(ex-sx,ey-sy);
    if(t1<1)fecha();
  }
  fecha();
  return melhor?{p:melhor,L:melhorL}:null;
}

/* Do trecho, só o miolo onde o texto vai ficar — é dele que saem a
   caixa (para um nome não cair em cima de outro) e a curva (texto em
   esquina fechada sai quebrado, e aí é melhor não escrever). */
function mioloDoTrecho(p,L,larg){
  const de=(L-larg)/2,ate=de+larg;let anda=0,x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,giro=0,ant=null;
  const poe=(x,y)=>{if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;};
  for(let q=0;q+3<p.length;q+=2){
    const ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3],l=Math.hypot(bx-ax,by-ay);
    if(l>0&&anda+l>=de&&anda<=ate){
      const ta=Math.max(0,(de-anda)/l),tb=Math.min(1,(ate-anda)/l);
      poe(ax+(bx-ax)*ta,ay+(by-ay)*ta);poe(ax+(bx-ax)*tb,ay+(by-ay)*tb);
      const ang=Math.atan2(by-ay,bx-ax);
      if(ant!==null){let d=Math.abs(ang-ant);if(d>Math.PI)d=2*Math.PI-d;giro+=d;}
      ant=ang;
    }
    anda+=l;
  }
  return {x0,y0,x1,y1,giro};
}

const escXml=t=>String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

function MapaView({rows,excludedTSS,aoFechar}){
  const [coords,setCoords]=useState(null);
  const [erro,setErro]=useState("");
  const [famSel,setFamSel]=useState(null);
  const [setorSel,setSetorSel]=useState(null);
  const [soFora,setSoFora]=useState(false);
  const [dica,setDica]=useState(null);       // {x,y,html}
  /* A ABA MAPA É UMA JANELA DO TAMANHO DA TELA, e fechar volta para o
     Pendente. (Bryan, 10/12/2026: "o mapa fica apertado", e depois de
     ver a janela: "vale mais abrir direto dessa forma, e quando fechar
     for clicado, voltar para a aba pendente".)

     Dentro da página o mapa dividia a largura com o menu e as duas
     listas e sobravam uns 440 px; com as ruas isso ficou pouco. Houve
     uma versão de um dia em que a página tinha um mapa pequeno e a
     janela abria por um botão — ele preferiu sem o pequeno. */
  const vpRef=useRef(null), svgRef=useRef(null);
  const camRef=useRef({k:1,cx:0,cy:0,esc0:1,mexeu:false});

  useEffect(()=>{let vivo=true;
    (async()=>{try{const m=await fetchCoordenadas();if(vivo)setCoords(m);}
      catch(e){if(vivo)setErro(e.message);}})();
    return()=>{vivo=false;};},[]);

  /* ── os serviços desta tela ── */
  const base=useMemo(()=>{
    const ativas=(rows||[]).filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()));
    return ativas.map(r=>{
      const tss=String(r["TSS"]||"").trim();
      const c=coords?.get(String(r["Número OS"])+"\u0000"+tss);
      return {fam:String(r["Família"]||"—").trim(),tss,
        sf:String(r["SF"]||"").trim()||"—",
        bairro:r["Bairro"]||"—",
        end:[r["Endereço"],r["Número"]].filter(Boolean).join(", ").trim(),
        residual:r["Tempo Residual"],
        fora:tempo(r["Tempo Residual"])==="fora",
        la:c?.[0],lo:c?.[1]};
    });
  },[rows,excludedTSS,coords]);

  const visiveis=useMemo(()=>{
    let v=soFora?base.filter(o=>o.fora):base;
    return famSel?v.filter(o=>o.fam===famSel):v;
  },[base,soFora,famSel]);

  const familias=useMemo(()=>{
    const uni=soFora?base.filter(o=>o.fora):base, m=new Map();
    base.forEach(o=>{if(!m.has(o.fam))m.set(o.fam,{n:0,fora:0});});
    uni.forEach(o=>{const v=m.get(o.fam);v.n++;if(o.fora)v.fora++;});
    return [...m.entries()].map(([nome,v])=>({nome,...v}))
      .sort((a,b)=>b.n-a.n||a.nome.localeCompare(b.nome,"pt"));
  },[base,soFora]);

  const porSetor=useMemo(()=>{
    const m=new Map();
    visiveis.forEach(o=>{const v=m.get(o.sf)||{n:0,fora:0,semPino:0};
      v.n++;if(o.fora)v.fora++;if(o.la===undefined)v.semPino++;m.set(o.sf,v);});
    return m;
  },[visiveis]);
  const maxSetor=useMemo(()=>Math.max(1,...[...porSetor.values()].map(v=>v.n)),[porSetor]);
  const faixa=n=>n?MAPA_FUNDO[Math.min(4,1+Math.floor((n-1)/maxSetor*3.999))]:MAPA_FUNDO[0];

  const comPino=useMemo(()=>base.filter(o=>o.la!==undefined).length,[base]);
  const proj=useCallback((la,lo)=>[PROJ.s*PROJ.K*(lo-PROJ.lonA),-PROJ.s*(la-PROJ.latA)],[]);

  /* ── a moldura: o retângulo que o desenho realmente ocupa, não o
       viewBox de 1000x1348 que vem com sobra dos dois lados ── */
  const BB=useMemo(()=>{
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    MAPA_SETORES.setores.forEach(s=>s.pontos.forEach(p=>{
      if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];}));
    return {x0:x0-8,y0:y0-8,w:x1-x0+16,h:y1-y0+16};
  },[]);
  const caixas=useMemo(()=>{
    const m={};
    MAPA_SETORES.setores.forEach(s=>{
      const xs=s.pontos.map(p=>p[0]),ys=s.pontos.map(p=>p[1]);
      m[s.setor]={w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};});
    return m;
  },[]);

  /* ── as ruas: desenhadas direto no SVG, a cada movimento da câmera ── */
  const ruasRef=useRef(null), ruasGRef=useRef(null), ruasEst=useRef({linhas:"",t:0,temNomes:false});
  const [ruasOk,setRuasOk]=useState(null);       // null = carregando · true · false = não vieram
  useEffect(()=>{let vivo=true;const E=ruasEst.current;
    import("./data/ruasMapa.json").then(m=>{if(!vivo)return;ruasRef.current=montarRuas(m.default||m);setRuasOk(true);})
      .catch(()=>{if(vivo)setRuasOk(false);});
    return()=>{vivo=false;clearTimeout(E.t);};},[]);
  // o retângulo do desenho que está na tela agora, e quantos px vale uma unidade
  const vistaDoMapa=useCallback(()=>{
    const vp=vpRef.current,c=camRef.current;if(!vp)return null;
    const r=vp.getBoundingClientRect(),s=Math.max(1e-6,c.k*c.esc0);
    return {s,x0:c.cx-r.width/2/s,x1:c.cx+r.width/2/s,y0:c.cy-r.height/2/s,y1:c.cy+r.height/2/s};
  },[]);
  const pintarNomes=useCallback(()=>{
    const g=ruasGRef.current,R=ruasRef.current,v=vistaDoMapa();if(!g||!R||!v)return;
    const gn=g.querySelector("g[data-nomes]");if(!gn)return;
    const {s}=v,E=ruasEst.current,borda=8/s,cand=[],vistos=new Set();
    if(s>=RUAS_NOME[0]){
      for(let cx=Math.floor(v.x0/RUAS_CEL);cx<=Math.floor(v.x1/RUAS_CEL);cx++)
        for(let cy=Math.floor(v.y0/RUAS_CEL);cy<=Math.floor(v.y1/RUAS_CEL);cy++)
          for(const i of R.grade.get(cx+"_"+cy)||[]){
            if(vistos.has(i))continue;vistos.add(i);
            const L=R.linhas[i];if(!L.nome||s<RUAS_NOME[L.c])continue;
            const px=RUAS_LETRA[L.c],larg=L.nome.length*px*0.56/s;
            const t=maiorTrechoVisivel(L.p,v.x0+borda,v.y0+borda,v.x1-borda,v.y1-borda);
            if(!t||t.L<larg*1.12)continue;      // não cabe: não escreve
            cand.push({L,t,larg,px});
          }
    }
    // primeiro as vias maiores; entre iguais, a que tem mais rua na tela
    cand.sort((a,b)=>a.L.c-b.L.c||b.t.L-a.t.L);
    const postos=[];let html="";
    for(const k of cand){
      if(postos.length>=RUAS_MAX_NOMES)break;
      const m=mioloDoTrecho(k.t.p,k.t.L,k.larg);
      if(m.giro>1.1)continue;                   // esquina fechada: o texto sairia quebrado
      const f=k.px*0.8/s,b={x0:m.x0-f,y0:m.y0-f,x1:m.x1+f,y1:m.y1+f,nome:k.L.nome,cx:(m.x0+m.x1)/2,cy:(m.y0+m.y1)/2};
      if(postos.some(o=>(b.x0<o.x1&&b.x1>o.x0&&b.y0<o.y1&&b.y1>o.y0)
        ||(o.nome===b.nome&&Math.hypot(o.cx-b.cx,o.cy-b.cy)<320/s)))continue;
      postos.push(b);
      // o texto tem de ser lido da esquerda para a direita
      const p=k.t.p,inv=p[p.length-2]<p[0];let d="";
      for(let q=0;q<p.length;q+=2){const z=inv?p.length-2-q:q;d+=(q?"L":"M")+p[z].toFixed(2)+" "+p[z+1].toFixed(2);}
      const id="rua-n-"+postos.length;
      html+=`<path id="${id}" d="${d}" fill="none" stroke="none"/>`
        +`<text data-px="${k.px}" font-size="${(k.px/s).toFixed(3)}" stroke-width="${(3.2/s).toFixed(3)}" dy="0.34em">`
        +`<textPath href="#${id}" startOffset="50%" text-anchor="middle">${escXml(k.L.nome)}</textPath></text>`;
    }
    gn.innerHTML=html;E.temNomes=!!html;
  },[vistaDoMapa]);
  const pintarRuas=useCallback(()=>{
    const g=ruasGRef.current,R=ruasRef.current,v=vistaDoMapa();if(!g||!R||!v)return;
    const {s}=v,E=ruasEst.current,mostra=RUAS_APARECE.map(a=>s>=a);
    // a letra é em px de tela: acompanha o zoom a cada quadro, como o raio dos pontos
    if(E.temNomes)g.querySelectorAll("text[data-px]").forEach(el=>{
      el.setAttribute("font-size",(+el.dataset.px/s).toFixed(3));el.setAttribute("stroke-width",(3.2/s).toFixed(3));});
    const cx0=Math.floor(v.x0/RUAS_CEL)-1,cx1=Math.floor(v.x1/RUAS_CEL)+1,
          cy0=Math.floor(v.y0/RUAS_CEL)-1,cy1=Math.floor(v.y1/RUAS_CEL)+1;
    const chave=mostra[0]?mostra.map(x=>x?1:0).join("")+"|"+cx0+","+cy0+","+cx1+","+cy1:"nada";
    if(chave!==E.linhas){            // as linhas só são refeitas quando muda o que está na tela
      E.linhas=chave;const d=["","","",""];
      if(mostra[0]){const vistos=new Set();
        for(let cx=cx0;cx<=cx1;cx++)for(let cy=cy0;cy<=cy1;cy++)
          for(const i of R.grade.get(cx+"_"+cy)||[]){
            if(vistos.has(i))continue;vistos.add(i);
            const L=R.linhas[i];if(mostra[L.c])d[L.c]+=L.d;}}
      g.querySelectorAll("path[data-c]").forEach(el=>el.setAttribute("d",d[+el.dataset.c]));
    }
    // os nomes esperam a câmera parar: recalcular a cada quadro do arrasto faria a letra pular
    if(mostra[0]||E.temNomes){clearTimeout(E.t);E.t=setTimeout(pintarNomes,140);}
  },[vistaDoMapa,pintarNomes]);

  /* ── câmera: mexe no viewBox, não numa transform. Assim o traço e
       o raio dos pontos continuam sendo decididos por nós, em pixels
       de tela, e não esticam junto com o zoom ── */
  const aplicarCamera=useCallback(()=>{
    const svg=svgRef.current,vp=vpRef.current;if(!svg||!vp)return;
    const c=camRef.current,r=vp.getBoundingClientRect();
    c.esc0=Math.min(r.width/BB.w,r.height/BB.h)||1;
    const w=BB.w/c.k,h=BB.h/c.k;
    svg.setAttribute("viewBox",`${(c.cx-w/2).toFixed(2)} ${(c.cy-h/2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    const s=Math.max(1e-6,c.k*c.esc0);
    svg.querySelectorAll("circle[data-os]").forEach(el=>{
      // Os dois do MESMO tamanho (Bryan, 11/12/2026). O vermelho era maior
      // (6,1 contra 4,1: mais que o dobro da área) e fazia o vencido
      // parecer quase empatar com o que está no prazo.
      el.setAttribute("r",(4.1/s).toFixed(2));
      el.setAttribute("stroke-width",(1.2/s).toFixed(2));
      const gn=+el.dataset.gn;
      if(gn>1){                      // abre o anel de quem divide o ponto
        const gi=+el.dataset.gi, ang=2*Math.PI*gi/gn-Math.PI/2;
        const raio=(gn<=2?9:gn<=5?11:14)/s;
        el.setAttribute("cx",(+el.dataset.bx+Math.cos(ang)*raio).toFixed(2));
        el.setAttribute("cy",(+el.dataset.by+Math.sin(ang)*raio).toFixed(2));
      }});
    svg.querySelectorAll("polygon[data-setor]").forEach(el=>
      el.setAttribute("stroke-width",((el.dataset.sel==="1"?2.4:0.9)/s).toFixed(2)));
    svg.querySelectorAll("text[data-setor]").forEach(el=>{
      const cheio=el.dataset.cheio==="1",px=cheio?13.5:11.5,cx=caixas[el.dataset.setor];
      el.setAttribute("font-size",(px/s).toFixed(2));
      el.setAttribute("stroke-width",(2.6/s).toFixed(2));
      // o rótulo só aparece quando cabe dentro do setor na tela: sem
      // isto o norte, que é onde quase tudo acontece, vira um borrão
      const cabe=cx&&cx.w*s>el.textContent.length*px*0.58*1.08&&cx.h*s>px*2.1;
      el.style.display=(el.dataset.sel==="1"||cabe)?"":"none";});
    pintarRuas();
  },[BB,caixas,pintarRuas]);

  /* `folga` é a sobra em volta do que se quer ver. Ao abrir um setor
     ela é pequena (0,06): a ideia é justamente encostar nele. Ao
     mostrar uma família inteira ela é maior, porque ali os pontos são
     o assunto e o contorno em volta é o que situa. */
  const enquadrar=useCallback((pontos,folga=0.16)=>{
    const c=camRef.current;
    if(!pontos||pontos.length<2){c.k=1;c.cx=BB.x0+BB.w/2;c.cy=BB.y0+BB.h/2;aplicarCamera();return;}
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const p of pontos){if(p[0]<x0)x0=p[0];if(p[0]>x1)x1=p[0];if(p[1]<y0)y0=p[1];if(p[1]>y1)y1=p[1];}
    const mg=Math.max(x1-x0,y1-y0)*folga+8;
    x0-=mg;x1+=mg;y0-=mg;y1+=mg;
    c.k=Math.max(1,Math.min(24,Math.min(BB.w/(x1-x0),BB.h/(y1-y0))));
    c.cx=(x0+x1)/2;c.cy=(y0+y1)/2;aplicarCamera();
  },[BB,aplicarCamera]);

  const enquadrarFamilia=useCallback(()=>{
    // sem família escolhida o assunto é a região inteira, e aí o
    // enquadramento é o mapa todo e não o retângulo dos pontos — que
    // deixava uma borda do desenho cortada para fora da tela
    if(!famSel){enquadrar(null);return;}
    const p=visiveis.filter(o=>o.la!==undefined).map(o=>proj(o.la,o.lo));
    enquadrar(p.length>2?p:null);
  },[famSel,visiveis,proj,enquadrar]);

  const aproximar=useCallback((telaX,telaY,novoK)=>{
    const c=camRef.current,vp=vpRef.current;if(!vp)return;
    const n=Math.max(1,Math.min(RUAS_ZOOM_MAX,novoK)),r=vp.getBoundingClientRect(),s=c.k*c.esc0;
    const ox=(r.width-BB.w*c.esc0)/2,oy=(r.height-BB.h*c.esc0)/2;
    const ux=(telaX-r.left-ox)/s+(c.cx-BB.w/2/c.k);
    const uy=(telaY-r.top-oy)/s+(c.cy-BB.h/2/c.k);
    c.cx=ux-(telaX-r.left-ox)/(n*c.esc0)+BB.w/2/n;
    c.cy=uy-(telaY-r.top-oy)/(n*c.esc0)+BB.h/2/n;
    c.k=n;aplicarCamera();
  },[BB,aplicarCamera]);

  /* Arrastar, roda do mouse e pinça.
     `coords` está nas dependências porque enquanto ele é null a tela
     mostra "Carregando…" e o viewport NÃO EXISTE — o efeito rodava
     uma vez, achava vpRef vazio e desistia, e quando o mapa aparecia
     ninguém mais prendia os eventos. O mapa nascia morto: clique
     funcionava (é prop do React), arrastar e zoom não.

     E NÃO use setPointerCapture aqui. Capturar o ponteiro na moldura
     faz o navegador entregar A ELA o clique que viria depois — então
     o onClick do polígono nunca disparava e clicar num setor no mapa
     não fazia nada. O arrasto ouve na janela: funciona igual mesmo
     com o mouse saindo do mapa, e deixa o clique chegar onde deve. */
  useEffect(()=>{
    const vp=vpRef.current;if(!vp)return;
    const dedos=new Map();let px=0,py=0,ux=0,uy=0,dist0=1,k0=1;
    const down=e=>{dedos.set(e.pointerId,e);
      const c=camRef.current;
      if(dedos.size===1){c.mexeu=false;px=e.clientX;py=e.clientY;ux=c.cx;uy=c.cy;}
      if(dedos.size===2){const[a,b]=[...dedos.values()];
        dist0=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1;k0=c.k;c.mexeu=true;}};
    const move=e=>{if(!dedos.has(e.pointerId))return;dedos.set(e.pointerId,e);
      const c=camRef.current;
      if(dedos.size>=2){const[a,b]=[...dedos.values()];
        const d=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)||1;
        aproximar((a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2,k0*(d/dist0));return;}
      const dx=e.clientX-px,dy=e.clientY-py;
      if(Math.abs(dx)>3||Math.abs(dy)>3)c.mexeu=true;
      const s=c.k*c.esc0;c.cx=ux-dx/s;c.cy=uy-dy/s;aplicarCamera();};
    const up=e=>{dedos.delete(e.pointerId);
      if(dedos.size===1){const a=[...dedos.values()][0];const c=camRef.current;
        px=a.clientX;py=a.clientY;ux=c.cx;uy=c.cy;}};
    const roda=e=>{e.preventDefault();aproximar(e.clientX,e.clientY,camRef.current.k*(e.deltaY<0?1.2:0.83));};
    vp.addEventListener("pointerdown",down);window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",up);window.addEventListener("pointercancel",up);
    vp.addEventListener("wheel",roda,{passive:false});
    const aoRedimensionar=()=>aplicarCamera();
    window.addEventListener("resize",aoRedimensionar);
    return()=>{vp.removeEventListener("pointerdown",down);window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",up);window.removeEventListener("pointercancel",up);
      vp.removeEventListener("wheel",roda);window.removeEventListener("resize",aoRedimensionar);};
  },[coords,aproximar,aplicarCamera]);

  // a cada repintura o React refaz os <circle>, e eles nascem sem o
  // raio em pixels de tela — quem devolve é a câmera
  useEffect(()=>{aplicarCamera();},[visiveis,setorSel,aplicarCamera,ruasOk]);
  // a página de baixo não rola enquanto a janela está por cima
  useEffect(()=>{
    const antes=document.body.style.overflow;document.body.style.overflow="hidden";
    return()=>{document.body.style.overflow=antes;};
  },[]);
  useEffect(()=>{if(coords)enquadrar(null);},[coords,enquadrar]);

  const voltarAoMapa=useCallback(()=>{setSetorSel(null);enquadrarFamilia();},[enquadrarFamilia]);
  const escolherSetor=sf=>{
    const novo=setorSel===sf?null:sf;setSetorSel(novo);
    if(novo){const s=MAPA_SETORES.setores.find(x=>x.setor===novo);enquadrar(s?s.pontos:null,0.06);}
    else enquadrarFamilia();
  };
  // fechar a janela é sair da aba: quem decide para onde é o App
  const fecharGrande=useCallback(()=>{if(aoFechar)aoFechar();},[aoFechar]);
  // Esc sai do foco: a tela fica num recorte de um setor só, e toda
  // tela que prende precisa de uma saída que não exija mirar num botão
  useEffect(()=>{
    // Esc sai do setor primeiro e da janela depois
    const tecla=e=>{if(e.key!=="Escape")return;if(setorSel)voltarAoMapa();else fecharGrande();};
    window.addEventListener("keydown",tecla);
    return()=>window.removeEventListener("keydown",tecla);
  },[setorSel,voltarAoMapa,fecharGrande]);
  const escolherFamilia=f=>{
    setFamSel(famSel===f?null:f);setSetorSel(null);
    setTimeout(()=>{const alvo=(famSel===f?base:base.filter(o=>o.fam===f))
      .filter(o=>o.la!==undefined).map(o=>proj(o.la,o.lo));
      enquadrar(alvo.length>2?alvo:null);},0);
  };

  /* Serviços no MESMO ponto viram uma bolinha só, e a conta do setor
     deixa de bater com o que se vê: no setor 259, 11 vazamentos
     desenhavam 8 bolinhas. Acontece porque a biblioteca de endereços
     dá a mesma coordenada para dois serviços do mesmo imóvel, ou do
     mesmo número.

     Então quem divide ponto é aberto num anel — `gi` é a posição no
     anel e `gn` quantos são. O afastamento é aplicado na câmera, em
     pixels de TELA: em unidades do mapa ele sumiria quando o mapa
     está inteiro na tela, que é justamente quando mais se empilha. */
  const pontos=useMemo(()=>{
    const lista=visiveis
      .filter(o=>o.la!==undefined&&(!setorSel||o.sf===setorSel))
      .sort((a,b)=>(a.fora?1:0)-(b.fora?1:0));
    const grupo=new Map();
    lista.forEach(o=>{const k=o.la+","+o.lo;grupo.set(k,(grupo.get(k)||0)+1);});
    const visto=new Map();
    return lista.map(o=>{
      const k=o.la+","+o.lo, i=visto.get(k)||0;
      visto.set(k,i+1);
      return {...o,gi:i,gn:grupo.get(k)};
    });
  },[visiveis,setorSel]);

  const detalhe=useMemo(()=>{
    if(!setorSel)return null;
    const lista=visiveis.filter(o=>o.sf===setorSel),m=new Map();
    lista.forEach(o=>{const v=m.get(o.tss)||{n:0,fora:0};v.n++;if(o.fora)v.fora++;m.set(o.tss,v);});
    return {lista,servicos:[...m.entries()].map(([tss,v])=>({tss,...v})).sort((a,b)=>b.n-a.n)};
  },[visiveis,setorSel]);

  const mostrarDica=(ev,html)=>setDica({x:ev.clientX,y:ev.clientY,html});

  if(erro) return <div style={{padding:40,textAlign:"center",color:C.red}}>
    Não consegui buscar as coordenadas: {erro}
    <div style={{color:C.textDim,fontSize:12.5,marginTop:8}}>
      Se a mensagem fala em <code>v_pendente_mapa</code>, é o <code>sql/mapa_ocorrencias.sql</code> que ainda não rodou.
    </div></div>;
  if(!coords) return <div style={{padding:60,textAlign:"center",color:C.textDim}}>Carregando o mapa…</div>;

  const totalFora=base.filter(o=>o.fora).length;
  const cabecalho=(t)=><div style={{fontSize:11,fontWeight:800,letterSpacing:"0.08em",textTransform:"uppercase",
    color:C.textDim,padding:"11px 13px 9px",borderBottom:`1px solid ${C.border}`}}>{t}</div>;
  const painel={background:C.card,border:`1px solid ${C.border}`,borderRadius:12,overflow:"hidden"};
  const item=(ativo)=>({display:"flex",alignItems:"flex-start",gap:8,width:"100%",textAlign:"left",
    padding:"7px 13px",border:"none",borderBottom:`1px solid ${C.border}`,cursor:"pointer",
    font:"inherit",fontSize:12.5,lineHeight:1.3,background:ativo?C.sideActive:"transparent",
    color:ativo?C.accent:C.text,fontWeight:ativo?700:400});

  return <div>
    {/* o fundo escuro da janela. Clicar fora NÃO fecha: fechar aqui é
        sair da aba e perder o ponto do mapa em que se estava, e isso não
        pode acontecer por um clique que errou a borda. Fecha o botão e o Esc. */}
    <div style={{position:"fixed",inset:0,zIndex:1300,background:"rgba(0,0,0,0.62)"}}/>
    <div data-mapa-grande="1" style={{position:"fixed",top:"2vh",bottom:"2vh",left:"1.5vw",right:"1.5vw",zIndex:1301,
        display:"grid",gridTemplateColumns:"240px minmax(0,1fr) 260px",gap:12,alignItems:"start",padding:12,
        background:C.bg,border:`1px solid ${C.border}`,borderRadius:14,boxShadow:"0 24px 80px rgba(0,0,0,0.6)"}}>
      {/* os números da carteira e as famílias */}
      <div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0,maxHeight:"calc(96vh - 26px)"}}>
      <div style={{...painel,flex:"none",padding:"10px 13px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:"8px 10px"}}>
        {[["serviços",base.length,C.text],
          ["fora do prazo",totalFora,C.red],
          ["setores com serviço",new Set(base.map(o=>o.sf)).size,C.text],
          ["com ponto no mapa",comPino,C.text]].map(([rot,v,cor])=>
          <div key={rot}><div style={{fontSize:19,fontWeight:800,lineHeight:1.1,color:cor,fontFamily:FONTE_NUM}}>{v}</div>
            <div style={{fontSize:11,color:C.textMuted}}>{rot}</div></div>)}
      </div>
      <div style={{...painel,flex:"1 1 auto",minHeight:0,display:"flex",flexDirection:"column"}}>
        {cabecalho("Famílias")}
        <div style={{overflow:"auto",minHeight:0}}>
          <button onClick={()=>{setFamSel(null);setSetorSel(null);setTimeout(()=>enquadrar(null),0);}}
            style={item(!famSel)}>
            <span style={{flex:1}}>Todas as famílias</span>
            <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{soFora?totalFora:base.length}</span>
            <span style={{minWidth:26,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{soFora?"":(totalFora||"")}</span>
          </button>
          {familias.map(f=><button key={f.nome} onClick={()=>f.n&&escolherFamilia(f.nome)}
            style={{...item(famSel===f.nome),opacity:f.n?1:0.4,cursor:f.n?"pointer":"default"}}>
            <span style={{flex:1,overflowWrap:"anywhere"}}>{f.nome}</span>
            <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{f.n}</span>
            <span style={{minWidth:26,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{soFora?"":(f.fora||"")}</span>
          </button>)}
        </div>
      </div>
      </div>

      {/* mapa */}
      <div style={{...painel,padding:10}}>
        <div style={{display:"flex",alignItems:"center",gap:7,flexWrap:"wrap",marginBottom:8}}>
          <button onClick={()=>{camRef.current.k=Math.min(RUAS_ZOOM_MAX,camRef.current.k*1.4);aplicarCamera();}} style={btnTiny}>＋</button>
          <button onClick={()=>{camRef.current.k=Math.max(1,camRef.current.k*0.71);aplicarCamera();}} style={btnTiny}>－</button>
          {/* Com um setor aberto, o botão deixa de ser "reenquadrar" e
              passa a ser a saída — em destaque, porque a tela está num
              recorte e precisa dizer como se volta dele. Esc faz o
              mesmo. */}
          {setorSel
            ?<button onClick={voltarAoMapa}
               style={{...btnTiny,background:C.accentBg,borderColor:"rgba(59,130,246,0.45)",color:C.accent,fontWeight:700}}>
               ← Voltar ao mapa todo</button>
            :<button onClick={()=>enquadrarFamilia()} style={btnTiny}>Reenquadrar</button>}
          <label style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:12.5,color:C.textMuted,
            cursor:"pointer",userSelect:"none",padding:"4px 10px",border:`1px solid ${C.border}`,borderRadius:7}}>
            <input type="checkbox" checked={soFora} onChange={e=>{setSoFora(e.target.checked);setSetorSel(null);}}/>
            só fora do prazo
          </label>
          <span style={{marginLeft:"auto",fontSize:11.5,color:C.textDim}}>
            {setorSel?`setor ${setorSel} em foco · Esc volta ao mapa todo`:"arraste para mover · roda do mouse ou pinça para aproximar"}</span>
          <button onClick={fecharGrande} title="Fecha o mapa e volta para o Pendente (Esc)"
            style={{...btnTiny,fontSize:12,padding:"4px 12px",color:C.text}}>✕ Fechar</button>
        </div>
        {/* userSelect:"none" porque arrastar o mapa é arrastar o mouse
            com o botão preso, e o navegador entende isso como seleção
            de texto: os rótulos dos setores saíam grifados de azul. */}
        <div ref={vpRef} onPointerLeave={()=>setDica(null)}
          style={{position:"relative",overflow:"hidden",borderRadius:10,background:C.bg,
            height:"calc(96vh - 118px)",touchAction:"none",cursor:"grab",
            userSelect:"none",WebkitUserSelect:"none",MozUserSelect:"none"}}>
          <svg ref={svgRef} preserveAspectRatio="xMidYMid meet" style={{display:"block",width:"100%",height:"100%"}}
            onClick={e=>{if(e.target===e.currentTarget&&!camRef.current.mexeu&&setorSel)voltarAoMapa();}}>
            {MAPA_SETORES.setores.map(s=>{
              const v=porSetor.get(s.setor),q=v?v.n:0,sel=setorSel===s.setor;
              return <polygon key={s.setor} data-setor={s.setor} data-sel={sel?"1":"0"}
                points={s.pontos.map(p=>p[0]+","+p[1]).join(" ")}
                fill={faixa(q)} stroke={sel?C.accent:MAPA_TRACO}
                opacity={setorSel&&!sel?0.2:1} style={{cursor:"pointer"}}
                onClick={()=>{if(!camRef.current.mexeu)escolherSetor(s.setor);}}
                onPointerEnter={e=>mostrarDica(e,{tipo:"setor",setor:s.setor,v})}
                onPointerLeave={()=>setDica(null)}/>;
            })}
            {/* as ruas: por cima do fundo dos setores, por baixo dos pontos.
                Não recebem clique nem mouse — quem responde continua
                sendo o setor embaixo delas. */}
            <g ref={ruasGRef} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{pointerEvents:"none"}}>
              {[3,2,1,0].map(c=><path key={c} data-c={c} stroke={RUAS_COR[c]} strokeWidth={RUAS_TRACO[c]}
                vectorEffect="non-scaling-stroke"/>)}
              <g data-nomes="1" fill="#eef2f7" stroke="#0b1220" strokeLinejoin="round" paintOrder="stroke"
                fontWeight={600} style={{fontFamily:FONTE_UI}}/>
            </g>
            {pontos.map((o,i)=>{
              const [bx,by]=proj(o.la,o.lo);
              return <circle key={i} data-os="1" data-fora={o.fora?"1":"0"}
                data-bx={bx.toFixed(2)} data-by={by.toFixed(2)} data-gi={o.gi} data-gn={o.gn}
                cx={bx.toFixed(2)} cy={by.toFixed(2)}
                fill={o.fora?C.red:C.green} stroke={C.bg} style={{cursor:"pointer"}}
                onClick={()=>{if(!camRef.current.mexeu)escolherSetor(o.sf);}}
                onPointerEnter={e=>mostrarDica(e,{tipo:"os",os:o})}
                onPointerLeave={()=>setDica(null)}/>;
            })}
            {MAPA_SETORES.setores.map(s=>{
              const v=porSetor.get(s.setor),q=v?v.n:0;
              const sel=setorSel===s.setor;
              return <text key={s.setor} data-setor={s.setor} data-cheio={q?"1":"0"} data-sel={sel?"1":"0"}
                x={s.cx} y={s.cy} textAnchor="middle" fontWeight={700}
                fill={sel?C.accent:C.textMuted} opacity={setorSel&&!sel?0.35:1}
                stroke={C.bg} strokeLinejoin="round" paintOrder="stroke" style={{pointerEvents:"none"}}>
                {q?s.setor+" · "+q:s.setor}</text>;
            })}
          </svg>
        </div>
        <div style={{display:"flex",gap:16,flexWrap:"wrap",marginTop:9,fontSize:11.5,color:C.textMuted}}>
          <span><i style={{display:"inline-block",width:9,height:9,borderRadius:"50%",background:C.green,marginRight:5}}/>dentro do prazo</span>
          <span><i style={{display:"inline-block",width:9,height:9,borderRadius:"50%",background:C.red,marginRight:5}}/>fora do prazo</span>
          <span style={{display:"inline-flex",alignItems:"center",gap:4}}>quantidade por setor
            {MAPA_FUNDO.map(c=><u key={c} style={{width:17,height:10,display:"inline-block",background:c,border:`1px solid ${MAPA_TRACO}`,textDecoration:"none"}}/>)}
          </span>
          {/* o crédito é exigência da licença do OpenStreetMap */}
          {ruasOk===true&&<span style={{marginLeft:"auto",color:C.textDim}}>aproxime para ver as ruas · ruas{" "}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer"
              style={{color:C.textDim}}>© OpenStreetMap</a></span>}
          {ruasOk===false&&<span style={{marginLeft:"auto",color:C.amber||C.textDim}}>as ruas não carregaram — recarregue a página</span>}
        </div>
      </div>

      {/* setores — e, na janela, o que há no setor aberto vem aqui em
          cima: embaixo da grade ele ficaria escondido atrás da janela */}
      <div style={{display:"flex",flexDirection:"column",gap:12,minWidth:0,maxHeight:"calc(96vh - 26px)"}}>
      {detalhe&&<div style={{...painel,flex:"0 1 auto",minHeight:0,display:"flex",flexDirection:"column"}}>
        <div style={{padding:"10px 13px",borderBottom:`1px solid ${C.border}`}}>
          <b style={{fontSize:14}}>Setor {setorSel}</b>
          <span style={{display:"block",color:C.textMuted,fontSize:12}}>
            {detalhe.lista.length} serviço{detalhe.lista.length===1?"":"s"}{famSel?` · ${famSel}`:""}
            {detalhe.lista.filter(o=>o.la===undefined).length?` · ${detalhe.lista.filter(o=>o.la===undefined).length} sem ponto`:""}</span>
        </div>
        <div style={{overflow:"auto",maxHeight:"34vh"}}>
          {detalhe.servicos.map(sv=><div key={sv.tss} style={{display:"flex",gap:8,alignItems:"flex-start",
            padding:"6px 13px",borderBottom:`1px solid ${C.border}`,fontSize:12.5,lineHeight:1.3}}>
            <span style={{flex:1,overflowWrap:"anywhere"}}>{sv.tss}</span>
            <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{sv.n}</span>
            <span style={{minWidth:22,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{sv.fora||""}</span>
          </div>)}
        </div>
      </div>}
      <div style={{...painel,flex:"1 1 auto",minHeight:0,display:"flex",flexDirection:"column"}}>
        {cabecalho("Setores")}
        <div style={{overflow:"auto",minHeight:0}}>
          {[...porSetor.entries()].sort((a,b)=>b[1].n-a[1].n||a[0].localeCompare(b[0])).map(([sf,v])=>
            <button key={sf} onClick={()=>escolherSetor(sf)} style={item(setorSel===sf)}>
              <span style={{width:10,height:10,borderRadius:2,flex:"none",marginTop:3,background:faixa(v.n),border:`1px solid ${MAPA_TRACO}`}}/>
              <span style={{flex:1}}>Setor {sf}</span>
              <span style={{fontWeight:700,fontFamily:FONTE_NUM}}>{v.n}</span>
              <span style={{minWidth:24,textAlign:"right",color:C.red,fontSize:11.5,fontFamily:FONTE_NUM}}>{v.fora||""}</span>
            </button>)}
          {!porSetor.size&&<div style={{padding:"12px 13px",color:C.textDim,fontSize:12.5}}>Nenhum serviço nesse filtro.</div>}
        </div>
      </div>
      </div>
    </div>

    {dica&&<div style={{position:"fixed",zIndex:1500,pointerEvents:"none",maxWidth:300,
      left:Math.min(dica.x+16,(typeof window!=="undefined"?window.innerWidth:1200)-312),
      top:Math.min(dica.y+16,(typeof window!=="undefined"?window.innerHeight:800)-170),
      background:C.card,border:`1px solid ${C.border}`,borderRadius:10,padding:"9px 11px",
      fontSize:12.5,lineHeight:1.45,boxShadow:"0 8px 28px rgba(0,0,0,0.5)"}}>
      {dica.html.tipo==="setor"
        ?<><b style={{display:"block"}}>Setor {dica.html.setor}</b>
           {famSel&&<span style={{display:"block",color:C.textDim}}>{famSel}</span>}
           {(dica.html.v?.n)||0} serviço{(dica.html.v?.n)===1?"":"s"}
           {dica.html.v?.fora?<span style={{color:C.red}}> · {dica.html.v.fora} fora do prazo</span>:null}
           <span style={{display:"block",color:C.textDim}}>clique para abrir a lista</span></>
        :<><b style={{display:"block"}}>{dica.html.os.tss}</b>
           <span style={{display:"block",color:C.textDim}}>{dica.html.os.fam}</span>
           {dica.html.os.end}
           <span style={{display:"block",color:C.textDim}}>{dica.html.os.bairro} · setor {dica.html.os.sf}</span>
           <span style={{display:"inline-block",marginTop:4,padding:"1px 8px",borderRadius:99,fontSize:11,
             fontWeight:700,color:"#fff",background:dica.html.os.fora?C.red:C.green}}>
             {dica.html.os.residual||(dica.html.os.fora?"fora do prazo":"dentro do prazo")}</span>
           {dica.html.os.gn>1&&<span style={{display:"block",marginTop:4,color:C.textDim}}>
             um de {dica.html.os.gn} serviços neste mesmo ponto</span>}</>}
    </div>}
  </div>;
}


export default function App(){
  const [rawRows,setRawRows]=useState(null);
  const [excludedTSS,setExcludedTSS]=useState(new Set());
  const [sortBy,setSortBy]=useState("fora");
  const [updatedAt,setUpdatedAt]=useState(null);
  const [loading,setLoading]=useState(true);
  const [uploading,setUploading]=useState(false);
  const [toast,setToast]=useState("");
  const [dragOver,setDragOver]=useState(false);
  const [activeUnit,setActiveUnit]=useState("geral");
  const [sideCollapsed,setSideCollapsed]=useState(false);
  const [historico,setHistorico]=useState(null);
  const [entradaSerie,setEntradaSerie]=useState(null);   // v_entrada_serie; null = view não existe
  const [showGasModal,setShowGasModal]=useState(false);
  const [showProjecao,setShowProjecao]=useState(false);
  const [notas,setNotas]=useState([]);
  const [showNotas,setShowNotas]=useState(false);
  const [showOuvRodar,setShowOuvRodar]=useState(false);
  const [filtroNota,setFiltroNota]=useState(null);
  const [notaAberta,setNotaAberta]=useState(null);   // edicao vinda do modal de Notas
  const [buscaModal,setBuscaModal]=useState(null);   // {rows,familia} da OS pesquisada
  const [activeTab,setActiveTab]=useState("pendente");
  /* A REGIONAL À PARTE que está na tela (null = o polo, como sempre).
     `regDados[id]` = {rows, updatedAt, motivo, historico}. Ver
     REGIONAIS. */
  const [regional,setRegional]=useState(null);
  const [regDados,setRegDados]=useState({});
  // Dia da coluna Entradas. Começa em hoje: o robô do pendente roda de
  // hora em hora, então o que entrou de manhã já está lá.
  const [diaEntrada,setDiaEntrada]=useState(()=>diaISO(new Date()));
  const [entradasDia,setEntradasDia]=useState(null);   // linhas da os_entrada; null = tabela não existe
  const [entradaMin,setEntradaMin]=useState(null);     // piso do calendário, tirado do próprio dado
  // Veredito da última subida do robô. Serve para a tarja: sem ela, um
  // relatório recusado deixa a carteira parada no horário anterior sem
  // ninguém perceber — e carteira parada parece carteira certa.
  const [auditoria,setAuditoria]=useState(null);

  const [sess,setSess]=useState(null);          // sessão do Supabase Auth (só a aba Produção usa)
  /* O VISUAL (novo para todos desde 10/12/2026; ver `visualDaqui`;
     a coluna `perfis.visual_novo` foi o ensaio e não decide mais
     nada). A troca é chamada AQUI,
     no corpo, e não num efeito: o `A()` (cor com transparência) lê a
     escolha na hora de desenhar, e os filhos desenham depois desta
     linha, na mesma passada. Num efeito, a primeira tela sairia com o
     brilho na cor antiga. A chamada só troca dois atributos da
     página, e repetir não custa nada. */
  const visualNovo=VISUAL_DAQUI;
  const [tema,setTemaCru]=useState(lerTema);
  const setTema=t=>{setTemaCru(t);try{localStorage.setItem("pt-tema",t);}catch{}};
  aplicarVisual(visualNovo,tema);

  /* ⚠ O TOKEN TEM DE SER RENOVADO PARA LER, NÃO SÓ PARA GRAVAR —
     e foi isso que fez a tela parar de se atualizar sozinha.

     *(Bryan, 07/12/2026: "a página de pendente não está mais
     atualizando automaticamente, o usuário está tendo que relogar".)*

     Até 04/12 as leituras iam com a chave anônima, que não vence
     nunca. Nesse dia elas passaram a ir com o token de quem entrou,
     para dar para fechar as tabelas ao anônimo — e o token do
     Supabase dura UMA HORA. O `tokenFresco` existia desde outubro,
     mas só era chamado antes de GRAVAR, porque gravar era a única
     coisa que precisava de login. Então, passada a hora, o vigia
     perguntava ao banco de minuto em minuto e levava 401 em todas:
     `pend` vinha nulo, a comparação nunca disparava e a página
     **ficava parada para sempre, sem uma palavra na tela**. Quem
     recarregava não entrava, porque o token guardado também estava
     vencido — e aí só restava sair e entrar de novo. Numa tela de
     parede, isso quer dizer um humano por hora.

     O conserto é renovar antes de LER também. O `tokenFresco` já
     renova só quando falta menos de um minuto, já evita duas
     renovações ao mesmo tempo e já reescreve o cabeçalho das 34
     consultas. O que faltava era chamá-lo aqui.

     E se a renovação falhar de verdade (refresh_token revogado,
     senha trocada), a tela DIZ e manda para o login, em vez de ficar
     viva mostrando um retrato velho. */
  const sessRef=useRef(null);
  sessRef.current=sess;
  const tokenValido=useCallback(async()=>{
    const s=sessRef.current;
    if(!s?.refresh_token) return !!s?.access_token;
    try{ await tokenFresco(s); return true; }
    catch{
      usarSessao(null);saveSess(null);setSess(null);
      flash("Sua sessão expirou — entre de novo.");
      return false;
    }
  },[]);

  /* ESTES TRÊS TAMBÉM ESPERAM O TOKEN. Eles rodam na abertura da
     página, antes de a carteira chegar, e por isso eram justamente os
     que saíam com o token vencido e voltavam 401 — medido num
     navegador, com a sessão expirada montada de propósito: três
     consultas com o token velho, e nenhuma delas tentada de novo
     depois, porque rodam uma vez só. A tarja da auditoria e a data da
     entrada mais antiga simplesmente não apareciam. (07/12/2026) */
  useEffect(()=>{if(!sess?.access_token)return;let vivo=true;
    (async()=>{
      if(!await tokenValido()||!vivo) return;
      try{const m=await fetchEntradaMaisAntiga();if(vivo)setEntradaMin(m);}catch{}
      try{const a=await fetchUltimaAuditoria();if(vivo)setAuditoria(a);}catch{}
    })();
    return()=>{vivo=false;};
  },[sess?.access_token,tokenValido]);
  useEffect(()=>{
    if(!diaEntrada){setEntradasDia(null);return;}
    let vivo=true;
    (async()=>{
      if(!await tokenValido()||!vivo) return;
      try{const e=await fetchEntradasDoDia(diaEntrada);if(vivo)setEntradasDia(e);}
      catch{if(vivo)setEntradasDia(null);}})();
    return()=>{vivo=false;};
  /* `updatedAt` ENTRA AQUI, e não é enfeite. Antes a dependência era
     só a data, então a coluna Entradas era lida UMA vez — na abertura
     da aba — e congelava ali, enquanto a carteira ao lado continuava
     se atualizando sozinha pelo vigia do `pendente_meta`.

     Em 30/11/2026 o Bryan abriu ~30 vazamentos de manhã, viu os
     serviços aparecerem na tabela e a coluna Entradas marcando 1. O
     banco estava certo: 47 vazamentos e 165 entradas no dia. A tela
     mostrava o retrato das 07:00 — 1 e 9 —, que é a hora em que ele
     tinha aberto a página. Número velho ao lado de número novo, sem
     nada dizendo qual era qual.

     Amarrando no `updatedAt`, as entradas são relidas toda vez que a
     carteira é relida, e as duas colunas passam a falar do mesmo
     instante. (30/11/2026) */
  },[diaEntrada,updatedAt,tokenValido]);

  /* Contagem por família e por TSS, já na unidade da lateral e com as
     mesmas TSS que a tabela mostra — senão a coluna contaria o que as
     outras não contam. `fora` são entradas de família que não tem linha
     na tabela porque nada dela está aberto hoje; aparecem no total do
     cabeçalho e ficariam invisíveis sem esse aviso. */
  /* O FILTRO DA COLUNA ENTRADAS, NUMA FUNÇÃO SÓ. Ele era escrito aqui
     dentro, e a planilha de entradas precisava do mesmo — duas cópias
     seriam duas contas que um dia discordam, e a planilha existe para
     defender o número da tela. Agora as duas chamam esta. (26/11/2026) */
  const filtrarEntrada=useCallback((e)=>{
    const atcAlvo=(UNITS.find(u=>u.id===activeUnit)||UNITS[0]).atc;
    if(atcAlvo===null?!VALID_ATCS.includes(Number(e.atc)):Number(e.atc)!==atcAlvo) return false;
    const tss=String(e.tss||"").trim();
    return familiaTssVisivel(e.familia,tss)&&!excludedTSS.has(tss);
  },[activeUnit,excludedTSS]);

  const entradaInfo=useMemo(()=>entradasDia?contarEntradas(entradasDia,filtrarEntrada):null,[entradasDia,filtrarEntrada]);

  /* {ini,fim} do modal da planilha de entradas, ou null. Vive aqui em
     cima porque dois lugares o abrem: o botão ao lado da coluna
     Entradas e o modal de variação do gráfico. */
  const [planilhaEntradas,setPlanilhaEntradas]=useState(null);
  const abrirPlanilhaEntradas=useCallback((ini,fim)=>setPlanilhaEntradas({ini,fim:fim||ini}),[]);
  const [desde,setDesde]=useState("");        // "a carteira desta data para frente" (AAAA-MM-DD)
  const [entrada,setEntrada]=useState(null);  // {osSet,primeiroDia} das OS que entraram a partir de `desde`
  const [buscandoDesde,setBuscandoDesde]=useState(false);


  const [showLogin,setShowLogin]=useState(false);
  const [showAdmin,setShowAdmin]=useState(false);
  /* `null` = ainda conferindo a sessão guardada. Sem este estado, quem
     já está logado veria a tela de login PISCAR a cada carregamento,
     porque o perfil só chega depois de uma ida ao servidor. */
  const [restaurando,setRestaurando]=useState(true);
  const [avisoLogin,setAvisoLogin]=useState("");   // o que a volta do e-mail tem a dizer na tela de login
  const inputRef=useRef();
  // Ref própria do botão do cabeçalho: quando não há pendente nenhum, a
  // área de arrastar também está na tela, e duas <input> na mesma ref
  // fariam o botão abrir a outra — e pular a confirmação.
  const impRef=useRef();

  // Retoma a sessão salva. O access_token dura 1h; se venceu, renova pelo
  // refresh_token — senão o usuário teria que logar de novo a cada hora.
  useEffect(()=>{(async()=>{
    /* A VOLTA DO E-MAIL DE CONFIRMAÇÃO (27/12/2026): o link do e-mail
       traz a pessoa de volta com a sessão depois do "#" do endereço.
       Vem ANTES da sessão guardada — a aba é nova, não há o que
       retomar — e o "#" é limpo na hora, para um F5 não repetir nem
       deixar o token à vista no endereço. Link vencido ou já usado
       vira uma frase na tela de login, não uma tela em branco. */
    const volta=lerRetornoDoEmail(window.location.hash);
    if(volta){
      try{ window.history.replaceState(null,"",window.location.pathname+window.location.search); }catch{}
      if(volta.erro){ setAvisoLogin(volta.erro); }
      else{
        usarSessao(volta.sessao.access_token);
        const perfil=await fetchPerfil(volta.sessao.access_token);
        if(perfil){ const nova={...volta.sessao,perfil}; saveSess(nova); setSess(nova); setRestaurando(false);
          flash("E-mail confirmado. Bem-vindo, "+(perfil.nome||perfil.email)); return; }
        usarSessao(null); setAvisoLogin("O e-mail foi confirmado, mas não consegui abrir a conta agora. Entre com o seu e-mail e a sua senha.");
      }
    }
    const s=loadSess();
    if(!s?.refresh_token){setRestaurando(false);return;}
    let tok=s.access_token;
    if(!s.expires_at||s.expires_at*1000<Date.now()+60000){
      const novo=await authRefresh(s.refresh_token);
      if(!novo?.access_token){saveSess(null);setRestaurando(false);return;}
      tok=novo.access_token;
      s.access_token=novo.access_token;s.refresh_token=novo.refresh_token;s.expires_at=novo.expires_at;
    }
    usarSessao(tok);   // antes do fetchPerfil, não depois
    const perfil=await fetchPerfil(tok);
    /* PELA LISTA, como na tela de login. Esta cópia ficou para trás
       quando eu consertei a de lá, e é o mesmo defeito: ela não
       conhece `pode_convias` nem `admin`, então quem fosse liberado
       só para uma dessas duas era DESLOGADO ao recarregar a página,
       sem mensagem nenhuma — a sessão era apagada aqui dentro.
       Regra copiada é regra que diverge, e divergiu. (04/12/2026) */
    /* ENTRAR NÃO DEPENDE MAIS DE PERMISSÃO NENHUMA. Antes, perfil sem
       nada marcado tinha a sessão APAGADA aqui dentro, calado — foi
       assim que eu deixei o Bryan de fora da própria aba Admin. Agora
       quem tem conta entra e vê a Pendente; as outras abas é que
       dependem de permissão.
         (Bryan, 04/12/2026: "caso ela não tenha, ela pode fazer o
          cadastro, apenas login e senha, mas enxergará apenas a aba
          pendente") */
    if(!perfil){saveSess(null);setRestaurando(false);return;}
    const atual={...s,perfil};
    saveSess(atual);setSess(atual);setRestaurando(false);
  })();},[]);

  const entrar=useCallback(s=>{usarSessao(s.access_token);saveSess(s);setSess(s);setShowLogin(false);
    /* SEMPRE NA PENDENTE. Quem tinha Produção caía direto nela, de um
       tempo em que a Produção era a única coisa atrás do login. Hoje
       a Pendente é a aba que todo mundo tem, e cair sempre no mesmo
       lugar é o que faz a tela ser previsível.
       (Bryan, 04/12/2026) */
    setActiveTab("pendente");
    flash("Bem-vindo, "+(s.perfil?.nome||s.perfil?.email));},[]);
  /* SAIR APAGA A CARTEIRA GUARDADA NO NAVEGADOR. O `sabesp-cache-v2`
     é a carteira inteira — endereço, nome do titular, tudo — e ficava
     no disco depois do logout. Com o site todo atrás de login desde
     04/12 justamente para proteger uma máquina compartilhada, deixar
     a cópia lá contradizia a própria mudança. (07/12/2026) */
  const sair=useCallback(()=>{
    usarSessao(null);saveSess(null);setSess(null);setRawRows(null);
    usarNotasDe(null);setRegional(null);setRegDados({});
    try{localStorage.removeItem("sabesp-cache-v2");}catch{}
    setActiveTab("pendente");flash("Sessão encerrada");
  },[]);

  const flash=(msg)=>{setToast(msg);setTimeout(()=>setToast(""),4000);};
  const saveFilters=useCallback((excSet,sort,unit)=>{saveLocal({excluded:[...excSet],sortBy:sort,activeUnit:unit});},[]);


  /* A CARGA SÓ COMEÇA DEPOIS DO LOGIN, e isso é o que permite fechar
     as tabelas para o anônimo depois. Antes ela disparava no instante
     em que a página abria — com a chave anônima, porque ainda não
     havia sessão —, e seguia assim a sessão inteira: entrar não
     refazia a busca. Fechado o anônimo, a carteira viria vazia e a
     tela diria "Carregando dados do Supabase…" para sempre.
     `sess?.access_token` na dependência faz a busca acontecer quando
     o token chega, e de novo se a pessoa trocar de conta.
     (04/12/2026) */
  useEffect(()=>{if(!sess?.access_token)return;(async()=>{
    /* O token guardado pode estar vencido: a aba foi recarregada
       depois de uma hora parada. Sem renovar aqui, a carteira nunca
       chega e a tela fica em "Carregando dados do Supabase…" — que foi
       o que fez a equipe sair e entrar de novo. (07/12/2026) */
    if(!await tokenValido())return;
    const local=loadLocal();
    if(local){if(local.excluded?.length>0)setExcludedTSS(new Set(local.excluded));if(local.sortBy)setSortBy(local.sortBy);if(local.activeUnit)setActiveUnit(local.activeUnit);}
    let loaded=false;
    // a régua primeiro: sem ela, aplicarPrazoIsap devolve as linhas
    // intactas e a tela mostraria o prazo do GEOCALL por um instante,
    // piscando de verde para vermelho quando a régua chegasse
    await carregarReguaIsap();
    /* Carteira INCOMPLETA no servidor (ver fetchRows) não entra no
       lugar da última completa, nem vai para o cache: prefere-se o
       cache, que está velho mas inteiro. Só não havendo cache nenhum
       é que a parcial aparece — e nos dois casos o vigia é avisado
       para ler de novo no próximo minuto, sem esperar o robô mexer no
       `pendente_meta`. (08/12/2026) */
    let parcial=null;
    try{const data=await fetchRows();
      if(data.incompleta){parcial=data;vigia.current.forcar=true;}
      else if(data.rows?.length>0){setRawRows(aplicarPrazoIsap(data.rows));setUpdatedAt(data.updatedAt);cacheRows(data.rows,data.updatedAt);loaded=true;}
    }catch(e){flash("Erro Supabase: "+e.message);}
    if(!loaded){const cached=loadCache();
      if(cached?.rows?.length>0){setRawRows(aplicarPrazoIsap(cached.rows));setUpdatedAt(cached.updatedAt);
        flash(parcial?avisoIncompleta(parcial)+" Mostrando a última completa.":"Usando dados em cache");}
      else if(parcial?.rows?.length>0){setRawRows(aplicarPrazoIsap(parcial.rows));setUpdatedAt(parcial.updatedAt);
        flash(avisoIncompleta(parcial)+" Os números desta tela estão parciais.");}}
    try{const hist=await fetchHistorico();if(hist?.length>0)setHistorico(hist);}catch(e){console.warn("Historico indisponivel:",e.message);}
    try{const es=await fetchEntradaSerie();if(es?.length>0)setEntradaSerie(es);}catch{}
    // Nota indisponivel nao derruba a tela, mas tambem nao pode
    // passar por "nenhuma nota": o menu some e ninguem desconfia.
    try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas indisponiveis:",e.message);}
    setLoading(false);
  })();},[sess?.access_token,tokenValido]);

  const handleFile=useCallback(async(file)=>{
    if(!file)return;
    if(!sess?.perfil?.pode_importar){flash("Erro: importar o pendente exige login com permissão");return;}
    setUploading(true);
    try{flash("Processando arquivo...");const all=await parseFile(file);
      const limpas=all.map(sanitize);
      const filtered=limpas.filter(r=>VALID_ATCS.includes(Number(r["ATC"]))&&!EXCLUDED_TSS.includes(String(r["TSS"]||"").trim()));
      setRawRows(filtered);setExcludedTSS(new Set());const now=new Date().toISOString();setUpdatedAt(now);
      cacheRows(filtered,now);saveFilters(new Set(),sortBy,activeUnit);
      const H=authHeaders(await tokenFresco(sess));
      flash("Conferindo o arquivo...");
      const veredito=await conferirLote(filtered,H);
      await registrarAuditoria(veredito,H);
      if(veredito.ok===false){
        setAuditoria({veredito:"recusado",motivo:veredito.motivo,momento:new Date().toISOString(),total:veredito.total});
        throw new Error("arquivo recusado — "+veredito.motivo+". A carteira ficou como estava.");
      }
      flash("Enviando "+filtered.length+" OS...");const result=await uploadRows(filtered,H);
      setUpdatedAt(result.updatedAt);cacheRows(filtered,result.updatedAt);
      /* AS REGIONAIS À PARTE, do MESMO arquivo, depois do polo — e só
         se o polo passou na conferência (arquivo recusado não serve
         para ninguém). Só as que a conta vê; o banco confere de novo
         (Importar + a caixinha). Falha aqui não desfaz o polo, e a
         mensagem diz as duas coisas. */
      let msg="Pendente atualizado ✓ ("+result.count+" OS)";
      for(const reg of REGIONAIS.filter(r=>veRegional(sess.perfil,r))){
        const linhas=limpas.filter(r=>linhaDaRegional(r,reg));
        flash(msg+" · enviando "+reg.label+"...");
        const ir=await importarRegional(reg,linhas,H,file.name);
        if(ir.n!=null){ msg+=" · "+reg.label+" ✓ ("+ir.n+")"; lerRegional(reg.id,true); }
        else if(ir.vazio) msg+=" · "+reg.label+": o arquivo não tem serviço do ATO "+reg.ato+" (ficou como estava)";
        else msg+=" · ⚠ "+reg.label+" NÃO gravada: "+ir.erro;
      }
      flash(msg);
    }catch(e){flash("Erro: "+e.message);}setUploading(false);
  },[saveFilters,sortBy,activeUnit,sess]);

  const toggleTSS=useCallback(tss=>{setExcludedTSS(prev=>{const n=new Set(prev);n.has(tss)?n.delete(tss):n.add(tss);saveFilters(n,sortBy,activeUnit);return n;});},[saveFilters,sortBy,activeUnit]);
  const toggleAllTSS=useCallback((names,on)=>{setExcludedTSS(prev=>{const n=new Set(prev);names.forEach(nm=>on?n.delete(nm):n.add(nm));saveFilters(n,sortBy,activeUnit);return n;});},[saveFilters,sortBy,activeUnit]);
  const doSort=useCallback(key=>{setSortBy(key);saveFilters(excludedTSS,key,activeUnit);},[saveFilters,excludedTSS,activeUnit]);
  const switchUnit=useCallback(id=>{setActiveUnit(id);saveFilters(excludedTSS,sortBy,id);if(regional)trocarVista(null);},[saveFilters,excludedTSS,sortBy,regional]);

  const currentUnit=UNITS.find(u=>u.id===activeUnit)||UNITS[0];
  /* ── A VISTA: o polo ou uma regional à parte ──
     Tudo o que a aba Pendente desenha sai daqui. Na regional as linhas
     são as da `regional_os` e NENHUMA conta do polo as vê: o Geral, as
     unidades da lateral, o Mapa e o resto continuam lendo `rawRows`. */
  const regionaisVisiveis=useMemo(()=>REGIONAIS.filter(r=>veRegional(sess?.perfil,r)),[sess?.perfil]);
  const regAtual=regional?regionaisVisiveis.find(r=>r.id===regional)||null:null;
  const emRegional=!!regAtual;
  const dadosReg=emRegional?(regDados[regAtual.id]||{}):null;
  const linhasVista=emRegional?(dadosReg.rows||null):rawRows;
  const updatedVista=emRegional?dadosReg.updatedAt:updatedAt;
  const labelVista=emRegional?regAtual.label:currentUnit.label;
  /* TROCAR DE VISTA. As notas mudam de tabela (`usarNotasDe`) e são
     relidas: a nota do polo não pode aparecer em Santo Amaro, nem o
     contrário. A escolha fica no navegador (`pt-regional`), para a TV
     que mostra a regional voltar nela depois de um F5. */
  const trocarVista=useCallback(async id=>{
    usarNotasDe(id);
    setRegional(id);
    setActiveTab("pendente");
    setBuscaModal(null);setShowNotas(false);setNotaAberta(null);setShowProjecao(false);
    try{id?localStorage.setItem("pt-regional",id):localStorage.removeItem("pt-regional");}catch{}
    setNotas([]);
    try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}
  },[]);

  /* A CARGA DA REGIONAL, para cada uma que a conta vê — a lateral mostra
     os números dela mesmo com o polo na tela. Lê de novo a cada minuto
     só se a `regional_meta` mudou: são duas consultas minúsculas por
     minuto, como o vigia do polo. */
  const lerRegional=useCallback(async(id,comHistorico)=>{
    try{
      const d=await fetchRegional(id);
      if(d.incompleta){ setRegDados(m=>({...m,[id]:{...(m[id]||{}),aviso:avisoIncompleta(d)}})); return; }
      const rows=d.rows?aplicarPrazoIsap(d.rows):null;
      const hist=comHistorico?await fetchRegionalHistorico(id):undefined;
      setRegDados(m=>({...m,[id]:{...(m[id]||{}),rows,updatedAt:d.updatedAt||null,motivo:d.motivo||null,aviso:null,
        ...(hist!==undefined?{historico:hist}:{})}}));
    }catch(e){
      setRegDados(m=>({...m,[id]:{...(m[id]||{}),motivo:m[id]?.rows?m[id].motivo:"erro",erro:String(e.message||e)}}));
    }
  },[]);
  const idsReg=regionaisVisiveis.map(r=>r.id).join(",");
  useEffect(()=>{
    if(!sess?.access_token||!idsReg) return;
    let vivo=true; const visto={};
    const ler=async(forcar)=>{
      if(!vivo||document.hidden) return;
      if(!await tokenValido()||!vivo) return;
      for(const id of idsReg.split(",")){
        let m=null;
        try{const r=await fetch(SUPABASE_URL+`/rest/v1/regional_meta?regional=eq.${id}&select=updated_at`,{headers:HEADERS});
          if(r.ok) m=(await r.json())[0]?.updated_at||"-";}catch{}
        if(forcar||(m&&m!==visto[id])){visto[id]=m;await lerRegional(id,true);}
      }
    };
    /* Volta à regional que estava na tela antes do F5 — só se a conta
       ainda a vê. */
    try{const sal=localStorage.getItem("pt-regional");if(sal&&idsReg.split(",").includes(sal))trocarVista(sal);}catch{}
    ler(true);
    const t=setInterval(()=>ler(false),60000);
    return()=>{vivo=false;clearInterval(t);};
  },[sess?.access_token,idsReg,tokenValido,lerRegional,trocarVista]);
  // Sem a caixinha (tirada no Admin, ou conta trocada), a vista volta ao polo.
  useEffect(()=>{if(regional&&!emRegional&&sess?.perfil)trocarVista(null);},[regional,emRegional,sess?.perfil,trocarVista]);

  /* A COLUNA ENTRADAS DA REGIONAL. Relida junto com a carteira dela
     (`updatedVista`), pelo mesmo motivo do polo em 30/11: número velho
     encostado em número novo, sem nada dizendo qual é qual. */
  const idVistaReg=emRegional?regAtual.id:null;
  const [entReg,setEntReg]=useState(null);   // {id,dia,linhas,inicio}; null = tabela não existe
  useEffect(()=>{
    if(!idVistaReg||!diaEntrada){setEntReg(null);return;}
    let vivo=true;
    (async()=>{
      if(!await tokenValido()||!vivo) return;
      try{
        const [linhas,inicio]=await Promise.all([fetchEntradasRegional(idVistaReg,diaEntrada),fetchEntradaRegionalInicio(idVistaReg)]);
        if(vivo) setEntReg(linhas?{id:idVistaReg,dia:diaEntrada,linhas,inicio}:null);
      }catch{if(vivo)setEntReg(null);}
    })();
    return()=>{vivo=false;};
  },[idVistaReg,diaEntrada,updatedVista,tokenValido]);
  /* Na regional não há unidade: toda linha anotada é dela. Passa pelas
     mesmas regras de família e serviço da tabela, e pelos serviços
     desmarcados. */
  const entradaInfoReg=useMemo(()=>{
    if(!entReg||entReg.id!==idVistaReg) return null;
    const info=contarEntradas(entReg.linhas,e=>{
      const tss=String(e.tss||"").trim();
      return familiaTssVisivel(e.familia,tss)&&!excludedTSS.has(tss);
    });
    return {...info,inicio:entReg.inicio,incompleto:!!entReg.inicio&&entReg.dia<=entReg.inicio};
  },[entReg,idVistaReg,excludedTSS]);

  /* O RELÓGIO DA TELA. A cada minuto: refaz o prazo das linhas do
     contrato (ver reaplicarPrazoIsap) e atualiza a idade da carteira.
     A cada cinco, força o texto dos minutos a acompanhar mesmo sem
     ninguém ter mudado de lado. Com a aba escondida não faz nada; ao
     voltar, o próximo minuto força, porque passou mais de cinco. */
  const [agoraMs,setAgoraMs]=useState(()=>Date.now());
  useEffect(()=>{
    let ultimo=Date.now();
    const t=setInterval(()=>{
      if(document.hidden) return;
      setAgoraMs(Date.now());
      const forca=Date.now()-ultimo>=5*60000;
      setRawRows(prev=>{
        const novo=reaplicarPrazoIsap(prev,forca);
        if(!novo) return prev;
        ultimo=Date.now();
        return novo;
      });
      // A mesma régua nas linhas das regionais.
      setRegDados(m=>{let mudou=false;const n={...m};
        for(const k of Object.keys(m)){const nv=reaplicarPrazoIsap(m[k]?.rows,forca);if(nv){n[k]={...m[k],rows:nv};mudou=true;}}
        return mudou?n:m;});
    },60000);
    return()=>clearInterval(t);
  },[]);

  const refresh=useCallback(async()=>{
    if(!await tokenValido())return;      // sem isto, o botão dá "Erro 401"
    try{flash("Atualizando...");const data=await fetchRows();
      if(data.incompleta){vigia.current.forcar=true;flash(avisoIncompleta(data)+" Dados da tela mantidos.");}
      else if(data.rows?.length>0){setRawRows(aplicarPrazoIsap(data.rows));setUpdatedAt(data.updatedAt);cacheRows(data.rows,data.updatedAt);flash("Dados atualizados ✓ ("+data.rows.length+" OS)");}
      else flash("Servidor vazio — dados locais mantidos");
    }catch(e){flash("Erro: "+e.message+" — dados locais mantidos");}
    try{const hist=await fetchHistorico();if(hist?.length>0)setHistorico(hist);}catch{}
  },[tokenValido]);

  // Atualização sozinha. A cada minuto pergunta ao banco duas coisas
  // pequenas: quando o pendente foi gravado pela última vez e como
  // estão as notas (quantas + a mais recente). Só baixa tudo de novo se
  // algo mudou — são 2 requisições minúsculas por minuto, não 1000 OS.
  // Com a aba escondida não pergunta nada; ao voltar, confere na hora.
  // O robô grava o pendente_meta só DEPOIS de subir todas as OS, então
  // ESTE caminho não pega um pendente pela metade. Quem abre a página
  // ou clica em Atualizar no meio da troca pega — e por isso o
  // fetchRows confere o total e este vigia tem o `forcar`.
  const vigia=useRef({pend:null,notas:null});
  useEffect(()=>{
    let vivo=true,rodando=false;
    const conferir=async()=>{
      if(!vivo||rodando||document.hidden)return;
      rodando=true;
      try{
        // Antes de perguntar qualquer coisa: o token ainda vale? Sem
        // esta linha, passada a hora do login tudo aqui volta 401 e a
        // tela congela calada. (07/12/2026)
        if(!await tokenValido()){rodando=false;return;}
        const [m,n]=await Promise.all([
          fetch(SUPABASE_URL+"/rest/v1/pendente_meta?id=eq.1&select=updated_at",{headers:HEADERS}).then(r=>r.ok?r.json():null),
          fetch(SUPABASE_URL+"/rest/v1/"+NOTA_TAB+"?select=atualizado_em"+filtroNotaReg()+"&order=atualizado_em.desc&limit=1",
            {headers:{...HEADERS,"Prefer":"count=exact"}}).then(async r=>r.ok?`${r.headers.get("content-range")}|${(await r.json())[0]?.atualizado_em||""}`:null),
        ]);
        const pend=m?.[0]?.updated_at||null;
        const v=vigia.current;
        // `forcar` é ligado por quem leu uma carteira incompleta: aí
        // relê a cada minuto até fechar, sem depender de o meta mudar
        // (se o gravador morreu no meio, o meta não muda nunca).
        if(v.forcar||(pend&&v.pend&&pend!==v.pend)){
          const data=await fetchRows();
          if(data.incompleta){
            if(vivo&&!v.forcar) flash(avisoIncompleta(data)+" Dados da tela mantidos.");
            v.forcar=true;
          }else if(vivo&&data.rows?.length>0){v.forcar=false;setRawRows(aplicarPrazoIsap(data.rows));setUpdatedAt(data.updatedAt);cacheRows(data.rows,data.updatedAt);
            flash("Pendente atualizado ✓ ("+data.rows.length+" OS)");
            try{const hist=await fetchHistorico();if(vivo&&hist?.length>0)setHistorico(hist);}catch{}
            // A série de entradas da Produção tinha o mesmo defeito da
            // coluna Entradas: era lida uma vez e envelhecia calada
            // enquanto a carteira se atualizava. (30/11/2026)
            try{const es=await fetchEntradaSerie();if(vivo&&es?.length>0)setEntradaSerie(es);}catch{}}
        }
        if(n&&v.notas&&n!==v.notas){
          const todas=await fetchTodasNotas();
          if(vivo){
            // Reescreve o cache sem esvaziar: um modal aberto continua com
            // as notas na tela, agora ja atualizadas.
            const porOS=new Map();for(const d of todas){const k=String(d.numero_os).trim();if(!porOS.has(k))porOS.set(k,[]);porOS.get(k).push(d);}
            for(const k of [...notaCache.keys()]) notaCache.set(k,porOS.get(k)||[]);
            setNotas(todas);
            window.dispatchEvent(new Event("notas-mudaram"));}
        }
        if(pend)v.pend=pend;
        if(n)v.notas=n;
      }catch(e){console.warn("Atualização automática:",e.message||e);}
      finally{rodando=false;}
    };
    conferir();
    const t=setInterval(conferir,60000);
    const aoVoltar=()=>{if(!document.hidden)conferir();};
    document.addEventListener("visibilitychange",aoVoltar);
    return()=>{vivo=false;clearInterval(t);document.removeEventListener("visibilitychange",aoVoltar);};
  },[tokenValido]);

  // Busca no banco quem entrou a partir da data. Roda quando a data
  // muda; data vazia limpa o filtro sem ir ao servidor.
  useEffect(()=>{
    if(!desde){setEntrada(null);return;}
    let vivo=true;setBuscandoDesde(true);
    (async()=>{
      try{const e=await fetchEntradaDesde(desde);if(vivo)setEntrada(e);}
      catch(err){if(vivo){setEntrada(null);setDesde("");flash("Erro no filtro por data: "+err.message);}}
      finally{if(vivo)setBuscandoDesde(false);}
    })();
    return()=>{vivo=false;};
  },[desde]);

  const filteredRows=useMemo(()=>{
    if(emRegional) return (linhasVista||[]).filter(r=>familiaTssVisivel(r["Família"],r["TSS"]));
    if(!rawRows)return[];
    const dig=v=>String(v??"").replace(/\D/g,"");
    return rawRows.filter(r=>(currentUnit.atc===null?VALID_ATCS.includes(Number(r["ATC"])):Number(r["ATC"])===currentUnit.atc)
      &&familiaTssVisivel(r["Família"],r["TSS"])
      &&(!entrada||entrada.osSet.has(dig(r["Número OS"]))));
  },[rawRows,currentUnit,entrada,emRegional,linhasVista]);
  const unitCounts=useMemo(()=>{
    if(!rawRows)return{};const out={};
    // O filtro de data vale aqui tambem: lateral dizendo 174 e lista
    // abrindo com 40 e pior do que nao ter contagem nenhuma.
    const dig=v=>String(v??"").replace(/\D/g,"");
    UNITS.forEach(u=>{const ur=rawRows.filter(r=>(u.atc===null?VALID_ATCS.includes(Number(r["ATC"])):Number(r["ATC"])===u.atc)&&familiaTssVisivel(r["Família"],r["TSS"])&&!excludedTSS.has(String(r["TSS"]||"").trim())&&(!entrada||entrada.osSet.has(dig(r["Número OS"]))));
      const p=ur.filter(r=>tempo(r["Tempo Residual"])==="prazo").length;const f=ur.filter(r=>tempo(r["Tempo Residual"])==="fora").length;out[u.id]={total:p+f,prazo:p,fora:f};});
    return out;
  },[rawRows,excludedTSS,entrada]);
  // As contagens da lateral para cada regional — a mesma conta das
  // unidades, nas linhas DELA, sem o filtro de data (que é do polo).
  const regCounts=useMemo(()=>{
    const out={};
    for(const r of regionaisVisiveis){
      const ur=(regDados[r.id]?.rows||[]).filter(x=>familiaTssVisivel(x["Família"],x["TSS"])&&!excludedTSS.has(String(x["TSS"]||"").trim()));
      const p=ur.filter(x=>tempo(x["Tempo Residual"])==="prazo").length,f=ur.filter(x=>tempo(x["Tempo Residual"])==="fora").length;
      out[r.id]={total:p+f,prazo:p,fora:f};
    }
    return out;
  },[regionaisVisiveis,regDados,excludedTSS]);

  // Uma conta so, usada pela lateral E pelo modal. Se cada um
  // filtrasse por conta propria, o menu diria 8 e a lista abriria
  // com 6 — e contagem que nao bate com a lista e pior que
  // contagem nenhuma. Casa pelos digitos, pelo mesmo motivo do
  // modal: espaco sobrando nao pode esconder informacao.
  const notasDoPendente=useMemo(()=>{
    const rawRows=linhasVista;
    if(!rawRows?.length) return [];
    const digitos=v=>String(v??"").replace(/\D/g,"");
    // Pelo par OS+TSS, nao so pela OS: resolvida a TSS da nota, ela
    // sai da lista e das etiquetas, ainda que a OS siga em outra TSS.
    const par=(os,tss)=>digitos(os)+"§"+String(tss??"").trim();
    const noPendente=new Set(rawRows.map(r=>par(r["Número OS"],r["TSS"])));
    const proprias=notas.filter(n=>noPendente.has(par(n.numero_os,n.tss)));

    /* E as ETIQUETAS DE IMPEDIMENTO alcançam os outros serviços da
       mesma OS (TAGS_DA_OS, lá em cima). A lateral contava só as notas,
       então uma OS travada pela CONVIAS entrava como 1 enquanto três
       serviços dela estavam parados pelo mesmo motivo.

       O serviço que só herda entra como linha própria, marcada
       `soHerdada`: ele conta nas etiquetas e abre no modal pelo filtro,
       mas não conta em "com observação", porque observação ele não tem.
       A conta da lateral e a lista do modal continuam saindo DAQUI, que
       é o que as mantém iguais. */
    const travas=new Map();   // digitos(OS) -> Set de etiquetas da OS
    for(const n of notas){
      const marcas=(n.tags||[]).filter(t=>TAGS_DA_OS.includes(t));
      if(!marcas.length) continue;
      const os=digitos(n.numero_os);
      if(!travas.has(os)) travas.set(os,new Set());
      for(const t of marcas) travas.get(os).add(t);
    }
    if(!travas.size) return proprias;

    // As notas de verdade primeiro, NA ORDEM EM QUE JÁ VINHAM — o modal
    // lista nesta ordem, e trocá-la por acidente mudaria a tela sem
    // ninguém ter pedido. As herdadas sem nota entram depois.
    const comHerdadas=proprias.map(n=>{
      const daOS=travas.get(digitos(n.numero_os));
      if(!daOS) return n;
      const herdadas=[...daOS].filter(t=>!(n.tags||[]).includes(t));
      return herdadas.length?{...n,herdadas}:n;
    });
    const temNota=new Set(proprias.map(n=>par(n.numero_os,n.tss)));
    const vistos=new Set();
    const soEtiqueta=[];
    for(const r of rawRows){
      const os=digitos(r["Número OS"]);
      const daOS=travas.get(os);
      if(!daOS) continue;
      const tss=String(r["TSS"]||"").trim(), chave=os+"§"+tss;
      if(temNota.has(chave)||vistos.has(chave)) continue;   // a mesma linha não conta duas vezes
      vistos.add(chave);
      soEtiqueta.push({numero_os:String(r["Número OS"]??"").trim(),tss,nota:"",tags:[],
        herdadas:[...daOS],soHerdada:true});
    }
    return comHerdadas.concat(soEtiqueta);
  },[notas,linhasVista]);

  // Etiquetas da lateral: so as que tem alguma OS hoje, na ordem
  // em que TAGS as declara — ordem fixa e mais facil de decorar do
  // que ordem por quantidade, que muda todo dia.
  const tagsNotas=useMemo(()=>{
    const conta=new Map();
    // As herdadas contam igual às próprias: a pergunta que a lateral
    // responde é "quantos serviços estão parados por isto", e o
    // serviço parado pela CONVIAS está parado com ou sem nota.
    for(const n of notasDoPendente) for(const t of [...(n.tags||[]),...(n.herdadas||[])]) conta.set(t,(conta.get(t)||0)+1);
    return TAGS.filter(t=>conta.get(t.id)).map(t=>({id:t.id,cor:t.cor,n:conta.get(t.id)}));
  },[notasDoPendente]);

  // Busca de OS. Procura no pendente INTEIRO, nao so na unidade ou na
  // data escolhida: quem digita um numero quer achar a OS, e "nao
  // encontrada" por causa de um filtro esquecido seria resposta errada.
  // Devolve null quando abre o modal, ou o aviso para mostrar.
  const buscarOS=useCallback(q=>{
    /* Na regional a busca é nas linhas DELA, e sem os executados: a
       `execucao` só tem o que a conta do polo exporta. */
    const rawRows=linhasVista;
    if(!rawRows?.length) return "Pendente ainda carregando";
    const dig=v=>String(v??"").replace(/\D/g,"");
    const validas=emRegional?rawRows:rawRows.filter(r=>VALID_ATCS.includes(Number(r["ATC"])));
    let achou=validas.filter(r=>dig(r["Número OS"])===q);
    // Sem o numero exato, aceita parte dele (os ultimos digitos,
    // que e como se fala a OS no dia a dia) — so com 5+ digitos,
    // senao qualquer "12" devolve meia carteira.
    if(!achou.length&&q.length>=5) achou=validas.filter(r=>dig(r["Número OS"]).includes(q));
    if(!achou.length&&q.length<5) return "Digite o número completo, ou pelo menos os 5 últimos dígitos";
    /* DAQUI PARA BAIXO A BUSCA TAMBÉM OLHA OS EXECUTADOS (`exec`).
       "Não está no pendente" deixou de ser o fim da conversa: abria
       um aviso na lateral e a pessoa ia procurar no GEOCALL. Agora o
       modal abre mesmo sem nada aberto, com o histórico embaixo.
       (Bryan, 09/12/2026) */
    const exec=emRegional?undefined:{os:q};
    if(!achou.length&&emRegional) return "Esta OS não está na carteira de "+labelVista;
    if(!achou.length){ setBuscaModal({rows:[],familia:"OS "+q,exec,aviso:"Esta OS não está no pendente (carteira aberta)."}); return null; }
    const visiveis=achou.filter(r=>familiaTssVisivel(r["Família"],r["TSS"]));
    if(!visiveis.length){ setBuscaModal({rows:[],familia:"OS "+q,exec,
      aviso:`Está no pendente, mas em ${String(achou[0]["Família"]).trim()}, que o painel não mostra.`}); return null; }
    const nOS=new Set(visiveis.map(r=>dig(r["Número OS"]))).size;
    if(nOS>10) return `${nOS} OS terminam com esses dígitos — digite mais números`;
    const fams=[...new Set(visiveis.map(r=>String(r["Família"]||"").trim()))];
    setBuscaModal({rows:visiveis,familia:fams.length===1?fams[0]:fams.join(" · "),exec});
    return null;
  },[linhasVista,emRegional,labelVista]);

  // Busca por endereço. Nenhum dos dois campos é obrigatório: quem tem
  // só a rua vê a rua inteira (é assim que se descobre que há três OS
  // no mesmo quarteirão), quem tem só o número varre todas as ruas.
  // O nome da rua é comparado sem acento e sem o tipo de logradouro,
  // porque o GEOCALL escreve RUA, R., AVENIDA e AV para a mesma via.
  const buscarEndereco=useCallback((rua,num)=>{
    const rawRows=linhasVista;
    const daVista=r=>emRegional||VALID_ATCS.includes(Number(r["ATC"]));
    if(!rawRows?.length) return "Pendente ainda carregando";
    const q=norm(rua).replace(/^(RUA|R|AVENIDA|AV|ALAMEDA|AL|TRAVESSA|TV|PRACA|PC|ESTRADA|EST|RODOVIA|VIELA|VL)\.?\s+/,"").trim();
    const n=String(num??"").replace(/\D/g,"");
    if(!q&&!n) return "Preencha a rua, o número, ou os dois";
    if(q&&q.length<3) return "Escreva pelo menos 3 letras da rua";
    const dig=v=>String(v??"").replace(/\D/g,"");
    let achou=(rawRows||[]).filter(r=>daVista(r)
      &&(!q||norm(r["Endereço"]).includes(q))
      &&(!n||dig(r["Número"])===n));
    // Número que não bate exato ainda pode ser 120-A, 120 FUNDOS etc.
    if(!achou.length&&n) achou=(rawRows||[]).filter(r=>daVista(r)
      &&(!q||norm(r["Endereço"]).includes(q))&&dig(r["Número"]).startsWith(n));
    // Como na busca por OS: nada aberto não encerra a busca, os
    // executados entram no mesmo modal. `q` já vai sem acento e sem a
    // palavra do tipo — o banco aplica a mesma regra do lado dele.
    const exec=emRegional?undefined:{rua:q,num:n};
    const titulo=[rua.trim(),n].filter(Boolean).join(", ")||"Endereço";
    if(!achou.length&&emRegional) return "Nenhum serviço aberto aí na carteira de "+labelVista;
    if(!achou.length){ setBuscaModal({rows:[],tipo:"endereco",familia:titulo,exec,
      aviso:q&&n?"Nenhum serviço aberto nesse número dessa rua."
        :q?"Nenhum serviço aberto nessa rua.":"Nenhum serviço aberto com esse número."}); return null; }
    const visiveis=achou.filter(r=>familiaTssVisivel(r["Família"],r["TSS"]));
    if(!visiveis.length){ setBuscaModal({rows:[],tipo:"endereco",familia:titulo,exec,
      aviso:"Tem serviço aberto aí, mas em família que o painel não mostra."}); return null; }
    if(visiveis.length>60) return `${visiveis.length} serviços — acrescente o número ou detalhe a rua`;
    const fams=[...new Set(visiveis.map(r=>String(r["Família"]||"").trim()))];
    setBuscaModal({rows:visiveis,tipo:"endereco",familia:fams.length===1?fams[0]:fams.join(" · "),exec});
    return null;
  },[linhasVista,emRegional,labelVista]);

  const onDrop=useCallback(e=>{e.preventDefault();setDragOver(false);handleFile(e.dataTransfer.files[0]);},[handleFile]);

  // Gas alerts (usa rawRows sem filtro de unidade)
  const gas = useGasAlerts(rawRows);
  // Janelinha de vazamento de água novo — lê a tabela do robô de vistoria.
  const vist = useVistorias(!!sess);
  const robos = useRobos(!!sess);
  /* O VISTORIADOR SÓ TEM A TELA DELE. (Bryan, 24/12/2026: "esse login
     do vistoriador terá acesso apenas a tela do celular".) "Só
     vistoriador" = tem a caixinha Vistoria e nenhuma outra de trabalho
     (o Mapa toda conta tem). Ele fica PRESO na tela: sem Fechar, e
     qualquer troca de aba volta para ela. Quem tem outras abas entra
     no Pendente, como sempre, e abre a vistoria pela janelinha ou pelo
     menu. A trava é da TELA: pelo banco, toda conta liberada lê a
     carteira. */
  useAcertoNotasVistoria({vist,rows:rawRows,sess,ligado:!emRegional,
    aoGravar:async()=>{try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}}});
  const soVistoria=useMemo(()=>{
    const p=sess?.perfil; if(!p||!p.pode_vistoria) return false;
    return !Object.keys(p).some(k=>p[k]===true&&(k==="admin"||k==="analise_admin"||(k.startsWith("pode_")&&k!=="pode_vistoria"&&k!=="pode_mapa")));
  },[sess?.perfil]);
  useEffect(()=>{ if(soVistoria&&activeTab!=="vistoria") setActiveTab("vistoria"); },[soVistoria,activeTab]);
  /* Tocar na notificação do celular abre as vistorias: com o site fechado
     ele abre em /?vistoria=1; com o site já aberto, o carteiro (public/sw.js)
     manda o recado para a página. */
  useEffect(()=>{
    if(!sess) return;
    if(new URLSearchParams(window.location.search).has("vistoria")){
      setActiveTab("vistoria");
      try{ window.history.replaceState(null,"",window.location.pathname); }catch{}
    }
    if(!("serviceWorker" in navigator)) return;
    const f=e=>{ if(e.data&&e.data.abrir==="vistoria") setActiveTab("vistoria"); };
    navigator.serviceWorker.addEventListener("message",f);
    return ()=>navigator.serviceWorker.removeEventListener("message",f);
  },[sess]);

  /* ── A PORTA ──────────────────────────────────────────
     O site inteiro fica atrás do login. Antes a Pendente era aberta a
     quem chegasse, e o login existia só para as abas restritas.
       (Bryan, 04/12/2026: "a primeira página tem que ser um painel de
        login, e depois que a pessoa digitar, daí sim libera o
        pendente-tv")
     `restaurando` evita o pisca: sem ele, quem já está logado veria a
     tela de login por um instante a cada carregamento, enquanto o
     perfil vai e volta do servidor. */
  if(restaurando) return <div style={{minHeight:"100vh",background:C.bg,color:C.textDim,
    fontFamily:FONTE_UI,display:"flex",alignItems:"center",justifyContent:"center",fontSize:13}}>
    Carregando…</div>;
  if(!sess) return <LoginModal onOk={entrar} avisoInicial={avisoLogin}/>;

  /* A ORDEM AQUI E O CONSERTO. Este teste ficava ANTES da porta, e
     `loading` so vira false dentro da busca de dados — que por
     desenho so roda quando ha sessao. Resultado: quem chegava sem
     sessao (expirada, ou primeira visita) via "Carregando dados do
     Supabase..." para sempre e nunca alcancava o login. Derrubou o
     site inteiro em 05/12/2026, um dia depois de a sessao encurtar.
     Agora so se pergunta pelos dados depois de haver quem os peca. */
  if(loading)return<div style={{minHeight:"100vh",background:C.bg,display:"flex",alignItems:"center",justifyContent:"center",color:C.textDim,fontFamily:"'Inter',sans-serif",flexDirection:"column",gap:12}}>
    <div style={{width:32,height:32,border:`3px solid ${C.border}`,borderTop:`3px solid ${C.accent}`,borderRadius:"50%",animation:"spin 0.8s linear infinite"}}/>
    <span>Carregando dados do Supabase…</span><style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
  </div>;


  /* As abas que esta conta enxerga. Uma lista só: a fileira do topo
     (visual de sempre) e o menu da lateral (visual novo) leem daqui. */
  /* Na regional, por enquanto só a Pendente (16/12/2026: "por enquanto
     só com a aba pendente"). Voltar ao polo é clicar numa unidade. */
  const abasVisiveis=emRegional?[{id:"pendente",label:"Pendente",icon:"📋"}]:[{id:"pendente",label:"Pendente",icon:"📋"},
              ...(sess?.perfil?.pode_carteira?[{id:"carteira",label:"Carteira",icon:"📊"}]:[]),
              ...(sess?.perfil?.pode_etiquetas?[{id:"etiquetas",label:"Etiquetas",icon:"🏷"}]:[]),
              ...(sess?.perfil?.pode_mapa?[{id:"mapa",label:"Mapa",icon:"🗺"}]:[]),
              ...(sess?.perfil?.pode_producao?[{id:"producao",label:"Produção",icon:"👷"}]:[]),
              ...(veItinerario(sess?.perfil)?[{id:"itinerario",label:"Itinerário",icon:"🚚"}]:[]),
              ...(sess?.perfil?.pode_idg?[{id:"idg",label:"IDG",icon:"🎯"}]:[]),
              ...(sess?.perfil?.pode_analise?[{id:"analise",label:"Análise",icon:"📷"}]:[]),
              ...(sess?.perfil?.pode_convias?[{id:"convias",label:"CONVIAS",icon:"🚧"}]:[]),
              ...(sess?.perfil?.pode_reincidencias?[{id:"reincidencias",label:"Reincidências",icon:"🔁"}]:[]),
              ...(sess?.perfil?.pode_cadastro?[{id:"cadastro",label:"Cadastro",icon:"🚰"}]:[]),
              ...(veVistoria(sess?.perfil)?[{id:"vistoria",label:"Vistoria",icon:"💧"}]:[])];

  return <SessaoCtx.Provider value={sess}><div style={{minHeight:"100vh",background:C.bg,color:C.text,fontFamily:FONTE_UI,display:"flex"}}>
    {/* A LATERAL APARECE SEMPRE, e não só quando há dados. Ela
        dependia de `rawRows` desde quando só continha a lista de
        unidades — sem linhas, não havia o que listar. Agora ela
        carrega o Sair e o Admin, e a conta mudou: falhando a
        carteira (token vencido, Supabase fora, ou uma consulta
        esquecida depois do sql/fechar_anonimo.sql) a pessoa ficava
        SEM jeito de sair e sem jeito de chegar ao Admin — presa
        justamente na hora em que mais precisa dos dois.
        Descoberto tirando print: a lateral não aparecia e eu culpei
        o recorte. (04/12/2026) */}
    {<Sidebar novo={visualNovo} abas={abasVisiveis} activeTab={activeTab} setActiveTab={setActiveTab} activeUnit={activeUnit} setActiveUnit={switchUnit} unitCounts={unitCounts} collapsed={sideCollapsed} setCollapsed={setSideCollapsed} nNotas={notasDoPendente.filter(n=>!n.soHerdada).length} onNotas={t=>{setFiltroNota(t);setShowNotas(true);}} tagsNotas={tagsNotas} onBuscarOS={buscarOS} onBuscarEndereco={buscarEndereco} onSair={sair}
      onAdmin={()=>setShowAdmin(true)}
      regionais={regionaisVisiveis} regional={emRegional?regAtual.id:null} setRegional={trocarVista} regCounts={regCounts}/>}
    {/* SEM `overflowY` AQUI. Quem rola é a janela: este div só tem
        `minHeight`, nunca uma altura máxima, então ele cresce com o
        conteúdo e não rola nunca. Mas o `overflow` fazia dele a ÁREA
        DE ROLAGEM de qualquer `position:sticky` abaixo — e, numa área
        que não rola, sticky não gruda em nada. Era por isso que o
        botão "voltar" da aba Análise subia com a página: a regra
        estava certa e o navegador a media contra a caixa errada.
        (Bryan reparou, 27/11/2026)
        Os outros sticky do site são cabeçalhos de tabela dentro de
        modais, que têm área de rolagem própria — esses não mudam. */}
    <div style={{flex:1,padding:"24px 16px",minHeight:"100vh"}}>
      <div style={{maxWidth:activeTab==="producao"||activeTab==="itinerario"||activeTab==="etiquetas"||activeTab==="cadastro"||activeTab==="idg"||activeTab==="analise"||activeTab==="convias"||activeTab==="reincidencias"?1180:960,margin:"0 auto"}}>

        {/* Tarja da subida recusada.
            Relatório recusado deixa a carteira parada no horário
            anterior, e carteira parada é indistinguível de carteira
            certa — só os números não andam. A tarja é o que separa as
            duas coisas para quem está olhando a tela. Some sozinha
            quando a subida seguinte passa. */}
        {auditoria?.veredito==="recusado"&&
         (Date.now()-new Date(auditoria.momento).getTime())<12*3600e3&&
          <div style={{background:C.redBg,border:`1px solid ${C.redBorder}`,borderRadius:10,
            padding:"11px 16px",marginBottom:14,fontSize:12.5,color:C.textMuted,lineHeight:1.55,
            display:"flex",gap:10,alignItems:"flex-start"}}>
            <span style={{fontSize:14}}>⚠</span>
            <div>
              <b style={{color:C.red}}>O último relatório do GEOCALL foi recusado</b>
              {auditoria.momento?` às ${new Date(auditoria.momento).toLocaleString("pt-BR")}`:""}.
              {auditoria.motivo?` Motivo: ${auditoria.motivo}.`:""}
              {" "}A carteira abaixo é a da última subida boa — não é a de agora.
              O robô tenta de novo na hora seguinte.
            </div>
          </div>}

        <div style={{marginBottom:visualNovo?18:24,textAlign:visualNovo?"left":"center",position:visualNovo?"relative":undefined}}>
          {visualNovo&&<BotaoTema tema={tema} setTema={setTema}/>}
          <h1 style={visualNovo
            ? {fontSize:26,fontWeight:600,margin:0,letterSpacing:"-0.02em",color:C.text,fontFamily:"var(--f-tit)",lineHeight:1.15}
            : {fontSize:17,fontWeight:500,margin:0,letterSpacing:"0.2em",textTransform:"uppercase",color:C.text,fontFamily:FONTE_NUM}}>
            {activeTab==="pendente"?"Controle de Prazos — OS Pendentes":activeTab==="carteira"?"Acompanhamento de Carteira":activeTab==="etiquetas"?"Etiquetas — o que fechou":activeTab==="mapa"?"Mapa de Ocorrências":activeTab==="itinerario"?"Itinerário das Equipes":activeTab==="cadastro"?"Cadastro — quem é o imóvel":activeTab==="idg"?"IDG — Índice de Demandas Global":activeTab==="analise"?"Análise das Fotos":activeTab==="convias"?"CONVIAS — o que a prefeitura cobra":activeTab==="reincidencias"?"Reincidências — onde o reparo se repete":"Produção por Equipes"}
          </h1>
          <p style={{color:C.textDim,margin:"6px 0 0",fontSize:13}}>
            {activeTab==="pendente"?(emRegional?`${labelVista} — carteira à parte, não entra no Geral`:"Análise por família de serviço"):activeTab==="carteira"?"Carteira diária por frente de serviço":activeTab==="etiquetas"?"Executadas e encerradas sem execução, por etiqueta, no período":activeTab==="mapa"?"Onde estão os serviços da carteira, por família e por setor":activeTab==="itinerario"?"O dia de cada equipe — sugerido pelo sistema, fechado por você":activeTab==="cadastro"?"RGI, fornecimento e hidrômetro do endereço e dos vizinhos":activeTab==="idg"?"Água, esgoto e reposição — a conta da Sabesp, antes de a Sabesp enviar":activeTab==="analise"?"O recorte da vala, foto a foto, julgado por quem entende":activeTab==="convias"?"A história de cada buraco cobrado, por endereço":activeTab==="reincidencias"?"Ruas com mais pedidos e reparos de vazamento de água e de esgoto":"Execuções confirmadas por equipe e tipo de serviço"}
          </p>
          {/* Tabs */}
          <div style={{display:visualNovo?"none":"flex",justifyContent:"center",gap:4,marginTop:14}}>
            {/* CARTEIRA, ETIQUETAS E MAPA PASSARAM A DEPENDER DE
                PERMISSÃO (04/12/2026). Eram abertas a todo mundo
                porque o site inteiro era aberto; com o login na
                frente e cadastro livre, conta nova caía vendo as
                quatro. A Pendente é a única que todo mundo vê, que é
                o que o Bryan pediu: "enxergará apenas a aba
                pendente". */}
            {abasVisiveis.map(tab=>
              <button key={tab.id} onClick={()=>setActiveTab(tab.id)}
                style={{padding:"8px 24px",borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",border:activeTab===tab.id?`1px solid rgba(59,130,246,0.4)`:`1px solid ${C.border}`,
                  background:activeTab===tab.id?C.accentBg:"transparent",color:activeTab===tab.id?C.accent:C.textMuted,transition:"all 0.15s",display:"flex",alignItems:"center",gap:6}}
                onMouseEnter={e=>{if(activeTab!==tab.id)e.currentTarget.style.background=C.rowHover;}}
                onMouseLeave={e=>{if(activeTab!==tab.id)e.currentTarget.style.background="transparent";}}>
                {tab.label}
              </button>
            )}
            {!sess&&<button onClick={()=>setShowLogin(true)} title="Área restrita"
              style={{padding:"8px 12px",borderRadius:8,fontSize:12,cursor:"pointer",border:`1px solid ${C.border}`,
                background:"transparent",color:C.textDim,opacity:0.45,transition:"opacity 0.15s"}}
              onMouseEnter={e=>{e.currentTarget.style.opacity=1;}}
              onMouseLeave={e=>{e.currentTarget.style.opacity=0.45;}}>🔒</button>}
          </div>
        </div>
        <FaixaRobos robos={robos.robos}/>
        {toast&&<div style={{position:"fixed",top:16,left:"50%",transform:"translateX(-50%)",zIndex:2000,padding:"10px 24px",borderRadius:10,fontSize:13,fontWeight:600,maxWidth:"90vw",wordBreak:"break-word",background:toast.includes("Erro")?"rgba(239,68,68,0.15)":"rgba(16,185,129,0.15)",color:toast.includes("Erro")?C.red:C.green,border:`1px solid ${toast.includes("Erro")?C.redBorder:C.greenBorder}`,backdropFilter:"blur(8px)",animation:"fadeIn 0.2s ease"}}>{toast}</div>}
        {activeTab==="carteira"&&<CarteiraView rawRows={rawRows} sess={sess}/>}
        {activeTab==="etiquetas"&&<EtiquetasView notas={notas} rawRows={rawRows} sess={sess}/>}
        {activeTab==="mapa"&&<MapaView rows={filteredRows} excludedTSS={excludedTSS} aoFechar={()=>setActiveTab("pendente")}/>}
        {activeTab==="producao"&&sess?.perfil?.pode_producao&&<ProducaoView sess={sess} onLogout={sair} historico={historico} entradaSerie={entradaSerie} activeUnit={activeUnit}/>}
        {activeTab==="idg"&&sess?.perfil?.pode_idg&&<IdgView sess={sess} rawRows={rawRows}/>}
        {activeTab==="analise"&&sess?.perfil?.pode_analise&&<AnaliseView sess={sess}/>}
        {activeTab==="convias"&&sess?.perfil?.pode_convias&&<ConviasView sess={sess}/>}
        {activeTab==="itinerario"&&veItinerario(sess?.perfil)&&<ItinerarioView rawRows={rawRows} notas={notas} sess={sess}/>}
        {activeTab==="reincidencias"&&sess?.perfil?.pode_reincidencias&&<ReincidenciasView sess={sess}/>}
        {activeTab==="cadastro"&&sess?.perfil?.pode_cadastro&&<CadastroView sess={sess} rawRows={rawRows}/>}
        {showLogin&&<LoginModal onClose={()=>setShowLogin(false)} onOk={entrar}/>}
        {showAdmin&&sess?.perfil?.admin&&<AdminPainel sess={sess} robos={robos} onFechar={()=>setShowAdmin(false)}/>}
        {/* A REGIONAL SEM CARTEIRA diz por quê — "não instalado",
            "ainda não gravada" e "erro" pedem coisas diferentes. Quem
            tem Importar é mandado ao botão, que fica na vista do polo
            (o arquivo é o mesmo e grava as duas). */}
        {activeTab==="pendente"&&emRegional&&!linhasVista&&
          <div data-regional-vazia style={{border:`1px solid ${C.border}`,borderRadius:16,padding:"48px 20px",textAlign:"center",background:C.card}}>
            <div style={{fontSize:16,fontWeight:600,margin:0}}>{dadosReg.motivo===undefined&&!dadosReg.erro?`Carregando ${labelVista}…`:`Sem carteira de ${labelVista}`}</div>
            <p style={{fontSize:13.5,color:C.textDim,margin:"8px auto 0",maxWidth:560,lineHeight:1.55}}>
              {dadosReg.motivo==="ausente"?"As tabelas da regional ainda não estão no banco (sql/regional.sql).":
               dadosReg.motivo==="vazia"?("O robô ainda não gravou a carteira desta regional. Ele grava de hora em hora, junto com a do polo."+
                 (sess?.perfil?.pode_importar?" Para gravar agora: volte ao Geral e use 📥 Importar pendente — o mesmo arquivo grava as duas.":"")):
               dadosReg.motivo==="sessao"?"A sessão venceu. Saia e entre de novo.":
               dadosReg.erro?`O banco não respondeu: ${dadosReg.erro}`:""}
            </p>
          </div>}
        {activeTab==="pendente"&&!emRegional&&!rawRows&&(sess?.perfil?.pode_importar
          ?<div onDragOver={e=>{e.preventDefault();setDragOver(true);}} onDragLeave={()=>setDragOver(false)} onDrop={onDrop}
            onClick={()=>inputRef.current?.click()} style={{border:`2px dashed ${dragOver?C.accent:C.border}`,borderRadius:16,padding:"60px 20px",textAlign:"center",cursor:"pointer",background:dragOver?C.accentBg:C.card,transition:"all 0.2s"}}>
            <input ref={inputRef} type="file" accept=".xlsx,.xls" style={{display:"none"}} onChange={e=>handleFile(e.target.files[0])}/>
            <div style={{fontSize:40,marginBottom:12,opacity:0.7}}>📂</div>
            <p style={{fontSize:16,fontWeight:600,margin:0}}>Nenhum pendente no servidor</p>
            <p style={{fontSize:14,color:C.textDim,margin:"8px 0 0"}}>Importe o primeiro arquivo .xlsx</p>
          </div>
          :<div style={{border:`1px solid ${C.border}`,borderRadius:16,padding:"60px 20px",textAlign:"center",background:C.card}}>
            <div style={{fontSize:40,marginBottom:12,opacity:0.5}}>⏳</div>
            <p style={{fontSize:16,fontWeight:600,margin:0}}>Nenhum pendente no servidor</p>
            <p style={{fontSize:14,color:C.textDim,margin:"8px 0 0"}}>O robô atualiza de hora em hora. Se demorar, entre com sua conta para importar manualmente.</p>
          </div>)}
        {activeTab==="pendente"&&linhasVista&&<div style={{animation:"fadeIn 0.35s ease"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 16px",background:C.card,borderRadius:10,border:`1px solid ${C.border}`,marginBottom:16,flexWrap:"wrap",gap:8}}>
            <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
              <span data-vista-rotulo style={{fontSize:12,padding:"2px 10px",borderRadius:8,background:C.accentBg,color:C.accent,border:"1px solid rgba(59,130,246,0.2)",fontWeight:700}}>{labelVista}</span>
              {(()=>{const id=idadeDaCarteira(updatedVista,agoraMs);
                return <span title={id?.velha?"O robô grava a carteira de hora em hora. Passando de três horas sem gravar, alguma rodada faltou — e o que está na tela é a carteira daquela hora, não a de agora.":undefined}
                  style={id?.velha?{fontSize:12,fontWeight:700,color:C.amber,padding:"2px 9px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg}
                                 :{fontSize:12,color:C.textDim}}>
                  {id?.velha?"⚠ ":""}Atualizado: {fmtDate(updatedVista)}{id?` · ${id.txt}`:""}</span>;})()}
              {emRegional&&dadosReg.aviso&&<span style={{fontSize:11,color:C.amber}}>⚠ {dadosReg.aviso}</span>}
              {/* Carteira a partir de uma data — só o que ENTROU dessa
                  data em diante. Só no polo: quem sabe a data de entrada
                  é a `os_entrada`, que é alimentada pela carteira do polo. */}
              {!emRegional&&<>
              <span style={{width:1,height:14,background:C.border}}/>
              <label style={{display:"flex",alignItems:"center",gap:6,fontSize:12,color:C.textDim}}>
                Entrou a partir de
                <input type="date" value={desde} max={new Date().toISOString().slice(0,10)}
                  onChange={e=>setDesde(e.target.value)}
                  style={{fontSize:12,fontFamily:FONTE_UI,color:desde?C.accent:C.textDim,background:desde?C.accentBg:"transparent",
                    border:`1px solid ${desde?"rgba(59,130,246,0.35)":C.border}`,borderRadius:RAIO,padding:"3px 8px",colorScheme:"var(--c-scheme)"}}/>
              </label>
              {buscandoDesde&&<span style={{fontSize:11,color:C.textDim}}>buscando…</span>}
              {desde&&!buscandoDesde&&entrada&&<>
                <span style={{...numStyle,fontSize:11,color:C.accent,background:C.accentBg,border:"1px solid rgba(59,130,246,0.25)",
                  borderRadius:RAIO,padding:"2px 8px",fontWeight:700}}>
                  {filteredRows.length} de {rawRows.length} OS
                </span>
                <button onClick={()=>setDesde("")} title="Limpar o filtro de data"
                  style={{fontSize:11,color:C.textDim,cursor:"pointer",background:"transparent",border:"none",padding:"2px 4px"}}>✕ limpar</button>
                {entrada.primeiroDia&&desde<entrada.primeiroDia&&
                  <span title={`A série de fotos diárias começa em ${fmtDiaShort(entrada.primeiroDia)}. Antes disso ninguém guardou a data de entrada, então tudo que já estava na carteira nesse dia aparece como se tivesse entrado nele.`}
                    style={{fontSize:11,color:C.amber,background:C.amberBg,border:"1px solid rgba(245,158,11,0.3)",borderRadius:RAIO,padding:"2px 8px",fontWeight:600}}>
                    ⚠ só sabemos desde {fmtDiaShort(entrada.primeiroDia)}
                  </span>}
              </>}
              </>}
            </div>
            <div style={{display:"flex",gap:8}}>
              {!emRegional&&gas.alerts.length>0&&<button onClick={()=>setShowGasModal(true)}
                style={{fontSize:12,color:C.amber,cursor:"pointer",fontWeight:700,padding:"4px 14px",borderRadius:6,border:"1px solid rgba(245,158,11,0.4)",background:C.amberBg,display:"flex",alignItems:"center",gap:6,animation:"gasPulse 2s infinite"}}>
                🔥 Gás ({gas.alerts.length})
              </button>}
              {/* Importar o pendente à mão. O robô faz isso sozinho; este
                  botão é para quando o GEOCALL falha e você já tem o xlsx.
                  Substitui o pendente inteiro, igual ao robô — daí a
                  confirmação, que diz quantas OS estão no ar agora. */}
              {/* O MESMO botão nas duas vistas: o arquivo do GEOCALL é um
                  só, e a importação grava o polo e as regionais que a
                  conta vê (16/12/2026). */}
              {sess?.perfil?.pode_importar&&<>
                <input ref={impRef} type="file" accept=".xlsx,.xls" style={{display:"none"}}
                  onChange={e=>{const f=e.target.files[0];e.target.value="";
                    const regs=regionaisVisiveis.map(r=>r.label);
                    if(f&&window.confirm(`Substituir o pendente atual (${rawRows?.length??0} OS)${regs.length?" e a carteira de "+regs.join(", "):""} pelo arquivo ${f.name}?`)) handleFile(f);}}/>
                <button onClick={()=>impRef.current?.click()} disabled={uploading}
                  title={regionaisVisiveis.length?`Subir o pendente .xlsx do GEOCALL: grava o polo e ${regionaisVisiveis.map(r=>r.label).join(", ")}`:"Subir um pendente .xlsx do GEOCALL, substituindo o que está no ar"}
                  style={{fontSize:12,color:C.textMuted,cursor:uploading?"default":"pointer",fontWeight:600,padding:"4px 12px",
                    borderRadius:6,border:`1px solid ${C.border}`,background:"transparent",opacity:uploading?0.5:1}}>
                  {uploading?"Enviando…":"📥 Importar pendente"}</button></>}
              {/* PROJEÇÃO — só quem tem a caixinha (12/12/2026: "um botão
                  que só eu, walber e yuri vemos"). A trava é da TELA: a
                  conta sai da carteira e dos prazos que toda conta já
                  lê, então não há dado novo para o banco guardar. */}
              {sess?.perfil?.pode_projecao&&<button data-projecao-abrir onClick={()=>setShowProjecao(true)}
                title="O que estará vencido numa data e hora à frente, se nada for executado até lá"
                style={{fontSize:12,color:C.amber,cursor:"pointer",fontWeight:700,padding:"4px 12px",borderRadius:6,border:`1px solid ${A(C.amber,"66")}`,background:"transparent"}}>Projeção</button>}
              {!emRegional&&sess?.perfil?.pode_importar&&<button onClick={()=>setShowOuvRodar(true)} title="Ler ouvidorias do e-mail e marcar a etiqueta"
                style={{fontSize:12,color:corDaTag("OUVIDORIA"),cursor:"pointer",fontWeight:600,padding:"4px 12px",borderRadius:6,border:`1px solid ${corDaTag("OUVIDORIA")}55`,background:"transparent"}}>Ouvidoria</button>}
              <button onClick={emRegional?async()=>{flash("Atualizando...");await lerRegional(regAtual.id,true);flash("Dados atualizados ✓");}:refresh} style={{fontSize:12,color:C.accent,cursor:"pointer",fontWeight:600,padding:"4px 12px",borderRadius:6,border:"1px solid rgba(59,130,246,0.3)",background:C.accentBg}}>↻ Atualizar</button>
            </div>
          </div>
          {/* Na regional: o histórico é o DELA (`regional_historico`,
              somado como "geral"), e a coluna Entradas também
              (`regional_entrada`). A planilha de entradas não aparece:
              ela lê a `os_entrada`, que é do polo. */}
          {emRegional
            ?<Dashboard rows={filteredRows} excludedTSS={excludedTSS} sortBy={sortBy} onToggleTSS={toggleTSS} onToggleAll={toggleAllTSS} onSort={doSort} unitLabel={labelVista}
               historico={dadosReg.historico||null} entradaSerie={null} activeUnit="geral"
               diaEntrada={diaEntrada} setDiaEntrada={setDiaEntrada} entradaInfo={entradaInfoReg} entradaMin={null} semSaidas/>
            :<Dashboard rows={filteredRows} excludedTSS={excludedTSS} sortBy={sortBy} onToggleTSS={toggleTSS} onToggleAll={toggleAllTSS} onSort={doSort} unitLabel={currentUnit.label} historico={historico} entradaSerie={entradaSerie} activeUnit={activeUnit}
            diaEntrada={diaEntrada} setDiaEntrada={setDiaEntrada} entradaInfo={entradaInfo} entradaMin={entradaMin}
            abrirPlanilhaEntradas={abrirPlanilhaEntradas}/>}
        </div>}
        {planilhaEntradas&&<PlanilhaEntradasModal iniInicial={planilhaEntradas.ini} fimInicial={planilhaEntradas.fim}
          entradaMin={entradaMin} filtrar={filtrarEntrada} unidadeLabel={currentUnit.label}
          usuario={sess?.perfil?.nome||sess?.perfil?.email||""} onClose={()=>setPlanilhaEntradas(null)}/>}
        {activeTab==="pendente"&&showProjecao&&sess?.perfil?.pode_projecao&&<ProjecaoModal
          rows={filteredRows.filter(r=>!excludedTSS.has(String(r["TSS"]||"").trim()))}
          updatedAt={updatedVista} unidadeLabel={labelVista}
          filtrado={(!emRegional&&!!desde)||excludedTSS.size>0} onClose={()=>setShowProjecao(false)}/>}
        {activeTab==="pendente"&&!emRegional&&showGasModal&&gas.alerts.length>0&&<GasAlertModal alerts={gas.alerts} onIgnore={gas.doIgnore} onClose={()=>setShowGasModal(false)}/>}
        {buscaModal&&<OSModal rows={buscaModal.rows} familia={buscaModal.familia} tipo={buscaModal.tipo||"busca"} unidadeLabel={labelVista} onClose={()=>setBuscaModal(null)}
          exec={buscaModal.exec} aviso={buscaModal.aviso} onBuscarOS={buscarOS}/>}
        {showNotas&&<NotasModal notas={notasDoPendente} rows={linhasVista} filtroInicial={filtroNota} onClose={()=>setShowNotas(false)}
          onEditar={x=>setNotaAberta(x)}/>}
        {showOuvRodar&&sess?.perfil?.pode_importar&&<OuvidoriaRodarModal sess={sess} onClose={()=>setShowOuvRodar(false)}/>}
        {notaAberta&&<NotaModal linha={notaAberta.linha} nota={notaAberta.nota} sess={sess}
          onClose={()=>setNotaAberta(null)}
          onSalvou={async()=>{
            setNotaAberta(null);
            try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}
          }}/>}
        <div style={{textAlign:"center",padding:"32px 16px 16px",color:C.textDim,fontSize:11,letterSpacing:0.3,opacity:0.6}}>Desenvolvido por Bryan Mendes Deodato, todos os direitos reservados</div>
      </div>
      {activeTab!=="vistoria"&&<JanelaVazamento lista={vist.lista} pisca={vist.pisca} onAbrir={()=>setActiveTab("vistoria")}/>}
      {/* A tela das vistorias abre para toda conta logada (quem não tem a
          caixinha só lê). Fechar volta para o Pendente, como o Mapa. */}
      {activeTab==="vistoria"&&<VistoriaTela vist={vist} roboParado={robosParados(robos.robos).find(r=>r.robo==="vistoria")||null} sess={sess} rows={rawRows} particular={soVistoria} aoFechar={soVistoria?null:()=>setActiveTab("pendente")} aoSair={sair}
        aoGravarNota={async()=>{try{setNotas(await fetchTodasNotas());}catch(e){console.warn("Notas:",e.message);}}}/>}
    </div>
    <style>{`@keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}@keyframes modalIn{from{opacity:0;transform:scale(0.95)}to{opacity:1;transform:scale(1)}}@keyframes gasPulse{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,0.3)}50%{box-shadow:0 0 12px 4px rgba(245,158,11,0.15)}}@keyframes analiseFila{0%{margin-left:-30%}100%{margin-left:100%}}@keyframes vazEntra{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}@keyframes vazPisca{0%,100%{box-shadow:0 8px 24px rgba(0,0,0,0.45)}50%{box-shadow:0 0 16px 4px var(--c-accent)}}::-webkit-scrollbar{width:6px;height:6px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:${C.border};border-radius:3px}`}</style>
  </div></SessaoCtx.Provider>;
}
