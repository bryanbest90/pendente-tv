# Teste da IA contra as fotos que o Bryan julgou

Os programas que montam os lotes e comparam as respostas. Em novembro eles
se perderam; desta vez ficam aqui. **Nenhuma foto e nenhum veredito vão
para o repositório** — só os programas.

Tudo roda numa pasta de trabalho fora do repositório (`/home/claude/teste_ia`):

1. `contar.py <julgadas.json>` — o que veio no arquivo exportado pela aba Análise.
2. `baixar.py <julgadas.json> fotos/` — baixa as fotos pelos links (valem dois dias).
   Guardar depois o arquivo SEM os links em `dados/gabarito.json`.
3. `montar_lote.py N` — sorteia 27 fotos + 3 repetidas, grava `lotes/loteNN/p01..p30.jpg`
   e a chave em `dados/loteNN_chave.json`. Não imprime veredito nem composição.
4. Quem julga lê só a pasta do lote, com a `espiao/REGRA_JULGAMENTO_v6.txt` do
   repositório dos robôs, e grava `dados/loteNN_respostas.txt` ANTES de abrir a chave.
5. `comparar.py N` — a tabela de acertos e discordâncias.
6. `pagina.py N` — a página com as fotos, o veredito dele e o da IA lado a lado.
