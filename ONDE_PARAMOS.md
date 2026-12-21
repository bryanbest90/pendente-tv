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
`historico_ponto.sql` (a versão só-admin), `fechar_views_exec.sql`,
`fechar_funcoes.sql`, `fechar_logado.sql`, `fechar_publico.sql`,
`ligacao_rua_pronta.sql`, `convias_views_leves.sql`,
`pendente_troca.sql`, `fechar_rotinas.sql`.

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

- **REGIONAL SANTO AMARO (Bryan, 16/12/2026) — publicada, falta ele
  ligar no banco.** Carteira à parte, do ATO 50 (ele escreveu "SF 50"
  e corrigiu), que não conta no Geral; só a aba Pendente; quem vê é a
  caixinha "Santo Amaro" do Admin. Passos dele: (1) rodar o
  `sql/regional.sql` e me mandar a tabela do resultado; (2) `git pull`
  do robô na nuvem; (3) F5 e marcar a caixinha para quem deve ver. A
  carteira aparece na rodada seguinte do robô (minuto 50).
  **Esperando dele:** o resultado do SQL e o que ele acha das escolhas
  minhas (ver CLAUDE.md, "Regionais à parte").
  **16/12, 20:30:** a entrada não apareceu na primeira vez (defeito dos
  degraus do perfil, consertado com `select=*`), e ele pediu a
  importação manual de Santo Amaro — feita; precisa rodar o
  `sql/regional.sql` DE NOVO para a trava nova valer.
  **16/12, 21h:** pediu a coluna Entradas em Santo Amaro — feita
  (`sql/regional_entrada.sql`, tabela própria + gatilho). Precisa ele
  rodar esse arquivo e me mandar o resultado. Os dias até o da
  primeira anotação aparecem como "incompleto".

- **ABA REINCIDÊNCIAS (Bryan, 16/12/2026) — publicada, falta ele ligar
  no banco.** Ruas com mais pedidos e reparos de vazamento de água e
  esgoto, para mostrar à Sabesp onde compensa trocar a rede. Ordem dos
  passos dele: (1) rodar o `sql/reincidencias.sql`; (2) importar o
  `os_setor.csv` que mandei na tabela `os_setor` (Table Editor →
  Import data from CSV); (3) rodar o SQL de novo e me mandar a
  tabela do resultado; (4) `git pull` do robô na nuvem. Sem o passo 2
  a aba funciona, com um aviso de que as ruas de mesmo nome estão
  somadas. **Esperando dele:** a tabela do resultado (diz quanto o
  refazer leva no banco de verdade e se o PDE das OS casa com o RGI
  do cadastro — é o que decide o passo seguinte, a rua pelo código do
  cadastro), e o que ele achar da tela. Escolhas minhas que ele ainda
  não viu: as três famílias, a janela de 200 números, a caixinha
  própria. Sem PDF por enquanto: a entrega é a planilha. Ver
  "Reincidências — a aba das ruas" no `CLAUDE.md`.

- **RELATÓRIO DO PEDIDO JULGADO (Bryan, 15/12/2026) — publicado,
  esperando ele ver.** No cartão do pedido finalizado, na aba Análise,
  há "Relatório PDF" e "Planilha": ranking das equipes e cada foto
  conforme / não conforme com a observação dele. As regras são
  proposta minha e estão abertas: o ranking conta SERVIÇO (OS + etapa
  + equipe), uma foto não conforme reprova o serviço, e o erro fica
  com a equipe da etapa em que a foto foi marcada. Mandei a ele uma
  amostra feita com os vereditos de verdade do pedido 288. Ver
  "Análise — o relatório do pedido julgado" no `CLAUDE.md`.

- **A IA NAS FOTOS ESTÁ PARADA, por decisão dele** (15/12/2026: "decidi
  por hora deixar de lado o julgamento da IA, vou fazer eu mesmo por
  enquanto"). O que está escrito abaixo fica como registro de onde o
  teste parou.

- **TESTE DA IA NAS FOTOS (Bryan, 14/12/2026) — esperando o arquivo
  dele.** Ele já julgou mais de mil fotos e quer ver o que a IA diria
  delas. Publicado: o botão "Exportar as que eu julguei" na aba
  Análise, que baixa o `julgadas_AAAA-MM-DD.json` (gabarito + link de
  dois dias para cada foto). **Falta:** ele mandar o arquivo e dizer
  se posso usar ajudantes para julgar em lotes. Daí: baixar as fotos
  pelos links, separar as de asfalto (`superficie = LEITO`), montar
  lotes cegos de 30 com fotos repetidas de propósito, julgar com a
  `REGRA_JULGAMENTO_v6.txt` (repositório dos robôs) e comparar. Ver o
  fim de "Fotos das valas" no `CLAUDE.md`.

  **PRIMEIRO LOTE FEITO em 14/12 à noite** (27 fotos, julgadas por
  mim na conversa): 18 iguais; 5 remendos tapados que ele reprovou e a
  IA aprovou; nenhuma acusação indevida. O veredito dele é do SERVIÇO
  (usa a foto do corte), então o próximo teste é por serviço — todas
  as fotos da OS juntas. **Esperando ele dizer se pode usar ajudantes**
  (ele mandou o arquivo sem responder a pergunta). As 1.105 fotos
  estão baixadas em `/home/claude/teste_ia/fotos` (a área de trabalho
  dura até uns 30 dias; os links venceram em 16/12).

  **REGRA v8 (15/12), DOIS TESTES.** Primeiro, 43 fotos nunca vistas:
  17 julgadas, 15 iguais, 12 de 12 cortes ruins reprovados. Segundo,
  o lado de aprovar, 32 fotos de base (20 já vistas na véspera):
  **0 de 20 cortes bons reprovados** (16 aprovados, 4 sem veredito),
  mas **3 cortes ruins aprovados** (678, 773, 772) de 11 julgados.
  Somando: 20 de 23 cortes ruins pegos. A regra ganhou quatro itens
  (ampliar cada borda; todas as bordas; um lado de serra não aprova;
  não explicar borda torta) que **não foram testados** — não sobra
  foto de base que eu não tenha visto com o veredito. O teste seguinte
  é com OS novas, e o jeito barato é a IA dar o palpite ANTES de ele
  julgar. **Perguntei a ele como quer usar a IA no dia a dia** (15/12,
  sem resposta ainda). As outras
  26 fotos a IA não julga: fachada, sinalização, bloquete, calçada —
  ele julga essas por outras réguas, que não estão escritas. **Não
  pedir a ele para rever foto por foto.** Ele conferiu as 43 e
  concordou com todas (15/12). Em aberto: a base da OS 26110479238.

  **O botão falhou na primeira vez que ele clicou** ("Não achei a sua
  conta na sessão") — erro meu, `sess.user` não existe. Consertado no
  mesmo dia (`idDaSessao`), junto com seis lugares do CONVIAS que
  gravavam "quem fez" em branco. Ele precisa dar F5 e clicar de novo.

- **ITINERÁRIO COM CAIXINHA PRÓPRIA (Bryan, 14/12/2026: "separa") —
  FEITO.** O `sql/itinerario_caixinha.sql` rodou às 16:01 e passou.
  Falta só ele desmarcar, no Admin, "Itinerário" de quem não deve ter
  (seis contas nasceram marcadas, por terem Produção).

- **PROJEÇÃO DE VENCIDOS (Bryan, 12/12/2026) — no ar e em uso, já
  com as três correções dele** (uma lista só, data e hora separadas
  sem hora fixa, várias famílias). Ele rodou o `sql/projecao.sql`.
  Falta ouvir se os números batem com a carteira de verdade —
  principalmente os serviços marcados com "G", cuja hora é
  aproximada — e o que ele achou "estranho" na primeira planilha, que
  ele não chegou a dizer. Ver "Projeção de vencidos" no `CLAUDE.md`.

- **GRÁFICO DA PRODUÇÃO NA CONTAGEM ANTIGA (Bryan, 11/12/2026) —
  causa medida; falta ele rodar o `sql/producao_dia_leve.sql`.** Ele
  viu VAZAMENTO em 10/12 com 39 baixas no relatório e 36 no gráfico: o
  gráfico estava calado na reserva, porque a `v_producao_dia` passava
  do limite de 8 s (o corte por data de 10/12 piorou cada pedido).
  **Publicado:** o site tira o corte, e a faixa em cima do gráfico diz
  quando ele está na contagem antiga e por quê. **O arquivo** deixa a
  view mais leve e cria a função que entrega a série num pedido só;
  ele confere linha a linha antes de valer. Preciso das quatro linhas
  do resultado — a 3 traz o tempo no banco dele. Ver "A série do
  gráfico vem num pedido só" no `CLAUDE.md`.

- **"ABA HABILITADA = ACESSO A TUDO, MENOS IMPORTAR" (Bryan,
  11/12/2026) — conferido; dois arquivos esperando ele rodar.** O
  `diag_abas.sql` rodou (15:56). Leitura está toda certa. Achados:
  1. **Etiquetas → classificar à mão dava erro para quem não tem
     Importar.** Conserto: `sql/desfecho_etiquetas.sql` (falta rodar).
     O resultado dele traz também a definição viva de duas rotinas.
  2. **Pasta `fotos` (sistema antigo) aberta a quem não tem login** —
     ler, subir, trocar e apagar. Provado de fora só a listagem.
     Conserto: `sql/fechar_pasta_fotos.sql` (falta rodar). Se o
     editor recusar ("must be owner"), é pelo painel do Supabase,
     Storage → Policies. A pasta pode ser "pública" (link direto):
     o resultado diz; fechar isso é decisão dele.
  3. **Botão "varrer agora" do CONVIAS provavelmente não funciona
     para ninguém**: a rotina viva não é a do repositório. Perguntei
     se funciona para ele; ler a definição antes de consertar.
  4. **Perguntas para ele:** corrigir coordenada à mão continua só de
     quem importa? (o Mapa é de toda conta criada); "pedir coleta" na
     Análise junta com a aba?; tirar as três regras dormentes do
     anônimo na `em_rua`?
  Falta ele confirmar que o Walber vê o "na rua" depois do F5.

- **ITINERÁRIO, começado em 11/12/2026.** Passo 1 no ar: a janela
  "Logins e serviços" (botão na aba Itinerário). **Falta ele rodar o
  `sql/escala_logins.sql`** — sem ele a janela abre, mas não salva nem
  mostra o que cada login fez. Depois: marcar os logins, um por um.

  **A janela foi refeita no mesmo dia**: a primeira versão (uma grade)
  ele achou confusa. Agora é a ideia dele — lista de logins, e as
  famílias do login escolhido em botões. Ele gostou ("ficou mais
  simples") e já marcou a maioria dos logins. **Terceira volta, mesmo
  dia:** clicar na família abre os serviços dela para marcar um por
  um (pedido dele: família inteira "fica muito generalizado"). Os
  logins que ele já marcou estão com a família inteira; falta ele
  abrir cada um e desmarcar o que a equipe não faz. Oferecido: um "marcar todos de uma
  vez pelo que fizeram", se marcar um por um cansar.

  **Passo 2, NO AR em 11/12/2026: o Sugerir itinera tudo, por
  proximidade** (regras no CLAUDE.md, "A MÁXIMA"). **Ele olhou a
  primeira versão e reprovou** (rota que ia, atravessava a represa e
  voltava; serviço para login sem família). Refeito no mesmo dia:
  distância PELA RUA, ordem só por proximidade, login sem família não
  recebe nada, e a rota sai pronta no Google Maps. **Falta ele
  recarregar a página (F5), Limpar, Sugerir de novo e dizer:**
  - a rota de um login faz sentido no Maps agora?
  - os dois encarregados continuam recebendo? (se sim, NÃO era a
    versão antiga da página, e o defeito está em outro lugar)
  - quanto tempo o "Medindo as distâncias" leva na máquina dele;
  - os números por login (o ajuste é o `aperto`);
  - os canteiros têm ponto no mapa? Sem isso a rota sai da primeira
    parada, não do canteiro (botão Canteiros mostra ⚠).
  Ainda sem resposta: gravar marcados em vez de desmarcados; ver a
  divisão no MAPA. **O botão Frentes saiu em 11/12** (ele mandou ir
  "pelo melhor caminho": fica só "Logins e serviços"; o Cadastro do
  login ficou com canteiro, cabe no dia, líder e whatsapp).

  **Terceira volta do Sugerir, mesmo dia: GRUPOS E SOLTOS.** Ele
  mandou dois links do Maps — a rota de 10 paradas que saiu (6 juntas,
  4 espalhadas) e a dele, só com as 6. Escolheu: solto vai para o
  login que tem serviço mais perto, mesmo ficando com mais. No ar: a
  troca pelo vizinho, e a lista de cada login em grupo principal +
  outros grupos + soltos, cada pedaço com o link dele. **Falta ele
  dizer (depois de F5, Limpar, Sugerir):**
  - quantos ficaram soltos / em outros grupos (a mensagem do Sugerir
    diz) — se for muito, conversar antes de mexer na régua;
  - se o corte de 2 km pela rua está bom (no exemplo dele a parada 9
    fica no grupo, e ele a tinha tirado);
  - se o Salvar aceitou (o pedaço vai na coluna `origem`).

  **Ele avisou (11/12, 13:48) que vai estudar a montagem dos
  itinerários no fim de semana e depois volta.** Não mexer no Sugerir
  até lá; esperar o que ele trouxer.

- **RUAS NO MAPA e MAPA EM JANELA, no ar em 10/12/2026 — falta o
  Bryan olhar com a carteira de verdade.** Não precisa rodar nada. A
  aba Mapa abre direto na janela e fechar volta para o Pendente
  (pedido dele). O que ele pode querer mexer nas ruas: zoom em que
  cada tipo aparece, tamanho da letra, quantos nomes (constantes
  `RUAS_...` em cima do `MapaView`). Oferecido e sem resposta:
  recolher as duas listas da janela, que ainda tomam 500 px.
  Conhecido: tema claro apaga a rua nas faixas entre setores.

- **RODAR `sql/mapa_padrao.sql`** (10/12/2026, segunda versão — a
  primeira só liberava conta com convite; ele pediu para TODA conta).
  Põe o gatilho que faz conta nova nascer com o Mapa e, só na primeira
  rodada, dá o Mapa às contas que já existem. A lista do fim tem de
  trazer "sim" na primeira coluna. **Enquanto não rodar, conta nova
  sem convite continua sem ver nada** — o site não faz isso sozinho.
  Ofereci, sem resposta ainda: aceitar cadastro só de um domínio de
  e-mail, para o site não ficar aberto a qualquer pessoa.

- **RODAR `sql/idg_periodo.sql` e colar o resultado** (10/12/2026).
  Faz a aba IDG ler o período num pedido só; sem o arquivo ela
  funciona como antes (lerda). As linhas do fim medem o antes e o
  depois no banco de verdade.

- **O VISUAL NOVO É O DE TODOS desde 10/12/2026**, com as letras do
  sistema. O `sql/visual_novo.sql` não precisa mais ser rodado por
  ninguém. Falta o miolo das abas seguir o protótipo do canvas (aba
  por aba) e acertar as cores escritas direto no código, que ficam
  apagadas no tema claro. Ver "Visual novo" no `CLAUDE.md`.

- **RODAR `sql/diag_producao.sql` e colar o resultado** (10/12/2026).
  O botão "Relatório do período" da Produção demorava dezenas de
  segundos; a causa do botão era no site (ele esperava o fim de uma
  fila de quatro leituras do gráfico) e já está consertada e
  publicada. O arquivo SÓ MEDE: quantos pedidos e quanto tempo cada
  série do gráfico custa no banco de verdade, antes e depois. É ele
  que diz se o gráfico ainda precisa de conserto no banco (uma função
  que devolva a série numa leitura só). Se o editor cortar por tempo,
  isso também é resposta. **Sem a medida, não mexer nas views da
  Produção.**

- **RODAR `sql/busca_executados.sql`** (09/12/2026). As buscas da
  lateral passaram a olhar também os executados; o site já está
  publicado e, sem o arquivo, a seção "JÁ EXECUTADOS" diz que a busca
  ainda não está ligada no banco. O arquivo cria dois índices (pode
  levar um minuto; não rodar perto de 00:30) e devolve seis linhas com
  o tempo de cada tipo de busca no banco de verdade — tem de ser
  dezenas de ms, não segundos. **O que eu não vi:** como o endereço
  está escrito de verdade na `execucao` (o robô monta "RUA X, 123 -
  COMPLEMENTO"; a carga antiga pode ter outro formato, e aí a busca
  por número erra).

- **CONFIRMAR que o robô está usando a troca de uma vez só**
  (09/12/2026). Os dois arquivos foram rodados às 14:19 e passaram (o
  ensaio levou 419 ms). Falta saber se o `git pull` foi dado na
  máquina dos robôs: enquanto não for, o robô grava em três passos
  como sempre, sem erro. A prova é no SQL Editor —
  `SELECT quando, total, ms, quem FROM pendente_troca_log WHERE quem
  <> 'ENSAIO' ORDER BY n DESC LIMIT 5;` — tem de aparecer uma linha
  por rodada, com `quem = robô`. Vazio depois de uma rodada = o robô
  ainda está no código antigo.

- **A carteira ficou sem gravar das 11:53 até pelo menos 13:28 em
  09/12/2026**, e eu não sei por quê — pedi o `journalctl` e não veio.
  A gravação das 11:53 foi DEPOIS de todos os arquivos de permissão da
  manhã, então não parece ser efeito deles, mas é dedução.

- **(rodado em 09/12, 11:47: idêntico, de 13.756 ms para 10 ms) `sql/convias_views_leves.sql`.** O diagnóstico
  provou a causa do "As views não responderam" da aba CONVIAS: a lista
  levava 9,8 s com o banco frio, contra o limite de 8 s. O arquivo
  troca as duas views por versões que só leem as OS marcadas, confere
  dentro dele mesmo que o resultado é idêntico (senão não muda nada) e
  apaga a função `diag_convias()`. O resultado esperado são seis
  linhas; a 4 mostra o tempo de antes e os dois de depois.

- **RODAR `sql/historico_ponto.sql`** (09/12/2026). O botão de
  reincidência foi aberto para toda conta liberada. O site já foi
  publicado; enquanto o arquivo não rodar, só o admin vê o botão — as
  outras contas não veem nada e não dá erro.

- **(rodado em 09/12, números iguais) `sql/ligacao_rua_pronta.sql`.** A aba Cadastro
  deu timeout às 10:50 e abriu sozinha minutos depois — banco ocupado,
  não defeito. O site JÁ foi publicado lendo a lista de ruas de uma
  tabela pronta, com volta automática à view enquanto ela não existir;
  falta o Bryan rodar o arquivo para a tabela existir. Conferência no
  fim: os dois pares de números têm de ser iguais.

- **(resolvido no mesmo dia) a aba Cadastro dava timeout —** `Cadastro: 500 ... statement timeout`, visto logo
  depois de rodar os três arquivos de permissão. A aba lê só a
  `ligacao` e a `v_ligacao_rua`, que NENHUM dos três tocou — então ou
  é coincidência (10:50 é a rodada do robô, e a lista de ruas reconta
  a tabela inteira a cada página) ou a regra viva da `ligacao`/`perfis`
  não é a do arquivo. Entregue o `sql/diag_cadastro.sql`, que roda a
  consulta da aba como a conta do Bryan e devolve o plano com o tempo.
  **Não mexer antes de ver esse resultado.**

- **OS TRÊS ARQUIVOS DE PERMISSÃO JÁ FORAM RODADOS (09/12/2026):**
  `fechar_funcoes.sql`, `fechar_logado.sql` e `fechar_publico.sql`. A
  conferência do último voltou com UMA linha, a leitura da
  `pendente_meta` — o esperado. O controle de reposição ficou
  DORMINDO por decisão do Bryan (ver CLAUDE.md, Permissões).

- **(histórico) `sql/fechar_publico.sql` —** O `fechar_funcoes.sql` e o `fechar_logado.sql` JÁ FORAM
  RODADOS. A conferência do segundo mostrou vinte regras `TO public`
  com `true`: as quatro tabelas centrais do Pendente e sete do
  controle de reposição. O terceiro arquivo fecha as duas coisas para
  a conta logada; a conferência do fim tem de voltar UMA linha.

- **(decidido em 09/12: fica dormindo) o controle de reposição.** Ele usa
  este mesmo banco como anônimo, e o `fechar_anonimo.sql` o derrubou
  sem eu perceber. Perguntei se ainda é usado. Se for: não religar
  devolvendo o GRANT ao anônimo (reabre as senhas da `usuarios`); o
  caminho é dar a ele login de verdade. Se não for: nada a fazer, as
  tabelas ficam guardadas e fechadas.

- **(já rodado) `sql/fechar_logado.sql` —** O `fechar_funcoes.sql` JÁ FOI
  RODADO e conferido de fora (as funções devolvem 401 ao anônimo). O
  `fechar_logado.sql` foi entregue e testado num Postgres local, a
  matriz inteira; falta rodar no banco de verdade. A conferência do
  fim dele vai mostrar política para `public` e tabela sem RLS — dois
  lugares que ainda não vi — e daí pode sair um terceiro arquivo.
  Depois de rodar: abrir as abas, gravar e apagar uma nota, salvar o
  itinerário, e ver a rodada do pendente do minuto 50.

- **(histórico) o que a auditoria achou em 09/12/2026 —** As
  conferências (2) e (3) voltaram: quem não tem login chamava 29
  funções, inclusive as que apagam a carteira; e qualquer conta
  logada grava em seis tabelas (`canteiro`, `equipe`, `itinerario`,
  `tss_tipo`, `os_nota`, `ouvidoria`) e lê quase todas as outras,
  `execucao` inclusive. O primeiro arquivo fecha o anônimo. O segundo
  — ainda não escrito — precisa do corpo VIVO de `limpar_pendente`,
  `limpar_em_rua` e `registrar_auditoria` (o site as usa na importação
  manual, com `pode_importar`), e de decidir, tabela a tabela, qual
  permissão grava e qual lê. Detalhe no `CLAUDE.md`, em Permissões.

- **JÁ RODADO em 09/12/2026: `sql/fechar_views_exec.sql`.** Conferido
  de fora: as duas views devolvem 401. O texto abaixo fica como
  registro.

- **RODAR `sql/fechar_views_exec.sql` — era o item mais urgente da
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

_Retrato de 21/12/2026 15:12, escrito por `scripts/onde_paramos.sh`._

### Últimos 12 commits

- `f4ec5d3` CLAUDE.md: conferencia do IDG de novembro contra o DEFINITIVO da Sabesp; regra do inicio=fim mantida (Bryan) — _21/12_
- `bb6fb7d` Santo Amaro: coluna Entradas propria (regional_entrada + gatilho), dias antes da anotacao marcados como incompletos — _16/12_
- `6cd1ba2` Importacao manual grava tambem Santo Amaro (Importar + caixinha da regional) — _16/12_
- `0e60435` Perfil lido com select=*: a caixinha Santo Amaro nao dependia mais de o sql das Reincidencias estar rodado — _16/12_
- `9b37be5` Regional Santo Amaro: carteira a parte (ATO 50), so a aba Pendente, nao conta no Geral — _16/12_
- `fa90e72` Reincidencias: sai o paragrafo que explicava as colunas embaixo da lista (pedido do Bryan) — _16/12_
- `0a586cd` Reincidencias: aba nova com as ruas que mais pedem vazamento de agua e esgoto — _16/12_
- `3e5c3ef` Analise: relatorio do pedido julgado, em PDF e planilha, com o ranking das equipes — _15/12_
- `e1bc0f1` Robos: o conserto do download das execucoes provado no GEOCALL (15/12, 11:37) — _15/12_
- `71c2df9` Robos: o relatorio aparece na lista do GEOCALL antes de estar pronto (execucoes de 15/12) — _15/12_
- `195fc7b` Teste da IA: o Bryan confirmou as tres aprovadas errado; o 'conforme' da IA e o lado fraco — _15/12_
- `53c943b` Teste da IA: segundo teste da v8, o lado de aprovar (32 fotos de base) — _15/12_

### Arquivos de SQL, do mais novo para o mais velho

A data é a do último commit que mexeu no arquivo. Arquivo novo ou
mexido e ainda não rodado no Supabase é o que costuma faltar.

- `sql/reincidencias.sql` — 16/12/2026
- `sql/regional_entrada.sql` — 16/12/2026
- `sql/regional.sql` — 16/12/2026
- `sql/itinerario_caixinha.sql` — 14/12/2026
- `sql/projecao.sql` — 12/12/2026
- `sql/producao_dia_leve.sql` — 11/12/2026
- `sql/fechar_pasta_fotos.sql` — 11/12/2026
- `sql/escala_logins.sql` — 11/12/2026
- `sql/em_rua_ler.sql` — 11/12/2026
- `sql/diag_carteira.sql` — 11/12/2026
- `sql/diag_abas.sql` — 11/12/2026
- `sql/desfecho_etiquetas.sql` — 11/12/2026
- `sql/visual_novo.sql` — 10/12/2026
- `sql/mapa_padrao.sql` — 10/12/2026
- `sql/idg_periodo.sql` — 10/12/2026

### Mexido nos últimos 7 dias

- `ONDE_PARAMOS.md` — 22 commits
- `CLAUDE.md` — 22 commits
- `src/App.jsx` — 9 commits
- `scripts/teste_visual/teste_regional.js` — 4 commits
- `scripts/teste_visual/teste_reincidencias.js` — 3 commits
- `sql/regional.sql` — 2 commits
- `scripts/teste_visual/teste_projecao.js` — 2 commits
- `scripts/teste_ia/REGRA_v8.txt` — 2 commits
- `src/relatorioAnalise.js` — 1 commits
- `src/reincidencias.js` — 1 commits
- `src/data/setoresVizinhos.json` — 1 commits
- `sql/reincidencias.sql` — 1 commits

