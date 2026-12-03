# CONVIAS — acompanhamento das OS cobradas pela prefeitura · plano de execução

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use `superpowers:subagent-driven-development` (recomendado) ou `superpowers:executing-plans` para implementar tarefa a tarefa. Os passos usam caixinha (`- [ ]`) para marcar.

**Objetivo:** uma aba CONVIAS no Pendente-TV, visível só para o Bryan, que mostra a história completa de cada OS cobrada pela prefeitura — todas as etapas, as fotos de cada uma, mais etapas criadas à mão — agrupada por endereço.

**Arquitetura:** o grupo e a linha do tempo são **views derivadas** das tabelas que já existem (`os_nota`, `os_entrada`, `execucao`), então um caso reabre sozinho quando a prefeitura reprova e uma OS nova é marcada. O que é guardado é só o que não dá para derivar: as etapas criadas à mão, a ordem quando alguém arrasta, os ajustes de grupo e as fotos. O robô de fotos da Análise é reaproveitado inteiro; muda só a função que decide quais OS coletar e o destino da gravação.

**Tecnologias:** React 18 + Vite (um arquivo, `src/App.jsx`), Supabase (PostgREST + RLS + Storage), Puppeteer no robô.

**Spec:** `docs/superpowers/specs/2026-12-02-convias-acompanhamento-design.md`

## Restrições globais

- **A trava é no banco, nunca só na tela.** Toda tabela e view nova leva RLS ou `GRANT` ligado a `tem_convias()`, e `REVOKE ALL ... FROM anon` **depois** de qualquer `GRANT` — o Supabase dá acesso ao `anon` por padrão.
- **Todo arquivo que mexe numa view existente leva `DROP VIEW IF EXISTS` na frente.** `CREATE OR REPLACE VIEW` só acrescenta coluna no fim; já custou três erros 42P16 neste projeto.
- **Antes de recriar qualquer view existente, rodar `SELECT pg_get_viewdef('nome'::regclass, true);`.** Arquivo no repositório não é prova do que está no banco.
- **Consulta paginada precisa de ordenação que termine em chave única**, em geral `...,numero_os.asc,tss.asc`. Sem isso o PostgREST repete e omite linhas.
- **Filtro `in.()` com valor que tem vírgula vai entre aspas.** Sem aspas o PostgREST parte o valor, responde 200 e some com linhas caladas.
- **Nenhum número das outras abas pode mudar.** Nada aqui altera `v_producao_detalhe`, `v_execucao_final`, `execucao` ou `analise_foto`.
- Toda mensagem de tela em português, no tom do resto do site.

## Como se confere, neste projeto

Não há framework de teste. A conferência tem três formas, e cada tarefa diz qual usa:

1. **Medição contra o dado real, por fora**, com a chave anônima e as tabelas que ela alcança (`os_nota`, `os_entrada`, `execucao`, `v_execucao_final`). Dá o número esperado ANTES de o SQL existir. É o que o executor consegue rodar sozinho.
2. **Postgres local descartável** (`initdb`/`pg_ctl` como usuário comum, porta 5438) com as linhas do caso montadas à mão, para provar a lógica de uma view antes de ela ir para o banco de verdade. O projeto já fez isso para a `v_producao_dia` e a `v_analise_andamento`.
3. **O Bryan roda o arquivo no SQL Editor e cola o resultado.** Obrigatório para tudo que fica atrás da permissão nova — o executor **não consegue** ler essas views com a chave anônima, e não deve fingir que conferiu. O SQL Editor do Supabase mostra só o resultado da ÚLTIMA consulta do bloco: cada conferência vai num bloco próprio, numerada, para ele rodar uma de cada vez.

E, para a tela: `npm run build` tem de passar, e um screenshot com Playwright de uma maquete com dado real antes de dizer que está pronto.

## Review Focus

Os cinco pontos que a spec implica, que nenhuma tarefa exercita por acidente, e que mais machucam quem usa. Cada um tem o teste apontado na tarefa que é dona do código.

1. **OS marcada que não está na `os_entrada`.** O grupo sai do endereço da `os_entrada`; OS que não estiver lá fica sem endereço e some do mapa de casos. Tem de virar um caso "sem endereço", visível, nunca desaparecer. → Tarefa 2.
2. **Endereço com número `0` ou vazio** (`RUA OLIVIA GUEDES PENTEADO 0` existe na base). Normalizar e agrupar por isso juntaria buracos diferentes num caso só. → Tarefa 2.
3. **OS mais velha que a base de execuções** (agosto está vazio). A linha do tempo não pode parecer "a equipe nunca foi"; tem de dizer que a base começa em 01/09/2026. → Tarefa 3.
4. **Etapa com foto no álbum do Google e nenhuma no GEOCALL.** A baixa interna manda as fotos para fora; sem tratar, a etapa aparece como "sem foto" havendo foto. → Tarefa 5.
5. **Pedido de coleta repetido para a mesma OS.** Dois cliques impacientes viram duas coletas de vinte minutos no GEOCALL. → Tarefa 4.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `sql/convias_acesso.sql` | **criar** — a permissão e a função `tem_convias()` |
| `sql/convias_casos.sql` | **criar** — `v_convias_os`, `convias_os_movida`, `v_convias_caso` |
| `sql/convias_etapa.sql` | **criar** — `convias_etapa`, `convias_ordem`, `v_convias_linha_tempo` |
| `sql/convias_foto.sql` | **criar** — bucket, `convias_foto`, políticas, `analise_pedido.tipo` e `.numero_os` |
| `robos-pendente-tv/robo-fotos/index.js` | **alterar** — atender pedido do tipo `convias` |
| `src/convias.js` | **criar** — as buscas e a conta da aba, fora do `App.jsx` |
| `src/App.jsx` | **alterar** — a aba, a lista de casos e a tela do acompanhamento |

`src/convias.js` existe porque o `App.jsx` já tem mais de dez mil linhas; tudo que não for JSX mora fora dele.

---

### Tarefa 1: A permissão, e a trava no banco

**Arquivos:**
- Criar: `sql/convias_acesso.sql`

**Interfaces:**
- Produz: coluna `perfis.pode_convias BOOLEAN NOT NULL DEFAULT false`; função `tem_convias() RETURNS BOOLEAN`, `SECURITY DEFINER STABLE`, `SET search_path = public`, com `EXECUTE` só para `authenticated`.

- [ ] **Passo 1: Ler o padrão que o projeto já usa**

Ler `sql/analise_fotos.sql` (seção 1, a `tem_analise()`) e `sql/isap_acesso.sql`. A função nova é a mesma forma, trocando a coluna.

- [ ] **Passo 2: Escrever o arquivo**

Com a coluna, a função, os `GRANT`/`REVOKE`, e um `UPDATE perfis SET pode_convias = true WHERE email = '...'` **comentado**, como o `analise_admin.sql` faz — quem liga a permissão é o Bryan.

- [ ] **Passo 3: Escrever a conferência, em blocos numerados**

(A) `SELECT email, pode_convias FROM perfis WHERE pode_convias;` — tem de vir só o Bryan.
(B) `SELECT privilege_type FROM information_schema.role_routine_grants WHERE grantee='anon' AND routine_name='tem_convias';` — tem de vir vazio.

- [ ] **Passo 4: O Bryan roda e cola o resultado dos dois blocos**

Não seguir sem isso: tudo que vem depois depende desta função existir.

- [ ] **Passo 5: Commit**

```bash
git add sql/convias_acesso.sql
git commit -m "convias: a permissao, com a trava no banco"
```

---

### Tarefa 2: O grupo — quais OS andam juntas

**Arquivos:**
- Criar: `sql/convias_casos.sql`

**Interfaces:**
- Consome: `tem_convias()` da Tarefa 1.
- Produz:
  - `v_convias_os` — uma linha por OS marcada: `numero_os`, `tss_marcado`, `endereco`, `bairro`, `chave` (endereço normalizado), `caso_chave` (a chave depois do ajuste à mão), `primeira_entrada DATE`, `pde`.
  - `convias_os_movida (numero_os TEXT PRIMARY KEY, caso_chave TEXT NOT NULL, movida_por UUID, movida_em TIMESTAMPTZ)` — só as OS movidas à mão; vazia, o comportamento é 100% automático.
  - `v_convias_caso` — uma linha por caso: `caso_chave`, `endereco`, `bairro`, `os_count`, `primeira_entrada`, `ultima_mexida DATE`, `em_aberto BOOLEAN`.

- [ ] **Passo 1: Medir, por fora, o que a view tem de devolver**

Script em node contra a chave anônima, lendo `os_nota` (tag CONVIAS) e `os_entrada`. Gravar os números esperados no próprio arquivo SQL, como comentário. Hoje eles são: **52 OS marcadas, 43 endereços distintos, 7 casos com mais de uma OS**, e os três grupos que o PDE confirma (`0180123459`, `0689770340`, `0840782438`).

- [ ] **Passo 2: Escrever a normalização e provar que ela não junta demais**

A chave é o endereço em maiúsculas com tudo que não for letra ou dígito virando um espaço, incluindo o número. No mesmo script do Passo 1, confirmar que **AVENIDA INTERLAGOS 5423 e 5391 continuam separadas** e que as cinco ruas que aparecem com números diferentes não se juntam.

- [ ] **Passo 3: Tratar os dois casos do Review Focus**

OS marcada que não existe na `os_entrada` recebe `caso_chave = 'SEM ENDERECO ' || numero_os`, e o `endereco` vem nulo — ela aparece como um caso de uma OS só, nunca some. Endereço cujo número normalizado é `0` ou está ausente também vira caso próprio por OS, pelo mesmo motivo: juntar por "rua sem número" misturaria buracos diferentes. Medir quantas OS caem em cada um desses dois casos hoje e escrever o número no comentário.

- [ ] **Passo 4: `em_aberto`, derivado**

Um caso está em aberto enquanto alguma OS dele tiver serviço sem baixa que encerre, pela `v_execucao_final`. Nada de coluna de estado: é isso que faz o caso reabrir sozinho quando a prefeitura reprova e uma OS nova é marcada.

- [ ] **Passo 5: Provar a view num Postgres local**

Subir o Postgres descartável, criar as tabelas com as colunas que importam, inserir à mão: dois casos de mesmo endereço, um endereço com número 0, uma OS fora da `os_entrada`, uma OS movida à mão. Conferir que o agrupamento sai como o Passo 1 a 3 descrevem.

- [ ] **Passo 6: Escrever as conferências no arquivo, em blocos numerados**

(A) contagem de OS, casos e casos com 2+ OS — tem de bater com o Passo 1.
(B) os três grupos que o PDE confirma.
(C) as OS sem endereço e as de número 0, com a contagem do Passo 3.

- [ ] **Passo 7: O Bryan roda e cola o resultado**

- [ ] **Passo 8: Commit**

```bash
git add sql/convias_casos.sql
git commit -m "convias: o grupo por endereco, derivado, com ajuste a mao"
```

---

### Tarefa 3: A linha do tempo

**Arquivos:**
- Criar: `sql/convias_etapa.sql`

**Interfaces:**
- Consome: `tem_convias()`, `v_convias_os`.
- Produz:
  - `convias_etapa (id BIGSERIAL PK, numero_os TEXT NOT NULL, nome TEXT NOT NULL, data DATE, texto TEXT, criado_por UUID, criado_por_nome TEXT, criado_em TIMESTAMPTZ DEFAULT now())`.
  - `convias_ordem (numero_os TEXT, etapa_chave TEXT, posicao INT, PRIMARY KEY (numero_os, etapa_chave))` — só existe quando alguém arrastou.
  - `v_convias_linha_tempo` — uma linha por etapa, das duas origens: `numero_os`, `etapa_chave TEXT`, `origem TEXT ('geocall'|'manual')`, `data`, `tss`, `tse`, `equipe`, `resultado`, `cod_resultado`, `executado`, `texto`, `posicao INT`.

- [ ] **Passo 1: Decidir a chave de uma etapa do GEOCALL e escrever por quê**

A `execucao` não tem id próprio; a chave natural é `(numero_os, tss, dia)`. A `etapa_chave` da origem `geocall` é esses três juntos; da origem `manual`, o id da `convias_etapa`. Escrever no arquivo que duas passagens no mesmo dia e serviço viram uma linha só, que isso foi medido e não acontece em nenhuma das 52 hoje (61 linhas, 61 chaves), e que mexer nessa chave afetaria o IDG e a Produção.

- [ ] **Passo 2: A view puxa da `execucao`, NÃO da `v_execucao_final`**

Escrever no arquivo, em caixa alta, que isto é uma **exceção consciente**: `FJL`, `901200` e `902900` entram aqui porque são a prova de que a equipe esteve no local, enquanto o resto do site os exclui de propósito. Sem essa nota, alguém "corrige" em seis meses.

- [ ] **Passo 3: A OS entra inteira, com todos os seus serviços**

Segunda exceção consciente, esta à regra do par `(numero_os, tss)`: a view puxa a `execucao` por `numero_os`, não pelo par marcado. **17 das 52 OS têm mais de um serviço**, e a marcada é muitas vezes o `NIVELAR POÇO DE INSPEÇÃO/VISITA` enquanto a OS também carrega o `REPOR ASFALTO` — filtrar pelo par esconderia justamente a reposição do pavimento, que é o que a prefeitura cobra. Escrever isso no arquivo, com o número medido. Conferência: na OS 2639493812 a linha do tempo traz os dois serviços.

- [ ] **Passo 4: Medir, por fora, o caso de referência**

Na OS **2638681294** a linha do tempo tem de trazer **6 etapas**, incluindo as três de fim do dia em 26/09, 28/09 e 30/09. Escrever o número esperado no comentário.

- [ ] **Passo 5: A ordem**

Sem linha na `convias_ordem`, `posicao` vem nula e a tela ordena por data. Com linha, vale a `posicao`. A view devolve as duas coisas; quem ordena é a tela.

- [ ] **Passo 6: Review Focus — OS mais velha que a base**

A view devolve também, por OS, a primeira data de entrada. A tela usa isso para avisar; a nota de que a `execucao` começa em 01/09/2026 fica escrita no arquivo.

- [ ] **Passo 7: Postgres local**

Montar uma OS com três etapas do GEOCALL e uma manual, com e sem `convias_ordem`, e conferir que a view devolve 4 linhas nas duas origens e a posição certa.

- [ ] **Passo 8: Conferências numeradas no arquivo, e o Bryan roda**

(A) a OS 2638681294 devolve 6 etapas, 3 delas sem execução.
(B) nenhuma etapa duplicada: `count(*) = count(DISTINCT etapa_chave)` por OS.

- [ ] **Passo 9: Commit**

```bash
git add sql/convias_etapa.sql
git commit -m "convias: linha do tempo, com as etapas que o resto do site nao conta"
```

---

### Tarefa 4: As fotos — onde ficam e como se pede a coleta

**Arquivos:**
- Criar: `sql/convias_foto.sql`

**Interfaces:**
- Consome: `tem_convias()`, `convias_etapa`.
- Produz:
  - bucket `convias-fotos`, privado, com políticas de leitura, escrita e apagar ligadas a `tem_convias()`.
  - `convias_foto (id BIGSERIAL PK, numero_os TEXT NOT NULL, etapa_chave TEXT, arquivo TEXT NOT NULL, caminho TEXT NOT NULL, origem TEXT NOT NULL CHECK (origem IN ('geocall','album','manual')), tirada_em TIME, bytes INT, enviada_por UUID, criado_em TIMESTAMPTZ DEFAULT now(), UNIQUE (numero_os, etapa_chave, arquivo))`.
  - `analise_pedido.tipo TEXT NOT NULL DEFAULT 'dia' CHECK (tipo IN ('dia','convias'))` e `analise_pedido.numero_os TEXT`.

- [ ] **Passo 1: Provar o que a view de pedidos é hoje, antes de tocar nela**

`SELECT pg_get_viewdef('v_analise_andamento'::regclass, true);` — o Bryan roda e cola. Arquivo no repositório não é prova do que está no banco.

- [ ] **Passo 2: Afrouxar as travas da `analise_pedido` sem quebrar o que existe**

Hoje ela exige `dia < CURRENT_DATE` e pelo menos uma equipe. Pedido do tipo `convias` tem OS e não tem dia nem equipe. Trocar os dois `CHECK` por versões que valem por tipo: tipo `dia` continua exigindo o que exigia; tipo `convias` exige `numero_os` preenchido e nada mais. Escrever no arquivo que afrouxar sem condicionar ao tipo abriria a porta para pedido de hoje na aba Análise, que é o que o `CHECK` original impede.

- [ ] **Passo 3: Esconder os pedidos de CONVIAS da aba Análise**

O índice único que evita pedido repetido ganha o tipo. A aba Análise passa a listar só `tipo='dia'` — senão um pedido de CONVIAS apareceria lá como pedido eternamente não julgado.

- [ ] **Passo 4: Review Focus — pedido repetido para a mesma OS**

Índice único parcial sobre `(numero_os)` onde `tipo='convias' AND estado IN ('na_fila','coletando')`. Conferência: dois `INSERT` iguais seguidos, o segundo tem de falhar.

- [ ] **Passo 5: Conferências numeradas, e o Bryan roda**

(A) as políticas do bucket e da tabela existem e são três.
(B) `anon` não tem nenhum privilégio em `convias_foto` — tem de vir vazio.
(C) o pedido repetido falha.
(D) um pedido do tipo `dia` com dia de hoje continua sendo recusado.

- [ ] **Passo 6: Commit**

```bash
git add sql/convias_foto.sql
git commit -m "convias: fotos em tabela e bucket proprios, e pedido de coleta por OS"
```

---

### Tarefa 5: O robô coleta por OS

**Arquivos:**
- Modificar: `robos-pendente-tv/robo-fotos/index.js`
- Modificar: `robos-pendente-tv/espiao/supabase_fotos.js` (o destino da gravação)

**Interfaces:**
- Consome: `analise_pedido.tipo`, `analise_pedido.numero_os`, `convias_foto` da Tarefa 4.
- Produz: nada que outra tarefa consuma.

- [ ] **Passo 1: Ler o robô antes de mexer**

`robo-fotos/index.js`, com atenção a `listaDeOS(dia, equipes)`, `coletarUmaOS(pagina, principal, numero, pedidoId, cols)` e `jaColetadas(pedidoId, incompletas)`. Medir e anotar quanto tempo uma rodada leva hoje: **passo de robô que está funcionando não se troca sem antes medir o que ele leva**, e este projeto já perdeu quatro dias por ignorar isso.

- [ ] **Passo 2: A lista de OS passa a depender do tipo**

Pedido do tipo `dia` continua chamando `listaDeOS(dia, equipes)` sem uma linha de diferença. Tipo `convias` devolve `[pedido.numero_os]`. É o único ponto de decisão; nada mais do caminho de coleta muda.

- [ ] **Passo 3: O destino da gravação passa a depender do tipo**

Bucket e tabela saem de um objeto escolhido pelo tipo, não de um `if` espalhado. Tipo `convias` grava em `convias-fotos` e `convias_foto`, com `etapa_chave` montada igual à da Tarefa 3 (`numero_os|tss|dia`).

- [ ] **Passo 4: Review Focus — a etapa com álbum do Google**

A coleta de álbum já existe (`fotosDoAlbum`) e grava `origem='album'`. Conferir que ela continua funcionando no caminho novo, e que a `origem` vai em TODA linha do lote — o PostgREST recusa o lote inteiro quando as linhas têm conjuntos de chaves diferentes, e isso já custou uma OS inteira em 27/11.

- [ ] **Passo 5: Rodar de verdade, com uma OS**

Pedir a coleta de **2638681294** e conferir no log: quantas etapas abriu, quantas fotos listou, quantas subiram, e o número de fotos perdidas. Comparar o tempo com a medida do Passo 1.

- [ ] **Passo 6: Commit**

```bash
git add robos-pendente-tv/robo-fotos/index.js robos-pendente-tv/espiao/supabase_fotos.js
git commit -m "robo-fotos: atende pedido por OS, gravando no destino do tipo"
```

---

### Tarefa 6: As buscas da aba, fora do App.jsx

**Arquivos:**
- Criar: `src/convias.js`

**Interfaces:**
- Consome: as views das Tarefas 2, 3 e 4.
- Produz, todas recebendo o token da sessão:
  - `fetchConviasCasos(tok) → Promise<Caso[] | null>`
  - `fetchConviasCaso(tok, casoChave) → Promise<{os: ConviasOS[], etapas: Etapa[], fotos: Foto[]} | null>`
  - `criarEtapa(tok, {numero_os, nome, data, texto}) → Promise<Etapa>`
  - `salvarOrdem(tok, numero_os, chavesNaOrdem: string[]) → Promise<void>`
  - `pedirFotos(tok, numero_os) → Promise<{jaExistia: boolean}>`
  - `moverOS(tok, numero_os, casoChave|null) → Promise<void>`
  - `urlDaFoto(tok, caminho) → Promise<string>` (URL assinada do bucket privado)

- [ ] **Passo 1: Devolver `null` quando a view não existir**

Mesmo padrão da `fetchForaCarteira` e da `fetchProducaoPeriodo`: sem a view, `null`, e a aba nem aparece. É também o desfazer — derrubar as views tira a aba sem reverter o site.

- [ ] **Passo 2: Paginação com ordem única**

Toda busca paginada termina a ordenação em chave única.

- [ ] **Passo 3: `pedirFotos` trata o pedido repetido**

O índice da Tarefa 4 faz o segundo `INSERT` falhar com 23505. A função reconhece esse código e devolve `{jaExistia:true}` em vez de erro cru, para a tela dizer "já tem um pedido na fila para esta OS".

- [ ] **Passo 4: Conferir contra o dado real**

Script em node que chama cada função com o token do Bryan e imprime o que volta. Sem token, confirmar que todas devolvem `null` ou erro tratado, nunca uma exceção solta.

- [ ] **Passo 5: `npm run build` passa, e commit**

```bash
git add src/convias.js
git commit -m "convias: as buscas da aba, fora do App.jsx"
```

---

### Tarefa 7: A aba e a lista de casos

**Arquivos:**
- Modificar: `src/App.jsx`

**Interfaces:**
- Consome: `fetchConviasCasos` da Tarefa 6; `sess.perfil.pode_convias`.

- [ ] **Passo 1: A aba só existe para quem tem a permissão**

Acrescentar `{id:"convias", label:"CONVIAS", icon:"🚧"}` à lista de abas, condicionada a `sess.perfil?.pode_convias`, junto do título e do subtítulo nas três linhas que já listam as abas uma a uma.

- [ ] **Passo 2: A lista**

Um cartão por caso: endereço, bairro, quantas OS, quantas fotos, a última mexida, e uma marca de em aberto. Em aberto primeiro; dentro de cada grupo, a mexida mais recente primeiro. Um campo de filtro por endereço ou número de OS.

- [ ] **Passo 3: Os casos sem endereço aparecem**

Os do Review Focus 1 e 2 entram na lista como caso de uma OS só, com o aviso de que o endereço não deu para agrupar. Nunca somem.

- [ ] **Passo 4: Maquete com dado real, e screenshot**

Montar a lista em HTML com os casos de verdade (os 7 com mais de uma OS incluídos) e tirar screenshot com Playwright, a 1120 e a 760 de largura. Olhar antes de dizer que está pronto — foi assim que o cartão de equipes quebrado foi pego.

- [ ] **Passo 5: `npm run build` passa, e commit**

```bash
git add src/App.jsx
git commit -m "convias: a aba e a lista de casos"
```

---

### Tarefa 8: A tela do acompanhamento

**Arquivos:**
- Modificar: `src/App.jsx`

**Interfaces:**
- Consome: `fetchConviasCaso`, `urlDaFoto`, `pedirFotos` da Tarefa 6.

- [ ] **Passo 1: A linha do tempo**

Por OS, as etapas em ordem (a `posicao` quando existir, a data quando não), cada uma com data, serviço, equipe, resultado e as fotos em miniatura. Etapa sem foto diz "sem foto", e não fica em branco.

- [ ] **Passo 2: As três coisas que a tela precisa dizer em voz alta**

Fotos que o robô não baixou, como número e não como silêncio. Que a contagem de passagens é por dia. E, quando a OS for anterior a 01/09/2026, que a base de execuções começa nessa data — Review Focus 3.

- [ ] **Passo 3: O botão de coletar fotos**

Por OS. Quando já houver pedido na fila, dizer isso em vez de enfileirar de novo.

- [ ] **Passo 4: A lupa**

Clicar na miniatura abre a foto grande, com a hora e a origem — a de álbum é marcada, porque ela não passou pelo PDA no campo e pode ser de outro dia. Mesma regra que a aba Análise já usa.

- [ ] **Passo 5: Maquete com dado real da OS 2638681294, e screenshot**

- [ ] **Passo 6: `npm run build` passa, e commit**

```bash
git add src/App.jsx
git commit -m "convias: a tela do acompanhamento, com a linha do tempo e as fotos"
```

---

### Tarefa 9: Criar etapa à mão, subir foto e arrastar

**Arquivos:**
- Modificar: `src/App.jsx`

**Interfaces:**
- Consome: `criarEtapa`, `salvarOrdem`, `moverOS` da Tarefa 6.

- [ ] **Passo 1: Criar etapa**

Botão por OS. Formulário com nome (já preenchido `VISTORIA`), data, texto livre. Quem criou e quando não são digitados.

- [ ] **Passo 2: Subir foto dentro de uma etapa**

Vale para etapa à mão e para etapa do GEOCALL. Arrastar arquivo ou escolher. Sobe para o bucket `convias-fotos` com `origem='manual'`.

- [ ] **Passo 3: Arrastar para reordenar**

Alça visível na etapa. Soltar grava a ordem inteira daquela OS. Nada de `setPointerCapture` — ele rouba o clique seguinte, e este projeto já pagou por isso no mapa.

- [ ] **Passo 4: Juntar e separar caso à mão**

Na tela do caso, mover uma OS para outro caso ou soltá-la sozinha. É a saída para quando o endereço mentir, e para as duas cobranças diferentes no mesmo lugar.

- [ ] **Passo 5: Rodar o caminho inteiro com o Bryan**

Criar uma vistoria numa OS de verdade, subir duas fotos, arrastar para o topo, recarregar a página e conferir que ficou.

- [ ] **Passo 6: `npm run build` passa, e commit**

```bash
git add src/App.jsx
git commit -m "convias: etapa a mao, subida de foto e ordem arrastavel"
```

---

## Fora deste plano

O relatório em PDF é a fase 2 e tem desenho próprio. Ele precisa do modelo que a prefeitura aceita hoje, e o Bryan vai trazer.
