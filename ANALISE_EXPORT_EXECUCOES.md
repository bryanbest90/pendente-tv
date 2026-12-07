# O que há nos exports mensais de execuções — e o que fazer com isso

Análise dos 16 arquivos que o Bryan puxou em 07/12/2026, cobrindo
**agosto de 2025 a novembro de 2026** — o contrato inteiro.

Pedido dele: *"agora todos os executados vem com abas na planilha,
incluindo as coordenadas dos serviços baixados, que pode nos ajudar com
nossa base de dados... analise o melhor aproveitamento de tudo isso"*.

Tudo aqui foi medido nos arquivos. Onde há suposição, está dito.

---

## O achado que muda o projeto da reincidência

**O PDE está nos arquivos desde o primeiro dia do contrato.**

O limite que eu tinha anunciado — *"o PDE só existe de setembro de 2026
em diante"* — era da **nossa tabela**, não do dado. E a causa está
escrita no `CLAUDE.md`: o robô antigo de executados gravava chamando
`limpar_execucao()`, que apagava a faixa e regravava com 12 colunas,
**destruindo justamente `pde`, `cod_tss`, `status_os`, `executado` e
`familia`**. Ele foi desativado em 14/10/2026. O que sobrou na tabela
sem PDE é rastro dele, não ausência no GEOCALL.

Ou seja: a ferramenta de reincidência pode nascer com **16 meses** de
história em vez de 4.

Medido nos arquivos, mês a mês — o PDE nunca falta:

| | |
|---|---|
| linhas de execução | **239.135** |
| OS distintas | **142.093** |
| período | 05/08/2025 a 01/12/2026 |
| PDE preenchido | entre **93,8% e 97,4%** por mês, sem um mês fora dessa faixa |

### E a reincidência, medida nos 16 meses

**81.252 pontos distintos**, 138.143 pedidos:

| pedidos no ponto | pontos | |
|---|---|---|
| 1 (nunca voltou) | 49.512 | 60,9% |
| 2 ou mais | **31.740** | 39,1% |
| 3 ou mais | **13.232** | 16,3% |
| 5 ou mais | 2.779 | 3,4% |
| 10 ou mais | **146** | 0,2% |

Compare com o que a gente viu nos 4 meses do banco: lá, 73% dos pontos
tinham pedido uma vez só. Em 16 meses são 61%. A diferença não é
defeito de medição — é tempo: quanto mais longa a janela, mais pontos
voltam. E é o argumento mais forte a favor de carregar o histórico
inteiro, porque **a reincidência de um ponto que volta a cada seis
meses é invisível numa janela de quatro**.

Os **146 pontos com dez ou mais pedidos** são uma lista que cabe numa
tela e que ninguém nunca olhou.

---

## As quatro abas

Cada arquivo mensal traz quatro planilhas. O robô hoje lê **só a
primeira** (`wb.SheetNames[0]`).

### 1. `Execução` — 37 colunas

É a que o robô já usa, e ele já aproveita 20 delas. O que **fica de
fora hoje** e tem valor:

| coluna | para quê |
|---|---|
| `Tempo de Execução` e `Tempo de execução efetivo` | quanto durou o serviço de verdade |
| `Início Pausa` / `Fim Pausa` | tempo parado dentro da execução |
| `Data de Planejamento`, `Data Agendada` | o que foi prometido contra o que aconteceu |
| `Etapa` | qual etapa da OS é aquela linha |
| `Iniciativa`, `Solicitante`, `Notas de Acatamento` | quem pediu e por quê |
| `SF`, `AS` | setor e AS, que a carteira usa e a execução não guarda |
| `Mobile` | se a baixa veio do PDA ou foi interna — hoje a gente deduz pela cor da bolinha na tela do GEOCALL |
| `Status da Operação` | medido como idêntico ao `Status da OS` nas 33 linhas do CONVIAS; aqui dá para conferir em escala |
| `Unidade Executante`, `Código/Descrição Contrato` | separação por contrato |

### 2. `Coordenadas` — a novidade de verdade

Quatro marcos de GPS por OS: **Admitida**, **Chegada ao Local**,
**Início da Execução** e **Fim da Execução**, cada um com data, hora,
X (longitude), Y (latitude) e **tempo de deslocamento em minutos**.

Medido nos 16 meses:

| | |
|---|---|
| linhas | **975.592** |
| OS com coordenada | **128.840** — 90,7% das executadas |
| marcos | Admitida 248.564 · Chegada 244.397 · Início 242.797 · Fim 239.834 |
| dentro da caixa do polo | **96,0%** |
| sem X/Y | 13.037 linhas |

**Os 4% de fora são lixo de GPS e precisam de regra.** O X vai de
−53,06 a −41,50 e o Y de −26,15 a −19,94 — isso é do Paraná ao norte
de Minas. Ponto fora da caixa do polo entra como "sem coordenada", não
como ponto. Pino errado é pior que pino nenhum, e isso já está decidido
no `CLAUDE.md` por causa do mapa.

### 3. `Recursos` — quem fez

`Matrícula`, `Equipe` e `Tempo de execução` por OS. Hoje a `execucao`
guarda a equipe como **um texto só**. Com a matrícula dá para seguir a
pessoa quando ela troca de equipe, e para saber quantas pessoas
estavam na OS.

### 4. `Hidrômetros` — rastreio de material

Série instalada e removida, leitura e lacre, por OS. É auditoria de
material: hidrômetro que sai numa OS e aparece instalado noutra,
leitura que não fecha, lacre trocado.

---

## O que cada aba destrava

### Reincidência (o que foi pedido)

Com PDE de 16 meses, a pergunta "quantas vezes este ponto pediu
serviço" passa a ter resposta de contrato inteiro — e o padrão que
interessa (ponto que **volta**, em dias diferentes, com equipes
diferentes) fica visível, em vez de confundido com lote feito num dia
só.

### O Mapa de Ocorrências ganha coordenada medida

Hoje o pino sai de casar o nome da rua com uma biblioteca de pontos e
desempatar pelo setor — e isso deixa serviços sem pino, com o número da
casa aproximado. A aba de Coordenadas diz **onde a equipe esteve**.

Dois usos, e o segundo é o que mais rende:

1. **Histórico**: toda OS executada passa a ter ponto exato.
2. **Aprender o número da casa**: cada execução vira um par
   (endereço, coordenada medida). Alimentando a biblioteca com isso, o
   pino melhora **também para a OS aberta**, que ainda não tem
   coordenada própria — porque o endereço dela passa a ter um ponto
   medido de quando alguém já foi ali.

### Produtividade e itinerário, com tempo real

Admitida → Chegada → Início → Fim, mais o tempo de deslocamento, dão:

- quanto a equipe leva **entre** serviços (hoje o itinerário ordena por
  proximidade em linha reta, sem saber o tempo real);
- quanto ela leva **dentro** do serviço;
- quanto fica parada (pausa).

Hoje a aba Produção conta quantidade. Isso acrescenta duração, que é a
outra metade da pergunta.

### "Passar o serviço para frente", com nome

A análise que o Bryan pediu — equipe que encosta, registra alguma coisa
e deixa o trabalho pesado para outra — fica mais firme com a matrícula:
deixa de ser sobre a viatura e passa a ser sobre quem estava nela.

---

## O que isso pede do banco e do robô

### Tabelas

A `execucao` continua sendo a dos serviços. As outras três abas pedem
tabelas próprias, todas com `numero_os` como ligação:

- `execucao_coordenada` — OS, tipo do marco, data/hora, x, y, minutos
- `execucao_recurso` — OS, matrícula, equipe, tempo
- `execucao_hidrometro` — OS, série instalada/removida, leituras, lacres

E a `execucao` ganha as colunas da lista de cima que hoje se perdem.

### Robô

O `robo-execucoes` lê `wb.SheetNames[0]`. Passa a ler as quatro abas e
a gravar nas quatro tabelas, no mesmo upsert que já faz. **Sem isso o
histórico que a gente carregar agora congela hoje**, e daqui a um mês
está velho de novo.

### Carga do histórico

É uma vez só, e é grande. Precisa de três cuidados:

1. **Upsert pela chave que já existe** (`numero_os`, `tss`, `dia`), não
   INSERT: setembro/2026 em diante já está na tabela, carregado pelo
   robô. Linha repetida tem de atualizar, não duplicar.
2. **Conferência antes e depois**: as linhas que já existem têm de bater
   com as do arquivo. Divergência é notícia, não detalhe.
3. **O `limpar_execucao()` continua travado** (`sql/desativar_robo_antigo.sql`),
   e é para continuar — a carga não passa por ele.

### Espaço

O banco está em 251 MB. A carga acrescenta, por alto:

| tabela | linhas | tamanho estimado |
|---|---|---|
| `execucao` (completar o histórico) | ~239 mil | ~60 MB |
| `execucao_coordenada` | ~976 mil | **~100 MB com índice** |
| `execucao_recurso` | ~340 mil | ~25 MB |
| `execucao_hidrometro` | ~66 mil | ~6 MB |

As coordenadas são o item caro. Guardar só o marco "Chegada ao Local"
reduz a um quarto — mas joga fora a duração do serviço, que é metade
do valor. Como o plano é pago, a recomendação é **guardar os quatro** e
acompanhar o tamanho. Se um dia apertar, o que se arquiva é coordenada
antiga, que já virou número.

---

## A ordem que eu sugiro

1. **Carregar a aba `Execução` dos 16 meses**, com upsert e conferência.
   É o que destrava a reincidência com história de contrato — e, de
   quebra, repara o rastro que o robô antigo deixou (as linhas sem PDE,
   sem `cod_tss`, sem `status_os`).
2. **Ensinar o robô a ler as quatro abas**, antes de carregar o resto.
   Carregar histórico num robô que não grava aquilo é encher um balde
   furado: daqui a um mês o dado novo não tem coordenada nenhuma.
3. **Carregar as coordenadas**, com a regra da caixa do polo.
4. **A tela da reincidência**, que agora tem 16 meses por baixo.
5. **Recursos e hidrômetros**: carregar e deixar quietos até termos
   pergunta para eles. Dado guardado não estraga; tela sem pergunta,
   sim.

## O que eu ainda não medi

- **Quantos dos 2+ pedidos são lote do mesmo dia** e quantos são volta
  de verdade. Nos 4 meses do banco isso separava o primeiro colocado
  (16 pedidos num dia só, uma equipe) de um caso real (10 pedidos em
  três meses, 15 equipes). Em 16 meses ainda não refiz a conta — é a
  primeira coisa a medir quando a carga entrar.
- **Se as linhas que já estão na `execucao` batem com as dos
  arquivos** no período em que as duas existem. É a conferência que
  decide se a carga é segura, e ela só dá para fazer contra o banco.
