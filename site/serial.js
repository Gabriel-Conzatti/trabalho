// Modo ao vivo: lê pela USB (Web Serial, 115200 baud) as linhas que o
// src/main.cpp já imprime e mostra os valores reais na réplica da tela.
//   MIC nivel=N pp=P ALTO|SOM|silencio          (a cada 500 ms)
//   ENS160 eCO2=E TVOC=T AQI=A status=...       (a cada 1 s)
//   ENS160 erro de leitura | sensor ausente
//   PIR aquecendo | MOVIMENTO | sem movimento   (só quando muda)
//   BUZZER bipe: ...
(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('liveCanvas');
  const desenhar = window.TelaESP(canvas);
  const btn = $('liveConectar'), btnReset = $('liveReset');
  const statusEl = $('liveStatus'), logEl = $('liveLog'), infoEl = $('liveInfo');
  const LIMITE_SOM = 400, PIR_AQUECIMENTO_MS = 30000, MAX_LOG = 300;

  let porta = null, leitor = null, conectado = false, encerrando = false;
  let ultimaLinha = 0, linhas = 0;
  let estado;

  function zerarEstado() {
    estado = {
      inicioESP: null,
      pir: 'aquecendo', ultimoMovimento: null,
      ens: { erro: 'aguardando...', corErro: window.TelaESP.ROTULO },
      nivel: 0, som: 0, altoDesde: 0, bipeAte: 0,
    };
  }
  zerarEstado();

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

  function interpretar(linha) {
    const agora = performance.now();
    ultimaLinha = agora;
    linhas++;
    let m;
    if (linha.startsWith('== ')) {
      // banner do setup(): o ESP32 acabou de (re)iniciar
      zerarEstado();
      estado.inicioESP = agora;
    } else if ((m = linha.match(/^MIC nivel=(\d+) pp=(\d+) (\w+)/))) {
      estado.nivel = +m[1];
      if (m[3] === 'ALTO') {
        estado.som = 2;
        if (!estado.altoDesde) estado.altoDesde = agora;
      } else {
        estado.som = estado.nivel > LIMITE_SOM ? 1 : 0;
        estado.altoDesde = 0;
      }
    } else if ((m = linha.match(/^ENS160 eCO2=(\d+) TVOC=(\d+) AQI=(\d+) status=(.+)$/))) {
      const st = window.TelaESP.ESTADOS_ENS.indexOf(m[4].trim());
      estado.ens = { st: st < 0 ? 3 : st, e: +m[1], t: +m[2], a: +m[3] };
    } else if ((m = linha.match(/^ENS160 (erro de leitura|sensor ausente)/))) {
      estado.ens = { erro: m[1] };
    } else if ((m = linha.match(/^PIR (aquecendo|MOVIMENTO|sem movimento)/))) {
      if (estado.pir === 'MOVIMENTO' && m[1] !== 'MOVIMENTO') estado.ultimoMovimento = agora;
      estado.pir = m[1];
    } else if (linha.startsWith('BUZZER')) {
      estado.bipeAte = agora + 150;
      if (estado.altoDesde) estado.altoDesde = agora;
      if ($('liveAudio').checked && window.bipe) window.bipe();
      log(linha, 'alerta');
      return;
    }
    log(linha);
  }

  function quadro() {
    const agora = performance.now();
    const e = estado;
    const desdeInicio = e.inicioESP == null ? null : agora - e.inicioESP;
    desenhar({
      pir: {
        aquecendo: e.pir === 'aquecendo',
        restanteMs: desdeInicio == null ? null : Math.max(0, PIR_AQUECIMENTO_MS - desdeInicio),
        movimento: e.pir === 'MOVIMENTO',
        desdeMovimentoMs: e.ultimoMovimento == null ? null : agora - e.ultimoMovimento,
      },
      ens: e.ens,
      nivel: e.nivel,
      som: e.som,
      altoMs: e.altoDesde ? agora - e.altoDesde : 0,
      bipe: agora < e.bipeAte,
    });

    if (!conectado) {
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
    }

    if (conectado) {
      const parado = agora - ultimaLinha;
      if (!linhas) status('Conectado · aguardando dados…', 'espera');
      else if (parado > 3000) status(`Conectado · sem dados há ${Math.floor(parado / 1000)} s`, 'espera');
      else status('Conectado · recebendo', 'ok');
      infoEl.textContent = `${linhas} linhas recebidas`;
    }
  }

  async function lerSempre() {
    const decoder = new TextDecoder();
    let resto = '';
    while (porta && porta.readable && !encerrando) {
      leitor = porta.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await leitor.read();
          if (done) break;
          resto += decoder.decode(value, { stream: true });
          const partes = resto.split('\n');
          resto = partes.pop();
          for (const p of partes) {
            const linha = p.replace(/\r$/, '');
            if (linha.trim()) interpretar(linha);
          }
          if (resto.length > 4096) resto = '';
        }
      } catch (err) {
        if (!encerrando) log(`erro de leitura: ${err.message}`, 'alerta');
      } finally {
        leitor.releaseLock();
        leitor = null;
      }
    }
  }

  async function conectar() {
    try {
      porta = await navigator.serial.requestPort();
    } catch {
      return; // usuário cancelou a escolha da porta
    }
    try {
      await porta.open({ baudRate: 115200 });
    } catch (err) {
      status(`Não abriu a porta: ${err.message}`, 'erro');
      log('Feche o Serial Monitor do PlatformIO/Arduino se estiver aberto.', 'alerta');
      porta = null;
      return;
    }
    // DTR/RTS desligados = EN e IO0 soltos: o ESP32 roda normalmente (sem ficar preso em reset)
    await porta.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
    conectado = true;
    encerrando = false;
    linhas = 0;
    ultimaLinha = performance.now();
    zerarEstado();
    btn.textContent = 'Desconectar';
    btn.classList.add('perigo');
    btnReset.disabled = false;
    log('--- conectado (115200 baud) ---', 'sistema');
    lerSempre().then(() => { if (conectado) desconectar(); });
  }

  async function desconectar() {
    if (!porta) return;
    encerrando = true;
    conectado = false;
    const p = porta;
    porta = null;
    try { if (leitor) await leitor.cancel(); } catch { /* já fechado */ }
    try { await p.close(); } catch { /* cabo removido */ }
    btn.textContent = 'Conectar';
    btn.classList.remove('perigo');
    btnReset.disabled = true;
    status('Desconectado', 'off');
    infoEl.textContent = '';
    log('--- desconectado ---', 'sistema');
  }

  // Mesmo pulso que o esptool usa: RTS puxa o EN para baixo por 100 ms
  async function reiniciar() {
    if (!porta) return;
    try {
      await porta.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 100));
      await porta.setSignals({ dataTerminalReady: false, requestToSend: false });
      log('--- reset enviado ---', 'sistema');
    } catch (err) {
      log(`reset falhou: ${err.message}`, 'alerta');
    }
  }

  if (!('serial' in navigator)) {
    btn.disabled = true;
    status(window.isSecureContext ? 'Navegador sem Web Serial — use Chrome ou Edge no computador'
      : 'Web Serial exige HTTPS ou localhost', 'erro');
  } else {
    btn.onclick = () => (conectado ? desconectar() : conectar());
    btnReset.onclick = reiniciar;
    navigator.serial.addEventListener('disconnect', (e) => {
      if (porta && e.target === porta) { log('cabo USB removido', 'alerta'); desconectar(); }
    });
  }
  $('liveLimpar').onclick = () => { logEl.textContent = ''; };

  setInterval(() => {
    if (canvas.closest('.slide').classList.contains('active')) quadro();
  }, 100);
})();
