// Dados de mentira com o TAMANHO de verdade: ~950 serviços, ~125 dias de histórico.
const p2=n=>String(n).padStart(2,'0');
const br=d=>p2(d.getDate())+'/'+p2(d.getMonth()+1)+'/'+d.getFullYear()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
const iso=d=>d.toISOString().slice(0,10);
let seed=12345; const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
const FAMS=[
 ["VAZAMENTO DE ÁGUA",["VAZAMENTO DE AGUA NO PASSEIO","VAZAMENTO DE AGUA LEITO PAVIMENTADO","VAZAMENTO DE AGUA COM INFILTRAÇÃO","TROCAR RAMAL DE AGUA","HIDRANTE VAZANDO"],160],
 ["REPOSIÇÃO",["REPOR ASFALTO","REPOR PASSEIO CIMENTADO","REPOR PASSEIO ESPECIAL","REPOR GUIA","REPOR SARJETA","FRESAR/RECAPEAR","REPOR CONCRETO"],210],
 ["DESOBSTRUÇÃO",["DESOBSTRUIR REDE DE ESGOTO","DESOBSTRUIR RAMAL DE ESGOTO","DESOBSTRUIR RETORNO PARA IMOVEL"],90],
 ["CAVALETE",["CAVALETE VAZANDO","READEQUAR CAVALETE","TROCAR REGISTRO DE CAVALETE","CAVALETE QUEBRADO"],130],
 ["HIDRÔMETRO",["TROCAR HIDROMETRO PREVENTIVA","HIDROMETRO VAZANDO","TROCAR HIDROMETRO CORRETIVA"],110],
 ["LIGAÇÃO DE ÁGUA",["LIGAÇÃO DE ÁGUA S/V","LIGAÇÃO DE ÁGUA DIMENSIONADA S/V","SUBSTITUIR LIGAÇÃO DE AGUA"],70],
 ["LIGAÇÃO DE ESGOTO",["LIGAÇÃO DE ESGOTO S/V","LIGAÇÃO DE ESGOTO AVULSA"],50],
 ["CONSERTO DE ESGOTO",["CONSERTAR RAMAL DE ESGOTO","CONSERTAR REDE DE ESGOTO","TROCAR TAMPAO"],60],
 ["REDE DE ÁGUA",["VALVULA DE REDE","CONSERTAR REDE DE AGUA"],40],
 ["OUTROS SERVIÇOS",["SINALIZAÇÃO VIÁRIA","NIVELAR POÇO DE VISITA"],30],
];
const RUAS=["RUA GIUSEPPE TARTINI","AVENIDA SENADOR TEOTONIO VILELA","RUA MANGA NATAL","ESTRADA DO ALVARENGA","RUA PAULO GUILGUER REIMBERG","RUA TRES","RUA SAO PAULO","AVENIDA DONA BELMIRA MARIN","RUA ALZIRO PINHEIRO MAGALHAES","RUA JEQUIRITUBA"];
function carteira(){
  const rows=[]; let os=2652000000;
  for(const [fam,tsss,n] of FAMS) for(let i=0;i<n;i++){
    const tss=tsss[Math.floor(rnd()*tsss.length)];
    const comp=new Date(Date.now()-Math.floor(rnd()*12*1440)*60000);
    const fora=rnd()<0.12; const atc=[923,923,929,929,299][Math.floor(rnd()*5)];
    rows.push({ "Número OS":String(os++),"TSS":tss,"Família":fam,"PDE":"04"+String(Math.floor(rnd()*1e8)).padStart(8,'0'),"ATC":String(atc),"SF":String(170+Math.floor(rnd()*90)),"ATO":atc===299?"24":"32","AS":"1",
      "Endereço":RUAS[Math.floor(rnd()*RUAS.length)],"Número":String(Math.floor(rnd()*2000)),"Complemento":"","Bairro":"JD S BERNARDO","Município":atc===299?"EMBU-GUACU":"SAO PAULO","CEP":"04845-000",
      "Data de Competência":br(comp),"Data Inserção":br(comp),"Tempo Residual":(fora?"-":"")+Math.floor(rnd()*5)+"d,"+Math.floor(rnd()*23)+"h,"+Math.floor(rnd()*59)+"m",
      "Status da OS":["Liberada","Despachada","Planejada","OS Admitida"][Math.floor(rnd()*4)],"Status da Operação":"x","Causa Resultado":"","Data Fim Execução":"","Formulário de Baixa":"",
      "Nome Solicitante":"FULANO DE TAL","Telefone Solicitante":"11999999999","Fornecimento":"123456","Prazo":"7","Unidade":"OSM","Tipo":"X","Iniciativa":"CLIENTE","Observação":"texto de observação da OS ".repeat(3),
      "Prioridade":"N","Hidrômetro":"Y12X345678","Latitude":"-23.7","Longitude":"-46.7","Contrato":"CONSORCIO GLOBAL INTERLAGOS","Equipe":"","Data Prazo":br(comp),"Origem":"195","Descrição TSS":tss });
  }
  return rows;
}
function historico(dias=125){
  const out=[]; const unis=["Interlagos","Grajaú","Embu-Guaçu","Geral"];
  for(let d=dias;d>=1;d--){ const dia=iso(new Date(Date.now()-d*864e5));
    for(const u of unis) for(const [fam] of FAMS){ const t=20+Math.floor(rnd()*60), f=Math.floor(t*rnd()*0.3);
      out.push({dia,unidade:u,familia:fam,no_prazo:t-f,fora_prazo:f,total:t}); } }
  return out;
}
function entradaSerie(dias=125){
  const out=[]; const unis=["Interlagos","Grajaú","Embu-Guaçu"];
  for(let d=dias;d>=0;d--){ const dia=iso(new Date(Date.now()-d*864e5));
    for(const u of unis) for(const [fam] of FAMS) out.push({dia,unidade:u,familia:fam,entradas:Math.floor(rnd()*20),aproximadas:0}); }
  return out;
}
function notas(rows,n=320){
  const out=[]; for(let i=0;i<n;i++){ const r=rows[Math.floor(rnd()*rows.length)];
    out.push({numero_os:r["Número OS"],tss:r["TSS"],nota:"observação de teste "+i,tags:i%9===0?["CONVIAS"]:i%7===0?["AGENDADO"]:[],atualizado_em:new Date(Date.now()-i*6e5).toISOString(),atualizado_por:"x",autor:"Bryan"}); }
  return out;
}
module.exports={carteira,historico,entradaSerie,notas,FAMS,br,iso};
