// ============================================================
// ROBÔS — o aviso de robô parado (27/12/2026)
//
// (Bryan: "vamos fazer o aviso quando o robô para".) Cada robô deixa
// no banco a hora da última rodada e se deu certo (sql/robo_batida.sql;
// quem grava é o orquestrador e a agenda da vistoria, pelo
// comum/batida.js dos robôs). Aqui fica o que o site faz com isso: lê,
// e escreve a frase. A regra de "parado" é do BANCO (`atrasado`), com
// a hora do banco — relógio errado no computador de quem abre o site
// não inventa robô parado.
//
// Roda sozinho:  node scripts/teste_robos.mjs
// ============================================================
import { SUPABASE_URL, HEADERS } from "./supabase.js";

export const duracaoRobo = min => {
  if (min == null || !Number.isFinite(Number(min))) return "";
  const m = Math.max(0, Math.round(Number(min)));
  if (m < 60) return m + " min";
  if (m < 48 * 60) return Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0");
  return Math.floor(m / 1440) + " dias";
};
const p2 = n => String(n).padStart(2, "0");
export const horaRobo = iso => {
  if (!iso) return "";
  const d = new Date(iso); if (isNaN(d)) return "";
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
};

export const parados = robos => (robos || []).filter(r => r && r.atrasado);

/* Robô que só interessa ao administrador. A cópia de segurança
   (nuvem/copia_cron.sh, 30/12/2026) parada não deixa nada desatualizado
   na tela de ninguém: quem tem de saber é quem cuida do sistema. Os
   outros nem veem o aviso; o admin vê, numa linha à parte. */
export const SO_ADMIN = new Set(["copia"]);
export const paradosPara = (robos, admin) => parados(robos).filter(r => admin || !SO_ADMIN.has(r.robo));

/* A frase da faixa, por robô. Diz o FATO (sem rodada boa desde
   quando), e separa os dois casos que pedem providências diferentes:
   o robô TENTA e falha (olhar o erro) ou nem tenta (o orquestrador ou
   a agenda pararam, ou a máquina da nuvem está desligada). */
export function fraseDoRobo(r, agoraMs = Date.now()) {
  const semTentar = !r.ultima_tentativa || (agoraMs - new Date(r.ultima_tentativa).getTime()) / 60000 > r.tolerancia_min;
  const quanto = r.ultima_ok
    ? `sem rodada boa há ${duracaoRobo(r.minutos_sem_ok)} (última: ${horaRobo(r.ultima_ok)})`
    : "ainda não teve nenhuma rodada boa";
  const porque = semTentar ? "não está nem tentando rodar"
    : r.ultimo_resultado === "erro" ? `está tentando e falhando (${r.falhas_seguidas} vez${r.falhas_seguidas === 1 ? "" : "es"} seguida${r.falhas_seguidas === 1 ? "" : "s"})`
    : "";
  return `${r.nome}: ${quanto}${porque ? " — " + porque : ""}`;
}

/* Devolve { robos, agora } | { ausente: true } (o SQL não foi rodado:
   não há o que mostrar, e isso NÃO é aviso) | lança (falha de verdade).
   É GET, então ganha a segunda chance do `fetch` do App quando o banco
   demora — aqui dentro usa o fetch comum, e quem chama tenta de novo
   no minuto seguinte. */
export async function lerRobos() {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/robos_estado`, { headers: { ...HEADERS } });
  const txt = await r.text();
  if (!r.ok) {
    if (r.status === 404 || /"code"\s*:\s*"(PGRST202|42883)"/.test(txt)) return { ausente: true };
    throw new Error(`${r.status} ${txt.slice(0, 160)}`);
  }
  let j = null; try { j = JSON.parse(txt); } catch { /* vazio */ }
  if (!j || !Array.isArray(j.robos)) throw new Error("resposta sem a lista de robôs");
  return { robos: j.robos, agora: j.agora };
}
