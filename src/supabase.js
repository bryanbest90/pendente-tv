// ━━━ SUPABASE ━━━
// Mora aqui, e não no App.jsx, porque o App.jsx não é mais o único
// arquivo que fala com o banco: o src/convias.js também precisa. Duas
// cópias da mesma chave são duas edições no dia em que ela for
// trocada, e a segunda é a que alguém esquece. (02/12/2026)
export const SUPABASE_URL = "https://iggnfikqbdgrvfshxhul.supabase.co";
export const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlnZ25maWtxYmRncnZmc2h4aHVsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU3MDgwNTIsImV4cCI6MjEwMTI4NDA1Mn0.Wnpzw5NK9b55oLwBiuFKcmx5rgG5F39Ka-fdho2aH9E";

// A chave anônima sozinha: só alcança o que é público.
export const HEADERS = {
  "apikey": SUPABASE_KEY,
  "Authorization": "Bearer " + SUPABASE_KEY,
  "Content-Type": "application/json",
};

// Com o token da sessão: alcança o que a RLS liberar para a pessoa.
export const authHeaders = tok => ({
  "apikey": SUPABASE_KEY,
  "Authorization": "Bearer " + tok,
  "Content-Type": "application/json",
});
