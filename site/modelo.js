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
  reuniao: { co2: 920, tvoc: 390, sound: 1240, note: 'Pessoas conversando e se movimentando na sala.' },
  abafada: { co2: 1680, tvoc: 2370, sound: 2450, note: 'Ventilação reduzida e ruído alto, com disparo do alerta.' },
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
let reading = { co2: 400, tvoc: 0, sound: 193 };
let audioContext;
let soundEnabled = false;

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
  const co2 = levelFor(reading.co2, [800, 1000, 1500]);
  const tvoc = levelFor(reading.tvoc, [220, 660, 2200]);
  const airLevel = Math.max(levels.indexOf(co2), levels.indexOf(tvoc));
  const airIndex = airLevel === 0 ? (reading.co2 < 580 && reading.tvoc < 110 ? 1 : 2) : airLevel + 2;
  const soundCount = Math.floor(reading.sound * soundSegments.length / 2600);
  const loud = soundCount > 17;
  const alert = loud ? levels[3] : levels[airLevel];
  const moving = powered && warmup === 0 && motionTicks > 0;
  const display = (value) => (powered ? value : '—');
  const displayTone = (tone) => (powered ? tone : 'off');

  viewer.dataset.power = powered ? 'on' : 'off';
  viewer.dataset.motion = String(moving);
  viewer.dataset.alert = displayTone(alert.tone);
  power.setAttribute('aria-pressed', String(powered));
  motion.disabled = !powered || warmup > 0;

  write('device-state', powered ? (warmup ? 'Inicializando' : 'Em operação') : 'Desligado');
  write('power-label', powered ? 'Ligado' : 'Desligado');
  write('co2', display(reading.co2));
  write('tvoc', display(reading.tvoc));
  write('aqi', display(airIndex));
  write('sound', display(reading.sound));
  write('co2-status', display(co2.label), displayTone(co2.tone));
  write('tvoc-status', display(tvoc.label), displayTone(tvoc.tone));
  write('aqi-status', display(warmup ? 'Estabilizando' : quality[airIndex - 1]), displayTone(levels[airLevel].tone));
  write('sound-status', display(loud ? 'Ruído alto' : (reading.sound > 400 ? 'Som detectado' : 'Silêncio')), displayTone(loud ? 'danger' : 'good'));

  write('lcd-co2', reading.co2);
  write('lcd-tvoc', reading.tvoc);
  write('lcd-co2-status', co2.label, co2.tone);
  write('lcd-tvoc-status', tvoc.label, tvoc.tone);
  write('lcd-pir', warmup ? `PIR iniciando ${warmup}s` : (moving ? 'Movimento!' : 'Sem movimento'));
  write('lcd-aqi-status', warmup ? 'Estabilizando' : `${airIndex} · ${quality[airIndex - 1]}`);
  write('lcd-sound', `${loud ? 'Alerta' : 'Nível'} ${reading.sound}`);
  showSegments(airSegments, airIndex, () => levels[airLevel].tone);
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
  const right = width - 14;
  const top = 12;
  const bottom = height - 23;
  const xFor = (index) => left + (right - left) * index / (sampleLimit - 1);
  const yFor = (value) => bottom - (bottom - top) * value / 2000;
  chartContext.font = '11px ui-monospace, monospace';
  chartContext.fillStyle = '#a3a8bf';
  chartContext.strokeStyle = '#282942';
  chartContext.textAlign = 'right';
  chartContext.textBaseline = 'middle';

  for (const value of [2000, 1500, 1000, 500, 0]) {
    const y = yFor(value);
    chartContext.fillText(String(value), left - 9, y);
    chartContext.beginPath();
    chartContext.moveTo(left, y);
    chartContext.lineTo(right, y);
    chartContext.stroke();
  }

  chartContext.textBaseline = 'alphabetic';
  chartContext.textAlign = 'left';
  chartContext.fillText('−30 s', left, height - 4);
  chartContext.textAlign = 'right';
  chartContext.fillText('Agora', right, height - 4);

  const points = history.map((value, index) => (
    value === null ? null : [xFor(sampleLimit - history.length + index), yFor(value)]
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

function saveSample(value) {
  history.push(value);
  if (history.length > sampleLimit) history.shift();
  plotHistory();
}

function tick() {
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

  loudTicks = reading.sound >= 2340 ? loudTicks + 1 : 0;
  if (loudTicks >= 5) {
    beep();
    loudTicks = 0;
  }
  render();
  saveSample(reading.co2);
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
render();
saveSample(reading.co2);
setInterval(tick, 1000);
