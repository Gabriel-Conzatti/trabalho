(() => {
  const slides = [...document.querySelectorAll('.slide')];
  const counter = document.getElementById('counter');
  const progress = document.getElementById('progress');
  let atual = 0;

  function ir(n) {
    n = Math.max(0, Math.min(slides.length - 1, n));
    slides.forEach((s, i) => {
      s.classList.toggle('active', i === n);
      s.classList.toggle('prev', i < n);
    });
    atual = n;
    counter.textContent = `${n + 1} / ${slides.length}`;
    progress.style.width = `${((n + 1) / slides.length) * 100}%`;
    history.replaceState(null, '', `#${n + 1}`);
    document.dispatchEvent(new CustomEvent('slide', { detail: slides[n] }));
  }

  document.getElementById('prev').onclick = () => ir(atual - 1);
  document.getElementById('next').onclick = () => ir(atual + 1);

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); ir(atual + 1); }
    else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); ir(atual - 1); }
    else if (e.key === 'Home') ir(0);
    else if (e.key === 'End') ir(slides.length - 1);
    else if (e.key.toLowerCase() === 'f') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen?.();
    }
  });

  let toqueX = null;
  document.addEventListener('touchstart', (e) => { toqueX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (toqueX === null || e.target.matches('input')) return;
    const dx = e.changedTouches[0].clientX - toqueX;
    if (Math.abs(dx) > 60) ir(atual + (dx < 0 ? 1 : -1));
    toqueX = null;
  });

  // ---------- Bipe (Web Audio) ----------
  let audio;
  window.bipe = (freq = 2700, ms = 150) => {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const osc = audio.createOscillator();
    const ganho = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    ganho.gain.value = 0.05;
    osc.connect(ganho).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + ms / 1000);
  };
  document.getElementById('beepBtn').onclick = () => window.bipe();

  // ---------- Demo da onda do microfone ----------
  const wave = document.getElementById('waveCanvas');
  const wctx = wave.getContext('2d');
  const vol = document.getElementById('waveVol');
  let media = 0, fase = 0, estalo = 0;
  document.getElementById('waveClap').onclick = () => { estalo = 3; };

  function desenharOnda() {
    const W = wave.width, H = wave.height, meio = H / 2;
    const amp = (vol.value / 100) * (H * 0.42);
    const pts = [];
    let min = Infinity, max = -Infinity;
    for (let x = 0; x < W; x += 2) {
      let y = Math.sin((x + fase) * 0.06) * amp * 0.7 + Math.sin((x + fase * 1.7) * 0.17) * amp * 0.3;
      y += (Math.random() - 0.5) * 6;
      if (estalo > 0 && x > W * 0.45 && x < W * 0.55) y += (Math.random() - 0.5) * H * 0.85;
      y = Math.max(-meio + 2, Math.min(meio - 2, y));
      pts.push([x, meio - y]);
      min = Math.min(min, meio - y); max = Math.max(max, meio - y);
    }
    fase += 7;

    const pp = Math.round(((max - min) / H) * 4095 * 0.75);
    media += (pp - media) * 0.1;
    if (estalo > 0) estalo--;

    wctx.clearRect(0, 0, W, H);
    wctx.strokeStyle = '#ffffff10';
    for (let y = 0; y < H; y += 26) { wctx.beginPath(); wctx.moveTo(0, y); wctx.lineTo(W, y); wctx.stroke(); }

    wctx.fillStyle = '#3b82f620';
    wctx.fillRect(0, min, W, max - min);
    wctx.setLineDash([6, 6]);
    wctx.strokeStyle = '#ff8e00';
    [min, max].forEach((y) => { wctx.beginPath(); wctx.moveTo(0, y); wctx.lineTo(W, y); wctx.stroke(); });
    wctx.setLineDash([]);

    wctx.strokeStyle = '#00e03a';
    wctx.lineWidth = 2;
    wctx.beginPath();
    pts.forEach(([x, y], i) => (i ? wctx.lineTo(x, y) : wctx.moveTo(x, y)));
    wctx.stroke();
    wctx.lineWidth = 1;

    wctx.fillStyle = '#ff8e00';
    wctx.font = '13px Consolas, monospace';
    wctx.fillText('máximo', 6, min - 4 < 12 ? min + 14 : min - 4);
    wctx.fillText('mínimo', 6, max + 14 > H ? max - 4 : max + 14);

    document.getElementById('wavePP').textContent = pp;
    document.getElementById('waveAvg').textContent = Math.round(media);
  }

  // ---------- Demo da barra de segmentos ----------
  const SEG_N = 20, PP_MAX = 3400;
  const SEG_AMARELO = Math.floor(SEG_N * 6 / 10), SEG_VERMELHO = Math.floor(SEG_N * 85 / 100);
  const segbar = document.getElementById('segbarDemo');
  const segLevel = document.getElementById('segLevel');
  const segVal = document.getElementById('segLevelVal');
  for (let i = 0; i < SEG_N; i++) segbar.appendChild(document.createElement('div'));
  const corSeg = (i) => (i < SEG_AMARELO ? '#00ff42' : i < SEG_VERMELHO ? '#ffff00' : '#ff1410');

  function atualizarSegbar() {
    const nivel = +segLevel.value;
    const seg = Math.max(0, Math.min(SEG_N, Math.floor((nivel * SEG_N) / PP_MAX)));
    [...segbar.children].forEach((d, i) => { d.style.background = i < seg ? corSeg(i) : '#292829'; });
    segVal.textContent = `${nivel} → ${seg} seg.`;
  }
  segLevel.oninput = atualizarSegbar;
  atualizarSegbar();

  setInterval(() => {
    if (slides[atual].contains(wave)) desenharOnda();
  }, 30);

  const inicial = parseInt(location.hash.slice(1), 10);
  ir(Number.isFinite(inicial) ? inicial - 1 : 0);
  window.addEventListener('hashchange', () => {
    const n = parseInt(location.hash.slice(1), 10);
    if (Number.isFinite(n)) ir(n - 1);
  });
})();
