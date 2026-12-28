// ============================================================
// CONTA — criar a conta, confirmar o e-mail, entrar (27/12/2026)
//
// (Bryan: "o cadastro, acredito que temos que validar através do
// email, travar ainda não, um registro simples, nome, email e
// confirmar senha".)
//
// O cadastro continua ABERTO: qualquer pessoa cria conta. O que muda é
// que a conta só entra depois de provar que o e-mail é dela — o
// Supabase manda um e-mail com um link (e um código de 6 números, se o
// modelo do e-mail tiver o código), e a conta só vale depois disso.
//
// QUEM LIGA ISSO É O SUPABASE, NÃO O SITE (Authentication → "Confirm
// email"). Com a confirmação DESLIGADA o cadastro devolve a sessão na
// hora e a pessoa entra direto, como sempre foi; LIGADA, devolve só o
// usuário, e o site mostra a tela de "confira o seu e-mail". O site
// serve dos dois jeitos — a ordem de ligar lá e publicar aqui não
// importa.
//
// O E-MAIL SÓ CHEGA COM UM SERVIDOR DE E-MAIL PRÓPRIO configurado no
// Supabase (SMTP). Sem ele o Supabase só entrega para quem é da equipe
// do projeto e no máximo 2 por hora — é por isso que "o e-mail nunca
// chega" estava escrito no sql/producao.sql.
//
// A conta roda sozinha:  node scripts/teste_conta.mjs
// ============================================================
import { SUPABASE_URL, SUPABASE_KEY } from "./supabase.js";

const CAB = { "apikey": SUPABASE_KEY, "Content-Type": "application/json" };

// Devolve a frase do que falta, ou "" quando está tudo certo.
export function validarCadastro({ nome, email, senha, senha2 }) {
  const n = String(nome || "").trim().replace(/\s+/g, " ");
  if (n.length < 3) return "Escreva o seu nome.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim())) return "Esse e-mail não parece certo. Confira se não faltou um pedaço.";
  if (String(senha || "").length < 6) return "A senha precisa de pelo menos 6 letras ou números.";
  if (senha !== senha2) return "As duas senhas não estão iguais. Digite de novo.";
  return "";
}
export const nomeLimpo = nome => String(nome || "").trim().replace(/\s+/g, " ").slice(0, 80);

/* O QUE O SUPABASE RESPONDEU, EM PORTUGUÊS. Vai pelo CÓDIGO do erro
   (`error_code`); o texto em inglês é só a reserva, porque muda de
   versão para versão. Mensagem que a pessoa não entende vira "o site
   está quebrado" — e quase sempre é um e-mail digitado errado. */
const FRASES = {
  email_not_confirmed: "Este e-mail ainda não foi confirmado. Abra o e-mail que enviamos e clique no link.",
  invalid_credentials: "E-mail ou senha errados.",
  user_already_exists: "Este e-mail já tem conta. Use \"entrar\".",
  email_exists: "Este e-mail já tem conta. Use \"entrar\".",
  weak_password: "Senha fraca demais. Use pelo menos 6 letras ou números.",
  over_email_send_rate_limit: "Muitos e-mails pedidos em pouco tempo. Espere alguns minutos e tente de novo.",
  over_request_rate_limit: "Muitas tentativas em pouco tempo. Espere um minuto e tente de novo.",
  email_address_not_authorized: "O sistema ainda não consegue mandar e-mail para este endereço (falta configurar o servidor de e-mail no Supabase). Avise quem administra o sistema.",
  email_address_invalid: "O Supabase recusou este e-mail. Confira se está escrito certo.",
  otp_expired: "Código ou link errado, ou já vencido. Peça um e-mail novo.",
  signup_disabled: "A criação de contas está desligada. Avise quem administra o sistema.",
  email_provider_disabled: "A criação de contas por e-mail está desligada. Avise quem administra o sistema.",
  validation_failed: "O Supabase não aceitou os dados. Confira o e-mail e a senha.",
  unexpected_failure: "O sistema não conseguiu mandar o e-mail de confirmação (o servidor de e-mail do Supabase recusou). Avise quem administra o sistema.",
};
const POR_TEXTO = [
  [/email not confirmed/i, "email_not_confirmed"],
  [/invalid login credentials/i, "invalid_credentials"],
  [/already registered|already been registered/i, "user_already_exists"],
  [/rate limit/i, "over_email_send_rate_limit"],
  [/not authorized/i, "email_address_not_authorized"],
  [/expired|invalid.*token|token.*invalid/i, "otp_expired"],
  [/error sending/i, "unexpected_failure"],
  [/password should be|weak/i, "weak_password"],
];
export function codigoDoErro(j) {
  const cod = j && (j.error_code || (typeof j.code === "string" ? j.code : ""));
  if (cod && FRASES[cod]) return cod;
  const txt = j && (j.error_description || j.msg || j.message || j.error) || "";
  for (const [re, c] of POR_TEXTO) if (re.test(String(txt))) return c;
  return cod || "";
}
export function fraseDoErro(j, reserva = "Não deu certo. Tente de novo.") {
  const cod = codigoDoErro(j);
  if (FRASES[cod]) return FRASES[cod];
  const txt = j && (j.error_description || j.msg || j.message);
  return txt ? reserva + " (" + String(txt).slice(0, 140) + ")" : reserva;
}
function erroDe(j, reserva) { const e = new Error(fraseDoErro(j, reserva)); e.codigo = codigoDoErro(j); return e; }

const sessaoDe = j => ({ access_token: j.access_token, refresh_token: j.refresh_token,
  expires_at: j.expires_at || Math.floor(Date.now() / 1000) + Number(j.expires_in || 3600) });

async function pedir(caminho, corpo) {
  let res;
  try { res = await fetch(SUPABASE_URL + "/auth/v1/" + caminho, { method: "POST", headers: CAB, body: JSON.stringify(corpo) }); }
  catch { const e = new Error("Sem conexão com o servidor. Confira a internet e tente de novo."); e.codigo = "conexao"; throw e; }
  const j = await res.json().catch(() => ({}));
  return { res, j };
}

export async function entrarComSenha(email, senha) {
  const { res, j } = await pedir("token?grant_type=password", { email: String(email).trim().toLowerCase(), password: senha });
  if (!res.ok) throw erroDe(j, "Não consegui entrar.");
  return j;   // access_token, refresh_token, expires_at, user
}

/* Devolve { sessao } (confirmação desligada: entra na hora) ou
   { confirmar: true, email } (ligada: falta clicar no e-mail).

   E-MAIL QUE JÁ TEM CONTA: com a confirmação ligada o Supabase NÃO
   devolve erro — devolve um usuário de mentira, sem `identities`, para
   não revelar quem tem conta. Sem esta conferência a tela diria
   "enviamos um e-mail" para um e-mail que nunca vai chegar. */
export async function criarConta({ nome, email, senha, voltarPara }) {
  const q = voltarPara ? "?redirect_to=" + encodeURIComponent(voltarPara) : "";
  const em = String(email).trim().toLowerCase();
  const { res, j } = await pedir("signup" + q, { email: em, password: senha, data: { nome: nomeLimpo(nome) } });
  if (!res.ok) throw erroDe(j, "Não consegui criar a conta.");
  if (j.access_token) return { sessao: sessaoDe(j) };
  const u = j.user || j;
  if (Array.isArray(u.identities) && u.identities.length === 0) throw erroDe({ error_code: "user_already_exists" });
  return { confirmar: true, email: em };
}

export async function reenviarConfirmacao(email, voltarPara) {
  const q = voltarPara ? "?redirect_to=" + encodeURIComponent(voltarPara) : "";
  const { res, j } = await pedir("resend" + q, { type: "signup", email: String(email).trim().toLowerCase() });
  if (!res.ok) throw erroDe(j, "Não consegui reenviar o e-mail.");
}

// O código de 6 números do e-mail (só existe se o modelo do e-mail o tiver).
export async function confirmarCodigo(email, codigo) {
  const { res, j } = await pedir("verify", { type: "signup", email: String(email).trim().toLowerCase(), token: String(codigo).replace(/\D/g, "") });
  if (!res.ok || !j.access_token) throw erroDe(res.ok ? { error_code: "otp_expired" } : j, "Não consegui confirmar.");
  return sessaoDe(j);
}

/* O BOTÃO DO E-MAIL ABRE O SITE, E QUEM CONFIRMA É O CLIQUE DA PESSOA
   (28/12/2026). O link direto do Supabase ({{ .ConfirmationURL }})
   confirma a conta para QUALQUER UM que o abra — e o filtro de e-mail
   de empresa (Safe Links do Microsoft 365) abre todo link que chega,
   para conferir vírus. Resultado: a conta ficava confirmada sozinha, e
   quem a criou entrava sem nunca ter aberto o e-mail. Agora o botão
   traz `?confirmar=<token_hash>` para o site; abrir essa página não
   pede nada ao Supabase, só o botão dela pede. */
export function lerPedidoDeConfirmacao(search) {
  let h = "";
  try { h = new URLSearchParams(String(search || "")).get("confirmar") || ""; } catch { h = ""; }
  return /^[A-Za-z0-9_-]{16,200}$/.test(h) ? h : "";
}
export async function confirmarPeloLink(tokenHash) {
  const { res, j } = await pedir("verify", { type: "email", token_hash: String(tokenHash) });
  if (!res.ok || !j.access_token) throw erroDe(res.ok ? { error_code: "otp_expired" } : j, "Não consegui confirmar.");
  return sessaoDe(j);
}

/* A VOLTA DO E-MAIL. Clicar no link do e-mail traz a pessoa de volta
   ao site com a sessão depois do "#" do endereço
   (#access_token=…&refresh_token=…&type=signup) — ou com o erro
   (#error=…&error_code=otp_expired), quando o link já foi usado ou
   venceu. Devolve null quando o endereço não é uma volta do e-mail. */
export function lerRetornoDoEmail(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h || !/(^|&)(access_token|error|error_code)=/.test(h)) return null;
  const p = new URLSearchParams(h);
  if (p.get("error") || p.get("error_code")) {
    return { erro: fraseDoErro({ error_code: p.get("error_code"), error_description: (p.get("error_description") || "").replace(/\+/g, " ") },
      "O link do e-mail não funcionou.") };
  }
  const at = p.get("access_token"), rt = p.get("refresh_token");
  if (!at || !rt) return null;
  return { tipo: p.get("type") || "", sessao: sessaoDe({ access_token: at, refresh_token: rt,
    expires_at: Number(p.get("expires_at")) || 0, expires_in: p.get("expires_in") }) };
}
