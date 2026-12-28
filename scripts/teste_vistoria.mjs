// node scripts/teste_vistoria.mjs — as partes puras do src/vistoria.js
import * as V from "../src/vistoria.js";
let falhou = 0; const t = (n, c, v) => { if (!c) falhou++; console.log(`${c ? "✓" : "✗"} ${n}${c ? "" : "  -> " + JSON.stringify(v)}`); };
const AGORA = new Date("2026-12-24T15:00:00-03:00").getTime();
const a = (os, x = {}) => ({ numero_os: os, tss: "VAZAMENTO DE AGUA NO PASSEIO", detectado_em: "2026-12-24T10:00:00Z", ...x });

t("sem nada é pendente", V.estadoDe(a("1")) === "pendente");
t("acatado", V.estadoDe(a("1", { acatado_em: "x" })) === "acatado");
t("vistoriado vence acatado", V.estadoDe(a("1", { acatado_em: "x", vistoriado_em: "y" })) === "vistoriado");
t("fechado sem vistoria é fechado", V.estadoDe(a("1", { fechado_em: "z" })) === "fechado");
t("vistoriado e depois fechado continua vistoriado", V.estadoDe(a("1", { vistoriado_em: "y", fechado_em: "z" })) === "vistoriado");
t("acatado que saiu do GEOCALL continua acatado", V.estadoDe(a("1", { acatado_em: "x", fechado_em: "z" })) === "acatado");
t("nota com linha de vistoria é reconhecida", V.temLinhaDeVistoria("CLIENTE AUSENTE\nVISTORIA 25/12 09:40 (JOAO): É água — CAMINHÃO."));
t("nota sem linha de vistoria (ou vazia) não é", !V.temLinhaDeVistoria("FAZER VISTORIA AMANHA") && !V.temLinhaDeVistoria(null) && !V.temLinhaDeVistoria(""));
t("aguardando = pendente ou acatado", V.aguardando(a("1")) && V.aguardando(a("1", { acatado_em: "x" })) && !V.aguardando(a("1", { vistoriado_em: "y" })) && !V.aguardando(a("1", { fechado_em: "z" })));

let r = V.restaDe(a("1", { prazo_em: "2026-12-24T20:12:00-03:00" }), AGORA);
t("resta contado contra o agora: 5h 12m", r.texto === "5h 12m" && !r.vencido && !r.aprox, r);
r = V.restaDe(a("1", { prazo_em: "2026-12-23T12:00:00-03:00" }), AGORA);
t("vencido há 1 dia e 3 h", r.texto === "-1d 3h" && r.vencido, r);
r = V.restaDe(a("1", { prazo_em: "2026-12-24T15:00:30-03:00" }), AGORA);
t("faltando 30 s ainda não venceu", !r.vencido && r.texto === "0m", r);
r = V.restaDe(a("1", { tempo_residual: "-2d,18h" }), AGORA);
t("sem a data cai no texto do robô, marcado aproximado", r.aprox && r.vencido && r.texto === "-2d,18h", r);

const lista = [
  a("v-antigo", { vistoriado_em: "2026-12-24T09:00:00Z" }), a("folgado", { prazo_em: "2026-12-25T10:00:00Z" }),
  a("acatado", { acatado_em: "x", prazo_em: "2026-12-24T19:00:00Z" }), a("apertado", { prazo_em: "2026-12-24T19:30:00Z" }),
  a("v-novo", { vistoriado_em: "2026-12-24T12:00:00Z" }), a("fechado", { fechado_em: "z" }), a("sem-prazo"),
];
t("ordem: pendentes pelo prazo, acatados, vistoriados do mais novo, fechados",
  V.ordenar(lista, AGORA).map(x => x.numero_os).join() === "apertado,folgado,sem-prazo,acatado,v-novo,v-antigo,fechado", V.ordenar(lista, AGORA).map(x => x.numero_os));
t("contagem por estado", JSON.stringify(V.contar(lista)) === JSON.stringify({ pendente: 3, acatado: 1, vistoriado: 2, fechado: 1 }), V.contar(lista));

const anunc = new Set([V.chaveVist(a("apertado"))]);
t("anuncia só pendente que este navegador nunca anunciou", V.paraAnunciar(lista, anunc).map(x => x.numero_os).sort().join() === "folgado,sem-prazo", V.paraAnunciar(lista, anunc).map(x => x.numero_os));
t("acatado e vistoriado não tocam", !V.paraAnunciar(lista, new Set()).some(x => ["acatado", "v-novo", "fechado"].includes(x.numero_os)));

const quando = new Date(2026, 11, 24, 14, 5);
const l1 = V.linhaDaNota({ resultado: "AGUA", veiculo: "MOTO", observacao: "  vazando na\n calçada ", quem: "João", quando });
t("linha da nota, água", l1 === "VISTORIA 24/12 14:05 (JOÃO): É ÁGUA — MOTO. vazando na calçada.", l1);
const l2 = V.linhaDaNota({ resultado: "NAO_AGUA", veiculo: "MOTO", observacao: "", quem: "João", quando });
t("não é água não leva veículo", l2 === "VISTORIA 24/12 14:05 (JOÃO): NÃO É ÁGUA.", l2);
t("junta sem apagar o que já estava escrito", V.juntarNota("CLIENTE PEDIU URGÊNCIA.", l1) === "CLIENTE PEDIU URGÊNCIA.\n" + l1);
t("corrigir troca a linha da vistoria, não empilha", V.juntarNota("CLIENTE PEDIU URGÊNCIA.\n" + l1, l2) === "CLIENTE PEDIU URGÊNCIA.\n" + l2);
t("nota vazia vira só a vistoria", V.juntarNota(null, l1) === l1);
t("não confunde nota que só COMEÇA com a palavra", V.juntarNota("VISTORIA SOLICITADA PELO CLIENTE.", l1) === "VISTORIA SOLICITADA PELO CLIENTE.\n" + l1);

t("etiqueta: põe o veículo e mantém as outras", V.tagsComVeiculo(["OUVIDORIA", "CAMINHÃO"], "AGUA", "MOTO").join() === "OUVIDORIA,MOTO");
t("etiqueta: não é água tira o veículo", V.tagsComVeiculo(["OUVIDORIA", "CAMINHÃO"], "NAO_AGUA", "MOTO").join() === "OUVIDORIA");
t("etiqueta: sem nada vira lista vazia", V.tagsComVeiculo(null, "NADA", null).length === 0);

const rows = [{ "Número OS": "1", "TSS": "TROCAR RAMAL DE ÁGUA" }, { "Número OS": " 1 ", "TSS": "VAZAMENTO DE ÁGUA NO PASSEIO" }, { "Número OS": "2", "TSS": "VAZAMENTO DE ÁGUA NO PASSEIO" }];
t("acha a linha da carteira mesmo com acento diferente", V.linhaDaCarteira(rows, a("1")) === rows[1]);
t("OS fora da carteira devolve null", V.linhaDaCarteira(rows, a("9")) === null);
t("mesma OS, outro serviço, não casa", V.linhaDaCarteira([rows[0]], a("1")) === null);
t("corte: saiu 24/12 às 10:59 fica de fora", V.depoisDoCorte({ competencia_em: "2026-12-24T10:59:00-03:00", detectado_em: "2026-12-24T18:00:00-03:00" }) === false);
t("corte: saiu 24/12 às 11:00 entra", V.depoisDoCorte({ competencia_em: "2026-12-24T11:00:00-03:00" }) === true);
t("corte: a hora vale em qualquer fuso (14:00Z = 11:00 de SP)", V.depoisDoCorte({ competencia_em: "2026-12-24T14:00:00+00:00" }) === true && V.depoisDoCorte({ competencia_em: "2026-12-24T13:59:00+00:00" }) === false);
t("corte: sem competência vale a hora em que o robô viu", V.depoisDoCorte({ detectado_em: "2026-12-25T08:00:00-03:00" }) === true && V.depoisDoCorte({ detectado_em: "2026-12-23T08:00:00-03:00" }) === false);
t("corte: sem data nenhuma fica de fora", V.depoisDoCorte({}) === false);
const e1 = { numero_os: "2652557979", endereco: "RUA SÃO BENEDITO", numero: "2", bairro: "CANTINHO DO CÉU", municipio: "SÃO PAULO" };
t("busca: vazia casa com tudo", V.casaBusca(e1, "") && V.casaBusca(e1, "   "));
t("busca: sem acento e em minúsculas", V.casaBusca(e1, "sao benedito"));
t("busca: pedaço da palavra", V.casaBusca(e1, "bened"));
t("busca: palavras fora de ordem, rua e bairro juntos", V.casaBusca(e1, "cantinho benedito"));
t("busca: uma palavra que não existe derruba", V.casaBusca(e1, "benedito interlagos") === false);
t("busca: pelo número da OS", V.casaBusca(e1, "2557979"));
t("busca: rua + número da porta", V.casaBusca(e1, "benedito 2") && V.casaBusca(e1, "benedito 9") === false);
t("busca: número solto na rua (RUA 3) casa como palavra", V.casaBusca({ numero_os: "1", endereco: "RUA 3", numero: "50" }, "rua 3") && V.casaBusca({ numero_os: "1", endereco: "RUA 3", numero: "50" }, "rua 5"));

/* ── o placar (28/12/2026) ── */
const D = (dia, h, m = 0) => `2026-12-${String(dia).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00-03:00`;
const v = (os, x = {}) => ({ numero_os: os, tss: "VAZAMENTO DE AGUA NO PASSEIO", competencia_em: D(26, 8), detectado_em: D(26, 8, 5), prazo_em: D(27, 8), ...x });
const LP = [
  v("1", { vistoriado_em: D(26, 9), vistoriado_nome: "JOAO", resultado: "AGUA", veiculo: "CAMINHÃO" }),            // 60 min
  v("2", { vistoriado_em: D(26, 10), vistoriado_nome: "JOAO", resultado: "AGUA", veiculo: "MOTO" }),               // 120 min
  v("3", { vistoriado_em: D(26, 11), vistoriado_nome: "MARIA", resultado: "NAO_AGUA" }),                           // 180 min
  v("4", { vistoriado_em: D(27, 9), vistoriado_nome: "MARIA", resultado: "NADA" }),                                // 1500 min, DEPOIS do prazo
  v("5", { fechado_em: D(26, 12) }),                                                                               // saiu sem vistoria
  v("6", { acatado_em: D(26, 9), acatado_nome: "JOAO" }),                                                          // a caminho
  v("7"),                                                                                                          // aguardando
  v("8", { competencia_em: D(24, 10), detectado_em: D(24, 10), vistoriado_em: D(26, 9), resultado: "AGUA", veiculo: "CAMINHÃO" }), // antes do corte das 11h
  v("9", { competencia_em: "2027-01-02T08:00:00-03:00", detectado_em: "2027-01-02T08:00:00-03:00" }),              // outro mês
];
const mes = { iniMs: Date.parse("2026-12-01T00:00:00-03:00"), fimMs: Date.parse("2027-01-01T00:00:00-03:00") };
const P = V.placar(LP, mes);
t("placar: só o que SAIU no período e depois do corte (7 de 9)", P.total === 7, P.total);
t("placar: 4 vistoriados, 1 saiu sem vistoria, 2 aguardando", P.vistoriados === 4 && P.semVistoria === 1 && P.aguardando === 2, P);
t("placar: resultado — 2 água, 1 não é água, 1 nada", P.resultado.AGUA === 2 && P.resultado.NAO_AGUA === 1 && P.resultado.NADA === 1, P.resultado);
t("placar: veículo — 1 caminhão, 1 moto", P.veiculo["CAMINHÃO"] === 1 && P.veiculo["MOTO"] === 1 && P.veiculo["CARRO PEQUENO"] === 0, P.veiculo);
t("placar: caminhão dispensado em 3 (não é água + nada + água de moto)", P.semCaminhao === 3, P.semCaminhao);
t("placar: mediana do tempo até a vistoria = 150 min (60,120,180,1500)", P.tempoMin === 150, P.tempoMin);
t("placar: 3 de 4 vistoriados antes de o prazo vencer", P.noPrazo === 3 && P.comPrazo === 4, [P.noPrazo, P.comPrazo]);
t("placar: por vistoriador, do que fez mais; empate pelo nome", P.porVistoriador.map(x => x.nome + ":" + x.n + ":" + x.tempoMin).join() === "JOAO:2:90,MARIA:2:840", P.porVistoriador);
t("placar: sem período conta tudo depois do corte (8)", V.placar(LP).total === 8, V.placar(LP).total);
t("placar: lista vazia não quebra e o tempo é null", V.placar([]).total === 0 && V.placar([]).tempoMin === null);
t("placar: vistoria sem nome cai em '—'", V.placar([v("1", { vistoriado_em: D(26, 9), resultado: "NADA" })]).porVistoriador[0].nome === "—");
t("duração: minutos, horas e dias", V.duracao(45) === "45m" && V.duracao(150) === "2h 30m" && V.duracao(1500) === "1d 1h" && V.duracao(null) === "—", [V.duracao(45), V.duracao(150), V.duracao(1500)]);

/* ── o histórico do imóvel no cartão ── */
const H = [
  { os: "900", dia: "2026-12-20", tss: "VAZAMENTO DE ÁGUA NO PASSEIO", fam: "VAZAMENTO DE ÁGUA", ex: true, res: "REPARADO RAMAL" },
  { os: "900", dia: "2026-12-19", tss: "VAZAMENTO DE ÁGUA NO PASSEIO", fam: "VAZAMENTO DE ÁGUA", ex: false, res: "FIM DO DIA" },
  { os: "800", dia: "2026-08-02", tss: "TROCAR HIDRÔMETRO PREVENTIVA", fam: "HIDRÔMETRO", ex: true, res: "TROCADO" },
  { os: "700", dia: "2026-11-30", tss: "VAZAMENTO DE AGUA LEITO PAVIMENTADO", fam: "VAZAMENTO DE AGUA", ex: true, res: "REPARADA REDE" },
  { os: "111", dia: "2026-12-26", tss: "VAZAMENTO DE AGUA NO PASSEIO", fam: "VAZAMENTO DE ÁGUA", ex: false, res: "FIM DO DIA" },
];
const R = V.resumoDoImovel(H, "111", Date.parse("2026-12-28T12:00:00-03:00"));
t("imóvel: a própria OS não conta (3 outras)", R.n === 3, R.n);
t("imóvel: 2 são de vazamento de água, com e sem acento", R.vazamentos === 2, R.vazamentos);
t("imóvel: 2 nos últimos 90 dias", R.recentes === 2, R.recentes);
t("imóvel: da mais recente para a mais antiga, uma linha por OS (a última passagem)", R.lista.map(x => x.os + "@" + x.dia).join() === "900@2026-12-20,700@2026-11-30,800@2026-08-02", R.lista);
t("imóvel: sem histórico devolve null", V.resumoDoImovel([], "1") === null && V.resumoDoImovel([H[4]], "111") === null && V.resumoDoImovel(null, "1") === null);
t("PDE: pergunta com e sem o zero da frente", V.variantesDoPde("0445497688").join() === "0445497688,445497688" && V.variantesDoPde("445497688").join() === "445497688,0445497688" && V.variantesDoPde(" ").length === 0, V.variantesDoPde("445497688"));
console.log(falhou ? `\n❌ ${falhou} falha(s)` : "\n✅ PASSOU"); process.exit(falhou ? 1 : 0);
