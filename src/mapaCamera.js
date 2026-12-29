/* ══════════════════════════════════════════════════════════
   A CÂMERA DO MAPA EM CANVAS — a conta                 (29/12/2026)

   (Bryan, 29/12/2026, 13:38, sobre o mapa do Modo TV: "ser possível
   aproximar dos endereços igual é na aba mapa e passar o mouse e saber
   do que se trata, também igual ao mapa".)

   O mapa do Modo TV e do Replay é desenhado num <canvas>
   (`MapaDoDia`, no src/telas/Replay.jsx). Aqui fica a conta que o
   deixa ser aproximado, arrastado e apontado — sem navegador, para
   poder ser testada sozinha:  node scripts/teste_mapa_camera.mjs

   · a CÂMERA é {cx, cy, z}: o centro (em unidades do desenho) e
     quantas vezes está aproximada em relação à "casa" — o quadro
     [x, y, largura, altura] que o mapa mostra quando ninguém mexeu;
   · `maiorTrechoVisivel` e `mioloDoTrecho` vieram do Mapa.jsx sem
     mudar uma linha (a aba Mapa continua usando as mesmas);
   · `nomesDasRuas` escolhe quais nomes cabem na tela. No canvas o
     nome é escrito RETO, no meio do trecho — por isso a curva aceita
     é menor que a da aba Mapa, que escreve ao longo da rua. A regra
     de lá vale aqui: nome que não cabe, que cai em cima de outro ou
     que dobraria uma esquina NÃO é escrito;
   · `pontoPerto` diz em qual ponto o mouse está, e quantos serviços
     dividem aquele mesmo lugar.
   ══════════════════════════════════════════════════════════ */

/* O pedaço mais comprido da rua que está DENTRO do retângulo da tela.
   Recorta trecho a trecho: rua reta e longa tem dois pontos só, os
   dois fora da tela, e ainda assim atravessa a tela inteira. */
export function maiorTrechoVisivel(p,x0,y0,x1,y1){
  let melhor=null,melhorL=0,atual=null,atualL=0;
  const fecha=()=>{if(atual&&atualL>melhorL){melhor=atual;melhorL=atualL;}atual=null;atualL=0;};
  for(let q=0;q+3<p.length;q+=2){
    let ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3];
    const dx=bx-ax,dy=by-ay;let t0=0,t1=1,ok=true;
    for(const [pp,qq] of [[-dx,ax-x0],[dx,x1-ax],[-dy,ay-y0],[dy,y1-ay]]){
      if(pp===0){if(qq<0){ok=false;break;}}
      else{const r=qq/pp;if(pp<0){if(r>t1){ok=false;break;}if(r>t0)t0=r;}else{if(r<t0){ok=false;break;}if(r<t1)t1=r;}}
    }
    if(!ok){fecha();continue;}
    const sx=ax+dx*t0,sy=ay+dy*t0,ex=ax+dx*t1,ey=ay+dy*t1;
    if(!atual||t0>0)   {fecha();atual=[sx,sy];}
    atual.push(ex,ey);atualL+=Math.hypot(ex-sx,ey-sy);
    if(t1<1)fecha();
  }
  fecha();
  return melhor?{p:melhor,L:melhorL}:null;
}

/* Do trecho, só o miolo onde o texto vai ficar — é dele que saem a
   caixa (para um nome não cair em cima de outro) e a curva (texto em
   esquina fechada sai quebrado, e aí é melhor não escrever). */
export function mioloDoTrecho(p,L,larg){
  const de=(L-larg)/2,ate=de+larg;let anda=0,x0=1e9,y0=1e9,x1=-1e9,y1=-1e9,giro=0,ant=null;
  const poe=(x,y)=>{if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;};
  for(let q=0;q+3<p.length;q+=2){
    const ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3],l=Math.hypot(bx-ax,by-ay);
    if(l>0&&anda+l>=de&&anda<=ate){
      const ta=Math.max(0,(de-anda)/l),tb=Math.min(1,(ate-anda)/l);
      poe(ax+(bx-ax)*ta,ay+(by-ay)*ta);poe(ax+(bx-ax)*tb,ay+(by-ay)*tb);
      const ang=Math.atan2(by-ay,bx-ax);
      if(ant!==null){let d=Math.abs(ang-ant);if(d>Math.PI)d=2*Math.PI-d;giro+=d;}
      ant=ang;
    }
    anda+=l;
  }
  return {x0,y0,x1,y1,giro};
}

// O ponto que fica a `dist` do começo do trecho, andando por ele.
export function pontoNoTrecho(p,dist){
  let anda=0;
  for(let q=0;q+3<p.length;q+=2){
    const ax=p[q],ay=p[q+1],bx=p[q+2],by=p[q+3],l=Math.hypot(bx-ax,by-ay);
    if(l>0&&anda+l>=dist){const t=Math.max(0,(dist-anda)/l);return [ax+(bx-ax)*t,ay+(by-ay)*t];}
    anda+=l;
  }
  return [p[p.length-2],p[p.length-1]];
}

/* ── a câmera ─────────────────────────────────────────────── */
// O menor pedaço de mapa que cabe na largura da tela: ~16 unidades, uns 350 m.
export const LARGURA_MINIMA=16;
export const zoomMaximo=casa=>Math.max(1,casa[2]/LARGURA_MINIMA);
export const camDaCasa=casa=>({cx:casa[0]+casa[2]/2,cy:casa[1]+casa[3]/2,z:1});
export const emCasa=(cam,casa)=>!cam||(Math.abs(cam.z-1)<1e-6&&Math.abs(cam.cx-(casa[0]+casa[2]/2))<1e-6&&Math.abs(cam.cy-(casa[1]+casa[3]/2))<1e-6);

/* Do desenho para o canvas: tela = o + desenho × k. `W` e `H` são os
   pixels do canvas. A casa cabe inteira, com 3% de sobra. */
export function escalaDa(cam,casa,W,H){
  const c=cam||camDaCasa(casa), k=Math.min(W/casa[2],H/casa[3])*0.97*c.z;
  return {k,ox:W/2-c.cx*k,oy:H/2-c.cy*k};
}
// O retângulo do desenho que está no canvas agora: [x0, y0, x1, y1].
export function vistaDa(cam,casa,W,H){
  const {k,ox,oy}=escalaDa(cam,casa,W,H);
  return [-ox/k,-oy/k,(W-ox)/k,(H-oy)/k];
}
/* O centro não sai do mapa (`limite` = [x0, y0, x1, y1]): arrastando
   sem parar a tela nunca fica só com o fundo. Na casa (z = 1) o centro
   é o da casa: afastar até o fim é voltar ao mapa inteiro. */
function prender(cam,casa,limite){
  const z=Math.max(1,Math.min(zoomMaximo(casa),cam.z));
  if(z<=1+1e-9) return camDaCasa(casa);
  const l=limite||[casa[0],casa[1],casa[0]+casa[2],casa[1]+casa[3]];
  return {z,cx:Math.max(l[0],Math.min(l[2],cam.cx)),cy:Math.max(l[1],Math.min(l[3],cam.cy))};
}
/* Aproximar (fator > 1) ou afastar em volta do ponto (px, py) do
   canvas: o lugar que está embaixo do mouse continua embaixo dele. */
export function aproximarEm(cam,casa,W,H,px,py,fator,limite){
  const c=cam||camDaCasa(casa), a=escalaDa(c,casa,W,H);
  const z=Math.max(1,Math.min(zoomMaximo(casa),c.z*fator));
  if(z<=1+1e-9) return camDaCasa(casa);
  const ux=(px-a.ox)/a.k, uy=(py-a.oy)/a.k, k=a.k/c.z*z;
  return prender({z,cx:(W/2-(px-ux*k))/k,cy:(H/2-(py-uy*k))/k},casa,limite);
}
// Arrastar (dx, dy) pixels do canvas. Na casa não há o que arrastar.
export function arrastar(cam,casa,W,H,dx,dy,limite){
  const c=cam||camDaCasa(casa); if(c.z<=1+1e-9) return camDaCasa(casa);
  const {k}=escalaDa(c,casa,W,H);
  return prender({z:c.z,cx:c.cx-dx/k,cy:c.cy-dy/k},casa,limite);
}

/* ── em qual ponto o mouse está ───────────────────────────────
   `lista` = pontos {x, y, …} em unidades do desenho; (x, y) = o mouse,
   na mesma unidade; `raio` = até que distância vale. Devolve o mais
   perto e TODOS os que dividem o lugar dele (dois serviços do mesmo
   imóvel têm a mesma coordenada e são uma bolinha só). */
export function pontoPerto(lista,x,y,raio){
  let melhor=null,d2=raio*raio+1e-12;     // empate fica com o primeiro da lista
  for(const p of lista||[]){ const d=(p.x-x)*(p.x-x)+(p.y-y)*(p.y-y); if(d<d2){ d2=d; melhor=p; } }
  if(!melhor) return null;
  return {ponto:melhor,juntos:lista.filter(p=>Math.abs(p.x-melhor.x)<1e-6&&Math.abs(p.y-melhor.y)<1e-6)};
}

/* ── os nomes das ruas que cabem na tela ──────────────────────
   `ruas`  = [{c (classe: 0 a via grande … 3 a viela), nome, p, b}] —
             `p` os pontos e `b` a caixa [x0, y0, x1, y1] da rua;
   `vista` = o retângulo do desenho que está na tela;
   `k`     = pixels por unidade;  `f` = o tamanho da letra em relação
             ao de sempre (numa TV 4K a letra é maior, e o nome precisa
             de mais rua para caber);
   `largura(nome, px)` = quantos pixels o nome ocupa com a letra `px`.
   Devolve [{nome, c, x, y, ang, px}]: onde escrever e em que ângulo. */
export const NOME_APARECE=[2.4,3.6,6.4,10];   // px por unidade a partir de que a classe ganha nome (os da aba Mapa)
export const NOME_LETRA=[13.5,12.5,12,11.5];  // px
export const CURVA_MAXIMA=0.45;               // rad: mais que isso o nome reto sairia fora da rua
export function nomesDasRuas({ruas,vista,k,f=1,largura,max=70}){
  const [x0,y0,x1,y1]=vista, s=k/f, borda=8/k, cand=[];
  if(s<NOME_APARECE[0]) return [];
  for(const L of ruas||[]){
    if(!L.nome||s<NOME_APARECE[L.c]) continue;
    if(L.b&&(L.b[2]<x0||L.b[0]>x1||L.b[3]<y0||L.b[1]>y1)) continue;
    const px=NOME_LETRA[L.c]*f, larg=largura(L.nome,px)/k;
    const t=maiorTrechoVisivel(L.p,x0+borda,y0+borda,x1-borda,y1-borda);
    if(!t||t.L<larg*1.12) continue;               // não cabe: não escreve
    cand.push({L,t,larg,px});
  }
  // primeiro as vias maiores; entre iguais, a que tem mais rua na tela
  cand.sort((a,b)=>a.L.c-b.L.c||b.t.L-a.t.L);
  const postos=[], out=[];
  for(const c of cand){
    if(out.length>=max) break;
    const m=mioloDoTrecho(c.t.p,c.t.L,c.larg);
    if(m.giro>CURVA_MAXIMA) continue;               // a rua dobra: o nome reto sairia de cima dela
    const g=c.px*0.8/k, b={x0:m.x0-g,y0:m.y0-g,x1:m.x1+g,y1:m.y1+g,nome:c.L.nome,cx:(m.x0+m.x1)/2,cy:(m.y0+m.y1)/2};
    if(postos.some(o=>(b.x0<o.x1&&b.x1>o.x0&&b.y0<o.y1&&b.y1>o.y0)||(o.nome===b.nome&&Math.hypot(o.cx-b.cx,o.cy-b.cy)<320/k))) continue;
    postos.push(b);
    const de=(c.t.L-c.larg)/2, A=pontoNoTrecho(c.t.p,de), B=pontoNoTrecho(c.t.p,de+c.larg);
    let ang=Math.atan2(B[1]-A[1],B[0]-A[0]);
    if(Math.cos(ang)<0) ang+=Math.PI;               // o texto é lido da esquerda para a direita
    ang=Math.atan2(Math.sin(ang),Math.cos(ang));
    out.push({nome:c.L.nome,c:c.L.c,x:(A[0]+B[0])/2,y:(A[1]+B[1])/2,ang,px:c.px});
  }
  return out;
}
