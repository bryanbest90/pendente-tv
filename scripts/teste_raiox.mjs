/* O raio-x da OS (src/raioX.js), sem navegador.   node scripts/teste_raiox.mjs
   O caso principal é o que o Bryan mostrou em 28/12/2026 (OS 26119862301):
   saiu de manhã como vazamento no passeio, às 10:55 a equipe baixou
   "trata-se de outro serviço", abriu CAVALETE VAZANDO e executou às 11:01. */
import { montarRaioX, porDia, chaveDoInstante, chaveDaParede } from "../src/raioX.js";

let falhas = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { falhas++; console.log("  ✗ " + m); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m} — veio ${JSON.stringify(a)}, esperava ${JSON.stringify(b)}`);

console.log("1. as duas horas");
igual(chaveDaParede("2026-12-28T10:55:00+00:00"), "2026-12-28 10:55", "hora de parede do GEOCALL: lê o texto, não converte");
igual(chaveDaParede("28/12/2026 07:40"), "2026-12-28 07:40", "data brasileira da carteira");
igual(chaveDaParede("2026-12-28"), "2026-12-28", "só o dia");
igual(chaveDaParede("lixo"), "", "o que não é data vira vazio");
igual(chaveDoInstante("2026-12-28T12:10:00+00:00"), "2026-12-28 09:10", "instante de verdade: vai para o relógio de São Paulo");
igual(chaveDoInstante("2026-12-29T01:30:00Z"), "2026-12-28 22:30", "…inclusive quando muda o dia");
igual(chaveDoInstante(null), "", "sem data: vazio");

const VAZ = "VAZAMENTO DE ÁGUA NO PASSEIO", CAV = "CAVALETE VAZANDO";
const caso = () => ({
  os: "26119862301", agoraMs: Date.parse("2026-12-28T18:30:00Z"),      // 15:30 em São Paulo
  abertos: [],
  entradas: [{ tss: VAZ, data_insercao: "2026-12-27", dh_insercao: "2026-12-27T22:15:00" }, { tss: CAV, data_insercao: "2026-12-28", dh_insercao: null }],
  vistoria: [{ tss: VAZ, acatado_em: "2026-12-28T10:05:00Z", acatado_nome: "VISTORIADOR UM", vistoriado_em: "2026-12-28T10:40:00Z", vistoriado_nome: "VISTORIADOR UM", resultado: "NAO_AGUA", veiculo: null, observacao: "é o cavalete" }],
  fotosVistoria: [{ caminho: "a.jpg" }, { caminho: "b.jpg" }],
  emRua: [{ dia: "2026-12-28", equipe: "ANTONIO ERENILDO", tss: VAZ }, { dia: "2026-12-28", equipe: "ANTONIO ERENILDO", tss: VAZ }],
  execucao: [
    { dia: "2026-12-28", tss: VAZ, tse: "", resultado: "TRATA-SE DE OUTRO SERVIÇO", cod_resultado: "904600", executado: false, equipe: "ANTONIO ERENILDO", data_execucao: "2026-12-28T10:55:00+00:00", data_competencia: "2026-12-27T17:40:00+00:00", observacao: "", logradouro: "RUA DAS FLORES, 10", bairro: "JD UM" },
    { dia: "2026-12-28", tss: CAV, tse: "REPARO DE CAVALETE", resultado: "EXECUTADO", cod_resultado: "100", executado: true, equipe: "ANTONIO ERENILDO", data_execucao: "2026-12-28T11:01:00+00:00", data_competencia: "2026-12-28T10:56:00+00:00", observacao: "trocado o registro", logradouro: "RUA DAS FLORES, 10", bairro: "JD UM" },
  ],
  notas: [{ tss: VAZ, nota: "VISTORIA: não é água", tags: ["MOTO"], autor_nome: "VISTORIADOR UM", criado_em: "2026-12-28T10:41:00Z", atualizado_em: "2026-12-28T10:41:00Z" }],
  fotosCarteira: [{ dia: "2026-12-27", tss: VAZ, fora_prazo: false }],
});

console.log("2. o caso de 28/12: a ordem conta a história");
{ const r = montarRaioX(caso());
  igual(r.eventos.map(e => `${e.dia.slice(8)} ${e.hora || "--:--"} ${e.tipo}`), [
    "27 17:40 pedido", "27 22:15 entrada", "28 --:-- entrada", "28 07:05 vistoria", "28 07:40 vistoria", "28 07:41 nota",
    "28 --:-- plano", "28 10:55 naoexec", "28 10:56 pedido", "28 11:01 executado"], "a ordem");
  const en = r.eventos.find(e => e.tipo === "entrada" && e.hora);
  ok(en.detalhe === "chegou 4 h depois do pedido", "a entrada diz quanto levou para chegar (4h35): " + en.detalhe);
  ok(r.eventos.filter(e => e.tipo === "plano").length === 1, "linha repetida do plano não vira dois eventos");
  const v = r.eventos.find(e => /Vistoria feita/.test(e.titulo));
  ok(v.titulo === "Vistoria feita: Não é água" && /é o cavalete/.test(v.detalhe) && /2 fotos/.test(v.detalhe) && v.quem === "VISTORIADOR UM", "a vistoria traz resultado, observação, fotos e quem fez: " + v.titulo + " | " + v.detalhe);
  ok(r.eventos.find(e => e.tipo === "naoexec").titulo === "Não executado: TRATA-SE DE OUTRO SERVIÇO", "a baixa sem execução diz o motivo");
  ok(r.eventos.find(e => e.tipo === "executado").titulo === "Executado: REPARO DE CAVALETE", "a executada diz o que foi feito");
  igual([r.resumo.situacao, r.resumo.dias, r.resumo.idas, r.resumo.equipes, r.resumo.servicos], ["fora da carteira", 0, 1, 1, 2], "resumo: fechada em menos de 24 h, 1 ida, 1 equipe, 2 serviços");
  ok(r.resumo.endereco === "RUA DAS FLORES, 10 · JD UM", "endereço vem da execução: " + r.resumo.endereco);
  igual(r.resumo.naCarteira, { de: "2026-12-27", ate: "2026-12-27", dias: 1, fora: 0 }, "esteve em 1 foto da carteira");
  igual(r.faltou, [], "nada faltou");
  igual(porDia(r.eventos).map(d => [d.dia, d.eventos.length]), [["2026-12-27", 2], ["2026-12-28", 8]], "agrupado por dia"); }

console.log("3. OS aberta");
{ const c = caso(); c.execucao = [c.execucao[0]]; c.agoraMs = Date.parse("2026-12-30T15:00:00Z");
  c.abertos = [{ "Número OS": "26119862301", "TSS": CAV, "Status da OS": "OS Admitida", "Tempo Residual": "3h,10m", "Data de Competência": "28/12/2026 10:56", "Endereço": " RUA DAS FLORES", "Número": "10", "Bairro": "JD UM" }];
  c.fotosCarteira = [{ dia: "2026-12-27", fora_prazo: false }, { dia: "2026-12-28", fora_prazo: true }, { dia: "2026-12-29", fora_prazo: 1 }, { dia: "2026-12-29", fora_prazo: 0 }];
  const r = montarRaioX(c), u = r.eventos[r.eventos.length - 1];
  ok(u.tipo === "agora" && u.titulo === "Aberto na carteira: OS Admitida" && u.detalhe === "tempo residual 3h,10m" && u.hora === "12:00", "o último evento é o agora, com a situação e o residual: " + JSON.stringify([u.titulo, u.detalhe, u.hora]));
  igual([r.resumo.situacao, r.resumo.abertos, r.resumo.dias], ["aberta", 1, 2], "aberta: os dias contam até agora (27/12 17:40 → 30/12 12:00 = 2 dias inteiros)");
  ok(r.resumo.endereco === "RUA DAS FLORES, 10 · JD UM", "endereço vem da carteira quando está aberta");
  igual(r.resumo.naCarteira, { de: "2026-12-27", ate: "2026-12-29", dias: 3, fora: 2 }, "3 dias na foto, 2 deles fora do prazo");
  ok(r.eventos.filter(e => e.tipo === "pedido").length === 2, "a competência do serviço aberto não duplica a que a execução já deu"); }

console.log("4. fonte que falhou não vira 'não houve'");
{ const c = caso(); c.emRua = null; c.notas = null; c.fotosVistoria = null; c.fotosCarteira = null;
  const r = montarRaioX(c);
  igual(r.faltou, ["as fotos da vistoria", "o plano do dia", "as observações", "as fotos da carteira"], "diz o que não conseguiu ler");
  ok(r.eventos.every(e => e.tipo !== "plano" && e.tipo !== "nota"), "e não inventa evento");
  ok(!/foto/.test(r.eventos.find(e => /Vistoria feita/.test(e.titulo)).detalhe), "sem as fotos lidas, a vistoria não diz '0 fotos'");
  ok(r.resumo.naCarteira === null, "sem as fotos da carteira: nulo");
  const v = montarRaioX({ os: "1", execucao: [], entradas: [], emRua: [], vistoria: [], fotosVistoria: [], notas: [], fotosCarteira: [] });
  igual([v.eventos.length, v.resumo.situacao, v.resumo.dias, v.faltou.length], [0, "sem registro", null, 0], "OS que não existe em lugar nenhum: sem registro, e nada faltou"); }

console.log("5. passagem que não encerra, e baixa sem hora");
{ const r = montarRaioX({ os: "9", entradas: [], emRua: [], vistoria: [], fotosVistoria: [], notas: [], fotosCarteira: [],
    execucao: [{ dia: "2026-12-10", tss: "REPOR", resultado: "FIM DO DIA", cod_resultado: "FJL", executado: false, equipe: "EQ A", data_execucao: null },
               { dia: "2026-12-11", tss: "REPOR", tse: "REPOSIÇÃO DE ASFALTO", executado: true, equipe: "EQ B", data_execucao: "2026-12-11T15:00:00+00:00" }] });
  igual(r.eventos.map(e => [e.tipo, e.hora]), [["passagem", null], ["executado", "15:00"]], "FIM DO DIA é passagem, não 'não executado'; sem hora não mostra hora");
  ok(r.eventos[0].titulo === "Passagem sem encerrar: FIM DO DIA", r.eventos[0].titulo);
  igual([r.resumo.idas, r.resumo.equipes], [2, 2], "duas idas, duas equipes"); }

console.log(falhas ? `\nFALHOU: ${falhas} de ${n}` : `\nPASSOU: ${n} verificações`);
process.exit(falhas ? 1 : 0);
