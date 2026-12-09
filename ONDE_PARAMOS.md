# Onde paramos

Este arquivo existe para abrir conversa nova sem gastar meia hora
recontando o que já foi feito. O `CLAUDE.md` guarda o que vale **para
sempre**; aqui fica o que vale **agora** e muda toda semana.

## Como começar uma conversa nova

Cole isto, e nada mais:

```
Leia o ONDE_PARAMOS.md e o CLAUDE.md do repositório bryanbest90/pendente-tv
antes de responder. Hoje eu quero: <o que você quer>
```

Se o repositório ainda não estiver na sessão, eu mesmo o trago — é um
comando meu, você não precisa fazer nada.

## Por que conversa nova economiza

Uma conversa carrega tudo o que já foi dito, do começo, **a cada nova
mensagem**. Então a mensagem número 80 custa muitas vezes o que custou a
número 3, mesmo sendo a mesma pergunta. Conversa longa não é mais
inteligente, é só mais cara.

A regra prática: **uma conversa por assunto**. Terminou o relatório do
CONVIAS, fecha. Começou o painel admin, abre outra. Quando eu avisar que
a conversa foi resumida, é sinal de que ela já passou do ponto — é a hora
de atualizar este arquivo e recomeçar.

---

## O que está no ar agora

**Site** (`bryanbest90/pendente-tv`, Vercel): o login é a primeira
página; quem entra cai sempre na aba Pendente. O menu lateral tem o
círculo com as iniciais no topo e, no rodapé, o botão Admin (só para
quem é admin) e o Sair. Conta nova enxerga só a Pendente até alguém
liberar o resto pela aba Admin.

**Acesso aos dados**: fechado em 04/12/2026. Todas as consultas do site
vão com o token de quem entrou, e a chave anônima não lê mais nada além
da `pendente_meta`. Conferido passando por todas as abas.

**Robôs** (`bryanbest90/robos-pendente-tv`, VPS `179.197.239.219`,
pasta `~/robos-nuvem`, serviços `robos` e `robos-fotos`): pendente,
execuções, resumo do dia e fotos. A varredura automática do CONVIAS só
enfileira das 19h às 7h, e tem o botão "varrer agora" na aba para
testar fora disso.

**SQL já rodado no Supabase**: `admin_acesso.sql`, `fechar_anonimo.sql`,
`convias_coleta.sql`, `convias_relatorio.sql`, `analise_andamento.sql`,
`fechar_escrita.sql`, `exec_abas.sql`, `coordenada_polo.sql`,
`historico_ponto.sql`.

**Auditoria de 08/12/2026** (o que mudou na tela): a carteira é
conferida contra o total anunciado antes de ser mostrada; a contagem
de prazo acompanha o relógio, sem esperar o robô; o cabeçalho diz há
quanto tempo é o dado e fica âmbar depois de 3 horas; e quatro
leituras que podiam ser cortadas em mil linhas passaram a ler até o
fim. Detalhe no `CLAUDE.md` (Dados, Prazo, Permissões, PostgREST).

**O histórico de execuções está carregado desde agosto de 2025**
(07/12/2026). A `execucao` saiu de ~44 mil para **~232 mil linhas**, e
o `robo-execucoes/carregar_historico.js` é o que faz essa carga —
upsert, nunca apaga, e recusa export de outro contrato. Fechou a
cicatriz do robô antigo: agosto/2026 passou de 0 para 11.739 linhas
com PDE, e o `cod_tss` ficou completo em todo mês. Sobrou **uma** linha
em outubro/2026 que o export não trouxe; a consulta que a acha está
pela `importado_em`.

**Consequência na tela:** Produção e IDG passam a ter um ano a mais. Em
2025 as barras aparecem e a linha da carteira não, porque não existe
foto daqueles dias — é o certo. Os meses de 2025 e do começo de 2026
**nunca foram conferidos contra planilha da Sabesp**: tratar o IDG
deles como estimativa.

## O que está aberto

- **RODAR `sql/fechar_views_exec.sql` — é o item mais urgente da
  lista.** Em 08/12/2026, às 19h, as duas views de coordenada
  (`v_exec_coordenada`, `v_exec_os_ponto`) ainda respondiam para quem
  não tem login. O arquivo foi entregue ao Bryan; a prova de que
  fechou é sondar de fora com a chave pública e receber 401, e a
  conferência (1) do `sql/conferencia_auditoria.sql` voltar só com a
  `pendente_meta`.

- **As conferências (2) e (3) do `sql/conferencia_auditoria.sql`
  nunca foram rodadas.** São as duas perguntas que eu não consigo
  responder de fora: que funções o anônimo consegue chamar, e que
  tabelas qualquer conta logada lê ou grava. Com o cadastro aberto,
  a (3) é a que diz se uma conta nova enxerga dado.

- **A troca da carteira ainda não é atômica.** O site passou a se
  defender (confere contra o `total_rows`, não guarda pedaço), mas o
  robô continua apagando e regravando em passos. O conserto de
  verdade é uma função `substituir_pendente` no banco, numa transação
  só. Proposta, não feita — mexe no robô principal e merece rodada
  própria.

- **Reincidência — o passo 4 está NO AR, falta a régua; e o passo
  5.** O botão do histórico do ponto está nos modais da Pendente,
  embaixo do "+", só para o Bryan (`sql/historico_ponto.sql`). Ele
  conta todo serviço que já passou pelo mesmo PDE. **O que falta
  decidir é o que conta como reincidência** — hoje entra rotina e
  administrativo, uns 44% do histórico. O plano inteiro está no
  `ANALISE_EXPORT_EXECUCOES.md`. Depois disso, o uso de
  `Recursos`/`Hidrômetros`.

  **O passo 2 fechou em 08/12/2026, e com ele o 3.** O
  `robo-execucoes` passou a marcar a seção *Composição* da Busca
  Execução (passo 4b, antes da Busca), e o export passou a vir com as
  QUATRO abas. As três tabelas novas são `exec_coordenada`,
  `exec_hidrometro` e `exec_recurso` (`sql/exec_abas.sql`), e tanto a
  carga do histórico quanto a rodada diária gravam nelas.

  Medido no banco em 08/12/2026, depois da carga dos 16 meses mais
  uma rodada do robô: **648.001 coordenadas, 54.823 hidrômetros,
  220.630 recursos**, com a coordenada chegando a 08/12 — os exports
  mensais param em 01/12, então dado do dia 8 prova que a rodada
  diária alimenta as tabelas, e não só a carga manual.

  **A regra da caixa do polo entrou em 08/12/2026**
  (`sql/coordenada_polo.sql`), e com ela o passo 3 fechou. A
  `v_exec_coordenada` acrescenta `no_polo` — marca, não apaga — e a
  `v_exec_os_ponto` dá **uma coordenada por OS**, que é o que a tela
  da reincidência vai consumir. Conferido no banco: **6,08% dos
  pontos fora do polo**, contra 6,09% que eu tinha medido nos
  arquivos antes da view existir. E a conferência é mais forte do que
  parece: o banco tem 648.001 pontos contra os 639.636 que medi — os
  8.365 a mais são de dezembro, que entraram pelo robô e que eu nunca
  medi, e a taxa se manteve.

  **O ponto vem de "Chegada ao Local" em 99,9% das OS**, que é o
  marco que *é* o endereço do serviço. Só **1,08%** das OS ficam sem
  coordenada nenhuma.

  **A carga do histórico é `carregar_historico.js`, e roda na VPS:**
  `bash ~/robos-nuvem/nuvem/rodar.sh` não serve para ela (é só para
  os robôs do orquestrador); é `node carregar_historico.js
  ~/execucoes16`, que confere sem gravar, e `--gravar` no fim para
  valer. Os 16 xlsx mensais estão em `~/execucoes16` na VPS.

  **A medida que justifica tudo**, feita nos arquivos: 81.252 pontos
  distintos, 39,1% pediram serviço duas vezes ou mais, 16,3% três ou
  mais, e **146 pontos com dez ou mais pedidos** — uma lista que cabe
  numa tela e que ninguém nunca olhou. Em janela de 4 meses isso
  parecia 73% de ponto que só pediu uma vez; em 16 meses são 61%.

- **O `scripts/enderecos_ligacao.csv` ainda existe no PC do Bryan?**
  É o que decide se a biblioteca de coordenadas é regenerada ou
  montada do zero, e trava o passo 3 e o relatório de "quais endereços
  da carteira passaram a ser exatos".

- **A segunda ideia do Bryan.** Ele disse que tinha duas coisas em
  mente; a primeira era o painel admin, que está pronto. A segunda ainda
  não foi descrita.
- **Teste de ponta a ponta do acesso**: autorizar `rogerio@sabesp.com.br`
  só com a Carteira e conferir, numa janela anônima, que ele vê Pendente
  + Carteira e mais nada.
- **O login fica preso à aba do navegador** (`sessionStorage`): fechou a
  aba, pede senha de novo. Foi assim de propósito; se incomodar, dá para
  trocar por "pergunta de novo depois de X horas".
- **A hora da Data Inserção ainda não tem prova.** O teste depende de
  receber da Sabesp uma planilha nova que contenha OS cuja hora a gente
  capturou. Detalhe no `CLAUDE.md`.

## Combinados de trabalho

Estes não mudam, e é o que mais melhorou o resultado — mais que qualquer
plugin:

- **Medir antes de afirmar.** Arquivo no repositório não é prova do que
  está no banco; o `SELECT` é.
- **Olhar a tela antes de dizer que está pronto.**
- **Passo que funciona não se troca sem medir o que ele leva hoje.**
- Decisão que não pode ser revertida vai para o `CLAUDE.md`, com a data
  e com a frase do Bryan.
- Explicação em linguagem simples, e comando pronto para colar com os
  caminhos reais.

## Como manter isto em dia

No fim de cada conversa, peça: **"atualiza o ONDE_PARAMOS"**. Eu rodo o
`scripts/onde_paramos.sh`, que reescreve sozinho o retrato automático
aqui embaixo, e ajusto à mão só as duas listas de cima. Leva um minuto e
poupa a recontagem inteira na conversa seguinte.

<!-- RETRATO AUTOMATICO - nao edite daqui para baixo, o script reescreve -->

_Retrato de 04/12/2026 22:45, escrito por `scripts/onde_paramos.sh`._

### Últimos 12 commits

- `c47bdfa` menu lateral: folga embaixo do Admin e do Sair — _04/12_
- `e96e02d` sql: os dois arquivos de acesso ficam prontos para rodar — _04/12_
- `7d3679b` login: o circulo das iniciais vai para o topo do menu lateral — _04/12_
- `4eae5ac` login cai sempre na Pendente, e a lateral ganha o circulo de quem  entrou — _04/12_
- `e1a825c` acesso: todas as consultas passam a ir com o token de quem entrou — _04/12_
- `20b84f3` admin deixa de ser aba e vira botao da lateral; Sair sai das abas — _04/12_
- `25c7215` acesso: conserta a troca de identidade, fecha tres abas e encurta a  sessao — _04/12_
- `c69e54f` login: tela caprichada, e a fonte que ela deixou de herdar — _04/12_
- `d643bb9` login vira a primeira pagina, e entrar deixa de exigir permissao — _04/12_
- `369daca` admin: a aba nao aparecia -- primeiro admin que nao casou, e um  segundo `if` desatualizado — _04/12_
- `64d9ed3` admin: painel para autorizar logins e marcar o que cada um enxerga — _04/12_
- `1babab8` convias: a cor da faixa agora e a do modelo, medida nele — _04/12_

### Arquivos de SQL, do mais novo para o mais velho

A data é a do último commit que mexeu no arquivo. Arquivo novo ou
mexido e ainda não rodado no Supabase é o que costuma faltar.

- `sql/fechar_anonimo.sql` — 04/12/2026
- `sql/convias_relatorio.sql` — 04/12/2026
- `sql/convias_coleta.sql` — 04/12/2026
- `sql/admin_acesso.sql` — 04/12/2026
- `sql/convias_foto.sql` — 03/12/2026
- `sql/convias_etapa.sql` — 03/12/2026
- `sql/convias_casos.sql` — 03/12/2026
- `sql/producao_periodo.sql` — 02/12/2026
- `sql/convias_acesso.sql` — 02/12/2026
- `sql/frente_das_equipes.sql` — 01/12/2026
- `sql/analise_retentar.sql` — 01/12/2026
- `sql/analise_andamento.sql` — 30/11/2026
- `sql/analise_foto_origem.sql` — 27/11/2026
- `sql/analise_zerar.sql` — 26/11/2026
- `sql/fechar_views_anon.sql` — 25/11/2026

### Mexido nos últimos 7 dias

- `src/App.jsx` — 38 commits
- `src/convias.js` — 11 commits
- `CLAUDE.md` — 10 commits
- `sql/admin_acesso.sql` — 4 commits
- `sql/producao_periodo.sql` — 3 commits
- `sql/frente_das_equipes.sql` — 3 commits
- `sql/convias_coleta.sql` — 3 commits
- `sql/convias_casos.sql` — 3 commits
- `src/supabase.js` — 2 commits
- `src/relatorioProducao.js` — 2 commits
- `sql/producao_abertos.sql` — 2 commits
- `sql/fechar_anonimo.sql` — 2 commits

