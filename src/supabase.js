// ━━━ SUPABASE ━━━
// Mora aqui, e não no App.jsx, porque o App.jsx não é mais o único
// arquivo que fala com o banco: o src/convias.js também precisa. Duas
// cópias da mesma chave são duas edições no dia em que ela for
// trocada, e a segunda é a que alguém esquece. (02/12/2026)
export const SUPABASE_URL = "https://iggnfikqbdgrvfshxhul.supabase.co";
export const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlnZ25maWtxYmRncnZmc2h4aHVsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU3MDgwNTIsImV4cCI6MjEwMTI4NDA1Mn0.Wnpzw5NK9b55oLwBiuFKcmx5rgG5F39Ka-fdho2aH9E";

/* O MESMO OBJETO A VIDA INTEIRA, com o Authorization trocado por
   dentro. São 34 consultas no site usando `HEADERS`; trocar todas
   para receber o token seria 34 edições e uma esquecida — e a
   esquecida só apareceria no dia em que a tabela dela fosse fechada
   para o anônimo, com aquela parte do site parando calada.

   Mutar o objeto funciona porque todo lugar faz `{...HEADERS}` ou
   `headers:HEADERS` NA HORA da chamada, nunca uma cópia guardada
   antes. Entrando, as consultas passam a ir com o token de quem
   entrou; saindo, voltam para a chave anônima.

   ISTO AINDA NÃO FECHA NADA: a chave anônima continua dentro do
   site e as tabelas continuam liberadas para ela. É o passo que
   PERMITE fechar — o REVOKE é um arquivo de SQL separado, para ser
   rodado com o site aberto na frente. (04/12/2026) */
export const HEADERS = {
  "apikey": SUPABASE_KEY,
  "Authorization": "Bearer " + SUPABASE_KEY,
  "Content-Type": "application/json",
};

export function usarSessao(tok){
  HEADERS.Authorization = "Bearer " + (tok || SUPABASE_KEY);
}

// Com o token da sessão: alcança o que a RLS liberar para a pessoa.
export const authHeaders = tok => ({
  "apikey": SUPABASE_KEY,
  "Authorization": "Bearer " + tok,
  "Content-Type": "application/json",
});
