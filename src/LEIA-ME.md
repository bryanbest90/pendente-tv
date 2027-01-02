# O mapa do `src/` — onde está cada coisa

Até 27/12/2026 o site era um arquivo só, o `App.jsx`, com 16 mil linhas. Foi dividido **sem mudar o que o site faz**: as mesmas peças, com os mesmos textos, em arquivos separados. Este mapa diz onde procurar.

## As três camadas

```
App.jsx      a moldura: quem entrou, a carteira, o menu, a troca de abas
   ↓ usa
telas/       uma aba (ou uma janela grande) por arquivo
   ↓ usa
nucleo.jsx   o que mais de uma tela usa
```

A seta só desce: **o núcleo não usa nenhuma tela, e nenhuma tela usa o App**. É isso que impede os arquivos de dependerem em círculo. Algumas telas usam outra tela pronta (a Pendente usa a janela de OS, que usa a de notas; a Produção usa o gráfico da Pendente; o Admin usa o quadro dos robôs) — sempre para baixo, nunca de volta.

## O que o navegador baixa primeiro, e o que vem depois

Desde 02/01/2027 o site não é mais um arquivo só. A primeira tela leva o `App.jsx`, o `nucleo.jsx` e as telas `Login`, `Pendente`, `OSModal`, `Notas`, `Robos` e `Vistoria`. **As outras abas são pedaços separados**, ligados no `App.jsx` pela função `aba()` e buscados sozinhos quando a página fica parada. Aba nova entra por ali (e na lista `PECA_DA_ABA`), não por `import` no topo do `App.jsx`.

## Para achar uma peça pelo nome

```
grep -rn "function NomeDaPeca\|const NomeDaPeca" src/
```

## Onde pôr uma peça nova

- Só uma tela usa → no arquivo da tela.
- Duas ou mais telas usam → no `nucleo.jsx` (e `export` na frente).
- É conta ou regra que roda sem tela (dá para testar com `node`) → arquivo próprio em `src/`, como o `projecao.js`.

## Os arquivos

| arquivo | linhas | o que é |
|---|---|---|
| `App.jsx` | 1730 | A moldura do site: a sessão, ler/conferir/importar a carteira, as regionais, o cabeçalho, o menu, a troca de abas. |
| `nucleo.jsx` | 1481 | O que mais de uma tela usa: cores e letras, regras de família e serviço, leituras do banco comuns, notas e etiquetas, pecinhas pequenas. |
| `telas/Pendente.jsx` | 1865 | As peças da aba Pendente: o painel, a lateral, a linha de cada família, o gráfico do histórico, a projeção, o alerta de gás e os modais dela. |
| `telas/Itinerario.jsx` | 1655 | A aba Itinerário e as janelas dela: equipes, canteiros, "Logins e serviços", Sugerir. |
| `telas/Analise.jsx` | 1370 | A aba Análise: pedir e julgar as fotos das valas, o relatório do pedido. |
| `telas/Producao.jsx` | 1303 | A aba Produção e o relatório do período. |
| `telas/Convias.jsx` | 1091 | A aba CONVIAS: casos, linha do tempo, fotos, relatório. |
| `telas/Carteira.jsx` | 1019 | A aba Carteira (Na Rua 8h30 e agora). |
| `telas/Mapa.jsx` | 693 | A aba Mapa de ocorrências (setores, pinos, ruas). |
| `telas/OSModal.jsx` | 812 | A janela que lista os serviços de uma família, de uma busca ou do cartão "Fora do prazo" (aí com a família e a equipe de hoje), com a busca nos executados. |
| `telas/Cadastro.jsx` | 595 | A aba Cadastro de ligações. |
| `telas/Idg.jsx` | 529 | A aba IDG. |
| `telas/Etiquetas.jsx` | 504 | A aba Etiquetas. |
| `telas/Vistoria.jsx` | 481 | A vistoria de vazamento: a janelinha do aviso, a tela do vistoriador, os cartões, o sino. |
| `telas/Reincidencias.jsx` | 332 | A aba Reincidências (as ruas). |
| `telas/Notas.jsx` | 268 | As janelas de observação (nota) e a lista de notas. |
| `telas/Admin.jsx` | 266 | A aba Admin: contas, caixinhas, convites. |
| `telas/Login.jsx` | 259 | A tela de entrar e de criar conta. |
| `telas/Robos.jsx` | 68 | O aviso de robô parado: a faixa de cima e o quadro do Admin. |
| `telas/Replay.jsx` | 300 | O Replay do dia (janela da Produção) e as peças de mapa em canvas que a TV também usa. Só importa do núcleo. |
| `telas/Tv.jsx` | 330 | O Modo TV: o painel da parede (carteira, vencem hoje, o mapa de agora girando por frente — clicável nos quadrinhos, com zoom e dica do ponto —, hoje na rua, ontem). Usa peças do Replay (o desenho do mapa) e do Mapa "para baixo"; o replay em si não aparece aqui, nem o IDG. |

## As contas e regras (rodam sem tela)

| arquivo | linhas | o que é |
|---|---|---|
| `supabase.js` | 39 | O endereço e a chave do banco, e o cabeçalho que leva o token de quem entrou. |
| `paginas.js` | 100 | Ler uma tabela inteira com as páginas ao mesmo tempo (o `lerTabela` do núcleo; só para tabela ou view leve) e mandar vários lotes de uma pergunta juntos (`emLotes`). |
| `conta.js` | 152 | Criar conta, confirmar o e-mail, entrar (as chamadas e as frases de erro). |
| `robos.js` | 62 | Ler a situação dos robôs e escrever a frase do aviso. |
| `vistoria.js` | 304 | As regras da vistoria (estados, prazo, nota, fotos, notificação). |
| `convias.js` | 700 | As leituras e gravações da aba CONVIAS. |
| `prazo.js` | 40 | Ler o "Tempo Residual" (dias, horas, minutos). |
| `projecao.js` | 115 | A conta da projeção de vencidos. |
| `alertaPrazo.js` | 138 | O alerta do dia (o que vence hoje e não saiu com equipe) e a regra de "com qual equipe está" um serviço, usada também pela lista dos fora do prazo. |
| `idgPrevisao.js` | 110 | A previsão do fechamento do IDG (cenários por frente, falta para a meta). |
| `fechamentoDia.js` | 190 | O cartão "Fechamento do dia": junta o que a Produção já lê e desenha a imagem (SVG). |
| `dossieRua.js` | 170 | O dossiê da rua (Reincidências): a folha A4 com a régua da rua, para levar à Sabesp. |
| `raioX.js` | 150 | O raio-x da OS: junta entrada, vistoria, plano do dia, baixas e notas numa linha do tempo. |
| `replayDia.js` | 190 | A conta do replay: o que é cada baixa, de onde sai o ponto (imóvel ou rua), e o que já tinha acontecido até um minuto. |
| `tvPainel.js` | 120 | A conta do Modo TV: os números de capa, "hoje na rua" (plano da manhã × carteira), a carteira partida por frente a frente da vez, e a frente quando alguém clica ou mexe o mouse. |
| `mapaCamera.js` | 150 | A câmera do mapa em canvas (o do Modo TV): aproximar em volta do mouse, arrastar, em qual ponto o mouse está, e quais nomes de rua cabem na tela. As duas peças de recorte de rua vieram do Mapa.jsx, que as importa daqui. |
| `versao.js` | 55 | A conta do aviso de versão nova: ler o `/versao.json`, saber qual é mais nova e decidir entre avisar (tela comum) e recarregar sozinha (TV). |
| `AvisoVersao.jsx` | 95 | A faixa "saiu uma versão nova do site" e a contagem da TV. Fica ao lado do App, no `main.jsx`, para valer em toda tela. O número da versão é gravado na montagem pelo `vite.config.js`. |
| `reincidencias.js` | 369 | A conta das ruas que mais pedem vazamento. |
| `itinerarioDistribuir.js` | 316 | A divisão dos serviços entre os logins (Sugerir). |
| `itinerarioRede.js` | 100 | A distância pela rua (malha do OpenStreetMap). |
| `relatorioAnalise.js` | 448 | O PDF e a planilha do pedido julgado. |
| `relatorioCarteira.js` | 156 | A planilha da carteira (com a equipe de hoje, quando a lista a tem). |
| `relatorioEntradas.js` | 165 | A planilha de entradas. |
| `relatorioProducao.js` | 592 | As planilhas da Produção. |
| `planilhaEstilo.js` | 73 | O estilo comum das planilhas. |
| `main.jsx` | 9 | A primeira linha do site: põe o App na página. |

`data/` guarda os desenhos e malhas (setores do mapa, ruas, vizinhança dos setores).

## Antes de publicar

```
npm test
```

Compila o site e roda todos os testes (as contas e as telas num navegador de teste). No fim diz **PODE PUBLICAR** ou **NÃO PUBLICAR**, com a lista do que falhou. `npm test -- contas` roda só as contas (segundos); `npm test -- vistoria` só os testes com esse nome.
