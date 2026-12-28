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
console.log(falhou ? `\n❌ ${falhou} falha(s)` : "\n✅ PASSOU"); process.exit(falhou ? 1 : 0);
