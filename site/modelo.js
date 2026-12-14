const stage = document.querySelector('.stage');
const device = document.querySelector('.device');
const reset = document.querySelector('#reset-modelo');
const initialAngle = { tilt: -14, turn: -18 };
let angle = { ...initialAngle };
let drag;

function rotate(tilt, turn) {
  angle = {
    tilt: Math.max(-85, Math.min(85, tilt)),
    turn,
  };
  device.style.setProperty('--tilt', `${angle.tilt}deg`);
  device.style.setProperty('--turn', `${angle.turn}deg`);
}

stage.addEventListener('pointerdown', (event) => {
  if (drag || event.button !== 0) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  stage.setPointerCapture(event.pointerId);
  stage.classList.add('dragging');
});

stage.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  rotate(angle.tilt - (event.clientY - drag.y) * 0.55, angle.turn + (event.clientX - drag.x) * 0.65);
  drag.x = event.clientX;
  drag.y = event.clientY;
});

stage.addEventListener('lostpointercapture', (event) => {
  if (drag?.id !== event.pointerId) return;
  drag = undefined;
  stage.classList.remove('dragging');
});

const keyboardRotation = {
  ArrowUp: [9, 0],
  ArrowDown: [-9, 0],
  ArrowLeft: [0, -12],
  ArrowRight: [0, 12],
};

stage.addEventListener('keydown', (event) => {
  if (!Object.hasOwn(keyboardRotation, event.key)) return;
  const [tilt, turn] = keyboardRotation[event.key];
  event.preventDefault();
  rotate(angle.tilt + tilt, angle.turn + turn);
});

reset.addEventListener('click', () => rotate(initialAngle.tilt, initialAngle.turn));

const scenarios = {
  vazia: { co2: 420, tvoc: 22, sound: 195, note: 'Ambiente silencioso, sem circulação de pessoas.' },
  reuniao: { co2: 920, tvoc: 390, sound: 1500, note: 'Pessoas conversando e se movimentando na sala.' },
  abafada: { co2: 1680, tvoc: 2370, sound: 3250, note: 'Ventilação reduzida e ruído alto, com disparo do alerta.' },
};
const levels = [
  { label: 'Bom', tone: 'good' },
  { label: 'Moderado', tone: 'warning' },
  { label: 'Ruim', tone: 'poor' },
  { label: 'Muito ruim', tone: 'danger' },
];
const quality = ['Excelente', 'Bom', 'Moderado', 'Ruim', 'Insalubre'];
const viewer = document.querySelector('#viewer');
const chart = document.querySelector('#chart');
const chartContext = chart.getContext('2d');
const power = document.querySelector('#power');
const motion = document.querySelector('#motion');
const audio = document.querySelector('#audio');
const sampleLimit = 31;
const warmupTime = 5;
const history = [];
const readouts = Object.fromEntries(
  ['co2', 'tvoc', 'aqi', 'sound', 'co2-status', 'tvoc-status', 'aqi-status', 'sound-status',
    'lcd-co2', 'lcd-tvoc', 'lcd-co2-status', 'lcd-tvoc-status', 'lcd-aqi-status', 'lcd-sound',
    'lcd-pir', 'device-state', 'power-label', 'audio-state', 'scenario-note']
    .map((id) => [id, document.getElementById(id)]),
);

function makeSegments(id, count) {
  const bar = document.getElementById(id);
  const segments = Array.from({ length: count }, () => document.createElement('i'));
  bar.append(...segments);
  return segments;
}

const airSegments = makeSegments('lcd-aqi', 5);
const soundSegments = makeSegments('lcd-sound-bar', 20);
let scenario = 'vazia';
let powered = true;
let warmup = warmupTime;
let seconds = 0;
let motionTicks = 0;
let loudTicks = 0;
// mesmos valores do main.cpp (LIMITE_SOM, PP_MAX)
const SOUND_LIMIT = 600;
const SOUND_MAX = 3400;
let reading = { co2: 400, tvoc: 0, sound: 193 };
let audioContext;
let soundEnabled = false;
// Modo ao vivo: com o ESP32 conectado pela USB (esp-serial.js) as leituras vêm da serial
const esp = window.EspSerial;
const usb = document.querySelector('#usb');
const ensStates = ['Leitura ok', 'Aquecendo', 'Estabilizando', 'Inválido'];
let live = false;

function liveView() {
  const state = esp.estado;
  const ens = state.ens;
  const ensOk = Boolean(ens && !ens.erro && ens.st !== 3);
  const sinceStart = state.inicioESP == null ? null : performance.now() - state.inicioESP;
  const pir = state.pir || (sinceStart != null && sinceStart < 30000 ? 'aquecendo' : 'sem movimento');
  return {
    ensOk,
    aqi: ensOk ? Math.min(5, Math.max(1, ens.a)) : 0,
    stabilizing: !ensOk || ens.st !== 0,
    ensText: ens ? (ens.erro ? ens.erro[0].toUpperCase() + ens.erro.slice(1) : ensStates[ens.st]) : 'Aguardando',
    pir,
    pirSeconds: sinceStart == null ? null : Math.ceil(Math.max(0, 30000 - sinceStart) / 1000),
  };
}

function levelFor(value, limits) {
  return levels[limits.filter((limit) => value >= limit).length];
}

function write(id, value, tone) {
  const element = readouts[id];
  const text = String(value);
  if (element.textContent !== text) element.textContent = text;
  if (tone) element.dataset.tone = tone;
}

function showSegments(segments, active, getTone) {
  segments.forEach((segment, index) => {
    segment.dataset.tone = index < active ? getTone(index) : 'off';
  });
}

function render() {
  const lv = live ? liveView() : null;
  const co2 = levelFor(reading.co2, [800, 1000, 1500]);
  const tvoc = levelFor(reading.tvoc, [220, 660, 2200]);
  const airLevel = Math.max(levels.indexOf(co2), levels.indexOf(tvoc));
  const simulatedIndex = airLevel === 0 ? (reading.co2 < 580 && reading.tvoc < 110 ? 1 : 2) : airLevel + 2;
  const airIndex = lv ? lv.aqi : simulatedIndex;
  const stabilizing = lv ? lv.stabilizing : warmup > 0;
  const stabilizingText = lv ? lv.ensText : 'Estabilizando';
  const soundCount = Math.min(soundSegments.length, Math.floor(reading.sound * soundSegments.length / SOUND_MAX));
  const loud = soundCount > 17;
  const alert = loud ? levels[3] : levels[airLevel];
  const moving = lv ? lv.pir === 'MOVIMENTO' : powered && warmup === 0 && motionTicks > 0;
  const display = (value) => (powered ? value : '—');
  const displayAir = (value) => (powered && (!lv || lv.ensOk) ? value : '—');
  const displayTone = (tone) => (powered ? tone : 'off');
  let pirText = warmup ? `PIR iniciando ${warmup}s` : (moving ? 'Movimento!' : 'Sem movimento');
  if (lv && lv.pir === 'aquecendo') pirText = lv.pirSeconds ? `PIR iniciando ${lv.pirSeconds}s` : 'PIR iniciando';

  viewer.dataset.power = powered ? 'on' : 'off';
  viewer.dataset.motion = String(moving);
  viewer.dataset.alert = displayTone(alert.tone);
  power.setAttribute('aria-pressed', String(powered));
  power.disabled = live;
  motion.disabled = live || !powered || warmup > 0;

  write('device-state', live ? 'ESP32 via USB' : (powered ? (warmup ? 'Inicializando' : 'Em operação') : 'Desligado'));
  write('power-label', powered ? 'Ligado' : 'Desligado');
  write('co2', displayAir(reading.co2));
  write('tvoc', displayAir(reading.tvoc));
  write('aqi', displayAir(airIndex));
  const noMic = Boolean(lv) && !esp.estado.temMic;
  write('sound', noMic ? '—' : display(reading.sound));
  write('co2-status', displayAir(co2.label), displayTone(co2.tone));
  write('tvoc-status', displayAir(tvoc.label), displayTone(tvoc.tone));
  write('aqi-status', display(stabilizing ? stabilizingText : quality[airIndex - 1]), displayTone(levels[airLevel].tone));
  write('sound-status', noMic ? 'Aguardando microfone' : display(loud ? 'Ruído alto' : (reading.sound > SOUND_LIMIT ? 'Som detectado' : 'Silêncio')), displayTone(loud ? 'danger' : 'good'));

  write('lcd-co2', lv && !lv.ensOk ? '--' : reading.co2);
  write('lcd-tvoc', lv && !lv.ensOk ? '--' : reading.tvoc);
  write('lcd-co2-status', co2.label, co2.tone);
  write('lcd-tvoc-status', tvoc.label, tvoc.tone);
  write('lcd-pir', pirText);
  write('lcd-aqi-status', stabilizing ? stabilizingText : `${airIndex} · ${quality[airIndex - 1]}`);
  write('lcd-sound', noMic ? 'Nível --' : `${loud ? 'Alerta' : 'Nível'} ${reading.sound}`);
  showSegments(airSegments, airIndex, () => levels[lv ? Math.max(0, airIndex - 2) : airLevel].tone);
  showSegments(soundSegments, soundCount, (index) => (index >= 17 ? 'danger' : (index >= 12 ? 'warning' : 'good')));
}

function plotHistory() {
  if (!chartContext) return;
  const { width, height } = chart.getBoundingClientRect();
  if (width < 1 || height < 1) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  chart.width = Math.round(width * scale);
  chart.height = Math.round(height * scale);
  chartContext.setTransform(scale, 0, 0, scale, 0, 0);

  const left = 39;
  const right = width - 40;
  const top = 12;
  const bottom = height - 23;
  const xFor = (index) => left + (right - left) * index / (sampleLimit - 1);
  const yFor = (value) => bottom - (bottom - top) * value / 2000;
  const ySound = (value) => bottom - (bottom - top) * Math.min(value, SOUND_MAX) / SOUND_MAX;
  chartContext.font = '11px ui-monospace, monospace';
  chartContext.fillStyle = '#a3a8bf';
  chartContext.strokeStyle = '#282942';
  chartContext.textAlign = 'right';
  chartContext.textBaseline = 'middle';

  for (const value of [2000, 1500, 1000, 500, 0]) {
    const y = yFor(value);
    chartContext.textAlign = 'right';
    chartContext.fillStyle = '#a3a8bf';
    chartContext.fillText(String(value), left - 9, y);
    chartContext.textAlign = 'left';
    chartContext.fillStyle = '#7fd6a8';
    chartContext.fillText(String(Math.round(SOUND_MAX * value / 2000)), right + 6, y);
    chartContext.beginPath();
    chartContext.moveTo(left, y);
    chartContext.lineTo(right, y);
    chartContext.stroke();
  }

  chartContext.fillStyle = '#a3a8bf';
  chartContext.textBaseline = 'alphabetic';
  chartContext.textAlign = 'left';
  chartContext.fillText('−30 s', left, height - 4);
  chartContext.textAlign = 'right';
  chartContext.fillText('Agora', right, height - 4);

  const xAt = (index) => xFor(sampleLimit - history.length + index);
  const points = history.map((sample, index) => (
    sample.co2 === null ? null : [xAt(index), yFor(sample.co2)]
  ));
  const soundPoints = history.map((sample, index) => (
    sample.sound === null ? null : [xAt(index), ySound(sample.sound)]
  ));
  const groups = [[]];
  for (const point of points) {
    if (point) groups.at(-1).push(point);
    else if (groups.at(-1).length) groups.push([]);
  }

  const fill = chartContext.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, '#a58af459');
  fill.addColorStop(1, '#a58af406');
  chartContext.lineWidth = 2;
  chartContext.lineJoin = 'round';
  const drawLine = (points) => {
    chartContext.beginPath();
    chartContext.moveTo(...points[0]);
    points.slice(1).forEach((point) => chartContext.lineTo(...point));
  };

  for (const group of groups.filter((points) => points.length)) {
    drawLine(group);
    chartContext.lineTo(group.at(-1)[0], bottom);
    chartContext.lineTo(group[0][0], bottom);
    chartContext.closePath();
    chartContext.fillStyle = fill;
    chartContext.fill();
    drawLine(group);
    chartContext.strokeStyle = '#b49efa';
    chartContext.stroke();
  }

  // som: linha verde sem preenchimento, escala da direita (0..SOUND_MAX)
  const soundGroups = [[]];
  for (const point of soundPoints) {
    if (point) soundGroups.at(-1).push(point);
    else if (soundGroups.at(-1).length) soundGroups.push([]);
  }
  chartContext.lineWidth = 1.5;
  for (const group of soundGroups.filter((points) => points.length)) {
    drawLine(group);
    chartContext.strokeStyle = '#5fcf95';
    chartContext.stroke();
  }
  const latestSound = soundPoints.at(-1);
  if (latestSound) {
    chartContext.beginPath();
    chartContext.arc(...latestSound, 3, 0, 2 * Math.PI);
    chartContext.fillStyle = '#7fd6a8';
    chartContext.fill();
  }

  const latest = points.at(-1);
  if (latest) {
    chartContext.beginPath();
    chartContext.arc(...latest, 4, 0, 2 * Math.PI);
    chartContext.fillStyle = '#cdbaff';
    chartContext.fill();
  }
}

function beep() {
  if (!soundEnabled || audioContext?.state !== 'running') return;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;
  oscillator.frequency.value = 2700;
  gain.gain.setValueAtTime(.035, now);
  gain.gain.exponentialRampToValueAtTime(.001, now + .15);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + .15);
}

function saveSample(co2, sound = null) {
  history.push({ co2, sound });
  if (history.length > sampleLimit) history.shift();
  plotHistory();
}

function tick() {
  if (live) {
    const state = esp.estado;
    const lv = liveView();
    if (lv.ensOk) {
      reading.co2 = state.ens.e;
      reading.tvoc = state.ens.t;
    }
    reading.sound = state.nivel;
    render();
    saveSample(lv.ensOk ? reading.co2 : null, state.temMic ? reading.sound : null);
    return;
  }

  if (!powered) {
    saveSample(null);
    return;
  }

  seconds += 1;
  warmup = Math.max(0, warmup - 1);
  motionTicks = Math.max(0, motionTicks - 1);
  if (warmup === 0 && scenario !== 'vazia' && seconds % 8 === 0) motionTicks = 3;

  if (warmup === 0) {
    const target = scenarios[scenario];
    const wave = Math.sin(seconds * .8);
    reading.co2 = Math.round(reading.co2 * .66 + (target.co2 + wave * 9) * .34);
    reading.tvoc = Math.round(reading.tvoc * .62 + (target.tvoc + wave * 12) * .38);
    reading.sound = Math.round(reading.sound * .32 + (target.sound + wave * 85) * .68);
  }

  loudTicks = reading.sound >= SOUND_MAX * 18 / 20 ? loudTicks + 1 : 0;
  if (loudTicks >= 5) {
    beep();
    loudTicks = 0;
  }
  render();
  saveSample(reading.co2, reading.sound);
}

document.querySelector('.scenarios').addEventListener('change', (event) => {
  scenario = event.target.value;
  write('scenario-note', scenarios[scenario].note);
  if (warmup === 0 && powered) {
    motionTicks = scenario === 'vazia' ? 0 : 3;
    render();
  }
});

power.addEventListener('click', () => {
  powered = !powered;
  if (powered) {
    warmup = warmupTime;
    seconds = 0;
    reading = { co2: 400, tvoc: 0, sound: 193 };
  }
  motionTicks = 0;
  loudTicks = 0;
  render();
});

motion.addEventListener('click', () => {
  motionTicks = 4;
  render();
});

audio.addEventListener('click', async () => {
  if (soundEnabled) {
    soundEnabled = false;
  } else {
    audio.disabled = true;
    try {
      audioContext ??= new AudioContext();
      await audioContext.resume();
      soundEnabled = audioContext.state === 'running';
      if (!soundEnabled) throw new Error('Áudio suspenso');
    } catch {
      write('audio-state', 'indisponível');
      return;
    } finally {
      audio.disabled = false;
    }
  }
  audio.setAttribute('aria-pressed', String(soundEnabled));
  write('audio-state', soundEnabled ? 'ligado' : 'desligado');
});

new ResizeObserver(plotHistory).observe(chart);

// Conectar/Desconectar o ESP32 real
function setLive(connected) {
  live = connected;
  powered = true;
  warmup = connected ? 0 : warmupTime;
  seconds = 0;
  motionTicks = 0;
  loudTicks = 0;
  reading = { co2: 400, tvoc: 0, sound: connected ? 0 : 193 };
  history.length = 0;
  usb.setAttribute('aria-pressed', String(connected));
  write('usb-label', connected ? 'Desconectar ESP32' : 'Conectar ESP32 (USB)');
  document.querySelectorAll('.scenarios input').forEach((input) => { input.disabled = connected; });
  document.querySelector('#telemetry-source').textContent = connected
    ? 'Dados reais do ESP32 · via USB (115200 baud)'
    : 'Dados simulados · atualização a cada segundo';
  document.querySelector('#history-source').textContent = connected
    ? 'Últimos 30 segundos lidos do ESP32'
    : 'Últimos 30 segundos da simulação';
  write('scenario-note', connected
    ? 'Ao vivo: o display e as leituras mostram o que o ESP32 está medindo.'
    : scenarios[scenario].note);
  render();
  saveSample(connected ? null : reading.co2);
}

readouts['usb-label'] = document.getElementById('usb-label');
if (esp.suportado) {
  usb.addEventListener('click', () => (esp.conectado ? esp.desconectar() : esp.conectar()));
  esp.on('conexao', (connected, error) => {
    setLive(connected);
    if (error) write('scenario-note', `Não foi possível abrir a porta: ${error}. Feche o Serial Monitor e tente de novo.`);
  });
  esp.on('bipe', () => { if (live) beep(); });
  // o som chega a cada 500 ms; atualiza já, sem esperar o tick de 1 s
  setInterval(() => { if (live) { reading.sound = esp.estado.nivel; render(); } }, 250);
} else {
  usb.disabled = true;
  usb.title = esp.motivoIndisponivel();
}

render();
saveSample(reading.co2, reading.sound);
setInterval(tick, 1000);
