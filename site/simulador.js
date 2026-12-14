// Replica em JavaScript a lógica de desenho e alarme do src/main.cpp.
// TelaESP desenha a tela 320x240 a partir de um estado; o simulador (slide 19)
// gera esse estado com os controles e o modo ao vivo (serial.js) com dados do ESP32.
(() => {
  // Paleta RGB565 do firmware convertida para CSS
  const FUNDO = '#000000', CARTAO = '#191c19', TOPO = '#00319c', ROTULO = '#adaaad';
  const VERDE = '#00ff42', LIMA = '#94ff00', AMARELO = '#ffff00', LARANJA = '#ff8e00', VERMELHO = '#ff1410';
  const APAGADO = '#292829', BRANCO = '#ffffff', PRETO = '#000000';

  const CO2_X = 4, TVOC_X = 162, CARD_Y = 34, CARD_W = 154, CARD_H = 100;
  const AQI_Y = 138, AQI_H = 44, SOM_Y = 186, SOM_H = 50;
  const SEG_N = 20, SEG_X = 12, SEG_PASSO = 15, SEG_W = 13, SEG_Y = 210, SEG_H = 18;
  const SEG_AMARELO = Math.floor(SEG_N * 6 / 10), SEG_VERMELHO = Math.floor(SEG_N * 85 / 100);
  const LIMITE_SOM = 600, PP_MAX = 3400, SUAVIZACAO = 0.1;
  const ALTO_PARA_BIPAR_MS = 5000, PIR_AQUECIMENTO_MS = 30000;

  const FONTES = { 2: 'bold 12px Arial, sans-serif', 4: 'bold 20px Arial, sans-serif', 6: 'bold 44px Arial, sans-serif' };
  const ESTADOS_ENS = ['leitura ok', 'aquecendo...', 'estabilizando', 'invalido'];
  const CORES_ENS = [VERDE, LARANJA, AMARELO, VERMELHO];

  const nivelCO2 = (p) => p < 800 ? ['Bom', VERDE] : p < 1000 ? ['Moderado', AMARELO] : p < 1500 ? ['Ruim', LARANJA] : ['Muito ruim', VERMELHO];
  const nivelTVOC = (p) => p < 220 ? ['Bom', VERDE] : p < 660 ? ['Moderado', AMARELO] : p < 2200 ? ['Ruim', LARANJA] : ['Muito ruim', VERMELHO];
  const NIVEIS_AQI = [['Excelente', VERDE], ['Bom', LIMA], ['Moderado', AMARELO], ['Ruim', LARANJA], ['Insalubre', VERMELHO]];
  const nivelAQI = (a) => NIVEIS_AQI[Math.min(5, Math.max(1, a)) - 1];
  const corSegmento = (i) => i < SEG_AMARELO ? VERDE : i < SEG_VERMELHO ? AMARELO : VERMELHO;
  const segmentosSom = (pp) => Math.max(0, Math.min(SEG_N, Math.floor(pp * SEG_N / PP_MAX)));

  // Texto do PIR igual ao firmware: aquecendo / MOVIMENTO! / parado ha Ns / sem movimento
  function textoPIR({ aquecendo, restanteMs, movimento, desdeMovimentoMs }) {
    if (aquecendo) return [restanteMs == null ? 'PIR iniciando' : `PIR iniciando ${Math.floor(restanteMs / 1000) + 1}s`, APAGADO];
    if (movimento) return ['MOVIMENTO!', LARANJA];
    if (desdeMovimentoMs != null) {
      const s = Math.floor(desdeMovimentoMs / 1000);
      return [s < 60 ? `parado ha ${s}s` : `parado ha ${Math.floor(s / 60)}m`, APAGADO];
    }
    return ['sem movimento', APAGADO];
  }

  // estado = { pir:{aquecendo,restanteMs,movimento,desdeMovimentoMs},
  //            ens:{st (0..3) | erro:'texto', e, t, a}, nivel, som (0 silencio,1 som,2 alto), altoMs, bipe }
  window.TelaESP = (canvas) => {
    const ctx = canvas.getContext('2d');
    const ESCALA = canvas.width / 320;

    const ret = (x, y, w, h, cor) => { ctx.fillStyle = cor; ctx.fillRect(x, y, w, h); };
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
      ctx.fillText(s, x, y + 1);
    }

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

    function desenharSom(nivel, som, altoMs) {
      const seg = segmentosSom(nivel);
      for (let i = 0; i < SEG_N; i++) ret(SEG_X + i * SEG_PASSO, SEG_Y, SEG_W, SEG_H, i < seg ? corSegmento(i) : APAGADO);
      const rotulo = som === 2 ? `ALTO ${Math.floor(altoMs / 1000)}s` : som ? 'SOM!' : 'Silencio';
      retRedondo(226, SOM_Y + 3, 84, 18, 9, [APAGADO, VERDE, VERMELHO][som]);
      texto(rotulo, 268, SOM_Y + 12, 'MC', som ? PRETO : BRANCO, 2);
      texto(`nivel ${nivel}`, 218, SOM_Y + 12, 'MR', ROTULO, 2);
    }

    return function desenhar(estado) {
      ctx.setTransform(ESCALA, 0, 0, ESCALA, 0, 0);
      desenharFixo();

      const [txt, cor] = textoPIR(estado.pir);
      retRedondo(164, 4, 152, 22, 11, cor);
      texto(txt, 240, 15, 'MC', cor === LARANJA ? PRETO : BRANCO, 2);

      const ens = estado.ens;
      if (ens.erro) {
        desenharValor(CO2_X, 0, false, []);
        desenharValor(TVOC_X, 0, false, []);
        desenharAQI(0, ens.erro, ens.corErro || VERMELHO);
      } else {
        const valido = ens.st !== 3;
        desenharValor(CO2_X, ens.e, valido, nivelCO2(ens.e));
        desenharValor(TVOC_X, ens.t, valido, nivelTVOC(ens.t));
        desenharAQI(valido ? ens.a : 0, ESTADOS_ENS[ens.st], CORES_ENS[ens.st]);
      }
      desenharSom(estado.nivel, estado.som, estado.altoMs || 0);

      // Indicador visual do buzzer (não existe na tela real)
      if (estado.bipe) {
        ctx.strokeStyle = VERMELHO;
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 316, 236);
      }
    };
  };
  window.TelaESP.ESTADOS_ENS = ESTADOS_ENS;
  window.TelaESP.ROTULO = ROTULO;

  // ---------- Simulador (slide "Simulador da tela") ----------
  const canvas = document.getElementById('simCanvas');
  const desenhar = window.TelaESP(canvas);
  const $ = (id) => document.getElementById(id);
  const ent = {
    co2: $('simCO2'), tvoc: $('simTVOC'), aqi: $('simAQI'), som: $('simSom'),
    status: $('simStatus'), pir: $('simPIR'), audio: $('simAudio'),
  };

  let inicio = null, media = 0, altoDesde = 0, ultimoMovimento = 0, jaDetectou = false, bipeAte = 0;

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

    const t = agora - inicio;
    const aquecendo = t < PIR_AQUECIMENTO_MS;
    const movimento = !aquecendo && ent.pir.checked;
    if (movimento) { ultimoMovimento = agora; jaDetectou = true; }

    const st = +ent.status.value;
    desenhar({
      pir: { aquecendo, restanteMs: PIR_AQUECIMENTO_MS - t, movimento, desdeMovimentoMs: jaDetectou ? agora - ultimoMovimento : null },
      ens: st < 0 ? { erro: 'sensor ausente' } : { st, e: +ent.co2.value, t: +ent.tvoc.value, a: +ent.aqi.value },
      nivel,
      som: altoDesde ? 2 : nivel > LIMITE_SOM ? 1 : 0,
      altoMs: altoDesde ? agora - altoDesde : 0,
      bipe: agora < bipeAte,
    });

    $('simCO2v').textContent = ent.co2.value;
    $('simTVOCv').textContent = ent.tvoc.value;
    $('simAQIv').textContent = ent.aqi.value;
    $('simSomv').textContent = ent.som.value;
  }

  setInterval(() => {
    if (canvas.closest('.slide').classList.contains('active')) quadro();
  }, 33);
})();