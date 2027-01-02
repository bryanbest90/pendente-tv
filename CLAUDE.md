# Pendente-TV — decisões que valem para sempre

Regras de negócio que já foram decididas e não devem ser revertidas sem o
Bryan pedir. Elas existem aqui porque são o tipo de coisa que, sem
registro, volta a ser "corrigida" errado meses depois.

> **Começando uma conversa nova? Leia também o `ONDE_PARAMOS.md`.** Este
> arquivo guarda o que vale para sempre; o outro guarda o que está em pé
> hoje e o que ficou em aberto, e é o que evita recontar tudo de novo.

## O site em arquivos, e o teste antes de publicar

- **O `src/App.jsx` FOI DIVIDIDO em 27/12/2026, sem mudar o que o site
  faz.** *(Bryan: "pode fazer o dividir o arquivo também".)* Eram 16
  mil linhas num arquivo; agora são três camadas, e a seta só desce:
  `App.jsx` (a moldura: sessão, carteira, menu, troca de abas) →
  `src/telas/*.jsx` (uma aba ou janela grande por arquivo) →
  `src/nucleo.jsx` (o que mais de uma tela usa). O mapa, com o que é
  cada arquivo, é o `src/LEIA-ME.md`.

  **ONDE ESTE ARQUIVO DIZ "no `src/App.jsx`", A PEÇA PODE ESTAR NUMA
  TELA OU NO NÚCLEO.** Tudo o que está escrito abaixo foi escrito antes
  da divisão. Achar pelo nome: `grep -rn "NomeDaPeca" src/`. As regras
  continuam valendo iguais; só o endereço mudou.

  **A REGRA QUE SEGURA A DIVISÃO: o núcleo não importa de tela nenhuma,
  e nenhuma tela importa do `App.jsx`.** Peça que só uma tela usa nasce
  no arquivo da tela; usada por duas, vai para o núcleo. Tela pode usar
  outra tela pronta só "para baixo" (Pendente → OSModal → Notas;
  Produção → Pendente; Admin → Robos). Importar ao contrário cria
  círculo, e círculo com constante do topo do arquivo quebra o site na
  ABERTURA ("Cannot access X before initialization"), não na
  compilação.

  **Variável do topo que é reatribuída (`let`) mora no mesmo arquivo de
  quem a reatribui** (`NOTA_TAB` com o `usarNotasDe`, `REGUA_ISAP` com
  o `carregarReguaIsap`…): o que vem por `import` não pode ser
  atribuído.

  **O `fetch` com segunda chance é do `nucleo.jsx` e chega por
  `import { fetch }`.** Antes ele fazia sombra ao do navegador "para o
  arquivo inteiro"; agora vale para o arquivo que o importa. **Arquivo
  novo de tela que lê o banco tem de importar o `fetch` do núcleo**,
  senão usa o do navegador, sem a segunda chance, e ninguém nota.

  **Como foi feito, para não repetir à mão:** um programa leu o arquivo
  (o analisador do Babel), viu quem usa quem, e pôs cada peça no
  arquivo da única tela que a alcança — ou no núcleo, se duas
  alcançam. Três conferências antes de gravar: nenhum texto perdido
  (letra por letra), nenhum nome sem dono, nenhum círculo. Depois: 16
  de 20 retratos de tela idênticos byte a byte (dez telas, escuro e
  claro) — os quatro diferentes só no relógio do "há N min" —, e o
  teste único inteiro passando antes e depois (21 de 21).

- **`npm test` É O TESTE ANTES DE PUBLICAR** (`scripts/testar_tudo.mjs`,
  27/12/2026). *(Bryan: "e os testes antes da publicação".)* Compila o
  site, sobe a prévia, roda TODAS as contas (`scripts/teste_*.mjs`) e
  TODAS as telas (`scripts/teste_visual/teste_*.js`) e termina em
  **PODE PUBLICAR** ou **NÃO PUBLICAR**, com a lista do que falhou.
  `npm test -- contas` roda só as contas; `npm test -- vistoria` só os
  testes com esse nome. **Publicar só depois dele.**

  **Teste novo entra sozinho** (é pelo nome do arquivo), desde que
  termine escrevendo `PASSOU` e saia com código 0: teste que não diz
  nem "passou" nem "falhou" conta como FALHA. O que é ferramenta e não
  teste (retrato, medidas da divisão do itinerário) está na lista
  `FERRAMENTAS` do próprio arquivo.

  **Na primeira vez que rodou ele achou um teste velho errado:** o
  `teste_itinerario_caixinha.js` ainda esperava o perfil ser recusado
  (mudou em 16/12, com o `select=*`). Ninguém tinha rodado aquele teste
  desde então — é para isso que serve rodar todos.

  **O que ele NÃO cobre:** o banco de verdade, os SQL e os robôs. Os
  robôs têm os testes deles (`node comum/teste_*.js`,
  `node robo-vistoria/teste_*.js`), ainda rodados um a um.

## Robô parado avisa

- **CADA ROBÔ "BATE O PONTO" NO BANCO, E QUEM PARA É AVISADO NA TELA E
  NO TELEGRAM** (27/12/2026). *(Bryan: "vamos fazer o aviso quando o
  robô para".)* Era o buraco anotado na vistoria ("se o robô parar,
  NADA avisa") e o de 14/10 (17 horas de dado parado). As peças:

  - `sql/robo_batida.sql`: a tabela `robo_batida` (uma linha por robô:
    última rodada boa, última tentativa, erro, falhas seguidas), a
    `robo_bateu(...)` (só a chave de serviço) e a `robos_estado()`
    (toda conta liberada; devolve cada robô com `atrasado`).
  - **A REGRA DE "PARADO" MORA NO BANCO, num lugar só:** sem rodada
    BOA há mais de `tolerancia_min`, pela hora do banco. Rodada que
    falha não conta — robô que roda e falha toda vez está parado.
  - Quem bate: o **orquestrador**, no fim de cada job (um lugar só,
    vale para todo robô do config — `comum/batida.js`), e o
    `nuvem/vistoria_cron.sh`, que roda fora dele.
  - **A tolerância sai da própria agenda** (`toleranciaDe`): de hora em
    hora = 2 rodadas + o prazo (pendente: 150 min); uma vez por dia =
    ~25 h 45; vistoria = 20 min. `tolerancia_min` no config passa por
    cima. `node orquestrador.js --listar` mostra a de cada um.
  - No site (`src/robos.js`, `src/telas/Robos.jsx`): uma **faixa âmbar
    em cima da tela, para toda conta**, dizendo qual robô, há quanto
    tempo e se ele "está tentando e falhando" ou "não está nem
    tentando" (orquestrador ou máquina parados — pedem providências
    diferentes). No Admin, o quadro com todos os robôs e o erro da
    última tentativa. Na tela do vistoriador, um aviso só quando o robô
    DELE para.
  - Na nuvem, o **vigia** (`comum/vigia.js`, de 10 em 10 minutos pela
    agenda do Linux — `nuvem/vigia_agendar.sh`; FORA do orquestrador,
    para perceber quando é ele que morre): avisa no Telegram quando um
    robô para, repete de 6 em 6 horas e avisa quando volta.

  **A LEITURA DOS ROBÔS RENOVA A SESSÃO ANTES** (`useRobos(ativo,
  tokenValido)`, 01/01/2027 — publicado no mesmo dia, às 18:36,
  por ordem dele: "Faz"; commit `9c1f8a0`, o anterior é o `5f1bdc0`; a
  Vercel montou na hora — `/versao.json` visto com 18:36:45). Na mesma
  print o quadro do Admin dizia "Não consegui ler agora (401 … JWT
  expired)": a leitura de 2 em 2 minutos ia com o token que estivesse
  guardado, e só não falhava porque o vigia da carteira renova a sessão
  de minuto em minuto — com a aba em segundo plano os relógios do
  navegador atrasam e ela pode chegar depois do vencimento (leitura
  minha, não medida). Enquanto falha, a faixa de robô parado fica cega.
  Cenário G do `teste_robos.js` (falhou antes do conserto).
  `useVistorias` e as outras leituras de tempo em tempo eu não conferi
  uma a uma.

  **FALHA DE LEITURA NÃO VIRA "ROBÔ PARADO":** "não consegui perguntar
  ao banco" não acende a faixa. E **sem o SQL nada quebra**: os robôs
  escrevem uma linha no log e o site não mostra faixa nenhuma.

  **O que ele NÃO pega, e eu sei:** a máquina da nuvem inteira
  desligada não manda Telegram (o vigia mora nela) — aí só a faixa do
  site avisa, para quem abrir o site. O **robô de fotos** não bate (tem
  laço próprio e só trabalha quando há pedido). E o Telegram depende de
  `"telegram": {token, chat_id}` no `robo-geocall/config.json` — **eu
  não sei se está configurado na nuvem**; `bash nuvem/vigia_agendar.sh
  testar` diz.

  **O que eu vi e o que não vi.** Vi: o SQL num Postgres local, caso a
  caso (falha não apaga a última boa, conta sem caixinha lê zero, conta
  logada não bate, anônimo barrado); a batida e o vigia sem banco nem
  Telegram (`node comum/teste_batida.js`, 20); a faixa, o quadro e a
  tela do vistoriador num navegador (`teste_robos.js`, sabotado:
  acusou 3). **Não vi: nada no banco dele, o orquestrador de verdade
  batendo, nem uma mensagem chegando no Telegram.**

## Cadastro — nome, confirmar senha e validação por e-mail

- **A TELA DE CRIAR CONTA PEDE NOME, E-MAIL, SENHA E CONFIRMAR A SENHA,
  E A CONTA SÓ ENTRA DEPOIS DE CONFIRMAR O E-MAIL** (27/12/2026).
  *(Bryan: "o cadastro, acredito que temos que validar através do
  email, travar ainda não, um registro simples, nome, email e confirmar
  senha".)* **O cadastro continua ABERTO** — "travar ainda não" é dele;
  não fechar por convite ou domínio sem ele pedir. A lógica mora no
  `src/conta.js` (roda sozinha: `node scripts/teste_conta.mjs`) e a
  tela no `src/telas/Login.jsx`.

  **QUEM LIGA A CONFIRMAÇÃO É O SUPABASE, NÃO O SITE** (Authentication →
  "Confirm email"). O site serve dos dois jeitos: desligada, o cadastro
  devolve a sessão e a pessoa entra direto, como sempre; ligada, a tela
  troca para "Confira o seu e-mail". **A ordem de ligar lá e publicar
  aqui não importa.**

  **O E-MAIL SÓ CHEGA COM SERVIDOR DE E-MAIL PRÓPRIO NO SUPABASE
  (SMTP).** É a explicação do "esse e-mail nunca chega" que estava no
  `sql/producao.sql`: sem SMTP próprio o Supabase só entrega para quem
  é da equipe do projeto, e 2 por hora (conferido na documentação
  deles em 27/12/2026). **Ligar a confirmação SEM o SMTP tranca o
  cadastro de todo mundo** — a ordem lá dentro é SMTP primeiro, testar,
  e só então ligar a confirmação. As contas que já existem não são
  afetadas: nasceram confirmadas.

  **A VOLTA DO E-MAIL:** o link traz a pessoa ao site com a sessão
  depois do "#" do endereço; o `App.jsx` lê isso ANTES da sessão
  guardada, entra, e limpa o endereço (o token não fica à vista nem
  volta no F5). Link vencido ou já usado vira uma frase na tela de
  login. O "Site URL" do Supabase tem de ser o endereço do site, senão
  o link volta para o lugar errado.

  **TRÊS JEITOS DE CONFIRMAR, de propósito:** o link; o **código de 6
  números** (só existe se o modelo do e-mail tiver o `{{ .Token }}` — o
  modelo em português está no `docs/email_confirmacao.html`); e o botão
  **"Já cliquei no link — entrar"**, para quem abriu o e-mail no
  celular e o site no computador. O código existe porque e-mail de
  empresa costuma "abrir" o link sozinho para conferir vírus, e o link
  só vale uma vez — é o defeito que eu espero ver primeiro, e o código
  é a saída.

  **O PRIMEIRO E-MAIL DE VERDADE CHEGOU EM 27/12/2026, 09:42, e
  mostrou duas coisas** *(Bryan: "no email vieram 8 números, no site só
  da para digitar 6 e a segunda é que o email vai para o spam")*:
  - **O código tem o tamanho que o SUPABASE escolhe (6 a 10 números);
    no projeto dele são 8.** Eu tinha travado o campo em 6 e escrito
    "6 números" na tela, de cabeça. Agora o campo aceita até 10, o
    botão libera a partir de 6 e quem confere é o banco. **Não escrever
    o tamanho do código na tela.**
  - **O e-mail caiu no SPAM do Gmail** ("semelhante a outras que já
    foram identificadas como spam"). O remetente é um Gmail novo,
    mandando por SMTP um botão grande que aponta para outro endereço —
    cara de golpe. O modelo (`docs/email_confirmacao.html`) ficou sem
    botão e sem cor: o código em cima e o link escrito. **Isso pode
    ajudar e não é garantia; eu não vi o resultado.** O conserto de
    verdade é mandar de um domínio próprio, com um serviço de e-mail
    (SPF/DKIM) — custa um domínio, e é decisão dele. A tela já manda
    olhar o spam.

  **FUNCIONOU NO GMAIL E NÃO NO E-MAIL CORPORATIVO (27/12/2026).** Às
  12:28 ele deu como certo; às 12:33 voltou atrás: no e-mail da empresa
  o primeiro e-mail demorou, ele pediu de novo, o primeiro chegou e o
  código deu "vencido", e os dois reenvios seguintes nunca chegaram.
  Duas causas possíveis, e eu NÃO sei qual foi:
  (1) **cada reenvio cancela o código anterior** — o e-mail atrasado
  trazia um código já trocado, e os novos ainda estavam presos no
  filtro da empresa (remetente Gmail novo, por SMTP);
  (2) **o filtro da empresa abriu o link sozinho** — isso confirma a
  conta e gasta o código, e para conta já confirmada o Supabase aceita
  o "reenviar" e não manda nada. É o defeito que eu esperava, e casa
  com "os reenvios nunca chegaram".
  O que o site passou a fazer (`entrarSeJaConfirmou`, no `Login.jsx`):
  antes de dizer que o código não vale, e antes de reenviar, tenta
  entrar com a senha que está na tela — se a conta já estava
  confirmada, entra. A tela de espera diz que pode levar minutos e que
  só vale o código do e-mail mais recente. Cenário H do
  `teste_cadastro.js` (falhou em 3 antes do conserto). **O limite do
  Supabase com SMTP próprio é 30 e-mails por hora no projeto e 60 s por
  pessoa** (documentação deles, 27/12/2026) — três pedidos não batem
  nele. **O conserto de verdade da entrega continua sendo domínio
  próprio com serviço de e-mail; decisão dele.**

  **CONFIRMADO ÀS 12:51: era ATRASO do e-mail da empresa, não o link
  aberto pelo filtro.** *(Bryan: "deu certo sim, inclusive deletei o
  usuário pelo supabase e fiz de novo e foi, e pelo link também vai, o
  problema é só quando o email não chega".)* O reenvio das 12:44 chegou
  em um minuto e o código valeu; e o site, que tenta entrar antes de
  reenviar, NÃO entrou — a conta não estava confirmada, então a causa
  (2) acima fica descartada para esse caso. **O aviso do spam virou uma
  caixa âmbar à parte na tela de espera** (`data-aviso-spam`: spam, lixo
  eletrônico e lixeira; pedido dele: "era bom colocar um aviso no site
  de que as vezes pode chegar no spam ou lixeira"), e a tela de criar
  conta já avisa antes (`data-dica-spam`). No meio do parágrafo ninguém
  lia. **Não devolver o aviso para dentro do texto.**

  **O E-MAIL VOLTOU A TER BOTÃO, E GANHOU O LOGO (27/12/2026, 13:04).**
  *(Bryan, com a print do e-mail no lixo eletrônico da empresa: "não
  dava pra ser um botão bonito invés desse link feio? e também colocar
  nosso logo".)* A versão sem botão e sem cor TAMBÉM caiu no lixo
  eletrônico — tirar o botão não comprou nada, então não há motivo
  para o e-mail feio. O modelo (`docs/email_confirmacao.html`) é um
  cartão: logo, botão "Confirmar minha conta" e o código numa caixa;
  o link escrito saiu (o código é a saída de quem o botão não serve).
  **O logo é a GOTA, a mesma do ícone do site** *(Bryan, 14:02: "não
  acha mais pertinente a gota?" — eu tinha posto o relógio azul da
  tela de login; a gota é a cara do aplicativo no celular e fala de
  água, que é o negócio)*, num arquivo do site
  (`public/logo-email.png`, feito do `icone-512.png` com os cantos
  arredondados já no arquivo, porque o Outlook não arredonda) — **não apagar nem renomear: o e-mail
  aponta para ele pelo endereço do site.** Programa de e-mail que
  bloqueia imagem mostra "Pendente TV" escrito. Feito em tabelas, com
  estilo na linha, por causa do Outlook. **Eu vi o desenho num
  navegador, não num Outlook nem num Gmail de verdade.** Quem cola o
  modelo no Supabase é ele.

  **O BOTÃO DO E-MAIL ABRE O SITE, E SÓ O CLIQUE DA PESSOA CONFIRMA
  (28/12/2026).** *(Bryan, 10:52: "aconteceu algo gravíssimo... se eu
  ao invés de digitar o token ou confirmar pelo link só simplesmente
  voltar e tentar entrar com o email e senha que acabei de criar, ele
  acessa o site".)* A conta estava sendo confirmada SOZINHA: o link
  direto do Supabase (`{{ .ConfirmationURL }}`) confirma para qualquer
  um que o abra, e o filtro de e-mail de empresa (Safe Links, do
  Microsoft 365) abre todo link que chega. Está na documentação do
  Supabase ("Email prefetching", lida em 28/12/2026). **É a causa (2)
  de 27/12, que eu tinha dado por descartada às 12:51 — errado:** o
  site tentou entrar ANTES de o e-mail novo chegar, então não provava
  nada; e o "código funcionou" daquele dia pode ter sido o
  `entrarSeJaConfirmou` entrando por trás. Com isso, quem criasse conta
  com o e-mail corporativo de OUTRA pessoa entrava sem nunca ter aberto
  a caixa dela — a validação não validava nada nesses e-mails.

  O conserto: o botão do modelo aponta para
  `https://pendente-tv.vercel.app/?confirmar={{ .TokenHash }}`. O
  `App.jsx` lê isso uma vez, limpa o endereço e mostra a tela
  "Confirmar a sua conta" (`data-confirmar-link`, no `Login.jsx`);
  **abrir a página não pede nada ao Supabase** — só o botão dela chama
  o `confirmarPeloLink` (`/auth/v1/verify`, `type: "email"`,
  `token_hash`). Quem chega assim não retoma sessão guardada. Cenário K
  do `teste_cadastro.js` (sabotado com "confirma ao abrir": acusou 2).
  **NÃO PÔR O `{{ .ConfirmationURL }}` DE VOLTA NO MODELO, e a tela não
  pode confirmar sozinha ao abrir.** O código de números continua
  valendo, e filtro nenhum o gasta.

  **O que eu NÃO vi:** o registro do Supabase mostrando o filtro
  abrindo o link (Authentication → Users, a hora do "Confirmed at"
  logo depois do cadastro, diz), nem o botão novo funcionando com um
  e-mail de verdade — o `type: "email"` com `token_hash` vem da
  documentação, não de um teste no projeto dele. **A ordem importa
  aqui:** primeiro o site publicado, depois o modelo trocado no
  Supabase (na ordem contrária o botão abre o site e nada acontece).
  E o logo apareceu quebrado no Outlook dele. **O arquivo está no ar e
  certo** (conferido em 28/12 pelo navegador dele: 200, `image/png`,
  8.944 bytes, 240×240) — então é o programa de e-mail que não o
  carrega (imagem de fora bloqueada, ou o Outlook não conseguiu
  buscá-la no endereço da Vercel); qual dos dois eu não sei.

  **A TELA DE LOGIN TAMBÉM USA A GOTA** *(Bryan, 28/12/2026, 11:22: "na
  tela de login também é melhor colocar a gota ao invés do relógio")*,
  desenhada em SVG (`data-marca-gota`, no `Login.jsx`). O relógio saiu.

  **E-MAIL QUE JÁ TEM CONTA NÃO DÁ ERRO NO SUPABASE** (com a confirmação
  ligada ele devolve um usuário de mentira, sem `identities`, para não
  revelar quem tem conta). O `criarConta` confere isso e diz "já tem
  conta" — sem a conferência a tela prometeria um e-mail que nunca
  chega.

  **O NOME VAI PARA O `perfis.nome` POR UM GATILHO**
  (`sql/cadastro_nome.sql`): o site manda o nome junto do cadastro, e o
  gatilho o copia para o perfil **só quando o nome está vazio** (o do
  convite não é trocado). É o que resolve de origem o "Vistoriador: —".
  Sem o SQL o cadastro funciona igual, só fica sem nome no perfil.

  **O que eu vi e o que não vi.** Vi: as regras sem navegador (27
  verificações), a tela inteira num navegador com Supabase de mentira
  (`teste_cadastro.js`: senhas diferentes não mandam nada, tela de
  espera, reenviar com um minuto de intervalo, código, volta do e-mail,
  link vencido, conta já existente; sabotado, acusou 3) e o SQL do nome
  num Postgres local. **Não vi: um e-mail de verdade chegando**, nem o
  link de verdade voltando ao site — dependem do SMTP, que é dele
  configurar.

## Login — "Sem conexão com o servidor" pode ser o Supabase recusando

- **A FRASE "SEM CONEXÃO COM O SERVIDOR. CONFIRA A INTERNET" APARECEU
  COM A INTERNET BOA (31/12/2026, 12:44).** *(Bryan, com a print da
  tela de login: "? o que houve?")* Medido do navegador do computador
  dele, das 12:46 às 12:51: o site abre, o banco responde
  (`pendente_meta` 200), o serviço de login responde
  (`/auth/v1/settings` 200) e a RENOVAÇÃO de sessão passa
  (`token?grant_type=refresh_token` devolve o 400 normal para um token
  de mentira). **Só o pedido de ENTRAR COM SENHA
  (`POST /auth/v1/token?grant_type=password`) é recusado**, em ~15 ms,
  pela Cloudflare que fica na frente do Supabase, em São Paulo: HTTP
  429, página "Error 1015 — You are being rate limited". É o limite de
  tentativas de login, aplicado na porta, antes de chegar ao serviço de
  login — por isso o corpo do pedido nem importa (vazio também é
  recusado).

  **Por que a tela diz "internet":** a página de recusa da Cloudflare
  vem sem o cabeçalho que deixa o navegador entregar a resposta ao site
  (`Access-Control-Allow-Origin`). Para o site é igual a não ter
  resposta, e o `pedir` do `src/conta.js` traduz isso como falta de
  conexão. **Mensagem que acusa a causa errada.** O conserto possível,
  NÃO feito: quando o login "não tem resposta", perguntar ao
  `/auth/v1/settings`; se ele responder, a internet está boa e a frase
  certa é "muitas tentativas de entrar vindas desta rede; espere alguns
  minutos".

  **Quem continua trabalhando:** quem já estava dentro (a renovação usa
  outro pedido, que passa) e os robôs (chave de serviço, não entram com
  senha). Quem abre o navegador de novo, naquela rede, não entra.

  **O QUE EU NÃO SEI:** quem fez as tentativas que encheram o limite (o
  site não repete login sozinho — `entrarComSenha` só é chamado por
  clique; nenhum robô entra com senha); se o bloqueio é só do endereço
  de internet daquela rede ou do projeto inteiro (a prova é entrar pelo
  celular no 4G); quanto dura e qual é o número — este limite da porta
  não é o da documentação do Supabase (150 pedidos por 5 minutos por IP
  no `/auth/v1/token`, que devolve JSON, não a página da Cloudflare).
  **As minhas dez sondas com conta de mentira também bateram nessa
  porta** (todas recusadas, a primeira já recusada); parei às 12:51
  para não renovar o bloqueio.

  **ERA SÓ DAQUELA REDE, E PASSOU SOZINHO EM MINUTOS.** *(Bryan, 12:58:
  "no celular foi... então deve ser algo aqui nessa rede".)* Pelo 4G
  ele entrou — o bloqueio é do endereço de internet da rede, não do
  projeto. E às 12:58:20 uma sonda só, da rede bloqueada, já voltou com
  o 400 normal (`invalid_credentials`, 211 ms): recusado às 12:44 (ele)
  e até 12:51 (eu), liberado antes das 12:58. Quando começou eu não
  sei. **Não há o que "arrumar" do nosso lado: o limite é da porta do
  Supabase e some sozinho; insistir só o renova.** A saída para não
  esperar é entrar por outra internet (o celular como roteador): depois
  de dentro, a página continua funcionando na rede bloqueada, porque a
  renovação da sessão não é barrada. **Quem encheu o limite continua
  sem resposta** — se repetir, é olhar os registros de login no painel
  do Supabase (Logs → Auth) para ver de onde vêm as tentativas.

  **A prova que separa "internet" de "recusa", para a próxima vez:**
  abrir no navegador o endereço do projeto + `/auth/v1/health`. Se vier
  qualquer resposta (até "No API key found"), o servidor está no ar e o
  problema é a recusa do login.

- **NO MESMO DIA A CARTEIRA PAROU ÀS 08:53, E QUEM A SEGUROU FOI A
  NOSSA CONFERÊNCIA, NÃO O GEOCALL** (31/12/2026; nada a ver com o
  login). *(Bryan: "ele não está atualizando o pendente desde 8h... e
  eu olhei no geocall, o pendente foi gerado".)* O log da nuvem: 09:50
  falhou de verdade (arquivo pela metade, código 1); 10:50, 11:50 e
  12:50 terminaram com **"✗ RELATÓRIO RECUSADO: 105 / 100 / 99 serviços
  que nunca apareceram antes (31% / 30% / 30% do arquivo)"**.

  **"NUNCA APARECERAM" NÃO É OS NOVA: é linha cujo NOME DE SERVIÇO não
  está na `tss_familia`** (`conferir_lote`: recusa com 50 linhas ou
  mais E 30% do arquivo). E a `tss_familia` só aprende das FOTOS
  (`atualizar_tss_familia()` lê a `pendente_diario_os`), que não levam
  as famílias escondidas (`familiaEntra`) — enquanto o arquivo
  conferido leva (`linhaVale` é só ATC + serviço). **E ninguém chama a
  `atualizar_tss_familia()`**: nem site, nem robô; eu a fechei em 09/12
  justamente por isso, sem ver que a referência ficava parada. Leitura
  minha, pela conta e não pelo dado: essas ~100 linhas sempre
  estiveram no arquivo (100 de 373 às 08:53 = 27%, passa); a carteira
  encolheu para ~339 e a mesma centena virou 31%. O 105 → 100 → 99
  caindo de hora em hora é cara de serviço de verdade sendo baixado,
  não de arquivo torto. **Quais serviços são eu não vi** — o resultado
  do SQL abaixo lista.

  **A IMPORTAÇÃO MANUAL É RECUSADA PELO MESMO MOTIVO** (o site chama a
  mesma `conferir_lote`), então "atualizo à mão" não destrava.

  O conserto do dia (mandado a ele, ensaiado num Postgres local:
  recusava antes, aceita depois, rodar de novo não muda nada, texto de
  erro do GEOCALL não é aprendido): `SELECT atualizar_tss_familia();`
  e um INSERT que ensina à `tss_familia` os nomes que estão na carteira
  aceita (`pendente_os`), com `firme = false` — não entram na regra da
  família trocada, só deixam de contar como "nunca vistos" — e devolve
  a lista do que faltava. **No banco dele eu não vi rodar.**

  **RODADO POR ELE ÀS 13:04, E A LEITURA SE CONFIRMOU:** faltavam oito
  nomes, que somam EXATAMENTE 100 linhas da carteira das 08:53, todos
  serviços de verdade de famílias escondidas — VISTORIA (IDENTIFICAR
  RESPONSABILIDADE 36, SOLICITAÇÃO DE CAIXA D'ÁGUA 37, SINISTRO 1,
  INSTALAÇÕES DE ESGOTO 1), ABASTECIMENTO (CARRO TANQUE GRATUITO 17),
  FISCALIZAÇÃO (FAR 6) e CORTE SUPRESSÃO ADM (2). 100 de 373 = 26,8%
  (passava); os mesmos ~100 em ~335 = 30% (recusa). Não era arquivo
  torto. **Enquanto a referência não se mantiver sozinha, serviço novo
  de família escondida volta a somar para a recusa.**

  **OS DOIS CONSERTOS FORAM FEITOS NO ROBÔ, no mesmo dia** *(Bryan,
  16:19: "pode consertar")* — `robo-geocall/conferencia.js`, commit
  `13c39f0` do repositório dos robôs (o anterior é o `5c48081`). Não há
  SQL nem mudança no site.

  1. **A referência aprende com cada carteira ACEITA**
     (`ensinarReferencia`, passo 13a). Depois de gravar a carteira, o
     robô lê a `tss_familia` e grava nela os nomes de serviço que
     faltam, com `firme = false` e sem passar por cima do que existe
     (`ignore-duplicates`). Só de arquivo que a conferência olhou e
     aceitou; **só nome que vem numa família que já existe** (na
     referência ou na lista das escondidas do `regras.js`) — linha
     torta traz lixo nas duas colunas, e lixo não deve ser aprendido; o
     que não aprendeu vai para o log com o porquê. Na rodada comum
     (zero desconhecidos, pelo próprio veredito) não faz pedido nenhum.
     O nome é aparado só de ESPAÇO, como o `trim()` do banco.
     **Falhando, NÃO reprova a rodada** (a carteira está em dia, e
     "robô parado" seria mentira na tela de todos): grita no log. É
     desvio consciente da regra do passo 15 — escolha minha.
  2. **Relatório recusado é rodada que FALHOU** (`fecharRodada`, no
     fim do `executar`): levanta erro, código 1, o orquestrador escreve
     "terminou com erro" e a batida não conta como boa — depois de 150
     minutos sem rodada boa a faixa de "robô parado" acende.

  **A prova na nuvem, sem mudar nada no banco:**
  `node robo-geocall/conferencia.js testar` — lê a referência e reenvia
  um serviço que já existe; diz se o robô consegue ler e gravar.

  **O que eu vi:** o teste (`node robo-geocall/teste_conferencia.js`,
  40 verificações, vinte sabotagens acusadas — uma, "ensinar sem
  conferência", passou calada na primeira vez porque havia duas travas
  no caminho) e o dia 31/12 de ponta a ponta num Postgres + PostgREST de
  verdade com o `conferir_lote`: 100 desconhecidos em 373 aceito, os
  mesmos 100 em 333 recusado, e aceito depois de ensinar. **O que eu
  NÃO vi: nada disso no banco dele** — em especial se a chave de
  serviço pode gravar na `tss_familia` (o `testar` diz; faltando, é
  `GRANT SELECT, INSERT ON tss_familia TO service_role;`). A carteira
  voltou a ser gravada às 15:53 (308 serviços), vista pelo site.

  **O que continua como estava, e eu sei:** (a) **relatório recusado
  das 17h em diante ainda vira a FOTO do dia** (o passo 14 roda com as
  linhas recusadas) — num arquivo torto de verdade a foto sairia torta;
  não mexi, é pergunta para ele; (b) a importação manual não ensina (o
  robô ensina na rodada seguinte); (c) ninguém chama a
  `atualizar_tss_familia()`: nome novo fica `firme = false` para sempre
  e não entra na regra da família trocada; (d) a batida diz só
  "terminou com erro (codigo 1)" — o motivo da recusa está no log, no
  Telegram e na tarja vermelha do site.

## Famílias

- **DESOBSTRUÇÃO faz parte da carteira.** Não excluir em lugar nenhum:
  nem no `EXCLUDED_FAMILIES` do robô, nem no `EXCLUDED_DISPLAY` do site.
  O site sempre a mostrou; era o robô que a escondia do gráfico, e isso
  fazia a tabela e o gráfico falarem de universos diferentes.
  *(Bryan, 07/10/2026)*

- **GARANTIA não faz parte da carteira, MENOS a "VERIFICAR SERVIÇO EM
  GARANTIA OP", que passou a ser nossa.** A família continua nas duas
  listas de exclusão; o que mudou é que existe agora uma lista que
  vence as exclusões — `TSS_LIBERADAS`, no `src/App.jsx` e no
  `robo-geocall/index.js`. Em 18/11/2026 a empresa passou a executar
  esse serviço: 9 na carteira daquele dia, 5 fora do prazo.

  **A exceção é pelo NOME do serviço, não pela família**, mesmo sendo
  hoje a única TSS de GARANTIA. É o mesmo motivo da regra do
  "VERIFICAR ...": o GEOCALL acerta o nome e erra a família. Se
  aparecer outra TSS de GARANTIA que a gente não faça, ela fica fora
  sozinha, sem ninguém ter de lembrar.

  **São TRÊS lugares, e eles têm de andar juntos:** `src/App.jsx`
  (o que a tela conta, em todas as abas, porque todas passam pelo
  `familiaTssVisivel`), `robo-geocall/index.js` (o que entra na foto
  diária e no histórico, que alimenta o gráfico) e o DELETE do
  `sql/os_entrada_familia_trocada.sql` (que apagaria as entradas
  dela se alguém rodasse o arquivo de novo). Liberar um serviço só
  no site faz a tabela mostrar e o gráfico não.
  *(Bryan, 06/10/2026; aberta em 18/11/2026)*

- **O histórico de GARANTIA não volta.** A `pendente_historico` só tem
  essa família em 06 e 07/10/2026 — de 08/10 até 18/11 o robô não
  gravou, porque a exclusão estava lá. O gráfico passa a contá-la de
  18/11 em diante e isso é um degrau correto, igual ao do prazo em
  15/10: o que nunca foi gravado não existe em lugar nenhum. A coluna
  Entradas não tem esse buraco — o gatilho da `os_entrada` nunca
  filtrou, e as 18 linhas de 18/11 já estavam lá.

- **QUALIDADE DE ÁGUA não faz parte da carteira.** Está nas duas
  listas de exclusão desde 30/11/2026. Em 29/11 chegou a **primeira OS
  dessa família em toda a história da base** — uma `ANALISAR ÁGUA OP`
  no ATC 923 —, e ela apareceu na tela só porque nunca tinha chegado
  uma antes, não porque alguém mexeu na regra.

  **A empresa nunca executou nenhuma:** zero linhas de `ANALISAR ÁGUA
  OP` na tabela de execuções, em qualquer família. As duas execuções
  que o GEOCALL rotula como QUALIDADE DE ÁGUA são `CAVALETE VAZANDO`,
  resolvidas com troca e reparo de registro de cavalete — o de sempre,
  o GEOCALL acerta o nome do serviço e erra a família. Elas não valem
  como argumento de que a família é nossa.
  *(Bryan, 30/11/2026: "qualidade de água pode sempre desconsiderar")*

As duas listas precisam ser olhadas juntas quando uma família muda de
status: `EXCLUDED_DISPLAY` em `src/App.jsx` controla o que a tela mostra;
`EXCLUDED_FAMILIES` em `robo-geocall/index.js` controla o que entra na
foto diária e no histórico, que é o que alimenta o gráfico.

## Etiquetas

- **A NOTA é do serviço; as etiquetas de IMPEDIMENTO são da OS.** As
  duas regras convivem e nenhuma das duas anula a outra.
  *(Bryan, 07/12/2026: "quando uma OS é marcada com a tag convias,
  todas as etapas geradas dessa OS, automaticamente devem ser marcadas
  como convias e também aparecer no painel lateral".)*

  CONVIAS e GEOINFRA dizem quem MANDA NO BURACO — a prefeitura
  assumiu, ou há infraestrutura de terceiro no meio. Isso não é da
  etapa: travado o vazamento, a reposição que nascer dele está
  travada pelo mesmo motivo. Já AGENDADO é a data daquela etapa e
  PRIORIDADE é quem cobrou aquela etapa — espalhá-las pela OS seria
  mentira. A lista é a `TAGS_DA_OS` no `src/App.jsx`.

  **LAJE NÃO ATRAVESSA, e foi correção dele.** *(Bryan, 07/12/2026:
  "você atribuiu a mesma função para geoinfra e laje, geoinfra faz
  sentido, laje não".)* Eu tinha posto as três juntas por serem as
  três do `TAGS_TRAVA`. A laje é obstáculo físico de um serviço —
  atrapalha quem tem de cavar ali e pode não atrapalhar a etapa
  seguinte —, não um dono do buraco. Ela continua travando o
  despacho do serviço em que foi marcada.

  **Por isso as duas listas não são mais iguais, e não devem voltar a
  ser:** `TAGS_TRAVA` (itinerário) = o que impede despachar um
  serviço, as três; `TAGS_DA_OS` = o que vale para a OS inteira, só
  CONVIAS e GEOINFRA.

  **A etiqueta é HERDADA NA LEITURA, não copiada na escrita.** Copiar
  exigiria gatilho no banco, uma rodada nova toda vez que uma etapa
  aparecesse, e desmarcar viraria desmarcar quatro linhas. Lendo, a
  etapa que nascer amanhã já nasce marcada e não há nada para rodar
  depois. **Não trocar isso por um gatilho** sem um motivo que não
  seja "ficaria mais direto".

  Isto NÃO reabre a regra de 2026 de que a nota não segue a OS (ver
  `acharNota`): o texto escrito sobre o vazamento continua morrendo
  com o vazamento. O que atravessa é só a etiqueta, e ela aparece
  marcada como herdada — no título e no rodapé da linha ("etiqueta da
  OS · sem observação neste serviço") —, porque ninguém a pôs ali e
  quem for desmarcar precisa achar a nota que a tem.

  **São quatro lugares, e eles andam juntos:** a tabela do Pendente
  (`acharNota`), a contagem da lateral e o modal de notas
  (`notasDoPendente`), e o itinerário (`travaDaOS`). A aba CONVIAS e o
  robô de fotos já liam por OS desde o começo — o `v_convias_os` diz
  isso em comentário: "a nota é por par (OS, TSS), mas a tag vale para
  a OS". Era o resto do site que estava atrás.

  **"Notas" e as etiquetas passam a contar coisas diferentes, e isso
  é certo:** Notas conta observação escrita; a etiqueta conta serviço
  parado. Por isso o serviço que só herda não entra em "com
  observação", mas entra no número da etiqueta e abre pelo filtro do
  modal. Conferido num navegador com o caso montado — uma OS com
  vazamento marcado e reposição sem nota: lateral com Notas 2 e
  CONVIAS 2, e a reposição mostrando a etiqueta. No código antigo a
  reposição aparecia limpa. E conferido no site, pelo Bryan, na OS
  2649347706: marcar acende as duas etapas, desmarcar apaga as duas.

## Dados

- **A unidade do negócio é o par (numero_os, tss)**, não a OS. Uma OS que
  gera duas etapas conta duas vezes — é assim que a equipe é medida.

- **…e a `pendente_diario_os` desobedece a isso: ela guarda UMA LINHA
  POR OS.** Medido em 16/10/2026 em todos os dias testados — o número
  de linhas é exatamente igual ao de OS distintas, nunca sobra uma.
  Quando a OS carrega dois serviços, o segundo não é gravado: no export
  cru de 16/10, 937 linhas para 917 OS, 17 OS com mais de um serviço,
  quase todas de REPOSIÇÃO. Por isso a `pendente_historico` (serviços)
  fica de 5 a 24 acima da foto (OS), **sem padrão**, e foi essa
  variação — não o buraco — que fazia a conta da tela errar por 3 num
  dia e 83 noutro. A aba Produção passou a contar o saldo da própria
  foto (`v_carteira_foto`) para a conta fechar; a Pendente continua na
  `pendente_historico`, que é o número do contrato.
  *(16/10/2026, Bryan conferindo o gráfico)*

- **CONSERTADO em 19/11/2026: a foto passou a gravar por par.** O
  defeito não estava na tabela, estava em quem escrevia nela — o robô
  deduplicava por `numero_os` antes de enviar (`seen.has(numero)` no
  `salvarDiarioOS`, e o mesmo no `importar_historico.js`). Os dois
  passaram a deduplicar pelo par.

  **A chave do banco tinha de mudar junto**, senão a segunda linha da
  mesma OS é recusada e o passo 14 morre — e ele é embrulhado num
  try/catch "não crítico", então o dia ficaria sem foto com um aviso
  solto no log. O `sql/diario_os_por_par.sql` troca a chave e tem a
  conferência; o robô passou a reconhecer o erro 23505 e dizer para
  rodar esse arquivo, em vez de um erro cru do PostgREST.

  **O degrau é esperado e não se conserta:** a carteira passa a contar
  serviços e sobe de 5 a 24 de um dia para o outro. O passado não pode
  ser recalculado — as linhas que nunca foram gravadas não existem em
  lugar nenhum. É o mesmo caso do prazo em 15/10 e da GARANTIA em
  18/11. Em troca, a foto e a `pendente_historico` passam a contar a
  mesma coisa, e aquela diferença sem padrão acaba.

- **"Saiu da carteira" não é "executada".** Pode ter sido cancelada ou
  encerrada sem execução. O porquê está na aba Etiquetas.

- **A coluna Entradas não subtrai.** Ela mede quantos serviços foram
  solicitados; executar a OS não apaga o pedido.

- **E ela tem de ser RELIDA junto com a carteira.** Em 30/11/2026 o
  Bryan abriu uns 30 vazamentos de manhã, viu os serviços entrarem na
  tabela e a coluna Entradas marcando 1. O banco estava certo — 47
  vazamentos e 165 entradas no dia, gravados pelo gatilho sem falha
  nenhuma. A tela é que mostrava o retrato das **07:00** (1 e 9), a
  hora em que ele tinha aberto a página: o `useEffect` das entradas
  dependia só da data, então lia uma vez e congelava, enquanto o vigia
  do `pendente_meta` continuava atualizando a carteira ao lado.
  **Número velho encostado em número novo, sem nada dizendo qual era
  qual** — e a conclusão natural de quem olha é que o dado está
  faltando, não que a tela está velha. O conserto é a dependência
  `updatedAt` no efeito, que amarra as entradas à mesma releitura da
  carteira. A série de entradas da Produção tinha o mesmo defeito e
  entrou no mesmo conserto. *(Bryan, 30/11/2026)*

- **A carteira é trocada em TRÊS PASSOS, e quem lê no meio lê
  pedaço.** O robô apaga a `pendente_os`, insere de 500 em 500 e só
  no fim grava o `pendente_meta`. Não é uma transação: quem abrir o
  site nesses segundos recebe 12 serviços de 920, com cara de carteira
  inteira — e a tela guardava isso no cache.

  O site passou a conferir o que leu contra o `pendente_meta.total_rows`
  (`fetchRows`): tenta de novo quatro vezes, 2,5s entre uma e outra, e
  continuando incompleto fica com o que já tinha na tela, **não grava o
  pedaço no cache** e diz "Carteira incompleta no servidor: N de M".
  Por isso o PATCH do `pendente_meta` no `robo-geocall` passou a ser
  conferido — ele virou a testemunha da leitura, e falhando calado o
  site acusaria carteira incompleta contra um total velho.

  **O conserto de verdade é outro, e não foi feito:** uma função no
  banco que troque tudo numa transação só. Isto aqui é o cinto, não o
  freio. *(08/12/2026, auditoria)*

- **O FREIO: a carteira é trocada DE UMA VEZ SÓ, pela
  `pendente_trocar(p_linhas, p_total)`** (`sql/pendente_troca.sql`,
  09/12/2026 — o Bryan mandou fazer o que tinha ficado em aberto). Um
  pedido, uma transação: apaga, grava, avisa o `pendente_meta`. Medido
  num Postgres local, com um leitor entrando no meio: na troca nova
  ele vê as 932 linhas antigas até a nova estar pronta; no caminho
  antigo vê **ZERO linhas com o `pendente_meta` ainda dizendo 940**. O
  cinto (a conferência do `fetchRows`) fica — é ele que protege
  enquanto a função não estiver no banco.

  **`DELETE ... WHERE true`, e NÃO `TRUNCATE`.** O `limpar_pendente`
  usa TRUNCATE, e TRUNCATE não respeita quem já estava lendo: a tabela
  aparece vazia para uma leitura que começou antes. Trocar por
  TRUNCATE "por ser mais rápido" devolve o defeito, sem erro nenhum. O
  preço do DELETE é o `id` não recomeçar do 1 — nada depende disso. O
  `WHERE true` é porque o banco carrega o `safeupdate` para a conta
  dos robôs e recusa DELETE sem WHERE.

  **O tamanho do pedido não era dúvida, e eu quase desenhei uma tabela
  de espera por causa dela:** o `conferir_lote` já recebe a carteira
  inteira num pedido só, toda hora, desde outubro. A prova estava no
  código que roda todo dia.

  **O ROBÔ E O SITE TÊM O DESFAZER DENTRO.** Sem a função (404 /
  `PGRST202`) os dois gravam em três passos, como sempre — a ordem de
  rodar o SQL e atualizar o robô não importa. **Mas eles tratam a
  RECUSA diferente, de propósito:** o robô, que roda sem ninguém
  olhando, grava pelo caminho antigo e faz barulho (log e Telegram,
  toda vez — plano B mudo esconde plano A quebrado, 26/11); a
  importação manual mostra o motivo e NÃO grava, porque quem importa
  está na frente da tela e o motivo é o que ele precisa ler.

  **O ENSAIO é a conferência deste arquivo, e mora dentro dele.** Antes
  de valer, ele troca a carteira de verdade por ela mesma, confere que
  saiu idêntica e na mesma ordem, confere três recusas (contagem
  errada, carteira vazia, conta logada sem Importar) e DESFAZ tudo —
  um bloco que sempre termina em erro capturado, então só as variáveis
  sobrevivem. Falhando uma conferência, a função nem é criada. Cinco
  sabotagens no teste local, todas recusadas. **O que o ensaio NÃO
  prova é justamente o TRUNCATE:** dentro de uma transação os dois
  dão o mesmo resultado; a diferença só existe para um SEGUNDO leitor,
  e essa foi provada à parte, com duas sessões.

  **RODADO em 09/12/2026, 14:19, e o ensaio passou no banco de
  verdade:** 923 serviços trocados por eles mesmos, idênticos e na
  ordem, **419 ms** (limite de 8.000), as três recusas, zero entrada
  nova pelo gatilho, e desfeito por inteiro. No meu Postgres foram
  15 ms — 28 vezes menos, a mesma proporção de sempre entre a minha
  máquina e o banco dele.

  **A `pendente_troca_log` ganha uma linha por carteira gravada**
  (quando, quantos, quanto levou, quem). Em 09/12, às 13:22, a última
  gravação era de 11:53 e eu não tinha como dizer daqui se a rodada
  das 12:50 tinha falhado ou atrasado — o `pendente_meta` só guarda a
  ÚLTIMA. Fechada a anônimo e a conta logada.

- **TODA LEITURA DO SITE GANHA UMA SEGUNDA CHANCE QUANDO O BANCO
  DEMORA — num lugar só.** O `fetch` do topo do `src/App.jsx` faz
  sombra ao do navegador para o arquivo inteiro: leitura (GET) que
  volta `57014`, `PGRST003` ou 502/503/504 é repetida UMA vez, 2 s
  depois. É a medida da CONVIAS virando regra — 9.800 ms na primeira,
  1.412 na segunda, porque o que a primeira leu fica na memória do
  banco. **POST nunca é repetido** (poderia gravar duas vezes), e isso
  está testado no navegador com a `historico_do_ponto`, que é POST.
  **Não é o conserto da causa:** Produção, IDG e Carteira continuam
  relendo a `execucao` inteira; isto só faz o banco frio custar 2 s em
  vez de uma tela de erro. O `src/convias.js` tem a segunda chance
  dele (é outro arquivo, a sombra não chega lá).

- **Carteira velha diz que é velha.** O cabeçalho mostra há quanto
  tempo foi a última gravação e fica âmbar com ⚠ a partir de 3 horas.
  Antes só havia a hora, e ninguém faz essa conta de cabeça: em
  14/10 foram quase 17 horas de dado parado "sem nada avisando na
  tela". O robô roda de hora em hora — três horas são duas rodadas
  perdidas. *(08/12/2026)*

## Aba Carteira — Na Rua 8h30 e agora

- **DUAS COLUNAS DE "NA RUA": a das 08:30, que congela, e a de agora,
  que cai.** *(Bryan, 21/12/2026: "adicione mais uma coluna, o número
  que sai de manhã as 8:30 e congela, para eu saber quantos saíram, e
  mantém a coluna que se move".)* As duas partem do Resumo do Dia
  (`em_rua`, robô das 08:30, uma vez por dia). **Agora** = os que ainda
  estão na carteira de agora (relida de hora em hora). **8h30** = os
  que estavam na carteira naquela hora — e a carteira das 08:30 não é
  guardada, então é "está na foto de ONTEM ou na carteira de agora"
  (`daManha`). A foto de ontem é sempre lida à parte (`osOntem`), mesmo
  que o D-1 da tela tenha sido trocado no calendário.

  **Por construção "agora" é um pedaço da "8h30"**, e a diferença é
  quem saiu durante o dia. O clique na 8h30 abre a lista com "saiu"
  marcado em quem já não está na carteira.

  **O que ela erra, e eu sei:** serviço que entrou de madrugada (depois
  da foto das 23:50), foi para a rua e já saiu não aparece em nenhuma
  das duas. **Sem a foto de ontem** a 8h30 vira igual à "agora", e o
  cabeçalho mostra ⚠. Equipes continuam sendo o retrato das 08:30.
  Teste: `scripts/teste_visual/teste_carteira_8h30.js` (sabotado sem a
  foto de ontem: acusou).

## Aviso de vazamento de água novo (janelinha)

- **A JANELINHA ESTILO MSN ACENDE QUANDO SAI VAZAMENTO DE ÁGUA NOVO.**
  *(Bryan, 23/12/2026: o vazamento de água tem prazo curto (24h) e
  muitas vezes o caminhão chega e não é água — é esgoto, ou coisa de
  moto. A empresa contratou um vistoriador que vai antes e manda foto/
  vídeo pelo whatsapp; o problema é organizar o vistoriador para correr
  antes, e as pessoas não olham quando sai serviço novo. "Uma janelinha
  estilo MSN quando sair vazamento de água novo".)* Fica no canto
  inferior direito (`JanelaVazamento`), pisca, toca um som curto
  sintetizado (`tocarPloin`, sem arquivo para hospedar) e cada pessoa
  fecha no SEU navegador (`vaz-vistos-v1`) — quem precisa ver é cada um
  na sua tela. Prévia sem robô: `?testealerta=1` (dois vazamentos de
  mentira, não vêm do banco).

- **O SITE LÊ O NOSSO BANCO DE MINUTO EM MINUTO, NÃO O GEOCALL.**
  `useVazamentoAlerta` pede a `vazamento_alerta`
  (`sql/vazamento_alerta.sql`) a cada 60 s — é o nosso Supabase, barato.
  O robô (ainda não feito) é quem fala com o GEOCALL e grava os
  vazamentos novos ali. Separar os dois "de 1 em 1 minuto" é o ponto:
  a RESPOSTA (a janelinha) é de minuto em minuto no nosso banco; a
  NOTÍCIA (vazamento novo) depende da rodada do robô. A tabela tem
  leitura só para conta liberada (anon não lê); grava a chave de
  serviço. Conferido num navegador
  (`scripts/teste_visual/teste_vazamento_alerta.js`, prévia + caminho
  do banco + vazio; sabotado, acusou) e o SQL num Postgres local.

- **A JANELINHA TEM BOTÃO "ENVIAR NO WHATSAPP", para o grupo do
  vistoriador.** *(Bryan, 23/12/2026: "um modo de enviar isso fácil no
  grupo de whats app que enviamos para o vistoriador".)* O botão verde
  (`linkWhatsVaz`/`textoWhatsVaz`) abre o WhatsApp com a mensagem
  pronta — endereço, OS · ATO · resta, telefone e o link do mapa (pelo
  nosso ponto). **O WhatsApp NÃO deixa um link apontar direto para um
  grupo por nome** (só link de convite, que abre a tela de entrar, não
  a de escrever): então é `https://wa.me/?text=...`, que abre com o
  texto pronto e a pessoa escolhe o grupo. É o mais perto de "um
  clique" que dá. O link do mapa no texto é o `linkMapaVaz` — nosso
  ponto quando houver, senão o endereço escrito; a coordenada do
  GEOCALL nunca.

- **O ROBÔ DE VISTORIA — AINDA NÃO FEITO, decisões já tomadas.** Ideia
  do Bryan: um robô que olha o GEOCALL e compara com o nosso pendente,
  achando vazamento de água novo. *(23/12/2026.)*
  - **Conta 40043** (a que enxerga o pendente, inclusive serviço que o
    login dele não vê). O caminho: seleciona **ATO 32** (Interlagos +
    Grajau), lê a lista SEM exportar, compara; depois **ATO 24** (Embu
    Guaçu), compara; vazamento novo → grava na `vazamento_alerta`.
  - **A CONTA 40043 AGUENTA ATÉ TRÊS VISTAS AO MESMO TEMPO, e o Ajax
    Exception NÃO era disputa de conta.** *(Bryan, 23/12/2026: "esse
    ajax exception não foi devido a usar a mesma conta, era
    instabilidade do geocall, podemos usar a mesma conta em até 3
    vistas diferentes do geocall na mesma conta".)* Isto corrige o que
    estava escrito aqui: o robô novo pode rodar junto com a rodada de
    hora em hora do pendente, porque as duas somam duas vistas das três
    que a conta permite. **Nada de fila do orquestrador nem de pular a
    janela da rodada** — foi complicação que nasceu de ler o Ajax como
    briga de sessão. Se o Ajax voltar, é instabilidade do GEOCALL
    (tentar de novo), não sinal de parar por causa da conta. A regra de
    uso de 26/11 ("não mexer no GEOCALL enquanto houver coleta") era
    sobre gente competindo à mão, e era medo do mesmo fantasma; some
    junto.
  - **Não escreve na carteira (`pendente_os`)** — só na
    `vazamento_alerta`. E o caminho dos cliques sai do ESPIÃO (o Bryan
    navega à mão, o robô lê), não de adivinhar pela tela.
  - **COMO LER AS DUAS TELAS — decifrado em 23/12/2026 pelo console,
    não pelo espião (o PC dele não tem Node).** A lista (Pesquisa OS,
    ATO no seletor `_lyXSABAINDIDATO_XSABAETE`, `*32`/`24`) é a
    `table.tvGrid`: a **coluna 2** traz número da OS + serviço +
    endereço + município (várias linhas na mesma célula); a **coluna 9
    (Descrição TSS)** é o nome limpo — é por ela que se separa água
    ("VAZAMENTO DE AGUA …") de TROCAR RAMAL etc.; a **5** é a Data de
    Competência, a **13** o Tempo Residual. O filtro **Status da
    Operação** tira as finalizadas. O detalhe ("Visualizar OS" / Dados
    OS) abre **na MESMA aba**, não em janela nova.
  - **O DETALHE SE LÊ POR RÓTULO, NUNCA POR `id`** (o `id` muda a cada
    abertura — clock foi `156a85`, depois `157015`). Os valores
    só-leitura do GeneXus NÃO são `<input>` (por isso um leitor de
    inputs achou só 5): cada campo é `<label class="Lab">Rótulo</label>`
    + um elemento com classe **`f fO`** com o valor ao lado, no mesmo
    `<td>`. Então: acha o `label.Lab` pelo texto fixo ("Endereço",
    "Longitude"…) e lê o `.f` vizinho. Classes `Lab`/`f` são padrão do
    GeneXus, estáveis. Campos úteis: Número OS, TSS, Data de
    Competência, Prazo, Nome/Telefone Solicitante, Endereço, Número,
    Complemento, Bairro, Município, CEP, **PDE** (é o RGI do cadastro —
    o ponto do mapa sai dele, ver abaixo), Fornecimento, ATC/SF/ATO/AS,
    e a Longitude/Latitude (lida, mas NÃO usada para o mapa). HTML de
    referência conferido num arquivo de verdade (OS 26119584583).
  - **ABRIR O DETALHE SÓ DO VAZAMENTO NOVO, não de todos.** Num minuto
    normal aparece zero ou um água novo; abrir a OS desse um é barato,
    abrir as ~25 toda rodada é que seria lento. Detecção pela lista
    (barata), detalhe rico só de quem é novo.
  - **A `vazamento_alerta` ganhou campos do detalhe** (23/12): a
    janelinha mostra rua + número + bairro, **telefone** (clicável) e
    **📍 Abrir no mapa**. Colunas novas no `sql/vazamento_alerta.sql`
    (`ALTER ... ADD COLUMN IF NOT EXISTS`, inofensivo de rodar de novo):
    `complemento, cep, pde, solicitante, telefone, latitude, longitude`.
  - **O PONTO DO MAPA SAI DA NOSSA BASE (`ligacao` pelo PDE), NÃO da
    coordenada do GEOCALL.** *(Bryan, 23/12/2026: "tem que tomar cuidado
    com essa coordenada, muitas vezes vem com a localização errada,
    prefiro que pegue na nossa base".)* A Longitude/Latitude do Dados OS
    é o "Chegada ao Local" (onde o PDA estava) e vem longe demais em uma
    de cada sete (>1 km em 27% dos pares — a mesma medida das
    reincidências). A `ligacao` guarda `x`/`y` por imóvel (UTM SIRGAS
    2000 zona 23S, EPSG:31983) com a chave `rgi`, e o **PDE do Dados OS
    É o RGI** (ex.: PDE `0445497688`). Então o robô, pelo PDE, lê a
    `ligacao`, converte x/y para lat/long (proj4 na nuvem) e grava
    `latitude`/`longitude` DAÍ. A coordenada do GEOCALL fica de fora.
    **PDE que não está na `ligacao`: grava lat/long nulos** — a
    janelinha já esconde o botão de mapa quando faltam (e dá para cair
    no endereço escrito como plano B, se ele quiser).
  - **A Longitude/Latitude do GEOCALL continua sendo LIDA no detalhe,
    mas não é usada para o mapa** — serve no máximo de conferência. Não
    gravar ela em `latitude`/`longitude`.
  - **A LEITURA: o DETALHE está PROVADO; a LISTA teve os índices
    CORRIGIDOS em 24/12/2026 contra a tela real.**
    `robos-pendente-tv/robo-vistoria/leitura.js`. É só DOM
    (querySelector/textContent), de propósito: o mesmo código roda
    dentro do `page.evaluate` do puppeteer. O DETALHE
    (`lerDadosOS`/`paraAlerta`) lê por `label.Lab` → primeiro `.f` do
    mesmo `td`, conferido contra HTML real (OS 26119584583).

    **A LISTA eu tinha ERRADO, e o método foi pior que o erro:** testei
    `lerLinhasDaLista` contra uma `<table>` que EU montei, com os índices
    que eu supus (2/5/9/13) — tabela de mentira não tinha como denunciar
    o chute. Lido na tela real (24/12), a verdade é:
    - **A grade de dados vive num FRAME** (o GEOCALL é frames). Ler
      `document.querySelector('.tvGrid')` no topo acha a grade-MODELO
      vazia. Tem de varrer `window.frames` (recursivo) e pegar a grade
      com linhas de dado. O espião já fazia isso (`pagina.frames()`).
    - **O cabeçalho da grade de dados vem VAZIO** (o título fica numa
      grade separada), então a coluna é por POSIÇÃO do `<td>`, não por
      texto do cabeçalho. Confirmado nas células reais:
      **OS = 4** (número + serviço + endereço grudados, sem separador),
      Fornecimento = 5, Unidade = 6, **Competência = 7**,
      **Status OS = 9**, **Status Operação = 10**,
      **Descrição TSS = 11** (nome limpo), **Prazo = 14**,
      **Tempo Residual = 15**. (Os índices do espião eram +2 menores —
      ele colapsava as duas células vazias da frente.)
    - **Entre uma linha de dado e outra há linha VAZIA** (149 tr para 49
      serviços de verdade): pula-se quem não tem OS na col 4.
    **REESCRITO E PROVADO em 24/12** contra esse layout real (`leitura.js`,
    `teste_leitura.js`): `gradeComDados` pega a tvGrid com mais linhas de
    dado (robusto se houver a grade-modelo junto), os índices são 4/7/9/
    10/11/14/15, e o teste tem as duas armadilhas dentro (grade-modelo ao
    lado + linhas vazias no meio). **A seleção do FRAME é do robô**
    (puppeteer: `page.frames()` → o frame cujo document tem a grade com
    dados); `lerLinhasDaLista` recebe o document já certo.
  - **O CENSO DA FAMÍLIA (24/12/2026, ATO 32): 5 serviços.** VAZAMENTO DE
    AGUA LEITO PAVIMENTADO (22), NO PASSEIO (18), COM INFILTRAÇÃO (5),
    TROCAR RAMAL DE AGUA (2), HIDRANTE VAZANDO (2). A regra `ehAgua`
    acende para qualquer **"VAZAMENTO DE AGUA…"** (pega os três e um
    vazamento novo sozinho) mais o que estiver em `SERVICOS_EXTRA`
    (hoje vazio). TROCAR RAMAL fica de fora (decidido). **HIDRANTE
    VAZANDO também fica de fora** *(Bryan, 24/12/2026: "hidrante vazando
    não precisa também, igual troca de ramal de água")* — não há o que
    vistoriar. `SERVICOS_EXTRA` fica VAZIO: só "VAZAMENTO DE AGUA…"
    acende a janelinha. **(NÃO é mais "a confirmar" o censo — a lista
    está completa, e as duas exceções estão decididas.)**
  - **O FILTRO É A FAMÍLIA, NA TELA PESQUISA OS, e funciona.** *(Bryan,
    23/12/2026, com a print: "o filtro é em Família sim, e lá tem
    vazamento de água e vem todos os serviços que vemos nessa família
    no nosso projeto".)* A tela tem um campo **Família** (`VAZAMENTO DE
    ÁGUA`) que filtra no nível da base e traz todos os serviços da
    família. **NÃO confundir com a Família do DETALHE de uma OS, que
    pode vir VAZIA** (`<div class="f">&nbsp;</div>`) — é exibição
    daquele OS e NÃO tem relação com o filtro da busca. Eu troquei um
    pelo outro e quase escrevi que filtrar por família era perigoso:
    não é. Com o filtro ligado a lista vem pequena e some o risco do
    corte das 3.000 linhas da tela. A busca salva ("Vazamento ATO 32" /
    "ATO 24") leva ATO + Família + Status dentro.
  - **SÓ O VAZAMENTO ACENDE A JANELINHA; TROCA DE RAMAL NÃO.** *(Bryan,
    23/12/2026: "troca de ramal não entra mesmo, porque não tem o que
    vistoriar, a sabesp quer que troque o ramal, então não é preciso
    vistoria".)* A família VAZAMENTO DE ÁGUA traz também serviços que
    não são o vazamento em si (TROCAR RAMAL DE ÁGUA apareceu na
    amostra). O filtro da busca traz a família inteira; o `ehAgua` no
    código (col 11 começa com "VAZAMENTO DE AGUA") deixa só o vazamento
    e joga fora a troca de ramal — por isso ele FICA. **O CENSO FOI
    FEITO em 24/12 (5 serviços) — ver acima; TROCAR RAMAL e HIDRANTE
    VAZANDO ficam de fora (decidido pelo Bryan em 24/12), nada mais
    em aberto no censo.**
    Testado contra a lista real de 23/12 (6 água de 7 linhas) e o
    detalhe real (OS 26119584583: Endereço RUA MANGA NATAL, PDE
    0445497688, Longitude/Latitude do GEOCALL lidas só para conferência,
    sem virar `latitude`/`longitude`).
  - **A NAVEGAÇÃO ESTÁ FEITA E PROVADA NO GEOCALL (24/12/2026)**, no
    `robos-pendente-tv/robo-vistoria/index.js`, e roda na nuvem pelo
    `nuvem/vistoria.sh` (sem argumento NÃO grava; `gravar` grava; `32`/`24`
    escolhe um ATO). O caminho: login 40043 → Lista OS → Pesquisa OS →
    unidade OSM → ATO (`<select name="_lyXSABAINDIDATO_XSABAETE">`, opção
    que começa com "32 ") → Família (lápis + arrasto + Ok, igual ao
    Status) → Status da OS (os 7 do robô do pendente) → Busca → lista →
    botão **"Visualizar OS" da própria linha** (`button[tooltip="Visualizar
    OS"]`, sem menu; detalhe em 0,7 s) → aba **"Fecha"** para voltar.

    **O QUE CUSTOU RODADA, e não deve voltar:**
    - *(Bryan, 24/12: "quantas mil vezes eu vou precisar fazer essa
      porra?", "se vira aí", "veja como o outro robô faz".)* Eu pedi a ele
      captura de console tela por tela quando **o robô do pendente já
      fazia 80% do caminho** com a mesma conta. O certo foi escrever um
      ensaio que entra sozinho e despeja no log o que a tela tem, e ele
      só roda UM comando. **Antes de pedir passo manual: olhar o que os
      robôs já fazem.**
    - **Depois de soltar um item na janelinha de escolha, ela é
      REDESENHADA.** Clicar o Ok no mesmo segundo falha (o botão é
      trocado, ou nem existe). O robô do pendente espera 1,5 s ali — é
      por isso que o dele funciona.
    - **Função que roda "em algum frame" devolve `null` quando o frame
      não tem a coisa.** Devolvi um objeto (`{n:0}`) e a procura do Ok
      parava no primeiro frame: "0 na página" com o botão na tela.
    - **A célula da OS pode começar com "Etapa "** ("Etapa
      2651900482VAZAMENTO…"): o leitor pulava (46 na tela, 43 lidas), e
      duas das três eram vazamento. Corrigido no `leitura.js`, com teste.
    - **O arrasto do "Planejada" falhou numa rodada** (entrou o
      "Planejável" no lugar). Agora espera a posição parar, confere quem
      entrou e repete até 3 passadas; faltando status, não busca.
      **SUSPEITA NÃO CONFERIDA: o robô do pendente usa o mesmo arrasto,
      na mesma ordem, SEM conferir** — a carteira de hora em hora pode
      estar saindo sem as OS "Planejada" em algumas rodadas. Não mexi.

    **A SEMENTE (escolha minha, ele ainda não disse sim):** na primeira
    vez de cada ATO a tabela está vazia e todo vazamento aberto seria
    "novo" (43 janelinhas de uma vez). Na semente cada um entra com
    `detectado_em` = a Data de Competência (dado de verdade, não hora
    inventada); o site mostra 12 h, então só os pedidos recentes acendem
    e só esses têm o detalhe aberto. Depois da semente, novo = agora.

    **O ponto do mapa** sai da `ligacao` pelo PDE (com e sem o zero da
    frente), convertido pelo `utm.js` (escrito à mão, conferido contra o
    pyproj: erro < 1 cm); fora da região do polo vira nulo.

    **O QUE NUNCA RODOU NO GEOCALL:** a volta para o filtro entre o ATO
    32 e o 24 (aba "Filtro", só vista escrita), a lista VAZIA (não sei
    como a tela escreve), a leitura da `ligacao` e a gravação. E **não
    está agendado**: roda à mão. Como vai rodar sozinho (de quantos em
    quantos minutos, sessão aberta ou login por rodada) está em aberto.

## Vistoria de vazamento (a telinha do vistoriador)

- **ISTO SUBSTITUI A JANELINHA POR VAZAMENTO E O BOTÃO DO WHATSAPP
  DA SEÇÃO ACIMA.** *(Bryan, 24/12/2026: "não ficar repetindo os
  mesmos anúncios... ao invés de enviar pelo whatsapp, um mini app que
  o vistoriador loga e vê ele mesmo que tem um novo serviço e desse app
  ele tira as fotos da vistoria e funciona como o nosso botão de
  adicionar uma observação... se o serviço é resolvível por caminhão,
  carro ou moto e também as fotos, podemos usar as tags já
  existentes".)* O que continua valendo da seção acima: o robô, a
  leitura, o ponto do mapa pela `ligacao`, só "VAZAMENTO DE AGUA…"
  acende.

- **UMA JANELINHA SÓ, no mesmo canto, com a CONTAGEM; clicar abre as
  vistorias.** *(Bryan, 24/12/2026: "prefiro que o aviso não seja
  igual ao do gás, seja igual ao que está acontecendo com as janelinhas
  que criamos agora, mas ao invés de ser um aviso por vazamento, fica
  ali o aviso nessa mesma janela, mas ao clicar abre as vistorias".)*
  Ela diz quantos aguardam, quantos já têm o vistoriador a caminho e
  quantos estão com o prazo vencido. **Não voltar a uma janelinha por
  vazamento, nem ao modelo do alerta de gás.** Pisca e toca UMA vez por
  vazamento por navegador (`vaz-anunciados-v1`); só o que ninguém pegou
  é anunciado.

- **TRÊS ESTADOS: pendente → a caminho ("Estou indo") → vistoriado.**
  Para concluir é obrigatório o RESULTADO (É vazamento de água / Não é
  água / Não achei nada), o VEÍCULO se for água (caminhão, carro
  pequeno, moto) e AO MENOS UMA FOTO. **A foto obrigatória é escolha
  minha; ele ficou de ver na prática.** A trava é do banco
  (`vistoria_concluir`), não só da tela.

- **A VISTORIA VIRA A OBSERVAÇÃO DO SERVIÇO NO PENDENTE**, com a
  etiqueta do veículo (CAMINHÃO e CARRO PEQUENO já existiam; **MOTO é
  nova**, na `TAGS`). A nota é gravada com o **TSS DA CARTEIRA**, não o
  da lista do robô (um vem com acento, o outro sem, e a nota casa pelo
  texto exato). OS que não está na carteira, ou tela na vista de uma
  regional: a vistoria é concluída e a tela DIZ que a observação não
  foi para o Pendente. Só a observação passa pelo `padronizarNota` — a
  linha inteira virava "14: 16" na hora.

- **QUEM AGE É A CAIXINHA `perfis.pode_vistoria`** ("Vistoria" no
  Admin; `opcional`, `soConta`). Toda conta liberada VÊ a lista (só
  leitura); só a caixinha (ou admin) acata, sobe foto e conclui.

  **O LOGIN DO VISTORIADOR SÓ TEM A TELA DELE.** *(Bryan, 24/12/2026:
  "esse login do vistoriador terá acesso apenas a tela do celular, as
  vistorias que forem sendo jogadas lá pelo robô".)* Conta que tem a
  Vistoria e nenhuma outra caixinha de trabalho (o Mapa não conta, toda
  conta nasce com ele) fica PRESA na tela (`soVistoria`): sem Fechar,
  sem menu, só o Sair. **A trava é da TELA, não do banco** — toda conta
  liberada lê a carteira pelo banco, como sempre. Para ele ficar só
  nisso, marcar SÓ a Vistoria no Admin.

- **O QUE ELE PEDIU DEPOIS DE USAR (24/12/2026, 17:43 — "gostei,
  ficou bem bom"), e não desfazer:**
  1. **CÂMERA NA HORA.** Dois botões no cartão: "📷 Tirar foto"
     (`capture="environment"`, abre a câmera de trás) e "🖼 Galeria".
  2. **TRÊS ABAS: Aguardando · Acatados · Vistoriados**, e a de
     acatados é PARTICULAR para o vistoriador *("para um não ficar
     vendo o do outro")*: no login que só tem a Vistoria
     (`particular` = `soVistoria`) o que outro acatou some da tela —
     compara `acatado_por` com o `idDaSessao`. O escritório vê todos,
     com o nome. "Aguardando" passou a ser só o que ninguém pegou. Ao
     tocar em "Estou indo" a tela pula para "Meus acatados" e o cartão
     nasce aberto. **É trava de tela**, como a do login; e a aba
     Vistoriados NÃO é particular (ele só falou dos acatados).
  3. **AS FOTOS DA VISTORIA APARECEM NA OBSERVAÇÃO DO PENDENTE**
     (`FotosDaVistoria`, dentro do `NotaModal`): procura pela OS, clique
     abre a foto inteira; sem tabela ou sem foto não desenha nada.
  4. **O NOME DO VISTORIADOR POR EXTENSO** no cartão vistoriado
     ("Vistoriador: NOME · data").

- **A TELA DAS VISTORIAS TEM BUSCA PELO ENDEREÇO** (28/12/2026).
  *(Bryan: "um filtro para pesquisar pelo endereço".)* Um campo embaixo
  das três abas (`data-vist-busca`); a regra é o `casaBusca` do
  `src/vistoria.js`: cada palavra tem de aparecer em rua, bairro,
  município ou OS, sem acento, em qualquer ordem, e pedaço serve.
  **Número é mais estrito** (começo do número da porta, palavra inteira
  do endereço, ou 4+ dígitos da OS) — solto, "benedito 9" casava com
  toda OS que tivesse um 9. **A busca vale para as três abas e os
  números das abas a acompanham**: é o que diz em qual aba o endereço
  está. Não guarda nada: fechou a tela, a busca some. Cenário A do
  `teste_vistoria.js` (sabotado com os números fixos: acusou).

- **O PLACAR DA VISTORIA E O HISTÓRICO DO IMÓVEL NO CARTÃO** (28/12/2026).
  *(Bryan, sobre três ideias que eu propus — alerta de vencimento,
  previsão do IDG e placar da vistoria: "gostei das ideias 2, 3 e 4,
  pode aplicar elas".)* O botão **📊 Placar** fica no topo da tela das
  vistorias, **só para o escritório** (o login que só tem a Vistoria não
  o vê). A conta é o `placar` do `src/vistoria.js`.

  **CONTA O VAZAMENTO QUE SAIU NO PERÍODO, não a vistoria feita no
  período** (pela Data de Competência; vale o mesmo corte de 24/12
  11h). Assim "saíram 40, vistoriamos 31, 5 saíram sem vistoria"
  fecha — os números falam dos mesmos 40. Períodos: este mês, mês
  passado, desde o começo; lê uma vez tudo desde o corte
  (`lerParaPlacar`) e troca de período sem voltar ao banco.

  **"CAMINHÃO DISPENSADO" = não era água + nada no local + água que
  resolve de moto ou carro pequeno.** É o que o vistoriador MARCOU; o
  placar não confere se o caminhão acabou indo, e a tela diz isso. O
  tempo é a MEDIANA do pedido até a vistoria concluída (a média seria
  puxada por um serviço esquecido dois dias).

  **O HISTÓRICO DO IMÓVEL** aparece no cartão aberto (`data-vist-imovel`):
  quantos outros serviços aquele PDE já teve, quantos de vazamento de
  água, e os três mais recentes com o que foi feito. Lê a mesma
  `historico_do_ponto` dos modais da Pendente, com o PDE **com e sem o
  zero da frente** (`variantesDoPde`); a própria OS não conta. **Falha
  de leitura não vira "sem histórico"** (não mostra nada). A busca do
  histórico foi escrita de novo no `vistoria.js` em vez de importar do
  `OSModal.jsx`: a Vistoria não pode importar de tela que não está
  "para baixo" dela.

  **Escolhas minhas, ele ainda não viu:** os três períodos, o que entra
  em "caminhão dispensado", e mostrar TODO serviço do imóvel (não só
  vazamento) — o destaque âmbar é só quando há vazamento anterior.
  **O que eu não vi: os dados dele.** Conferido com casos montados
  (`teste_vistoria.mjs`) e no navegador (cenário A do
  `teste_vistoria.js`; sabotado, acusou 3).

- **O SERVIÇO TEM DONO: DOIS VISTORIADORES NÃO PEGAM O MESMO**
  (`sql/vistoria_trava.sql`, roda depois do `vistoria.sql`). *(Bryan,
  24/12/2026, 19:15: "o que podemos fazer para dois vistoriadores não
  pegarem o mesmo serviço?")* Na primeira versão o "Estou indo" do
  segundo passava por cima do primeiro, calado, e qualquer um desfazia
  ou concluía o serviço do outro. **Quem manda é o BANCO:** o primeiro
  que toca fica (a trava é o `WHERE acatado_por IS NULL OR = eu` do
  próprio UPDATE — dois toques no mesmo segundo esperam um pelo outro
  na linha); o segundo recebe "FULANO já pegou este serviço"; só quem
  pegou solta ou conclui; serviço que ninguém pegou pode ser concluído
  direto; corrigir vistoria pronta é de quem a fez. **O administrador
  solta e corrige o de qualquer um** — é a saída para o vistoriador que
  pega e some (escolha minha; não há prazo que solte sozinho).

  Na tela: a recusa vira uma faixa âmbar em cima da lista e a lista é
  relida na hora; o serviço que está com outro mostra "Este serviço
  está com FULANO", sem formulário (o admin vê "soltar para outro
  pegar"); e a lista é relida quando a tela volta do mapa ou do
  telefone, sem esperar o minuto. **Desfazer a trava: rodar de novo o
  `sql/vistoria.sql`.** Testado no Postgres local caso a caso e com
  DUAS sessões tocando ao mesmo tempo (a segunda esperou e foi
  recusada). **A foto não tem essa trava:** quem tem a caixinha ainda
  consegue, pelo banco, subir foto no serviço de outro — a tela não
  oferece.

- **SÓ ENTRA NA VISTORIA O QUE SAIU DE 24/12/2026 ÀS 11:00 EM DIANTE.**
  *(Bryan, 24/12/2026, 20:23: "porque tem 31 serviços aguardando
  vistoria? tem serviço antigo ali, é pra colocar ali apenas serviços
  que não tem vistoria e que saíram hoje a partir de 11 da manhã, antes
  disso ignora".)* Eram 31 porque o robô grava TODO vazamento aberto no
  GEOCALL (a semente) e a tela nova lia todos os abertos — a janela de
  12 h da tela antiga tinha saído junto com a janelinha por vazamento,
  e eu não pus nada no lugar. O corte é o `VISTORIA_DESDE` do
  `src/vistoria.js` (`depoisDoCorte`), aplicado na leitura: vale para a
  lista e para a contagem da janelinha. "Saiu" é a Data de Competência
  (`competencia_em`); sem ela, o `detectado_em`. **É um piso fixo, não
  "as últimas N horas"**: serviço de 24/12 às 11h que ninguém vistoriou
  continua aparecendo enquanto estiver aberto no GEOCALL. O robô não
  mudou — continua gravando os antigos, que só não aparecem.

  **Os testes dele foram zerados pelo `sql/vistoria_zerar_testes.sql`**
  (devolve tudo o que estava acatado ou vistoriado para "Aguardando",
  tira a linha VISTORIA e a etiqueta do veículo da nota do Pendente,
  guarda cópia na `vistoria_zerada`). **Zera TUDO, sem escolher: não
  rodar de novo depois que houver vistoria de verdade.**

- **OS ARQUIVOS:** `sql/vistoria.sql` (uma transação; colunas de
  estado na `vazamento_alerta`, tabela `vistoria_foto`, pasta privada
  `vistoria-fotos`, as funções `vistoria_acatar` e `vistoria_concluir`,
  conferência no fim), `src/vistoria.js` (a conta, roda sozinha:
  `node scripts/teste_vistoria.mjs`) e as telas no `src/App.jsx`
  (`JanelaVazamento`, `VistoriaTela`, `VistoriaCartao`,
  `useVistorias`). **Sem o SQL no banco o site não quebra:** a lista
  aparece como antes (12 h), com o aviso e sem botões.

- **O ROBÔ PASSOU A CUIDAR DO ESTADO** (`robo-vistoria/estado.js`):
  vazamento que SAIU da lista do GEOCALL ganha `fechado_em` e some da
  tela (só quando a lista foi lida inteira — lidas = anunciadas); o que
  voltou, volta; linha antiga sem endereço é completada. Abre o detalhe
  de TODO vazamento novo (teto de 90 por rodada).

- **O ROBÔ RODA SOZINHO DE 5 EM 5 MINUTOS, pela agenda do Linux**
  (`nuvem/vistoria_agendar.sh` no repositório dos robôs; `ver` mostra
  as últimas rodadas, `parar` desliga, um número troca o intervalo).
  *(Bryan, 24/12/2026, 22:13: "agora já está rodando esse robô? de 5 em
  5 minutos vai atualizar?" — não estava; rodava só à mão.)* É crontab
  do usuário, FORA do orquestrador: a conta 40043 aguenta três vistas e
  a rodada de hora em hora do pendente não precisa ceder a vez. Cada
  chamada passa pelo `nuvem/vistoria_cron.sh`: uma rodada por vez (a
  seguinte sai com "pulei" no log se a anterior não acabou), morta aos
  12 minutos, Chrome órfão morto pela etiqueta `--robo-vistoria-marca`,
  log em `logs/vistoria.log`. Faz LOGIN A CADA RODADA.

  **LIGADO em 25/12/2026, 08:53, e a primeira rodada passou no GEOCALL
  de verdade.** *(Bryan: "saiu um vazamento hoje mas não apareceu para
  as vistorias" — o robô estava DESLIGADO: eu tinha deixado o comando
  de ligar na véspera e não confirmei se ele rodou.)* A rodada inteira
  (login, ATO 32 e ATO 24) leva cerca de um minuto e meio, então cabe
  folgada nos 5. Ficou provado o que nunca tinha rodado: a volta ao
  Filtro entre o 32 e o 24, o ponto pela `ligacao` (4 de 4), a
  gravação (4 linhas novas) e o `fechado_em` (5 saíram da lista).
  **Lista VAZIA continua sem ter sido vista.**

  **O que faltava** *(resolvido em 27/12/2026 — ver "Robô parado
  avisa", no começo deste arquivo)*: se o robô parar de rodar, NADA avisa — nem
  a tela, nem Telegram; só o `ver`. A `vazamento_alerta` não guarda a
  hora da última rodada boa. E quanto leva uma rodada no GEOCALL eu não
  medi: se passar de 5 minutos, metade das chamadas vira "pulei" e o
  intervalo de verdade é 10.

- **A TRAVA DE "UMA RODADA POR VEZ" FICOU PRESA POR UM FILHO ÓRFÃO, E O
  ROBÔ PASSOU 2h20 SÓ DIZENDO "pulei"** (27/12/2026, das 07:35 às
  ~10:00). *(Bryan: "o robô das vistorias parece não estar mais
  funcionando".)* A rodada das 07:35 falhou no ATO 24 ("não selecionei
  o ATO 24. Opções: null"), o `xvfb-run` não conseguiu limpar, e um
  processo filho que sobrou ficou com a trava aberta — os filhos a
  HERDAVAM. O script da rodada tinha acabado; a trava não. **Não foi a
  mudança da batida** (a versão antiga é que rodou às 07:35).

  O `vistoria_cron.sh` agora: (1) os filhos não herdam a trava
  (`9>&-`); (2) trava ocupada sem nenhum `vistoria_cron.sh` vivo é
  órfão — mata quem a segura, escreve "⚠ TRAVA PRESA POR PROCESSO
  ÓRFÃO" no log e roda. Ensaiado numa árvore de mentira: órfão antigo,
  rodada que deixa filho vivo, e rodada de verdade em andamento (pula,
  sem falso órfão — a primeira versão contava os pedaços `$(...)` do
  próprio script como órfãos, e acusava a rodada que estava acabando).
  **É exatamente o caso que o "Robô parado avisa" pega** — mas "pulei"
  não bate, e sem o `sql/robo_batida.sql` no banco nada avisou.
  **O órfão era o `Xvfb`** (a tela de mentira do `xvfb-run`), visto no
  log às 10:01 na máquina dele; destravou e a rodada seguinte passou.

  **O "ATO 24: Opções: null" REPETIU às 10:05, e tem padrão:** falha
  quando o ATO 32 não abre nenhum detalhe (a volta ao filtro vem no
  mesmo segundo da lista) e passa quando abre (10:02, 2 detalhes). O
  `voltarAoFiltro` perguntava UMA vez se o campo do ATO estava visível;
  logo depois da lista ele ainda responde que sim, e some em seguida.
  Agora o filtro só vale visível em duas olhadas com 1,2 s entre elas,
  e a escolha do ATO espera o campo até 12 s, clica na aba Filtro e
  espera mais 12 antes de desistir — e o erro diz o que havia no campo.
  **É leitura do log, não prova:** eu não vi a tela, e não sei por que
  só começou hoje (rodou dois dias de 5 em 5 minutos, quase sempre sem
  detalhe para abrir). Se repetir, a foto `debug_sem_ato_24.png` e a
  frase do erro dizem mais. **Eu não tenho como testar a navegação sem
  o GEOCALL** — só a sintaxe e os testes de mesa rodaram aqui.

  **PROVADO NA NUVEM no mesmo dia:** com a versão nova, quatro rodadas
  seguidas boas (10:11 à mão; 10:15, 10:20 e 10:25 sozinhas, ~48 s
  cada), depois de duas falhas seguidas da versão antiga (10:05 e
  10:10). Na das 10:11 o log trouxe "✓ filtro na tela" — o filtro NÃO
  tinha ficado, e o robô clicou na aba e esperou: é a leitura acima
  confirmada. Por que só começou hoje continua sem resposta.

  **E EU DISSE "RESOLVIDO" CEDO: 10:30 e 10:35 falharam de novo, por
  OUTRO motivo.** O ATO 24 passou nas duas (o conserto do filtro
  segura). O erro foi no ATO 32: a lista chegou, houve 40 s de
  silêncio e depois um vazamento novo abriu em 0,7 s — a cara de um
  detalhe que "não abriu em 40 s" e do seguinte abrindo normal. **A
  linha do erro eu não vi:** o comando que passei a ele filtrava a
  palavra "detalhe" e a escondeu. Hipótese, não prova: o primeiro
  clique no "Visualizar OS" se perde. O `lerDetalhe` passou a dar até
  4 cliques de 10 s (só clica de novo com o botão ainda à vista),
  escreve no log em qual pegou, e o erro final diz qual OS estava
  aberta no lugar. **Vazamento cujo detalhe falha NÃO é gravado
  naquela rodada** — entra na seguinte, com até 5 minutos de atraso
  por falha. **A linha do erro, vista às 10:45:** 10:31 falhou a 26119839736 (única
  nova); 10:36 falhou a 2652576649 e a 26119839736, logo depois, abriu
  em 0,7 s. Em cada rodada falha o PRIMEIRO detalhe e a OS muda — não é
  uma OS com defeito. Combina com o clique perdido; o texto antigo
  ("ou abriu o de outra OS") não separa as duas causas, o novo separa.
  **A versão dos 4 cliques (12594b7) está na nuvem desde 10:45; ainda
  não vi um "abriu no Nº clique" no log.**
  **Quatro rodadas boas não são prova quando a falha
  depende do que há na lista; não dizer "resolvido" sem ter visto o
  caso que falhava passar.**

- **O ROBÔ DE VISTORIA CONTA SEMPRE COM O GEOCALL LENTO** *(Bryan,
  27/12/2026, 11:24: "leve em consideração sempre que o geocall pode
  estar lento".)* Terceira falha do dia, às 11:00: lápis da Família
  clicado no ATO 24 e a janela de escolha não abriu em 10 s — com todos
  os passos anteriores em 1 a 2 s. E a rodada levou SEIS minutos para
  acabar: cada foto de erro ficou 3 minutos pendurada (o prazo do
  puppeteer), sinal de que a tela tinha travado; a rodada das 11:05 foi
  pulada. O que mudou no `robo-vistoria/index.js`: (1) **segunda chance
  por ATO** — falhou, volta ao filtro e refaz uma vez; (2) o lápis ganha
  até 3 cliques de 15 s; (3) depois de clicar na aba Filtro, só vale o
  filtro que FICA, e espera 30 s; (4) **a foto de erro desiste em 8 s**;
  (5) caixa de aviso do navegador é escrita no log e fechada. **Regra
  para todo passo novo deste robô: espera longa, clique repetível e log
  dizendo em qual tentativa pegou.** Nada disso rodou no GEOCALL quando
  foi escrito — só a sintaxe. Por que a tela travou eu não sei.

- **SERVIÇO ACATADO QUE SAI DA LISTA DO GEOCALL CONTINUA COM O
  VISTORIADOR.** *(Bryan, 25/12/2026, 09:17: o vistoriador estava na
  rua com a OS 2652557979 e ela "sumiu das vistorias, dos acatados e
  também não foi finalizada".)* O robô marca `fechado_em` em tudo o que
  sai da lista (executado, cancelado, mudou de situação), e a tela
  escondia todo fechado que não tivesse vistoria — inclusive o que
  alguém já tinha pegado. Agora `estadoDe` põe acatado ANTES de
  fechado, a leitura traz o acatado mesmo fechado, e o cartão avisa em
  âmbar que o serviço saiu do GEOCALL; ele ainda pode concluir ou
  devolver ("não vou mais" — aí some, porque volta a ser fechado sem
  dono). Cenário I do `teste_vistoria.js` (sabotado, acusou 2).
  **O que eu NÃO vi: o log do robô confirmando que foi isso com essa
  OS**, nem POR QUE ela saiu da lista com o serviço em aberto — se o
  status dela virou um que não está nos 7 da busca, o robô fecha
  vazamento que ainda precisa de vistoria.

  **CONFIRMADO no mesmo dia:** o log tinha `× 2652557979 saiu da lista
  do GEOCALL` às 09:05; depois do conserto a OS voltou para ele e foi
  concluída às 09:40. E ela saiu da lista porque foi EXECUTADA (a
  observação dele: "foi efetuado a troca de ramal no local") — o robô
  fechou certo, não há segundo defeito aí.

- **O NOME DO VISTORIADOR NUNCA FICA EM BRANCO** (`sql/vistoria_nome.sql`,
  25/12/2026). *(Bryan, com a print "Vistoriador: —": "não estou vendo
  quem mandou a vistoria".)* As rotinas copiam `perfis.nome`, e conta
  criada sem convite não tem nome. Um gatilho na `vazamento_alerta`
  preenche o nome que faltar — o da conta; sem ele, o começo do e-mail
  em maiúsculas — e o arquivo acerta as vistorias já feitas. Não mexe
  nas rotinas (vale com ou sem a trava). Para o nome por extenso:
  preencher `perfis.nome` da conta; o Admin não tem campo para isso.
  Testado no Postgres local (linha antiga, conta sem nome, com nome,
  soltar, rodar de novo). **No banco dele eu não vi.**

- **A VISTORIA CONCLUÍDA ANTES DE A OS ENTRAR NA CARTEIRA GANHA A NOTA
  DEPOIS, SOZINHA** (`useAcertoNotasVistoria`, 25/12/2026). *(Bryan,
  20:16: "o vistoriador correu uma vistoria, finalizou ela e a vistoria
  não subiu para o pendente"; ele desconfiava da rua marcada com gás.)*
  **O gás não tem como ser:** ele só pinta a linha, não filtra nem muda
  nada. O buraco que o código tinha é de relógio: a vistoria aparece em
  até 5 minutos e a carteira é de hora em hora, então quem vistoria
  rápido conclui antes de a OS existir na carteira — e a nota só era
  escrita NA HORA de concluir, com o aviso aparecendo só no celular
  dele. Agora quem pode vistoriar (ou é admin), com o site aberto,
  escreve a nota assim que a OS aparece na carteira, com o nome e a
  hora de quem vistoriou; nota que já tem a linha VISTORIA não é
  tocada; uma tentativa por vistoria por página aberta. A gravação
  virou uma função só (`gravarNotaDaVistoria`). Cenário J do
  `teste_vistoria.js` (94 no total; sabotado, acusou).
  **O que eu NÃO vi: que foi isso com a OS dele** — não tenho o número
  dela nem o banco. Se a nota não aparecer depois de ele recarregar,
  a causa é outra. **O que o acerto não cobre:** OS que já SAIU da
  carteira (executada) não tem linha onde pôr a nota; e sem ninguém
  com a caixinha Vistoria (ou admin) com o site aberto, ninguém acerta.

- **A JANELINHA FICA ATRÁS DOS MODAIS E TEM O "–" DE MINIMIZAR**
  (26/12/2026). *(Bryan: "as vezes ele atrapalha o modal, fica na
  frente, seria bom ter como minimizar ele ou deixar atrás do modal".)*
  Fiz as duas: a camada dela é 900, abaixo de todo modal (o menor é
  1000) — **modal novo tem de nascer de 1000 para cima, e a janelinha
  não volta para cima deles**; e o "–" do cabeçalho a encolhe para uma
  pastilha com o número, no mesmo canto. A escolha fica no navegador
  (`vaz-min-v1`); clicar na pastilha traz a janelinha de volta.
  Minimizada ela continua piscando e o som continua tocando. **O preço,
  e eu sei:** com um modal ou o Mapa aberto (que é uma janela do tamanho
  da tela) o aviso não aparece — só o som avisa. Cenário A do
  `teste_vistoria.js`.

- **O SOM DO AVISO SÃO TRÊS TOQUES RÁPIDOS E AGUDOS, NO VOLUME MÁXIMO**
  (`tocarPloin`, 26/12/2026). *(Bryan: "gostei muito dele, mas está um
  pouco baixo para os vistoriadores"; mandei o atual e cinco opções em
  áudio e ele escolheu a última: "coloca o ultimo".)* Antes eram duas
  notas puras a um quarto do volume. **Não baixar nem encurtar sem ele
  pedir.** Continua sendo o som do SITE ABERTO; com o site fechado a
  notificação usa o toque do aparelho, que o site não escolhe. Eu não
  ouvi nenhum dos dois — os arquivos foram gerados pelas mesmas notas e
  tempos do código.

- **VISTORIA NOVA TOCA NO CELULAR DO VISTORIADOR, "estilo WhatsApp" —
  e NÃO é pelo Telegram nem pelo WhatsApp.** *(Bryan, 25/12/2026:
  "aparecer uma notificação estilo whatsapp quando sair uma vistoria
  nova"; ofereci o atalho do Telegram e ele respondeu "prefiro que não
  seja pelo telegram, faz no estilo do whatsapp, mas não precisa
  notificar pelo whatsapp".)* É a notificação do próprio site (Web
  Push): chega com o site fechado e tocar nela abre as vistorias.

  **As peças:** `public/sw.js` (o "carteiro": recebe e mostra; **sem
  `fetch`, de propósito** — não guarda página, então versão velha do
  site nunca fica presa no celular), `public/manifest.webmanifest` e os
  ícones (para a Tela de Início), o `SinoVistoria` na `VistoriaTela`
  (só para quem pode vistoriar), `sql/vistoria_push.sql` e, no robô,
  `robo-vistoria/push.js` + `nuvem/vistoria_push.sh`.

  **Quem manda é o ROBÔ**, logo depois de gravar o vazamento novo: até
  3 novos, um aviso por vazamento; mais que isso, um aviso só. O texto
  leva rua, número, bairro e prazo — **nome e telefone do cliente
  não**. Vale o mesmo corte de 24/12 11h (`VISTORIA_DESDE`, repetido no
  `push.js`: **mudando num, mudar no outro**), e a semente não toca.
  Só recebe quem AINDA tem a caixinha (ou é admin); celular que o
  serviço diz que sumiu (404/410) sai da lista. **Falha de notificação
  não derruba a rodada**, só grita no log.

  **A CHAVE PARTICULAR mora só na nuvem** (`robo-vistoria/push.json`,
  fora do Git); a pública o robô publica na `vistoria_push_chave` e o
  site lê de lá — ninguém copia chave à mão. **NÃO APAGAR o
  `push.json`: chave nova desliga todo celular já ativado.** As duas
  tabelas são fechadas à conta logada; o site só usa três rotinas
  (`vistoria_push_chave_publica`, `_ligar`, `_desligar`). O endereço do
  celular é o que permite mandar aviso para ele, por isso nem a própria
  conta lê a tabela, e o log do robô não o escreve.

  **Cada APARELHO ativa o seu**, e ligado no aparelho ele se regrava no
  banco a cada abertura da tela (volta sozinho se o robô o tinha
  tirado; se outra conta entrar no mesmo celular, passa para ela).
  **No iPhone só funciona com o site na Tela de Início e aberto por
  lá** (iOS 16.4+); a tela explica. O pedido de permissão é a PRIMEIRA
  coisa do toque — depois de uma espera o iPhone nem mostra o pedido.
  O som é o do aparelho: site não escolhe toque.

  **O que eu vi:** o SQL no Postgres local (quem liga, quem não, robô
  lê e apaga, rodar de novo não perde a chave — e faltava o `GRANT` do
  `service_role`, pego no teste); o robô com banco e serviço de mentira
  mas com a cifra e a assinatura DE VERDADE (`teste_push.js`, 18); e a
  tela num navegador com celular fingido (cenário H do
  `teste_vistoria.js`, 84 no total; sabotado, acusou 3). **O que eu NÃO
  vi: uma notificação chegar num celular de verdade** — nem Android,
  nem iPhone. O `bash nuvem/vistoria_push.sh testar` é a prova.

- **O QUE EU VI E O QUE NÃO VI.** Vi: o SQL num Postgres local, com as
  recusas uma a uma (anônimo, conta sem caixinha, escritório tentando
  agir, concluir sem foto / sem veículo / com valor inválido); a conta
  (26 verificações); e as telas num navegador com banco de mentira que
  guarda estado (`scripts/teste_visual/teste_vistoria.js`, 63
  verificações: escritório, vistoriador em tela de celular do começo
  ao fim, banco sem o SQL, e o anúncio que não repete). **Não vi: nada
  no banco dele, a câmera de um celular de verdade, nem o robô novo no
  GEOCALL** (fechar, completar e lista vazia só têm teste de mesa). E
  o robô continua sem agenda: roda à mão.

## IDG / ISAP

- **A conta do IDG foi decifrada da planilha ISAP e conferida contra ela.**
  Em 01 a 12/10/2026, nos 2.840 serviços que estão nas duas bases: data de
  competência igual em 100%, frente igual em 100%, prazo em 2.839 de 2.840,
  e o veredito dentro/fora em 2.834 — 99,79%. Não refazer a análise do zero
  sem ler o `ANALISE_IDG_ISAP.md`.

- **A `v_idg` viva é a do `sql/isap_espelho.sql`, não a do
  `sql/isap_execucao.sql`.** Dois arquivos criam uma view com esse
  nome e quem rodou por último manda. A do espelho tem 19 colunas — a
  19ª é `no_espelho`, a regra da troca de ramal. Em 16/10 eu usei a
  de 18 como modelo e ia apagar o `no_espelho` sem avisar; quem
  impediu foi o erro 42P16 do Postgres reclamando da posição da
  coluna, não uma conferência minha. **Antes de recriar qualquer view
  deste projeto, olhar as colunas que ela realmente tem** — é um
  SELECT.

  **Em 19/11/2026 o mesmo 42P16 voltou**, ao acrescentar a
  `baixa_chegou` antes da `carteira` na `v_producao_dia`:
  `CREATE OR REPLACE VIEW` só acrescenta coluna NO FIM. E o erro é a
  parte barata — o caro é o que vem depois: a view fica como estava, o
  site já atualizado pede a coluna nova, a busca falha e o gráfico
  volta CALADO ao desenho antigo. O erro aparece no SQL Editor; o
  estrago, na tela. **Todo arquivo que mexe numa view existente leva um
  `DROP VIEW IF EXISTS` na frente** — aí a ordem das colunas deixa de
  importar.

  **E em 23/11/2026 a terceira vez, pior que as duas.** Para
  acrescentar uma coluna à `v_producao_detalhe`, copiei a definição do
  `sql/isap_execucao.sql`. A view VIVA não era aquela: tinha um
  `WHERE executado IS TRUE` que o arquivo nunca teve. A Produção de
  19/11 pulou de 236 para 514 execuções e de 40 para 51 equipes,
  porque passou a contar toda baixa da tabela. **Arquivo no
  repositório não é prova do que está no banco** — o SELECT que prova
  é `SELECT pg_get_viewdef('nome_da_view'::regclass, true);`, e ele
  vem ANTES de escrever qualquer `CREATE OR REPLACE`. Recuperado
  medindo: das seis regras candidatas, só `executado IS TRUE` devolveu
  os 236. O conserto está no `sql/producao_os_lista.sql`, que agora é
  o arquivo vivo dessa view.

- **APLICADO em 16/10/2026, 13h56, e CONFERIDO contra a Sabesp.** As
  13.486 horas do backfill (agosto, setembro, outubro, da tela Lista
  OS) mais as 984 da carteira aberta deixaram 13.572 de 15.076 linhas
  da `os_entrada` com hora — 90%. Resultado medido:

  | | antes | depois | Sabesp |
  |---|---|---|---|
  | veredito igual ao deles | 97,53% | **98,69%** | — |
  | IDG 01-14/10 | 85,20% | **86,36%** | 87,33% |
  | setembro | 78,63% | **81,08%** | — |

  Diferença caiu de 2,13 pp para **0,97 pp**, e o ISAPe passou a dar
  +0,39 — ficamos ligeiramente ACIMA deles numa frente. O que ainda
  diverge: 34 expurgos de transmissão (OS que nunca passaram pelo
  pendente, logo sem hora), 3 de suspensão (não temos o campo) e 9
  divergências reais.

- **O expurgo de transmissão foi LIGADO em 16/10/2026** (`sql/transmissao.sql`,
  seção 6), e a regra do NULL é o coração dele: **sem a hora da
  inserção, não expurga**. Quem foi executado antes de 16/10 tem
  `dh_insercao` nulo, e `NULL >= 4` não é verdadeiro — o passado fica
  intocado. Por isso **outubro é um mês misturado**: até 15/10 sem o
  expurgo, de 16/10 em diante com ele. O índice do mês fechado vai
  cair entre o nosso número antigo e o da Sabesp, e isso não é
  defeito. A conferência está no fim do arquivo: no período
  01-14/10 tem de dar ZERO expurgos de transmissão.

- **NOVEMBRO/2026 CONFERIDO CONTRA O DEFINITIVO DA SABESP (21/12/2026):
  eles 81,51, nós ~85 na tela.** A regra de julgar continua certa: nos
  7.756 serviços que estão nas duas bases, o veredito bate em 99,77%
  (medido SEM o expurgo de transmissão). A diferença é de QUEM ENTRA na
  conta, em três pedaços: (1) 92 serviços que eles contam e a nossa
  régua não tem prazo — 33 TSS, entre eles FRESAR/RECAPEAR e
  SINALIZAÇÃO, que antes ficavam fora do ISAP (+0,89 para nós); (2) 704
  que nós contamos e não estão no arquivo deles, 83% dentro — o mesmo
  mistério das 103 de outubro, agora ~8% (+0,58); (3) o expurgo de
  transmissão: no arquivo de novembro o `TEMPO_TRASMITIR` é ZERO nos
  7.770 serviços (`DATA_CRIA_CONECTA_SERVICOS` = `DH_ACATAMENTO`), então
  eles não deram nenhum, e nós continuamos dando (~+1,9, a medir no
  banco com o `idg_novembro_transmissao.sql`). O NUM_OS deles tem "20"
  na frente. READEQUAR CAVALETE (1380) passou de 5 para 10 dias no
  arquivo deles. **Os prazos foram aplicados em 21/12/2026**
  (`sql/isap_regua_nov2026.sql`): os 33 serviços entram na régua com o
  prazo do arquivo DEFINITIVO e o 1380 vai a 10 dias. *(Bryan: "vamos
  então rodar o sql dos prazos que não tínhamos e agora temos".)* O
  nome gravado é o do GEOCALL, porque a carteira casa pelo NOME
  (`tss_busca`) e o IDG pelo código. O expurgo de transmissão e os 704
  ficam como estão.

  **A nossa regra de "início igual ao fim" FICA, mesmo quando a Sabesp
  não aplica.** *(Bryan, 21/12/2026: "o nosso está certo, mantém nossa
  regra, a Sabesp por algum motivo não contou essa".)* Caso: OS
  2644280893 (LIGAÇÃO DE ESGOTO S/V, "não existe rede"). No GEOCALL
  início e fim são 15/11 09:41; no arquivo deles o início é 04/11 13:56,
  a hora de abertura, e ela conta FORA. A regra é a mesma dos dois lados
  (eles deram 134 expurgos assim em novembro); o que difere é a data de
  início no sistema deles. 230 linhas deles têm o início igual à hora em
  que a OS apareceu no sistema — não cruzado ainda.

- **O expurgo nunca tira ninguém de dentro do prazo**, só resgata quem caiu
  fora, nesta ordem: suspensão formal > início igual ao fim da execução >
  transmissão de 4 horas ou mais. Conferido em 01-15/10/2026: os 75
  expurgos de transmissão têm todos `PRE_EXPUGOS = FORA_DO_PRAZO`, e as
  158 linhas com 4h+ que já estavam DENTRO não foram tocadas.

- **Tempo de transmissão = Data Inserção − Data de Competência**, em
  horas inteiras. É quanto a OS levou do acatamento na Sabesp até
  aparecer no Conecta/GEOCALL, onde a equipe consegue vê-la. Decifrado
  em 16/10/2026 contra a planilha deles: `DATA_CRIA_CONECTA_SERVICOS −
  DH_ACATAMENTO` reproduz o `TEMPO_TRASMITIR` em **3.534 de 3.534
  linhas**; as outras cinco combinações de datas ficaram abaixo de 93%.
  88,9% transmitem em menos de uma hora; a cauda de 6,8% com 4h ou mais
  é o que gera o expurgo.

- **A nossa Data Inserção É a `DATA_CRIA_CONECTA_SERVICOS` deles — na
  DATA.** Medido em 16/10/2026 nos 3.097 pares da planilha que existem
  na `os_entrada`: a data bate em **99,2%** (3.072), contra 97,2% para
  o `DH_CRIACAO_SISTEMA`. As 25 que não batem erram por 1 ou 2 dias.
  **A HORA continua sem prova**, e é ela que decide o corte de 4h: uma
  inserção às 23:50 com competência às 20:00 dá 3h50 ou 4h10 conforme
  o minuto, e a data bate nos dois casos. Só dá para provar depois de
  aplicar o `transmissao.sql` e receber uma planilha nova que contenha
  OS cuja hora a gente capturou. É o teste a fazer na próxima.

- **A hora da Data Inserção NUNCA se perdeu — está no `pendente_os.dados`.**
  Isto corrige o que estava escrito aqui antes. O export do GEOCALL
  sempre mandou `'Data Inserção' = '27/08/2025 11:44'`; quem a joga fora
  é a `os_entrada_do_jsonb`, com um `substring(... for 10)` para uma
  coluna DATE — e a prova estava no comentário do próprio
  `sql/os_entrada.sql`. O `sql/transmissao.sql` passa a guardá-la. Só
  vale do dia em que rodar em diante, mais as OS abertas naquele
  momento: o `pendente_os` guarda a carteira de agora, não o histórico.
  *(16/10/2026)*

- **Vazamento resolvido com TROCA DE RAMAL some do ISAP da Sabesp.** 45 de
  45 casos conferidos em outubro; nenhum dos 45 imóveis tem OS de TROCAR
  RAMAL DE ÁGUA (2840). A regra fica na tabela `isap_excecao`, ligável e
  desligável por UPDATE, porque o Bryan foi questionar a Sabesp e a
  resposta pode mudar isso. *(13/10/2026 — aguardando retorno)*

- **O espelho marca, não apaga.** A aba mostra o índice como a Sabesp conta
  (é o que vai ser cobrado) e, ao lado, o que essa regra esconde: nos 45
  casos, 144 dias de espera de cliente que não entram no índice.

- **A aba IDG é só do Bryan** (`perfis.pode_idg`), e a trava está no banco,
  na view `v_idg_seguro` — esconder a aba na tela não protegeria uma view
  que a chave do navegador alcança. *(Bryan, 13/10/2026)*

- **A Sabesp CONTA os não executados no ISAP.** Parece óbvio que serviços
  "matados" sem execução (TRATA-SE DE OUTRO SERVIÇO, DUPLICIDADE, IMÓVEL
  FECHADO) ficassem fora do índice. Não ficam: 660 das nossas 732 linhas de
  não executado estão na planilha deles — 90,2%, a mesma taxa dos
  executados. Tirá-las do espelho daria IDG 91,00 em vez de 88,59: um
  número falso e bonito. Não fazer. *(conferido 01-07/10/2026)*

- **Validar o IDG por frente, nunca pela média.** A média esconde frentes
  errando em direções opostas: em 01-07/10 o IDG batia em 0,10 pp enquanto
  água estava −0,68 e esgoto +1,02.

- **Restam 103 OS que não existem na planilha da Sabesp** (01-07/10, de
  1.963). Não é atraso deles (taxa plana nos sete dias), nem uma equipe
  (espalhadas por mais de vinte), nem um serviço. Tirando elas e a troca de
  ramal, toda frente fecha dentro de 0,3 pp. É o item a levar à Sabesp.
  Detalhe em `scratchpad/isap/sobram_01a07out.csv`.

## Saídas da carteira

- **A conta passou a FECHAR, pela `v_carteira_movimento`** (16/10,
  depois que o Bryan pediu o número certo). Entrada e saída passam a
  ser medidas comparando cada foto com a anterior, par a par — a
  mesma fonte do saldo —, e a identidade `carteira(ontem) − saíram +
  entraram = carteira(hoje)` vale **por construção**. Conferida em 15
  transições de 26/09 a 15/10: fecha em todas. As saídas vêm partidas
  em executado / não executado / **outro motivo** (saiu sem baixa:
  cancelamento, mudança de status — 26 em 01/10).

  O que ficou de fora de propósito: os serviços que nascem e morrem
  entre duas fotos (126 em 01/10, 40% das baixas). São produção, não
  movimento de carteira. Merecem número próprio, noutro lugar da tela.

  Só a aba Produção usa isso; a Pendente continua com a série de
  entradas antiga, que responde outra pergunta ("quantos foram
  solicitados", não "quantos entraram na carteira").

- **Antes disso, a conta NÃO fechava, e não era defeito:
  as três linhas medem universos diferentes.** Medido em 01/10/2026
  (Bryan perguntou por quê, e estava certo em estranhar):

  | | |
  |---|---|
  | barra de saídas | 319 |
  | …que estavam na carteira do dia anterior e saíram | **190** |
  | …que NUNCA estiveram em foto nenhuma | **126** |
  | …que estavam e continuaram (reabriram) | 3 |
  | saíram da carteira de verdade | 220 |
  | …destes, por cancelamento ou mudança de status, fora da barra | **30** |

  A barra conta **tudo que foi encerrado no dia**, inclusive o serviço
  que nasceu e morreu entre duas fotos — 40% dela, em 01/10. A
  carteira só conhece quem apareceu numa foto. E 30 serviços saíram
  sem passar pela barra.

- **A foto do dia D já reflete as baixas de D.** Os serviços
  executados em 01/10 aparecem nas fotos até 30/09 e somem na de
  01/10. Então nem a identidade deslocada um dia fecha — testada de
  30/09 a 08/10, erra de −80 a +98.

- **A coluna "Saíram" é MEDIDA, não deduzida.** A antiga saía da
  identidade do estoque (saíram = entraram − variação do saldo), não
  sabia separar executado de não executado e deixava o primeiro dia da
  série sem valor. A nova vem da `v_execucao_serie`, serviço a serviço.

- **A `v_execucao_serie` sai de cima da `v_execucao_final`, e isso é o
  ponto.** A primeira versão reimplementava a regra da última baixa com
  um `DISTINCT ON` próprio. Funcionava — e estava errada de princípio:
  essa regra já existe, já foi conferida contra a planilha da Sabesp
  (1.796 de 1.796 pares) e mora na `v_execucao_final`. Herda de lá o
  `status_os='Fechada'`, o `cod_tss`, a `data_execucao` e a exclusão
  dos códigos.

- **Só entra na barra o que MATA a OS.** Três códigos não matam, e
  ficam de fora: `FJL` (FIM DO DIA), `901200` (CONTINUA — SERVIÇO NÃO
  CONCLUÍDO) e `902900` (IMÓVEL FECHADO, REPROGRAMAR ORDEM). São 903
  linhas de 5.445 em 01 a 15/10/2026. A equipe passou e volta amanhã:
  a OS continua viva, não saiu da carteira. Com eles fora: **3.158
  executados, 1.375 não — 30,3%**. *(Bryan, 16/10/2026)*

- **O gráfico vive na aba Produção**, que é restrita, e a view é
  `GRANT` só para `authenticated`. Por isso a série é buscada dentro
  da própria aba, com o token da sessão, e não lá em cima com a chave
  anônima do bundle. *(Bryan, 16/10/2026 — "só eu e o gerente poderemos
  ver por hora")*

- **O que foi executado sem nunca passar pela carteira tem número
  próprio agora** (`v_producao_fora_carteira`, cartão "Fora da
  carteira" na Produção). É o grupo que explicava a diferença entre o
  painel de baixo e o gráfico: em 16/11/2026, 332 execuções contra 244
  saídas, e 86 desses 332 nunca estiveram em foto nenhuma. Ficava sem
  aparecer em lugar algum desde outubro.

  **A definição é "nunca esteve em foto NENHUMA", não "não estava na
  foto de ontem".** As duas dão números diferentes — 86 contra 88 em
  16/11 — e a diferença são serviços que apareceram em fotos antigas,
  sumiram e voltaram. Esses já passaram pela carteira.

  **Dia sem foto fica FORA da conta, e vira aviso na tela.** Sem essa
  trava a conta mente: se o robô não tirou o retrato, nenhum serviço
  do dia está em foto e TODOS parecem fora da carteira. Em 18/11 isso
  dava 71,6% das execuções contra os ~26% de um dia normal — número
  falso, justamente num dia em que o robô estava com problema.
  *(Bryan, 19/11/2026 — pediu com opção de desfazer, por não confiar
  ainda na conta)*

  **E ela NÃO FUNCIONOU de 19/11 a 07/12/2026 — isto corrige o que
  estava escrito aqui.** A view calculava o `dia_tem_foto`, o app
  filtrava por ele, e a consulta do app **nunca pediu a coluna**:
  `select=dia,atc,equipe,familia,numero_os,tss,tse`. O campo chegava
  `undefined`, e `undefined !== false` é verdadeiro — o filtro não
  removeu uma linha sequer, e o aviso nunca apareceu, nem em 17 e
  18/11. Quem descobriu foi o Bryan, olhando a tela depois de a carga
  do histórico entrar: outubro/2025 marcou **11.325 de 11.325**, 100%.

  **Até ali nada denunciava, porque todo dia do período tinha foto** e
  o filtro não tinha o que tirar. Trava que nunca precisou agir é
  trava que ninguém sabe se existe: conferir o SQL não prova o que a
  tela faz, e eu tinha acabado de dizer que estava "resolvida de
  origem" lendo justamente o comentário do SQL.

  **E pedir a coluna sozinho trocaria a mentira de lado:**
  outubro/2025 passaria a mostrar "Fora da carteira 0", que afirma o
  contrário — que todas passaram pela carteira. Por isso existe o
  `semBase`: havendo execução no período e nenhum dia dele com foto, o
  cartão não é desenhado, e no lugar vai a frase de que não há base
  para a comparação. Lista vazia continua sendo zero de verdade, e
  esse o cartão mostra. O aviso passou a dizer o FATO (não existe
  foto) e não a causa, porque pode ser robô parado ou período
  anterior às fotos, e a tela não tem como saber qual.
  *(07/12/2026)*

- **Hoje sem foto, de manhã, não é aviso — é horário.** A foto sai
  das 17h em diante, então todo dia de manhã "hoje" não tem foto, e o
  aviso âmbar o listava junto com os buracos de verdade, dizendo "o
  robô não rodou". Em 09/12/2026, com os três robôs recém-rodados e
  certos, a tela acusou 08/12 (buraco real: a senha da conta da Sabesp
  caiu às 15:54 e nenhuma rodada das 17h terminou) e 09/12 (nada
  errado) na mesma frase, e o Bryan leu como "continua quebrado".
  Até as 19h, hoje vira uma linha neutra; depois das 19h sem foto,
  volta a ser aviso. **O defeito apareceu só dois dias depois de o
  aviso passar a funcionar** (07/12) — trava que nunca agiu também
  nunca foi vista errando. *(Bryan, 09/12/2026)*

- **A foto da carteira é salva em TODA rodada das 17h em diante, e a
  última do dia é a que fica** (`index.js`, passo 14: `hora >= 17`,
  regravando por cima). Na prática o retrato do dia é o da rodada das
  23:50. *(Conferido no log de 19/11/2026: salvou às 17:54, 18:54 e
  19:54. Antes estava escrito aqui que só o primeiro ciclo salvava —
  estava errado.)*

  A consequência é que um dia só some se **nenhuma** rodada terminar
  entre as 17h e a meia-noite — não se faltar a primeira. Foi o que
  houve em 17 e 18/11/2026, quando o robô falhou o dia inteiro. A
  `v_dias_sem_foto` lista os buracos — eram 7 desde agosto.

- **A foto de 08/12/2026 é a carteira das 08:05 do dia 9, e foi
  decisão do Bryan.** *(09/12/2026: "nesse caso considerar o primeiro
  que tiramos hoje".)* Eu tinha proposto buscar o último export da
  tarde do dia 8; a ideia dele é melhor, e não só mais simples: de
  madrugada quase nada entra e quase nada é baixado, enquanto das
  15:54 à meia-noite a equipe ainda está na rua. O que essa foto
  erra: traz a mais o que chegou de madrugada e não traz o que foi
  baixado de madrugada. O prazo é contado contra as **23:50 do dia
  8**, a hora da última rodada de um dia normal — contado às 08:05 do
  dia seguinte, viraria vermelho quem à meia-noite ainda estava dentro.
  É a palavra `manha` do `nuvem/foto_resgate.sh`, e só vale para o dia
  imediatamente seguinte, antes do meio-dia.

- **Dia sem foto tem RESGATE** (`nuvem/foto_resgate.sh`), de dois
  jeitos: a manhã seguinte (acima) ou o último export do próprio
  dia. O GEOCALL guarda na aba Relatório os
  exports que o robô pediu, com data e hora no nome
  (`40043-121982-08_12_2026_15_52_GERAL`); o último do dia é a
  carteira mais tardia que existe. O `nuvem/foto_resgate.sh DD/MM/AAAA`
  manda o robô do pendente buscá-lo e MOSTRAR a foto que sairia, ao
  lado das fotos vizinhas; com a palavra `gravar` no fim, grava — pelas
  mesmas duas funções do passo 14, com o prazo do contrato contado
  contra a hora do ARQUIVO.

  **Não é o `importar_historico.js --hora-livre`**, que grava o prazo
  do GEOCALL: um dia tapado por ele fica com régua diferente dos
  vizinhos desde 15/10.

  **A foto resgatada sai um pouco MAIOR**, porque o que foi baixado
  depois daquela hora ainda está aberto nela, e a conta do gráfico da
  Produção nesse dia e no seguinte fica aproximada. É melhor que o
  buraco, e não é igual a um dia normal.

  **E o que eu deixei passar em 09/12/2026:** de manhã o banco AINDA
  guardava a carteira das 15:54 do dia 8, e ela podia ter virado a
  foto antes de qualquer coisa. Mandei rodar o pendente primeiro, e a
  primeira rodada boa a substituiu. **Robô parado de um dia para o
  outro: antes de religar, salvar o que a `pendente_os` ainda tem.**
  *(Bryan, 09/12/2026)*

- **O gráfico da Produção passou a contar PRODUÇÃO, não movimento —
  cada barra datada pelo próprio fato.** `entraram` pela data de
  criação, `executados` e `nao_executados` pela data de execução,
  `sumiram` pelo dia em que o serviço deixou de estar na foto. As
  linhas continuam sendo a foto do fim do dia. A view é a
  `v_producao_dia` (`sql/producao_dia.sql`).

  **O defeito que isto conserta:** o gráfico anterior comparava duas
  fotos, então quem entrava e era executado no mesmo dia não aparecia
  em foto nenhuma e sumia da barra de executados. Em 16/11/2026, com
  VAZAMENTO, a tela mostrava 10 executados num dia de muito mais — e
  o Bryan estranhou com razão. **A observação dele é a regra:** esse
  serviço aparece sim na execução das equipes, então contá-lo pela
  data de execução já o traz de volta; e o que não é executado
  continua na carteira, logo aparece na foto.

  **O que a regra dele não cobre, e por isso a barra `sumiram`:** o
  serviço que sai da carteira sem baixa NENHUMA — nem executado, nem
  improdutiva. Cancelamento, mudança de status, troca de família. Em
  01/10 eram 30 num dia. Sem ela a carteira encolhe sozinha e a conta
  do tooltip não fecha. **Ela é a única barra sem data própria, e por
  isso é a única clicável:** o clique abre a lista das OS
  (`v_producao_sumiram`), para dar para conferir uma a uma no GEOCALL.
  Número que ninguém consegue checar não merece estar num gráfico — e
  se a maioria tiver baixa lá e não aqui, o buraco é do
  `robo-execucoes`, não do desenho.

  Conferido num Postgres local com um caso montado: serviço criado e
  executado no mesmo dia entra nas duas barras, e a identidade
  `carteira(ontem) + entraram − executados − nao_executados − sumiram
  = carteira(hoje)` fecha com sobra zero nas três transições.

  **O desfazer está no site, não no banco:** existindo a view, ela
  manda; derrubando as duas views, a aba volta sozinha ao desenho
  antigo (`v_carteira_movimento`), sem reverter o site.
  *(Bryan, 19/11/2026)*

- **O `v_desfecho_dia` parou em 01/10/2026.** É ele que classifica o
  não executado em Improdutiva / Cancelada / Erro de base / Nada
  consta. Enquanto a `os_desfecho` não voltar a ser alimentada, a barra
  fica em duas cores; quatro exigiria reviver esse caminho.

## Produção — o botão que demorava

- **O BOTÃO "RELATÓRIO DO PERÍODO" NÃO ESPERA MAIS AS SÉRIES DO
  GRÁFICO.** *(Bryan, 10/12/2026: "demora demais para aparecer,
  talvez seja problema igual ou parecido com o que você arrumou da
  aba convias e cadastro".)* É parente, mas a causa do botão estava
  no SITE: a pergunta "a view do relatório existe?" é uma linha e
  estava no FIM de uma fila de quatro leituras — `v_execucao_serie`,
  `v_carteira_movimento`, `v_producao_dia`, `v_carteira_foto` —, cada
  uma esperando a anterior. O botão só aparecia depois da última
  página da última série. Agora a pergunta sai sozinha, na frente.

  **O parentesco com a CONVIAS é a carga de 07/12:** as séries de
  execução passaram a começar em agosto/2025, e o PostgREST entrega
  mil linhas por pedido **refazendo a view inteira a cada pedido**.
  Série de 17 mil linhas são 18 execuções da mesma view pesada. A fila
  que levava alguns segundos passou a levar dezenas.

- **O GRÁFICO SÓ LÊ A SÉRIE QUE VAI USAR.** Ele desenha com UMA das
  três: a `v_producao_dia` manda; o movimento e a série de execuções
  são reserva para o banco que não tem a de cima (o desfazer de
  19/11). As três eram lidas sempre, e duas iam para o lixo. Agora a
  reserva só é lida se a de cima não vier — **o desfazer continua
  valendo**, testado derrubando uma e depois as duas.

- **E PEDE SÓ DO PRIMEIRO DIA COM FOTO EM DIANTE** (`pisoDaSerie`).
  As barras são penduradas nos dias da série de saldo (a foto; sem
  ela, o histórico): dia que não está no saldo não vira coluna. Tudo
  o que vinha de agosto/2025 até a primeira foto era baixado e nunca
  desenhado. Sem saldo nenhum o piso é vazio e a série vem inteira.

- **O que foi medido, e onde.** Num navegador, com views de mentira
  que paginam e demoram: o botão foi de **44 s para 0,3 s**, e os
  pedidos da aba de **45 para 9**. Os 44 s são do meu cenário, não do
  banco — o que o teste prova é a ORDEM (o botão era o 45º pedido) e
  a proporção. **O desenho do gráfico saiu idêntico, peça por peça**,
  nos 15 dias e na série inteira; e a comparação foi sabotada (piso
  30 dias tarde demais) para provar que acusa — acusou.

  **A armadilha dessa comparação:** a primeira versão dizia
  "diferente" com o desenho igual. As barras são as mesmas, mas a
  ORDEM delas no DOM depende de qual série chegou primeiro. Retrato
  de gráfico se compara ORDENADO.

- **O QUE EU NÃO MEDI: o banco de verdade.** Quantas linhas cada
  série tem hoje, quanto leva uma execução de cada view fria, e se o
  corte por data alivia só os pedidos ou também cada pedido. É o
  `sql/diag_producao.sql` — só mede, no molde do `diag_convias.sql`.
  Se a `v_producao_dia` cortada ainda passar de uns segundos por
  página, o conserto seguinte é no banco, e a forma já existe no
  projeto: UMA função que devolve a série inteira num jsonb (uma
  execução em vez de N páginas), como a `historico_do_ponto`.
  **Não escrever esse conserto antes de ler a medida** — nem a view
  viva, que o diagnóstico também devolve.

- **O GRÁFICO DIZ QUANDO ESTÁ NA CONTAGEM ANTIGA, E POR QUÊ.**
  *(Bryan, 11/12/2026: no relatório do período, VAZAMENTO DE ÁGUA em
  10/12 dava 17 executados + 22 não = 39; no gráfico, 15 + 21 = 36.)*
  Os dois saem da mesma `v_execucao_final`, então não podiam
  divergir — e o que entregou foi a dica do gráfico: ela mostrava
  **"Outro motivo"**, que só existe no desenho ANTIGO
  (`v_carteira_movimento`). O novo tem "Sumiram". A `v_producao_dia`
  não tinha vindo, a aba caiu na reserva e **não disse nada**: a
  reserva conta só o que saiu entre duas fotos, e quem entra e é
  baixado no mesmo dia fica de fora — o defeito de 16/11 de volta,
  calado. É a terceira vez do "plano B mudo" (fotos em 26/11, o
  desfazer do robô em 09/12).

  **O desfazer de 19/11 era a armadilha:** "derrubando a view a aba
  volta sozinha ao desenho antigo" foi escrito para view AUSENTE, e o
  código tratava qualquer falha igual — demora, sessão vencida,
  conexão. Agora a leitura devolve o motivo (`motivoDaSerie`) e o
  gráfico mostra uma faixa em cima: âmbar com "Tentar de novo" para
  falha, neutra para view ausente. Série que falha na segunda página
  continua sendo descartada inteira (meia série desenhada seria pior).
  Conferido num navegador, cinco cenários
  (`scripts/teste_visual/teste_serie_falha.js`).

  **Para saber qual desenho está na tela sem ler código: "Sumiram" na
  legenda é o novo; "Outro motivo" é o antigo.**

  **A CAUSA ESTÁ MEDIDA** (`sql/diag_producao.sql`, rodado por ele em
  11/12/2026, 22:47): a `v_producao_dia` passa CINCO vezes pela
  `execucao` (180 mil linhas cada) e duas pelas fotos, 1,1 milhão de
  blocos lidos por pedido. A view inteira levou 6,8 s na primeira
  leitura; uma página de mil, 2,7 s; e **a página com o corte por
  data, 8,7 s — acima do limite de 8 s.** E eram sete em fila.

  **O corte por data (`pisoDaSerie`, 10/12) foi meu, e piorou cada
  pedido em vez de aliviar.** Com o filtro `dia >= X` o Postgres o
  empurra para dentro da view e escolhe outro caminho. Eu tinha
  testado só com views de mentira no navegador, e escrito aqui mesmo
  "o banco de verdade eu não medi". **Ressalva de método:** os 8,7 s
  saíram de `EXPLAIN ANALYZE`, que pesa mais que a consulta comum, e
  os 2,7 s de uma contagem simples — o tamanho exato da piora eu não
  sei; que a série não chegava, a tela dele provou.

- **A SÉRIE DO GRÁFICO VEM NUM PEDIDO SÓ, pela
  `producao_dia_serie(desde)`, e a `v_producao_dia` calcula cada
  pedaço UMA vez** (`sql/producao_dia_leve.sql` — é o arquivo VIVO
  dessa view agora; o `sql/producao_dia.sql` fica como registro do
  porquê das regras e ainda é quem cria a `v_producao_sumiram`).

  **A view:** cada fonte virou um `WITH ... AS MATERIALIZED` — a série
  de execuções e a lista dos que sumiram eram lidas duas vezes cada.
  Três passadas pela `execucao` em vez de cinco, uma pelas fotos em
  vez de duas. **Nenhuma regra foi copiada:** ela continua lendo as
  mesmas cinco views. O `cob` (dia tem baixa?) continua lendo a
  `v_execucao_final`, e NÃO a série: a série descarta baixa de
  família ou ATC vazios, e um dia só com essas ficaria sem barra.
  `CREATE OR REPLACE ... WITH (security_invoker = on)`, colunas
  idênticas.

  **A função:** só lê a view (`OFFSET 0` é a cerca que impede o
  filtro de data de entrar nela), devolve um jsonb, roda como quem
  chama, é GET. É criada DENTRO do bloco `DO`: falhando a
  conferência, ela some junto.

  **A conferência é por dado e mora no arquivo:** guarda as linhas de
  antes, troca, compara linha a linha, confere que a função devolve o
  que a view tem e que a conta logada recebe o mesmo que o dono. No
  teste local, **onze sabotagens**, todas recusadas sem mudar nada. E
  a lição de 09/12 se repetiu: tirar o `sumiu` das chaves passou como
  "idêntica" na primeira vez, porque no dado de teste nenhuma chave
  existia SÓ ali. Só com o caso montado ela acusou. **"Passou" só
  vale se o teste tinha como falhar.**

  **No site:** função primeiro; sem ela (404 / `PGRST202`), páginas
  **sem o corte por data**; outra falha da função NÃO cai nas páginas
  (se um pedido não passou, sete piores não passam) e vira a faixa
  com o motivo. O desenho sai idêntico peça por peça nos dois
  caminhos.

  **O QUE EU NÃO SEI: quanto isso leva no banco dele.** No meu
  Postgres a view foi de ~180 ms para ~100; a proporção deve valer, o
  número não. A linha 3 do resultado do arquivo diz. **Se um pedido
  só ainda ficar perto dos 8 s**, o passo seguinte é a
  `v_execucao_final` ser calculada uma vez para as três leituras — e
  isso exige trazer para dentro da view o miolo da `v_execucao_serie`
  e da `v_producao_sumiram`, que é copiar regra; só com a medida na
  mão. E os 3 de diferença de 10/12 continuam não listados um a um.

- **A SÉRIE DO GRÁFICO SAI PRONTA, FEITA PELO ROBÔ** (`sql/producao_pronta.sql`,
  21/12/2026). *(Bryan: o gerente viu VAZAMENTO de 20/12 com 24
  entradas na Pendente e 21 na Produção; no print, o gráfico estava na
  contagem antiga.)* O `producao_dia_leve.sql` tinha sido rodado em
  12/12 (6,5 s) e de novo em 21/12 — e a função, no banco dele, levou
  **12,1 s na primeira vez e 9,0 s na segunda**: a conta cresce com a
  `execucao` e passou do limite de 8 s. Deixar a conta leve não
  bastava, porque ela era refeita a cada abertura da aba.

  **O molde é o das Reincidências:** a `producao_dia_refazer()` (só a
  chave de serviço, 120 s de limite próprio) copia a `v_producao_dia`
  para a `producao_dia_pronta`; a `producao_dia_serie()` — a MESMA que
  o site já chamava, mesma resposta — lê a tabela, e com a tabela
  vazia lê a view como antes. **O site não mudou.** Quem refaz: o
  `robo-geocall` em TODA rodada (passo 15: entradas e fotos) e o
  `robo-execucoes` às 00:30 (`comum/producao.js`). Falhando, a rodada
  sai com código 1; função ausente é só uma linha no log.

  **O 24 x 21 não era defeito de conta, era a contagem antiga:** 24 é
  quantos foram PEDIDOS (data de inserção) e chega primeiro; 21 é
  quantos APARECERAM na carteira entre a foto de 19/12 e a de 20/12, e
  chega depois, por cima. Quem entra e é baixado no mesmo dia nunca
  chega a uma foto.

  **A conferência mora no arquivo e o arquivo é uma transação só:**
  tabela igual à view linha a linha nos dois sentidos, a função como a
  conta logada igual à view do piso em diante, e — a que pegou um
  buraco — **a conta logada tem de ENXERGAR a tabela inteira.** Sem
  essa, uma regra de leitura errada passava calada: a função achava a
  tabela "vazia", caía na view e devolvia o certo, devagar, como antes
  (foi a sabotagem 3, e ela passou na primeira versão). Quatro
  sabotagens no teste local, todas recusadas sem deixar nada; e o
  refazer recusa trocar uma tabela cheia por uma vazia.

  **O que eu não vi: o banco dele** — quanto o refazer leva lá (deve
  ser perto dos 12 s da view, dentro dos 120) e a primeira rodada dos
  robôs com o passo 15.

## IDG — a aba que estava lerda

- **A ABA LÊ O PERÍODO NUM PEDIDO SÓ, pela `idg_periodo(início, fim)`**
  (`sql/idg_periodo.sql`). *(Bryan, 10/12/2026: "a aba do IDG também
  está lerda".)* É o mesmo mal da Produção: o site pedia a
  `v_idg_seguro` de mil em mil, e cada pedido refaz a view inteira em
  cima da `execucao`. A função NÃO mexe na view nem na conta: lê a
  `v_idg_seguro` que estiver no banco (`to_jsonb` da linha, então
  serve com ou sem o `no_espelho`) e roda como quem chama — a trava
  do `pode_idg` continua na view. É chamada por GET, para ganhar a
  segunda chance do `fetch` quando o banco demora.

- **O desfazer está no site:** sem a função (404 / `PGRST202`) ele lê
  paginado, como sempre. **E falha deixou de ser engolida:** o laço
  antigo tentava de novo com outras colunas a cada tropeço, e um
  soluço do banco virava a aba relida até quatro vezes, calada.

- **Medido num navegador, com views de mentira de 700 ms:** um pedido
  em vez de cinco, 0,8 s em vez de 4,3 s, e a aba mostrando a mesma
  coisa nos dois caminhos. **O banco de verdade eu não medi** — a
  conferência do fim do arquivo (`diag_idg`) mede o antes e o depois
  como a conta de quem vê o IDG, e devolve a view viva. Um pedido só
  ainda custa UMA passada pela `execucao`; se frio ele passar dos
  8 s, o conserto seguinte é na view, e começa por ler essa medida.

## IDG — a previsão do fechamento

- **A ABA IDG TEM UM CARTÃO "PREVISÃO DO FECHAMENTO" DO MÊS**
  (28/12/2026; ideia minha que ele mandou aplicar). Junta o que já foi
  executado no mês com o que está aberto na carteira AGORA. A conta
  mora no `src/idgPrevisao.js` (roda sozinha:
  `node scripts/teste_idg_previsao.mjs`).

  **É FEITA POR FRENTE E SÓ DEPOIS TIRADA A MÉDIA**, como o IDG. De
  cada frente entram: a **dívida** (abertos que já estouraram — fora
  no dia em que forem baixados), os que **dá para salvar** (no prazo,
  vencem até o fim do mês) e os de **depois** (vencem no mês seguinte:
  não entram em cenário nenhum). Quatro números:
  - **Hoje** — o índice do que já foi executado;
  - **Se perder todos** — D / (D+F+dívida+salváveis);
  - **Se salvar todos** — (D+salváveis) / (o mesmo);
  - **No ritmo do mês** — os salváveis saem no prazo na proporção do
    mês até aqui. Frente que ainda não fechou nada usa o acerto somado
    das outras.

  **OS TRÊS CENÁRIOS CONTAM A DÍVIDA INTEIRA COMO BAIXADA NESTE MÊS.**
  É o lado conservador e é escolha minha: dívida que ficar para o mês
  seguinte melhora este e piora o próximo.

  **"FALTAM PARA A META"** é por frente: quantos serviços no prazo
  faltam, sem nenhum fora novo e com a dívida baixada —
  `(D+n)/(D+F+dívida+n) >= meta`. Quando passa do que a carteira tem
  no prazo, a tela diz ("a carteira tem N"): depende de serviço novo.
  **A META É UM CAMPO DA TELA, guardado no navegador (`idg-meta`), e
  nasce em 85 — número meu; eu não sei a meta do contrato.**

  **A lista "os que ainda dá para salvar"** vem do que vence primeiro,
  com quanto cada um vale no IDG (1 / denominador da frente, dividido
  pelas frentes que têm serviço). Serviço de frente pequena pesa mais.

  **Só aparece em "Este mês" com o dia inteiro.** Em outro período a
  conta misturaria execução de um mês com a carteira de hoje; a tela
  diz isso numa linha.

  **O que ela NÃO sabe, e a tela escreve:** o que ainda vai entrar até
  o fim do mês (supõe o mesmo ritmo, o que não mexe no percentual) e
  os expurgos, que só aparecem depois da baixa. Serviço fora da régua
  do contrato não entra. **A "dívida" deste cartão e a do cartão
  antigo ("na dívida da carteira") podem diferir por um serviço no
  minuto exato em que ele vira**: a antiga corta por unidade inteira,
  esta pela fronteira da tela.

  **O que eu vi e o que não vi.** Vi: a conta (29 verificações) e o
  cartão num navegador (`teste_idg_previsao.js`; sabotado tirando a
  dívida do denominador, acusou 9 na conta). **Não vi: o mês de verdade.** Se
  "no ritmo" acerta o fechamento, só comparando com o número da Sabesp
  quando o mês fechar — vale anotar o que a tela dizia no dia 28.

## Visual novo (o de todo mundo desde 10/12/2026)

- **É O PADRÃO PARA TODOS.** *(Bryan, 10/12/2026: "pode aplicar para
  todos".)* Nasceu de manhã só para a conta dele, pela coluna
  `perfis.visual_novo`, e virou o de todos à tarde. **A coluna não
  decide mais nada** — quem decide é o `visualDaqui()` do
  `src/App.jsx`. O visual de sempre continua inteiro no código, e dá
  para voltar a ele num navegador abrindo o site com
  `?visual=antigo` (o `?visual=novo` desfaz; fica guardado em
  `pt-visual`). Para voltar o site inteiro é uma linha, o `true` do
  fim daquela função.

- **AS LETRAS SÃO AS DO SISTEMA (Segoe UI no Windows), e foi pedido
  dele.** *("as fontes têm que ser mais nítidas, algumas vezes um 3
  parece um 5... muitas pessoas que usam são bem limitadas".)* A
  primeira versão usava Inter e Space Grotesk, baixadas da internet;
  letra baixada sai mais mole em monitor comum, e a do sistema é a
  que o Windows desenha mais nítida em tamanho pequeno. Os cinzas do
  texto pequeno também ficaram mais claros. **Não trocar por fonte
  "mais bonita" sem ele ver na tela dele** — eu não tenho como ver o
  Segoe UI daqui (a máquina de teste é Linux e cai na reserva).
  **Quem lê este site não pode ter de adivinhar número.**


- **AS CORES DO SITE SÃO VARIÁVEIS DO CSS, e o visual é trocado num
  lugar só.** *(Bryan, 10/12/2026: "vamos aplicar, para eu ver isso
  online, dá para colocar para só o meu usuário?")* O `C` do
  `src/App.jsx` continua sendo usado em mais de mil lugares, mas cada
  cor é `var(--c-...)`. A folha `CSS_VISUAL`, no mesmo arquivo, tem
  três blocos: o visual de sempre (`:root`), o novo escuro
  (`[data-visual="novo"]`) e o novo claro (`[data-tema="claro"]`).
  Fontes (`FONTE_UI`, `FONTE_NUM`) e o raio dos cantos (`RAIO`)
  seguem o mesmo caminho.

- **O VISUAL DE SEMPRE NÃO MUDOU UM PIXEL, e isso foi medido:** seis
  telas (Pendente, Carteira, Mapa, Produção, IDG, Cadastro)
  fotografadas antes e depois; cinco saíram idênticas byte a byte e a
  sexta só difere no relógio do "há N min". **Mexendo no `C`, no
  `A()` ou na `CSS_VISUAL`, refazer essa comparação** (`scripts/teste_visual/retrato.js`, contra o `npx vite preview --port 4173`).

- **Cor com transparência colada no fim é pelo `A(cor, "55")`,
  NUNCA `${C.red}55`.** "var(--c-red)55" não é cor, e o navegador
  joga a regra fora calado — sem erro, a borda só some. No visual de
  sempre o `A` devolve exatamente o hex de antes (`#ef444455`), e não
  `color-mix`, que navegador velho (a TV) pode não conhecer. **No
  visual novo ele usa `color-mix`** — numa TV antiga alguns brilhos e
  bordas coloridas podem não aparecer; é enfeite, não dado. Cor que
  não é do `C` (as das etiquetas são hex fixo) passa pelo `A` sem
  mudar.

- **A escolha do visual é feita NO CORPO do `App`, não num efeito.**
  O `A()` lê a escolha na hora de desenhar; num efeito, a primeira
  tela sairia com os brilhos na cor antiga.

- **A coluna `perfis.visual_novo`** (`sql/visual_novo.sql`) foi o
  ensaio de um dia e ficou sem função; o site ainda a pede no perfil
  e ignora. O nome não começa com `pode_` de propósito: a
  `conta_liberada()` conta toda coluna `pode_...` como permissão. O
  tema (claro/escuro) fica no navegador (`pt-tema`).

- **O QUE ENTROU É A PRIMEIRA CAMADA, não o protótipo inteiro:**
  cores, letras, cantos, o menu na lateral (a mesma `abasVisiveis` da
  fileira do topo) e o botão de tema. **O miolo de cada aba continua
  com a estrutura de sempre.** O desenho de referência é o protótipo
  no canvas (resumo num cartão só, unidades no topo, busca única,
  tabelas que ordenam em todas as abas) — entra aba por aba, e sempre
  atrás do `visualNovo`.

- **O botão de tema fica NA LINHA DO TÍTULO, encostado na borda
  direita dos painéis, e as unidades ficam ACIMA do menu.** O botão
  mudou de lugar três vezes no mesmo dia (rodapé da lateral → canto
  da janela → linha do título); a última palavra dele foi "na mesma
  linha do painel, no limite da direita". *(Bryan, 10/12/2026: "a
  parte do tema deve ficar lá no canto direito superior" e
  "as unidades devem ficar acima das abas... diminuir para tentar
  caber todo o menu sem ter que scrollar".)* Por isso a lateral do
  visual novo é apertada de propósito: unidade e Notas numa linha só,
  Admin e Sair lado a lado, sem a frase embaixo das buscas. Medido
  num navegador: a lateral inteira tem ~800 px sem etiquetas — cabe
  numa tela de 1080 mesmo com a lista de etiquetas; num notebook de
  768 ainda rola. **Coisa nova na lateral tem de caber nessa conta.**

- **O que eu sei que está feio no tema CLARO:** umas 80 cores estão
  escritas direto no código, fora do `C` (roxos, o rosa do botão
  Ouvidoria, tons de azul em `rgba`). No escuro passam; no claro
  algumas ficam apagadas. Ao acertar uma, levá-la para o `C`.

## Prazo da carteira

- **A carteira é medida pelo prazo do CONTRATO, não pelo do GEOCALL.**
  *(Desde 21/12/2026 FRESAR/RECAPEAR, SINALIZAÇÃO, HIDRÔMETRO VAZANDO e
  VÁLVULA DE REDE estão na régua — `sql/isap_regua_nov2026.sql` —, então
  a lista de "fora da régua" abaixo é a de 15/10.)*
  Quem está na régua do ISAP é medido por ela, a partir da Data de
  Competência; quem não está (FRESAR/RECAPEAR, HIDRÔMETRO VAZANDO,
  SINALIZAÇÃO VIÁRIA, VÁLVULA DE REDE) fica com o prazo do GEOCALL,
  porque prazo do GEOCALL é melhor que prazo nenhum. Em 15/10/2026 a
  régua cobria 786 dos 886 serviços da tela.

- **"Prazo de 7 dias" é até o FIM do 7º dia.** A Sabesp faz
  `tempo = floor(decorrido/unidade)` e conta como DENTRO enquanto
  `tempo <= prazo`. Conferido na planilha deles: dos 107 serviços com
  tempo exatamente igual ao prazo, **107 entraram como dentro**, e
  prazo+1 é sempre fora. Por isso a contagem regressiva da carteira corre
  para `competência + (prazo+1) unidades` — é lá que o veredito vira. O
  `+1` no código não é engano; tirá-lo pinta de vermelho dezenas de
  serviços que a Sabesp ainda conta como dentro do prazo (92, na carteira
  de 15/10).

- **E ela é contagem de relógio, não de unidade truncada.** A truncagem é
  da conta do índice. Fazer `floor` aqui e multiplicar de volta enchia a
  coluna de "0m" e "1h,0m", sem um minuto quebrado — foi assim que o bug
  apareceu na tela. *(15/10/2026)*

- **A troca é feita reescrevendo o `Tempo Residual` da linha**, no app
  (`aplicarPrazoIsap`) e no robô (`comPrazoIsap`). Esse campo é lido pela
  tabela, pela cor, pela ordenação, pela contagem por família e pelos
  modais — campo paralelo seria a mesma regra em seis lugares, e regra
  copiada é regra que diverge. O valor do GEOCALL fica em
  `Tempo Residual GEOCALL`, para conferência.

- **No robô isso roda numa CÓPIA, depois de a carteira já ter sido
  gravada.** Reescrever antes do `enviarParaSupabase` congelaria o
  residual no instante da rodada, e o app — que recalcula contra o agora —
  pararia de recalcular, porque a linha já viria marcada.

- **A contagem é refeita a cada minuto, e não só quando a carteira
  chega.** O `aplicarPrazoIsap` roda uma vez, na leitura, e carimba a
  linha (`__regua`); a página fica aberta na TV por horas e o serviço
  que vencia às 14:00 continuava verde até o robô trazer a carteira
  seguinte. O `reaplicarPrazoIsap` refaz a conta contra o agora, só
  nas linhas da régua do ISAP (as do GEOCALL já vêm com o residual
  deles, e esse a gente não sabe recalcular), e só troca a lista
  quando algum serviço cruza o veredito — senão a tabela inteira
  redesenharia a cada minuto por nada. Conferido num navegador: 12 /
  11 / 1 vira 12 / 10 / 2 sozinho, sem recarregar. *(08/12/2026)*

- **O gráfico de prazo tem um degrau em 15/10/2026, e ele é correto.** O
  histórico anterior não pode ser recalculado: o `pendente_diario_os` não
  guarda a Data de Competência, e a `os_entrada` perdeu a hora. Não tentar
  "consertar" o degrau. O salto foi de cerca de +7 serviços fora do prazo.
  *(Bryan, 15/10/2026)*

## Projeção de vencidos

- **O BOTÃO "PROJEÇÃO" DIZ O QUE ESTARÁ VENCIDO NUMA DATA E HORA À
  FRENTE.** *(Bryan, 12/12/2026: "um botão que só eu, walber e yuri
  vemos, que colocamos uma data e hora; essa data e hora compara com
  todos os serviços na carteira atual e diz quais estarão vencidos na
  data e hora escolhidos".)* Fica na barra da Pendente; abre uma
  janela com a data e a hora, quatro números (fora na data · já fora
  agora · vencem até lá · seguem no prazo), as famílias e a lista, do
  que virou primeiro para o que vira por último. Tem planilha.

- **TRÊS CORREÇÕES DELE, uma hora depois de ver — não desfazer.**
  *(Bryan, 12/12/2026: "sempre deve estar selecionada a opção 'Todos
  os que estarão fora', as outras duas opções podem ser excluídas.
  Deve ser possível selecionar a hora e o minuto, não precisa pré
  estabelecer a hora como 07:00. Também deve ser possível selecionar
  mais de uma família".)*

  1. **UMA LISTA SÓ: todos os que estarão fora na data** — os que já
     estão e os que vencem até lá, juntos. Eu tinha feito três abas,
     abrindo em "vencem até lá", por achar que essa era "a resposta";
     o pedido dele sempre foi "quais estarão vencidos". A coluna
     Situação ("já fora" / "vence até lá") é o que separa os dois, na
     tela e na planilha. **Não trazer as abas de volta.**
  2. **DATA E HORA SÃO DOIS CAMPOS, e nenhuma hora vem pré-escolhida.**
     Abre em amanhã NESTA mesma hora e minuto. Os atalhos só somam
     tempo a partir de agora (+12 h, +24 h, +48 h, +7 dias) — os de
     hora fixa ("Amanhã 07:00", "Segunda 07:00", "Hoje 23:59") saíram.
  3. **VÁRIAS FAMÍLIAS DE UMA VEZ.** Cada botão liga e desliga;
     conjunto vazio é todas. **Os quatro números acompanham a
     escolha**, e a janela escreve de quais famílias eles são: número
     de todas em cima de uma lista de duas seria conta que não fecha.

  A planilha leva exatamente a lista da tela, e o botão diz quantas
  linhas ("Planilha (37)").

- **A RÉGUA É A DA CARTEIRA, e a conta mora no `src/projecao.js`**
  (roda sozinha: `node scripts/teste_projecao.mjs`). Serviço na régua
  do contrato vira em `competência + (prazo+1) unidades` — o mesmo
  `+1` do `aplicarPrazoIsap`. **"Vencido" usa a fronteira da tela (o
  residual fica NEGATIVO)**: projetar para agora tem de dar o número
  da capa, senão seriam duas réguas — testado com 4.000 serviços
  sorteados, zero mudando de lado.

  **Serviço FORA da régua (o "G") é APROXIMADO, e a janela diz
  quantos são.** Só existe o residual que o GEOCALL exportou; a
  projeção desconta o tempo corrido desde a hora em que a carteira foi
  gravada. Nunca foi medido se o relógio do GEOCALL corre corrido (é o
  mesmo motivo de o `reaplicarPrazoIsap` não mexer neles). Por isso um
  "G" pode aparecer em "vencem até lá" com hora JÁ PASSADA: a tela
  ainda o mostra verde, com o residual da última carga.

  **O que ela não sabe, e a janela escreve:** supõe que nada será
  executado até lá, e não conhece o que ainda vai entrar. Recebe as
  linhas que a Pendente está mostrando — unidade da lateral, filtro de
  data de entrada, serviços desmarcados fora — e avisa quando há
  filtro. Data que já passou vira aviso, não conta.

- **QUEM VÊ É A CAIXINHA `perfis.pode_projecao`** (`sql/projecao.sql`,
  coluna "Projeção" na aba Admin). **A trava é só da TELA, de
  propósito:** a projeção é conta em cima da carteira e dos prazos,
  que toda conta liberada já lê — não existe dado novo para o banco
  esconder. Não vender isso a ele como segredo.

  O SQL marca, **só na primeira rodada**, quem é admin e as contas do
  Walber e do Yuri — cada uma só se houver EXATAMENTE UMA com esse
  nome; senão não marca e o resultado diz. Rodar de novo não remarca
  quem ele desmarcou.

  **Duas marcas novas na lista `PERMISSOES`:** `opcional` (a coluna
  pode não existir: o Admin lê a lista de novo sem ela e esconde a
  caixinha, em vez de parar com "rode o sql/admin_acesso.sql") e
  `soConta` (não entra no convite: a tabela `convite` e a
  `criar_perfil_novo_usuario` não conhecem a coluna). **Caixinha nova
  que não leve `opcional` derruba o Admin de quem não rodou o SQL
  dela.** O `fetchPerfil` ganhou mais um degrau, pelo motivo de sempre.

  **O que eu não vi: a carteira de verdade.** Conferido num navegador
  com sete serviços de mentira (`scripts/teste_visual/teste_projecao.js`,
  quatro cenários). Quantos "G" aparecem na prática e se a hora deles
  é boa o bastante, só ele usando.

## Alerta do dia — vence hoje e ninguém saiu com ele

- **UMA JANELINHA VERMELHA NO CANTO DIZ QUANTOS SERVIÇOS VENCEM HOJE
  E NÃO SAÍRAM COM EQUIPE** (28/12/2026; ideia minha que ele mandou
  aplicar). Junta o prazo da carteira com o Resumo do Dia (`em_rua` de
  hoje, robô das 08:30). A conta mora no `src/alertaPrazo.js` (roda
  sozinha: `node scripts/teste_alerta_prazo.mjs`); a tela é o
  `AlertaPrazo`, no `Pendente.jsx`. Clicar abre a lista (sem equipe
  primeiro), com planilha.

  **É JANELINHA, NO MOLDE DA DAS VISTORIAS — NÃO VOLTAR À FAIXA.**
  *(Bryan, 28/12/2026, 15:51: "eu quero esse alerta do jeito que são os
  alertas de vistoria no site, no estilo janela de MSN, pode fazer com
  coloração vermelha, uma janela acima ou ao lado da de vistorias".)*
  A primeira versão era uma faixa em cima do painel da Pendente; durou
  duas horas. Fica EM CIMA da das vistorias, no mesmo canto: quem
  empilha as duas é o `data-avisos-canto` do `App.jsx` (camada 900,
  abaixo de todo modal), e por isso **nenhuma das duas janelinhas se
  posiciona sozinha** (`position: relative`) — janelinha nova entra
  nessa pilha. A lista abre por um portal (`createPortal`), fora da
  pilha. Tem o "–" de minimizar (pastilha "⏰ N", guardada em
  `prazo-min-v1`) e pisca três vezes quando o número dos sem equipe
  SOBE. Aparece em toda aba, como a das vistorias (menos na tela das
  vistorias e na vista de uma regional).

  **Escolhas minhas na janelinha, ele ainda não viu:** em cima (e não
  ao lado); **sem som** (o som é do vazamento novo; dois avisos com som
  no mesmo canto ninguém separa); **quando todos os que vencem hoje
  estão com equipe a janelinha NÃO aparece** (a faixa mostrava um "✓"
  verde); e sem o Resumo do Dia ela aparece em âmbar, com quantos
  vencem hoje e o motivo de não saber quem saiu.

  **"VENCE HOJE" = está no prazo agora e vira até as 23:59**, pela
  mesma régua da tela (é o `projetar` da Projeção — não há régua
  nova). O que já venceu não entra: o alerta é do que ainda dá para
  salvar. **Nada vencendo hoje, a janelinha não existe.**

  **"COM EQUIPE" SÃO DUAS FONTES, E BASTA UMA** (a segunda entrou no
  mesmo dia, por correção dele — ver abaixo):
  1. o serviço está no Resumo do Dia. Casa pelo par (OS + serviço);
     quando o resumo veio SEM o serviço, casa só pela OS — na dúvida,
     não acusar;
  2. **a carteira diz que uma equipe o admitiu** (`Status da OS` = "OS
     Admitida"). A carteira é relida de hora em hora; o resumo é das
     08:30 e não sabe do que houve depois.

  Equipe que saiu com OUTRO serviço da mesma OS continua não contando
  (a reposição não é o vazamento), mas a linha DIZ com quem a OS saiu
  e por qual serviço.

  **A PRIMEIRA LISTA DE VERDADE ACUSOU UM SERVIÇO JÁ FEITO.** *(Bryan,
  28/12/2026, 15:30, com três prints: "mostra que não está com ninguém,
  porém ela já foi até admitida por uma equipe".)* OS 26119862301: de
  manhã saiu como VAZAMENTO DE ÁGUA NO PASSEIO com a equipe do Antonio
  Erenildo; às 10:55 a equipe baixou "TRATA-SE DE OUTRO SERVIÇO", abriu
  pelo PDA a etapa CAVALETE VAZANDO na mesma OS e a executou às 11:01
  (REPARO DE CAVALETE). O plano das 08:30 só conhecia o vazamento, o
  par não casou, e eu só olhava o plano. **Serviço que nasce durante o
  dia numa OS que já está na rua é rotina, não exceção** — e é o caso
  em que o resumo das 08:30 nunca vai servir.

  A lista ganhou a coluna **Situação** (o `Status da OS` de cada linha)
  e uma linha miúda embaixo da equipe: "admitida por equipe no GEOCALL
  · já tem baixa: REPARO DE CAVALETE · 28/12 11:01", ou "a OS saiu com
  FULANO por outro serviço (…)". Admitida sem equipe conhecida aparece
  como "equipe não identificada" — a carteira não traz o nome, e eu não
  invento.

  **"DESPACHADA" E "PLANEJADA" NÃO CONTAM SOZINHAS, e é pergunta feita
  a ele.** Não sei se querem dizer "com equipe HOJE" ou "programada
  para algum dia". A situação está escrita na linha para ele ver.
  **Não passar a contá-las sem ele responder.**

  **A `Data Fim Execução` DA CARTEIRA NÃO É PROVA DE EXECUÇÃO.** Medido
  no relatório de verdade de 18/11 (4.919 linhas): 113 serviços
  "Despachada" e 79 "Planejada" têm a data preenchida SEM resultado
  nenhum, e 200 das 626 datas são 23:59 — é data de planejamento. A
  baixa que a lista mostra é o `Causa Resultado`; a data só vai junto
  dele. No mesmo relatório, "OS Admitida" eram 80 linhas, algumas
  admitidas havia meses e nunca fechadas: **admitida quer dizer "uma
  equipe pegou", não "pegou hoje".**

  **SEM O RESUMO DO DIA, A FAIXA NÃO ACUSA NINGUÉM.** Com o `em_rua`
  vazio todo serviço pareceria "sem equipe" — o engano do "fora da
  carteira" em dia sem foto (07/12). Antes das 9h diz que o resumo
  chega às 08:30; depois das 9h, que o resumo não chegou; se a leitura
  falhou, que não conseguiu ler. Nos três casos mostra só quantos
  vencem hoje. **Não trocar isso por "sem resumo = ninguém saiu".**

  **Usa a unidade da lateral e os serviços marcados, mas NÃO o filtro
  "entrou a partir de"** (`rowsDoAlerta`, no `App.jsx`): com ele, a
  faixa diria "os que vencem hoje estão com equipe" falando de um
  pedaço da carteira. **Só no polo** — o `em_rua` não tem a regional.

  **O que ele NÃO sabe, e a lista escreve:** serviço entregue a uma
  equipe DEPOIS das 08:30 aparece como sem equipe até a equipe o
  ADMITIR (a carteira da hora seguinte mostra). O alerta diz "não saiu
  de manhã e ninguém admitiu", não "ninguém vai fazer". As
  etiquetas CONVIAS, GEOINFRA, LAJE e AGENDADO aparecem como
  impedimento, mas o serviço continua contado.

  **O AVISO NO CELULAR NÃO FOI FEITO.** Eu tinha proposto a ideia como
  "o sistema avisa o programador" pela notificação das vistorias. O
  que existe hoje é a faixa na tela, para toda conta que vê a
  Pendente. A notificação precisa de três coisas que não se testam
  daqui: o robô do pendente mandando (ele já calcula o prazo a cada
  hora), uma lista de quem recebe (a das vistorias é só de quem tem a
  caixinha Vistoria) e um SQL. **Primeiro ele confere se a lista da
  faixa está certa com a carteira de verdade; alarme errado no celular
  é pior que alarme nenhum.**

  **O que eu vi e o que não vi.** Vi: a conta com casos montados (24
  verificações) e a tela num navegador, sete cenários
  (`teste_alerta_prazo.js`; sabotado com "sem resumo = ok", acusou 6;
  sabotado tirando a admitida, acusou 4; sabotada a posição da
  janelinha — fixa por conta própria, em cima da das vistorias —,
  acusou). O caso dele eu vi pelas
  prints do GEOCALL, não pelo `em_rua` do banco. **Eu tinha publicado
  só com dado de mentira, e o relatório de verdade de 18/11 estava nos
  arquivos que ele já tinha mandado** — abrir um relatório real antes
  de escolher a regra teria mostrado a coluna `Status da OS`.
  **Não vi: a carteira e o `em_rua` de verdade** — quantos aparecem
  por dia, e se o serviço do resumo casa com o da carteira (um vem do
  Resumo do Dia, o outro do pendente; a comparação é sem acento e sem
  caixa, e só isso).

## Pendente — o cartão "Fora do prazo" abre a lista, com a equipe

- **O CARTÃO "FORA DO PRAZO" DA CAPA DA PENDENTE É CLICÁVEL** (29/12/2026).
  *(Bryan, 15:09: "faça o card de fora do prazo da aba pendente ser
  clicável, com as informações, se possível coloca com qual equipe
  está".)* Abre a lista dos serviços fora do prazo, do mais atrasado
  para o menos. O cartão ganhou um "ver ›" no canto; com zero ele não
  clica. **Só esse cartão**: Total e No prazo ficaram como estavam (ele
  não pediu).

  **É O MESMO MODAL DOS NÚMEROS DAS FAMÍLIAS** (`OSModal`: observação,
  histórico do ponto, mapa, planilha), aberto pela `ForaDoPrazoModal` do
  `Pendente.jsx`, com três coisas a mais que só valem nesta lista
  (`titulo`, `comFamilia`, `equipes`): a coluna **Família** (a lista
  junta todas), a coluna **Equipe hoje**, e a janela mais larga. **Não
  fazer uma segunda lista**: quem abre pelo cartão tem de achar o "+" da
  observação no mesmo lugar.

  **O NÚMERO DO CARTÃO E O TAMANHO DA LISTA SÃO IGUAIS POR CONSTRUÇÃO**:
  a lista é feita das MESMAS linhas que o cartão conta (`foraRows`, no
  `Dashboard`) — unidade da lateral, filtro "entrou a partir de" e
  serviços desmarcados inclusive. A lista aberta é um retrato do clique,
  como a das famílias.

  **"COM QUAL EQUIPE ESTÁ" É A CONTA DO ALERTA DO DIA, sem regra nova**
  (`fazerQuemEsta`, no `src/alertaPrazo.js` — saiu de dentro do
  `alertaDeHoje` e hoje serve aos dois): quem saiu com o serviço no
  Resumo do Dia das 08:30 de HOJE (par OS + serviço; resumo sem o
  serviço casa pela OS), ou quem já o admitiu no GEOCALL ("OS
  Admitida"). Vale tudo o que está escrito no alerta: "Despachada" e
  "Planejada" não contam sozinhas; admitida sem nome conhecido é "equipe
  não identificada"; equipe que saiu com OUTRO serviço da mesma OS não
  conta, mas a linha diz com quem; e a última baixa (`Causa Resultado`)
  vai escrita embaixo. Os dois textos (`textoDaEquipe`, `notaDaEquipe`)
  são os mesmos na janelinha, nesta lista e na planilha.

  **SEM O RESUMO DO DIA, NINGUÉM VIRA "SEM EQUIPE"**: a coluna diz "não
  sei" e o cabeçalho diz o motivo (sai às 08:30 / não chegou / não
  consegui ler). Só as admitidas aparecem — vêm da carteira. O resumo é
  lido quando a lista abre.

  **É A EQUIPE DE HOJE, e a coluna se chama "Equipe hoje" por isso.**
  Serviço fora do prazo há dias que não saiu hoje aparece como "sem
  equipe", mesmo que tenha saído ontem — o Resumo do Dia de ontem não é
  lido. Serviço entregue a uma equipe depois das 08:30 fica "sem equipe"
  até ser admitido.

  **A LISTA TEM DE CABER NA JANELA.** Na primeira versão as duas colunas
  a mais empurravam a equipe para fora (o endereço não quebrava de
  linha) — vi no retrato, antes de mostrar a ele. Nesta lista (`larga`)
  o endereço e a equipe quebram de linha e o município vai embaixo do
  bairro, sem coluna própria. O teste mede numa tela de 1600 e numa de
  1366.

  **A planilha da lista leva duas colunas a mais** ("Equipe (hoje)" e
  "Sobre a equipe") e uma frase no Resumo dizendo de onde elas saem.

  **Na vista de uma regional** o cartão abre a lista SEM a coluna da
  equipe e sem pedir o Resumo do Dia (o `em_rua` é do polo).

  **Escolhas minhas, ele ainda não viu:** "sem equipe" em cinza (em
  vermelho a coluna inteira gritaria: a maioria dos atrasados não sai no
  dia) e o nome da equipe em verde; a ordem (mais atrasado primeiro;
  clicar em "Equipe hoje" põe quem tem equipe em cima); o município
  embaixo do bairro; e o título "Todas as famílias — <unidade>".

  **O que eu vi e o que não vi.** Vi: a conta (38 verificações no
  `teste_alerta_prazo.mjs`, 14 delas novas; cinco sabotagens, todas
  acusadas) e a tela num navegador (`teste_fora_prazo.js`, cinco
  cenários, mais três verificações no `teste_regional.js`). Sabotado
  antes de mostrar: lista que ignora os serviços desmarcados, ordem
  invertida, regional pedindo o resumo, falha de leitura virando "resumo
  vazio" e a janela sem o ajuste de largura — todas acusadas. **Não vi:
  a carteira e o `em_rua` de verdade** — quantos fora do prazo aparecem
  com equipe num dia comum, e se o nome do serviço do resumo casa com o
  da carteira (a mesma dúvida do alerta do dia).

  **PUBLICADO EM 29/12/2026, 16:00** *(Bryan, vistas as duas imagens e
  avisado das escolhas: "pode")*. Ele não comentou nenhuma das escolhas
  nem respondeu de novo à pergunta de "Despachada" e "Planejada";
  "pode" não as decide. Voltar atrás é desfazer o commit (o anterior é
  o `d59de9e`); não há SQL.

## Fechamento do dia, dossiê da rua e raio-x da OS (29/12/2026)

- **AS TRÊS FORAM PUBLICADAS EM 29/12/2026, 09:20, POR ORDEM DELE,
  DEPOIS DE VER AS PRÉVIAS.** *(Bryan, 08:35: "gostei do dossiê, do
  raio-x e do fechamento do dia, faz mas antes de publicar, me mostra
  como ficaria"; e às 09:20, vistas as imagens: "aplica tudo, vamos ver
  como vai ficar, qualquer coisa, podemos voltar ao que era antes,
  correto?")* **Nenhuma das três mexe no banco** — não há SQL para
  rodar, e voltar atrás é só desfazer o commit do site (o anterior é o
  `ed80d98`). O simulador do IDG (a sexta ideia daquele dia) ele não
  escolheu: não fazer.

  **TRÊS PERGUNTAS FICARAM SEM RESPOSTA e foram publicadas como
  estavam:** se a desobstrução de esgoto conta como "reparo" no dossiê;
  se o IDG fora do cartão por padrão serve; e o nome e o logo do
  consórcio no cabeçalho do dossiê. "Aplica tudo" não respondeu
  nenhuma — não tratar como decididas.

  **O REPLAY DO DIA E O MODO TV ENTRARAM NO MESMO DIA, às 10:03** — ele
  respondeu "pode colocar as outras duas modificações". Ver a seção
  seguinte ("Replay do dia e Modo TV").

- **FECHAMENTO DO DIA** — botão "🧾 Fechamento do dia" na aba Produção
  (`FechamentoModal`, no `Producao.jsx`; a conta e o desenho no
  `src/fechamentoDia.js`, roda sozinha: `node
  scripts/teste_fechamento.mjs`). Uma imagem de 1080 de largura com a
  carteira do fim do dia (e a diferença para a foto anterior), o que
  entrou e saiu, as cinco equipes que mais executaram e as famílias com
  mais fora do prazo; copia para a área de transferência ou baixa PNG.
  **Não há conta nova:** carteira e movimento são as séries que o
  gráfico da aba já leu; só o detalhe das equipes do dia é lido na
  janela. Abre no último dia ANTES de hoje que tem baixa. **O que
  falta vira "—", nunca zero**, e a janela diz o que faltou.
  **O IDG SÓ ENTRA MARCANDO A CAIXINHA** (nasce desmarcada, só existe
  para quem tem a aba IDG, fica em `fechamento-idg`): o cartão é feito
  para colar em grupo e o IDG é restrito — escolha minha. A conta do
  índice por frente saiu do `Idg.jsx` para o `indiceDasLinhas`
  (`src/idgPrevisao.js`), usada pelos dois.
  **O que eu propus e NÃO fiz:** o robô montar o cartão sozinho toda
  noite. Hoje é a pessoa que clica.

- **DOSSIÊ DA RUA** — botão "📄 Dossiê (PDF)" na rua aberta da aba
  Reincidências (`src/dossieRua.js`, `node scripts/teste_dossie.mjs`).
  A mesma rua, com o mesmo filtro, em folha A4: a frase de abertura, os
  números, a "régua da rua" (um quadradinho por reparo no número da
  porta, a faixa do trecho marcada), os pedidos por mês, os imóveis que
  repetiram e os reparos um a um (até 70). Abre noutra aba NO CLIQUE e
  chama a impressão, o caminho do relatório da Análise. **Não há conta
  nova** (tudo sai da linha do ranking e do `detalheDaRua`) **e o texto
  só afirma o que o dado diz** — não escreve "compensa trocar a rede".
  Sem foto, sem nome nem telefone de cliente. O cabeçalho diz "Polo
  Interlagos"; logo e nome do consórcio são pergunta para ele.
  **O que a prévia de verdade mostrou (Giuseppe Tartini, 16 meses):**
  49 dos 80 pedidos são de ESGOTO, e a regra do pacote conta
  "DESOBSTRUÍDA REDE DE ESGOTO" como "reparo na rede" (é o `\bREDE\b`
  do `sql/reincidencias.sql`, que já está no ar). Para o argumento de
  trocar rede de ÁGUA isso infla o número. O dossiê mostra o que foi
  feito linha a linha, então dá para ver — mas é pergunta para ele:
  tirar a desobstrução dos "reparos", ou fazer o dossiê só de água.
  **Não mexi na regra.**

- **RAIO-X DA OS** — em cima do modal da busca por OS, quando a busca é
  de UMA OS (`RaioXDaOS`, no `OSModal.jsx`; a conta no `src/raioX.js`,
  `node scripts/teste_raiox.mjs`). Uma linha do tempo que junta o
  pedido (competência), a entrada na carteira (com "chegou N h depois"
  quando passa de 4 h), a vistoria, os dias no plano do dia, cada baixa,
  as observações e o "agora". São sete leituras por `numero_os`, e
  **cada uma falha sozinha**: a que não respondeu vira aviso ("não
  consegui ler o plano do dia"), nunca "não houve".
  **AS HORAS SÃO DE DOIS TIPOS:** a do GEOCALL (`execucao`,
  `os_entrada.dh_insercao`) é relógio de parede gravado com +00:00 e se
  lê pelo TEXTO; a das notas e da vistoria é instante de verdade e vai
  para o relógio de São Paulo. Misturar errado desloca três horas —
  está no teste. O plano do dia entra às 08:30 só para ordenar, e a
  hora não é mostrada. `FotosDaVistoria` passou a ser exportada do
  `Notas.jsx`.
  **O que eu NÃO vi:** se o `numero_os` é escrito igual nas sete
  tabelas do banco dele (a busca é por igualdade, só dígitos), nem se
  toda conta liberada LÊ as sete (a `os_entrada` e a
  `pendente_diario_os` eu não conferi contra as regras vivas). Se uma
  fonte vier sempre vazia ou sempre "não consegui ler", é por aqui.

- **A DEMONSTRAÇÃO DO REPLAY E DO MODO TV (antes de entrarem no site).**
  Uma página solta (fora do repositório) com as 510 baixas de 19/11/2026
  dos relatórios. **A posição no mapa da demonstração é aproximada** (na
  rua pelo nome, no desenho do OpenStreetMap; sem casar, dentro do
  setor) — eu não tenho a `ligacao` aqui, e o arquivo do cadastro que
  ele mandou guarda a posição num formato que não decifrei. No site o
  ponto teria de vir da nossa base pelo PDE, como no Mapa; a coordenada
  do GEOCALL continua proibida. No modo TV, carteira, "vencem hoje" e
  IDG eram números de exemplo.

- **O QUE EU VI E O QUE NÃO VI.** Vi: as três contas (49, 30 e 31
  verificações) e as três telas num navegador com banco de mentira
  (`teste_fechamento.js`, `teste_raiox.js` e o dossiê dentro do
  `teste_reincidencias.js`); o cartão com as execuções de verdade de
  19/11 (234 executadas, 40 equipes — a Produção daquele dia marcava
  236); o dossiê com os 16 meses de verdade; o raio-x com uma OS de
  verdade dos relatórios (17 dias, 7 equipes). **Não vi: nada disso no
  banco dele**, nem o cartão com a carteira e o IDG de verdade (na
  prévia eram exemplo), nem a cópia da imagem num navegador que não
  seja o de teste. Sabotados antes de publicar: o cartão abrindo em
  hoje e com o IDG ligado (acusou 1 na conta e 22 na tela), o raio-x
  convertendo fuso errado e aparecendo para várias OS (4 e 4), e o
  dossiê listando pedido sem execução como reparo (2 e 1).

## Replay do dia e Modo TV (29/12/2026)

- **A TV MUDOU UMA HORA DEPOIS DE PUBLICADA: o mapa gira por frente e
  não mostra mais o replay** — ver "O MODO TV — o que cada quadro é",
  abaixo. O que este começo de seção diz do replay vale para a aba
  Produção.

- **OS DOIS FORAM PUBLICADOS EM 29/12/2026, POR ORDEM DELE.** *(Bryan,
  10:03, depois de ver a demonstração e o vídeo: "pode colocar as
  outras duas modificações".)* O Replay mora na aba Produção (botão
  "▶ Replay do dia"); o Modo TV é um painel por cima do site (botão
  "📺 Modo TV" na linha do título, ou abrir o site com `?tv=1`).
  **Voltar atrás é desfazer o commit do site**; o único SQL
  (`sql/replay_pontos.sql`) só cria duas funções de leitura e o
  desfazer está no topo dele.

- **AS BAIXAS DE HOJE NÃO EXISTEM DURANTE O DIA, E O PAINEL DIZ
  "ONTEM".** O `robo-execucoes` roda uma vez, às 00:30. A demonstração
  repetia um dia inteiro e dava a entender que era ao vivo; **eu só fui
  olhar isso na hora de construir, e devia ter dito antes de ele
  aprovar.** No Modo TV o que é de AGORA é a carteira (de hora em hora),
  o mapa e o "hoje na rua" (plano das 08:30 × carteira de agora); o que
  é BAIXA — o quadro "quem mais executou" — é de ONTEM, e está escrito
  "ontem" em cima. **Não trocar o rótulo por "hoje".** Para a
  TV mostrar as baixas do próprio dia o robô de execuções teria de
  rodar durante o dia: é mudança de robô, na conta dele (552656), e é
  decisão dele — proposta feita, não aplicada.

- **O PONTO DE CADA BAIXA VEM DA NOSSA BASE, EM DOIS DEGRAUS** (a conta
  é o `fazerPontoDe`, no `src/replayDia.js`):
  1. **o imóvel** — a `ligacao`, pelo PDE (x, y em UTM; quem converte é
     o site, com a mesma conta do robô de vistoria, conferida contra
     os quatro pontos do pyproj);
  2. **a rua** — a `coord_rua`, pelo endereço, com o SETOR da OS para
     separar ruas de mesmo nome. É o `acharCoord` do núcleo, o mesmo
     do "abrir no mapa"; não há busca nova.
  O site não lê a `ligacao` (fechada a quem não tem o Cadastro) nem a
  `os_setor` (fechada a toda conta logada). Quem entrega as duas coisas
  é a **`replay_pontos(dia)`** (`sql/replay_pontos.sql`): por OS do dia,
  `{os, x, y, sf}` — só isso, sem RGI, hidrômetro nem nome. O setor da
  `os_setor` vence o do cadastro. **Quem chama é quem tem a Produção ou
  é admin** (a regra da tela); o miolo (`replay_pontos_interno`) é
  fechado a todos e existe para a conferência rodar no SQL Editor.
  **A coordenada do GEOCALL não entra** — mas a `coord_rua` foi feita,
  em parte, de GPS de execuções antigas agregado por rua e número; é
  "a nossa base", a mesma dos pinos do Mapa.

  **SEM O SQL O REPLAY FUNCIONA**, com o ponto só pela rua e sem o
  setor: rua que existe em mais de um setor fica sem ponto, e a janela
  manda rodar o arquivo. Sem a `ligacao` ou sem a `os_setor` a função
  também não quebra (cada tabela só é lida se existir). É uma
  transação com ensaio: falhando, nada fica criado.

  **BAIXA SEM PONTO NÃO SOME:** conta nos números, aparece na lista
  ("sem ponto no mapa") e só não é desenhada; a janela diz quantas são
  e de onde saiu cada ponto ("N pelo imóvel, N pela rua"). O meio da
  rua pelo OpenStreetMap só vale com o setor na mão e em rua curta.
  **Pino errado é pior que pino nenhum** continua valendo aqui.

- **CADA LINHA É UMA PASSAGEM**, como na busca nos executados: entra a
  que executou, a que não executou e a que só passou (FIM DO DIA,
  CONTINUA, IMÓVEL FECHADO). Por isso os números podem diferir por
  pouco dos da Produção, que conta o que encerrou a OS.

- **AS 23:59 NÃO SÃO HORA DE BAIXA.** Medido no relatório de 19/11/2026
  (514 linhas): as 67 baixas das 23:59 eram TODAS passagens que o
  sistema fecha sozinho (55 FIM DO DIA, 9 CONTINUA, 3 IMÓVEL FECHADO).
  Entram como "sem hora", no fim do dia, e a janela diz quantas são.
  Sem isso o relógio ia até a meia-noite com cinco horas vazias.
  Meia-noite em ponto também é "sem hora".

- **"EQUIPES ATIVAS", NÃO "NA RUA".** É quem deu baixa nos últimos 75
  minutos. No mesmo relatório, 30 "DUPLICIDADE" saíram às 07:01 de uma
  pessoa só — gente do escritório encerrando em lote. A `execucao` não
  guarda se a baixa foi no celular, então não dá para separar; o nome
  do quadro é o que eu podia acertar.

- **O REPLAY É DESENHADO NUM `<canvas>`, FORA DO REACT** (centenas de
  pontos, sessenta vezes por segundo). O que foi desenhado fica
  escrito no próprio canvas (`data-baixas`, `data-pontos`,
  `data-minuto`) — é por aí que o teste confere, sem ler pixel. As
  cores são fixas e escuras nos dois temas, como o cartão do
  Fechamento. O crédito "© OpenStreetMap" está na janela e no painel:
  **é exigência da licença, não tirar.**

- **O MODO TV — o que cada quadro é:**
  - **Carteira agora:** os três números de capa da Pendente (total = no
    prazo + fora), pela unidade escolhida na lateral, mais o alerta do
    dia (a MESMA conta do `alertaDeHoje`: sem o Resumo do Dia não acusa
    ninguém) e as famílias com mais fora do prazo.
    **A LISTA "FORA DO PRAZO" DESSE QUADRO ACOMPANHA A FRENTE QUE ESTÁ
    NO MAPA.** *(Bryan, 29/12/2026, 13:00: "o painel ao lado deve
    mostrar também os fora do prazo de acordo com a frente".)* Com o
    mapa em "Todas" é a carteira inteira, por FAMÍLIA, como era; numa
    frente, são os SERVIÇOS dela com mais fora do prazo
    (`servicosFora`, no `src/tvPainel.js`) — dentro de "Vazamento" a
    família é quase sempre uma só, e quem diz onde está o atraso é o
    serviço. Cabem seis linhas (eram três enquanto o IDG dividia o
    quadro); o que
    não coube é dito embaixo ("e mais N fora em outros serviços"),
    para a soma das linhas não parecer menor que o número do mapa.
    **Escolhas minhas:** por serviço (e não por família) dentro da
    frente; e **os três números grandes de cima continuam sendo a
    carteira inteira** — o número da frente está no título do mapa. Se
    ele quiser os números grandes trocando junto, é outro pedido: o
    quadro deixaria de dizer "Carteira agora".
    **PUBLICADO EM 29/12/2026, 13:27** *(Bryan, vistas as duas imagens
    e avisado das duas escolhas: "pode publicar...")*. Ele não comentou
    nenhuma das duas; "pode publicar" não as decide. Voltar atrás é
    desfazer o commit (o anterior é o `8746320`); não há SQL.
  - **O IDG NÃO APARECE NA TV.** *(Bryan, 29/12/2026, 13:38: "Idg do
    mês não acho interessante mostrar".)* O quadro "IDG do mês" existiu
    por três horas, só para a conta com a aba IDG. Saiu para todos, e o
    painel nem pergunta ao banco. **Não trazer de volta** — é um número
    restrito numa tela que qualquer um vê ao passar.
  - **O MAPA É SEMPRE A CARTEIRA DE AGORA, E GIRA POR FRENTE, DE MINUTO
    EM MINUTO. O REPLAY NÃO APARECE NA TV.** *(Bryan, 29/12/2026, 11:12:
    "o modo-tv deve mostrar como está o mapa na hora, e ele vai trocando
    de frente, não de família, de minuto em minuto, não mostrar o
    replay, o replay deixa lá onde está mesmo".)* A primeira versão
    alternava a carteira com o replay de ontem; durou uma hora. **Não
    trazer o replay de volta para a TV** — ele é da aba Produção.

    **As frentes são as da aba Carteira, pela MESMA regra** (o
    `FRENTE_REGRA` do núcleo — saiu do `Carteira.jsx` por passar a ter
    dois donos): Vazamento, Cavalete, Manutenção esgoto, Ligação água,
    Reposição. O giro (`frentesDaCarteira` e `frenteDaVez`, no
    `src/tvPainel.js`) sai do relógio — duas TVs mostram a mesma
    frente, e F5 não reinicia — e **pula a frente que não tem serviço**.
    Verde, âmbar pulsando o que vence hoje, vermelho fora, **todos do
    mesmo tamanho**. O enquadramento é o da carteira inteira: o mapa não
    pula de lugar a cada troca. Embaixo, as frentes em duas fileiras,
    com o total e o fora de cada uma e a barra do minuto andando na da
    vez.

    **QUEM ESCOLHE A FRENTE CLICA NO QUADRINHO DELA.** *(Bryan,
    29/12/2026, 13:38: "ao invés de ter aquele dropbox para selecionar
    a frente, é melhor as frentes serem clicáveis nos cards ali
    embaixo".)* A caixinha de escolher (escondida no canto, só com o
    mouse) saiu. Clicou, o mapa PARA naquela frente; clicou nela de
    novo, volta a trocar sozinho (`pt-tv-frente`, guardado no
    navegador — a TV de uma sala pode ficar parada numa frente).
    **Parado fica ESCRITO na tela** ("📌 Parado em Vazamento · clique
    nela de novo…", e o quadrinho em âmbar), mesmo sem mouse: ninguém
    pode achar que a TV travou. Frente sem serviço não se clica, e
    frente parada que ficou sem serviço volta a girar em vez de mostrar
    um mapa vazio (`frenteNoMapa`, no `src/tvPainel.js`).

    **O MAPA DA TV APROXIMA, ARRASTA E RESPONDE AO MOUSE.** *(Bryan, no
    mesmo recado: "ser possível aproximar dos endereços igual é na aba
    mapa e passar o mouse e saber do que se trata, também igual ao
    mapa".)* A roda do mouse aproxima em volta do ponteiro (há os
    botões ＋ e － para quem não tem roda), arrastar move, dois cliques
    ou o botão "⤢ Mapa inteiro" voltam. De perto as ruas clareiam e
    ganham o NOME; passando o mouse num ponto aparece o serviço, a
    família, o endereço, bairro · setor · OS e o prazo — e, de quem
    vence hoje, se está sem equipe ou com quem (a conta do alerta do
    dia; sem o Resumo do Dia não diz nada). Serviços no mesmo ponto
    aparecem juntos (até três, "e mais N"). **Sem nome nem telefone de
    cliente.** O ponto continua vindo da nossa base (`v_pendente_mapa`).

    A câmera é do `MapaDoDia` (`mexe`, `nomes`, no `Replay.jsx`), fora
    do React; a conta é o `src/mapaCamera.js` (roda sozinha:
    `node scripts/teste_mapa_camera.mjs`). O Replay da Produção usa o
    mesmo mapa SEM a câmera — não mudou. `maiorTrechoVisivel` e
    `mioloDoTrecho` saíram do `Mapa.jsx` para lá sem mudar uma linha.
    **No canvas o nome da rua é escrito RETO** (na aba Mapa ele segue a
    rua): por isso a curva aceita é menor (0,45 rad) e rua sinuosa fica
    sem nome. A regra é a mesma: nome que não cabe, que cai em cima de
    outro ou que dobraria esquina NÃO é escrito. O zoom vai até a tela
    mostrar uns 350 m de largura.

    **TRÊS ESCOLHAS MINHAS, ditas a ele antes de fazer (a primeira) ou
    só feitas (as outras duas):**
    1. **aproximado e esquecido, o mapa volta sozinho ao inteiro depois
       de 3 minutos sem mouse** — TV de parede parada num bairro não
       serve para nada (o ajuste escondido `pt-tv-volta` é do teste);
    2. **com o mouse mexendo em cima do mapa, a frente não troca por
       20 segundos** — quem está lendo um ponto não o vê sumir. Vale o
       MOVIMENTO: mouse esquecido em cima do mapa não segura nada;
    3. de perto o ponto cresce até 80% (é nele que o mouse acerta), e a
       letra dos nomes acompanha o tamanho do painel.

    **O que eu NÃO fiz:** pinça de dois dedos (tela de toque), o anel
    que abre serviços empilhados (a dica os lista) e o clique no ponto
    (não abre nada). E o número dos setores não aparece neste mapa.

    **O que eu vi e o que não vi.** Vi: a conta da câmera (38
    verificações) e a da frente com clique e mouse (dentro das 45 do
    `teste_tv.mjs`); a tela num navegador (cenário B do `teste_tv.js`:
    clicar e soltar a frente, a dica nos três tipos de ponto, a roda,
    o arrasto, os dois cliques, o ＋, a volta sozinho e a frente que
    não troca com o mouse em cima). Sabotado antes de mostrar: onze
    vezes na conta e seis na tela, todas acusadas — uma, "zoom sem
    teto", passou na primeira vez porque havia DUAS travas no caminho,
    e só acusou depois da verificação "no teto, girar mais a roda não
    desloca o mapa". E o teste achou um defeito de verdade antes de
    ele ver: a legenda do canto barrava o mouse, e o ponto embaixo dela
    não respondia. **Não vi: nada disso numa TV nem com a carteira de
    verdade**, nem o arrasto num computador fraco (o fundo do mapa é
    redesenhado a cada movimento da câmera; no meu, sem engasgo).

    **PUBLICADO EM 29/12/2026, 14:33** *(Bryan, vistas as três imagens
    e avisado das duas escolhas — a volta sozinho em 3 minutos e a
    frente que espera 20 segundos: "pode")*. Ele não comentou nenhuma
    das duas; "pode" não as decide. Voltar atrás é desfazer o commit
    (o anterior é o `85e29d2`); não há SQL.

    **DUAS PARADAS A MAIS NO GIRO SÃO ESCOLHA MINHA, ele não pediu:**
    "Todas as frentes" (a carteira inteira, no começo da volta) e
    **"Outros serviços"** — o que não é de frente nenhuma.
    **DESOBSTRUÇÃO não está em nenhuma das cinco frentes** (saiu de
    "manutenção esgoto" em 15/09), e sem o "Outros" ela nunca apareceria
    no mapa da TV. Se ele disser que a desobstrução é de uma frente, o
    lugar de mudar é o `FRENTE_REGRA` — e muda a aba Carteira junto.
    **Um serviço pode estar em duas frentes** (ligação de água é pelo
    serviço, as outras pela família), como na aba Carteira: a soma das
    frentes pode passar do total.

    **O título conta SERVIÇOS; o mapa só desenha quem tem ponto.** A
    diferença vai escrita na legenda ("N sem ponto no mapa").

    **PUBLICADO EM 29/12/2026, 12:46** *(Bryan, vistas as imagens:
    "pode publicar")*. Ele não respondeu às três perguntas que foram
    junto — se a desobstrução entra em Manutenção esgoto, se a parada
    "Todas" fica, e se o quadro de ontem fica. **"Pode publicar" não
    decide nenhuma das três; continuam sendo escolha minha.** Voltar
    atrás é desfazer o commit (o anterior é o `293abd4`); não há SQL.
  - **Hoje na rua:** por equipe, o plano da manhã e quantos **já saíram
    da carteira** — a regra da coluna 8h30 da aba Carteira (está na
    foto de ONTEM ou na carteira de agora). **Não é "executados"**:
    sair da carteira pode ser cancelamento. **Sem a foto de ontem o
    painel diz que não sabe quantos saíram**, em vez de mostrar zero.
  - **Ontem · quem mais executou:** só para quem tem a Produção (ou é
    admin). O "ontem" é o último dia antes de hoje que teve baixa (numa
    segunda, o sábado ou a sexta), relido de duas em duas horas. Lê SÓ
    as baixas (`lerBaixas`, do `Replay.jsx`): a TV não pede mais os
    pontos (`replay_pontos`) nem as ruas. **Ele mandou tirar o replay e
    não falou deste quadro; ficou — é pergunta para ele.**
  - **Cabeçalho:** a idade da carteira (âmbar com 3 h, como na
    Pendente), vistorias aguardando, e os robôs — "falha de leitura não
    vira robô parado" vale aqui: sem resposta, o chip não aparece.

  **FICA DEPOIS DE UM F5** (`pt-tv` no navegador), sai pelo Esc ou pelo
  botão — "Tela cheia" e "Sair" são os únicos dois do canto, e só
  aparecem com o mouse —, pede à tela para não dormir (wake lock,
  quando o navegador deixa) e é um palco de 1920×1080 esticado até
  caber. **Só no polo** e
  não para o login que só tem a Vistoria. **A sessão do site morre com
  o navegador** (regra de 04/12): TV que reinicia volta no login.
  **O site não se atualiza sozinho:** TV ligada dias a fio fica na
  versão de quando abriu, até alguém dar F5.

- **DUAS LEITURAS FORAM PARA O NÚCLEO** por passarem a ter dois donos:
  `lerEmRuaDeHoje` (era do Pendente) e `lerIdgDoMes` (era da Produção).
  O `fetchCoordenadas` do Mapa passou a ser exportado. A camada:
  App → Tv → Replay / Mapa; Produção → Replay; **o Replay só importa
  do núcleo.**

- **ESCOLHAS MINHAS, ele ainda não viu:** o Replay dentro da Produção
  (e a função fechada a quem tem Produção); o que entra em cada quadro
  da TV; as paradas "Todas" e "Outros" no giro do mapa; o quadro de
  ontem ter ficado; o botão na linha do título; a TV usar a
  unidade da lateral; "ontem" poder ser sexta numa segunda; as 23:59
  como "sem hora"; e o nome "equipes ativas".

- **O QUE EU VI E O QUE NÃO VI.** Vi: o SQL num Postgres local (ponto
  pelo PDE com e sem o zero da frente, setor da OS vencendo o do
  cadastro, sem `ligacao` e sem `os_setor`, admin e Produção passam,
  conta só com o Mapa é negada, anônimo barrado, e a `execucao` sem a
  coluna `pde` desfazendo tudo); a conta do replay (61 verificações) e
  a da TV (25); as duas telas num navegador com banco de mentira
  (`teste_replay.js` e `teste_tv.js`); e o replay com as 514 baixas de
  verdade de 19/11/2026, com o ponto APROXIMADO (eu não tenho a
  `ligacao` nem a `coord_rua` aqui). Sabotado antes de publicar: a
  passagem contada como não executado e o meio da rua sem setor (3 na
  conta; a tela acusou), a leitura das baixas devolvendo vazio em vez
  de erro (a tela acusou), "sem a foto de ontem" virando zero (2 na
  conta, 2 na tela) e a TV pedindo as baixas para quem não tem a
  Produção (1 na tela). **Não vi: nada disso no banco dele** — quantas
  baixas de um dia de verdade ganham ponto (a conferência do fim do
  SQL diz: `ponto_do_imovel`, `com_setor`, `sem_nada`), se a conta
  logada lê a `coord_rua` para as ruas de um dia inteiro (são até uns
  300 nomes, em lotes de 80), quanto pesa esse pedido, **e o painel
  numa TV de verdade.**

## O site avisa quando sai versão nova

- **A PÁGINA ABERTA DESCOBRE SOZINHA QUE SAIU VERSÃO NOVA** (30/12/2026;
  ideia minha que ele mandou fazer: "pode fazer a 5"). O site não se
  atualiza sozinho — quem estava com a página aberta ficava na versão
  antiga até dar F5, a TV ficava dias assim, e mais de uma reclamação
  dele logo depois de uma publicação era só isso.

  **Como funciona:** cada montagem do site ganha um número, a hora em
  que foi feita (`vite.config.js`), gravado em dois lugares: dentro do
  site (`__VERSAO__`) e no arquivo `/versao.json`. A página relê o
  arquivo 1 minuto depois de abrir, de 5 em 5 minutos e quando a aba
  volta a ficar à vista. Número de lá MAIOR que o dela = versão nova.
  A conta é o `src/versao.js` (roda sozinha: `node
  scripts/teste_versao.mjs`); a tela é o `src/AvisoVersao.jsx`, montado
  no `main.jsx` AO LADO do App, para valer no login, nas abas, na
  vistoria e na TV.

  - **Tela comum: só AVISA.** Uma faixa pequena embaixo, no meio
    ("Saiu uma versão nova do site"), com "Atualizar agora" e "Depois"
    (cala por uma hora, só naquela aba). Em cima ela tapava o título da
    página — vi no retrato, antes de mostrar a ele. **Não recarregar sozinho fora da TV:** a
    pessoa pode estar no meio de uma observação.
  - **TV (`pt-tv`): conta 8 segundos na tela e recarrega sozinha.**
    Uma vez por versão: se depois de recarregar a página continua
    velha, ela só mostra o aviso — sem isso a TV ficaria piscando para
    sempre (`pt-versao-recarregada`).
  - **Falha de leitura não vira aviso.** Arquivo que não veio, veio com
    erro ou veio uma página no lugar é "não sei". E número MENOR que o
    da página também é nada.

  **O `/versao.json` não existe no `npm run dev`** (só na montagem), e
  lá o aviso fica calado. **Não apagar o plugin `versao-do-site` do
  `vite.config.js`:** sem o arquivo o aviso some para todo mundo, sem
  erro nenhum.

  **O que isto NÃO resolve:** quem abriu a página ANTES desta
  publicação não tem o aviso — a primeira vez ainda é no F5. E a página
  velha continua podendo falhar ao buscar um pedaço que só carrega
  depois (o desenho das ruas do Mapa, a malha do Sugerir) se o nome do
  arquivo mudou na versão nova; o aviso encurta esse tempo, não o zera.

  **TODA PUBLICAÇÃO VIRA "VERSÃO NOVA", ATÉ A QUE SÓ MEXE NUM TEXTO.**
  O número é a hora da montagem, e a Vercel monta o site de novo a
  cada envio para o `main` — inclusive quando só o `CLAUDE.md` mudou.
  Mandar só anotação faz o aviso aparecer para todo mundo (e a TV
  recarregar) sem nada ter mudado no site. **Anotação sozinha espera a
  próxima publicação de verdade**, ou vai avisada a ele.

  **Escolhas minhas:** a faixa embaixo, no meio; os
  5 minutos; a hora do "Depois"; os 8 segundos da TV.

  **PUBLICADO EM 30/12/2026, 17:31** *(Bryan, vista a imagem: "pode")*.
  Não há SQL. Quem já estava com a página aberta só ganha o aviso
  depois do primeiro F5; daí em diante é sozinho. Voltar atrás é
  desfazer o commit (o anterior é o `fddc080`).

  **O que eu vi e o que não vi.** Vi: a conta (22 verificações) e a
  tela num navegador (`teste_versao.js`, cinco cenários: mesma versão,
  versão nova, TV, arquivo com falha, versão mais velha). Sabotado de
  quatro jeitos de uma vez (TV sempre recarrega, "diferente" em vez de
  "maior", falha virando versão nova, "Depois" sem guardar): acusou 3
  na conta e 5 na tela. **Não vi: a Vercel.** Se ela entregar o
  `/versao.json` guardado de antes (cache), o aviso atrasa; o pedido
  vai com `no-store` e um número na ponta para evitar isso, mas eu não
  medi lá.

  **O `/versao.json` ESTÁ NO AR (visto às 19:46 de 30/12/2026, colado
  por ele):** `"versao": "1798662655891"`, feita às 17:30:55 — oito
  segundos depois do commit `5f1bdc0`. A Vercel montou e publicou.
  **O que continua sem ser visto: a faixa aparecendo de verdade**, que
  só acontece na próxima publicação, e a TV recarregando sozinha.

## Lentidão — a abertura, a página parada e os pedaços (02/01/2027)

- **ELE PEDIU UMA PASSADA GERAL.** *(Bryan, 02/01/2027, 12:09: "vejo
  algumas lentidões que acredito que podem ser melhoradas, analise
  linha a linha do código, vamos melhorar ele de uma vez por todas".)*
  Ele não disse ONDE vê a lentidão; o que foi feito saiu de MEDIR. As
  ferramentas ficaram em `scripts/medir/` (`medir.cjs`: abre o site com
  um banco de mentira que DEMORA e imprime cada pedido em ordem;
  `cpu.cjs`: quanto o processador trabalha em cada clique).

  **A MEDIDA DE VERDADE QUE EU TENHO:** do computador dele, um pedido
  mínimo ao banco leva **~190 ms** (ida e volta até o Supabase, que
  fica nos EUA); oito pedidos JUNTOS levam 450 ms no total; o arquivo
  do site (423 KB comprimido) baixou em 257 ms; e a folha de letras
  do Google segurava a primeira tela por 242 ms. **O resto foi medido
  com banco de mentira a 200 ms por pedido** — a ORDEM dos pedidos e a
  proporção valem; o número exato no banco dele, não.

- **A ABERTURA ERA UMA FILA, E A TELA ESPERAVA O FIM DELA.** Ao abrir o
  site já logado: perfil → régua → total → carteira → histórico do
  gráfico (página por página; são ~7) → série de entradas (~5 páginas)
  → notas, um pedido esperando o outro, e SÓ ENTÃO a tela saía do
  "Carregando". A carteira já estava na mão em 1,1 s e aparecia em
  3,7 s. Agora (`comecarCarga` e a carga da tela, no `App.jsx`):
  - perfil, régua, total, carteira e notas saem **ao mesmo tempo**;
    a tela espera só régua + carteira + notas;
  - o histórico e a série de entradas saem juntos e **não seguram a
    tela**; o gráfico chega depois, num **lugar já guardado** para ele
    (`graficoEsperando`; a altura é a que o gráfico teve da última vez
    neste navegador, `pt-grafico-alt`) — a tabela não pula;
  - as páginas de uma mesma tabela saem **juntas** (`lerTabela`, no
    núcleo; a conta é o `src/paginas.js`, `node
    scripts/teste_paginas.mjs`).
  **Medido (banco de mentira, 200 ms por pedido): a carteira aparece
  em 0,44 s em vez de 3,7 s; num computador 4x mais lento, 1,1 s em
  vez de 4,1 s.** O gráfico chega ~0,45 s depois da carteira.

  **A RÉGUA CONTINUA SENDO ESPERADA antes de aplicar o prazo** (sem ela
  a tela piscaria de verde para vermelho). **A ordem "número velho com
  cara de novo" não mudou:** a carteira guardada no navegador continua
  sendo só o plano B de quando a leitura falha.

  **`lerTabela` É SÓ PARA TABELA OU VIEW LEVE.** A primeira página pede
  o TOTAL ao banco (`Prefer: count=exact`), e numa view pesada (as que
  releem a `execucao`) isso dobra a conta, e as páginas juntas são
  várias contas pesadas ao mesmo tempo. Essas têm função própria (um
  pedido só) ou continuam em fila. **Uma página que falha é a leitura
  inteira falhando — nunca volta meia tabela.** Conferido no Supabase
  de verdade (pelo navegador dele, com a chave pública, na
  `pendente_meta`): o total chega no cabeçalho e a página lê; faixa
  depois do fim devolve lista vazia.

- **O LOGIN QUE SÓ TEM A VISTORIA NÃO ESPERA A CARTEIRA** e não baixa o
  histórico do gráfico (`soTemVistoria`). A tela dele lê outra tabela;
  a carteira só serve para a observação, no fim. Se ele concluir uma
  vistoria ANTES de a carteira chegar (segundos), a observação entra
  depois pelo acerto de sempre (`useAcertoNotasVistoria`).

- **A PÁGINA PARADA GASTAVA O PROCESSADOR O TEMPO TODO, E ERA UMA
  ANIMAÇÃO.** O destaque pulsando do item "Notas" da lateral (e do
  botão do Gás) animava a SOMBRA, o que obriga o navegador a repintar a
  tela sessenta vezes por segundo, para sempre, em toda página aberta.
  Medido (processador 4x mais lento): ~950 ms de trabalho a cada 3 s
  com a página parada; sem a animação, 1 ms. Agora a sombra é fixa,
  numa camada por cima (`.pulso-ambar::after`), e o que anima é a
  TRANSPARÊNCIA dela, que a placa de vídeo faz sozinha: ~30 ms a cada
  3 s. O pisca do alerta da TV (`.tv-pisca`) e a barra da fila da
  Análise foram pelo mesmo caminho.
  **REGRA: animação SEM FIM só de `opacity` ou `transform`.** Sombra,
  cor, margem ou tamanho animados sem fim voltam a gastar a máquina de
  todo mundo; o cenário E do `teste_abertura.js` acusa.
  **O desenho do pulso mudou um pouco e ele ainda não viu:** antes a
  sombra CRESCIA; agora ela aparece e some no lugar.

- **O MAPA DA TV NÃO É MAIS REDESENHADO A CADA QUADRO.** Eram o mapa
  inteiro e os ~900 pontos, 60 vezes por segundo, para sempre — na
  máquina mais fraca da casa. Parado: 20 vezes por segundo se há anel
  pulsando (quem vence hoje), 4 se não há; com o mouse em cima do mapa
  ou a câmera mexendo, a cada quadro, como antes; e na hora quando
  troca a frente, a lista ou o ponto em destaque. O anel fica um pouco
  menos liso (20 por segundo) — **escolha minha, ele não viu.** E o
  canvas só reescreve os `data-…` quando mudam (reescrever igual fazia
  a página recalcular estilo a cada desenho). TV parada, medido: de
  ~3.350 ms de trabalho a cada 5 s para ~1.100.

- **AS LETRAS DO VISUAL ANTIGO SÓ SÃO BAIXADAS POR QUEM USA O VISUAL
  ANTIGO** (`index.html`). A folha do Google (Saira, Azeret Mono) era
  pedida por todos e segurava a primeira tela — até a de login — por
  letras que o visual de todo mundo não usa. O `?visual=antigo`
  continua igual, com as letras dele.

- **O GRÁFICO, O PAINEL E AS LINHAS SÓ SÃO REDESENHADOS QUANDO MUDA O
  QUE MOSTRAM** (`React.memo` em `HistoricoChart`, `Dashboard` e
  `FamilyRow`). Eram refeitos a cada coisa que mudava em qualquer
  lugar: um aviso que aparece e some, o relógio do minuto, a leitura
  das vistorias, abrir uma janela. **Para isso valer, o que o `App`
  passa a eles tem de ser o MESMO objeto entre um desenho e outro**
  (`useMemo`/`useCallback`); função escrita na hora (`x=>…`) numa
  dessas três desfaz o ganho, sem erro nenhum. O `contarDesenho` do
  núcleo só existe para o teste provar isso (`teste_leveza.js`).

- **AS OUTRAS ABAS SÃO ARQUIVOS SEPARADOS** (`aba()`, no `App.jsx`). O
  site era um arquivo de 1,4 MB (435 KB comprimido); a primeira tela
  agora leva 866 KB (257 comprimido) e cada aba é um pedaço. **Com a
  carteira na tela e a página parada, os pedaços das abas QUE A CONTA
  TEM são buscados sozinhos** — clicando depois, abre na hora.
  - **ABA NOVA:** entra pelo `aba(()=>import(...),"Nome")` e na lista
    `PECA_DA_ABA`, não por `import` no topo do `App.jsx` (voltaria para
    o arquivo principal). Login, Pendente, janela de OS, Notas, Robôs e
    Vistoria ficam no principal: são a primeira tela.
  - **PEDAÇO QUE NÃO VEM** (página aberta antes de uma publicação, nos
    primeiros segundos; ou internet que caiu): a aba diz o que houve e
    oferece "Recarregar a página" (`data-aba-falhou`). Não fica em
    branco. É o preço conhecido: o nome dos arquivos muda a cada
    publicação.
  - **O gráfico (recharts, 113 KB comprimido) ainda vai no arquivo
    principal.** Dá para separar; exige tirar o `HistoricoChart` do
    `Pendente.jsx` para um arquivo dele. Não fiz.

- **MEDIDO NO BANCO DE VERDADE EM 02/01/2027, 13:40** *(perguntei se
  ele queria a medida com os dados reais; ele: "quero")*, pelo Chrome
  dele, logado por ele, com o site ANTIGO no ar (o de 01/01, 18:36):

  | Onde | Tempo | O que pesa |
  |---|---|---|
  | Abrir (depois da senha) | ~5 s | a fila: 7 páginas do histórico, 5 da série de entradas, notas |
  | **IDG** | **14,4 s a 1ª vez**, 4,9 s depois | `idg_periodo`: 8,3 s → **500 (cortado pelo limite)**, 2 s de espera, 4,1 s |
  | Produção | 3,4 a 4,6 s | 7 páginas da `v_carteira_foto` em fila (240–470 ms cada), depois a série (0,8–0,9 s) |
  | Itinerário | 2,5 s | 4 lotes de `coord_rua` em fila (~0,6 s cada) |
  | Mapa | 2,5 s | UM pedido, a `v_pendente_mapa` |
  | Etiquetas | 2,4 s | lotes de OS em fila |
  | Carteira | 1,6 s (0,5 na 2ª) | `v_tss_familia` (1,5 s fria) |
  | Cadastro | 1,6 s | 5 páginas da `ligacao_rua` em fila |
  | Reincidências | 1,2 s | o pacote (um pedido) |
  | Análise · CONVIAS | ~1 s | — |

  **O IDG É A LENTIDÃO DE VERDADE, E É DO BANCO.** Para um período de
  DOIS dias (01 e 02/01) a primeira leitura passou dos 8 s: a view
  relê a `execucao` inteira qualquer que seja o período. Um pedido só
  (10/12) não bastou, como não bastou na Produção (21/12). O conserto
  é o mesmo molde — a conta feita uma vez por quem grava, numa tabela
  pronta — e **só se escreve depois de ler a view viva**: `SELECT linha
  FROM diag_idg();` (a função já está no banco, só lê) devolve os
  tempos e a definição viva da `v_idg` e da `v_idg_seguro`. **A
  `v_pendente_mapa` (2,5 s) também é do banco; não mexi.**

  **O QUE O BANCO DE MENTIRA NÃO MOSTROU: ~28 PEDIDOS SEGUIDOS DE
  OBSERVAÇÃO EM TODA ABERTURA.** O `useAcertoNotasVistoria` lia a nota
  de cada vistoria concluída, uma por pedido, um depois do outro:
  5,6 s de pedidos (não segurava a tela, mas ocupava a conexão, e
  cresce com cada vistoria feita). Agora é UM pedido para todas; quem
  for de fato gravar relê a própria OS logo antes.

  **E QUATRO ABAS PEDIAM EM FILA; AGORA PEDEM JUNTO** (feito no mesmo
  dia, sem SQL): a foto da Produção e a lista de ruas do Cadastro pelo
  `lerTabela`; os lotes de ruas (`carregarRuas`, no núcleo — vale para
  o Itinerário, a janela de OS e o Replay) e os lotes de OS das
  Etiquetas pelo `emLotes` do `src/paginas.js` (até 4 juntos, o
  resultado na ORDEM dos lotes). No `carregarRuas`, lote que falha
  fica fora do cache e **não segura mais os outros** (antes a leitura
  parava ali). A `v_carteira_foto` é view, e o `lerTabela` é "só para
  tabela ou view leve": entrou porque foi MEDIDA (240–470 ms por
  página). **Não passar view que relê a `execucao` por ele.**
  Teste: `teste_abas_juntas.js` (falhou em 7 antes, passa depois) e o
  grupo 8 do `teste_paginas.mjs` (duas sabotagens acusadas).
  **O que eu espero, e NÃO medi:** Produção ~1,5 s, Cadastro e
  Itinerário abaixo de 1 s, abertura perto de 1 s. Só a medida depois
  de publicar diz.

  **COMO MEDIR DE NOVO** (a ferramenta é a própria página): no Chrome
  dele, `performance.getEntriesByType('resource')` dá o começo, a
  duração e o `responseStatus` de cada pedido ao Supabase. **Pedido em
  andamento NÃO aparece** — só entra na lista quando termina; esperar
  "sem pedido novo há 1,5 s" fez o IDG parecer ter UM pedido de 190 ms,
  com o de 8 s ainda no ar. E trocar o `window.fetch` da página não
  enxerga nada: o site guarda o dele ao carregar.

  **EM QUAL NAVEGADOR EU CONSIGO MEDIR.** O painel do navegador do
  aplicativo do Claude que eu controlo fica no DESKTOP-RHSQNK7 (o
  outro computador dele); em casa ele vê um painel que NÃO é o meu —
  perdi quatro mensagens dele até entender isso (*"... eu to dentro do
  claude..."*). O cartão de login do painel recusa a tela do site
  ("não parece um login simples"). O que funcionou: o **Chrome dele
  pela extensão** (o de casa é o que tem a tela de 3440 de largura),
  abrindo a aba para ele digitar a senha. A sessão do site é por ABA
  (não passa de uma aba para outra) e sobrevive ao F5 na mesma aba.
  **Antes de pedir para ele achar um painel: conferir em qual
  computador o painel está.**

  **E cada aba relê tudo toda vez que é aberta** (ela é desmontada ao
  sair): não mexi, porque guardar dado de aba é o tipo de mudança que
  vira "número velho com cara de novo".

  **O `diag_idg()` RODADO POR ELE ÀS 14:34 CONFIRMA, E TRAZ A VIEW
  VIVA.** Para 01 e 02/01 (59 serviços): **10.609 ms na primeira vez,
  787 ms na segunda** — a conta inteira é a mesma qualquer que seja o
  período; o que muda é a `execucao` estar ou não na memória do banco.
  A `v_idg` viva é `v_execucao_final` + `isap_tss` + a busca da hora
  de inserção na `os_entrada` (uma por serviço) + `isap_excecao`, e a
  `v_idg_seguro` tem 20 colunas (a 20ª é `horas_transmissao`) com a
  trava do `pode_idg`. **O conserto (a fazer, com SQL): a tabela
  pronta, refeita pelo robô de execuções, lida pela MESMA
  `idg_periodo`, com a trava do `pode_idg` dentro da função** — o
  molde do `producao_pronta.sql`. O que muda no IDG durante o dia é
  só a régua (`isap_tss`) e as exceções, mexidas à mão: quem mexer
  nelas refaz a tabela.

  **PUBLICADO EM 02/01/2027, ~15h** *(Bryan, visto o resumo e a medida:
  "pode publicar se você acha que essa publicação já vai melhorar em
  algo")* — a abertura, a página parada, os pedaços e as quatro abas
  que pedem junto. Sem as "pessoas no mapa". Não há SQL. Voltar atrás
  é desfazer o commit (o anterior é o `9c1f8a0`). **Foi às 14:45,
  commit `c5fb682`** (`/versao.json` visto com 17:45:03 UTC); antes de
  enviar, o teste inteiro rodou na árvore EXATA do commit: 42 de 42.

  **MEDIDO DE NOVO DEPOIS DE PUBLICAR, no mesmo Chrome dele (~15h):**

  | Onde | Antes | Depois |
  |---|---|---|
  | Abrir (até a carteira na tela) | ~5 s | **~1,5 s** |
  | Pedidos da abertura | 56, o último aos 7,5 s | 28, o último aos 2,2 s |
  | Cadastro | 1,6 s | 0,7 s |
  | Itinerário | 2,5 s | 1,1 s |
  | Etiquetas | 2,4 s | 1,0 s |
  | Carteira | 1,6 s | ~1,0 s |
  | Produção | 3,4–4,6 s | 3,2 s |
  | IDG | 14 s | igual (é do banco — abaixo) |

  A observação das vistorias virou UM pedido, como previsto. **A
  Produção quase não melhorou, e a causa é minha:** pedir o TOTAL de
  linhas (`count=exact`) numa VIEW custa caro — a primeira página da
  `v_carteira_foto` levou 1.476 ms contra ~450 das outras. Eu tinha
  escrito aqui mesmo "o `lerTabela` é só para tabela ou view leve" e
  medido só o tempo das páginas, não o do total.

- **LEITURA QUE JÁ FOI FEITA UMA VEZ NÃO PERGUNTA O TOTAL DE NOVO**
  (`lerTabela(url,cab,{lembrar,aoPrimeira})`, 02/01/2027, feito depois
  da medida acima). Com `lembrar:"foto"` o navegador guarda quantas
  linhas vieram da última vez (`pt-linhas-foto`); na visita seguinte
  TODAS as páginas saem juntas, inclusive a primeira, sem pedir o
  total (até 8 juntas, teto de 60 páginas). Página pedida a mais volta
  vazia; se todas vierem cheias, a leitura continua em fila até o fim
  — nunca volta tabela pela metade. Na primeira visita do navegador é
  o caminho do total, como antes. E **a série do gráfico da Produção é
  pedida assim que a PRIMEIRA página da foto chega** (`aoPrimeira`: o
  piso da série é o primeiro dia da foto, que está na primeira
  página), em vez de esperar a foto inteira; se o piso final for
  outro, pede de novo. Grupo 9 do `teste_paginas.mjs` (falhou em 2
  antes) e o cenário P do `teste_abas_juntas.js` (sabotado sem o
  `lembrar`: acusou 3). **O que eu espero e NÃO medi: Produção perto
  de 1,5 s.** Só vale para a foto da Produção; as outras leituras do
  `lerTabela` são de tabela, onde o total é barato.

- **O QUE EU VI E O QUE NÃO VI.** Vi: o teste único inteiro (44 de
  44 de manhã; 45 de 45 às 14:05, com o `teste_abas_juntas.js`), com três testes novos (`teste_paginas.mjs`,
  `teste_abertura.js`, `teste_leveza.js`) que falhavam antes e passam
  depois; dezessete sabotagens, todas acusadas; e as medidas acima.
  **Não vi: nada disso com o banco dele, nem numa TV, nem no celular
  do vistoriador.** O que mais merece olho depois de publicar: o
  gráfico chegando no lugar guardado (primeira abertura: a altura é de
  reserva, 470), o pulso das Notas, e a TV.

## IDG — a conta sai pronta (02/01/2027)

- **A ABA IDG LÊ UMA TABELA QUE O ROBÔ DE EXECUÇÕES REFAZ TODA NOITE**
  (`sql/idg_pronta.sql`). É o conserto da lentidão de verdade medida
  em 02/01 (14 s para abrir; `idg_periodo` 8,3 s → cortada → 4,1 s), e
  o molde é o da Produção (`producao_pronta.sql`):
  - `idg_pronta`: cópia da `v_idg` VIVA, coluna por coluna (`CREATE
    TABLE … AS SELECT * FROM v_idg WITH NO DATA` — o arquivo não
    escreve a lista de colunas, então serve à view que estiver no
    banco). **Nenhuma regra do IDG foi copiada.**
  - `idg_refazer()`: só a chave de serviço; 120 s de limite próprio;
    `DELETE … WHERE true` + `INSERT … SELECT * FROM v_idg`; recusa
    trocar tabela cheia por vazia.
  - `idg_periodo(p_ini, p_fim)`: a MESMA que o site já chamava, mesma
    resposta e mesma ordem. Lê a tabela quando ela está valendo; senão
    a `v_idg_seguro`, como antes.
  - `idg_pronta_estado()`: de quando é a tabela e se está valendo —
    é o que a aba escreve no canto ("Conta feita às 00:34 de 02/01").

  **A TRAVA DO `pode_idg` CONTINUA NO BANCO, agora em dois lugares que
  têm de andar juntos:** a `v_idg_seguro` (como sempre) e a `ve_idg()`
  (a mesma pergunta numa função), que a regra de leitura da tabela, a
  `idg_periodo` e a `idg_pronta_estado` consultam. Quem não tem a
  caixinha enxerga 0 linhas da tabela, recebe `[]` da função e nulo do
  estado. **Mudando quem vê o IDG, mudar as duas.**

  **TABELA VELHA NÃO É USADA: ela vale por 36 HORAS depois de refeita**
  (`idg_pronta_vale()`, a regra num lugar só). Mais velha, ou vazia, a
  função volta a ler a view — devagar e certa. É o que faz a ordem não
  importar: rodar o SQL sem atualizar os robôs não congela o IDG, só o
  deixa rápido por 36 horas. E nesse caso a aba DIZ, em âmbar ("a conta
  pronta é de … e o robô não a refez — a aba está lendo direto do
  banco, mais devagar"): plano B que não fala esconde plano A quebrado.
  Uma noite de robô falhando = IDG lento a partir do meio-dia seguinte
  (e a faixa de robô parado acende pelo caminho de sempre).

  **QUEM REFAZ:** o `robo-execucoes`, no fim de cada rodada
  (`comum/idg.js`, ao lado das Reincidências e da Produção). Função
  ausente é uma linha no log; qualquer outra falha grita e a rodada
  sai com código 1. **A régua (`isap_tss`) e as exceções
  (`isap_excecao`) são mexidas à mão: quem mexer roda depois
  `SELECT idg_refazer();`** — senão a aba mostra a conta antiga até a
  madrugada. E se a `v_idg` ganhar ou perder coluna, rodar o
  `idg_pronta.sql` de novo (ele recria a tabela; o robô, vendo o
  formato diferente, manda fazer isso no log).

  **O QUE A TABELA NÃO ACOMPANHA DURANTE O DIA, e eu sei:** execução
  gravada fora do robô (o botão reserva de importar execuções do site
  não chama o refazer) e hora de inserção (`os_entrada`) que chegue
  depois da baixa — as duas entram na rodada da noite.

  **A CONFERÊNCIA MORA NO ARQUIVO, que é uma transação só:** guarda o
  que a conta de quem vê o IDG recebe pela VIEW (mês passado e este),
  enche a tabela, compara tabela e view linha a linha nos dois
  sentidos, troca a função e compara o que ela devolve com o "antes"
  (os mesmos serviços, na mesma ordem); confere que quem vê enxerga a
  tabela INTEIRA e quem não vê não enxerga nada; e ensaia a tabela de
  37 horas (envelhece a marca, estraga a tabela de propósito, exige
  que a resposta venha da view, refaz e devolve a marca). Falhando
  qualquer uma, nada fica. No Postgres local (banco em UTC, a `v_idg`
  e a `v_idg_seguro` VIVAS coladas do `diag_idg` dele, 40 mil
  passagens, 29.725 serviços): **dezoito sabotagens, todas recusadas
  sem deixar nada**; rodar de novo não muda nada; o desfazer volta à
  view. **Uma sabotagem minha não valia na primeira vez** ("outra
  ordem" num sub-SELECT que o `jsonb_agg … ORDER BY` reordenava); só
  mexendo no `ORDER BY` do próprio agregado ela acusou.

  **NO SITE** a única mudança é a linha "Conta feita às HH:MM de DD/MM"
  no canto do cabeçalho da aba (`lerEstadoIdg`, `data-idg-conta`, no
  `Idg.jsx`), na hora de SÃO PAULO. Banco sem o SQL, pergunta que
  falhou ou resposta nula: não escreve nada. `teste_idg_pronta.js`
  (cinco cenários; falhou em 6 antes; três sabotagens acusadas — hora
  do computador, falha virando aviso, velha aparecendo como boa).

  **ESCOLHAS MINHAS, ele não viu:** as 36 horas; a linha no canto e o
  texto dela; e a tabela inteira refeita a cada rodada (não só o mês).

  **RODADO POR ELE EM 02/01/2027, 15:19, E PASSOU NO BANCO DE VERDADE**
  (as quatro linhas coladas por ele): a tabela tem **145.979 serviços,
  iguais aos da `v_idg` linha a linha**; refazer levou **15,4 s** (o
  limite é 120); de 01/12 a 02/01, como a conta que vê o IDG, 8.957
  serviços, os mesmos da view e na mesma ordem — **pela view 10.578 ms,
  pela tabela 1.124 ms na primeira vez e 522 ms na segunda**; conta sem
  a caixinha enxerga 0 e recebe 0; e a tabela de 37 horas foi ignorada.
  A view sozinha passou dos 8 s de novo (10,6 s), como de manhã.

  **ELE PERGUNTOU SE PODE CONFIAR NO IDG** *("me preocupou você ter
  dito que com 14s ele parou")*. O que os 14 s eram: ESPERA, não número
  errado. O banco cortava o pedido aos 8 s e não devolvia NADA; o site
  esperava 2 s e pedia de novo, e aí vinha a resposta inteira. A
  `idg_periodo` devolve o período num pedido só — ou vem tudo ou não
  vem nada; a tela nunca mostrou índice feito de meia resposta. E a
  conferência acima comparou os 145.979 serviços um a um. **O que a
  tabela NÃO muda é a diferença conhecida para o número da Sabesp**
  (quem entra na conta — ver "IDG / ISAP": novembro, eles 81,51 e nós
  ~85): isso é regra, não velocidade.

  **PUBLICADO EM 02/01/2027, ~15h40** *(Bryan, colado o resultado:
  "Pode publicar")* — no site, a linha "Conta feita às…" e a correção
  da Produção (a leitura que não pergunta o total de novo); nos robôs,
  o `comum/idg.js` chamado no fim da rodada de execuções. Sem as
  "pessoas no mapa". Voltar atrás no site é desfazer o commit (o
  anterior é o `c5fb682`); nos robôs, o anterior é o `a33eca9`; no
  banco, o DESFAZER do fim do `idg_pronta.sql`.

  **O QUE CONTINUA SEM SER VISTO:** a aba IDG abrindo de manhã cedo com
  o banco frio (a medida que importa); a rodada das 00:30 refazendo a
  tabela sozinha — a prova é a linha do canto da aba dizer "Conta feita
  às 00:4x" do dia; e a Produção depois da correção (espero ~1,5 s, não
  medi). **A tabela feita pelo SQL vale até ~03:20 de 04/01**: se a
  nuvem não for atualizada (`git pull`) antes da rodada de 03/01 ou
  04/01, a aba volta a ler a view e avisa em âmbar. **Enquanto o SQL
  roda de novo (ele derruba e recria a tabela), quem abrir a aba IDG
  naqueles segundos espera ou leva "o banco demorou".**

## Saúde do banco e cópia de segurança

- **O RETRATO DE 30/12/2026, 16:53** (consulta rodada por ele; **plano
  Pro**): o banco ocupa **715,6 MB** (Postgres 17.6) e as fotos **1,84 GB
  em 22 mil arquivos**. O Pro inclui 8 GB de banco e 100 GB de arquivos
  por projeto, e passar disso é cobrado, não trava (página de preços do
  Supabase, lida no mesmo dia). **No plano gratuito (500 MB) o banco já
  não caberia.** As maiores: `execucao` 220 MB (os índices pesam mais que
  o dado: 117 contra 103 — são os de busca por pedaço de texto),
  `exec_coordenada` 146, `ligacao` 97, `pendente_diario_os` 55,
  `exec_recurso` 46. Fotos: `analise-fotos` 858 MB, `convias-fotos` 626,
  `fotos` (o sistema que dorme) 196, `vistoria-fotos` 164.

  **Quem cresce depressa são as FOTOS, não o banco.** O banco ganha umas
  dezenas de MB por mês (conta de padaria minha: ~14 mil baixas e ~30 mil
  linhas de foto da carteira por mês); as fotos passaram de 1,5 GB em
  cerca de um mês de análise, CONVIAS e vistoria. O número de verdade
  sai do `historico.csv` da cópia (abaixo) depois de algumas semanas.

- **O SUPABASE FAZ CÓPIA DO BANCO, NÃO DAS FOTOS.** No Pro: uma cópia do
  banco por dia, guardada 7 dias, dentro do próprio Supabase. **As fotos
  não entram** — o banco só guarda a lista (`storage.objects`); os
  arquivos moram em outro lugar e nenhuma cópia deles os traz de volta
  (documentação deles, "Database Backups", lida em 30/12/2026). As
  fotos da vistoria saem do celular do vistoriador e não existem em
  mais lugar nenhum.

- **A CÓPIA NOSSA RODA NA NUVEM, TODA NOITE ÀS 03:05** (30/12/2026;
  *Bryan: "pode fazer a 5 e a 6"*). Mora no repositório dos robôs:
  `comum/copia.js` (o trabalho), `nuvem/copia_cron.sh` (a rodada) e
  `nuvem/copia_agendar.sh` (prepara, liga, `ver`, `testar`, `banco`,
  `senha`, `parar`). Guarda em `~/copias-pendente`, FORA da pasta dos
  robôs. Cada rodada:
  1. baixa as **fotos** que ainda não tem — toda noite, só as novas;
     nunca apaga foto guardada (a que sumiu do Supabase continua na
     cópia; a que mudou de tamanho é baixada de novo e a antiga fica
     com outro nome);
  2. faz a cópia do **banco** quando a última boa tem 7 dias ou mais
     (`pg_dump`, formato próprio do Postgres). Ficam as 5 mais novas e
     a primeira de cada mês, por 12 meses;
  3. escreve uma linha no `historico.csv` (tamanho do banco, das fotos,
     disco livre) — é de onde sai o "quanto cresce por mês"
     (`copia_agendar.sh ver`).

  **A CÓPIA É CONFERIDA, e cópia que não passa NÃO apaga as antigas.**
  Ela é aberta inteira e as linhas de cada tabela são contadas de
  dentro do arquivo. Não serve se: não abre até o fim; falta ou veio
  vazia uma tabela essencial (`execucao`, `os_entrada`, `perfis`,
  `auth.users`); ou uma tabela que só cresce caiu para menos da metade
  da cópia anterior. Aí ela fica guardada como `.suspeita`, a rodada
  sai com problema e nenhuma cópia boa é apagada — o caso de alguém
  apagar dado no banco é justamente o que a cópia existe para cobrir.

  **A SENHA QUE FICA NA NUVEM É DE UMA CONTA QUE SÓ LÊ** (`copia_leitor`:
  lê tudo passando por cima das regras de leitura, e as transações dela
  nascem só-leitura; é a receita da documentação do Supabase para
  `pg_dump`). A senha é sorteada na nuvem, vai para o `nuvem/copia.env`
  (fora do Git, só o dono lê) e para o comando que ele cola no SQL
  Editor. **Não é a senha do banco.** O que eu sei que fica frouxo: a
  conta lê TUDO, inclusive a tabela de logins (senhas embaralhadas), e a
  senha dela aparece na tela da nuvem e no histórico do SQL Editor.
  Para aposentar: `REVOKE pg_read_all_data FROM copia_leitor; DROP ROLE
  copia_leitor;`.

  **A conexão é pelo "Session pooler"** (porta 5432). A conexão direta
  só funciona por IPv6 e a de porta 6543 não serve para `pg_dump` — o
  preparo recusa as duas e diz qual escolher. **O `pg_dump` tem de ser
  da versão do banco ou mais novo** (17): o `copia_agendar.sh` instala só
  o programa de cópia, pelo repositório oficial do Postgres.

  **O DISCO DA NUVEM É O DOS ROBÔS.** Abaixo de 5 GB livres
  (`COPIA_RESERVA_GB`) a cópia para e avisa, em vez de encher o disco.
  Como as fotos crescem mais de 1 GB por mês, **um dia esse aviso chega**
  — e a saída é disco maior, apagar foto antiga da cópia ou mandar a
  cópia para outro lugar. Decisão dele quando chegar.

  **SE A CÓPIA PARAR, SÓ O ADMINISTRADOR É AVISADO.** Ela bate o ponto
  como os robôs (`robo_batida`, robô `copia`; a tolerância eram 3 dias
  e desde 01/01/2027 são 54 horas — ver "OS TRÊS CONSERTOS", abaixo). No
  site (`SO_ADMIN` e `paradosPara`, no `src/robos.js`): quem não é admin
  não vê faixa nenhuma por causa dela, o admin vê uma linha à parte
  dizendo que o site funciona normalmente, e a TV não a conta. **Robô
  novo que não deixa nada desatualizado na tela entra no `SO_ADMIN`.**

  **Por que 03:05:** longe das 00:30 (execuções), dos :50 (pendente) e
  das 08:30 (resumo). O `pg_dump` só segura quem quer TRUNCATE ou mudar
  tabela; as rotinas de hoje usam DELETE (`pendente_trocar`,
  `producao_dia_refazer`, `reincidencias_refazer`), então nenhuma espera
  por ele. Só o caminho antigo de três passos (`limpar_pendente`, que é
  TRUNCATE) esperaria.

  **PUBLICADO EM 30/12/2026, 17:31** *(Bryan, visto o resumo e avisado
  das escolhas: "pode")* — os arquivos nos robôs e o aviso só para
  admin no site. **PUBLICADO NÃO É LIGADO:** a cópia só começa quando
  ele rodar `bash nuvem/copia_agendar.sh` na nuvem e colar o SQL da
  conta que só lê. Enquanto o `copia_agendar.sh ver` não mostrar uma
  rodada boa, as fotos continuam sem cópia. "Pode" não decide nenhuma
  das escolhas abaixo. Voltar atrás no site é desfazer o commit (o
  anterior é o `fddc080`); nos robôs, `copia_agendar.sh parar`.

  **LIGADA EM 30/12/2026, 17:40, e o TESTE passou no Supabase de
  verdade.** Ele rodou o `copia_agendar.sh` na nuvem: o `pg_dump` 17
  está instalado, a `copia_leitor` entrou pelo Session pooler
  (`aws-0-us-east-2`, porta 5432), o teste leu o banco (714,6 MB) e a
  lista das fotos (22.004, 1.842,5 MB) e baixou a foto de teste. **O
  disco da nuvem tem 92 GB livres** — as fotos cabem por anos, o aviso
  dos 5 GB está longe. A agenda das 03:05 ficou gravada e a primeira
  rodada começou em segundo plano. **O que AINDA não vi: essa primeira
  rodada terminar** — o `pg_dump` do banco inteiro (o teste só lê
  tamanhos e listas; esquema que a conta não consiga copiar só aparece
  aqui), a conferência da cópia e as 22 mil fotos. Só o
  `copia_agendar.sh ver` com uma rodada boa fecha isso.

  **A PRIMEIRA RODADA TERMINOU BEM (visto às 19:40, pelo `ver` que ele
  colou): `FIM ✓ cópia de segurança em dia`.** O banco inteiro foi
  copiado e passou na conferência — `banco_2026-12-30.dump`, **46,2 MB**
  (os 714,6 MB do banco, compactados), com 240.942 linhas na
  `execucao`. As **22.004 fotos baixaram, nenhuma faltou** (1.842,5 MB).
  Nenhum esquema precisou ser tirado (`COPIA_SEM_ESQUEMAS` ficou vazio)
  e nenhuma cópia saiu suspeita. Sobraram 90 GB de disco. **O `ver` diz
  "Fotos guardadas: 1.909 MB" contra 1.842,5 MB baixados e isso não é
  foto a mais:** ele mede o espaço ocupado no disco (`du`), que
  arredonda cada arquivo para cima. **Quanto a rodada levou eu não
  sei** — o `ver` mostra só a hora em que começou (17:39); menos de
  duas horas. **O que continua sem ser visto:** a rodada das 03:05
  rodando sozinha pela agenda (esta foi disparada pelo `ligar`), a
  segunda cópia do banco daqui a 7 dias com a comparação contra a
  primeira, e voltar uma cópia para dentro de um projeto do Supabase.

  **No painel novo do Supabase o Session pooler fica em Connect → aba
  "Direct" (Connection string) → método "Session pooler"** — eu tinha
  mandado procurar direto em "Connect" e ele não achou. O endereço vem
  com `[YOUR-DATABASE-PASSWORD]`; o preparo aceita assim.

  **A senha da `copia_leitor` foi colada na conversa** (ele colou a
  tela do preparo, que traz o SQL com ela). É a conta que só lê;
  recomendei trocar com `copia_agendar.sh senha` depois da primeira
  rodada. **ELE DECIDIU NÃO TROCAR** *(Bryan, 30/12/2026, 19:44: "não
  quero trocar a senha não, pode deixar assim")* — não voltar a
  insistir; se um dia quiser, o comando é o mesmo. **O preparo imprime a senha na mesma tela em que pede para
  colar o SQL — quem cola a tela para pedir ajuda cola a senha junto;**
  vale o preparo avisar isso em cima do SQL.

  **AS DUAS PRIMEIRAS RODADAS SOZINHAS FALHARAM (31/12 e 01/01, 03:05),
  E EU NÃO SEI AINDA POR QUÊ.** *(Bryan, 01/01/2027, 09:58, só com a
  print do quadro de robôs do Admin.)* O erro das duas: `password
  authentication failed for user "copia_leitor"`, vindo do pooler do
  Supabase — a mesma senha, o mesmo arquivo e o mesmo programa que
  funcionaram em 30/12 (17:40 o teste, 19:33 o fim da primeira rodada).
  O caminho da agenda e o do `ligar` são o mesmo `copia_cron.sh`; a
  senha é só letras e números; o `copia.env` só é reescrito pelo
  `preparar`. **O site dizia "em dia" porque a tolerância é de 3 dias**
  — o aviso só acenderia em 02/01 à noite; quem mostrou foi a coluna
  "última tentativa" do quadro. As fotos de 31/12 e 01/01 ficaram sem
  cópia até a rodada seguinte que passar.

  Duas causas possíveis: (1) **o pooler recusa a senha certa** — a
  documentação do Supabase ("FATAL: Password authentication failed" e
  "…after rotating database password", lidas em 01/01/2027) diz que o
  pooler compartilhado guarda por um tempo a conferência de senha de
  cada conta e manda "retry with bounded retries"; ela fala disso logo
  depois de TROCAR a senha, não de madrugada, então é suspeita, não
  diagnóstico; (2) **a senha do banco não é mais a do `copia.env`**
  (alguém rodou de novo o SQL de uma tela antiga, ou o preparo).

  O que mudou (commit `994be21` dos robôs): **a rodada insiste quando o
  erro é de senha** — até 4 tentativas, 20 s entre elas
  (`comTentativas`, no `comum/copia.js`); erro de rede continua falhando
  na hora. O limite existe porque 10 recusas em 150 s fazem o pooler
  bloquear o endereço por 2 minutos (documentação deles). **O registro
  diz qual das duas causas foi:** "recusou a senha N vez(es) e aceitou
  a MESMA senha na Nª tentativa" é a (1); "recusou … em 4 tentativas …
  refaça: copia_agendar.sh senha" é a (2). O teste de conexão do
  preparo passou a ser uma chamada só (quem insiste é o programa), e o
  preparo avisa, em cima do SQL, para não copiar aquela parte da tela.
  Teste: seção 9b do `teste_copia.js` (com um `psql` de mentira que
  recusa as N primeiras vezes), dez sabotagens acusadas, e o ensaio
  inteiro no Postgres local passando. **Não vi: nada disso no Supabase.**

  **RODADO POR ELE EM 01/01/2027, 13:34, COM A VERSÃO QUE INSISTE: O
  SUPABASE RECUSOU A SENHA NAS 4 TENTATIVAS, ao longo de 60 s.** É a
  causa (2): a senha guardada na nuvem não é a que o banco aceita. A
  (1) fica descartada — a documentação do Supabase ("Managing existing
  sessions and pooler caching after database password rotation", lida
  no mesmo dia) diz que a entrada compartilhada refaz a conferência da
  senha a cada tentativa de entrar, e em até 15 s com movimento; quatro
  tentativas em um minuto passariam. **COMO as duas ficaram diferentes
  eu NÃO SEI:** nada nosso troca a senha depois do preparo (o
  `copia.env` só é escrito pelo `preparar`; o SQL da conta só roda
  quando ele cola). A data do `copia.env` diz de que lado mudou: igual
  à do preparo (30/12, 17:3x) = mudou no banco; mais nova = alguém
  refez o preparo na nuvem sem rodar o SQL. **Olhar a data ANTES de
  refazer a senha** — o preparo guarda o arquivo antigo com `cp`, que
  troca a data. O conserto é `copia_agendar.sh senha` (pede de novo o
  endereço do Session pooler; aceita
  `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-0-us-east-2.pooler.supabase.com:5432/postgres`).
  **Se voltar a falhar com a senha recém-feita, a causa é do lado do
  Supabase e o caminho da cópia tem de mudar.** E ficou à vista um
  buraco do aviso: duas noites de falha não acenderam nada (tolerância
  de 3 dias); quem mostrou foi a coluna "última tentativa" do Admin.

  **A CAUSA, VISTA ÀS 17:50 DE 01/01/2027: O PREPARO DA SENHA FOI
  RODADO DE NOVO EM 30/12 ÀS 19:43 E O SQL NÃO FOI COLADO.** A data do
  `copia.env` (lida antes de refazer) era 30/12 19:43, com um
  `copia.env.bak-2026-12-301943` ao lado — um minuto antes de ele
  dizer "não quero trocar a senha não". **O defeito é do script, e é
  meu:** o `preparar` sorteia a senha e a grava no `copia.env` ANTES de
  o SQL ser rodado; quem desiste no meio deixa a nuvem com uma senha
  que o banco nunca recebeu, e nada avisa até as 03:05. O conserto
  está abaixo ("OS TRÊS CONSERTOS"). **Ele refez a senha às
  17:3x e a cópia voltou:** `FIM ✓`, 161 fotos baixadas (39,7 MB),
  nenhuma faltou — as de 31/12 e 01/01 estão copiadas. E o log trouxe
  "recusou a senha 1 vez e aceitou a MESMA senha na 2ª tentativa": é o
  caso da documentação (logo depois de TROCAR a senha a entrada
  compartilhada ainda recusa por alguns segundos), e a insistência do
  `994be21` fez o trabalho dela no Supabase de verdade. **O que
  continua sem ser visto: uma rodada das 03:05 passando sozinha** (a de
  02/01 é a primeira que pode) e o quadro do Admin voltando a mostrar
  rodada boa.

  **OS TRÊS CONSERTOS (01/01/2027, 18:16).** *(Bryan, lidas as três
  propostas — senha só troca depois de aceita, aviso mais cedo, e
  publicar o "JWT expired" do quadro dos robôs: "Faz".)* Os dois
  primeiros são o commit `a33eca9` do repositório dos robôs (o anterior
  é o `994be21`); o terceiro é do site. Não há SQL.

  1. **A SENHA NOVA SÓ VALE DEPOIS DE O BANCO ACEITÁ-LA.** O preparo
     (`copia_agendar.sh senha`, ou o `ligar` na primeira vez) sorteia a
     senha e a deixa À ESPERA no `nuvem/copia.env.nova`. O
     `copia.env`, que é a senha que está valendo, não é tocado. Depois
     do Enter o teste prova a NOVA primeiro (`copia.js testar-nova`):
     aceita, ela vira o `copia.env` e o arquivo de antes fica guardado
     ao lado COM A DATA QUE TINHA (`promoverPendente`; foi a data do
     arquivo que contou a história em 01/01, e um `cp` comum a apaga);
     recusada, prova a de antes e diz "o SQL não foi rodado, nada
     mudou". **E a rodada de toda noite prova a guardada primeiro; só
     se ela for recusada tenta a que está à espera, e a adota se
     entrar** — é o caso de o SQL ter sido rodado e a janela fechada
     antes do Enter. A segunda da fila ganha só 2 tentativas: 4 + 2
     fica longe das 10 recusas em 150 s que fazem o Supabase bloquear
     o endereço. Erro de rede não prova a outra senha. O `senha`
     mantém o endereço guardado com um Enter (não pede o Session
     pooler de novo), e o `ver` avisa quando há senha à espera.
     **As duas senhas nunca vão para o registro.**
  2. **O AVISO DA CÓPIA VEM NA SEGUNDA NOITE RUIM, não depois de 3
     dias.** A tolerância que a cópia manda na batida foi de 4.320 para
     **3.240 minutos (54 h)** — `TOLERANCIA`, no `nuvem/copia_cron.sh`.
     A rodada é uma por noite, às 03:05: uma noite ruim cabe (entre
     duas rodadas boas passam 48 h mais o que a rodada levar) e duas
     acendem o aviso perto das 09h da segunda manhã. **A regra continua
     no banco, num lugar só** (`atrasado`): o site e o vigia do
     Telegram seguem sozinhos, e o aviso continua só para o
     administrador (`SO_ADMIN`). Não mexi no site para isso. **O número
     novo só chega ao banco na primeira rodada depois de ele atualizar
     a nuvem** (cada batida, boa ou ruim, regrava a tolerância).
     Baixar mais que ~50 h faria UMA noite ruim acusar; o teste trava
     os dois lados.
  3. **O "JWT expired" do quadro dos robôs foi publicado** (ver "Robô
     parado avisa", no começo deste arquivo) — sozinho: a camada das
     pessoas no mapa continua fora (`Mapa.jsx`, `equipesMapa.js`, o
     `rastreio`), e a linha do `App.jsx` que a liga também.

  **O `.gitignore` dos robôs NÃO cobria o arquivo à espera nem as
  guardas** (`copia.env.nova`, `copia.env.bak-…`: a regra era `*.env`,
  e nenhum dos dois termina assim). As guardas já existiam na nuvem
  desde 30/12, fora do Git só porque ninguém as adicionou. Entrou a
  linha `nuvem/copia.env*` no mesmo commit.

  **O que eu vi e o que não vi.** Vi: as contas e a rodada com um
  `psql` de mentira que só aceita UMA senha (seção 9c do
  `teste_copia.js`, vista falhar antes); o script de verdade de ponta a
  ponta com banco de mentira (9c2: primeira vez, SQL não rodado, SQL
  rodado depois, caminho feliz, `ver`); o `ligar` com agenda de
  mentira; dezenove sabotagens, todas acusadas — entre elas "o preparo
  grava direto no copia.env", que é o defeito de 30/12 (acusou 6); e o
  ensaio inteiro da cópia no Postgres local passando. **Não vi: nada
  disso na nuvem nem no Supabase** — em especial uma troca de senha de
  verdade pelo caminho novo (a próxima vez que ele rodar o `senha`) e
  o aviso acendendo na segunda manhã (só acontece se a cópia falhar
  duas noites).

  **NA NUVEM DESDE 01/01/2027, 20:17, E O TESTE PASSOU COM O CÓDIGO
  NOVO** (colado por ele: `994be21..a33eca9`, depois `TESTE OK`): a
  senha guardada entrou de primeira pelo Session pooler, sem recusa;
  banco 717,2 MB; as 22.165 fotos já guardadas, nenhuma a baixar; 90,2
  GB livres. Isso prova o caminho comum (senha guardada, nada à
  espera). **Continua sem ser visto:** uma troca de senha pelo caminho
  novo, a rodada das 03:05 de 02/01 sozinha (é ela que grava as 54 h
  no banco), e o quadro do Admin mostrando rodada boa.

  **Escolhas minhas, ele ainda não viu:** as 54 horas; a rodada da
  noite adotar sozinha a senha à espera; o `senha` manter o endereço
  com um Enter; fotos toda noite e banco por
  semana; quantas cópias ficam; os 5 GB de reserva; e guardar só na nuvem (são dois lugares, Supabase e nuvem — um
  terceiro, como o Google Drive, eu não fiz).

  **O QUE EU VI E O QUE NÃO VI.** Vi: as contas (38 verificações) e o
  ensaio inteiro num Postgres local (`node comum/teste_copia.js` com
  `COPIA_TESTE_HOST`): copiar com a conta que só lê uma tabela com
  regra de leitura por linha, conferir, baixar fotos de um servidor de
  mentira (uma falhando uma vez, uma vindo com tamanho errado, uma com
  nome `../../`), o banco perdendo dado e a cópia virando suspeita, o
  disco abaixo da reserva, e **voltar a cópia num banco vazio com as
  mesmas linhas, tabela por tabela**. Quinze sabotagens, todas acusadas.
  O preparo e o `ligar` rodaram aqui com agenda de mentira; o SQL da
  conta rodou duas vezes sem erro e a conta não conseguiu apagar.
  No site: o filtro do aviso sabotado ("a cópia avisa todo mundo")
  acusou 2 na conta, 2 na tela e 1 na TV; o teste inteiro passou (38
  de 38).
  **Não vi: nada disso no Supabase** — a instalação do `pg_dump` 17 na
  nuvem (o endereço do repositório do Postgres é bloqueado daqui), a
  conta `copia_leitor` entrando pelo pooler, o `pg_dump` do banco de
  verdade (esquema interno do Supabase que a conta não consiga ler faz
  a cópia falhar — o `COPIA_SEM_ESQUEMAS` do `copia.env` tira o esquema
  sem mexer em código), quanto tempo leva, quanto disco a nuvem tem, e
  **voltar uma cópia para dentro de um projeto do Supabase**, que nunca
  foi ensaiado. O ensaio foi em Postgres 16; o banco dele é 17.

## Equipes no mapa em tempo real (piloto: receptor e camada do mapa escritos, nada no ar)

- **ELE QUER VER AS EQUIPES NO MAPA, "COMO O LIFE360".** *(Bryan,
  30/12/2026: "colocarmos no celular de todas as equipes o nosso
  aplicativo, criarmos login para cada um e monitorarmos eles pelo
  mapa... mostrar no mapa em tempo real onde estão"; e depois: "os
  celulares são da empresa e são android".)* Nasceu da conferência das
  baixas de "imóvel fechado" das motos no mesmo dia (134 de 736 baixas
  medidas com o celular a 500 m ou mais do imóvel).

  **PELO SITE NÃO DÁ:** página de navegador só recebe a localização com
  a tela acesa e a aba aberta; com o celular no bolso, para. Quem
  consegue é aplicativo instalado com permissão de localização "o tempo
  todo". O caminho proposto é um aplicativo rastreador pronto mandando
  a posição para o nosso banco (o Traccar Client, gratuito e de código
  aberto, foi o que eu olhei), e do nosso lado um receptor pequeno e
  uma camada no mapa. Aplicativo próprio só se o piloto provar.

  **O que eu já sei que pesa:** Android fecha aplicativo em segundo
  plano para poupar bateria (o mapa tem de dizer "sem sinal há N min");
  uma posição por minuto de 40 celulares são ~700 mil linhas por mês,
  então guarda-se pouco e apaga-se o antigo; e rastrear funcionário
  pede regra escrita e ciência de cada um, só no horário de trabalho —
  celular da empresa facilita, não dispensa. **Nada foi construído nem
  testado num celular.** *(Isto era de 30/12 à tarde; o que veio depois
  está abaixo.)*

- **O PILOTO COMEÇA PELO CELULAR PESSOAL DELE** *(Bryan, 30/12/2026,
  23:13: "vamos usar meu celular pessoal de teste, também é android")*.
  A primeira etapa é só provar o caminho celular → banco; **o mapa no
  site ainda não existe** e só vem depois de uma posição chegar.

  **AS PEÇAS (escritas e testadas aqui; NÃO publicadas, NÃO rodadas no
  banco dele):**
  - `supabase/functions/rastreio/index.ts` — o RECEPTOR, uma função do
    Supabase (Edge Function). É a primeira do projeto: quem a põe no ar
    é ele, colando o arquivo no painel (Edge Functions → Deploy a new
    function → Via Editor) e **desligando o "Verify JWT"** (o celular
    não manda login). Mudou o arquivo, colar de novo: o painel não lê o
    repositório. Abrir o endereço dela no navegador responde se a chave
    e o banco estão ligados (`"banco":"ok"`), e diz qual dos dois falta.
  - `sql/rastreio.sql` — `rastreio_aparelho`, `rastreio_posicao`,
    `rastreio_bruto` (os últimos 200 envios como chegaram, sem o
    código) e as rotinas. **Gravar é só da chave de serviço**
    (`rastreio_receber`); **ler é só de administrador**
    (`rastreio_agora`, `rastreio_trajeto`, `rastreio_ver`). As três
    tabelas são fechadas a toda conta. Guarda 30 dias.
  - `scripts/teste_rastreio.mjs` — o receptor sem Supabase (71
    verificações; entra sozinho no `npm test`).

  **POR QUE FUNÇÃO DO SUPABASE, e não o banco direto nem a Vercel.**
  O banco direto (PostgREST) é rígido demais: ele casa o envio com os
  nomes dos argumentos, e o aplicativo mudou de formato duas vezes em
  18 meses. A Vercel (onde já mora o `api/ouvidoria.js`) serviria, mas
  40 celulares a um envio por minuto são ~600 mil chamadas por mês, e o
  plano de lá eu não sei; o Supabase Pro inclui 2 milhões. E na função
  a chave de serviço já vem do próprio Supabase: **nenhuma rotina nova
  fica aberta ao anônimo e nenhuma chave é copiada à mão.**

  **O CÓDIGO DO APARELHO É A SENHA DELE.** 12 letras e números, criado
  por `rastreio_novo_aparelho('nome')`, mostrado UMA vez; no banco fica
  só o embaralhado (sha256). Vai no campo "Device identifier" do
  aplicativo. Chamar de novo com o mesmo nome TROCA o código (o antigo
  para de valer) — é a saída para código perdido ou celular trocado.
  O `rastreio_bruto` e o log nunca guardam o código (`mascarar`).
  **Rodar o `rastreio.sql` de novo não troca código nenhum.**

  **O APLICATIVO É O TRACCAR CLIENT, MAS O RECEPTOR NÃO DEPENDE DELE.**
  Pesquisado em 30/12/2026 (fórum do Traccar): até a versão 8 ele
  mandava os dados na consulta do endereço; a 9 (2025) passou a mandar
  JSON (`{location:{timestamp, coords{...}, battery{...}}, device_id}`,
  velocidade em m/s, bateria de 0 a 1); a 10 (fim de 2026) é outra
  reescrita, e um relato diz que voltou à consulta. **Eu não sei o que
  a versão da loja manda hoje** — por isso o receptor aceita os dois,
  mais OwnTracks e JSON plano (GPSLogger), e guarda o envio cru. Há
  relatos de o Android matar o serviço do aplicativo depois de parado
  (Xiaomi); se acontecer no celular dele, o plano B é outro aplicativo,
  sem mexer no nosso lado.

  **UNIDADES, que cada formato manda diferente:** o banco guarda
  velocidade em m/s e bateria de 0 a 100. Traccar 9: m/s e 0–1.
  Protocolo antigo: `speed` em NÓS. OwnTracks: km/h. Ponto com hora no
  futuro (mais de 10 min) ou com mais de 7 dias é recusado; zero-zero
  também; o mesmo ponto reenviado não entra duas vezes (a chave é
  aparelho + hora).

  **O que eu vi e o que não vi.** Vi: o receptor (71 verificações, dez
  sabotagens — nove acusadas; a décima, "banco fora vira 200", não
  muda o resultado porque há uma segunda trava logo abaixo); o SQL num
  Postgres local com 18 sabotagens, todas recusadas sem deixar nada; e
  **o caminho inteiro de mentira** — o mesmo arquivo rodando no Deno
  2.9, um PostgREST 13 de verdade e o Postgres: envio em cada formato
  gravado, repetido reconhecido, código errado 403, e o anônimo barrado
  nas rotinas e nas tabelas. **Não vi: nada disso no Supabase** — o
  painel (os passos vêm da documentação, lida em 30/12), se a função
  recebe `SUPABASE_SERVICE_ROLE_KEY` (ela também tenta a
  `SUPABASE_SECRET_KEYS`), o que o Traccar da loja manda, e se o
  celular dele continua mandando com a tela apagada. O `auth.uid()` do
  meu banco de teste quebrava com a variável vazia (o do Supabase tem
  `nullif`); corrigi o de teste, não o arquivo.

  **A PRIMEIRA RODADA DELE FALHOU, E O DEFEITO ERA DO ENSAIO, NÃO DA
  ROTINA (31/12/2026, 00:01).** O ensaio grava dois pontos, de "há 3
  minutos" e "há 2 minutos", e exigia ao menos um "de hoje"; rodado um
  minuto depois da meia-noite, os dois eram de 30/12 e a rotina, certa,
  respondia zero. Eu tinha previsto um ponto de cada lado da meia-noite
  (`IN (1, 2)`) e não os dois antes. Nada ficou criado no banco dele (o
  arquivo é uma transação só). O conserto: o que se espera é CONTADO no
  próprio ensaio, pelo dia de São Paulo de cada ponto, e a conta é
  exata. E o ensaio ganhou um ponto fixo do FIM DE ONTEM (23:59:30 de
  São Paulo, que já é "hoje" em UTC), mais o trajeto conferido dia a dia
  (a véspera e o dia seguinte têm de vir vazios) — porque, de dia, com
  os dois pontos em "hoje", uma rotina que contasse tudo ou usasse o dia
  de Londres passava calada; e o trajeto sem o fim do dia passava a
  qualquer hora. Reproduzido aqui deslocando os pontos (os dois ontem,
  um de cada lado, os dois hoje): seis sabotagens da conta do dia, todas
  acusadas nos três cenários, e as 18 antigas continuam recusadas.
  **Ensaio que grava "há N minutos" e depois pergunta "de hoje" depende
  da hora em que é rodado — todo ensaio com data precisa de um caso de
  cada lado da meia-noite, montado, não esperado.**

  **A ÚNICA FUNÇÃO, POR ENQUANTO, É MOSTRAR NO MAPA ONDE CADA CELULAR
  ESTÁ.** *(Bryan, 31/12/2026, 00:28: "não quero nada demais, quero
  apenas que mostre no nosso mapa onde estão as pessoas com o app no
  celular, é muito complicado isso? por enquanto essa será a única
  função".)* Eu vinha falando em trajeto do dia e ia esperar a primeira
  posição chegar para começar o mapa; ele quer o ponto no mapa e mais
  nada. **Não acrescentar trajeto, histórico, alerta nem relatório sem
  ele pedir** — a `rastreio_trajeto` existe no banco e a tela não a
  usa.

  **A CAMADA ESTÁ ESCRITA (não publicada):** na aba Mapa, cada celular
  é um ponto azul com aro branco e o nome ao lado, maior que o ponto de
  um serviço, e um painel "Pessoas" em cima da coluna da direita com
  cada um, há quanto tempo mandou e a hora ("há 2 min · 00:33"), um
  link "Maps ↗" e a caixinha "no mapa" (`mapa-pessoas`). Clicar no nome
  leva o mapa até a pessoa. A conta é o `src/equipesMapa.js` (roda
  sozinha: `node scripts/teste_equipes_mapa.mjs`); a tela está no
  `Mapa.jsx` (`lerEquipes`, `data-pessoas`).
  - **Só administrador**, e a trava é do banco (`rastreio_agora`); o
    site nem pergunta para outra conta. Se ele quiser que o Walber ou o
    Yuri vejam, é caixinha nova + mexer na rotina.
  - **Pergunta de 30 em 30 segundos**, por GET, só com a aba à vista. O
    relógio dos "há N min" é o do BANCO, não o do computador.
  - **Até 10 minutos é "ao vivo"; até uma hora o ponto fica apagado;
    depois é "sem sinal"** (`AO_VIVO_MIN`, `SEM_SINAL_MIN`). Números
    meus: eu não sei de quanto em quanto o aplicativo manda.
  - **Quem está FORA do desenho do polo não ganha ponto, mas fica na
    lista** ("fora da área do mapa"), com o link do Google Maps — o
    celular de teste pode estar na casa dele. Quem nunca mandou aparece
    como "ainda não mandou posição".
  - **Sem o SQL, sem permissão ou sem aparelho cadastrado o mapa fica
    como era**, e o site pergunta uma vez só. **Falha de leitura não
    apaga ninguém:** os pontos da última leitura ficam e o painel diz
    que não conseguiu ler.
  - **Só na aba Mapa.** Na TV e nas outras telas não aparece.

  Conferido: a conta (37 verificações; sabotada de três jeitos, acusou
  8) e a tela num navegador com banco de mentira
  (`teste_equipes_mapa.js`, sete cenários; seis sabotagens — conta
  comum perguntando, falha apagando as pessoas, insistir sem a rotina,
  ponto sem tamanho de tela, desenhar quem está fora do polo —, todas
  acusadas). **Não vi: uma posição de verdade no mapa.** Se o ponto
  cair deslocado, o suspeito é o GPS do celular (a precisão aparece
  passando o mouse), não a projeção — é a mesma dos pinos dos serviços.

  **O QUE FALTA, na ordem:** (1) ele rodar o SQL, pôr a função no ar e
  configurar o aplicativo; (2) olhar `SELECT * FROM rastreio_ver();` e,
  se vier vazio, o `rastreio_bruto`; (3) publicar a camada do mapa, quando ele
  mandar; (4) regra escrita e ciência das equipes antes de qualquer
  celular que não seja o dele.

## Robôs

- **O `robo-geocall` roda com a conta de UM FUNCIONÁRIO DA SABESP, e
  nós não sabemos a senha dele.** Os outros dois (`robo-execucoes` e
  `robo-resumo-dia`) usam o login do Bryan, 552656, que não enxerga
  tudo o que o pendente precisa. Em 19/11/2026 o funcionário aceitou
  emprestar a conta dele — login 40043 — com a condição de digitar ele
  mesmo, sem passar a senha para ninguém. Foi por isso que o pendente
  ficou parado em 17 e 18/11: trocaram a senha no GEOCALL e só essa
  conta é de fora.

  **A troca é pelo `nuvem/senha_sabesp.sh`, na máquina da nuvem.** Ele
  pergunta o login (aparece na tela) e a senha (não aparece: nem
  letra, nem bolinha), grava nos dois campos do `config.json` do
  `robo-geocall`, guarda um `.bak` do que havia antes e no fim roda
  `index.js --login`, que entra no GEOCALL de verdade e responde
  ENTROU ou NÃO ENTROU — quem digitou confere na hora, em vez de o
  erro aparecer na madrugada seguinte. **Não dá para prometer sigilo
  além disso:** a senha fica em texto puro no `config.json`, como
  todas as outras, e quem tem acesso à máquina a lê. O que o script
  garante é que ela não passa por quem está do lado nem fica no
  histórico do terminal. *(19/11/2026)*

- **Robô que faz login confere que ENTROU, antes do primeiro passo.**
  Em 17/11/2026, às 10:50, a senha do GEOCALL foi trocada. O robô do
  pendente seguiu adiante clicando no vazio: "não encontrou Busca",
  "não encontrou Opções", "não encontrou o campo do nome", "não
  encontrou Ok" — esperou os 10 minutos de um relatório que nunca foi
  pedido e desistiu 18 minutos depois. **A causa única apareceu
  disfarçada de dez defeitos de tela**, e foi isso que fez a gente
  procurar no lugar errado: mexemos em espera, em refresh, em nome de
  arquivo. Foram 48 rodadas assim em dois dias.

  O sinal que deveria ter sido lido primeiro é a **duração idêntica**:
  12,5 min até as 10:02 e 17,8 min de lá em diante, sempre, até a casa
  decimal. Tempo constante é relógio estourando, não trabalho.

  Agora o login espera o campo de usuário SUMIR e, não sumindo, levanta
  erro na hora dizendo que a senha caiu. Falhar ali custa 25 segundos e
  diz a verdade; falhar adiante custava 18 minutos e mentia.
  *(19/11/2026)*

- **O ✅ do orquestrador só vale se o robô souber falhar.** As mesmas
  48 rodadas saíram todas como `✅ PENDENTE concluido`, porque o
  `executar()` registrava `❌ ERRO:` no log e **engolia** a exceção —
  processo saía com código 0, e o orquestrador só olha o código. Dois
  dias de dado faltando sem um único aviso. O `throw err` no fim do
  catch é o que fecha isso: com `--once`, o erro sobe até o
  `main().catch`, que sai com 1. **Robô que não sabe falhar é pior que
  robô travado**, porque travado estoura o prazo e aparece.
  *(19/11/2026)*

- **Quando um robô para, a fila NÃO para junto — isso já foi
  consertado.** A suspeita natural (e certa em 14/10) é que o robô
  quebrado trava os outros. Conferido no log de 17 e 18/11: EXECUCOES
  rodou nos dois dias às 00:30, RESUMO DO DIA rodou no dia 17 às 08:30.
  O `processarFila` captura a falha de cada job e segue, e o prazo
  máximo mata quem pendura. Então, faltando dado de um dia, o robô a
  investigar é o do próprio dado — não a fila. *(19/11/2026)*

- **O robô antigo de executados está desativado, e não volta.** Ele
  gravava chamando `limpar_execucao(ini,fim)`, que APAGA a faixa inteira
  e regrava com as 12 colunas antigas — destruindo `cod_tss`,
  `status_os`, `cod_resultado`, `executado`, `pde`, `familia` e
  `data_inicio_execucao`, e sumindo com todas as linhas de não executado.
  Com os dois ligados, cada rodada dele derrubava a última semana do IDG:
  foi o que deixou 08 a 13/10/2026 com `status_os` nulo e parou a aba no
  dia 07. O `robo-execucoes` faz o trabalho dele com mais dado e grava
  por upsert. A trava está no banco (`sql/desativar_robo_antigo.sql`):
  `limpar_execucao()` agora levanta exceção. *(14/10/2026)*

- **Todo robô tem prazo máximo, e quem estoura é morto.** Em 14/10/2026 o
  robô de ouvidorias ficou 16h35 parado: o Outlook abriu uma caixa de erro
  esperando um clique, o PowerShell ficou esperando o Outlook, o robô ficou
  esperando o PowerShell. Como a regra é um de cada vez, a carteira do site
  parou junto — quase 17 horas de dado velho, sem nada avisando na tela. O
  problema não foi a ouvidoria: foi um robô sem prazo, e **travado é pior
  que falho, porque falho avisa**. Prazos no código (`LIMITE` no
  `orquestrador.js`), sobrescritos por `limite_min` no config. No Windows o
  encerramento usa `taskkill /T`: matar só o primeiro processo deixaria o
  Chrome vivo, que é justamente o que costuma pendurar. *(15/10/2026)*

- **O orquestrador monta os jobs a partir do `config.orquestrador.json`**,
  e nenhuma lista de robôs é escrita duas vezes. Antes a lista estava no
  código (`CFG.executados.dir` fixo) e no config: tirar o robô do config
  quebrou o orquestrador antes de abrir o menu, e — pior, porque era
  silencioso — a ouvidoria estava no config havia semanas e nunca rodou,
  porque ninguém a acrescentou à lista do código. O menu do
  `RODAR_AGORA.bat` também passou a sair do config (`menu.js`).
  *(14/10/2026)*

- **Tela nova do GEOCALL se lê, não se adivinha — e quem navega é o
  Bryan.** Foram quatro rodadas gastas na tela de materiais porque eu
  programava a navegação antes de entender a tela, e cada tentativa
  custava uma OS. O `CHROME_ESPIAO.bat` + `ESPIAR.bat` inverteram isso:
  ele abre o Chrome com `--remote-debugging-port`, navega na mão pelo
  caminho que já funciona, e o robô conecta por `puppeteer.connect` e
  só **lê**. Custo zero por tentativa, e serve para qualquer tela.
  *(15/10/2026)*

- **O material entra por arrasto NATIVO do HTML, e só o CDP o produz.**
  A linha é `<tr draggable="true" ondragstart="ddstart(...)">`, e o
  `<img class="icon_dnd">` da primeira coluna é a **alça**, não um
  botão. Mouse sintético do Puppeteer nunca ia funcionar: o Chrome não
  gera `dragstart` a partir de `Input.dispatchMouseEvent`. O que
  funciona é `setDragInterception` + `mouse.drag/dragOver/drop` — popup
  em 1 segundo. O destino é o único elemento da tela que declara
  `ondrop`/`ondragover` (`<div id="AFRAME_…" class="tv">`); procurá-lo
  pelo cabeçalho não achava nada, porque a grade tem cabeçalho vazio no
  DOM. E o `mouse.drag` deixa o botão preso: soltar antes de qualquer
  clique seguinte. *(15/10/2026)*

- **Nome de campo do GEOCALL eu confiro, nunca invento.** Três vezes no
  mesmo robô: os campos do login, o campo da OS, e o da quantidade —
  que não é "Quantidade", é **"Qtde consumida"**, na janela "Inserção
  Novo Material". Essa última fez o robô inserir o material e reportar
  fracasso. Os rótulos dessa tela já mentiram três vezes (o rotulado
  "TSS" é o Tipo Resultado); o robô escreve por `name`, e o `name` sai
  de um despejo da tela. *(15/10/2026)*

- **O `robo-baixa-os` fechou o ciclo em 15/10/2026, 23h54:** lote de 4
  OS, 4 sem problema, 3min23 por OS. Fora do orquestrador, roda à mão.
  O que faltou: o `campos.icone_sucesso` continua vazio, então toda OS
  sai como "sim; sem confirmacao" — ele fez o trabalho mas não sabe
  provar. Conferência é por amostragem, no GEOCALL.

- **Espera no robô é pergunta, não relógio.** A primeira rodada boa do
  `robo-baixa-os` levou 6min24, e cerca de metade disso era `sleep` de
  tempo fixo meu. Tempo fixo erra dos dois lados: atrasa quando a tela
  já respondeu e desiste cedo quando ela demora mais que o chute — foi
  assim que as datas se perderam (600ms) e que o robô ficou lento (7s,
  8s, 10s espalhados). A regra: depois de cada clique, perguntar a cada
  400ms se a próxima tela chegou (`ate()`), e seguir no instante em que
  chega. O log imprime `⏱` com o tempo real de cada passo, que é o que
  permite melhorar o resto. O que sobra de espera é servidor de
  verdade: o popup do material leva ~17s, medidos. *(15/10/2026)*

- **Robô que GRAVA confere a tela antes de salvar.** Em 15/10/2026 o
  `robo-baixa-os` salvou uma OS sem nenhuma das quatro datas e horas, e
  o log tinha dado ✓ em todas: ele escrevia, dormia 600ms e seguia. O ✓
  era do `el.value` lido logo depois da atribuição — sempre verdadeiro,
  e sempre inútil, porque o GEOCALL redesenha a tela e joga o valor
  fora. A regra passa a ser: escrever, **ler de volta**, repetir até
  fixar, e no fim conferir a tela inteira campo a campo contra o
  esperado. Faltando um, não salva. Os outros robôs só leem — se erram,
  a gente puxa de novo. Este deixa OS errada no sistema da Sabesp, e
  desfazer é na mão. *(15/10/2026)*

- **O download termina quando o ARQUIVO diz que terminou, não quando
  o tamanho para de crescer.** Em 30/11/2026 o `robo-execucoes` falhou
  duas rodadas seguidas com `Unsupported ZIP Compression method NaN` —
  que é o leitor de planilha caindo dentro de um zip pela metade. Ele
  leu **781.939 bytes de um arquivo que tem 999.083**, 78% dele,
  porque media assim: `tamanho; dorme 1,5s; tamanho igual? pronto`.

  **A causa é a mesma das fotos de 29/11: o GEOCALL para ~20 segundos
  no meio da transferência.** Qualquer pausa dessas é mais longa que
  1,5s, e o cronômetro confunde "parado" com "acabou". O
  `robo-resumo-dia` tinha o mesmo código e deu
  `Download nao concluiu no tempo esperado` no mesmo dia.

  **O robô do pendente já estava certo desde 19/11** — ele pergunta ao
  arquivo, conferindo a assinatura de fim do zip (`PK\x05\x06`), que é
  a última coisa escrita nele. Os outros dois ficaram para trás com a
  versão pior da mesma ideia, e foi essa cópia divergente que custou o
  dia 29 de execuções. A função passou a morar no
  `robos-pendente-tv/comum/arquivo.js` e os três usam a mesma.

  **O estrago não foi o erro, foi o silêncio:** o robô gritou, saiu com
  código 1, a fila seguiu — e o site continuou mostrando 929 execuções
  com cara de número pronto. Quem descobriu foi o Bryan, puxando um
  relatório do GEOCALL à mão para conferir uma equipe.
  *(30/11/2026)*

- **O RELATÓRIO APARECE NA LISTA DO GEOCALL ANTES DE ESTAR PRONTO, e
  "achei na lista" não é "pode baixar".** *(Bryan, 15/12/2026: "o robô
  de execuções não rodou?" — tinha rodado às 00:30 e falhado.)* O xlsx
  chegava em 3 segundos, sem o fim do zip, e não crescia mais: 1,80 MB
  às 00:33 e 1,57 MB às 11:26, na rodada à mão. **O tamanho DIFERENTE
  a cada rodada — e menor com MAIS ordens — era a pista:** não é
  arquivo pronto nem rede caindo no mesmo ponto, é o GEOCALL entregando
  o que tinha escrito até ali. A prova foi dele: baixou o MESMO
  relatório à mão oito minutos depois e veio com 3,34 MB, fechado,
  quatro abas, 6.366 linhas. ("pior que o arquivo está lá" — estava, e
  pela metade.)

  **Por que só agora:** as três abas a mais (08/12) engordaram o
  arquivo, e ele cresce a cada dia do mês. Ia falhar toda noite até o
  dia 1. O pendente não sofre disso porque espera 90 s antes de abrir
  a lista e o arquivo dele é pequeno.

  O conserto é o `baixarAteFechar` do `comum/arquivo.js`: baixa,
  pergunta ao arquivo se fechou e, vindo pela metade e parado há 30 s,
  apaga e pede de novo, até 15 minutos. **O erro final diz o tamanho
  de cada tentativa**, porque é isso que separa as duas causas:
  crescendo = faltou tempo (`espera_arquivo_inteiro`); igual = o
  GEOCALL parou de gerar, e aí o caminho é pedir período menor.
  Teste sem GEOCALL: `node comum/teste_arquivo.js`, sete cenários.

  **PROVADO NO GEOCALL em 15/12/2026, 11:37, na máquina da nuvem:** a
  primeira tentativa veio com 2,27 MB sem o fim; 70 segundos depois a
  segunda veio com 3,35 MB, fechada. 5.894 baixas de 01 a 15/12, as
  quatro abas gravadas, a conferência em 100% (6.378 linhas para 6.379
  anunciadas), 6,5 minutos no total. Três rodadas, três tamanhos de
  pedaço (1,80 / 1,57 / 2,27 MB): o que o robô pega depende de quanto
  o GEOCALL já escreveu naquele segundo.

  **O aviso "a produção mudou 466 no período" dessa rodada NÃO é
  defeito:** é o dia 14 inteiro mais a manhã do 15 entrando de uma vez,
  porque a rodada da noite tinha falhado. O aviso dispara com mudança
  acima de 10% (ou de 20, o que for maior) — então ele também grita em
  toda rodada normal dos primeiros dias do mês, quando um dia novo é
  mais que 10% do que havia. Alarme que toca por nada; não mexi sem
  ele pedir.

  **A segunda tentativa que existia era CEGA, e é a quarta vez do
  plano B que não funciona calado:** depois do duplo clique ela tentava
  o "Abrir" com a mesma lista de "arquivos de antes" — achava o pedaço
  da primeira e ficava dois minutos olhando para ele. Nunca poderia
  dar certo.

  **O que isto muda no que está escrito abaixo sobre 30/11:** lá eu
  atribuí o arquivo de 781.939 bytes (de 999.083) à pausa de 20 s do
  GEOCALL. Pode ter sido isto aqui. A pausa de 20 s foi medida nas
  FOTOS; nas planilhas eu a supus.

  **E o que eu fiz errado no caminho:** o primeiro comando que passei
  para ele olhar o log pegava as últimas 80 linhas — e a rodada do
  pendente das 00:50 ocupou as 80. Para ler o log do orquestrador,
  primeiro as linhas dele (`grep -E 'iniciando|concluido|terminou com
  erro|ENCERRADO'`), depois a janela do robô que falhou.

- **O ÚLTIMO DIA DE CADA MÊS NUNCA ENTRAVA SOZINHO NAS EXECUÇÕES, E NO
  DIA 1 O ROBÔ FALHAVA** (01/01/2027). *(Bryan, 08:41, só com a print da
  faixa: "EXECUCOES: sem rodada boa há 32 h 04 (última: 31/12 00:36) —
  está tentando e falhando (1 vez seguida)".)* O robô roda às 00:30 e
  pedia "do dia 1 até hoje": na rodada do dia 31 o dia 31 ainda não
  tinha acontecido, e na do dia 1 o pedido era "01/01 a 01/01" — o mês
  novo com meia hora de vida. O trabalho do último dia do mês só
  entrava se alguém rodasse o `PUXAR_MES_PASSADO` à mão. **Isso vale
  para todo mês desde outubro; eu não sei em quais o fechamento foi
  rodado à mão.**

  O conserto (`robo-execucoes/periodo.js`, commit `5218563` dos robôs; teste
  `node robo-execucoes/teste_periodo.js`, dez sabotagens acusadas — uma
  passou calada na primeira vez, por o teste não ter como falhar): **do
  dia 1 ao dia 5 o pedido são os últimos 31 dias, contando hoje**; do
  dia 6 em diante, o mês corrente, como sempre. São 31 dias e não
  "desde o dia 1 do mês passado" de propósito: é o tamanho do pedido do
  fim de um mês longo, que o GEOCALL já entrega; pedido de 36 dias eu
  nunca vi passar. Os cinco dias e os 31 são escolha minha. O que é
  pedido por extenso (`--dias`, `--mes-passado`, datas,
  `dias_execucoes`) não mudou.

  **O que eu NÃO vi: o log da rodada que falhou** — a linha do erro de
  00:30 de 01/01 eu deduzi pelo período, não li.

  **PROVADO NO GEOCALL em 01/01/2027, 08:47 a 08:55, rodado por ele à
  mão na nuvem** (`nuvem/rodar.sh execucoes`): o log abriu com "Começo
  de mês: pedindo os últimos 31 dias (02/12/2026 a 01/01/2027)"; o
  GEOCALL anunciou 12.108 ordens e o arquivo trouxe as 12.108 (11.250
  baixas + 858 repetidas no mesmo dia); 6,0 MB, gerado em ~4,5 min; a
  primeira entrega veio sem o fim do arquivo e a segunda fechou (o
  `baixarAteFechar` de 15/12 fazendo o trabalho dele); as quatro abas
  gravadas; 8,8 min no total. **A produção do período foi de 6.216 para
  6.335 (+119) — é o dia 31/12 entrando.** Uma baixa que não veio mais
  foi removida. O aviso "a produção mudou N" NÃO gritou: 119 é menos
  de 10% — eu tinha previsto o alarme, errado.

  **Dois tempos que cresceram, vistos nesse log:** refazer as
  reincidências levou 16,8 s e refazer a série da produção 25,2 s (em
  21/12 a view levava ~12 s). Os dois têm 120 s de limite, mas a série
  dobrou em dez dias — vale olhar de novo antes de virar problema.

  **O que continua sem ser visto:** a rodada das 00:30 rodando SOZINHA
  com o pedido novo (a de 02/01 é a primeira), e por que exatamente a
  de 01/01 falhou.

- **O export de execuções tem QUATRO abas, e quem decide isso é a
  seção "Composição" da Busca Execução.** Marcadas as três caixas
  (Coordenadas, Hidrômetros, Recursos), o arquivo vem com
  `Execução`, `Hidrômetros`, `Recursos` e `Coordenadas`; desmarcadas,
  vem só a grade — uma aba. O robô sempre exportou a grade, e por
  isso as três tabelas novas só tinham dado de carga manual até
  08/12/2026. É filtro, não opção de download: tem de ser marcado
  ANTES da Busca (passo 4b do `puxar_execucoes.js`).

  **A caixa do GeneXus não é um `<input type=checkbox>`**, e procurar
  por um acha ZERO na página. É isto:

  ```html
  <div class="fCB fCB_false" onclick="return false;"
       onmousedown="checkBoxClick(this,event);;return false;"></div>
  <input value="false" class="fInside" name="_byCOORD_REPORT" type="HIDDEN">
  <label for="_syCOORD_REPORT" class="LabItem">Coordenadas</label>
  ```

  **E aqui está, escrito no HTML deles, o porquê da regra de que
  `el.click()` não funciona nesta tela** (descoberta por tentativa em
  23/11/2026, nas fotos das valas): o `onclick` devolve `false` de
  propósito, e quem alterna é o `onmousedown`. Mouse de verdade
  funciona; clique de JavaScript nunca ia funcionar. O estado mora no
  input ESCONDIDO, cujo `value` é `"false"`/`"true"` — e é ele que vai
  no envio, então é ele que vale, não a classe.

  **"Recursos" é duas coisas nesta tela**: seção dobrável (um
  `<span class="Enabled">` dentro de `<td class="sectionStart">`) e
  caixa de marcar (um `<label class="LabItem">`). O cabeçalho vem
  ANTES no DOM, então clicar pelo texto abre a seção errada e segue
  feliz. O que separa é `closest('.sectionStart')` — a classe está no
  PAI, não no elemento com o texto; testar só o `className` dele deixa
  a seção passar por rótulo.

  **Gravar as três é só UPSERT, nunca apaga** — ao contrário da
  `execucao`, que tem a `limpar_execucao_antiga`. Lá faz sentido: o
  robô pediu o período inteiro, então o que não veio não existe mais
  nele. Aqui não existe "o período desta tabela": coordenada é datada
  pela detecção, hidrômetro pela leitura e recurso não tem data
  nenhuma. Apagar por aproximação transformaria arquivo incompleto em
  perda de dado calada.

  **A conferência que não dá para enganar é a do ARQUIVO.** O passo 4b
  marca e lê de volta, mas quem prova que o GEOCALL obedeceu é o
  `processar()` olhando as abas do xlsx baixado. Sem isso, a marcação
  falhando em silêncio daria arquivo de uma aba, código 0, e as três
  tabelas parando de crescer — ninguém lê o log de uma rodada que deu
  certo. *(08/12/2026)*

- **BAIXAR não é GRAVAR, e os dois passos são separados.** Na primeira
  rodada boa o log dizia `✓ abas no arquivo: Execução, Hidrômetros,
  Recursos, Coordenadas` e logo abaixo `✓ Enviado (2889)` — as quatro
  abas baixadas, uma gravada. O caminho de gravação das tabelas novas
  só existia no `carregar_historico.js`, que é a carga manual, e as
  tabelas teriam congelado no fim do histórico com a rodada terminando
  em ✅. Quem viu foi o Bryan, perguntando se tinha "dado continuidade
  na base" — a pergunta certa, que nenhum log fazia. *(08/12/2026)*

- **As três abas repetem a mesma linha uma vez por TSS, e as
  duplicatas são IDÊNTICAS.** Medido nos 20 exports: 99,9% em
  Coordenadas (13 grupos de 648 mil com GPS levemente diferente, que
  ficam com o primeiro) e 100% em Hidrômetros e Recursos. Por isso as
  chaves naturais funcionam como chave primária com dedup simples no
  código: `(numero_os, tipo, data_detecao)`, `(id_os)` e
  `(id_os, matricula)`. As 13.037 coordenadas SEM data ficam de fora —
  sem data não há chave, e inventar uma seria pior que perder 1,9%.

- **Ler as quatro abas é UMA leitura do arquivo, não três.** Cada
  leitor abrindo o xlsx por conta própria fazia 16 arquivos virarem 48
  leituras: 300s contra 110s, e minutos calados em que a tela parada é
  indistinguível de travada. O `abrirArquivo` existe para o chamador
  abrir uma vez e passar o mesmo workbook aos três. *(08/12/2026)*

- **O export do GEOCALL NÃO trunca, e o aviso da tela engana.** A tela diz
  "foram encontradas 5.117 ordens, serão exibidas somente as 3.000
  primeiras" — isso vale para a TELA. Medido em 14/10/2026: o arquivo
  trouxe 5.118 linhas para 5.117 anunciadas, 100%. O mês vem inteiro numa
  rodada só, e as duas formas (bloco único e blocos de uma semana) deram
  resultado idêntico linha a linha de 01 a 12/10.

  Eu afirmei o contrário em 13/10, a partir de uma observação só e sem
  abrir o arquivo: a rodada daquele dia pediu 01 a 13 e o banco ficou com
  01 a 07. A causa continua desconhecida, e **não é truncamento**. Se
  voltar a acontecer, quem avisa é a linha de conferência do próprio robô,
  que compara o que a tela anunciou com o que o arquivo trouxe e grita
  quando o arquivo vem abaixo de 80%. Só aí vale quebrar em períodos
  menores. *(corrigido em 14/10/2026)*

- **Os exports mensais SE REPETEM no dia da virada.** O de junho vai
  até 01/07 e o de julho começa em 01/07 — é serviço baixado na
  primeira hora do dia 1º. O `lerExecucoes` sempre desempatou
  repetição DENTRO de um arquivo; ninguém desempatava ENTRE arquivos, e
  em 07/12/2026 a carga do histórico morreu no 2026-07 com o erro 21000
  ("cannot affect row a second time"): o lote levava a mesma
  `(numero_os, tss, dia)` duas vezes e o Postgres recusa o lote inteiro.

  **É UMA linha em 229.774**, e é justamente ela que prova por que a
  regra existe: a cópia de junho tem `901200` (CONTINUA, 07:09) e a de
  julho tem `904600`, que encerra, às 09:53. "Fica a última que
  aparecer" acerta esse caso por acaso e erra se a ordem dos arquivos
  mudar.

  Por isso o desempate saiu de dentro do laço e virou o `ganha(a, b)`
  do `ler_execucoes.js`, com dois leitores e uma regra só. E a chave da
  junção é a CRUA, igual à do banco: normalizar o TSS juntaria linhas
  que o banco aceita como diferentes, e isso seria perder dado calado.
  *(07/12/2026)*

- **A carga do histórico recusa export de outro contrato, pelo
  CONTEÚDO.** No mesmo dia, a pasta da carga foi montada por um
  `*EXECU*` e vieram junto cinco exports da conta 121982 — mesmo
  relatório, 37 colunas, cabeçalho idêntico. Passaram por toda a
  leitura sem um aviso, e entrariam na `execucao` sem deixar como saber
  depois quais linhas eram de fora.

  O nome do arquivo não prova nada, porque quem renomeia apaga a
  pista. O conteúdo prova: medido nos 20 exports que temos, **todos
  trazem um contrato só**, o `CONSORCIO GLOBAL INTERLAGOS`. O
  `lerExecucoes` MEDE (devolve `contratos` e `temColunaContrato`) e o
  `carregar_historico` JULGA — o robô do dia a dia exporta com a nossa
  conta e não tem o que julgar. Arquivo sem a coluna passa com aviso,
  porque "não dá para julgar" não é "não é nosso". E o `--gravar` se
  recusa a rodar enquanto houver arquivo estranho na pasta: gravar "o
  resto" deixaria uma carga que ninguém sabe de onde veio, com o log
  que diz quais ficando só no terminal de quem rodou. *(07/12/2026)*

## Fotos das valas (robô em construção)

- **Clique por JavaScript NÃO funciona na Busca Execução do GEOCALL.**
  `el.click()` não abre o menu da linha nem dispara o botão Busca — e
  nenhum dos dois reclama. Numa rodada inteira o robô releu a lista da
  OS anterior sem desconfiar. O que funciona é mandar o Chrome mover o
  mouse (`frame.click`), o mesmo caminho que resolveu o arrasto da tela
  de materiais em 15/10. *(23/11/2026)*

- **Com outra linha já selecionada, o primeiro clique na alça só
  SELECIONA — o menu abre no segundo.** O padrão é exato, medido em
  26/11/2026 às 13h31 em 8 etapas de 4 OS: a **primeira etapa de
  cada OS** abre com um clique, porque nada estava selecionado; da
  segunda em diante são dois, 5 vezes em 5. Por isso o robô espera
  2,5s na primeira (seis vezes os 0,4s que um menu leva para abrir)
  e só 1,2s nas outras, onde já conta com o segundo clique — a folga
  existe porque o segundo clique FECHA um menu que já abriu.
  Custou cinco rodadas a descobrir, e o
  que atrasou foi o erro mentir: sem erro de servidor, com o botão
  dentro da janela e em posições diferentes (y=373 com rolagem 320,
  y=693 com rolagem 0), ele dizia "o menu não abriu em 10s" e
  mandava procurar na tela. O que entregou foi comparar as cinco
  rodadas: a linha que funcionava era sempre a primeira a ser
  aberta. O robô espera, clica de novo e segue. *(26/11/2026)*

- **A prova de que voltou do Resumo é SAIR DO RESUMO, não o filtro
  estar aberto.** Em 25/11/2026 troquei essa pergunta pela
  `TEM_FILTRO`, que exige o campo de data do painel de filtro
  visível — e depois do "Fecha" a lista volta com o painel FECHADO,
  porque ele é uma aba na lateral. A resposta era "não" em toda
  etapa, e o robô caía no plano B (refazer a busca inteira) sempre,
  **calado**, porque o `catch` não escrevia nada.

  **O estrago não era só lentidão.** Cada etapa terminava num Resumo
  que ninguém fechava, as "vistas" do GEOCALL iam se acumulando, e
  daí vinham o `ABRIU A ETAPA ERRADA` (o Resumo de uma etapa com o
  TSE de outra) e o encalhe que matou 35 de 37 OS em 26/11. No
  começo do projeto o Fecha funcionava: 164 etapas em 5 minutos, sem
  um erro. **Quem viu primeiro foi o Bryan, pela barra de tarefas**
  — "está fazendo muito diferente do que fizemos no começo" — e o
  vídeo dele provou: clicando Fecha, a tela volta para a Busca
  Execução com a lista intacta e o filtro fechado.

  A lição que fica é a do `catch` mudo: plano B que não diz que
  entrou em ação esconde o plano A quebrado por quatro dias.
  *(26/11/2026)*

  **E a regra que nasceu disso: passo de robô que está funcionando não
  se troca sem antes medir o que ele leva hoje.** A `TEM_FILTRO` não
  foi um erro de raciocínio, foi uma troca sem medida — a pergunta
  antiga ("saiu do Resumo?") funcionava, e a nova ("o filtro está
  aberto?") parecia melhor. Quatro dias de rodadas piores, e quem
  percebeu foi o Bryan pela barra de tarefas, não o log. Número antes:
  164 etapas em 5 minutos. Era só olhar.

- **Umas 6% das fotos levam 20 segundos, e isso é para esperar.**
  Medido na VPS em 29/11/2026, em 454 fotos: 26 delas (5,7%) levaram
  entre 20,1 e 20,3 segundos — nunca 15, nunca 25 — e o tamanho não
  importava, 12 KB demorou o mesmo que 159 KB. São fotos que a Sabesp
  demora a achar; o atraso é de lá e não se conserta daqui. O limite
  do `BAIXAR` fica em **30s, duas tentativas**: folgado para a foto
  chegar, mas existindo, para conexão pendurada de verdade não
  prender a rodada.

  **Cortar em 4s custou foto, e é o pior preço deste robô.** Eu li o
  tempo constante como "relógio estourando, não trabalho" e pus o
  limite em 4s. No teste, a foto de 20s se perdeu nas três
  tentativas: a etapa subiu 1 de 2 fotos e o pedido saiu
  `PRONTO: 4 de 4 OS`. **A regra do relógio vale para quem estoura
  SEM ENTREGAR** — essas entregavam, e dava para ver no próprio log,
  que a linha de 20,1s não tinha `✗` depois. Aqui a troca é sempre
  ruim: 16 segundos de espera valem menos que uma foto, porque quem
  julga a reposição não vê a foto e nem fica sabendo que havia uma.

  Por isso **foto que o GEOCALL tinha e não baixou agora é número na
  tela**, não só um `✗` no log — ninguém lê o log antes de julgar.
  *(29/11/2026)*

- **Pedido inteiramente julgado sai da lista e vai para
  "Finalizados", de verde.** Ficando no meio dos outros, com a mesma
  moldura e o mesmo botão "julgar", quem volta no dia seguinte não
  tem como saber onde parou e reabre o que já acabou. O pedido pronto
  que ainda não terminou mostra `12 de 73 fotos julgadas`, que é o
  que separa "não comecei" de "parei no meio". *(Bryan, 30/11/2026)*

  **"Julgada" é por FOTO e por QUALQUER PESSOA.** A
  `analise_veredito` tem uma linha por pessoa, de propósito — duas
  podem julgar a mesma foto e discordar, e isso é informação. Mas
  para dizer se o PEDIDO acabou o que importa é não ter sobrado foto
  sem ninguém olhar: com a regra "julgado por mim", o pedido que o
  Yuri terminou apareceria intocado para o Bryan e os dois
  julgariam tudo duas vezes.

  **A conta é da `v_analise_andamento`** (`sql/analise_andamento.sql`),
  e fica no banco porque fazê-la na tela exigiria baixar fotos e
  vereditos de TODOS os pedidos da lista só para desenhar uma
  caixinha — e a lista recarrega de 20 em 20 segundos enquanto há
  coleta andando. A junção passa por um `GROUP BY foto_id` antes de
  contar: juntando direto na `analise_veredito`, a foto julgada por
  duas pessoas contaria duas vezes e um pedido de 3 fotos apareceria
  com 4 julgadas. Conferido num Postgres local com esse caso montado.

- **As bolinhas do "Status de Validação" dizem se pode haver foto.**
  Azul (`rgb(33,150,243)`) é baixa pelo PDA, no campo; verde
  (`rgb(139,195,74)`) é baixa interna, feita no sistema — e baixa
  interna não carrega foto no GEOCALL. Elas não são `<img>`: são cor
  de fundo, por isso não apareciam na lista de ícones. O sinal é
  melhor que o do clipe porque explica o porquê, mas **ainda não é
  regra de pular**: está sendo medido no log, como o clipe foi.
  *(Bryan, 26/11/2026)*

- **Baixa interna manda as fotos para fora do GEOCALL.** A etapa traz
  `BAIXA INTERNA DEVIDO PROBLEMAS NO PDA` e um link do Google Fotos
  escrito nas Observações de Execução. O robô captura qualquer link
  dos campos da tela — procurar o link é mais seguro que procurar o
  campo, cujo nome a gente não sabe. Sem isso, a etapa passa como
  "sem foto" e quem julga nunca fica sabendo que havia foto noutro
  lugar. *(26/11/2026)*

- **"Ajax Exception: error" é a sessão do robô disputando com a de
  gente.** O menu da linha vem do servidor; Ajax que falha é menu que
  nunca abre. Apareceu quando o Bryan estava no GEOCALL com a MESMA
  conta do robô (552656) e sumiu quando ele fechou. O robô passa a
  parar a rodada ao ver essa caixinha, em vez de clicar no vazio — e
  **o Bryan decidiu MANTER a conta dele (552656) no robô de fotos** —
  a disputa só atrapalha enquanto a coleta está acontecendo, e ele
  prefere isso a depender da conta emprestada. Então a regra de uso é:
  não mexer no GEOCALL enquanto houver pedido sendo coletado.
  *(Bryan, 26/11/2026)*

  **CORRIGIDO em 23/12/2026: o Ajax NÃO era disputa de conta.** *(Bryan:
  "era instabilidade do geocall, podemos usar a mesma conta em até 3
  vistas diferentes".)* O que foi observado em 26/11 (a caixinha
  aparecer e sumir quando ele fechou) foi coincidência com a
  instabilidade, não prova de briga de sessão. A conta aguenta três
  vistas, então robô e gente na mesma conta não é o problema. O robô
  parar ao ver o Ajax continua certo — mas como quem bate em
  instabilidade e tenta de novo, não como quem cede a vez. A escolha de
  manter a 552656 no robô de fotos segue de pé; o motivo "a disputa só
  atrapalha" é que caiu.

- **RESOLVIDO em 27/11/2026: o robô baixa o álbum do Google Fotos, e
  as fotos entram MISTURADAS às do GEOCALL, com etiqueta.** Era o
  pendente de guardar o link: a etapa de baixa interna chegava a quem
  julga como "sem foto", havendo foto. Agora `fotosDoAlbum`
  (`espiao/COLETAR_FOTOS.js`) abre o link numa aba, rola até parar de
  crescer, lê as miniaturas e baixa cada foto inteira.

  **Misturar foi decisão do Bryan** — havendo foto, quem julga tem de
  vê-la, na mesma grade. A coluna `analise_foto.origem`
  (`sql/analise_foto_origem.sql`) é que diz de onde veio, e a etiqueta
  azul aparece na grade e na lupa, porque as duas fotos não valem o
  mesmo: a do GEOCALL passou pelo PDA no campo, a do álbum alguém subiu
  à mão e pode ser de outro dia.

  **Medido no álbum de verdade antes de escrever uma linha**, com o
  `ESPIAR_ALBUM`: abre sem login; a miniatura é FUNDO DE DIV, não
  `<img>` (a primeira leitura olhou só `<img>`, achou três avatares num
  álbum de oito fotos e o teste de download mediu a foto do perfil do
  Bryan); o `aria-label` traz data e hora AO SEGUNDO; e `=s0` devolve
  1204×1600, maior que os 800×1067 do GEOCALL.

  **O `?authuser` vem DEPOIS do sufixo de tamanho**, então tira-se a
  query primeiro e o tamanho depois. Cortando só o fim da linha, os
  três sufixos testados pediram a MESMA miniatura e deram o mesmo
  236×314 — e aquilo parecia "o Google ignora o sufixo".

  **O nome do arquivo começa com `gfoto_`, não `foto_`.** A chave é
  (pedido, OS, etapa, arquivo) com upsert `ignore-duplicates`: uma foto
  de álbum chamada `foto_095431.jpg` colidiria com uma do GEOCALL do
  mesmo segundo e sumiria calada. A hora vem do rótulo, não do nome.

  **A coleta vem DEPOIS das medidas do clipe e das bolinhas**, de
  propósito: são elas que vão decidir se a regra do clipe pode ser
  ligada, e elas falam do GEOCALL. Somar foto de álbum ali faria o log
  acusar "A REGRA DO CLIPE ERRARIA AQUI" numa etapa que o GEOCALL
  realmente não tem — medida envenenada, e da pior espécie, porque
  parece confirmação.

  **Álbum que não abre não derruba a etapa:** link quebrado, apagado ou
  tornado privado é coisa de fora, e o que o GEOCALL deu já está
  gravado. E o robô pergunta se a coluna `origem` existe antes de
  mandá-la — coluna que não existe faz o PostgREST recusar o LOTE
  INTEIRO, e a rodada perderia as fotos por um arquivo de SQL
  esquecido. Sem a coluna ele avisa alto no log, porque senão a foto
  entra sem etiqueta e ninguém reclama.

- **O link é o ENDEREÇO, não o campo — e o traço do fim não é dele.**
  Duas coisas medidas na primeira rodada de verdade, em 27/11/2026, e
  as duas se disfarçavam da mesma mensagem ("o álbum abriu mas não
  achei foto nenhuma"):

  A observação traz link e motivo juntos —
  `https://photos.app.goo.gl/XXXX- BAIXA INTERNA DEVIDO PROBLEMAS NO
  PDA` — e o robô guardava o campo inteiro. Ele pediu ao Google uma
  página com esse nome todo, recebeu a **página de erro, que abre
  normalmente**, e culpou o leitor. Agora corta no primeiro espaço, e
  o erro diz o título e o endereço final da página que veio — é isso
  que separa "álbum vazio" de "não era um álbum".

  **O `-` colado no fim é digitação, não código do Google:** o álbum
  só abre sem ele, 2 de 2. Mesmo assim o robô **tenta os dois**, na
  ordem em que leu, e escreve no log qual funcionou — o código do
  Google aceita `-`, então uma amostra de um álbum não decide. Custa
  ~5s, e só quando o primeiro não rende.

- **Lote do PostgREST só aceita linhas com as MESMAS chaves
  (`PGRST102: All object keys must match`).** Na primeira rodada em
  que o álbum funcionou, a OS inteira se perdeu na gravação: as fotos
  do GEOCALL iam sem `origem`, contando com o DEFAULT do banco, e as
  do álbum iam com. **As 5 que já tinham subido morreram junto com as
  8 novas**, e o pedido saiu "FALHOU: nenhuma foto".

  O robô passa a escrever `origem` em TODA linha, e o `gravarLinhas`
  separa as linhas por conjunto de chaves antes de mandar. Separar é
  melhor que "completar" a linha faltante com null: numa coluna NOT
  NULL DEFAULT, **null explícito é erro, não default** — o DEFAULT só
  vale para a coluna que não foi mandada.

- **O aviso "sem reposição — a vala pode estar aberta" MENTIA na baixa
  interna.** O `temReposicao` da tela é deduzido das fotos (as etapas
  só existem se vieram fotos), então etapa sem foto não deixa rastro
  nenhum e a OS cai no aviso. Na 2646396746 a reposição estava feita e
  fotografada desde 19/11 — as fotos é que estavam no Google. Não era
  só "não dá para julgar": era o painel afirmando o contrário do que
  aconteceu. Com o álbum gravado a etapa passa a existir e o aviso some
  sozinho, sem mexer na regra. *(27/11/2026)*

- **O "Resumo OS" fica no menuzinho DA LINHA, e esse menu muda de
  tamanho:** seis itens quando a etapa foi executada (Visualizar OS,
  Resultado Intervenção, Contabilização Usuários, Resumo OS, Impressão
  de OS Fechada, Impressão de Fotos da OS) e **três** quando não foi —
  não há o que resumir num serviço que não aconteceu. Etapa com
  resultado `-` se pula antes de clicar.

- **As fotos têm endereço direto, e a miniatura já é a foto inteira.**
  O `src` da miniatura devolve 800×1067; não precisa abrir foto por
  foto. O endereço leva uma assinatura presa à sessão, então não dá
  para montá-lo à mão: lê-se da página e baixa-se por `fetch` dentro
  dela. E o nome do arquivo é o relógio — `foto_121816653` é 12:18:16.

- **Busca-se pela OS, nunca pela data.** A busca por OS traz todas as
  etapas, de todos os dias; a reposição costuma ser dias depois da
  abertura e por outra equipe. Em 19/11 só 4 das 36 OS de pavimento
  tiveram abertura e reposição no mesmo dia.

- **O veredito é por SUPERFÍCIE, não por OS.** Asfalto e calçada são
  equipes diferentes: calçada mal feita não derruba o asfalto da mesma
  vala. Dentro da mesma superfície vale a regra do Bryan — uma foto
  ruim condena as outras do mesmo serviço. *(Bryan, 23/11/2026)*

- **Foto do ANTES não se julga, e o sinal é o mato.** As primeiras
  fotos da primeira etapa são o estado em que a equipe encontrou.
  Entulho com mato crescendo no meio está ali há meses; reprovar
  aquilo é acusar a equipe pelo buraco que ela foi consertar.

- **O que separa serra de marreta é a COSTURA**, não o formato. Num
  corte de serra existe uma linha fina e nítida separando remendo e
  pavimento; sem ela, o material se espalha por cima e vai sumindo.
  Medido contra 27 fotos julgadas pelo Bryan: a regra do formato dava
  14 certas e **13 erradas**; a da costura deu 16 certas e **1
  errada**, e nenhuma reprovação indevida. Um buraco pode ser quase
  quadrado e mesmo assim ter sido quebrado.

- **Toda rodada leva fotos repetidas de propósito.** Arquivo igual tem
  de receber resposta igual — é a única conferência que funciona sem
  alguém olhar foto por foto. Foi assim que o Haiku caiu: deu resposta
  oposta em 7 de 16 pares idênticos, e descrevia conteúdo em imagens
  que estão praticamente pretas. Salve cada cópia com compressão
  diferente, senão o tamanho em disco entrega a armadilha.

- **O TESTE DA IA USA O QUE O BRYAN JÁ JULGOU COMO GABARITO, e as
  fotos chegam por LINK TEMPORÁRIO.** *(Bryan, 14/12/2026: "já julguei
  mais de mil fotos... conseguimos fazer testes para ver o que a IA
  diria das que eu já julguei?")* O botão "Exportar as que eu julguei"
  (aba Análise, só para quem tem "Análise — pedir") baixa um arquivo
  pequeno: cada foto julgada pela pessoa logada, com veredito,
  superfície, piso, observação, OS e etapa, e um link assinado da foto
  ORIGINAL que vale dois dias. Daqui o bucket é alcançável, então quem
  roda o teste baixa as fotos pelos links — ninguém junta mil arquivos
  à mão, e funciona dos dois computadores dele.

  **O link dá a foto a quem o tiver, sem login, até vencer.** Por isso
  dois dias e não um mês, e por isso o arquivo é para quem vai rodar o
  teste, não para espalhar. **Só o que a própria pessoa julgou:** duas
  pessoas podem discordar na mesma foto, e gabarito misturado mede a
  IA contra uma régua que muda.

  **A regra de julgamento de novembro NÃO se perdeu:** é o
  `espiao/REGRA_JULGAMENTO_v6.txt` do repositório dos robôs (a da
  costura). Ela é feita para lotes de 30 fotos chamadas `p01.jpg` a
  `p30.jpg`, lidas uma a uma — o gabarito nunca fica na pasta que o
  juiz lê. O que não está em lugar nenhum é o programa que montava os
  lotes e comparava as respostas.

- **PRIMEIRO LOTE DO TESTE (14/12/2026): A IA NUNCA ACUSOU QUEM FEZ
  CERTO, E APROVOU QUASE METADE DO QUE ELE REPROVOU.** 27 fotos
  sorteadas entre as 1.105 que ele julgou, às cegas, pela regra v6,
  uma foto por vez. Igual a ele em 18. Das 21 que ele julgou
  conforme/não conforme: 12 iguais, **5 opostas — as cinco são
  remendo JÁ TAPADO que ele reprovou e a IA aprovou** —, e 4 que a IA
  não julgou. Nenhuma vez reprovou o que ele aprovou. "Não serve": 6
  de 6. Fui eu que julguei, na própria conversa, sem ajudante; é UM
  lote, e as três repetidas não provam nada aqui (quem julga vê as
  duas cópias na mesma conversa).

  **O VEREDITO DELE É DO SERVIÇO, NÃO DA FOTO — medido nas 1.105.**
  De 56 serviços (OS + superfície) com mais de uma foto julgada, 45
  têm o MESMO veredito em todas; por etapa, 87 de 99. E ele escreve
  isso: "Como o serviço principal não foi cortado com a serra
  clipper, não tem como o asfalto ter ficado conforme", "Como a
  primeira equipe não cortou o asfalto direito...". Ele olha o CORTE
  (a vala aberta, numa foto de outra etapa) e reprova o remendo
  bonito que veio depois. **Julgar foto por foto, sozinha, não tem
  como reproduzir isso** — a foto do remendo tapado não carrega a
  prova. É a regra de 23/11 ("uma foto ruim condena as outras do
  mesmo serviço") vista pelo outro lado. O teste seguinte é POR
  SERVIÇO: todas as fotos da OS juntas, em ordem, um veredito por
  superfície; são 62 serviços julgados, 51 de veredito único (26
  conformes, 25 não).

  **"LEITO" NO ARQUIVO NÃO QUER DIZER ASFALTO.** É o valor que a tela
  de julgar já traz marcado (`superficie ?? "LEITO"`): 3 das 27 eram
  cimento no passeio, e as 695 "não serve" estão todas como leito.
  Para separar asfalto de calçada, a etapa (`tss`) diz mais que esse
  campo.

  Os programas do teste ficam em `scripts/teste_ia/` (em novembro se
  perderam). Fotos e vereditos NÃO vão para o repositório.

- **O QUE ELE RESPONDEU SOBRE AS CINCO (14/12/2026, noite), e o que
  eu tirei errado disso.** Sobre os remendos que a IA aprovou: "o
  asfalto ficou bom, mas a etapa principal mostrou que a equipe não
  utilizou a serra clipper" (foto 704); "está num formato retangular,
  mas as linhas não estão feitas com a precisão da serra... dá para
  ver nas outras fotos dessa OS" (3472); "ficou ok, mas nitidamente o
  corte não foi feito com a precisão de uma serra" (896, 917); "é bem
  nítido nas fotos das outras etapas que os cortes estão bem tortos"
  (776). **A régua dele é a PRECISÃO da linha, não o formato** — a
  regra v6 aceitava "um lado meio torto", e ele não aceita.

  **Daí escrevi uma regra por serviço com um item ERRADO: "vala aberta
  quebrada reprova, mesmo com remendo bonito".** Testei às cegas em 8
  serviços (todas as fotos da OS numa prancha): 5 iguais, e os 3 erros
  foram todos DESSE item — reprovei três que ele aprovou
  ("utilizou serra clipper", "como foi utilizado a serra clipper no
  serviço principal, o asfalto atendeu"). Nos três o buraco da
  primeira equipe é redondo e quebrado, e o quadrado reto aparece
  depois: **a serra entra no REQUADRO, feito por quem faz a base** (na
  OS 2643516165 dá para ver o retângulo aberto, de parede reta, com o
  risco do disco passando do canto, na etapa COMPACTAÇÃO E SELAGEM DA
  BASE). Buraco aberto feio NÃO é prova de que faltou serra. Nos três
  eu tinha lido o remendo como "de serra" e deixei a regra mandar
  mais que o olho.

  **A RESPOSTA DELE, QUE É A REGRA (14/12/2026, 22:17): "é isso que
  contamos, as linhas do corte".** Mostrei duas OS lado a lado — a da
  foto 704, que ele reprovou, e a 2644008887, que aprovou — e
  perguntei o que via de diferente. *"Veja a finalização, não da etapa
  de repor asfalto, mas a finalização da equipe que fez o serviço
  principal... no segundo caso a equipe não utilizou de início a
  ferramenta de precisão, porém para finalizar é bem claro que usaram
  alguma ferramenta para o corte no asfalto ficar praticamente
  perfeito... no primeiro caso, apesar de 'bom', foi algo manual."*

  **A FOTO QUE DECIDE é a da FINALIZAÇÃO DO SERVIÇO PRINCIPAL** — o
  buraco já fechado com a base / reposição provisória (etapa
  COMPACTAÇÃO E SELAGEM DA BASE, quase sempre com o carimbo), ou o
  retângulo recortado ainda aberto. Olha-se só a LINHA que separa o
  remendo do piso antigo: linha de régua e canto vivo é ferramenta;
  "bom", até retangular, mas com ondinha, canto mole ou borda que
  esfarela é manual. **O buraco aberto pela primeira equipe NÃO conta,
  e o asfalto final não decide sozinho — herda.** É a
  `scripts/teste_ia/REGRA_v7.txt`.

  **TESTADA ÀS CEGAS em 10 OS que eu não tinha visto (as dez que
  sobravam), só com as fotos dessa etapa: 8 iguais a ele, NENHUMA
  oposta**, e 2 que não julguei (uma foto de longe na lama, uma
  borrada). Nas duas a regra "na dúvida, não julga" fez o trabalho:
  numa eu teria chutado conforme e ele tinha reprovado. Sete conformes
  e três não; amostra pequena, julgada por mim na conversa.

  **Três rodadas, e o que cada uma ensinou:** foto sozinha com a v6
  aprova demais (5 de 11 reprovadas passaram); serviço inteiro com o
  item do buraco aberto reprova demais (3 de 5 aprovadas caíram);
  só a etapa certa, com a régua dele, acerta. **O ganho veio de
  escolher QUAL foto olhar, não de olhar mais fotos** — e isso barateia
  o uso de verdade: são duas a quatro fotos por OS, não doze.

  **QUARTA RODADA, a larga (14/12, 22h50) — ele perguntou "só
  conseguiu julgar essas?" e tinha razão em estranhar.** Eu tinha dito
  que o material às cegas acabara; era verdade só para foto de base em
  OS nunca tocada. Tinha deixado de fora, por excesso de zelo, 18 OS
  de que só vira UMA foto solta na primeira rodada. Julguei tudo o que
  sobrava: **45 etapas em 31 OS** (`montar_etapas.py`), até 3 fotos por
  etapa. Com isso passei pelas 54 OS que têm veredito dele.

  | etapa | julguei | igual | aprovei o reprovado | reprovei o aprovado |
  |---|---|---|---|---|
  | base / provisório | 10 | **10** | 0 | 0 |
  | asfalto final | 11 | 9 | 2 | 0 |
  | calçada / concreto | 15 | 11 | 2 | 2 |
  | serviço principal | 4 (5 sem julgar) | 3 | 1 | 0 |

  **O QUE ELE CORRIGIU NO DIA SEGUINTE (15/12/2026) — e ele já estava
  sem paciência: "mais uma vez... já está acabando a paciência".**
  Foi a terceira vez explicando a mesma coisa, e a culpa é minha.
  - **Três cortes que aprovei estão errados** (fotos 599/598, 729/728,
    630/629/628): "cortes imprecisos, é só comparar com uma que nós
    dois aprovamos". Pus cada uma ao lado de uma aprovada, em tamanho
    cheio, e a diferença aparece na hora: de longe são retângulos de
    lados retos; de perto a borda é em DENTES, com pedaço de asfalto
    quebrado na beirada, e nas aprovadas é uma linha só, com o risco
    do disco passando do canto ou parede vertical lisa. **É o erro da
    v6 de novo (julgar o FORMATO), agravado por eu ter olhado
    miniaturas** — três fotos numa prancha, cada uma com ~520 px.
  - **Na OS 26110479238 quem mudou foi ele**: reviu as outras fotos e
    "aparentemente a equipe usou a serra" — o asfalto (485/484,
    496/494/493) é conforme. **Isso DESFAZ o que escrevi aqui ontem**:
    eu tinha chamado esses dois de "erros da IA" e de prova de que o
    asfalto herda da base. Não são prova de nada. A base dessa OS
    (471/470/469), que os dois reprovamos, ficou em aberto.
  - **Leito terra, sinalização e fachada: NÃO SE JULGA** — nas cinco
    que deixei sem veredito, "você está certo". Eu tinha escrito
    "leito terra é conforme"; o certo é a IA não dar veredito.
  - **Piso especial é conforme sem requadro** (foto 825): a régua do
    corte não se aplica.
  - 719/718/717 (concreto sobre terra): "talvez nem devesse ter sido
    feito" — caso à parte, fora da conta.

  **A conta das 45 depois da correção:** 40 julgadas, 35 iguais, 3
  aprovadas errado (as três acima), 1 reprovada errado (o piso
  especial), 1 caso à parte. Não é rodada cega — é o mesmo teste com
  o gabarito corrigido.

  **A `REGRA_v8.txt` nasce disso, e muda o JEITO de olhar, não só o
  texto:** uma foto por vez em tamanho cheio, nunca miniatura; com as
  pranchas de referência dele ao lado (cortes que aprovou e que
  reprovou — ficam em `referencias/`, fora do repositório); **só
  aprova com sinal POSITIVO de serra** (risco do disco passando do
  canto, parede vertical lisa, borda que de perto é uma linha só) —
  sem sinal, "não dá para julgar", nunca "conforme". Calçada e
  concreto a IA não julga enquanto a régua dele não estiver escrita.
  **A v8 NÃO foi testada às cegas: não sobra material.** Só com OS
  que ele ainda vá julgar.

  **PRIMEIRO TESTE DA v8 (15/12, 10h40) — ele pediu "faz mais um
  teste com as novas regras?", e havia material que eu não tinha
  visto:** as 43 fotos das 11 etapas de veredito MISTO (a rodada das
  45 só pegou etapa de veredito único). Uma por vez, tamanho cheio,
  às cegas (`montar_fotos_v8.py`). **Julguei 17: 15 iguais, NENHUMA
  aprovada que ele reprovou**, 2 reprovadas que ele aprovou; 26 sem
  veredito. Os 12 cortes de asfalto do lote ele reprovou, e a IA
  reprovou os 12 — inclusive os de longe.

  **O QUE ESSE TESTE NÃO PROVA, e é a metade que falta: não havia
  NENHUM corte de serra aprovado no lote.** Os "conforme" dele ali são
  fachada, sinalização, bloquete e piso especial. A v8 ficou mais
  dura; se ela passou a reprovar corte bom, este teste não tinha como
  mostrar. **"Passou" só vale se o teste tinha como falhar** — e do
  lado de aprovar, este não tinha.

  **As duas diferenças:** a 650 está como conforme com a observação
  "não foi cortado com serra clipper", igual à da 648, da mesma etapa,
  que ele reprovou — parece clique trocado dele. A 341 é minha: li
  bloquete como concreto e reprovei um buraco que ele aceita ("a rua
  não é de asfalto, é de bloquete").

  **ELE CONFERIU AS 43 (15/12, 10:26): "todo o restante, você tem
  razão".** Só comentou a 283, que a IA deixou sem veredito: "dá para
  ver que não está bem recortada, porém você tem razão quanto a foto
  estar ruim" — ou seja, em foto ruim ele ainda enxerga o corte, e a
  IA se abster ali é aceito. A 650 fica como clique trocado e a 341
  como erro meu (bloquete).

  **POR QUE AS ETAPAS SÃO MISTAS: O VEREDITO DELE NÃO É SÓ SOBRE O
  CORTE.** Nas 26 que a IA não julgou ele julgou outra coisa, e as
  observações dizem o quê:
  - **foto da fachada**: conforme se mostra como estava antes; não
    conforme se "poderia ser mais ampla" ou "não mostra a calçada";
  - **sinalização**: conforme se a foto existe;
  - **bloquete**: conforme — "a rua não é de asfalto", não há serra;
  - **passeio cimentado sem requadro**: não conforme, "totalmente
    fora do decreto";
  - **cimentado do cavalete**: julga o capricho.
  **Sessenta por cento das fotos dessas etapas a IA não julga pela
  regra do corte.** Se a ideia for a IA cobrir o julgamento dele
  inteiro, são outras réguas (a da foto, a da calçada), e nenhuma
  está escrita. A do corte de asfalto é a única que tem regra.

  **A lição, que é de método e não de regra: quando ele já explicou
  uma coisa, a correção seguinte tem de mudar COMO eu olho, não só o
  que está escrito.** Em 14/12 ele disse "as linhas não estão feitas
  com a precisão da serra"; eu pus isso na v7 e continuei olhando
  retângulos em miniatura. E não pedir a ele para rever foto por foto
  de novo: o que ele mandou fazer — comparar com uma aprovada — eu
  posso fazer sozinho.

  **SEGUNDO TESTE DA v8, O LADO DE APROVAR (15/12, 10h45) — ele
  perguntou "o que fazer agora?" e eu fiz o que não dependia dele.**
  32 fotos da etapa de base (compactar e selar) com veredito dele, 20
  conformes e 12 não, sorteadas sem eu ver o veredito
  (`montar_base_v8.py`), uma por vez em tamanho cheio. **Não é às
  cegas por inteiro:** 20 das 32 já tinham passado por mim em 14/12,
  com a v7, em pranchas; uma (3498) é a mesma cena de uma foto de
  referência e não conta.

  | ele julgou | a IA igual | a IA oposta | sem veredito |
  |---|---|---|---|
  | conforme (20) | 16 | **0** | 4 (fachada, de longe, borrada) |
  | não conforme (12) | 8 | **3** | 1 |

  **A pergunta do teste está respondida: a v8 NÃO reprova corte bom**
  (0 em 20). **E apareceu o que o primeiro teste não mostrou: ela
  ainda APROVA corte ruim** — fotos 678 (OS 2642942232, "não foi
  utilizado serra clipper") e 773/772 (OS 26110419142, "equipe
  começou cortando uma parte com a serra clipper e as outras três
  partes não"). Somando os dois testes da v8: 23 cortes reprovados por
  ele que a IA julgou, 20 reprovados e 3 aprovados. **A frase "não
  aprovou nenhum corte ruim", que eu disse a ele de manhã, valia só
  para o primeiro lote.**

  **O que eu deixei passar, e é o mesmo erro pela terceira vez, um
  degrau abaixo:** a foto inteira de 800 px ainda é miniatura DA
  BORDA. Nas três, a borda parecia "uma linha" na foto inteira e
  ondulava no recorte ampliado 2x — e eu só ampliei quando tive
  dúvida. Na 773/772 vi a linha de serra de UM lado e aprovei,
  explicando o lado torto por conta própria ("encosta na sarjeta").
  Entrou na `REGRA_v8.txt`: ampliar CADA borda antes de aprovar; todas
  as bordas visíveis têm de ser linha; um lado de serra não aprova;
  se for preciso explicar uma borda irregular para aprovar, o veredito
  é "não dá para julgar". **Esses quatro itens NÃO foram testados** —
  e não há mais foto de base que eu não tenha visto com o veredito.
  O teste que sobra é com OS novas.

  **ELE VIU AS TRÊS E FOI SECO (15/12, 10:53): "você errou nas três
  primeiras, as bordas estão bem irregulares".** "Bem irregulares" —
  para ele não é caso de fronteira, é evidente. Então o meu olho na
  foto inteira não erra por pouco. **O "conforme" da IA é o lado
  fraco:** nos dois testes da v8, quando ela disse "não conforme"
  acertou 20 de 22 (e as duas são o clique trocado e o bloquete);
  quando disse "conforme", 16 de 19. Enquanto isso não mudar com OS
  novas, a IA não serve para APROVAR sozinha — só para apontar o que
  reprovaria. Contei de novo o material: das 116 fotos de base, 15
  nunca passaram por mim, mas só 4 são de etapa cujo veredito eu não
  vi — não dá teste.

- **A SESSÃO DO SITE NÃO TEM `user`. Quem é a conta sai do TOKEN
  (`idDaSessao(sess)`).** *(Bryan, 14/12/2026: clicou em "Exportar as
  que eu julguei" e a tela respondeu "Não achei a sua conta na sessão.
  Saia e entre de novo" — e sair e entrar não adiantava.)* A sessão
  guardada é `{access_token, refresh_token, expires_at, perfil}`, e
  nada mais. Eu escrevi `sess.user?.id`, que é sempre vazio.

  **Eram SETE lugares, e seis estavam errados calados desde 02/12:** a
  aba CONVIAS gravava em branco quem criou a etapa, quem arrastou a
  ordem, quem moveu a OS, quem subiu a foto e quem salvou o relatório
  — e, o que pesa, **o pedido de fotos feito por gente ia com
  `pedido_por` nulo**, que é exatamente a marca do pedido do robô. A
  regra "gente na frente de robô" nunca valeu para o botão do CONVIAS:
  quem clicava entrava atrás da varredura. Provado no navegador
  (`scripts/teste_visual/teste_convias_quem.js`): no código de antes o
  pedido sai com `pedido_por: null`; no de agora, com o id.

  **Por que nenhum teste pegou: TODOS montavam a sessão com
  `user:{id:...}`, um campo inventado.** O teste do botão passou em
  14/12 de manhã contra uma sessão que não existe. E o teste novo do
  CONVIAS passou na primeira vez com os argumentos da conferência
  trocados — sempre verdadeiro. **Dado de teste tem de ter o formato
  do dado de verdade, copiado de onde ele nasce (`onOk({...})` no
  login), não lembrado.** O campo foi tirado de todos os testes.

  **O que eu não vi: o banco de verdade aceitar o id nessas colunas.**
  São todas `UUID REFERENCES auth.users(id)` no repositório, e o id é
  o da própria conta. Se algum botão do CONVIAS passar a dar erro ao
  salvar, é por aqui.

## Análise — o relatório do pedido julgado

- **A IA FICOU DE LADO, e quem julga é ele.** *(Bryan, 15/12/2026:
  "decidi por hora deixar de lado o julgamento da IA, vou fazer eu
  mesmo por enquanto".)* Os testes da v8 ficam como estão acima. **Não
  voltar a oferecer a IA sem ele puxar o assunto.**

- **O PEDIDO INTEIRO JULGADO GERA PDF E PLANILHA, com o ranking das
  equipes.** *(Bryan, 15/12/2026: "as fotos que eu selecionar conforme
  e não conforme devem gerar um relatório em pdf e com planilha também
  mostrando qual equipe acertou e errou, como um ranking e também
  mostrando cada erro e acerto".)* Dois botões no cartão do pedido
  finalizado. A conta e os dois documentos moram no
  `src/relatorioAnalise.js` (roda sozinha:
  `node scripts/teste_relatorio_analise.mjs`); o PDF e a planilha
  recebem o MESMO resultado e nenhum dos dois recalcula.

  **Só entram "conforme" e "não conforme"** — é o pedido dele. "Não
  serve" e "não dá para julgar" ficam de fora, e o relatório diz
  quantas eram.

  **TRÊS REGRAS SÃO PROPOSTA MINHA, e ele ainda não disse sim** — a
  frase dele não decide nenhuma das três:

  1. **O ranking conta SERVIÇO, não foto.** Serviço = OS + etapa +
     equipe (+ superfície marcada). Contando foto, quem tira oito fotos
     do mesmo remendo ruim leva oito erros. A contagem de fotos vai ao
     lado, na mesma linha.
  2. **Uma foto não conforme reprova o serviço** — a regra dele de
     23/11. Pesa: no pedido 6 de verdade, as fotos dão 44% conformes e
     os serviços 29%. Quase todo serviço "misto" é fachada conforme +
     corte não conforme, então o serviço reprovado é o certo; mas uma
     equipe com 7 fotos boas e 6 ruins saiu com 0 de 4.
  3. **O erro fica com a equipe da etapa em que a foto foi marcada.**
     Ele reprova o asfalto final quando quem não usou a serra foi a
     equipe do serviço principal ("como a primeira equipe não cortou o
     asfalto direito...") — e aí o erro cai na equipe do asfalto. O
     dado não diz de quem é a culpa; a observação dele diz, e por isso
     vai inteira no relatório. **Se ele reclamar que o ranking culpa a
     equipe errada, é por aqui**, e o conserto pede um campo novo na
     tela de julgar ("de quem é o erro"), não conta.

  A ordem é do maior para o menor % de serviços conformes; empatando,
  quem foi avaliado em mais serviços vem antes (5 de 5 pesa mais que 1
  de 1). Dentro da equipe, os erros primeiro.

  **O veredito que vale é o de quem gera.** Foto que só outra pessoa
  julgou entra com o veredito dela, marcada. Duas pessoas discordando
  na mesma foto: cada uma vê o seu no relatório que gerar.

  **O PDF é o caminho do CONVIAS** (aba nova + impressão do navegador),
  com três diferenças: **a aba abre NO CLIQUE**, antes de buscar as
  fotos (aberta depois de uma espera o navegador a bloqueia como
  pop-up), e nasce dizendo "montando"; **as fotos são as MINIATURAS**
  de 320 px (13 KB contra 97 — o tráfego do Supabase é contado, e a 4
  por linha a miniatura dá ~180 pontos por polegada no papel); e
  **cada equipe começa numa página**, para dar para imprimir só as
  folhas de uma. **Não leva a marca do relatório do CONVIAS**: aquela
  é a da Sabesp, e isto é um documento interno sobre as nossas equipes.

  **O botão só aparece no pedido finalizado** — de meio pedido sairia
  um ranking com cara de pedido inteiro. Se um dia ele quiser o
  relatório antes de terminar, o documento precisa dizer "parcial" no
  topo.

  **A `analise_foto.data_execucao` está vazia nas 1.105 fotos que ele
  julgou**, e a hora das fotos de álbum é a do envio, não a do serviço.
  O relatório não mostra data por serviço por isso; o dia é o do
  pedido.

  **O QUE EU VI E O QUE NÃO VI.** Vi: a conta com casos montados (40
  verificações, oito sabotagens da regra, todas acusadas — a primeira
  vez que tirei a equipe da chave o teste passou, porque no dado não
  havia a mesma etapa feita por duas equipes; só com o caso montado
  acusou); os botões num navegador
  (`scripts/teste_visual/teste_relatorio_analise.js`); e o relatório
  inteiro com os vereditos DE VERDADE dos pedidos 6 e 288 (27 páginas,
  14 equipes, 154 fotos), página por página. **Não vi: a aba do PDF
  carregando as fotos no navegador dele.** No navegador de teste, a
  aba aberta pelo `window.open` não recebe as imagens da rota de
  mentira (o pedido fica parado — medido à parte, até no caminho do
  CONVIAS); o que conferi foi o MESMO documento numa aba comum, que
  espera as cinco fotos e chama a impressão uma vez. O mecanismo é o
  do CONVIAS, que funciona para ele.

## CONVIAS — coleta automática das fotos

- **O robô passou a buscar as fotos sozinho, e o motor é a CARTEIRA.**
  A ideia é do Bryan: o robô do pendente já puxa a carteira de hora em
  hora, então comparar a carteira de agora com a de quando coletamos é
  uma consulta, contra uma varredura do GEOCALL. A assinatura são três
  campos de TODOS os serviços da OS juntos — `Status da OS`,
  `Causa Resultado`, `Data Fim Execução`. Medido em 04/12/2026 nas 33
  OS de CONVIAS que estavam na carteira: 26 têm Causa e Data Fim
  vazias, logo assinatura estável, que é o que importa — varredura que
  acha mudança em toda OS todo dia não é sinal nenhum.

  **O que ficou fora, e por quê:** `Tempo Residual` é contagem
  regressiva e muda em toda linha a cada hora (entrando, toda OS
  "mudaria" toda hora); `Status da Operação` é idêntico ao
  `Status da OS` nas 33 linhas medidas; `Formulário de Baixa` andou
  exatamente junto com o `Causa Resultado` (7 e 7).

- **O segundo sinal é a `execucao`, e é ele que pega o passado.** Das
  64 OS marcadas, 31 já saíram da carteira — para elas não existe mais
  assinatura. Medido em 04/12/2026: 76 etapas em 35 OS, e **zero com
  resultado vazio ou "-"**. Então toda linha da `execucao` é etapa
  TERMINADA, e a contagem dela é quantas etapas finalizadas deveriam
  ter foto. É medida, não dedução — e é o que faz o portão abaixo ser
  confiável.

- **ETAPA SINCRONIZADA NA RUA NÃO TEM FOTO AINDA, e a OS não pode ser
  dada por encerrada por causa dela.** *(Bryan, 04/12/2026: "eles
  sincronizam na rua, mas as fotos ainda não aparecem no geocall,
  muitas vezes dependem do serviço estar de fato finalizado, apesar de
  mostrar o clipe como se a foto estivesse lá".)* O robô já pulava
  etapa sem resultado; o que faltava era o contrário — contá-la e
  dizer para fora. Sem isso a OS seria coletada uma vez, marcada em
  dia, e a foto que nasce quando o serviço termina **nunca** seria
  buscada; e na tela a OS pareceria completa, que é o pior desfecho
  desta ferramenta. A coluna é `convias_coleta.etapa_aberta`, e a OS
  volta a ser visitada no dia seguinte.

  O `etapasSemResultado` conta separado do `etapasPuladas` de
  propósito: lá dentro também estão as de FIM DO DIA, que são o
  contrário — etapa terminada, de quem volta amanhã. E ele é contado
  ANTES do pular por clipe: na outra ordem, etapa sem resultado e sem
  clipe saía pelo outro `continue` sem nunca ser contada, e a OS era
  dada por encerrada com etapa em aberto. A regra do clipe está
  desligada, mas ligá-la é uma linha de config — a ordem é a trava.

- **A OUTRA METADE DO ADENDO É O CLIPE QUE PROMETE E NÃO ENTREGA.** O
  robô já media isso ("⚠ tem clipe e não rendeu foto") e deixava só no
  log, sem contador. É literalmente o que o Bryan descreveu — "apesar
  de mostrar o clipe como se a foto estivesse lá" — e era o caminho
  pior: etapa com resultado PREENCHIDO e clipe vazio não acendia o
  `etapa_aberta`, a OS era selada em dia, as três condições de parada
  ficavam satisfeitas e a foto nunca mais era buscada, com a tela
  dizendo "0 foto(s)" em cinza. Hoje acendem o `etapa_aberta` quatro
  coisas: etapa sem resultado, clipe sem foto, etapa que não abriu e
  foto que não baixou.

- **ZERO ETAPA NA TELA NUMA OS QUE TEM ETAPA NA `execucao` É TELA
  QUEBRADA, não OS vazia.** Esse é o modo de falha mais caro deste
  robô (23/11/2026: "numa rodada inteira o robô releu a lista da OS
  anterior sem desconfiar"; e `el.click()` não reclama de nada). Com o
  ramo novo de "pronto, sem foto", ele passaria como "nenhuma equipe
  passou ainda", código 0, cinza na tela e a OS selada em dia. A
  conferência é de graça porque o `convias_coletada` já lê a contagem
  da `execucao`: o robô manda quantas etapas VIU, e divergindo das que
  existem o banco recusa marcar a coleta e o robô sai com código 1.

- **Coleta que consegue LER a tela zera o freio das tentativas — e por
  isso a revisita diária precisou de teto próprio.** Uma etapa que
  nunca abre, ou um serviço abandonado sem resultado por semanas, lê a
  tela bem todo dia: `tentativas` voltava a 0 em cada coleta e a OS era
  recoletada a cada 21h para sempre. O `revisitas` conta só as voltas
  do adendo, para em 10 (dez dias, uns 15 min de GEOCALL no total) e
  zera quando o estado da OS muda de verdade. Provado no Postgres
  local: 11 visitas e depois silêncio, e uma baixa nova solta o teto.

- **Onde a varredura PARA.** Uma OS deixa de ser visitada quando saiu
  da carteira, não ganhou etapa nova na `execucao` e não ficou etapa
  aberta na última coleta. As três juntas significam que não há mais
  nada para chegar. E o freio: três enfileiramentos sem coleta boa e
  aquele estado desiste — até o estado mudar de verdade, que zera a
  conta. Provado num Postgres local, os cinco motivos um a um, mais o
  freio soltando e travando de novo.

- **O TETO É PARA A DÍVIDA INICIAL, NÃO PARA O DIA A DIA.** *(Bryan,
  04/12/2026: "não entendi porque esse teto de 10 por rodada? e se as
  equipes atualizarem 15 serviços em uma hora?" — e o teto estava
  mesmo no lugar errado.)* São 64 OS e nenhuma na memória: sem teto, a
  primeira varredura enfileiraria 64 coletas e o GEOCALL ficaria mais
  de uma hora só nisso, atrasando o robô do pendente, que é o dado
  principal do site. Com teto de 8 a dívida escorre em oito
  varreduras. Mudança do dia a dia não tem teto: quinze serviços
  atualizados viram quinze na fila, e o ritmo é controlado onde já
  era — o robô drena um por vez e cede a vez ao orquestrador.

- **A VARREDURA AUTOMÁTICA SÓ ENFILEIRA DE NOITE, das 19h às 7h.** O
  robô de fotos entra no GEOCALL com o login do Bryan (552656), e
  sessão de robô disputando com sessão de gente derruba a coleta —
  medido em 26/11/2026. A regra de uso que nasceu dali ("não mexer no
  GEOCALL enquanto houver pedido sendo coletado") funcionava porque a
  coleta só acontecia quando alguém clicava; **a automação quebrou
  essa premissa, e eu não tinha pensado nisso.** A prova veio na
  primeira rodada de verdade: 04/12/2026, 09:21, a primeira OS falhou
  nas duas tentativas enquanto o Bryan trabalhava no sistema.

  **A janela vale só para ENFILEIRAR, nunca para coletar.** A fila
  continua sendo drenada a qualquer hora, porque pedido de gente tem
  de ser atendido no instante em que a pessoa clica — e ela sabe sair
  do GEOCALL, o robô não.

  **E existe o botão "varrer agora" na aba**, que passa por cima do
  relógio, da carteira e da janela (`p_forcar`). *(Bryan, 04/12/2026:
  "tenho que ter a opção de fazer essa varredura manualmente, só para
  nossos testes".)* Para o botão existir, o `convias_enfileirar`
  precisou ser `SECURITY DEFINER` — quem está logado não tem, e não
  deve ter, escrita na `convias_coleta` nem na `analise_pedido`. **A
  trava passou a ser de duas peças que andam juntas:** o `IF` no
  começo do corpo libera quem vem sem `auth.uid()`, porque esse é o
  robô, e é o `REVOKE ... FROM anon` que impede a chave do bundle de
  chegar a esse corpo — ela também vem sem uid. Tendo uid, a pessoa
  precisa do `pode_convias`. Provado no Postgres local: robô de dia
  dá 0, robô forçando passa, gente sem `pode_convias` é recusada,
  gente com ele passa.

  **A alternativa descartada** era trocar o robô de fotos para a conta
  emprestada do funcionário da Sabesp (40043). O Bryan já tinha
  decidido em 26/11 não depender dela, e continua valendo: conta cuja
  senha a gente não controla é dependência pior que esperar a noite.

- **GENTE NA FRENTE DE ROBÔ, na fila do `analise_pedido`.** A fila é
  FIFO e é a mesma para a Análise e para o CONVIAS; com a varredura
  enchendo-a sozinha, quem clicasse entrava atrás de até uma hora e
  meia de dívida do robô — enquanto a tela promete "leva alguns
  minutos". O `pegarPedido` passou a procurar primeiro pedido com
  `pedido_por` preenchido (é o id de quem clicou; o da varredura vem
  nulo), e só não havendo ninguém esperando é que pega o do robô. A
  separação é estrutural, não por texto.

- **A semente só vale para coleta que terminou LIMPA.** Uma foto de
  quatorze bastava para dar a OS por encerrada, e o caso está medido:
  18/11/2026, OS 26112417935, quatro etapas com foto e veio UMA.
  Semeada assim, as outras três nunca seriam buscadas e a tela diria
  "coletada". Fica de fora toda OS cujo último pedido falhou, voltou
  com OS incompleta ou carregou ressalva. E a data da semente é a da
  foto (`max(criado_em)`), não `now()` — senão uma coleta de 28/11
  aparece como "coletada 04/12", data inventada com cara de robô.

- **Teto 0 na varredura NÃO é varredura de mentira.** Ele só segura o
  motivo 'primeira coleta'; todos os outros passam e enfileiram de
  verdade, queimando uma tentativa do freio. Para só olhar quem está
  na fila e por quê, é um SELECT na `v_convias_coleta_fila` — a
  conferência (B) do arquivo é essa, e era o contrário antes.

- **A memória é escrita com o estado LIDO NO FIM DA COLETA**, não com
  o que a varredura viu ao enfileirar. A varredura compara o agora com
  o que está gravado: guardando o estado velho, a OS pareceria
  "mudada" em toda varredura seguinte, para sempre.

- **"Nenhuma foto" deixou de ser falha no CONVIAS.** Medido em
  04/12/2026: das 64 OS marcadas, **29 não têm uma linha na
  `execucao`** — equipe nenhuma passou, não existe foto para baixar.
  Pelo caminho antigo cada uma sairia `FALHOU: nenhuma foto` com
  código 1 no orquestrador: 29 alarmes para 29 não-problemas, e alarme
  que grita todo dia por nada é alarme que ninguém lê. A pergunta
  certa não é "veio foto?", é "havia foto para vir?" — só é falha se o
  robô não conseguiu LER (etapa que não abriu, foto que não baixou).
  **Na aba Análise nada mudou:** um dia com zero foto continua sendo
  falha, porque sempre houve execução em algum dia.

- **PASSAGEM QUE NÃO ENCERRA A OS SE PULA TAMBÉM NO CONVIAS, e isso
  está DECIDIDO.** *(Bryan, 04/12/2026: "quanto as etapas, pode pular
  como no robô das fotos".)* Medido no mesmo dia: 34 das 76 etapas das
  OS marcadas são `FIM DO DIA` (27) ou `CONTINUA — SERVIÇO NÃO
  CONCLUÍDO` (7), em 17 OS, e cinco dessas OS têm só etapas dessas.
  Levei a ele porque o argumento antigo — "a execução de verdade está
  em outra linha, com as mesmas fotos" — é suposição e não medida, e
  nessas cinco OS não existe a outra linha. Ele escolheu manter a
  regra: o risco do outro lado é a mesma foto entrar duas vezes com
  outro TSE, e aí teria de ser apagada à mão.

  **O que fica é a tela dizer isso na etapa**, em vez de a etapa
  aparecer vazia e quem monta o relatório da prefeitura concluir que a
  equipe não registrou nada. Havendo foto numa dessas passagens, ela
  entra pelo + da etapa, à mão. Se um dia o relatório sentir falta,
  o caminho de medir é ligar só para o CONVIAS — custa ~7 minutos de
  GEOCALL uma vez.

- **A regra "quais OS são CONVIAS" aparece em dois lugares, e é
  consciente.** A canônica é a `v_convias_os`, mas ela termina em
  `WHERE tem_convias()`, e `tem_convias()` lê a `perfis` por
  `auth.uid()` — nulo para a chave de serviço do robô, que leria ZERO
  OS. Repetir o predicado de uma linha (`'CONVIAS' = ANY(tags)`) é
  mais barato que afrouxar a trava da aba. A conferência (D) do
  `sql/convias_coleta.sql` compara as duas contagens, e é ela que pega
  a divergência se um dia a regra mudar de um lado só.

- **A `v_convias_coleta_fila` não é liberada para o navegador.** Ela lê
  `os_nota`, `execucao` e `pendente_os` sem a trava da aba (ver
  acima), então a trava dela é não dar SELECT a anon nem a
  authenticated. A tela cruza a `convias_coleta` com a lista de casos
  que já tem — custa nada e não abre porta.

## CONVIAS — a aba que "não respondia"

- **A TELA DIZIA "RODE O SQL" PARA QUALQUER FALHA, e isso era mentira
  desde o segundo dia.** *(Bryan, 09/12/2026, com a print: "algumas
  vezes está acontecendo isso nessa aba".)* O `paginar` do
  `src/convias.js` devolvia `null` para toda resposta ruim, e a aba
  traduzia todo `null` como "As views não responderam. Rode o
  sql/convias_casos.sql" — com as views no lugar havia uma semana. E
  ainda apagava a lista que estava na tela e escrevia "0 caso(s)".
  **Mensagem que acusa a causa errada é pior que mensagem nenhuma:**
  manda rodar um arquivo que não tem nada a ver.

  Agora a leitura devolve o MOTIVO (`motivoDaFalha`): demora, sessão
  vencida, conexão, view ausente, ou outro — este com o código e a
  frase do banco na tela, para a próxima vez não ser adivinhação.
  Demora e conexão ganham uma segunda tentativa antes de virar aviso;
  a lista da última leitura boa fica; e "rode o sql" só aparece para
  404 / `PGRST205` / `42P01`, que é quando a view não existe mesmo.
  A faixa do robô segue a mesma regra. Conferido num navegador, cinco
  cenários.

- **A CAUSA ERA DEMORA, E ESTÁ MEDIDA** (`sql/diag_convias.sql`,
  09/12/2026, no banco de verdade): a lista da aba levou **9.800 ms
  na primeira vez e 1.412 ms na segunda**, contra o limite de 8.000 ms
  da conta logada. É isso o "algumas vezes": com a `execucao` fora da
  memória o banco corta a consulta; com ela na memória, passa. Dos
  9,8 s, **7,3 s eram UMA leitura** — a `execucao` inteira, 185 mil
  linhas em ordem de índice, só para achar o PDE de 72 OS. A tabela
  foi de ~44 mil para ~232 mil linhas em 07/12.

  No Postgres local, com o mesmo volume, a mesma consulta levava 0,7 s
  — máquina rápida com tudo na memória. **Medida local diz se o plano
  é ruim; só o banco de verdade diz se passa do limite.**

  **O DIAGNÓSTICO MORREU NA PRIMEIRA TENTATIVA, e a lição vale para
  todo arquivo de medir deste banco.** A primeira versão juntava as
  linhas numa tabela TEMPORÁRIA dentro de `BEGIN ... ROLLBACK`.
  Funcionou no meu Postgres e no SQL Editor do Supabase deu `42P01:
  relation "diag_convias" does not exist`. **Eu não sei por quê** — o
  editor não manteve a tabela de um comando para o outro, e é só isso
  que dá para afirmar. A segunda ideia, um SELECT único com
  `query_to_xml('EXPLAIN ...')`, o Postgres recusa ("EXPLAIN is not
  allowed in a non-volatile function"). O molde que ficou: **uma
  função permanente e fechada (`REVOKE ... FROM PUBLIC, anon,
  authenticated`) + um SELECT nela.** Testado com cada comando numa
  sessão própria, que é o pior caso. O `diag_cadastro.sql` tinha o
  mesmo defeito e nunca tinha sido rodado; está marcado no topo.
  **Testar no meu Postgres não é testar no editor do Supabase** —
  nada que precise sobreviver entre dois comandos pode ser temporário.

  **O que me enganou no caminho:** a primeira medida local deu 0,15 s
  e eu quase escrevi "não é a view". Os dados de teste é que estavam
  errados — toda OS marcada tinha só entrada `inicial`, a junção dava
  zero linhas e o Postgres nem executava a parte pesada (`never
  executed` no plano). **Medida rápida demais também se confere:**
  olhar no plano se o pedaço suspeito rodou.

- **O CONSERTO É O `sql/convias_views_leves.sql`, e ele é o arquivo
  VIVO das duas views** — o `sql/convias_casos.sql` ficou como
  registro do porquê das regras e leva um aviso no topo para não ser
  rodado de novo. As views passam a buscar, para cada OS marcada, só
  as linhas dela (`LEFT JOIN LATERAL` por `numero_os`, o começo da
  chave da `execucao` e da `os_entrada`). No teste local: as mesmas OS
  e os mesmos casos, linha a linha, em 3 ms contra 435; e a linha do
  tempo de um caso, que lê a `v_convias_os`, de 1.030 ms para 5.

  **RODADO em 09/12/2026, 11:47, e a conferência de dentro passou:**
  72 OS e 60 casos idênticos linha a linha, a linha do tempo com as
  mesmas 123 etapas, e a lista da aba de **13.756 ms para 10 ms e
  7 ms**. O "antes" dessa rodada foi pior que o do diagnóstico (9,8 s)
  — o mesmo banco, vinte minutos depois —, que é o retrato do
  "algumas vezes": o tempo dependia do que estava na memória.

  Ele só foi escrito DEPOIS de ler a definição viva no diagnóstico (é
  a mesma do repositório, conferida) e de saber que a
  `v_convias_linha_tempo` depende da `v_convias_os`. Três coisas que
  ele tem de manter:

  1. **`CREATE OR REPLACE VIEW ... WITH (security_invoker = on)`, e não
     `DROP`.** A regra do DROP (IDG/ISAP) não serve aqui: a
     `v_convias_linha_tempo` lê a `v_convias_os`, e derrubar uma leva a
     outra. As colunas ficam idênticas, então o REPLACE passa. **O
     `WITH` é obrigatório:** `CREATE OR REPLACE` sem ele APAGA as
     opções da view, e ela passaria a rodar como dona, por cima das
     regras das tabelas.
  2. **`OFFSET 0` no LATERAL da `v_execucao_final`.** Sem ele o
     Postgres desfaz o LATERAL, volta à junção comum e relê a tabela
     inteira — o plano fica igual ao de antes, sem erro nenhum.
  3. **A conferência é por DADO, e mora dentro do próprio arquivo:**
     um bloco `DO` só — que é um comando, logo ou acontece inteiro ou
     não acontece — guarda o que as três views devolvem, troca,
     compara linha a linha e, sobrando diferença, levanta erro
     mostrando qual. No SQL Editor as views devolvem ZERO linhas (não
     há usuário, `tem_convias()` é falso), então o bloco veste a conta
     de quem tem a caixinha (`set_config('request.jwt.claims', ...)`)
     e se recusa a valer se o "antes" vier vazio.

     **E conferência também se testa, com dado que a denuncie.**
     Sabotei a view nova de propósito (PDE mais antigo em vez do mais
     novo) e a conferência disse "idênticas" — DUAS VEZES — e instalou
     a view errada. O defeito não era dela: nos dados de teste nenhuma
     OS tinha dois PDEs, então certo e errado davam o mesmo. Só com
     doze OS de PDE trocado ao longo do tempo ela acusou. Foram quatro
     sabotagens no fim (ordem do PDE, PDE nulo, entrada `inicial`,
     junção sem o `tss`), todas recusadas sem mudar nada. **"Passou"
     só vale se o teste tinha como falhar.**

  As definições antigas ficam na `convias_views_backup_09dez` (fechada
  a anônimo e a conta logada), e o desfazer está comentado no fim do
  arquivo — testado: volta igual à cópia, com as opções.

- **A CARGA DO HISTÓRICO PESOU EM TODA VIEW QUE LÊ A `execucao`, não
  só nesta.** Produção, IDG e Carteira passam pela `v_execucao_final`,
  que reordena a tabela inteira a cada consulta. Nenhuma reclamou
  ainda, e o custo-base medido em 09/12 foi de **565 ms** com a tabela
  na memória (177.852 linhas) — folgado, mas é o número de um banco
  quente; frio, a CONVIAS foi de 1,4 s para 9,8. Se Produção ou IDG
  derem "o banco demorou" de manhã cedo, é por aqui. **Eu deveria ter
  feito essa conta em 07/12, antes de multiplicar a tabela por cinco.**

## Mapa de ocorrências

- **A contagem por setor sai do campo SF, NUNCA dos pinos.** O SF vem
  preenchido em todas as linhas; o pino depende de a rua existir na
  `coord_rua`. Hoje são 10 serviços sem ponto, em 7 ruas que a
  biblioteca realmente não tem — mas já foram 150, e podem voltar a
  ser se a biblioteca ficar para trás. Contar `pontos.length` é
  contar outra coisa. *(17/11/2026)*

- **A rua casa pelo MIOLO do nome, sem a palavra do tipo.** O
  pendente escreve "AVENIDA PAULO GUILGUER REIMBERG" e a coord_rua
  escreve "AV PAULO GUILGUER REIMBERG": com `=` entre os dois, 132
  dos 665 serviços ficavam sem pino. Eu olhei para a lista de
  avenidas e concluí que a biblioteca não tinha avenida — a
  biblioteca tinha, o rótulo é que não batia. Tirar o tipo junta 345
  pares de ruas que só diferem nele (VIELA CANARIOS e RUA CANARIOS),
  e tudo bem, porque quem desempata é o setor: dos 122 que passaram a
  ter pino, 121 acharam ponto do próprio setor. *(17/11/2026)*

- **Casamento por semelhança de nome está DESCARTADO.** Sobram 7
  ruas, e duas cheiram a digitação ("AGOSTINO" por "AGOSTINHO
  STEFFANI"). Adivinhar a rua a partir de um nome parecido põe o
  serviço na quadra errada, e pino errado é pior que pino nenhum.

- **Serviço que divide coordenada com outro é aberto num anel.** Dois
  serviços do mesmo imóvel recebem a MESMA coordenada da biblioteca e
  viravam uma bolinha só: no setor 259, 11 vazamentos desenhavam 8
  pontos, e a conta da lista não batia com o que se via. O
  afastamento é feito em pixels de tela, na câmera — em unidades do
  mapa ele sumiria justamente quando o mapa está todo na tela, que é
  quando mais se empilha. *(Bryan, 17/11/2026)*

- **O desempate de endereço é o SETOR, e ele já está na biblioteca.**
  A mesma rua existe em vários lugares: cinco "RUA PARANÁ", três "RUA
  SEIS". Procurar só pelo nome punha a OS a quilômetros — "RUA PARANA,
  28" do setor 260 caía 5,6 km fora. A `coord_rua` guarda o setor de
  cada ponto na oitava posição da lista (80,3% dos 239.743 pontos têm
  o campo). Com ele: 619 dos 622 serviços acham ponto do próprio
  setor. Testei também o centro do setor (erra 37) e o polígono (bom,
  mas é geometria no banco para ganhar nada).

- **A conta roda no banco, na `v_pendente_mapa`, e o
  `sql/mapa_ocorrencias.sql` é o ÚNICO arquivo que a cria.** No
  navegador seria baixar os 239.743 pontos a cada abertura, uns 12
  MB. A view foi conferida contra a mesma regra escrita em Python, na
  mesma foto da carteira: 758 pares, 758 iguais, zero diferença.
  Conferir contra a carteira ao vivo dá diferença de duas ou três
  linhas e não é defeito — é o robô tendo rodado no meio.

- **A aba recebe o `filteredRows`, não busca linha nenhuma.** Mesma
  unidade, mesmo `familiaTssVisivel`, mesmo `excludedTSS` da Pendente.
  Não existe lista de exclusão própria aqui, e não deve passar a
  existir: regra copiada é regra que diverge.

- **O `src/data/mapaSetores.js` é CÓPIA do controle-reposicao.** Se um
  setor mudar de contorno lá, aqui não muda. O conserto é trazer o
  arquivo de novo, não redesenhar.

- **O `PROJ` do mesmo arquivo saiu de um ajuste, e ele se prova
  sozinho:** `PROJ.K` ficou em 0,91496, que é cos(23,66°), a latitude
  daqui. Não foi escolhido — foi o que o ajuste encontrou, e é a prova
  de que a projeção é equiretangular. Com ele, 584 dos 622 pontos caem
  dentro do desenho do próprio setor; dos 38 restantes a mediana está
  a 20 m da divisa.

- **Nada de `setPointerCapture` no mapa.** Capturar o ponteiro na
  moldura faz o navegador entregar A ELA o clique seguinte, e o
  `onClick` do polígono nunca dispara: clicar num setor no mapa não
  fazia nada, enquanto clicar na lista ao lado funcionava. O arrasto
  ouve `pointermove` na janela, que resolve o mesmo problema (seguir
  o mouse para fora do mapa) sem roubar o clique. Conferido com e sem
  a captura, no mesmo teste. *(17/11/2026)*

- **OS PONTOS TÊM O MESMO TAMANHO, vermelho e verde.** *(Bryan,
  11/12/2026: "as bolinhas vermelhas estão maiores que as verdes,
  dando sempre a impressão que os serviços vencidos quase empatam com
  os no prazo, diminui".)* O vermelho era maior de propósito (6,1
  contra 4,1 px de raio — mais que o dobro da área), como segundo
  sinal para quem não separa verde de vermelho. O preço era o mapa
  mentir na proporção, e ele viu. **Não voltar a diferenciar pelo
  tamanho.** Ficou sem segundo sinal: quem tem daltonismo depende do
  número da lista e da dica do ponto. Se isso fizer falta, o caminho é
  um sinal que não aumente a mancha (um miolo, um contorno) — como
  proposta para ele ver, não direto. O vermelho continua sendo
  desenhado POR CIMA do verde quando os dois se encostam.

- **AS RUAS APARECEM APROXIMANDO, com o nome escrito ao longo delas.**
  *(Bryan, 10/12/2026: "conseguimos colocar o nome das ruas no mapa
  que temos? claro, só aparecem aproximando".)* De longe o mapa é o de
  sempre. O traçado e os nomes são do OpenStreetMap — a malha que o
  `montar_base` já baixava para conferir coordenada
  (`scripts/ruas_osm.json`, 39 MB, fora do repositório). O
  `scripts/ruas_mapa.cjs` recorta o polo, passa para as coordenadas do
  desenho com o MESMO `PROJ` dos pinos, emenda os pedaços e grava o
  `src/data/ruasMapa.json` (382 KB, 140 no fio; 5.852 linhas, 4.528
  nomes). **Esse vai para o repositório**, e o site só o baixa quando a
  aba Mapa abre. Rodar o script de novo só se a malha for baixada de
  novo ou o `mapaSetores.js` mudar.

  **O CRÉDITO "© OpenStreetMap" NA LEGENDA É EXIGÊNCIA DA LICENÇA
  (ODbL). Não tirar.**

  **Por que OpenStreetMap e não a base de logradouros da Sabesp:** o
  Mapa abre para toda conta criada (ver Permissões), e o arquivo vai
  dentro do site, legível sem login. Dado público pode; cadastro da
  Sabesp não. O preço é o nome ser o do OpenStreetMap, que em algumas
  ruas difere do GEOCALL.

  **Cada classe de via aparece a partir de um zoom** (`RUAS_APARECE`:
  vias grandes, avenidas, ruas, vielas) **e o nome só é escrito quando
  CABE no pedaço da rua que está na tela** (`RUAS_NOME`,
  `maiorTrechoVisivel`). Não cabendo, caindo em cima de outro nome, ou
  numa esquina fechada, não escreve: nome espremido ou quebrado é pior
  que nome nenhum para quem lê este site. Por isso, mesmo bem perto,
  parte das ruas fica sem nome — é a regra, não defeito.

  **É desenhado direto no SVG, fora do React**, como a câmera: quatro
  `<path>` (um por classe) com só as ruas dos quadrados da grade que
  estão na tela, refeitos quando muda o que está na tela; os nomes
  esperam a câmera parar 140 ms. O traço usa
  `vector-effect: non-scaling-stroke` (espessura em px de tela sem
  conta nenhuma). **A camada não recebe clique** (`pointerEvents:
  none`): quem responde continua sendo o setor embaixo. O zoom máximo
  foi de 16 para 60 (`RUAS_ZOOM_MAX`), senão rua de 60 m não teria
  onde escrever o nome.

  **A emenda para em bifurcação**: o OpenStreetMap corta a rua a cada
  esquina, e o script junta ponta com ponta só quando há UM vizinho do
  mesmo nome — com dois, não adivinha para que lado a rua continua.

  **O que eu sei que está pior:** no tema CLARO as faixas entre os
  setores ficam brancas e a rua some dentro delas (linha clara em
  fundo claro). E o contorno dos setores é desenho à mão: rua de
  divisa pode passar alguns metros para o lado errado da linha.
  Conferido num navegador, em cinco níveis de zoom, nos dois temas;
  **com a carteira de verdade e na TV eu não vi.**

- **A ABA MAPA É UMA JANELA DO TAMANHO DA TELA, E FECHAR VOLTA PARA
  O PENDENTE.** *(Bryan, 10/12/2026: "o mapa fica apertado... melhor a
  pessoa selecionar os serviços e setores e o mapa abrir num modal", e
  depois de ver: "vale mais abrir direto dessa forma, e quando fechar
  for clicado, voltar para a aba pendente".)* Dentro da página o mapa
  dividia a largura com o menu e as duas listas e sobravam ~440 px;
  com as ruas isso ficou pouco. Na janela são 883×746 numa tela de
  1500×900.

  **Houve uma versão de uma hora com mapa pequeno na página e botão
  "Abrir mapa grande". Ele preferiu sem o pequeno — não trazer de
  volta.** A aba não tem mais "página": o `MapaView` devolve só a
  janela (famílias · mapa · setores, `position: fixed`), e os números
  da carteira foram para um cartão em cima das famílias. Quem decide
  para onde se vai ao fechar é o `App` (`aoFechar`).

  **CLICAR FORA NÃO FECHA, de propósito.** Fechar aqui é sair da aba e
  perder o ponto do mapa em que se estava; isso não pode acontecer por
  um clique que errou a borda. Fecham o "✕ Fechar" e o Esc — e **o Esc
  sai do setor primeiro e da janela depois**.

  O que há no setor aberto vai na coluna da direita, em cima da lista
  de setores. **As ruas comuns aparecem a partir de 3,4 px por
  unidade** (`RUAS_APARECE`; era 4,6): setor aberto na janela dá ~4, e
  ele abria só com as avenidas. Conferido num navegador, 16
  verificações (`scripts/teste_visual/teste_mapa_grande.js`), com uma
  carteira de mentira de 12 serviços; **com a de verdade eu não vi.**

## Cadastro de ligações

- **O RGI é a porta de entrada que não erra, e por isso a busca
  aceita ele direto.** O `rua` da tabela `ligacao` não é dado
  original da Sabesp: foi deduzido pela posição, no voto do trecho de
  via mais próximo (o pacote veio com o endereço vazio em 100% das
  linhas). Então a busca por rua + número depende justamente do campo
  mais frágil que a tabela tem — e nem o nome certo resolve, porque
  "RUA DOIS" existe várias vezes no polo. O RGI é chave primária: um
  por imóvel, sem grafia e sem repetição. E a equipe sempre o tem,
  porque é o número usado para abrir a OS no imóvel do vizinho.

  **Entrando pelo RGI, o endereço vira resposta em vez de pergunta** —
  a tela mostra a rua, o número e o setor do imóvel achado. Os
  vizinhos continuam saindo da COORDENADA, como já saíam, então nada
  do resto da tela muda.

  **A busca tenta o RGI com e sem o zero da frente.** Ele tem dez
  dígitos e começa com zero (`0566413035`), mas quem escreveu a
  tabela foi a importação do CSV, e importador que trata a coluna
  como número engole o zero. Perguntar pelas duas formas na mesma
  consulta custa o mesmo numa chave primária e dispensa saber qual
  delas ficou gravada. *(Bryan, 30/11/2026)*

- **A lista de ruas vem de uma tabela PRONTA (`ligacao_rua`), não da
  view.** A `v_ligacao_rua` agrupa a `ligacao` inteira, e a tela a
  pedia em seis páginas — seis contagens completas a cada abertura da
  aba, e de novo a cada renovação do token, para um dado que só muda
  quando o cadastro é reimportado. Em 09/12/2026, às 10:50, com o
  banco ocupado, ela estourou os 8 segundos que o Supabase dá à conta
  logada: `Cadastro: 500 ... statement timeout`. Minutos depois abriu
  sozinha. *(Bryan: "isso não deveria acontecer de qualquer forma,
  concorda?" — concordo.)*

  **O que a tela ganhou junto, e vale para qualquer aba:** uma demora
  (`57014`) ganha UMA segunda chance antes de virar erro, e quando
  vira a mensagem diz o fato em português — "o banco demorou, tente de
  novo, não há nada quebrado". Tela que falha por um soluço e mostra
  um JSON em inglês faz quem olha procurar defeito onde não há.

  **Rodar o `sql/ligacao_rua_pronta.sql` de novo sempre que a
  `ligacao` mudar** — reimportação, ou o `ligacao_apelidos.sql`. Sem
  isso a lista fica com os nomes de antes. **O desfazer está no
  site:** sem a tabela, a leitura cai na view antiga sozinha.

  **O que eu NÃO provei:** que foi a lista de ruas, e não outra das
  consultas da aba, a que estourou. É a única pesada (as outras são
  busca por índice), e a mensagem de erro é igual nas quatro. O
  `sql/diag_cadastro.sql` mede — roda a consulta da aba como a conta
  do Bryan e devolve o tempo de cada passo.

  **E o que eu descartei medindo:** que as regras de leitura de hoje
  tivessem deixado alguma aba mais pesada. A suspeita era séria — com
  regra na tabela, o Postgres deixa de usar índice para condição que
  passa por função nossa (`rua_miolo`), e a view do Mapa junta por
  ela. Montada num Postgres local com as 4.865 ruas e 239 mil pontos:
  0,34 s antes, 0,38 s depois, o mesmo plano. Não era isso.

## Admin — o Itinerário tem caixinha própria

- **PRODUÇÃO E ITINERÁRIO SÃO DUAS CAIXINHAS desde 14/12/2026.**
  *(Bryan: liberou Produção e IDG para uma conta "e apareceu itinerário
  para ela"; expliquei que as duas abas sempre olharam
  `pode_producao`, e ele respondeu "separa".)* A coluna é a
  `perfis.pode_itinerario` (`sql/itinerario_caixinha.sql`), e quem
  decide na tela é o `veItinerario(perfil)`. **Não juntar de volta.**

  **Quem tem a caixinha VÊ e GRAVA** — é a regra dele de 11/12 ("se a
  aba tiver habilitada, tem acesso a tudo menos importar"). Por isso o
  mesmo arquivo troca a `grava_operacao()` de "Produção ou Importar"
  para "Itinerário ou Importar": é ela que as regras de `itinerario`,
  `equipe`, `canteiro` e `tss_tipo` consultam. **A aba Produção não
  grava em nenhuma das quatro** — conferido no site, chamada por
  chamada: quem grava é a `ItinerarioView` e as janelas dela, e a
  "Frentes das equipes" da Análise.

  **Na primeira rodada o SQL marca Itinerário para quem já tinha
  Produção**, para ninguém perder a aba que usa; quem não deve ter se
  desmarca no Admin. Rodar de novo não remarca. Não pus o e-mail da
  conta no arquivo: e-mail de pessoa não vai para o repositório.

  **O DESFAZER ESTÁ NO SITE:** no banco sem a coluna o campo chega
  `undefined` e o Itinerário segue a Produção, como sempre. `false` é
  resposta; só a AUSÊNCIA cai na Produção. A ordem de rodar o SQL e
  publicar não importa.

  **O arquivo lê a `grava_operacao()` VIVA antes de trocar** e para,
  mostrando a definição, se ela não for a que ele espera. E ensaia
  vestindo uma conta de verdade com cada combinação (só Produção NÃO
  grava, só Itinerário SIM, só Importar SIM, nenhuma NÃO), desfazendo a
  mexida. No teste local: quatro sabotagens do arquivo, função viva
  diferente e função ausente — as seis recusadas sem mudar nada; e
  gravação de verdade na `itinerario` com cada tipo de conta.
  **O ensaio pergunta à FUNÇÃO, não grava na tabela**; a linha 5 do
  resultado diz em quantas das quatro tabelas a regra viva a consulta.

  **O ADMIN ESCONDE SÓ A CAIXINHA CUJA COLUNA FALTA.** Era tudo ou
  nada (`semOpcionais`): com duas caixinhas opcionais, quem não tinha
  rodado o SQL do Itinerário perderia a da Projeção junto. Agora
  pergunta coluna por coluna (`colunasFora`). **Toda caixinha nova
  leva `opcional`, e o teste dela tem de ter OUTRA opcional presente.**

  **O que ficou de fora, e eu sei:** o convite não oferece Itinerário
  (`soConta`, como a Projeção) — conta convidada com Produção nasce
  sem ele, e marca-se depois. E quem tem "Análise — pedir" sem
  Itinerário nem Importar abre a "Frentes das equipes" e leva erro ao
  salvar: ela grava na `equipe`. Já era assim com a Produção; não
  mexi sem ele pedir.

  **RODADO em 14/12/2026, 16:01, e passou no banco de verdade:** a
  `grava_operacao()` viva era a do repositório e foi trocada; o ensaio
  deu as quatro respostas certas e foi desfeito; 4 de 4 tabelas gravam
  por ela; nenhuma regra olha `pode_producao` direto. Seis contas
  tinham Produção e nasceram com Itinerário — desmarcar quem não deve
  ter é dele, no Admin. As duas rotinas que citam a caixinha Produção
  são as esperadas: `criar_perfil_novo_usuario` (copia o convite para
  o perfil) e `diag_producao` (a de medir, que veste uma conta com
  Produção). Nenhuma decide quem vê ou grava o Itinerário.

## Itinerário — logins e serviços

- **O NOME DO LOGIN NÃO DIZ O QUE ELE FAZ. O que cada login faz é
  MARCADO, por FAMÍLIA, na janela "Logins e serviços".** *(Bryan,
  11/12/2026: "o dono do login é demitido, a Sabesp não cancela o
  login dele nem cria um novo pra quem assumir, daí quem usa o login é
  de uma equipe que executa serviço diferente... minha ideia é
  selecionar o login e depois a família".)* "SAN INT - VAZAMENTO -
  GUSTAVO" pode estar na mão de quem faz desobstrução. **Não voltar a
  deduzir o serviço pelo nome do login.**

  **É FAMÍLIA, a da Sabesp — a do Pendente e do Mapa — e não a
  "frente"** que o cadastro antigo deduzia (VAZAMENTO, MOTO, OBRAS...).
  Foi a palavra dele, e é a que a equipe já lê em todas as telas. O
  que a família não separa (asfalto e passeio estão os dois em
  REPOSIÇÃO) resolve-se na janelinha de serviços (abaixo):
  `tss_bloqueado` tira um serviço de dentro da família marcada. **O
  `tss_extra` (um serviço sem a família) NÃO vale para login marcado**:
  a janela não o mostra, e regra que ninguém vê na tela dá serviço a
  login que parece não fazer aquilo. A coluna nova é a
  `equipe.familias`.

  **A TELA É A IDEIA DELE, EM DOIS PASSOS: escolhe o login na lista,
  marca as famílias em botões. A GRADE FOI RECUSADA — não trazer de
  volta.** A primeira versão era uma grade login × família, com
  números nos quadrados, botão Salvar, "marcar pelo que fizeram" e
  serviços em pílulas; eu a defendi por mostrar a coluna inteira.
  *(Bryan, no mesmo dia: "achei bem confuso... não gostei, tenta
  simplificar".)* A máxima não precisava da grade: virou UMA linha em
  cima ("Sem nenhum login que faça: ESGOTO (8 serviços)"). **Quando
  ele dá a ideia da tela, a primeira versão é a ideia dele; a minha
  variação vai como proposta, não no lugar.**

  **CLICAR NA FAMÍLIA ABRE OS SERVIÇOS DELA, e é ali que se marca.**
  *(Bryan, 11/12/2026, depois de marcar a maioria dos logins: "assim
  ficará muito generalizado... ao selecionar uma família, deve abrir
  um modal com as tss, porque nem sempre uma equipe faz todas as tss
  da família".)* Família nova abre com tudo marcado; a já marcada abre
  como está gravada. Há "marcar todos", "desmarcar todos" e "só os que
  ele fez"; cada serviço diz quantos há abertos e quantos o login fez.
  O botão da família passa a dizer "todos os serviços" ou "3 de 7
  serviços", e a lista de logins "REPOSIÇÃO (1 de 3)".

  **O que fica gravado é a família + os serviços DESMARCADOS
  (`tss_bloqueado`), não a lista dos marcados — de propósito.** Serviço
  novo que a Sabesp criar dentro da família entra sozinho para quem
  faz a família; com lista de marcados ele ficaria sem ninguém até
  alguém lembrar. Se ele preferir o contrário (serviço novo acusado na
  faixa "sem login" até ser marcado), é trocar para lista de marcados.
  O bloqueado casa pelo nome NORMALIZADO (`norm`), porque a lista de
  serviços junta três grafias: carteira, Resumo do Dia e histórico.

  **A lista de serviços da família inclui os que não têm nada aberto
  hoje** (`v_tss_familia`, lida pela janela) — só com a carteira do
  momento não daria para desmarcar um serviço que hoje está zerado, e
  ele entraria para o login no dia em que aparecesse. Sem a view no
  banco a lista cai para o que está aberto + o que foi para a rua em
  15 dias, calada.

  **A faixa "sem login" diz o SERVIÇO quando só parte da família ficou
  sem ninguém** ("DESOBSTRUÇÃO: DESOBSTRUIR REDE DE ESGOTO (7)"), e o
  nome da família só quando ela inteira está sem login. Dizendo só a
  família, a faixa acusaria uma família que tem login marcado.

  **NÃO HÁ BOTÃO SALVAR NA JANELA: grava o "Confirmar" da janelinha**
  (e o "Tirar esta família"). Os pedidos vão em fila, um de cada vez,
  na ordem; falhando, a marca volta e a tela diz que não gravou. Só
  `familias` e `tss_bloqueado` são gravados — `ativa`, `tss_extra` e o
  resto do cadastro não são tocados. Confirmar sem nenhum serviço é
  tirar a família; tirada a última, `familias` volta a nulo ("falta
  marcar"), não lista vazia.

  **LOGIN SEM FAMÍLIA NÃO FAZ SERVIÇO NENHUM — deixar sem É a
  marcação.** *(Bryan, 11/12/2026: "tem logins que eu deixei sem
  famílias propositalmente, e o sistema está jogando serviço para
  eles", ENCARREGADO - SIDNEI FERREIRA e ENCARREGADO PROGRAMACAO - YURI
  MENDES.)* Eu tinha escrito e dito a ele o contrário ("o que você não
  marcar segue o cadastro antigo"), pensando em não mudar nenhum login
  sozinho. Para ele, não marcar é dizer que não faz. Então: havendo UM
  login marcado no banco (`modoNovo`), o cadastro antigo de frentes
  não vale mais para ninguém — nem no Sugerir, nem na lista "livres
  para esta equipe", nem na conta do "sem login". `familias` nulo e
  lista vazia são a mesma coisa (`loginMarcado` exige ao menos uma). O
  cadastro antigo só roda no banco em que ninguém foi marcado.
  **Não trazer a convivência de volta.**

  **UMA TELA SÓ PARA "QUEM FAZ O QUÊ": no modo novo o botão Frentes
  não aparece, e o Cadastro do login perdeu a parte de frentes e
  serviços.** *(Bryan, 11/12/2026: "esse 'Logins e Serviços' nem
  precisava, concorda?" — e ele tinha razão em boa parte: o Cadastro
  antigo já deixava marcar frentes e tirar ou pôr serviço um a um.
  Mostrei os dois caminhos, ficar só com a nova ou voltar para a
  antiga; ele respondeu "vá pelo melhor caminho", e fui pela nova,
  porque é onde está o que ele marcou e é dali que o Sugerir lê.)*
  **A lição é minha: antes de fazer tela nova, olhar se a que existe
  já faz, e dizer isso a ele.** O que a nova tem a mais é pouco:
  família em vez de frente, quem está usando o login, os logins fora
  do cadastro, e "sem marcação não recebe".

  O Cadastro (botão em cima da lista do login) ficou com o que é da
  equipe: canteiro, cabe no dia, líder, whatsapp e ativa. Mostra o que
  o login faz e um botão que abre "Logins e serviços" já nele.
  **E NÃO GRAVA MAIS `tipos`, `tss_extra` nem `tss_bloqueado` no modo
  novo — isso era um defeito esperando para acontecer:** o
  `tss_bloqueado` é a MESMA coluna dos serviços desmarcados na janela
  nova, e o Cadastro antigo a regravava pela conta das frentes a cada
  Salvar (e ainda copiava para outras equipes no "aplicar esta
  cobertura"). Bastava alguém trocar o canteiro de um login para os
  serviços desmarcados dele poderem mudar calados.

  **O código das frentes NÃO foi apagado, só escondido:** continua
  valendo no banco em que ninguém foi marcado (é o desfazer do Sugerir
  novo), e o botão Frentes volta sozinho lá. **A ETAPA (`etapaDaTss`)
  fica nos dois modos**: ela sai do nome do serviço, não da frente, e
  é o que segura a reposição atrás do vazamento.

  **De onde veio o serviço dos dois encarregados eu NÃO SEI ao certo.**
  O Sugerir novo já não dava nada a login sem família; o antigo dava,
  pela frente. O mais provável é que a página dele ainda estivesse na
  versão antiga (o site não se atualiza sozinho: precisa de F5 depois
  de uma publicação) — a mensagem dele chegou minutos depois da
  publicação, e a rota do print tinha 3 paradas, cara de lista com
  teto. O outro caminho possível, serviço solto no `tss_extra`, foi
  fechado. **Quando ele reclamar de algo logo depois de uma
  publicação, perguntar se recarregou a página antes de caçar defeito.**

  **O apoio vem do Resumo do Dia** (`escala_pistas`,
  `sql/escala_logins.sql`), e aparece como texto: na lista, quem está
  usando o login; no login escolhido, "assumiu em DD/MM" se trocou de
  mão, e em cada família "fez N nos últimos 5 dias" (sem movimento
  nos 5 dias, "em 15 dias"). Os 5 dias mandam de propósito: quando o
  login troca de mão, o período todo ainda carrega o serviço do dono
  antigo. A janela é contada do ÚLTIMO dia que o resumo gravou, não de
  hoje — o resumo falha às vezes, e contando de hoje todo login
  pareceria parado. **O botão "marcar pelo que fizeram" saiu com a
  grade**; se marcar um por um cansar, ele volta como pedido dele.

  **LOGIN PARADO E NÃO MARCADO NÃO CONTA como login que faz serviço**
  na conta do "sem login". Está no cadastro, ativo, com a frente
  antiga, e não vai para a rua há duas semanas: contá-lo daria "todo
  serviço tem login" para uma família que só tem login morto. O
  Sugerir antigo ainda distribui para ele enquanto estiver ativo — é
  mais um motivo para o passo seguinte usar só o que foi marcado.

  **Login que foi para a rua e não está no cadastro aparece na lista**
  e é criado no primeiro clique (`tipo` OUTROS). Em 01/12 só 57 das 89 turmas
  do resumo estavam no cadastro.

- **A MÁXIMA: TODO SERVIÇO TEM DE ESTAR ITINERADO, DIVIDIDO POR
  PROXIMIDADE.** *(Bryan, 11/12/2026: "se tem 50 serviços da família
  vazamento e 10 equipes, separar por proximidade (SEMPRE) e não
  necessariamente tem que ser 5 para cada equipe, se uma equipe está
  num bairro que tem 8 serviços, compensa mais ou colocar tudo para
  ela, ou dividir para duas equipes... a máxima é que todos os
  serviços tem que estar itinerados".)*

  **O SUGERIR NOVO FAZ ISSO, e vale assim que existir UM login marcado**
  (`modoNovo`); sem nenhum marcado, ou sem a coluna no banco, roda o
  Sugerir de sempre — o desfazer está no site. A conta mora no
  `src/itinerarioDistribuir.js`, fora da tela, para poder rodar
  sozinha (`node scripts/teste_distribuir.mjs`).

  **As regras foram PROPOSTA MINHA, que ele mandou seguir sem discutir
  uma a uma** ("qual o próximo passo?") — então cada uma está aberta a
  ele mudar vendo:
  - **Sem teto.** Serviço que algum login marcado faz sempre sai com
    dono. O "cabe no dia" do cadastro vira só o PESO do login na
    divisão (quem faz 12 por dia aguenta região maior), e a Reserva (%)
    some da tela no modo novo.
  - **Só login MARCADO e ativo recebe.** O não marcado ainda vale pelo
    nome, e login parado com frente antiga receberia serviço que
    ninguém vai fazer. A tela diz quantos ficaram de fora, e a lista
    de equipes passa a ter três blocos: com serviço no dia, sem
    serviço, falta marcar.
  - **Fica de fora, com o motivo:** impedimento na nota (LAJE,
    GEOINFRA, CONVIAS), agendado para outro dia, e a etapa que espera
    a anterior da mesma OS. E o que nenhum login marcado faz aparece
    em vermelho na linha de cima ("N sem login que faça").
  - **Canteiro:** o login só recebe dos municípios do canteiro dele, e
    a rota sai de lá.
  - **Prazo não decide NADA: nem quem recebe, nem a ordem.** A primeira
    versão punha na frente da rota o agendado, a ouvidoria e o que
    vencia no dia. No primeiro itinerário de verdade ele mandou o
    print: a equipe ia a um serviço, atravessava para longe e voltava
    ao vizinho do primeiro. *("sem sentido, isso precisa melhorar
    muito".)* **A ORDEM É SÓ PROXIMIDADE — não pôr prazo de volta na
    rota.** Quem está vencendo aparece pelo Tempo Residual da linha.

  **"PERTO" É PELA RUA, NÃO EM LINHA RETA** (`src/itinerarioRede.js`).
  O polo é cortado pela represa: no print dele, a rota de três
  paradas dava 14 km no Maps, quase tudo para ir a um serviço do outro
  lado de um braço e voltar — em linha reta ele parecia vizinho. A distância é o caminho mais curto na malha de ruas do
  OpenStreetMap (`src/data/ruasGrafo.json`, 870 KB, 23 mil nós; feita
  pelo `scripts/ruas_grafo.cjs` a partir do mesmo `ruas_osm.json` do
  Mapa — **rodar de novo só se a malha for baixada de novo**). O site
  só baixa esse arquivo no primeiro Sugerir. Não olha mão de direção
  nem trânsito: serve para "é perto ou é do outro lado", não para o
  minuto. Medido no polo de verdade, com 400 serviços sorteados em
  ruas: dividir e ordenar pela rua dá rotas **15 a 20% mais curtas**
  (somadas, medidas pela rua) que em linha reta. A tabela de
  distâncias de uma carteira de 900 leva ~2 s na minha máquina —
  na dele deve ser mais; a tela mostra "Medindo as distâncias… N%".
  **Sem a malha (arquivo que não carregou) cai para linha reta e a
  mensagem DIZ, em maiúsculas** — plano B mudo esconde plano A
  quebrado.

  **A rota é passada a limpo depois do "sempre o mais perto"**
  (`ordenarRota`): enquanto inverter um trecho encurtar o caminho,
  inverte. Só "o mais perto" deixa para o fim o serviço que ficou para
  trás. Sem canteiro com ponto no mapa, começa numa PONTA da região.

  **A divisão, em palavras:** cada login ganha um ponto (um dos
  serviços dele, o mais no meio dos outros — pela rua não existe
  "ponto médio"); cada serviço vai para o login que o faz e está mais
  perto, mas login com mais do que a parte dele "fica mais longe" e o
  serviço da beirada escorre para o vizinho; o ponto é refeito e a
  conta repete até parar. **São QUATRO rodadas, nascendo de jeitos
  diferentes, e fica a mais apertada.** Com uma só, o teste do
  navegador pegou os dois logins de vazamento nascendo no mesmo bairro
  e parando numa divisão torta, cada um com metade de cada bairro —
  porque o login de DESOBSTRUÇÃO, que não disputa nada com eles,
  "empurrava" o ponto de um. Só quem disputa serviço se empurra. A "parte" só evita um login com 40 e o
  vizinho com 2 — **não é meta, e os números saem desiguais de
  propósito.** Serviço sem ponto no mapa vai com quem ficou com o
  setor dele, e fica no fim da rota.

  **O que a marcação por serviço custa, e não é defeito:** se o login
  do bairro desmarcou um serviço, esse serviço atravessa o polo até
  quem faz. Está no teste (o cavalete).

  **O aperto (`aperto`, 1,5) foi escolhido medindo** num polo de
  mentira, seis sorteios: sem ele um login chegava a 41 serviços com
  o vizinho em 4; com ele o maior fica perto de 25, e o tamanho médio
  da região de cada login NÃO piora (1,8 a 2,4 km nos dois casos).

  **SERVIÇO SOLTO VAI PARA O LOGIN QUE TEM SERVIÇO MAIS PERTO DELE,
  mesmo que esse login fique com mais.** *(Bryan, 11/12/2026, com dois
  links do Maps: a rota de 10 paradas que eu montei — 6 juntas e 4
  espalhadas — e a dele, só com as 6: "ficou muito melhor do que jogar
  essa quantidade nessa distância". Perguntei para onde vão os soltos;
  ele escolheu "login mais perto".)* Medido pela rua no exemplo dele:
  as 10 davam 16 km, as 6 dão 5.

  São duas peças, e nenhuma olha quantos serviços cada login tem:

  1. **Troca pelo vizinho, no fim do `distribuir`.** A divisão olha o
     ponto de cada login e a parte de cada um; depois dela, cada
     serviço é conferido contra os vizinhos: se os mais próximos dele
     estão na lista de OUTRO login que também o faz, e bem mais perto
     (30%), ele muda de lista. **"Os vizinhos" são a média dos TRÊS
     mais próximos de cada lista, não o mais próximo só.** Com um só,
     o teste pegou o bairro ALFA sendo puxado, um a um, para a lista
     do login que estava a 12 km — por causa de UM cavalete perdido
     ali, que o login do bairro não faz. Com três, um perdido não puxa
     ninguém.
  2. **A lista do login sai em GRUPOS, não num caminho só**
     (`gruposDaRota`): o grupo principal (o maior, saindo do
     canteiro), depois os outros grupos, e por último os SOLTOS. O
     corte é o trecho de rota que passa da régua: **2 km pela rua, ou
     o dobro do trecho comum daquele login, o que for maior** — numa
     região espalhada, 2 km entre paradas é o normal e não separa
     nada. Quem fica solto é quem nenhum outro login tem serviço mais
     perto: continua na lista deste, **fora da rota do grupo**.

  **O pedaço de cada linha mora no `itinerario.origem`** (`sugerido`,
  `grupo2`, `grupo3`…, `solto`; o que é posto à mão continua `mao`).
  Não ganhou coluna: a tela, os links do Maps e o texto do WhatsApp
  leem dali (`pedacoDe`). **Cada pedaço tem o link dele** — um link
  costurando o grupo com os soltos é a rota de 16 km que ele recusou;
  só o grupo principal sai do canteiro. Na lista, uma faixa âmbar
  separa os pedaços. **A coluna é texto livre no arquivo que cria a
  tabela; no banco vivo eu não conferi** — se houver uma trava de
  valores, o Salvar dá erro na tela.

  **No exemplo dele o corte NÃO sai igual ao dele:** ficam juntas as 6
  que ele deixou mais a parada 9, e soltas a 7, a 8 e a 10. A 9 está a
  1,6 km do grupo — a mesma distância que há entre duas paradas que
  ele manteve. Regra de distância não separa as duas; se ele quiser a
  9 fora, o ajuste é a régua (o `2` do `salto`, no `gruposDaRota`).

  **Sugerir de novo só acrescenta** o que ainda não está no dia, no
  fim da lista de cada login — depois dos soltos, como um trecho novo
  do grupo principal. Para a lista sair agrupada direito é Limpar e
  Sugerir.

  **O que mudou em volta, por causa do volume:** o itinerário do dia é
  lido até o fim (`lerAteOFim` — passa de mil linhas, e o PostgREST
  cortaria calado).

  **A ROTA SAI PRONTA NO GOOGLE MAPS** (`linksDaRota`). *(Bryan,
  11/12/2026, com o print: "tem como montar a lista de serviços já
  dessa forma? ao invés de endereço por endereço, tive que montar isso
  manualmente".)* Em cima da lista do login há os botões da rota, e o
  texto do WhatsApp leva os mesmos links. O Maps aceita origem + 9
  paradas + destino por link (3 no navegador do celular; lá o link
  abre o aplicativo) e 2.048 caracteres, então rota longa vira vários
  links de 10 paradas, cada um saindo de onde o anterior terminou. Sai
  do canteiro; sem canteiro com ponto, da primeira parada. (Com os
  grupos, isso vale DENTRO de cada pedaço — ver acima.) Parada com
  ponto vai pela coordenada (é a casa certa, mas o Maps mostra números
  em vez do nome da rua); sem ponto, pelo endereço escrito.

  **O QUE EU NÃO VI: a divisão com a carteira e os logins de verdade,
  nem num mapa.** O que ele viu na primeira vez foi ruim, e pode nem
  ter sido esta versão (ver acima). O teste do navegador são dois
  bairros a 12 km e três logins, já com a malha de verdade
  (`scripts/teste_visual/teste_sugerir.js`): bairro inteiro com um
  login, o serviço de longe SOLTO no fim da lista mesmo vencendo no
  dia e fora da rota do grupo, login sem família sem nada, e os links
  do Maps. **Quantos serviços ficam fora do grupo principal na
  carteira dele eu não sei:** no polo de mentira (900 serviços
  sorteados por igual, que não é como vazamento acontece) foram 41%,
  dos quais 101 soltos — número alto demais para ser bom sinal se
  repetir na de verdade. Se repetir, o que falta não é régua, é login
  para a família, ou a régua está curta.
  O polo de mentira eu vi desenhado, e as regiões saem inteiras, com
  um ou outro login pegando dois pedaços quando há poucos logins para
  a família. Na tela ele só tem a lista por login, com o bairro — ver
  a divisão no MAPA é o passo natural seguinte, e não existe.

  Conferido num navegador (`scripts/teste_visual/teste_escala.js`, 38
  verificações, mais os dois cenários de banco sem a coluna e sem a
  função) e o SQL num Postgres local com um login que trocou de mão.
  **Com os logins de verdade eu não vi**: quantos são, e se os nomes
  de serviço do Resumo do Dia batem com os da carteira (é por eles
  que o "fez N" aparece).

## Histórico do ponto (reincidência)

- **Reincidência é pelo PDE, e não tem nada a ver com coordenada.**
  *(Bryan, 08/12/2026: "são duas partes do projeto que são
  diferentes... as reincidências pegaremos pelo PDE".)* Os exports de
  quatro abas servem a duas coisas separadas: as coordenadas completam
  a base de endereços; o histórico de execuções é o que alimenta a
  reincidência. Eu tinha juntado as duas.

- **Ela mora DENTRO dos modais da Pendente, embaixo do "+", e não
  numa tela própria.** O protótipo de ranking foi recusado ("não sei
  se gostei"). O que ele pediu: um botão em todo serviço aberto cujo
  PDE já teve outro serviço. Só o número, sem símbolo ("fica mais
  clean").

- **ABERTA PARA TODA CONTA LIBERADA em 09/12/2026.** *(Bryan: "pode
  liberar o que fizemos para reincidência para todo mundo que tem
  login".)* Nasceu só para ele em 08/12 ("por enquanto só eu vou
  ver"). A trava continua no banco e é a mesma da carteira: a
  `historico_do_ponto` é `SECURITY DEFINER` com `conta_liberada()`
  dentro — por isso no SQL Editor ela devolve sempre `{}`, e a conta
  que ninguém liberou também. Na tela é o `vePonto`, que olha as
  mesmas caixinhas (`PERMISSOES`).

  **Não ganhou caixinha própria no Admin, de propósito:** ele pediu
  para todos, e caixinha marcada em todo mundo é só mais uma coisa
  para esquecer na conta nova. O que passa a aparecer para todos
  inclui a EQUIPE de cada passagem — o mesmo dado que a aba Etiquetas
  já mostra, organizado pelo ponto.

- **O PDE já vem na carteira** (`pendente_os.dados->>'PDE'`): 876 dos
  920 serviços abertos têm, e 522 têm histórico no mesmo ponto. Eu
  achava que só existia depois da execução, por um comentário do
  `convias_casos.sql`.

- **A reincidência POR RUA é outra coisa e tem aba própria** desde
  16/12/2026 — ver "Reincidências — a aba das ruas", abaixo. Aqui é o
  imóvel; lá é a rua, com régua própria (só vazamento de água e
  esgoto).

- **O botão conta TUDO, e isso ainda não é a régua.** Cerca de 44%
  dos pedidos no histórico são rotina ou administrativo (HIDRÔMETRO
  PREVENTIVO, RELIGAÇÃO, SUPRESSÃO A PEDIDO). Quais famílias contam
  como reincidência é decisão do Bryan, e está em aberto.

- **A função devolve UM jsonb, de propósito:** uma consulta comum
  seria cortada em mil linhas (ver PostgREST). E o cache do navegador
  vale 30 minutos — a `execucao` cresce todo dia e a página fica
  aberta por horas.

## Reincidências — a aba das ruas

- **A ABA MOSTRA AS RUAS QUE MAIS PEDEM VAZAMENTO DE ÁGUA E ESGOTO, e
  serve para um argumento.** *(Bryan, 16/12/2026: "ruas que já tiveram
  muitas reclamações de vazamento de água, ou de esgoto, o intuito é
  mostrar para Sabesp que nesses lugares, compensa trocar a rede,
  porque fazer reparo não está compensando".)* É outra coisa que o
  histórico do ponto (acima), que é por imóvel e mora nos modais: esta
  é por RUA, tem aba própria e caixinha própria
  (`perfis.pode_reincidencias`, marcada para quem é admin na primeira
  rodada do `sql/reincidencias.sql`).

- **UM PACOTE PRONTO, E NÃO UMA VIEW.** A `execucao` tem ~240 mil
  linhas e toda view que a relê a cada abertura de aba já estourou os
  8 s da conta logada com o banco frio (CONVIAS, Cadastro, Produção,
  IDG). Aqui a conta pesada é feita UMA vez por quem gravou: o
  `robo-execucoes` chama a `reincidencias_refazer()` no fim de cada
  rodada, e ela deixa uma linha na `reincidencia_pronta` — uma linha
  por OS, ~1,9 MB de texto (500 KB no fio). A aba lê essa linha
  (`reincidencias_dados()`, 9 ms no teste) e **toda a conta é feita na
  tela** (`src/reincidencias.js`, roda sozinha:
  `node scripts/teste_reincidencias.mjs`). Trocar filtro, período ou
  ordem não pergunta nada ao banco.

  **O pacote diz de quando é, e a tela fica âmbar depois de dois
  dias.** Quem o refaz é o robô; pacote velho com cara de novo é o
  defeito que este projeto mais repetiu.

  **O limite de tempo é da própria rotina:**
  `ALTER FUNCTION ... SET statement_timeout TO '120s'`. O PostgREST
  aplica o limite escrito na função antes de chamá-la ("hoisted
  function settings" — conferido na documentação dele); sem isso o
  robô herdaria os 8 s da conexão. **No banco dele eu não vi isso
  valer.** Se o log do robô disser `57014`, é por aqui.

- **O QUE ENTRA: as famílias VAZAMENTO DE ÁGUA (água) e DESOBSTRUÇÃO +
  CONSERTO DE ESGOTO (esgoto).** Escolha minha, feita olhando os
  serviços de cada família nos 16 meses; ele não disse quais. Uma
  linha por OS (não por passagem), datada pela COMPETÊNCIA.

  **PEDIDOS E REPAROS SÃO DOIS NÚMEROS, e o segundo é o do argumento.**
  Medido nos 16 exports (ago/2025 a dez/2026): 27.318 OS em 3.668
  nomes de rua; **56% terminam SEM execução** — um terço disso é
  "trata-se de outro serviço", e em 28% desses casos o mesmo imóvel
  ganha outra OS em dez dias. Então "pedidos" conta o mesmo vazamento
  mais de uma vez (mais duplicidade, mais "executado anteriormente").
  O que sustenta "reparar não compensa" são os REPAROS (12.144),
  separados em REDE (3.670) e RAMAL (8.444) pelo resultado da baixa.
  A lista abre ordenada por pedidos porque foi o que ele pediu
  ("muitas reclamações"); as outras colunas ordenam com um clique.

  **O TRECHO É O QUE MAIS SERVE AO ARGUMENTO:** a faixa de 200 números
  de porta, na mesma rua, com mais reparos. A avenida de dez
  quilômetros lidera qualquer contagem só por ser comprida; o que pede
  troca de rede é muito reparo JUNTO (ex. de verdade: Giuseppe
  Tartini, 28 reparos entre o nº 707 e o 890). **A janela de 200 é
  escolha minha.** **O NÚMERO DA PORTA É, MAIS OU MENOS, METRO:**
  medido nos 16 meses, casas da mesma rua a 400–600 números uma da
  outra ficam a 469 m, na mediana (324 mil pares). Então 200 números
  são uns 200 metros.

  **A LISTA NÃO TEM PARÁGRAFO EXPLICANDO AS COLUNAS, e foi ele que
  tirou.** *(Bryan, 16/12/2026, colando o texto "Pedidos são as OS...
  Reparos são as que tiveram execução... O trecho é a faixa de 200
  números de porta": "Tira isso".)* Ficava embaixo da tabela. O que
  cada coluna conta continua na dica de cada cabeçalho (passando o
  mouse) e na aba "Sobre" da planilha. **Não pôr o parágrafo de
  volta**; os "uns 200 metros" saíram da tela junto com ele.

- **A RUA É O NOME + O MUNICÍPIO + O LUGAR, E O LUGAR É O SETOR.** Só
  pelo nome, ruas diferentes somam: "RUA SAO PAULO" são três em São
  Paulo, "RUA TRES" são sete, todas começando no nº 1 — e o "trecho"
  delas seria a soma de ruas que nem se encostam. É o número que vai
  para a Sabesp. Três coisas foram medidas antes de escolher:

  - **O BAIRRO NÃO SEPARA.** Na mesma rua, imóveis vizinhos vêm com
    bairros diferentes (Tartini: V PETRONITA e JD S BERNARDO do nº 9 ao
    890, intercalados; e "V NATAL" / "VILA NATAL" / "VL NATAL"). Eu
    cheguei a escrever o trecho por bairro: a Tartini caía de 28
    reparos para 14.
  - **A COORDENADA DAS OS NÃO SEPARA, porque uma em cada sete é
    lixo** (`exec_coordenada`, "Chegada ao Local" — é onde o PDA
    estava quando a equipe apertou). Medido em 28 mil pares de OS do
    MESMO imóvel: a mediana é 44 m e 52% ficam a menos de 50 m, mas
    **27% dos pares ficam a mais de 1 km** (uns 15% dos pontos). Para
    agrupar por proximidade isso é veneno: um ponto errado emenda duas
    ruas ou parte uma ao meio. **Isto qualifica o que está no
    `ANALISE_EXPORT_EXECUCOES.md`** ("o marco que É o endereço do
    serviço"): é, na metade dos casos. Quem for usar essa coordenada
    para pôr OS no mapa precisa de uma regra para o ponto que caiu
    longe — a caixa do polo (6%) não pega esses.
  - **O SETOR (a coluna SF do relatório) SEPARA.** Estável por
    endereço (383 de 66 mil com mais de um), a Tartini inteira no
    176, as três "RUA SAO PAULO" em setores que não se encostam.

  **A REGRA, que mora no `prepararPacote`:** as OS de um mesmo nome são
  agrupadas pelos setores em que caem; setores VIZINHOS são a mesma rua
  (a Teotônio Vilela atravessa sete), setores que não se encostam são
  ruas diferentes. A vizinhança vem do desenho do Mapa
  (`src/data/setoresVizinhos.json`, feito pelo
  `scripts/setores_vizinhos.mjs` — rodar de novo só se o
  `mapaSetores.js` mudar). **É calculada UMA vez, no pacote inteiro**:
  se dependesse do período escolhido, a avenida viraria duas ao filtrar
  três meses (bastaria o setor do meio não ter pedido naqueles meses —
  está no teste). Com os dados de verdade: 96 nomes se dividem, e as
  avenidas ficam inteiras.

  **O erro que sobra, e eu sei:** duas ruas de mesmo nome em setores
  VIZINHOS ainda somam ("RUA TRES" de dois loteamentos do setor 259), e
  a Estrada Ecoturística de Parelheiros tem um trecho "nº 11 a 210" que
  parece ser de duas pontas com numeração própria. O conserto de
  verdade é a rua do CADASTRO (`ligacao.codlog`, pelo PDE = RGI) — a
  conferência do fim do SQL mede se o PDE das OS casa com o RGI, e é
  esse número que decide se o caminho existe. **Não escrever esse passo
  antes de ler a medida.**

- **A `execucao` NÃO GUARDA O SETOR — por isso a `os_setor`** (OS,
  setor, iniciativa). O robô a alimenta a cada rodada
  (`robo-execucoes/reincidencias.js`), e o passado entra por um CSV dos
  16 meses que eu gerei dos exports e mandei a ele (Table Editor →
  `os_setor` → Import data from CSV; 145.728 OS). **O setor sai A PARTE
  das baixas no leitor do robô**: a `execucao` não tem a coluna, e
  mandar coluna que não existe faz o PostgREST recusar o lote inteiro.
  E o robô **nunca manda setor nulo** — o upsert apagaria o que já
  estava gravado.

  **SEM A `os_setor` NADA QUEBRA**, e a ordem de rodar não importa:
  todo setor chega nulo, as ruas de mesmo nome somam como antes, e a
  aba diz isso numa faixa âmbar ("N% das OS têm setor"). O robô separa
  "não instalado" (tabela ou função ausente: uma linha no log, código
  0) de "quebrou" (grita, código 1).

  A **iniciativa** (cliente ou administrativa) é guardada e a aba ainda
  não a usa: o relatório traz, a `execucao` joga fora, e buscar o
  passado depois custaria outra carga. O `carregar_historico.js` NÃO
  grava a `os_setor`; se um dia a carga for refeita, o CSV é o caminho.

- **A HORA DO GEOCALL É GRAVADA SEM FUSO, E O BANCO A GUARDA COMO UTC —
  o relógio gravado JÁ É o de São Paulo.** O robô manda
  `"2026-07-29T02:46:00"`. Então o dia certo é
  `(data_competencia AT TIME ZONE 'UTC')::date`; com
  `'America/Sao_Paulo'` o pedido das 02:46 cai às 23:46 da véspera —
  145 das 27 mil OS mudavam de dia. **Quem achou foi a conferência
  independente, e só depois de eu pôr o banco de teste em UTC**: no
  meu Postgres o fuso era o de São Paulo, e certo e errado davam o
  mesmo. Banco de teste deste projeto se cria em UTC, como o Supabase.
  Vale para qualquer `AT TIME ZONE` em cima de data da `execucao`.

- **O QUE EU VI E O QUE NÃO VI.** Vi: o SQL num Postgres local com os
  **16 meses de verdade** (lidos dos exports pelo leitor do próprio
  robô, 235.654 linhas): refazer em ~1,5 s, e o pacote conferido **OS
  a OS contra uma conta independente** em pandas — 27.318 de 27.318
  iguais em rua, número, grupo, desfecho, PDE e dia; quatro sabotagens
  do SQL, todas acusadas. As travas (anônimo, conta sem caixinha, conta
  logada tentando refazer), a recusa de pacote vazio por cima de pacote
  bom, e rodar de novo sem remarcar a caixinha. A conta da tela com 47
  verificações e dez sabotagens; a aba num navegador
  (`scripts/teste_visual/teste_reincidencias.js`) e com o pacote de
  verdade. **Não vi: nada disso no banco dele** — quanto o refazer leva
  lá, se o limite de 120 s vale pela API, e a primeira rodada do robô.
  **E não medi se o PDE das OS é o RGI do cadastro**: a conferência do
  SQL diz.

  **O que é escolha minha e ele ainda não viu:** as três famílias, a
  janela de 200, a caixinha própria (em vez de abrir para todos), a
  ordem padrão, e nada de PDF — a entrega para a Sabesp hoje é a
  planilha (as ruas na ordem da tela + todas as OS delas + a aba
  "Sobre" dizendo o que cada coluna conta).

## Regionais à parte — Santo Amaro

- **SANTO AMARO É UMA CARTEIRA À PARTE, E NÃO CONTA NO GERAL.**
  *(Bryan, 16/12/2026: "mais uma regional ao pendente, porém essa
  ficará separada em tudo, ela nem deverá contar no geral, será uma
  vista separada, por enquanto só com a aba pendente, contará os
  serviços do SF 50 e se chamará Santo Amaro, e quem pode visualizar
  eu decido nas caixinhas, as famílias e tss seguem a mesma regra das
  outras".)* **O recorte é o ATO 50, não o SF:** perguntei porque o
  setor 50 eram 2 serviços em São Lourenço da Serra, e ele respondeu
  "me equivoquei, é o ATO 50, não o SF". No relatório de 18/11 o ATO
  50 eram 616 linhas (ATCs 911, 930 e 915), 588 depois das regras de
  serviço, 445 na tela depois das famílias.

- **O ATO 50 JÁ VINHA NO RELATÓRIO DO ROBÔ e era jogado fora** pelo
  filtro de ATC: a busca do GEOCALL é pela unidade executante inteira
  (4.919 linhas em 18/11, o polo fica com 781). Não precisou de busca
  nova nem de conta nova. Se um dia a busca do robô mudar de unidade,
  Santo Amaro some — e o robô grita ("o relatório não trouxe NENHUM
  serviço do ATO 50", log, Telegram e código 1).

- **TABELAS PRÓPRIAS, e é isso que faz o "separada em tudo" valer sem
  ninguém lembrar** (`sql/regional.sql`): `regional_os`,
  `regional_meta`, `regional_historico` e `regional_nota`. Pondo o ATO
  50 na `pendente_os`, o Geral, o Mapa, o Itinerário, o gatilho da
  `os_entrada`, a foto diária, o CONVIAS e o histórico teriam de
  aprender a ignorá-lo — e o que esquecesse contaria Santo Amaro calado.
  **Não juntar na `pendente_os`.**

  **As notas também são da regional** (`regional_nota`, cópia da forma
  da `os_nota` VIVA, por `LIKE`): na `os_nota`, uma etiqueta CONVIAS de
  Santo Amaro entraria na aba CONVIAS do polo e no robô de fotos. No
  site quem troca a tabela é o `usarNotasDe(reg)`, chamado pela troca
  de vista; toda leitura e gravação de nota passa por `NOTA_TAB`.
  **Coluna nova na `os_nota`: acrescentar na `regional_nota` também**,
  senão a nota da regional é recusada.

- **A TRAVA É DO BANCO:** lê quem tem `perfis.pode_santo_amaro` ou é
  admin (`minhas_regionais()`, perguntada UMA vez por consulta); grava
  a carteira o robô e a IMPORTAÇÃO MANUAL (`regional_trocar`, transação
  só, o molde da `pendente_trocar` — ver abaixo); grava nota quem vê. O ensaio do arquivo veste uma
  conta de verdade e prova cada caso; 13 sabotagens no teste local,
  todas recusadas sem deixar nada. **O nome começa com `pode_`**, então
  quem tem SÓ esta caixinha é `conta_liberada()` e lê o polo pelo banco
  — como toda conta criada já lê desde 10/12. O que a trava fecha é o
  outro sentido.

- **AS REGRAS DE SERVIÇO SÃO AS MESMAS, num lugar só.** No robô o
  `linhaVale` foi partido em `tssVale` (o serviço) + o filtro de ATC;
  a regional usa o mesmo `tssVale` e o mesmo `familiaEntra`. No site, o
  mesmo `familiaTssVisivel` e a mesma régua de prazo do contrato
  (`aplicarPrazoIsap`, refeita a cada minuto). **Linha de ATC do polo
  nunca é da regional**, mesmo com ATO 50: um serviço não conta nas
  duas vistas.

- **NO SITE é uma VISTA, não uma unidade.** Fica num bloco "À parte"
  embaixo das unidades, com os três números dela; clicar troca a tela
  inteira: só a aba Pendente, rótulo "Santo Amaro", histórico da
  `regional_historico`. Clicar em qualquer unidade volta ao polo. A
  escolha fica no navegador (`pt-regional`) — a TV volta nela depois de
  um F5 —, e cai para o polo se a caixinha for tirada.

  **A COLUNA ENTRADAS DA REGIONAL É DELA** (`sql/regional_entrada.sql`,
  16/12/2026 — *"para adicionarmos quantos entraram na aba pendente de
  santo amaro, o que precisamos?"*). O desenho da `os_entrada`, numa
  tabela própria: um gatilho na `regional_os` anota cada serviço (OS +
  TSS + Data Inserção) na primeira vez que aparece, e a anotação fica
  depois que ele sai — vale para o robô e para a importação manual, que
  gravam pela mesma `regional_trocar`. **O gatilho NÃO usa a
  `os_entrada_do_jsonb()`**: aquela mudou de formato duas vezes e o
  banco pode não ter a do repositório; a leitura está escrita dentro
  dele, com a mesma regra (sem data, sem TSS ou com erro do GEOCALL não
  é anotado). Lê quem vê a regional; ninguém grava pelo site.

  **O passado não volta, e a tela diz:** na primeira rodada o arquivo
  anota o que está aberto, com a data verdadeira de cada um; o que
  entrou e saiu antes nunca foi visto. Todo dia até o da PRIMEIRA
  anotação (inclusive, `min(registrado_em)`) aparece com "⚠ incompleto"
  ao lado do número. Do dia seguinte em diante é completo. A conta da
  tela é a mesma do polo (`contarEntradas`, uma função para os dois),
  com as regras de família e serviço da tabela e sem filtro de unidade.

  Conferido no Postgres local com a carteira de verdade de 18/11: 588
  anotados pelo gatilho e 588 pela anotação inicial, linha a linha
  iguais; gravar a carteira de novo não anota nada; seis sabotagens do
  arquivo recusadas (uma minha não valia — mexia num campo que o ensaio
  não olha). No navegador, a sabotagem "contar sem o filtro de família"
  foi acusada. **No banco dele eu não vi.**

  **O que NÃO aparece na regional, de propósito, porque sai de dado do
  polo:** a planilha de entradas e o gráfico de entradas (`os_entrada`), o
  filtro "entrou a partir de", o botão "OS que saíram do pendente"
  (`pendente_diario_os`), a busca nos executados (a `execucao` só tem a
  conta do polo) e o alerta de gás. **O histórico do ponto (PDE) nos modais
  continua** — lê a `execucao` do polo e, para endereço de Santo
  Amaro, em geral não acha nada.

- **O gráfico da regional começa no dia em que o robô passar a gravar**
  (das 17h em diante, como o polo). O passado não volta: as fotos
  antigas nunca guardaram o ATO 50. O resgate de foto
  (`foto_resgate.sh`) e o `importar_historico.js` NÃO gravam a regional.

- **NA PRIMEIRA VEZ NÃO APARECEU, e o defeito era antigo, dos
  "degraus" do perfil.** *(Bryan, 16/12/2026, 20:18: "atualizei e rodei
  o sql, não apareceu".)* O `fetchPerfil` pedia uma lista fixa de
  colunas e, recusado, tentava listas menores — e os degraus eram
  CUMULATIVOS: a caixinha nova só existia no degrau de cima, junto com
  a `pode_reincidencias`. Num banco sem o `sql/reincidencias.sql` o
  degrau de cima era recusado e todos os de baixo vinham sem a
  caixinha Santo Amaro. **Toda caixinha nova dependia, calada, de
  todas as anteriores estarem no banco.**

  **O conserto: o perfil é lido primeiro com `select=*`** — o banco
  devolve as colunas que existem e não recusa nada; a que falta chega
  `undefined`, o mesmo "não pode". Os degraus ficam de reserva.
  **Caixinha nova não precisa mais de degrau novo.**

  **E o teste passou com o código errado na primeira vez:** o banco de
  mentira devolvia o perfil inteiro mesmo quando a coluna não tinha
  sido pedida. Só devolvendo SÓ as colunas pedidas, como o PostgREST,
  ele acusou o código antigo. "Passou" só vale se o teste tinha como
  falhar — de novo.

- **A IMPORTAÇÃO MANUAL GRAVA SANTO AMARO TAMBÉM.** *(Bryan,
  16/12/2026, 20:26: "quero poder importar manualmente sto amaro
  também".)* O arquivo é o mesmo relatório GERAL do GEOCALL: o
  "📥 Importar pendente" grava o polo e, DEPOIS, cada regional que a
  conta vê, pela mesma `regional_trocar` do robô e com a mesma regra
  (`linhaDaRegional` no site = `linhaDaRegional` no `regras.js`). O
  botão aparece nas duas vistas. Arquivo recusado pela conferência do
  polo não grava regional nenhuma; regional recusada pelo banco não
  desfaz o polo, e a mensagem diz as duas coisas. Arquivo sem nenhum
  serviço do ATO 50 deixa a carteira da regional como estava.

  **A trava é de duas peças, dentro da função** (o molde do
  `limpar_pendente`): sem identidade é o robô e passa; com identidade,
  a conta precisa de Importar E da caixinha da regional — só uma das
  duas é recusada, nos dois sentidos. O anônimo é barrado pelo
  `REVOKE ... FROM PUBLIC, anon`. O ensaio do SQL prova os quatro
  casos; cinco sabotagens da trava, todas recusadas (com a função
  APAGADA antes de cada uma: rodando por cima, a função guardava as
  permissões da rodada anterior e duas sabotagens passavam caladas).

- **ESCOLHAS MINHAS que ele ainda não viu:** o nome "À parte" do bloco
  na lateral; admin ver sem a caixinha; a TV lembrar a vista; e o que
  sumiu da tela (acima). Conferido num navegador com banco de mentira
  (`scripts/teste_visual/teste_regional.js`, 33 verificações; sabotada
  a troca de tabela das notas, acusou 4), o robô sem GEOCALL
  (`node robo-geocall/teste_regional.js`, 38) e o SQL no Postgres
  local com a carteira de verdade de 18/11 (588 serviços, 10 ms).
  **Não vi: o banco dele nem a primeira rodada do robô.**

## Busca nos executados

- **As duas buscas da lateral olham também o histórico de execuções.**
  *(Bryan, 09/12/2026: "pesquisar um serviço por OS ou endereço, igual
  as buscas que já tem no menu principal, porém esse buscará também
  nos executados, no geocall essa função é hiper lerda".)* Os campos
  são os mesmos; o que mudou é o que acontece depois do Enter: o modal
  abre com o que está ABERTO em cima (como sempre) e a seção "JÁ
  EXECUTADOS" embaixo. **"Não está no pendente" deixou de ser o fim da
  conversa** — antes virava um aviso na lateral e a pessoa ia procurar
  no GEOCALL; agora o modal abre mesmo sem nada aberto.

  As regras da lateral não mudaram: menos de 5 dígitos sem o número
  exato continua sendo aviso, mais de 60 serviços abertos numa rua
  continua pedindo o número. Clicar no número de uma OS na lista
  refaz a busca por ela.

- **Cada linha é uma PASSAGEM (OS, serviço, dia), e não filtra nada.**
  Entram as que não encerram a OS (FIM DO DIA, CONTINUA) e todas as
  famílias, inclusive as que a carteira esconde. É ferramenta de
  achar: esconder linha aqui seria decidir calado o que "não
  interessa", e quem procura uma OS quer ver tudo o que houve nela.

- **A busca é do banco (`buscar_executados`, `sql/busca_executados.sql`)
  e só é rápida por causa de dois índices de TRIGRAMAS** (`pg_trgm`):
  um no endereço sem acento, um no número da OS. Busca por pedaço de
  texto (`LIKE '%PAULO GUILGUER%'`) sem eles relê a `execucao` inteira
  — o defeito que derrubou a CONVIAS no mesmo dia. No teste local, com
  232 mil linhas e o banco FRIO: 25 ms numa rua rara, ~650 ms no pior
  caso (uma palavra que casa com 19 mil linhas).

  Três coisas que seguram isso, e que parecem enfeite:

  1. **A mesma `busca_norm()` no índice e na consulta.** O índice é
     sobre `busca_norm(logradouro)`; a consulta tem de escrever
     exatamente isso. Trocando uma sem a outra a busca continua
     certa e volta a reler a tabela, sem erro.
  2. **O WHERE é montado como texto, com o que a pessoa digitou
     entrando só como parâmetro.** Não é injeção (testado com
     `'; DROP TABLE`), e existe para o Postgres planejar sabendo qual
     busca é — um WHERE único cheio de "se a rua veio vazia" pode
     ganhar um plano genérico que relê tudo.
  3. **`WITH casou AS MATERIALIZED`.** É uma cerca: primeiro acha
     pelo índice, depois ordena. Sem ela o Postgres pode andar pela
     tabela em ordem de data atrás das 300 primeiras — ótimo quando
     casam milhares, leitura da tabela inteira quando casam três.

- **Devolve as 300 passagens mais recentes e o TOTAL**, e a tela diz
  quando cortou. Lista cortada sem aviso pareceria completa.

- **Falha não vira "nada no histórico".** "Essa OS nunca foi
  executada" é uma afirmação; a tela só a faz quando o banco respondeu
  zero. Função ausente, banco que demorou duas vezes e erro
  desconhecido têm cada um a sua frase. E é o ÚNICO POST do site que
  ganha segunda tentativa: a função só lê.

- **Quem vê: toda conta liberada** (`conta_liberada()` dentro da
  função, como a carteira e o histórico do ponto). Foi escolha minha,
  por ser a mesma informação que a aba Etiquetas e o histórico do
  ponto já mostram — o Bryan não disse quem.

- **O MEU BANCO DE TESTE ESTAVA EM `SQL_ASCII`, e isso quase virou um
  defeito inventado.** A busca por "Avenida Teste da Pádua" devolveu
  zero no teste: em SQL_ASCII o `translate` troca BYTE a byte, e "á"
  são dois. No banco de verdade (UTF8) funciona. **Banco de teste para
  qualquer coisa com acento se cria com `ENCODING 'UTF8'`** — o
  `initdb` daqui nasceu sem locale e ninguém tinha precisado notar.

## Permissões no banco

- **ARQUIVO NO REPOSITÓRIO NÃO É PROVA DA POLÍTICA QUE ESTÁ NO BANCO —
  e a conferência tem de pedir `roles`.** É a mesma regra das views
  (ver IDG/ISAP), aplicada a RLS, e ela custou um alarme falso em
  07/12/2026.

  Eu li o `CREATE POLICY execucao_write ... USING (true)` no
  `sql/execucao.sql` e anunciei que qualquer conta logada podia apagar
  a tabela de execuções. O banco não tinha essa política: o
  `sql/acesso.sql` é mais novo, derruba a `execucao_write` e põe a
  `execucao_importador` com `sou_importador()`. A porta estava fechada
  havia semanas. **Alarme falso gasta a confiança de que o alarme
  verdadeiro vai precisar depois** — e neste caso o verdadeiro existia,
  menor: a `os_desfecho` e a `mapa_desfecho` estavam mesmo com
  `ALL TO authenticated USING (true)`, e qualquer conta nova podia
  apagá-las.

  O SELECT que prova vem ANTES de escrever qualquer `DROP POLICY`:

  ```sql
  SELECT tablename, policyname, cmd, roles, qual
    FROM pg_policies WHERE schemaname='public' ORDER BY 1,2;
  ```

  **O `roles` não é detalhe.** A minha primeira conferência pediu `cmd`
  e `qual` e esqueceu dele — e aí uma política `USING (true)` apareceu
  na tela sem dizer que valia só para `anon`, dando a impressão de que
  o conserto não tinha pegado. Conferência que não mostra para quem a
  regra vale não é conferência.

- **VER e ESCREVER são duas trancas, e as caixinhas do Admin são só a
  primeira.** O `perfis.pode_*` decide o que a pessoa enxerga; quem
  decide o que ela pode gravar é a política de cada tabela. Com o
  cadastro aberto (04/12/2026), toda conta nova é `authenticated` na
  hora — então `FOR ALL TO authenticated USING (true)` quer dizer
  "qualquer pessoa do mundo que criar uma conta". A frase que ficou
  escrita naquele dia — *"a conta nasce sem permissão nenhuma e não vê
  nada, por isso o cadastro aberto não abre porta"* — só vale para a
  primeira tranca.

- **TODA CONTA CRIADA NASCE VENDO O PENDENTE E O MAPA — com convite
  ou sem. É DECISÃO DELE, e foi tomada depois do aviso.** *(Bryan,
  10/12/2026: "quero que toda conta criada consiga ver o pendente e o
  mapa".)* Começou porque conta sem caixinha nenhuma entrava e não lia
  dado nenhum, nem a reincidência: tudo passa pela `conta_liberada()`,
  e é o Mapa marcado que a faz verdadeira. Eu tinha feito só para
  conta com convite, avisando que o cadastro é aberto; ele leu o aviso
  e pediu para todas. **Não "consertar" isso de volta.**

  **O que isso abre, por extenso:** qualquer pessoa da internet que
  criar uma conta lê a carteira, o mapa e o histórico de execuções, e
  pode gravar nota e etiqueta (a nota é de toda conta liberada). O que
  continua fechado é o que tem caixinha própria: Produção, IDG,
  Importar, Cadastro, Análise, CONVIAS, Admin. **A primeira tranca
  ("ver") deixou de existir para Pendente e Mapa; a frase "conta que
  ninguém liberou não lê nada" agora só descreve conta CORTADA.**

  **Quem faz é um gatilho `BEFORE INSERT` na `perfis`**
  (`trg_perfis_mapa_padrao`, `sql/mapa_padrao.sql`), e não a
  `criar_perfil_novo_usuario`: aquela escreve `pode_mapa` por extenso
  (o DEFAULT da coluna não pegaria), e reescrevê-la pelo arquivo do
  repositório seria apostar que o banco tem a mesma versão. Testado
  nos três caminhos: `false` por extenso, coluna omitida e inserção
  como conta logada — os três nascem com o Mapa.

  **Cortar alguém é desmarcar TODAS as caixinhas no Admin**, e rodar o
  arquivo de novo não devolve o Mapa: o UPDATE das contas antigas só
  acontece na primeira rodada (a marca é o gatilho existir). Mas quem
  foi cortado cria outra conta com outro e-mail — **com cadastro
  aberto, cortar virou gesto, não tranca.** Se um dia isso incomodar,
  o conserto é no cadastro (aceitar só e-mail convidado, ou só um
  domínio), não nesta regra. O desfazer está no topo do arquivo.

  No convite da aba Admin a caixinha Mapa aparece marcada e travada:
  desmarcável, seria uma promessa que o banco não cumpre.

- **Política de anônimo dormente continua sendo risco.** A
  `execucao_anon_write` não tinha efeito porque o `fechar_anonimo.sql`
  tirou o GRANT do `anon` — mas voltaria a ter no dia em que alguém
  rodasse um dos oito arquivos que ainda dão `GRANT ... TO anon`
  (`coordenadas`, `canteiro`, `execucao`, `desfecho`, `coord_manual`,
  `entrada_carteira`, `entrada_serie`, `em_rua`). Política sem GRANT é
  arma descarregada guardada junto da munição.

- **`GRANT ... TO anon` numa VIEW reabre a tabela que o
  `fechar_anonimo.sql` fechou — e fui eu que fiz isso, em 08/12/2026.**
  View roda com os direitos do DONO: a `exec_coordenada` devolvia 401
  para quem não tem login e a `v_exec_coordenada`, em cima dela,
  devolvia as linhas. Eram 648 mil coordenadas de serviço executado,
  legíveis com a chave que vai dentro do site. Copiei o `GRANT` de um
  arquivo antigo sem perguntar para quem.

  **A prova é de fora, e leva um minuto:** pedir a view com a chave
  pública e ver se volta linha. Foi assim que apareceu, e as 77
  tabelas e views do projeto foram sondadas do mesmo jeito — só essas
  duas estavam abertas. O conserto é o `sql/fechar_views_exec.sql`;
  os dois arquivos de origem foram corrigidos para não reabrir.

  **View nova nasce `REVOKE ALL ... FROM anon` + `GRANT SELECT ... TO
  authenticated`**, e a conferência (1) do
  `sql/conferencia_auditoria.sql` tem de voltar só com a
  `pendente_meta`.

- **`REVOKE ... FROM anon` NÃO FECHA FUNÇÃO. Tem de ser `FROM
  PUBLIC`.** Toda função do Postgres nasce com EXECUTE para PUBLIC
  ("todo mundo"), e o anônimo é todo mundo: tirar o nome dele não muda
  nada enquanto a lista disser "todos". O `fechar_anonimo.sql` fez
  `REVOKE ALL ON ALL FUNCTIONS ... FROM anon` e as funções continuaram
  abertas — por mais de um mês, inclusive as que apagam
  (`limpar_pendente`, `limpar_diario_dia`, `limpar_em_rua`,
  `limpar_execucao_antiga`), todas SECURITY DEFINER. Com a chave que
  vai dentro do site, uma requisição apagava a carteira.

  **Quem achou foi a conferência (2) do `conferencia_auditoria.sql`,
  em 09/12/2026** — 29 funções. E foi provado de fora SEM chamar
  nenhuma das que apagam: `sou_importador()` respondeu 200 ao anônimo,
  e a `historico_do_ponto`, a única que nasceu com `FROM PUBLIC`,
  respondeu 401. O `acesso.sql` já descrevia o furo em outubro, numa
  PARTE 2 comentada que nunca foi rodada: **conserto escrito e
  comentado é conserto que não existe.**

  O `sql/fechar_funcoes.sql` tira o PUBLIC de cada função que o tinha,
  escrevendo antes, por extenso, `authenticated` e `service_role` — que
  já chamavam por serem "todos", então para eles nada muda. Gatilhos e
  extensão ficam de fora; função que já estava fechada não é reaberta.
  Testado num Postgres local montado como o Supabase.

  **Função nova nasce com as duas linhas, sempre:**
  `REVOKE ALL ON FUNCTION f(...) FROM PUBLIC, anon;` e o `GRANT` de
  quem pode. E a conferência (2) é a prova — ela usa
  `has_function_privilege('anon', ...)`, que enxerga o PUBLIC; olhar
  só os GRANTs do `anon` diria que está tudo fechado.

  **A SEGUNDA PORTA era a conta logada que ninguém liberou**, e o
  arquivo dela é o `sql/fechar_logado.sql`. Com o cadastro aberto,
  "logada" é qualquer pessoa: no teste local, uma conta sem permissão
  nenhuma apagou a carteira pelo `limpar_pendente()`.

- **CONTA QUE NINGUÉM LIBEROU NÃO LÊ NEM GRAVA NADA — e a regra do
  banco é a que a TELA já aplicava** (`sql/fechar_logado.sql`,
  09/12/2026). A conferência (3) mostrou seis tabelas em que qualquer
  conta gravava e vinte em que qualquer conta lia, a `execucao`
  inteira entre elas.

  | quem | pode |
  |---|---|
  | conta sem nenhuma caixinha | nada |
  | qualquer conta liberada (`conta_liberada()`) | ler; gravar NOTA |
  | Itinerário ou Importar (`grava_operacao()`; era "Produção ou Importar" até 14/12/2026 — ver "Admin — o Itinerário tem caixinha própria") | itinerário, equipe, canteiro, tipo de serviço |
  | Importar (`sou_importador()`) | ouvidoria; `limpar_pendente`, `limpar_em_rua`, `registrar_auditoria` |
  | robôs (chave de serviço) | tudo |

  **A permissão de gravar saiu de LER O SITE, não de perguntar.** O
  Bryan tinha aprovado "itinerário, equipes, canteiro e tipos só para
  Importar" — sugestão minha, feita antes de olhar quem grava. Essas
  quatro são gravadas pela aba Itinerário e pela Produção, que abrem
  com `pode_producao`: com "só Importar" o gerente abriria a tela e
  levaria erro ao salvar. E a nota é gravada do Pendente, que abre
  para toda conta liberada, não só para quem tem a caixinha
  "Carteira". **Regra de banco mais apertada que a tela é botão que
  dá erro; mais frouxa é porta aberta. Tem de ser a mesma.**

  **`conta_liberada()` não escreve a lista de permissões**: olha toda
  coluna `pode_...`, mais `admin` e `analise_admin`, pelo
  `to_jsonb(perfis)`. É o `PERMISSOES` do site do lado do banco —
  permissão nova já conta, sem mexer na função.

  **Função em política vai SEMPRE dentro de `(SELECT ...)`.** Sem ele
  o Postgres pergunta uma vez por LINHA. Medido com 600 mil linhas:
  12 s com as duas regras da `execucao` perguntando linha a linha, 2 s
  só com a nova embrulhada, 0,05 s com as duas — igual a tabela sem
  regra. Por isso o arquivo também reembrulha as políticas que já
  eram `sou_importador()`; só as de texto EXATAMENTE esse.

  **A trava das rotinas que apagam é de duas peças**, a mesma do
  `convias_enfileirar`: sem identidade é o robô e passa; com
  identidade precisa do `pode_importar`; e é o `REVOKE ... FROM
  PUBLIC, anon` que impede o anônimo — que também vem sem identidade
  — de chegar ao corpo. O corpo de cada uma foi lido do banco vivo
  (`pg_get_functiondef`) antes de reescrever. `limpar_diario_dia` e
  `limpar_execucao_antiga`, que o site nunca chama, ficaram só para
  os robôs.

  **O arquivo é `BEGIN ... COMMIT`**: provado no Postgres local que
  uma falha no meio não deixa nada aplicado. E a conferência do fim
  olha o que a (3) não olhava — política escrita para `public` e
  tabela sem RLS ligado. **Esses dois lugares eu ainda não vi no banco
  de verdade.**

  **Ficou aberto de propósito:** `classificar_dia`, `classificar_tudo`,
  `atualizar_tss_familia` e `conferir_lote` continuam chamáveis por
  qualquer conta logada. Refazem conta, não perdem dado; fechá-las
  pede ver quem as chama por dentro.

  **As três primeiras têm arquivo agora: `sql/fechar_rotinas.sql`**
  (rodado em 09/12/2026, 14:19: as três FECHADAS, nenhuma presa por
  outra função, anônimo sem acesso a nenhuma das quatro).
  Nem o site nem os robôs as chamam (o site só as CITA, num texto de
  ajuda que manda rodar no SQL Editor), então ficam para o dono e a
  chave de serviço. O "ver quem chama por dentro" é feito NO BANCO, na
  hora: se outra função que a conta logada alcança, e que roda como
  quem chama, citar a rotina, aquela NÃO é fechada e a conferência diz
  quem a segura — testado com um botão e um gatilho de mentira, que
  continuaram funcionando.

  **A `conferir_lote` FICA ABERTA, e é decisão, não sobra.** Ela só
  responde "este arquivo parece certo ou torto"; não devolve dado e
  não grava. Travar exigiria reescrever o corpo, que existe em DUAS
  versões no repositório (`pendente_conferencia.sql` e
  `os_entrada_lote_historico.sql`), e errar ali para a conferência de
  toda carteira. O risco de mexer é maior que o de deixar.

- **ESTE BANCO NÃO É SÓ DO PENDENTE: o controle de reposição mora
  nele.** O `bryanbest90/controle-reposicao` usa o mesmo projeto do
  Supabase, com a chave pública e SEM login do Supabase — confere
  usuário e senha lendo a tabela `usuarios`, onde a senha está em
  texto puro. As tabelas dele são `ordens_servico`, `usuarios`,
  `equipes`, `itinerarios`, `fornecedores`, `reaberturas` e `logs`
  (no plural; `equipe` e `itinerario`, no singular, são do Pendente).

  **O `fechar_anonimo.sql` o derrubou, e eu não vi.** Aquele arquivo
  fez `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon` — "todas",
  não "as do Pendente" — e eu o escrevi olhando só este repositório.
  Descoberto em 09/12/2026, pela conferência do `fechar_logado.sql`,
  que listou sete tabelas que nenhum arquivo daqui cria. **Antes de
  qualquer `ON ALL TABLES`, `ON ALL FUNCTIONS` ou `IN SCHEMA public`:
  listar o que existe no schema e perguntar de quem é cada coisa que
  este repositório não criou.** A `anon_grants_backup` guarda o que o
  anônimo tinha.

  **DECIDIDO: fica DORMINDO.** *(Bryan, 09/12/2026: "não estou mais
  utilizando, mas gostaria que ele ficasse guardado 'dormindo', um dia
  ainda posso querer usar".)* As sete tabelas ficam com o dado inteiro
  e fechadas para todo mundo menos a chave de serviço: o anônimo
  perdeu o acesso no `fechar_anonimo.sql`, a conta logada no
  `fechar_publico.sql`. **Não apagar, não "limpar tabela sem uso".**

  **Acordar não é só devolver o GRANT**: devolvê-lo ao anônimo reabre
  as senhas da `usuarios` a qualquer um com a chave que vai dentro do
  site. No dia em que ele quiser usar de novo, o caminho é o sistema
  ganhar login de verdade, como o Pendente tem — e aí as regras
  `anon_all` saem, em vez de o acesso voltar.

- **Política `TO public` é política para a conta logada também — e a
  conferência (3) não a via.** Ela procurava `'authenticated' =
  ANY(roles)`; "todos" não tem esse nome. Havia vinte, com `true`: as
  quatro tabelas centrais (`pendente_os`, `pendente_meta`,
  `pendente_historico`, `pendente_diario_os`) e as sete do controle
  de reposição. Qualquer conta criada no site lia a carteira e podia
  apagá-la. Os nomes contam a origem — "Insert via service key": a
  chave de serviço passa por cima de RLS e nunca precisou de regra; a
  regra criada "para o robô" abriu a porta para o resto.

  O `sql/fechar_publico.sql` deixa: ler = conta liberada (a
  `pendente_meta` segue aberta a todos, é o que o site lê antes do
  login); gravar = só Importar, em `pendente_os` e `pendente_meta`;
  histórico e foto só os robôs. **A conferência certa cruza a regra
  com a permissão da tabela** (`has_table_privilege`) e olha
  `authenticated` E `public`; tem de voltar uma linha, a leitura da
  `pendente_meta`.

- **TABELA SÓ COM A REGRA DE QUEM GRAVA É TABELA QUE SÓ O IMPORTAR
  LÊ — e o banco não avisa.** *(Bryan, 11/12/2026: "no meu login a aba
  carteira está carregando os dados, no login do walber não".)* A
  `em_rua` nunca teve regra de leitura para a conta logada: só as do
  anônimo e a `em_rua_importador` (`FOR ALL`, que inclui ler). Até
  04/12 o site lia com a chave anônima e ninguém notava; quando as
  leituras passaram a ir com o token de quem entrou, a tabela ficou
  legível só por quem tem Importar. O `fechar_logado.sql` não pegou,
  porque ele TROCOU as regras em que qualquer conta lia — e aqui não
  havia regra para trocar. Uma semana assim, e o Walber vendo
  "EM RUA: não importado", Equipes 0 e Na rua 0.

  **Regra por linha que não deixa passar não é erro: é 200 com a lista
  vazia.** Na tela é igual a "o robô não rodou". Por isso a prova foi
  ler COMO a conta dele (`sql/diag_carteira.sql`: 0 linhas para ele,
  310 para a conta com Importar), não olhar a tela nem o arquivo do
  repositório.

  O conserto é o `sql/em_rua_ler.sql`: uma regra só de leitura com
  `conta_liberada()`. Ele confere antes de valer (conta com Carteira e
  sem Importar lê tudo; conta sem caixinha lê zero) e foi sabotado
  duas vezes no teste local — regra aberta a todos e regra só de quem
  importa —, recusado nas duas sem mudar nada.

  **RODADO em 11/12/2026, 15:45:** a `em_rua_ler` está no banco. A
  lista "OUTRA" voltou só com tabelas fechadas pela caixinha da
  própria aba (`tem_analise()`, `tem_convias()`, `pode_cadastro`,
  `eh_admin()`) e a `anon_grants_backup` — nenhuma outra TABELA no
  caso da `em_rua`, para LEITURA.

  **A REGRA DELE, que passa a ser a régua de toda permissão:** *(Bryan,
  11/12/2026: "se a aba tiver habilitada para o usuário, ele tem
  acesso a 'tudo' menos a importar dados".)* Quem tem a caixinha da
  aba lê e grava tudo o que a aba faz; o que fica só com Importar são
  os botões de subir arquivo, as rotinas que apagam a carteira e o
  disparo das ouvidorias do e-mail. **Qualquer regra de banco nova se
  confere contra isso: "quem tem só a caixinha desta aba consegue?"**
  O `sql/diag_abas.sql` faz essa conferência de uma vez — lê cada
  fonte do site vestindo uma conta sem Importar, e lista as regras
  vivas de gravação, as rotinas, as views e as pastas de fotos.

  **O `diag_abas.sql` RODOU em 11/12/2026, 15:56, e o retrato é
  este** (o Walber lê 51 de 55 fontes; as 4 vazias estão vazias
  também para a conta com Importar — vazias de verdade):

  - **LEITURA: nada mais no caso da `em_rua`.**
  - **GRAVAÇÃO, um defeito igual ao da `em_rua` e meu:** a
    `os_desfecho` só tinha a `os_desfecho_escrita` (`sou_importador()`),
    e a aba Etiquetas mostra o "classificar" a toda conta logada que
    tem a aba. Quem tem Etiquetas e não tem Importar salvava e levava
    erro. Fechei assim em 08/12 (`fechar_escrita.sql`) olhando o banco
    e não a tela. O conserto é o `sql/desfecho_etiquetas.sql`: quem
    tem `pode_etiquetas` cria e muda classificação À MÃO
    (`origem = 'manual'`); linha `auto` e apagar continuam só de quem
    importa. Ele ensaia no banco de verdade e desfaz; quatro
    sabotagens no teste local, todas recusadas.
  - **`coord_manual` (corrigir coordenada à mão) é só de quem importa
    na TELA e no BANCO** — as duas iguais, de propósito desde sempre
    ("so para quem importa"). Pela regra nova caberia abrir para quem
    tem o Mapa, mas o Mapa é de TODA conta criada, e o cadastro é
    aberto: seria deixar qualquer pessoa da internet mover pino.
    **Não abri; é pergunta para ele.**
  - **O resto bate com a regra:** itinerário, equipe, canteiro e tipo
    de serviço pedem Produção ou Importar (a aba abre com Produção);
    nota pede conta liberada; CONVIAS inteiro pede `tem_convias()`;
    Análise pede `tem_analise()` (apagar pedido, `eh_analise_admin()`).

  **A PASTA DE FOTOS DO SISTEMA ANTIGO ESTAVA ABERTA AO ANÔNIMO, e
  nenhuma conferência olhava para pasta.** Quatro regras em
  `storage.objects` para `anon` na pasta `fotos` (ler, subir, trocar,
  apagar) — a do controle de reposição, que ele mandou deixar
  dormindo em 09/12. As tabelas foram fechadas naquele dia; a pasta
  ficou. **Provado de fora, só lendo:** com a chave pública a listagem
  da pasta voltou 200 com conteúdo. Gravar e apagar não testei. O
  conserto é o `sql/fechar_pasta_fotos.sql` (guarda as regras numa
  tabela fechada, derruba, confere como anônimo). **Permissão em
  tabela não fecha pasta: `storage.objects` tem as regras dela, e a
  conferência de segurança tem de listar `pg_policies` do schema
  `storage` também.**

  **DUAS ROTINAS NO BANCO NÃO SÃO AS DO REPOSITÓRIO — vistas, ainda
  não lidas:** a `convias_enfileirar` viva roda como quem chama, não
  pede nada por dentro e a conta logada NÃO pode chamá-la; o
  `sql/convias_coleta.sql` diz `SECURITY DEFINER`, trava do
  `pode_convias` e `GRANT` à conta logada. Se o retrato está certo, o
  botão "varrer agora" não funciona para ninguém — e o que está
  escrito mais acima sobre ele ("provado no Postgres local") nunca foi
  provado no banco dele. A `limpar_execucao` viva também não pede
  nada por dentro (é a versão que levanta erro, de 14/10?), e o botão
  reserva de importar execuções a chama. **Nenhuma das duas foi
  mexida:** o `desfecho_etiquetas.sql` devolve a definição viva delas
  no resultado, e o conserto só se escreve depois de ler.

  **A pergunta a fazer a cada tabela que o site lê: "quem NÃO tem
  Importar lê isto por qual regra?"** A conferência do fim daquele
  arquivo lista as tabelas em que a resposta é "nenhuma". **As três
  regras do anônimo na `em_rua` continuam lá, dormentes** (ver acima,
  "arma descarregada") — não mexi sem ele pedir.

## PostgREST

- **Leitura SEM `Range` também é bug quando pode passar de mil.** O
  PostgREST corta em 1.000 linhas e devolve **200**, sem aviso — a
  resposta cortada é indistinguível da inteira. `in.(120 OS)` parece
  pequeno, mas o que volta é uma linha por OS × serviço × dia: na aba
  Etiquetas isso cortava a `execucao` e o "dia em que saiu da
  carteira" podia vir de uma lista pela metade. O mesmo nos
  vereditos da Análise (uma linha por foto e por pessoa: 863 fotos,
  duas pessoas, 1.726 linhas). As quatro leituras passaram a usar o
  `lerAteOFim`. **A pergunta a fazer numa consulta nova não é "quantas
  chaves eu pedi", é "quantas linhas podem voltar".** *(08/12/2026)*

- **`Range` sem `order` único é bug, sempre.** Sem `order` o PostgREST
  devolve as páginas em ordem arbitrária e a mesma consulta repete e omite
  linhas; com `order` não único, linhas empatadas trocam de página no meio
  da leitura. Dez consultas do app estavam assim e foram corrigidas em
  14/10/2026. Toda consulta paginada nova precisa de ordenação que termine
  numa chave única (em geral `...,numero_os.asc,tss.asc`).
