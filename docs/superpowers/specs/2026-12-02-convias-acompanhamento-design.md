# CONVIAS — acompanhamento das OS cobradas pela prefeitura

*Desenho acordado entre o Bryan e o Claude em 02/12/2026, depois de uma
revisão por um segundo leitor.*

## O que é, e por que agora

CONVIAS é a demanda que vem da prefeitura de São Paulo sobre o pavimento.
O caminho dela, nas palavras do Bryan:

> "Tínhamos um serviço comum para fazer, fizemos, porém depois de um tempo
> alguém da prefeitura passou por acaso no local ou foi lá para verificar o
> serviço, qualquer que seja o motivo, ele reprovou e a demanda veio através
> do CONVIAS."

A partir daí a empresa manda um motoboy fotografar o local para demarcar o
que precisa ser feito, pede a OS, executa e **responde a prefeitura com um
relatório montado à mão**. É esse relatório manual que o projeto existe para
acabar.

Hoje a tag `CONVIAS` já existe no Pendente-TV e marca **52 OS** (a primeira em
17/09/2026, a mais nova em 02/12/2026), quase todas de pavimento: REPOSIÇÃO
(36), PI/PV/TL (13), OUTROS SERVIÇOS DE REPOSIÇÃO (2), REDE DE ÁGUA (1). Quem
marca é o Bryan. A tag é só uma etiqueta: não existe tela nenhuma que mostre o
que aconteceu com essas OS.

## O que a tela precisa dar

Para uma OS marcada, a história inteira: **toda etapa**, com data, equipe e
resultado, e **as fotos de cada uma**. Mais as fotos de vistoria, que o GEOCALL
não tem, entrando como se fossem uma etapa dele. E, no fim, o relatório em PDF
saindo com um clique, escolhendo quais fotos entram.

### Goals

1. Ver, num lugar só, tudo que aconteceu com cada OS marcada com CONVIAS,
   incluindo as etapas que o resto do site de propósito não conta.
2. Ter as fotos do GEOCALL ao lado de cada etapa, coletadas pelo robô.
3. Poder acrescentar etapas que o GEOCALL não tem (a vistoria do motoboy) e
   subir fotos dentro de qualquer etapa.
4. Juntar, no mesmo acompanhamento, as OS marcadas que são do mesmo endereço.
5. **Fase 2:** gerar o relatório em PDF escolhendo as fotos.

### Non-goals

- **Julgar se a reposição atende à lei de pavimentação.** Isso continua sendo
  trabalho humano, e é feito na aba Análise. Palavras do Bryan: "por enquanto
  não vamos nos preocupar com o que eles cobram, isso AINDA será um trabalho
  humano". O sistema organiza e mostra; não decide.
- Trazer a OS que não está marcada, mesmo no mesmo endereço (ver Decisões).
- **Marcar OS pelo número dentro da aba nova.** Hoje só dá para marcar OS que
  está na carteira, e a cobrança costuma chegar depois que o serviço acabou —
  o revisor apontou isso e o Bryan decidiu deixar para depois: "talvez, mas
  por enquanto vamos deixar sem isso".
- **Guardar o número de protocolo e o prazo da cobrança.** Existem, e o Bryan
  disse que não são o ponto agora. Consequência conhecida: duas cobranças
  diferentes no mesmo endereço, em meses diferentes, caem no mesmo
  acompanhamento. A saída, quando incomodar, é o botão de separar à mão (ver
  Decisões) — e o desenho não pode fechar a porta para um registro de cobrança
  depois.
- Mexer em qualquer número das outras abas.

### Anti-goals — o que faria isto falhar mesmo funcionando

- **Mostrar a história pela metade.** Um relatório que vai para a prefeitura e
  omite uma passagem da equipe é pior que relatório nenhum: é o tipo de buraco
  que aparece justamente quando alguém de lá confere.
- **Juntar o buraco errado.** Grupo formado por semelhança de endereço some com
  a história de um lugar dentro da de outro, e ninguém percebe.
- **Perder foto em silêncio.** Foto que o GEOCALL tinha e o robô não baixou tem
  de virar número na tela, nunca só um `✗` no log — regra que já custou uma
  foto em 29/11/2026.

## Restrições

- **Só o Bryan vê, por enquanto**, e a trava fica **no banco**, não na tela.
  Esconder a aba não protege nada: a chave do navegador alcança as tabelas
  direto. É a mesma razão da aba IDG (`perfis.pode_idg` + `v_idg_seguro`).
  Isso vale **também para as fotos**: quem tem acesso à aba Análise não pode
  alcançar as fotos de CONVIAS (resposta do Bryan ao revisor: "não, por
  enquanto só eu").
- **27 das 52 OS marcadas já saíram da carteira.** Qualquer desenho que dependa
  de clicar na OS na aba Pendente alcança só metade — e justamente a metade
  errada, porque o CONVIAS se responde quando o serviço acabou.
- As fotos do GEOCALL só existem depois que o robô for lá buscar: a coleta de
  hoje é por dia + equipes, e uma OS de setembro só tem foto se aquele dia caiu
  num pedido.
- O endereço da base é texto, e texto mente: há `RUA OLIVIA GUEDES PENTEADO 0`
  na `os_entrada`, e complementos que variam de uma linha para outra.
- **A tabela `execucao` começa em 01/09/2026.** Agosto está vazio (medido:
  0 linhas). Custa pouco aqui — só 4 das 52 OS começam antes de setembro, e 3
  delas têm baixa gravada —, mas a tela precisa dizer isso quando a OS for mais
  velha, em vez de deixar parecer que a equipe não foi.

## Approaches

### Onde o acompanhamento mora

| | |
|---|---|
| **Aba CONVIAS própria** ✅ escolhida | Lista de endereços; cada um abre o acompanhamento. Quem cuida tem um lugar só, vê o que está em aberto e gera o relatório de lá. Custa mais um botão no topo. |
| Dentro da aba Etiquetas | Não cria aba. Mas a Etiquetas responde "o que fechou no período" — é relatório, não lugar de trabalhar caso a caso; viraria duas telas dentro de uma. |
| Ao clicar na OS marcada, na Pendente | **Descartada pelos dados:** alcançaria 25 das 52. |

Escolha do Bryan, em 02/12/2026: aba própria, visível só para ele por enquanto.

### Como as OS se juntam

| | |
|---|---|
| **Automático pelo endereço, com ajuste à mão** ✅ | Igualdade exata do endereço normalizado (só letras e dígitos, número incluído), com o PDE confirmando quando existir, e botão para juntar ou separar quando o texto mentir. Nos dados de hoje acerta os 7 grupos, e o PDE concorda nos 3 em que dá para checar. |
| Só à mão | Nunca erra e cobra trabalho em toda OS nova. |
| Por semelhança de nome | **Descartada por regra do projeto:** "casamento por semelhança de nome está descartado" — já custou caro no mapa. Grupo errado é pior que grupo nenhum. |

Chamada do Claude, não contestada pelo Bryan.

### Quais OS entram no grupo

**Só as marcadas.** Medido: no mesmo endereço existem OS não marcadas (Rua
Manoel de Lima 503 tem 5 OS e 2 marcadas; Coronel João Cabanas 123 tem 4 e 3).
A alternativa — trazer todas — foi oferecida e recusada pelo Bryan:

> "A demanda veio através do CONVIAS, então para nós importa somente a partir
> dessa marcação."

### De onde vêm as fotos

**O robô e a fila que a Análise já usa**, com o pedido passando a aceitar "esta
OS" no lugar de "este dia e estas equipes". Um caminho paralelo seria a mesma
regra em dois lugares, e regra copiada é regra que diverge. Chamada do Claude.

A adaptação é pequena e isso foi verificado no código: `robo-fotos/index.js`
tem **uma única função** que transforma o pedido numa lista de OS —
`listaDeOS(dia, equipes)`, que lê a `v_producao_detalhe`. Todo o resto
(`coletarUmaOS`, o menu da linha, o Resumo OS, o download, o álbum do Google
Fotos, a gravação) já trabalha OS por OS.

**O que NÃO é reaproveitado é o destino.** As fotos de CONVIAS vão para tabela
e bucket próprios, porque a leitura da `analise_foto` é liberada por
`tem_analise()` e a restrição aqui é mais apertada. O robô é o mesmo; o lugar
onde ele grava passa a ser escolhido pelo tipo do pedido. Essa parte é um
parâmetro, não uma cópia.

## As decisões de desenho

### Um caso está em aberto enquanto houver etapa por terminar — e ele reabre sozinho

Pergunta do revisor: o que fecha um caso, se o grupo é derivado e view não
guarda situação? Resposta do Bryan:

> "Quando todas as etapas são finalizadas, podendo posteriormente voltar
> dependendo da avaliação da prefeitura."

Isso dispensa guardar estado. O caso está **em aberto** enquanto alguma OS
marcada daquele endereço tiver serviço sem baixa que encerre. Quando a
prefeitura reprova de novo, nasce uma OS nova, ela é marcada, entra no grupo
pelo endereço — e o caso **reabre por conta própria**. Nenhum botão de
encerrar, nenhum estado para alguém esquecer de atualizar.

### O caso é o endereço; a vistoria é da OS

O acompanhamento agrupa por endereço, mas **a etapa criada à mão pendura numa
OS**, não no grupo. O Claude propôs pendurar no endereço (a vistoria acontece
antes de a OS existir); o Bryan recusou:

> "Vamos pendurar em uma OS, mesmo que a vistoria venha antes, pode ser que
> antes da prefeitura reclamar já tenhamos feito algo no local."

### A ordem das etapas é arrastável

A vistoria nem sempre é o começo da história. A ordem padrão é cronológica, e
quem usa pode arrastar. Pedido do Bryan.

### Entram as etapas que o resto do site não conta

`FJL` (fim do dia), `901200` (continua, serviço não concluído) e `902900`
(imóvel fechado, reprogramar) **não encerram a OS**, e por isso o resto do
Pendente-TV os exclui de toda contagem. **Aqui eles entram**, porque são
exatamente o que prova que a equipe esteve no local. Na OS 2638681294 são três
passagens (26/09, 28/09, 30/09) antes do serviço sair.

Isto é uma exceção consciente a uma regra do projeto, e precisa estar escrita
no código onde alguém a leia antes de "corrigir".

### A OS aparece inteira, com todos os seus serviços

Segunda exceção consciente, esta à regra do par `(numero_os, tss)`. A marcação
é por par — 52 notas, 52 pares, 52 OS distintas —, mas **17 das 52 OS têm mais
de um serviço**, e a marcada é muitas vezes o `NIVELAR POÇO DE INSPEÇÃO/VISITA`
enquanto a OS também carrega o `REPOR ASFALTO`. Mostrar só o serviço marcado
esconderia justamente a reposição do pavimento, que é o que a prefeitura
cobra. Chamada do Claude, a partir da medição.

### Uma etapa criada à mão guarda

Nome (vem `VISTORIA` preenchido, editável), data, texto livre e as fotos. Quem
criou e quando ficam gravados sozinhos — é o que faz a etapa valer como prova.
Proposta do Claude, aceita pelo Bryan.

### A foto entra dentro da etapa escolhida

Vale para etapa criada à mão e para etapa do GEOCALL: serve tanto para a
vistoria do motoboy quanto para uma foto que o robô não conseguiu baixar. As
fotos chegam hoje por WhatsApp e serão subidas pelo site, do computador.

### Uma linha por dia e serviço, e a tela diz isso

A `execucao` tem chave `(numero_os, tss, dia)`: duas passagens da mesma equipe
no mesmo dia e serviço viram uma linha só. O revisor apontou; medido, **não
acontece em nenhuma das 52 hoje** (61 linhas, 61 chaves). Mexer nessa chave
afetaria o IDG, a Produção e a `v_producao_detalhe`, e está fora do tamanho
deste projeto. Fica como está, e a tela escreve que a contagem é por dia.
Chamada do Claude.

### O endereço sai da `os_entrada`

Três fontes possíveis: `os_nota.endereco` (congelado quando a nota foi
escrita), `os_entrada.endereco` e `execucao.logradouro`. Medido nas 52: as duas
primeiras estão preenchidas em 52 de 52 e concordam em 51. Fica a
`os_entrada`, que é a viva. Chamada do Claude.

## O modelo de dados proposto

Proposta do Claude; o builder pode mudar a forma desde que mantenha o
comportamento acima.

- **O grupo é derivado, não guardado.** Uma view junta as OS com a tag pelo
  endereço normalizado da `os_entrada`. Grupo guardado em tabela precisa ser
  atualizado a cada OS nova; derivado se atualiza sozinho — e é o que faz o
  caso reabrir sozinho quando a prefeitura reprova.
- **Os ajustes à mão são a exceção guardada.** Uma tabela pequena registra só
  as OS movidas de grupo. Vazia, o comportamento é 100% automático.
- **`convias_etapa`** — as etapas criadas à mão: OS, nome, data, texto, quem
  criou, quando.
- **A ordem** é uma lista guardada por OS, e só existe quando alguém arrastou.
  Sem ela, a ordem é a cronológica.
- **`convias_foto` e um bucket próprio**, com política ligada à permissão de
  CONVIAS. Serve tanto para o que o robô baixa quanto para o que é subido à
  mão, e guarda a qual etapa a foto pertence.
- **`analise_pedido` ganha o tipo do pedido e o número da OS**, e a aba Análise
  passa a listar só os pedidos do tipo antigo — senão um pedido de CONVIAS
  apareceria lá como pedido eternamente não julgado.
- **A permissão** segue o padrão do projeto: coluna em `perfis`, função
  `SECURITY DEFINER`, RLS nas tabelas novas, `REVOKE` do `anon` **depois** de
  qualquer `GRANT` — o Supabase dá acesso ao `anon` por padrão.

## O que fica para o builder

- A forma exata de identificar uma etapa do GEOCALL para guardar a ordem e
  pendurar foto nela (a `execucao` não tem id estável próprio).
- O desenho da lista de endereços da aba e da tela do acompanhamento, seguindo
  o visual que já existe no site.
- Como o botão de coletar fotos se comporta quando já existe pedido na fila
  para aquela OS.
- Se o número de fotos que o robô não conseguiu baixar fica por pedido (como
  hoje) ou passa a ser por etapa. Por pedido já atende o anti-goal; por etapa é
  mudança no robô e no banco compartilhados com a Análise.

## Fora deste documento

O relatório em PDF é a **fase 2**, e tem desenho próprio: o padrão do documento
que a prefeitura aceita ainda não foi levantado. O Bryan tem o modelo que eles
usam hoje à mão, e ele precisa entrar na conversa antes de qualquer código de
PDF.
