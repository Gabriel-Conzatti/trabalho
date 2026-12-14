// Conexão USB com o ESP32 (Web Serial, 115200 baud) e interpretação das linhas
// que o src/main.cpp já imprime. Usado pela apresentação (serial.js) e pela
// página do AirSense (modelo.js).
//   MIC nivel=N pp=P ALTO|SOM|silencio          (a cada 500 ms; firmware antigo: MIC pp=P min=.. max=..)
//   ENS160 eCO2=E TVOC=T AQI=A status=...       (a cada 1 s)
//   ENS160 erro de leitura | sensor ausente
//   PIR aquecendo | MOVIMENTO | sem movimento   (só quando muda)
//   BUZZER bipe: ...
window.EspSerial = (() => {
  const LIMITE_SOM = 600;
  const ESTADOS_ENS = ['leitura ok', 'aquecendo...', 'estabilizando', 'invalido'];
  const ouvintes = { linha: [], conexao: [], bipe: [] };
  const emitir = (tipo, ...args) => ouvintes[tipo].forEach((f) => f(...args));

  let porta = null, leitor = null, encerrando = false;
  const api = {
    suportado: 'serial' in navigator,
    conectado: false,
    linhas: 0,
    ultimaLinha: 0,
    estado: null,
    on(tipo, f) { ouvintes[tipo].push(f); return api; },
    conectar, desconectar, reiniciar,
  };

  function zerarEstado() {
    api.estado = {
      inicioESP: null,           // instante do banner do setup() (reinício do ESP32)
      pir: null, ultimoMovimento: null,
      ens: null,                 // {st, e, t, a} ou {erro}
      nivel: 0, som: 0, altoDesde: 0, bipeAte: 0, temMic: false, ppMedia: null,
    };
  }
  zerarEstado();

  function interpretar(linha) {
    const agora = performance.now();
    const e = api.estado;
    api.ultimaLinha = agora;
    api.linhas++;
    let m, tipo = '';
    if (linha.startsWith('== ')) {
      zerarEstado();
      api.estado.inicioESP = agora;
    } else if ((m = linha.match(/MIC\b(.*)$/)) && /(nivel|pp)\s*=\s*\d/.test(m[1])) {
      // sem ^: tolera lixo da serial antes do texto (boot, linha cortada).
      // Firmware atual: "MIC nivel=N pp=P SOM". Versões antigas: "MIC pp=P min=.. max=.. SOM"
      // (sem nivel) -> suaviza o pp aqui do mesmo jeito que o firmware novo faz.
      const resto = m[1];
      e.temMic = true;
      const nivel = resto.match(/nivel\s*=\s*(\d+)/);
      if (nivel) {
        e.nivel = +nivel[1];
      } else {
        const pp = +resto.match(/pp\s*=\s*(\d+)/)[1];
        e.ppMedia = e.ppMedia == null ? pp : e.ppMedia + (pp - e.ppMedia) * 0.3;
        e.nivel = Math.round(e.ppMedia);
      }
      if (/\bALTO\b/.test(resto)) {
        e.som = 2;
        if (!e.altoDesde) e.altoDesde = agora;
      } else {
        e.som = e.nivel > LIMITE_SOM ? 1 : 0;
        e.altoDesde = 0;
      }
    } else if ((m = linha.match(/^ENS160 eCO2=(\d+) TVOC=(\d+) AQI=(\d+) status=(.+)$/))) {
      const st = ESTADOS_ENS.indexOf(m[4].trim());
      e.ens = { st: st < 0 ? 3 : st, e: +m[1], t: +m[2], a: +m[3] };
    } else if ((m = linha.match(/^ENS160 (erro de leitura|sensor ausente)/))) {
      e.ens = { erro: m[1] };
    } else if ((m = linha.match(/^PIR (aquecendo|MOVIMENTO|sem movimento)/))) {
      if (e.pir === 'MOVIMENTO' && m[1] !== 'MOVIMENTO') e.ultimoMovimento = agora;
      e.pir = m[1];
    } else if (linha.startsWith('BUZZER')) {
      e.bipeAte = agora + 150;
      if (e.altoDesde) e.altoDesde = agora;
      tipo = 'alerta';
      emitir('bipe');
    }
    emitir('linha', linha, tipo);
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
        if (!encerrando) emitir('linha', `erro de leitura: ${err.message}`, 'alerta');
      } finally {
        leitor.releaseLock();
        leitor = null;
      }
    }
  }

  // Abre o seletor de porta do navegador. Retorna true se conectou.
  async function conectar() {
    if (!api.suportado || api.conectado) return api.conectado;
    let p;
    try {
      p = await navigator.serial.requestPort();
    } catch {
      return false; // usuário cancelou a escolha da porta
    }
    try {
      await p.open({ baudRate: 115200 });
    } catch (err) {
      emitir('linha', `Não abriu a porta: ${err.message}. Feche o Serial Monitor do PlatformIO/Arduino se estiver aberto.`, 'alerta');
      emitir('conexao', false, err.message);
      return false;
    }
    // DTR/RTS desligados = EN e IO0 soltos: o ESP32 roda normalmente (sem ficar preso em reset)
    await p.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
    porta = p;
    encerrando = false;
    api.conectado = true;
    api.linhas = 0;
    api.ultimaLinha = performance.now();
    zerarEstado();
    emitir('linha', '--- conectado (115200 baud) ---', 'sistema');
    emitir('conexao', true);
    lerSempre().then(() => { if (api.conectado) desconectar(); });
    return true;
  }

  async function desconectar() {
    if (!porta) return;
    encerrando = true;
    api.conectado = false;
    const p = porta;
    porta = null;
    try { if (leitor) await leitor.cancel(); } catch { /* já fechado */ }
    try { await p.close(); } catch { /* cabo removido */ }
    emitir('linha', '--- desconectado ---', 'sistema');
    emitir('conexao', false);
  }

  // Mesmo pulso que o esptool usa: RTS puxa o EN para baixo por 100 ms
  async function reiniciar() {
    if (!porta) return;
    try {
      await porta.setSignals({ dataTerminalReady: false, requestToSend: true });
      await new Promise((r) => setTimeout(r, 100));
      await porta.setSignals({ dataTerminalReady: false, requestToSend: false });
      emitir('linha', '--- reset enviado ---', 'sistema');
    } catch (err) {
      emitir('linha', `reset falhou: ${err.message}`, 'alerta');
    }
  }

  if (api.suportado) {
    navigator.serial.addEventListener('disconnect', (e) => {
      if (porta && e.target === porta) {
        emitir('linha', 'cabo USB removido', 'alerta');
        desconectar();
      }
    });
  }

  // Texto para quando a Web Serial não existe
  api.motivoIndisponivel = () => (window.isSecureContext
    ? 'Navegador sem Web Serial — use Chrome ou Edge no computador'
    : 'Web Serial exige HTTPS ou localhost');

  return api;
})();
