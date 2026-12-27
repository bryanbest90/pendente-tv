// O TESTE ÚNICO, para rodar ANTES de publicar:   npm test
//
// (Bryan, 27/12/2026: "e os testes antes da publicação".) Os testes já
// existiam, espalhados, e eram rodados um a um, de cabeça. Este arquivo
// compila o site, sobe a prévia, roda TODOS e diz no fim, numa tabela,
// qual passou e qual falhou. Sai com código 1 se algum falhar.
//
//   npm test                 tudo
//   npm test -- contas       só as contas (sem navegador, segundos)
//   npm test -- vistoria     só os testes cujo nome contém "vistoria"
//
// Um teste PASSA quando sai com código 0, escreve "PASSOU" e não escreve
// "FALHOU"/"FALHA(S)". Teste que não diz nem uma coisa nem outra conta
// como FALHA: teste mudo não prova nada.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PORTA = 4173;
const filtro = process.argv.slice(2).filter(a => !a.startsWith("-"));
const soContas = filtro.includes("contas");
const casa = n => !filtro.length || soContas || filtro.some(f => n.includes(f));

// Ferramentas, não testes: tiram retrato ou gravam peça para comparar à mão.
const FERRAMENTAS = new Set(["e2e.js", "retrato.js", "teste_ruas.js", "teste_producao.js",
  // medem a divisão do itinerário e imprimem números; não têm certo e errado
  "teste_distribuir.mjs", "teste_distribuir_rua.mjs", "teste_exemplo_rota.mjs"]);
const LIMITE_MS = 6 * 60 * 1000;

const contas = fs.readdirSync(path.join(RAIZ, "scripts")).filter(f => /^teste_.*\.mjs$/.test(f) && !FERRAMENTAS.has(f)).sort();
const visuais = soContas ? [] : fs.readdirSync(path.join(RAIZ, "scripts/teste_visual"))
  .filter(f => f.endsWith(".js") && !FERRAMENTAS.has(f)).sort();

function rodar(cmd, args, opts = {}) {
  return new Promise(res => {
    const p = spawn(cmd, args, { cwd: RAIZ, env: { ...process.env, ...(opts.env || {}) } });
    let saida = ""; const junta = d => { saida += d; };
    p.stdout.on("data", junta); p.stderr.on("data", junta);
    const t = setTimeout(() => { saida += "\n[estourou o tempo]"; p.kill("SIGKILL"); }, opts.limite || LIMITE_MS);
    p.on("close", code => { clearTimeout(t); res({ code, saida }); });
  });
}
const veredito = ({ code, saida }) => {
  if (code !== 0) return "FALHOU (código " + code + ")";
  if (/FALHOU|FALHA\(S\)|falha\(s\)/.test(saida)) return "FALHOU";
  if (!/PASSOU|tudo certo/.test(saida)) return "FALHOU (não disse PASSOU)";
  return "passou";
};
const portaAberta = () => new Promise(res => {
  const s = net.connect(PORTA, "127.0.0.1"); s.on("connect", () => { s.destroy(); res(true); }); s.on("error", () => res(false));
});

const resultado = []; let previa = null, tmp = null;
const anota = (nome, r, t0) => {
  const v = veredito(r), seg = ((Date.now() - t0) / 1000).toFixed(0);
  resultado.push({ nome, v, seg });
  console.log((v === "passou" ? "  ok      " : "  FALHOU  ") + nome + "  (" + seg + " s)");
  if (v !== "passou") console.log(r.saida.split("\n").filter(l => /FALHOU|FALHA|Error|erro|estourou/i.test(l)).slice(0, 12).map(l => "            " + l).join("\n"));
};

try {
  console.log("\n1. As contas (sem navegador)");
  for (const f of contas.filter(casa)) { const t0 = Date.now(); anota(f, await rodar("node", ["scripts/" + f]), t0); }

  if (visuais.filter(casa).length) {
    console.log("\n2. Compilando o site");
    const b = spawnSync("npx", ["vite", "build"], { cwd: RAIZ, encoding: "utf8" });
    if (b.status !== 0) { console.log(b.stdout + b.stderr); throw new Error("o site não compila"); }
    console.log("  ok      compilou");

    if (await portaAberta()) throw new Error("a porta " + PORTA + " já está em uso: feche a prévia antiga antes (ela pode ser de uma versão velha do site)");
    previa = spawn("npx", ["vite", "preview", "--port", String(PORTA), "--strictPort"], { cwd: RAIZ, stdio: "ignore", detached: true });
    for (let i = 0; i < 60 && !(await portaAberta()); i++) await new Promise(r => setTimeout(r, 250));
    if (!(await portaAberta())) throw new Error("a prévia não subiu");

    // Os testes de navegador são CommonJS e o projeto é módulo: rodam de
    // uma cópia .cjs, com os caminhos de fora do repositório trocados.
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ptv-testes-"));
    fs.mkdirSync(path.join(tmp, "out"));
    for (const f of fs.readdirSync(path.join(RAIZ, "scripts/teste_visual")).filter(f => f.endsWith(".js"))) {
      const txt = fs.readFileSync(path.join(RAIZ, "scripts/teste_visual", f), "utf8")
        .replaceAll("/home/claude/e2e/e2e.js", "./e2e.cjs").replaceAll("'./e2e.js'", "'./e2e.cjs'")
        .replaceAll("/home/claude/e2e/out/", tmp + "/out/").replaceAll("'./out/", "'" + tmp + "/out/");
      fs.writeFileSync(path.join(tmp, f.replace(/\.js$/, ".cjs")), txt);
    }
    console.log("\n3. As telas (navegador de teste)");
    for (const f of visuais.filter(casa)) { const t0 = Date.now(); anota(f, await rodar("node", [path.join(tmp, f.replace(/\.js$/, ".cjs"))]), t0); }
  }
} catch (e) {
  resultado.push({ nome: "(preparo)", v: "FALHOU: " + e.message, seg: 0 });
  console.log("  FALHOU  " + e.message);
} finally {
  if (previa) { try { process.kill(-previa.pid, "SIGKILL"); } catch { /* já saiu */ } }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}

const ruins = resultado.filter(r => r.v !== "passou");
console.log("\n" + "=".repeat(60));
console.log(resultado.length + " teste(s): " + (resultado.length - ruins.length) + " passaram, " + ruins.length + " falharam");
for (const r of ruins) console.log("  FALHOU  " + r.nome + " — " + r.v);
console.log(ruins.length || !resultado.length ? "\nNÃO PUBLICAR" : "\nPODE PUBLICAR");
process.exit(ruins.length || !resultado.length ? 1 : 0);
