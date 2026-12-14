// Slide "ESP32 ao vivo pela USB": desenha na réplica da tela (TelaESP) o que
// chega do ESP32 pela serial (EspSerial, em esp-serial.js).
(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('liveCanvas');
  const desenhar = window.TelaESP(canvas);
  const esp = window.EspSerial;
  const btn = $('liveConectar'), btnReset = $('liveReset');
  const statusEl = $('liveStatus'), logEl = $('liveLog'), infoEl = $('liveInfo');
  const PIR_AQUECIMENTO_MS = 30000, MAX_LOG = 300;

  function status(txt, classe) {
    statusEl.textContent = txt;
    statusEl.className = `live-status ${classe}`;
  }

  function log(txt, classe) {
    const perto = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 30;
    const linha = document.createElement('div');
    linha.textContent = txt;
    if (classe) linha.className = classe;
    logEl.appendChild(linha);
    while (logEl.childElementCount > MAX_LOG) logEl.firstChild.remove();
    if (perto) logEl.scrollTop = logEl.scrollHeight;
  }

  function quadro() {
    const agora = performance.now();
    const e = esp.estado;
    const desdeInicio = e.inicioESP == null ? null : agora - e.inicioESP;
    // O PIR só é impresso quando muda; sem essa linha, deduz pelo tempo desde o reinício
    const pir = e.pir || (desdeInicio != null && desdeInicio < PIR_AQUECIMENTO_MS ? 'aquecendo' : 'sem movimento');
    desenhar({
      pir: {
        aquecendo: pir === 'aquecendo',
        restanteMs: desdeInicio == null ? null : Math.max(0, PIR_AQUECIMENTO_MS - desdeInicio),
        movimento: pir === 'MOVIMENTO',
        desdeMovimentoMs: e.ultimoMovimento == null ? null : agora - e.ultimoMovimento,
      },
      ens: e.ens || { erro: 'aguardando...', corErro: window.TelaESP.ROTULO },
      nivel: e.nivel,
      som: e.som,
      altoMs: e.altoDesde ? agora - e.altoDesde : 0,
      bipe: agora < e.bipeAte,
    });

    if (!esp.conectado) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#000000b0';
      ctx.fillRect(0, 0, 320, 240);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Desconectado', 160, 110);
      ctx.font = '12px Arial, sans-serif';
      ctx.fillText('ligue o ESP32 na USB e clique em Conectar', 160, 134);
      return;
    }

    const parado = agora - esp.ultimaLinha;
    if (!esp.linhas) status('Conectado · aguardando dados…', 'espera');
    else if (parado > 3000) status(`Conectado · sem dados há ${Math.floor(parado / 1000)} s`, 'espera');
    else status('Conectado · recebendo', 'ok');
    infoEl.textContent = `${esp.linhas} linhas recebidas`;
  }

  esp.on('linha', log);
  esp.on('bipe', () => { if ($('liveAudio').checked && window.bipe) window.bipe(); });
  esp.on('conexao', (ligado, erro) => {
    btn.textContent = ligado ? 'Desconectar' : 'Conectar';
    btn.classList.toggle('perigo', ligado);
    btnReset.disabled = !ligado;
    if (!ligado) {
      status(erro ? `Não abriu a porta: ${erro}` : 'Desconectado', erro ? 'erro' : 'off');
      infoEl.textContent = '';
    }
  });

  if (!esp.suportado) {
    btn.disabled = true;
    status(esp.motivoIndisponivel(), 'erro');
  } else {
    btn.onclick = () => (esp.conectado ? esp.desconectar() : esp.conectar());
    btnReset.onclick = esp.reiniciar;
  }
  $('liveLimpar').onclick = () => { logEl.textContent = ''; };

  setInterval(() => {
    if (canvas.closest('.slide').classList.contains('active')) quadro();
  }, 100);
})();