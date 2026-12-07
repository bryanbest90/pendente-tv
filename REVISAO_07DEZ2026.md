# Revisão geral — 7 de dezembro de 2026

Pedido do Bryan: *"preciso que você faça uma varredura completa do nosso
projeto, procure erros e melhorias, faça isso com calma, pergunte se
tiver dúvidas, leia linha a linha do código, reescreva tudo que puder
ser melhorado"*.

O que foi lido: o `src/App.jsx` inteiro no que tem lógica (as buscas, a
autenticação, o prazo, as contas), o `src/prazo.js`, o `src/convias.js`,
o `api/ouvidoria.js`, os 60 arquivos de SQL por varredura de padrão mais
leitura dos que apareceram, e os seis robôs do
`bryanbest90/robos-pendente-tv`. O que foi **varrido por padrão** e não
lido linha a linha: o JSX de desenho das abas, que é a maior parte das
12.211 linhas do App.jsx. Está dito assim de propósito — afirmar que li
tudo seria mais fácil e menos verdadeiro.

Tudo aqui foi **medido**. Onde eu não consegui medir, está escrito.

---

## O que já foi consertado e está no ar

Sete consertos, todos com medida antes e depois, nos commits `78f369b`
e `8986598`.

### 1. O site contava "sem prazo" como DENTRO DO PRAZO

`src/prazo.js`. A função `tempo()` fazia `String(val).trim()`. Com
`undefined` — que é o que um acesso a coluna ausente devolve —,
`String(undefined)` é a **palavra** `"undefined"`: não é vazia e não
começa com `-`, então a função respondia `"prazo"`. O comentário dela
dizia o contrário: *"Vazio devolve null, e isso não é 'no prazo'"*.

Medido, antes e depois:

| valor | antes | depois |
|---|---|---|
| `undefined` | **prazo** | null |
| `null` | **prazo** | null |
| `""` | null | null |
| `"-22h,20m"` | fora | fora |
| `"2d,4h"` | prazo | prazo |

Isso entrava nos três números de capa (TOTAL / NO PRAZO / FORA), na cor
da linha, na contagem por família, na barra de proporção e na planilha
da carteira. Não dá para dizer daqui quantas linhas chegam sem o campo —
isso depende do export do dia —, mas qualquer uma que chegasse estava
sendo contada do lado errado.

### 2. O `api/ouvidoria.js` repetia o bug que trocou a sua identidade

Era a mesma linha que em 04/12 fez o site chamar você de Walber:
`perfis?select=...` **sem filtro de id**, confiando na RLS devolver uma
linha só. Desde que existe a política que deixa o admin ler todo mundo,
para um admin ela devolve a lista inteira e o `[0]` é quem estiver em
primeiro. Aqui isso decide quem pode disparar a tarefa que guarda o
`ROUTINE_TOKEN`. Passou a filtrar pelo `sub` do JWT, como o
`fetchPerfil` já fazia desde aquele dia.

**A lição que vale além deste arquivo:** procurei o padrão no projeto
todo. Estes dois eram os únicos.

### 3. O cache do navegador congelava a contagem regressiva

O `aplicarPrazoIsap` reescreve o "Tempo Residual" contra o relógio
daquele instante e carimba a linha com `__regua` para não recalcular
duas vezes. O `cacheRows` gravava as linhas **já reescritas, com o
carimbo**. Na volta, a função pulava todas, e o que aparecia era o
residual do momento em que o cache foi escrito — horas ou dias antes —,
com a tela dizendo só "Usando dados em cache".

É o mesmo defeito da coluna Entradas que você pegou em 30/11: número
velho encostado em número novo, sem nada dizendo qual é qual.

### 4. "Sair" não apagava a carteira do navegador

O `sabesp-cache-v2` guarda a carteira inteira — endereço, bairro,
titular — no `localStorage`, e continuava lá depois do logout. Em
04/12 a sessão foi encurtada justamente para proteger uma máquina
compartilhada; deixar a cópia no disco contradizia a própria mudança.

### 5. O mapa TSS → família dependia de sorte

`fetchTssToFamiliaMap` paginava a `pendente_diario_os` com
`order=dia.desc` — `dia` repete milhares de vezes, então **não é ordem
única**, e sem ordem única o PostgREST repete e omite linhas entre as
páginas (a regra do projeto desde 14/10). Pior: parava quando juntasse
200 chaves, "otimização". Junto, isso quer dizer que a família de um
serviço podia simplesmente não estar no mapa, e a tela mostra o serviço
sem família, sem erro nenhum.

Agora lê a `v_tss_familia` (`sql/tss_familia.sql`, **ainda não rodado**),
que devolve uma linha por serviço. Sem a view, cai no caminho antigo —
com ordem única e teto de linhas, não de chaves.

### 6. Ordem não-única na Produção

`fetchProducao` ordenava por `dia, equipe, tss, tse, atc` numa view que
agrupa por **seis** colunas: faltava `municipio`. Duas linhas que só
diferem no município empatam, e linha empatada troca de página acima de
mil linhas. Conferi que as três versões da view têm a coluna, então o
degrau de reserva não quebra.

### 7. O `xlsx` saiu do pacote principal

Era `import` estático na linha 2 — ~870 KB no pacote que todo mundo
baixa ao abrir o site, por uma biblioteca usada em quatro cliques (três
importações de planilha e a exportação das Etiquetas). Agora entra por
`import()` no clique, como o exceljs já fazia.

| | antes | depois |
|---|---|---|
| pacote principal | 1.452 KB | **1.034 KB** |

418 KB a menos em toda abertura de página, em toda máquina.

---

## O que precisa de você — por gravidade

### ✅ RESOLVIDO — e o alarme principal estava ERRADO

**Primeiro a correção, porque ela é mais importante que o conserto.**

Eu abri esta seção dizendo que qualquer conta logada podia apagar a
tabela de execuções. **Não podia.** O `sql/acesso.sql` já tinha fechado
essa porta: a política viva era `execucao_importador`, exigindo
`sou_importador()`. Eu li a política permissiva no `sql/execucao.sql` —
um arquivo mais antigo, cujo conteúdo o `acesso.sql` substitui — e
tratei o arquivo como se fosse o banco.

É o mesmo erro que o `CLAUDE.md` já registra duas vezes, e esta foi a
terceira. Com um agravante: as outras duas custaram um número errado na
tela; esta custou um alarme falso de "quatro meses de baixas em risco",
dado para o Bryan num dia de trabalho. Alarme falso gasta a confiança
que o alarme verdadeiro vai precisar depois.

**O que a conferência mostrou, de verdade** (tirado da
`politicas_backup_07dez`, que guardou o estado de antes):

| tabela | antes | depois |
|---|---|---|
| `execucao` | **já era** `sou_importador()` | igual |
| `os_desfecho` | `ALL` a `authenticated`, `USING (true)` | `sou_importador()` |
| `mapa_desfecho` | `ALL` a `authenticated`, `USING (true)` | `sou_importador()` |

Então o buraco existia, mas em **duas tabelas de três**, e não na mais
cara. São as do desfecho — o que classifica o não executado em
Improdutiva, Cancelada, Erro de base, e alimenta a aba Etiquetas.
Qualquer conta recém-criada podia apagá-las, e o cadastro é aberto
desde 04/12. Hoje pedem `pode_importar`.

Sobraram duas políticas para limpar, e foram: a `execucao_anon_write`
(valia só para `anon`, que não alcança a tabela desde o
`fechar_anonimo.sql` — mas voltaria a ter efeito no dia em que alguém
rodasse um dos oito arquivos que dão GRANT a anon) e a
`execucao_escrita` que este arquivo criou, idêntica à que já existia.

**A frase do dia 04/12 continua precisando de reparo**, e esta parte do
diagnóstico estava certa: *"Sem convite, a conta nasce sem permissão
nenhuma e a pessoa não vê nada: é por isso que deixar o cadastro aberto
não abre porta."* As caixinhas do Admin decidem o que a pessoa VÊ; quem
decide o que ela pode ESCREVER é a política de cada tabela, uma a uma.
São duas trancas, e é preciso olhar as duas.

**A conferência que eu deveria ter feito antes de escrever uma linha**,
e que agora está no `CLAUDE.md`:

```sql
SELECT tablename, policyname, cmd, roles, qual
  FROM pg_policies WHERE schemaname='public' ORDER BY 1,2;
```

Repare no `roles`: a minha primeira conferência pedia `cmd` e `qual` e
**não pedia `roles`** — por isso ela mostrou uma política `USING (true)`
sem dizer que valia só para o anônimo, e por um momento pareceu que a
porta não tinha fechado. Conferência que não mostra para quem a regra
vale não é conferência.

### 🟠 Oito arquivos de SQL reabrem o anônimo se forem rodados de novo

`coordenadas.sql`, `canteiro.sql`, `execucao.sql`, `desfecho.sql`,
`coord_manual.sql`, `entrada_carteira.sql`, `entrada_serie.sql` e
`em_rua.sql` têm `GRANT ... TO anon` dentro. Rodar qualquer um deles
desfaz, naquela tabela, o `fechar_anonimo.sql` que você rodou em 04/12 —
e não avisa. O `em_rua.sql` chega a dar INSERT e DELETE ao anônimo (as
políticas continuam lá, dormentes, hoje sem efeito porque o GRANT foi
revogado).

Proposta: um aviso em cada um desses arquivos, logo acima do GRANT,
dizendo que rodar aquela linha reabre a porta — e um `sql/00_LEIA.md`
dizendo quais arquivos são seguros de reexecutar. Não mexi porque são
oito arquivos e você está longe.

### 🟠 A mesma view criada em arquivos diferentes

| view | arquivos |
|---|---|
| `v_producao_detalhe` | `isap_execucao.sql`, `producao.sql`, `producao_os_lista.sql` |
| `v_idg` | `isap_espelho.sql`, `isap_execucao.sql`, `transmissao.sql` |
| `v_idg_seguro` | `isap_acesso.sql`, `transmissao.sql` |
| `v_execucao_publica` | `acesso.sql`, `producao.sql` |
| `v_producao_equipe_dia` | `isap_execucao.sql`, `producao.sql` |
| `v_ligacao_rua` | `ligacao.sql`, `ligacao_apelidos.sql` |

E as três versões da `v_producao_detalhe` **não são iguais**:

| arquivo | filtro |
|---|---|
| `producao.sql` | nenhum |
| `isap_execucao.sql` | `WHERE executado IS NOT FALSE` |
| `producao_os_lista.sql` (vivo) | `WHERE executado IS TRUE` |

É exatamente o acidente de 23/11, que levou a Produção de 19/11 de 236
para 514 execuções. Hoje o estrago está a um arquivo de distância.

Proposta: um arquivo por view, e nos outros um comentário dizendo onde
ela mora agora. Trabalho de uma hora, e tira do mapa o erro que já
aconteceu três vezes.

### 🟡 31 views recriadas sem `DROP VIEW IF EXISTS` na frente

A regra está escrita no `CLAUDE.md` desde o terceiro 42P16, mas só vale
para arquivo novo — os antigos ficaram como estavam. O perigo não é o
erro no SQL Editor: é o que vem depois, com a view velha no banco e o
site já pedindo a coluna nova, e o gráfico voltando calado ao desenho
antigo.

### 🟡 A régua ISAP é lida sem paginação

Duas leituras da `isap_tss` sem `Range`. Hoje funciona porque a régua
tem algumas centenas de serviços; passando de mil, o PostgREST corta
**devolvendo 200**, e parte da carteira passa a ser medida pelo prazo
do GEOCALL sem nada aparecer na tela. Pus um aviso no console quando
vierem exatos mil — é o único sinal de graça que existe —, mas a
paginação de verdade continua faltando.

### 🟡 `xlsx` com falha ALTA e sem correção publicada

`xlsx@0.18.5`: prototype pollution e ReDoS (GHSA-4r6h-8v6p-xvw6), sem
versão corrigida no npm — a SheetJS saiu do npm. É a biblioteca que
abre os arquivos que a equipe importa do GEOCALL. O risco real aqui é
baixo (os arquivos vêm da Sabesp, não da internet), mas o caminho de
saída é curto: o **exceljs já está no projeto** e lê .xlsx. Trocar os
três leitores tira a dependência inteira. Não fiz porque mexe no
caminho de importação, que grava na carteira, e isso eu não troco com
você longe.

---

## Os robôs

### O `robo-execucoes` e o `robo-resumo-dia` não conferem se entraram

Em 17/11 a senha do GEOCALL mudou e o robô do pendente passou dois dias
clicando no vazio. O conserto — *"Entrou = o campo de usuário sumiu"* —
foi aplicado **só nele**. Os outros dois usam o login 552656, que
também pode ter a senha trocada, e nesse dia vão falhar 18 minutos
depois com uma mensagem que aponta para o lugar errado, exatamente como
aconteceu.

A conferência são 15 linhas, copiadas do `robo-geocall/index.js`.

### O `robo-resumo-dia` ainda espera por relógio

Contei **catorze** `sleep` de tempo fixo nele: 3s, 6s, 1,5s, 2,5s, 4s,
2s, 4s, 3s, 3s, 2s, mais os do login. A regra de 15/10 — *"espera no
robô é pergunta, não relógio"* — foi aplicada no `robo-baixa-os` e no do
pendente, e este ficou para trás. São ~38 segundos de chute por rodada,
e o pior não é o tempo: é que tempo fixo erra dos dois lados, e foi
assim que ele deu `Download nao concluiu no tempo esperado` em 30/11.

### O que está bem, e vale dizer

- Os seis robôs propagam falha corretamente (`throw err` ou
  `process.exitCode = 1`), e o orquestrador só escreve ✅ com código 0.
  A lição de 19/11 foi aplicada em todos — conferi um por um.
- Os três que baixam planilha usam o mesmo `comum/arquivo.js`, que
  pergunta ao arquivo se o zip terminou. A divergência que custou o dia
  29 de execuções acabou.
- Senhas e a chave de serviço estão fora do Git, com `.gitignore`
  explicando por quê.

---

## O que falta, e é o que mais mudaria o dia a dia

### 1. A tela não diz se o dado está velho

Este é o maior buraco do sistema, e não é um defeito de código: é uma
ausência. A carteira mostra "Atualizado: 07/12, 04:00". **Nada mais
mostra.** Se o `robo-execucoes` falhar, a Produção mostra o número de
ontem com cara de número pronto — foi literalmente o que aconteceu em
30/11, e quem descobriu foi você puxando um relatório do GEOCALL à mão.

A `v_dias_sem_foto` existe desde 19/11, lista os buracos da foto diária
(eram 7 desde agosto) e **não é usada em lugar nenhum da tela**.

Proposta: uma faixa de saúde dos dados, visível em toda aba, com uma
linha por fonte — carteira, execuções, foto diária, fotos do CONVIAS —
dizendo até que dia cada uma tem dado e ficando vermelha quando uma
delas está atrasada. O tema recorrente deste projeto inteiro é "travado
é pior que falho, porque falho avisa"; isto é a mesma frase aplicada ao
dado em vez de ao robô.

### 2. Seis gráficos falham em silêncio

As cargas das séries usam `catch{}` puro e mantêm o desenho anterior se
a busca falhar. Sem `console.warn`, sem nada na tela. É o modo de falha
descrito no `CLAUDE.md` — *"a busca falha e o gráfico volta CALADO ao
desenho antigo"* —, e ele continua lá. Manter o desenho antigo é a
decisão certa; o que falta é um aviso discreto dizendo que aquilo não é
de agora.

### 3. O `App.jsx` tem 12.211 linhas

Cerca de 130 definições num arquivo só. Cada aba é um componente de 300
a 1.000 linhas que poderia ser um arquivo:

| aba | linhas |
|---|---|
| CONVIAS | ~1.060 |
| CarteiraView | ~745 |
| AnaliseView | ~715 |
| ProducaoView | ~500 |
| ItinerarioView | ~490 |
| IdgView | ~435 |
| EtiquetasView | ~350 |
| MapaView | ~350 |
| CadastroView | ~320 |

Não é questão de estética. São duas coisas concretas: mexer numa aba
hoje é editar o arquivo que todas as outras usam, e o pacote principal
carrega as dez abas mesmo para quem só vê a Pendente. Separando com
`import()` por aba, quem só usa a Pendente baixaria uma fração do que
baixa hoje.

É a maior obra desta lista e a que menos urge. Se for fazer, uma aba por
vez, começando pela CONVIAS, que é a mais nova e a menos entrelaçada.

### 4. O `execucao_ago_set.csv` está versionado

1,8 MB de dados dentro do repositório, apesar de o `.gitignore` ter
`*.csv` — ele entrou antes da regra, e `.gitignore` não desversiona o
que já está dentro. Não atrapalha nada hoje; só não deveria estar lá.

---

## O que eu não consegui medir

- **Quantas linhas chegam sem "Tempo Residual"** — depende do export do
  dia, e daqui eu não alcanço o banco.
- **Quantos serviços tem a régua ISAP hoje** — pelo mesmo motivo. É um
  `SELECT count(*) FROM isap_tss;` e decide se a paginação urge.
- **Se as três versões da `v_producao_detalhe` divergem no banco** — o
  arquivo não é prova do que está lá. Quem prova é
  `SELECT pg_get_viewdef('v_producao_detalhe'::regclass, true);`.

---

## Ordem que eu sugiro

1. ~~`sql/fechar_escrita.sql`~~ — **rodado em 07/12**, com a correção
   acima: fechou `os_desfecho` e `mapa_desfecho`; a `execucao` já
   estava fechada.
2. `sql/tss_familia.sql` — pequeno, e tira uma leitura torta de duas abas.
3. A conferência de login nos dois robôs — 15 linhas, evita repetir dois
   dias cegos.
4. A faixa de saúde dos dados — é o que transforma falha silenciosa em
   falha visível, que é o problema recorrente deste sistema.
5. Um arquivo por view, com aviso nos antigos.
6. O resto, quando der.
