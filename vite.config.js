import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/* A VERSÃO DO SITE (30/12/2026). Cada montagem ganha um número — a hora
   em que foi feita — gravado em dois lugares: dentro do site
   (__VERSAO__) e no arquivo /versao.json. A página aberta relê o
   arquivo e, vendo número maior que o dela, avisa que saiu versão nova
   (src/versao.js, src/AvisoVersao.jsx). */
const VERSAO = String(Date.now())
function versaoDoSite() {
  return {
    name: 'versao-do-site',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'versao.json',
        source: JSON.stringify({ versao: VERSAO, feita_em: new Date(Number(VERSAO)).toISOString() }) })
    },
  }
}

export default defineConfig({
  plugins: [react(), versaoDoSite()],
  define: { __VERSAO__: JSON.stringify(VERSAO) },
})
