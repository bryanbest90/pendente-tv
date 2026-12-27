// As regras do cadastro (src/conta.js), sem navegador. O Supabase é de mentira.
//   node scripts/teste_conta.mjs
import { validarCadastro, nomeLimpo, codigoDoErro, fraseDoErro, criarConta, entrarComSenha, reenviarConfirmacao, confirmarCodigo, lerRetornoDoEmail } from "../src/conta.js";
let falhas = 0; const ok = (c, m, x) => { console.log((c ? "  ok  " : "  FALHOU  ") + m + (c || x === undefined ? "" : "  -> " + JSON.stringify(x))); if (!c) falhas++; };

console.log("1. o que a tela exige antes de mandar");
const bom = { nome: "Ana Souza", email: "ana@empresa.com", senha: "abc123", senha2: "abc123" };
ok(validarCadastro(bom) === "", "os quatro campos certos: passa");
ok(/nome/i.test(validarCadastro({ ...bom, nome: "  a " })), "nome vazio ou de uma letra: recusa");
ok(/e-mail/i.test(validarCadastro({ ...bom, email: "ana@empresa" })) && /e-mail/i.test(validarCadastro({ ...bom, email: "ana empresa.com" })), "e-mail sem ponto ou sem arroba: recusa");
ok(/6/.test(validarCadastro({ ...bom, senha: "abc", senha2: "abc" })), "senha curta: recusa");
ok(/iguais/i.test(validarCadastro({ ...bom, senha2: "abc124" })), "as duas senhas diferentes: recusa");
ok(nomeLimpo("  Ana   de  Souza ") === "Ana de Souza" && nomeLimpo("x".repeat(200)).length === 80, "o nome vai limpo e com tamanho máximo");

console.log("2. o erro do Supabase em português");
ok(codigoDoErro({ error_code: "email_not_confirmed" }) === "email_not_confirmed" && codigoDoErro({ msg: "Email not confirmed" }) === "email_not_confirmed", "pelo código, e pelo texto quando o código não vem");
ok(/já tem conta/.test(fraseDoErro({ msg: "User already registered" })), "já registrado");
ok(/servidor de e-mail/.test(fraseDoErro({ error_code: "email_address_not_authorized" })), "sem servidor de e-mail: diz a causa, não 'tente de novo'");
ok(/Espere/.test(fraseDoErro({ error_code: "over_email_send_rate_limit" })), "limite de e-mails");
ok(/errados/.test(fraseDoErro({ error_code: "invalid_credentials" })), "senha errada");
ok(/coisa estranha/.test(fraseDoErro({ msg: "coisa estranha" }, "Não deu.")) && fraseDoErro({}, "Não deu.") === "Não deu.", "erro desconhecido: a reserva, com o texto do banco quando há");

console.log("3. a volta do e-mail (o que vem depois do # no endereço)");
ok(lerRetornoDoEmail("") === null && lerRetornoDoEmail("#secao") === null && lerRetornoDoEmail("#vistoria=1") === null, "endereço comum: não é volta do e-mail");
let v = lerRetornoDoEmail("#access_token=AAA&expires_at=1900000000&expires_in=3600&refresh_token=RRR&token_type=bearer&type=signup");
ok(v && v.sessao.access_token === "AAA" && v.sessao.refresh_token === "RRR" && v.sessao.expires_at === 1900000000 && v.tipo === "signup", "link bom: devolve a sessão", v);
v = lerRetornoDoEmail("#access_token=AAA&expires_in=3600&refresh_token=RRR");
ok(v && Math.abs(v.sessao.expires_at - (Date.now() / 1000 + 3600)) < 5, "sem expires_at: calcula pelo expires_in");
v = lerRetornoDoEmail("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
ok(v && /vencido/.test(v.erro) && !v.sessao, "link vencido ou já usado: vira frase, não sessão", v);
ok(lerRetornoDoEmail("#access_token=AAA") === null, "token sem o refresh: não inventa sessão");

console.log("4. as chamadas (Supabase de mentira)");
const pedidos = []; let resposta;
globalThis.fetch = async (url, o) => { pedidos.push({ url: String(url), corpo: JSON.parse(o.body) }); const r = resposta;
  return { ok: r.status < 300, status: r.status, json: async () => r.corpo }; };
resposta = { status: 200, corpo: { access_token: "A", refresh_token: "R", expires_at: 5, user: { id: "u" } } };
let r = await criarConta({ ...bom, nome: "  Ana   Souza ", email: " Ana@Empresa.com ", voltarPara: "https://site/x" });
const p = pedidos.at(-1);
ok(r.sessao && r.sessao.access_token === "A" && !r.confirmar, "confirmação DESLIGADA: devolve a sessão, entra direto");
ok(/\/auth\/v1\/signup\?redirect_to=https%3A%2F%2Fsite%2Fx$/.test(p.url) && p.corpo.email === "ana@empresa.com" && p.corpo.data.nome === "Ana Souza", "manda o nome limpo, o e-mail em minúsculas e para onde o link volta", p);
resposta = { status: 200, corpo: { id: "u", email: "ana@empresa.com", identities: [{ id: "i" }] } };
r = await criarConta(bom);
ok(r.confirmar && r.email === "ana@empresa.com" && !r.sessao, "confirmação LIGADA: 'falta confirmar', sem sessão");
resposta = { status: 200, corpo: { id: "falso", email: "ana@empresa.com", identities: [] } };
let e = await criarConta(bom).catch(x => x);
ok(e instanceof Error && e.codigo === "user_already_exists" && /já tem conta/.test(e.message), "e-mail que já tem conta (usuário de mentira, sem identities): diz, em vez de prometer um e-mail que não chega", e && e.message);
resposta = { status: 429, corpo: { error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" } };
e = await criarConta(bom).catch(x => x); ok(/Espere/.test(e.message), "recusa do Supabase vira frase");
resposta = { status: 400, corpo: { error_code: "email_not_confirmed", msg: "Email not confirmed" } };
e = await entrarComSenha("a@b.com", "x").catch(x => x); ok(e.codigo === "email_not_confirmed", "entrar sem ter confirmado: o erro leva o código (a tela troca para 'confira o e-mail')");
resposta = { status: 200, corpo: {} };
await reenviarConfirmacao(" A@B.com ", "https://site/"); ok(pedidos.at(-1).corpo.type === "signup" && pedidos.at(-1).corpo.email === "a@b.com" && /resend\?redirect_to=/.test(pedidos.at(-1).url), "reenviar: tipo signup, e-mail limpo");
resposta = { status: 200, corpo: { access_token: "A2", refresh_token: "R2", expires_in: 3600 } };
r = await confirmarCodigo("a@b.com", " 123 456 "); ok(r.access_token === "A2" && pedidos.at(-1).corpo.token === "123456" && pedidos.at(-1).corpo.type === "signup", "código: só os números vão, e volta a sessão");
resposta = { status: 403, corpo: { error_code: "otp_expired", msg: "Token has expired or is invalid" } };
e = await confirmarCodigo("a@b.com", "000000").catch(x => x); ok(/vencido/.test(e.message), "código errado: frase clara");
globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
e = await entrarComSenha("a@b.com", "x").catch(x => x); ok(e.codigo === "conexao" && /internet/.test(e.message), "sem internet: diz isso");

console.log(falhas ? "\nFALHOU: " + falhas : "\nPASSOU"); process.exit(falhas ? 1 : 0);
