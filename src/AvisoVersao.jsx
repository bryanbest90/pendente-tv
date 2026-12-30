/* ════════════════════════════════════════════════════════════
   AvisoVersao.jsx — O AVISO "SAIU UMA VERSÃO NOVA DO SITE" (30/12/2026).
   Fica ao lado do App (no main.jsx), para valer em toda tela: login,
   abas, vistoria e TV. A conta mora no src/versao.js.

   A página relê o /versao.json 1 minuto depois de abrir, depois de 5
   em 5 minutos, e quando a aba volta a ficar à vista. Havendo versão
   mais nova:
     · tela comum: uma faixa pequena EMBAIXO, no meio (em cima ela
       tapava o título da página), com "Atualizar agora" e
       "Depois" (que cala o aviso por uma hora);
     · TV: conta 8 segundos na tela e recarrega sozinha — uma vez por
       versão (ver `decidir`).
   Quem lê é o fetch DO NAVEGADOR, não o do núcleo: isto não é o banco.
   ════════════════════════════════════════════════════════════ */
import { useEffect, useState, useCallback } from "react";
import { MINHA, lerRemota, decidir, UMA_HORA } from "./versao.js";
import { C, FONTE_UI } from "./nucleo.jsx";

const K_REC = "pt-versao-recarregada", K_ADIADA = "pt-versao-adiada";
const ls = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lerAdiada = () => { try { return JSON.parse(sessionStorage.getItem(K_ADIADA) || "null"); } catch { return null; } };
// `pt-versao-cada` (em segundos) é só do teste: encurta a espera.
const cadaMs = () => { const n = Number(ls("pt-versao-cada")); return n >= 1 ? n * 1000 : 0; };

async function lerVersaoDoSite() {
  try {
    const r = await window.fetch("/versao.json?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) return null;
    return lerRemota(await r.json());
  } catch { return null; }
}

export function AvisoVersao() {
  const [estado, setEstado] = useState(null);   // null | {tipo:"aviso",remota} | {tipo:"tv",remota,faltam}

  const recarregar = useCallback(remota => {
    try { localStorage.setItem(K_REC, String(remota)); } catch {}
    window.location.reload();
  }, []);

  useEffect(() => {
    if (!MINHA) return;
    let vivo = true, ultima = 0;
    const olhar = async () => {
      ultima = Date.now();
      const remota = await lerVersaoDoSite();
      if (!vivo) return;
      const o = decidir({ minha: MINHA, remota, tv: ls("pt-tv") === "1", jaRecarreguei: ls(K_REC), adiada: lerAdiada(), agoraMs: Date.now() });
      setEstado(antes => o === "nada" ? null
        : o === "recarregar" ? (antes && antes.tipo === "tv" && antes.remota === remota ? antes : { tipo: "tv", remota, faltam: 8 })
        : { tipo: "aviso", remota });
    };
    const curto = cadaMs();
    const t0 = setTimeout(olhar, curto || 60000);
    const t1 = setInterval(olhar, curto || 5 * 60000);
    const aoVoltar = () => { if (document.visibilityState === "visible" && Date.now() - ultima > (curto || 60000)) olhar(); };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => { vivo = false; clearTimeout(t0); clearInterval(t1); document.removeEventListener("visibilitychange", aoVoltar); };
  }, []);

  // a contagem da TV
  const naTv = estado && estado.tipo === "tv" ? estado.remota : null;
  useEffect(() => {
    if (!naTv) return;
    const t = setInterval(() => setEstado(e => {
      if (!e || e.tipo !== "tv") return e;
      if (e.faltam <= 1) { recarregar(e.remota); return { ...e, faltam: 0 }; }
      return { ...e, faltam: e.faltam - 1 };
    }), 1000);
    return () => clearInterval(t);
  }, [naTv, recarregar]);

  if (!estado) return null;
  const caixa = { position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", zIndex: 3000, maxWidth: "calc(100vw - 24px)",
    display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", justifyContent: "center",
    padding: "9px 14px", borderRadius: 10, background: C.card, border: `1px solid ${C.accent}`, color: C.text,
    fontFamily: FONTE_UI, fontSize: 13, boxShadow: "0 6px 24px rgba(0,0,0,0.35)" };
  if (estado.tipo === "tv")
    return <div data-versao-tv style={{ ...caixa, bottom: "auto", top: 14, fontSize: 16, padding: "12px 20px" }}>
      🔄 Saiu uma versão nova do site. Atualizando em <b>{estado.faltam}</b> s…
    </div>;
  const botao = cheio => ({ cursor: "pointer", fontFamily: FONTE_UI, fontSize: 12.5, fontWeight: 600, padding: "6px 12px", borderRadius: 8,
    border: `1px solid ${cheio ? C.accent : C.border}`, background: cheio ? C.accent : "transparent", color: cheio ? "#fff" : C.textMuted });
  return <div data-versao-nova role="status" style={caixa}>
    <span>🔄 Saiu uma <b>versão nova</b> do site.</span>
    <span style={{ display: "flex", gap: 8 }}>
      <button data-versao-atualizar style={botao(true)} onClick={() => recarregar(estado.remota)}
        title="Recarrega a página para pegar a versão nova. O que não foi salvo nesta tela se perde.">Atualizar agora</button>
      <button data-versao-depois style={botao(false)} title="Some por uma hora; a página continua na versão antiga até você atualizar."
        onClick={() => { try { sessionStorage.setItem(K_ADIADA, JSON.stringify({ versao: estado.remota, ate: Date.now() + UMA_HORA })); } catch {} setEstado(null); }}>Depois</button>
    </span>
  </div>;
}
