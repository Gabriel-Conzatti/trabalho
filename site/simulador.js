// Replica em JavaScript a lógica de desenho e alarme do src/main.cpp
// para mostrar como a tela de 320x240 se comporta.
(() => {
  const canvas = document.getElementById('simCanvas');
  const ctx = canvas.getContext('2d');
  const ESCALA = canvas.width / 320;

  // Paleta RGB565 do firmware convertida para CSS
  const FUNDO = '#000000', CARTAO = '#191c19', TOPO = '#00319c', ROTULO = '#adaaad';
  const VERDE = '#00ff42', LIMA = '#94ff00', AMARELO = '#ffff00', LARANJA = '#ff8e00', VERMELHO = '#ff1410';
  const APAGADO = '#292829', BRANCO = '#ffffff', PRETO = '#000000';

  const CO2_X = 4, TVOC_X = 162, CARD_Y = 34, CARD_W = 154, CARD_H = 100;
  const AQI_Y = 138, AQI_H = 44, SOM_Y = 186, SOM_H = 50;
  const SEG_N = 20, SEG_X = 12, SEG_PASSO = 15, SEG_W = 13, SEG_Y = 210, SEG_H = 18;
  const SEG_AMARELO = Math.floor(SEG_N * 6 / 10), SEG_VERMELHO = Math.floor(SEG_N * 85 / 100);
  const LIMITE_SOM = 400, PP_MAX = 2600, SUAVIZACAO = 0.1;
  const ALTO_PARA_BIPAR_MS = 5000, PIR_AQUECIMENTO_MS = 30000;

  const FONTES = { 2: 'bold 12px Arial, sans-serif', 4: 'bold 20px Arial, sans-serif', 6: 'bold 44px Arial, sans-serif' };

  const $ = (id) => document.getElementById(id);
  const ent = {
    co2: $('simCO2'), tvoc: $('simTVOC'), aqi: $('simAQI'), som: $('simSom'),
    status: $('simStatus'), pir: $('simPIR'), audio: $('simAudio'),
  };

  const nivelCO2 = (p) => p < 800 ? ['Bom', VERDE] : p < 1000 ? ['Moderado', AMARELO] : p < 1500 ? ['Ruim', LARANJA] : ['Muito ruim', VERMELHO];
  const nivelTVOC = (p) => p < 220 ? ['Bom', VERDE] : p < 660 ? ['Moderado', AMARELO] : p < 2200 ? ['Ruim', LARANJA] : ['Muito ruim', VERMELHO];
  const NIVEIS_AQI = [['Excelente', VERDE], ['Bom', LIMA], ['Moderado', AMARELO], ['Ruim', LARANJA], ['Insalubre', VERMELHO]];
  const nivelAQI = (a) => NIVEIS_AQI[Math.min(5, Math.max(1, a)) - 1];
  const corSegmento = (i) => i < SEG_AMARELO ? VERDE : i < SEG_VERMELHO ? AMARELO : VERMELHO;
  const segmentosSom = (pp) => Math.max(0, Math.min(SEG_N, Math.floor(pp * SEG_N / PP_MAX)));

  function ret(x, y, w, h, cor) { ctx.fillStyle = cor; ctx.fillRect(x, y, w, h); }
  function retRedondo(x, y, w, h, r, cor) {
    ctx.fillStyle = cor;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
    ctx.fill();
  }
  // datum: TL, TR, ML, MC, MR (como no TFT_eSPI)
  function texto(s, x, y, datum, cor, fonte) {
    ctx.font = FONTES[fonte];
    ctx.fillStyle = cor;
    ctx.textAlign = datum[1] === 'L' ? 'left' : datum[1] === 'R' ? 'right' : 'center';
    ctx.textBaseline = datum[0] === 'T' ? 'top' : 'middle';
    ctx.fillText(s, x, y + (datum[0] === 'T' ? 1 : 1));
  }

  let inicio = null, media = 0, altoDesde = 0, ultimoMovimento = 0, jaDetectou = false, bipeAte = 0;

  function desenharFixo() {
    ret(0, 0, 320, 240, FUNDO);
    ret(0, 0, 320, 30, TOPO);
    texto('Ambiente', 8, 15, 'ML', BRANCO, 4);
    for (const [x, rot, un] of [[CO2_X, 'CO2', 'ppm'], [TVOC_X, 'TVOC', 'ppb']]) {
      retRedondo(x, CARD_Y, CARD_W, CARD_H, 8, CARTAO);
      texto(rot, x + 8, CARD_Y + 6, 'TL', ROTULO, 2);
      texto(un, x + CARD_W - 8, CARD_Y + 6, 'TR', ROTULO, 2);
    }
    retRedondo(4, AQI_Y, 312, AQI_H, 8, CARTAO);
    texto('Qualidade do ar', 12, AQI_Y + 4, 'TL', ROTULO, 2);
    retRedondo(4, SOM_Y, 312, SOM_H, 8, CARTAO);
    texto('Som ambiente', 12, SOM_Y + 4, 'TL', ROTULO, 2);
  }

  function desenharValor(x, valor, valido, [nome, cor]) {
    const cx = x + CARD_W / 2;
    const fonte = valido && valor >= 10000 ? 4 : 6;
    texto(valido ? String(valor) : '--', cx, CARD_Y + 54, 'MC', valido ? BRANCO : ROTULO, fonte);
    retRedondo(x + 20, CARD_Y + CARD_H - 24, CARD_W - 40, 18, 9, valido ? cor : APAGADO);
    texto(valido ? nome : 'sem dados', cx, CARD_Y + CARD_H - 15, 'MC', PRETO, 2);
  }

  function desenharAQI(aqi, status, corStatus) {
    for (let i = 0; i < 5; i++) {
      retRedondo(12 + i * 38, AQI_Y + 22, 34, 14, 4, aqi > 0 && i < aqi ? nivelAQI(i + 1)[1] : APAGADO);
    }
    texto(aqi > 0 ? `${aqi} - ${nivelAQI(aqi)[0]}` : '--', 308, AQI_Y + 29, 'MR', aqi > 0 ? nivelAQI(aqi)[1] : ROTULO, 2);
    texto(status, 308, AQI_Y + 4, 'TR', corStatus, 2);
  }

  function desenharSom(pp, agora) {
    const seg = segmentosSom(pp);
    for (let i = 0; i < SEG_N; i++) ret(SEG_X + i * SEG_PASSO, SEG_Y, SEG_W, SEG_H, i < seg ? corSegmento(i) : APAGADO);
    const som = altoDesde ? 2 : pp > LIMITE_SOM ? 1 : 0;
    const rotulo = som === 2 ? `ALTO ${Math.floor((agora - altoDesde) / 1000)}s` : som ? 'SOM!' : 'Silencio';
    const cor = [APAGADO, VERDE, VERMELHO][som];
    retRedondo(226, SOM_Y + 3, 84, 18, 9, cor);
    texto(rotulo, 268, SOM_Y + 12, 'MC', som ? PRETO : BRANCO, 2);
    texto(`nivel ${pp}`, 218, SOM_Y + 12, 'MR', ROTULO, 2);
  }

  function desenharPIR(agora) {
    const t = agora - inicio;
    const aquecendo = t < PIR_AQUECIMENTO_MS;
    const movimento = !aquecendo && ent.pir.checked;
    if (movimento) { ultimoMovimento = agora; jaDetectou = true; }
    let txt, cor = APAGADO;
    if (aquecendo) txt = `PIR iniciando ${Math.floor((PIR_AQUECIMENTO_MS - t) / 1000) + 1}s`;
    else if (movimento) { txt = 'MOVIMENTO!'; cor = LARANJA; }
    else if (jaDetectou) {
      const s = Math.floor((agora - ultimoMovimento) / 1000);
      txt = s < 60 ? `parado ha ${s}s` : `parado ha ${Math.floor(s / 60)}m`;
    } else txt = 'sem movimento';
    retRedondo(164, 4, 152, 22, 11, cor);
    texto(txt, 240, 15, 'MC', movimento ? PRETO : BRANCO, 2);
  }

  function verificarAlarme(nivel, agora) {
    if (segmentosSom(nivel) <= SEG_VERMELHO) { altoDesde = 0; return; }
    if (!altoDesde) altoDesde = agora;
    if (agora - altoDesde >= ALTO_PARA_BIPAR_MS) {
      bipeAte = agora + 150;
      if (ent.audio.checked && window.bipe) window.bipe();
      altoDesde = agora;
    }
  }

  function quadro() {
    const agora = performance.now();
    if (inicio === null) inicio = agora;

    // Simula o pico a pico com um pouco de ruído e aplica a mesma suavização do firmware
    const alvo = +ent.som.value;
    const pp = Math.max(0, alvo + (Math.random() - 0.5) * alvo * 0.25);
    media += (pp - media) * SUAVIZACAO;
    const nivel = Math.round(media);
    verificarAlarme(nivel, agora);

    ctx.setTransform(ESCALA, 0, 0, ESCALA, 0, 0);
    desenharFixo();
    desenharPIR(agora);

    const st = +ent.status.value;
    if (st < 0) {
      desenharValor(CO2_X, 0, false, []);
      desenharValor(TVOC_X, 0, false, []);
      desenharAQI(0, 'sensor ausente', VERMELHO);
    } else {
      const estados = ['leitura ok', 'aquecendo...', 'estabilizando', 'invalido'];
      const cores = [VERDE, LARANJA, AMARELO, VERMELHO];
      const valido = st !== 3;
      const e = +ent.co2.value, t = +ent.tvoc.value, a = +ent.aqi.value;
      desenharValor(CO2_X, e, valido, nivelCO2(e));
      desenharValor(TVOC_X, t, valido, nivelTVOC(t));
      desenharAQI(valido ? a : 0, estados[st], cores[st]);
    }
    desenharSom(nivel, agora);

    // Indicador visual do buzzer (não existe na tela real)
    if (agora < bipeAte) {
      ctx.strokeStyle = VERMELHO;
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, 316, 236);
    }

    $('simCO2v').textContent = ent.co2.value;
    $('simTVOCv').textContent = ent.tvoc.value;
    $('simAQIv').textContent = ent.aqi.value;
    $('simSomv').textContent = ent.som.value;
  }

  setInterval(() => {
    if (canvas.closest('.slide').classList.contains('active')) quadro();
  }, 33);
})();
