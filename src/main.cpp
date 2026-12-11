#include <Arduino.h>
#include <TFT_eSPI.h>
#include <Wire.h>

// Microfone MAX9814: OUT -> GPIO34, VDD -> 3V3, GND -> GND (GAIN e A/R livres).
// Sensor ENS160 (I2C): SDA -> GPIO33, SCL -> GPIO22, VIN -> 3V3, GND -> GND.
// Sensor PIR: OUT -> GPIO35, VCC -> VIN (5V), GND -> GND.
// Buzzer: + -> VIN (5V), - -> coletor do transistor; emissor -> GND; base -> GPIO13 via 1 kOhm.
// Pinagem da tela: ver platformio.ini.

TFT_eSPI tft;

const uint8_t PINO_MIC = 34;
const uint8_t PINO_PIR = 35;
const uint32_t PIR_AQUECIMENTO_MS = 30000;  // o PIR da leituras falsas logo apos ligar
const uint8_t PINO_BUZZER = 13, BUZZER_CANAL = 0;
const uint32_t BUZZER_FREQ = 2700;           // Hz
const uint32_t BIPE_MS = 150;
const uint32_t ALTO_PARA_BIPAR_MS = 5000;    // som precisa ficar no vermelho por esse tempo para bipar
const uint32_t ALTO_TOLERANCIA_MS = 1000;    // quedas curtas abaixo do vermelho nao zeram a contagem
const uint8_t PINO_SDA = 33, PINO_SCL = 22;
const int LIMITE_SOM = 400;   // nivel acima disso = "som detectado"
const int PP_MAX = 2600;      // nivel que enche a barra (maior = menos sensivel)
const float SUAVIZACAO = 0.1f; // media do nivel: menor = menos sensivel a picos rapidos
const int AMOSTRAS = 400;     // ~30 ms de audio por leitura

// Paleta
const uint16_t FUNDO = TFT_BLACK;
const uint16_t CARTAO = 0x18E3;
const uint16_t TOPO = 0x0193;
const uint16_t ROTULO = 0xAD55;
const uint16_t VERDE = 0x07E8, LIMA = 0x97E0, AMARELO = 0xFFE0, LARANJA = 0xFC60, VERMELHO = 0xF8A2;
const uint16_t APAGADO = 0x2945;

// Layout para 320x240 (rotacao 1)
const int CO2_X = 4, TVOC_X = 162, CARD_Y = 34, CARD_W = 154, CARD_H = 100;
const int AQI_Y = 138, AQI_H = 44;
const int SOM_Y = 186, SOM_H = 50;
const int SEG_N = 20, SEG_X = 12, SEG_PASSO = 15, SEG_W = 13, SEG_Y = 210, SEG_H = 18;
const int SEG_AMARELO = SEG_N * 6 / 10, SEG_VERMELHO = SEG_N * 85 / 100;  // indice do 1o segmento de cada cor

uint8_t ensAddr = 0;  // 0 = nao encontrado

struct Nivel { const char* nome; uint16_t cor; };

Nivel nivelCO2(int ppm) {
  if (ppm < 800) return {"Bom", VERDE};
  if (ppm < 1000) return {"Moderado", AMARELO};
  if (ppm < 1500) return {"Ruim", LARANJA};
  return {"Muito ruim", VERMELHO};
}

Nivel nivelTVOC(int ppb) {
  if (ppb < 220) return {"Bom", VERDE};
  if (ppb < 660) return {"Moderado", AMARELO};
  if (ppb < 2200) return {"Ruim", LARANJA};
  return {"Muito ruim", VERMELHO};
}

Nivel nivelAQI(int aqi) {
  const Nivel n[] = {{"Excelente", VERDE}, {"Bom", LIMA}, {"Moderado", AMARELO},
                     {"Ruim", LARANJA}, {"Insalubre", VERMELHO}};
  return n[constrain(aqi, 1, 5) - 1];
}

uint16_t corSegmento(int i) {
  if (i < SEG_AMARELO) return VERDE;
  if (i < SEG_VERMELHO) return AMARELO;
  return VERMELHO;
}

int segmentosSom(int pp) {
  return constrain((long)pp * SEG_N / PP_MAX, 0, SEG_N);
}

// ---------- Buzzer ----------

uint32_t bipeInicio = 0;
bool bipeTocando = false;
uint32_t altoDesde = 0;   // 0 = som fora do vermelho

void bipar() {
  ledcWriteTone(BUZZER_CANAL, BUZZER_FREQ);
  bipeInicio = millis();
  bipeTocando = true;
  Serial.println("BUZZER bipe: som alto por mais de 5 s");
}

void atualizarBuzzer() {
  if (bipeTocando && millis() - bipeInicio >= BIPE_MS) {
    ledcWrite(BUZZER_CANAL, 0);
    bipeTocando = false;
  }
}

void verificarAlarmeSom(int nivel) {
  static uint32_t ultimoAlto = 0;
  uint32_t agora = millis();
  if (segmentosSom(nivel) > SEG_VERMELHO) {
    if (!altoDesde) altoDesde = agora;
    ultimoAlto = agora;
  } else if (altoDesde && agora - ultimoAlto > ALTO_TOLERANCIA_MS) {
    altoDesde = 0;
  }
  if (altoDesde && agora - altoDesde >= ALTO_PARA_BIPAR_MS) {
    bipar();
    altoDesde = agora;  // se continuar alto, bipa de novo apos mais 5 s
  }
}

// ---------- ENS160 ----------

bool ensLer(uint8_t reg, uint8_t* buf, uint8_t n) {
  Wire.beginTransmission(ensAddr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ensAddr, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

void ensIniciar() {
  ensAddr = 0;
  for (uint8_t a : {0x52, 0x53}) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { ensAddr = a; break; }
  }
  uint8_t id[2];
  if (!ensAddr || !ensLer(0x00, id, 2) || id[0] != 0x60 || id[1] != 0x01) {
    Serial.println("ENS160 nao encontrado");
    ensAddr = 0;
    return;
  }
  Wire.beginTransmission(ensAddr);
  Wire.write(0x10);
  Wire.write(0x02);  // modo standard
  Wire.endTransmission();
  Serial.printf("ENS160 OK em 0x%02X\n", ensAddr);
}

void escanearI2C() {
  Serial.print("I2C:");
  int total = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) { Serial.printf(" 0x%02X", a); total++; }
  }
  Serial.println(total ? "" : " nenhum");
}

// ---------- Desenho ----------

void texto(const char* s, int x, int y, uint8_t datum, uint16_t cor, uint16_t fundo, int fonte, int padding = 0) {
  tft.setTextDatum(datum);
  tft.setTextColor(cor, fundo);
  tft.setTextPadding(padding);
  tft.drawString(s, x, y, fonte);
  tft.setTextPadding(0);
}

void desenharFixo() {
  tft.fillScreen(FUNDO);

  tft.fillRect(0, 0, tft.width(), 30, TOPO);
  texto("Ambiente", 8, 15, ML_DATUM, TFT_WHITE, TOPO, 4);

  tft.fillRoundRect(CO2_X, CARD_Y, CARD_W, CARD_H, 8, CARTAO);
  texto("CO2", CO2_X + 8, CARD_Y + 6, TL_DATUM, ROTULO, CARTAO, 2);
  texto("ppm", CO2_X + CARD_W - 8, CARD_Y + 6, TR_DATUM, ROTULO, CARTAO, 2);

  tft.fillRoundRect(TVOC_X, CARD_Y, CARD_W, CARD_H, 8, CARTAO);
  texto("TVOC", TVOC_X + 8, CARD_Y + 6, TL_DATUM, ROTULO, CARTAO, 2);
  texto("ppb", TVOC_X + CARD_W - 8, CARD_Y + 6, TR_DATUM, ROTULO, CARTAO, 2);

  tft.fillRoundRect(4, AQI_Y, 312, AQI_H, 8, CARTAO);
  texto("Qualidade do ar", 12, AQI_Y + 4, TL_DATUM, ROTULO, CARTAO, 2);

  tft.fillRoundRect(4, SOM_Y, 312, SOM_H, 8, CARTAO);
  texto("Som ambiente", 12, SOM_Y + 4, TL_DATUM, ROTULO, CARTAO, 2);
  for (int i = 0; i < SEG_N; i++) {
    tft.fillRect(SEG_X + i * SEG_PASSO, SEG_Y, SEG_W, SEG_H, APAGADO);
  }
}

void desenharValor(int x, int valor, bool valido, Nivel n) {
  char num[8];
  if (valido) snprintf(num, sizeof(num), "%d", valor);
  else strcpy(num, "--");
  int cx = x + CARD_W / 2;
  // A fonte 6 (48 px) so cabe 4 digitos no cartao; acima disso usa a fonte 4.
  int fonte = (valido && valor >= 10000) ? 4 : 6;
  static int fonteAnterior[2] = {0, 0};
  int &anterior = fonteAnterior[x == CO2_X ? 0 : 1];
  if (fonte != anterior) {
    tft.fillRect(x + 6, CARD_Y + 26, CARD_W - 12, 50, CARTAO);  // evita sobras ao trocar o tamanho
    anterior = fonte;
  }
  texto(num, cx, CARD_Y + 54, MC_DATUM, valido ? TFT_WHITE : ROTULO, CARTAO, fonte, CARD_W - 12);
  tft.fillRoundRect(x + 20, CARD_Y + CARD_H - 24, CARD_W - 40, 18, 9, valido ? n.cor : APAGADO);
  texto(valido ? n.nome : "sem dados", cx, CARD_Y + CARD_H - 15, MC_DATUM, TFT_BLACK,
        valido ? n.cor : APAGADO, 2);
}

void desenharAQI(int aqi, const char* status, uint16_t corStatus) {
  for (int i = 0; i < 5; i++) {
    uint16_t cor = (aqi > 0 && i < aqi) ? nivelAQI(i + 1).cor : APAGADO;
    tft.fillRoundRect(12 + i * 38, AQI_Y + 22, 34, 14, 4, cor);
  }
  char txt[16];
  if (aqi > 0) snprintf(txt, sizeof(txt), "%d - %s", aqi, nivelAQI(aqi).nome);
  else strcpy(txt, "--");
  texto(txt, 308, AQI_Y + 29, MR_DATUM, aqi > 0 ? nivelAQI(aqi).cor : ROTULO, CARTAO, 2, 110);
  texto(status, 308, AQI_Y + 4, TR_DATUM, corStatus, CARTAO, 2, 150);
}

void desenharSom(int pp) {
  static int segAnterior = -1;
  static int somAnterior = -1;
  static uint32_t ultimoNumero = 0;

  int seg = segmentosSom(pp);
  if (seg != segAnterior) {
    for (int i = 0; i < SEG_N; i++) {
      bool aceso = i < seg, antes = i < segAnterior;
      if (segAnterior < 0 || aceso != antes) {
        tft.fillRect(SEG_X + i * SEG_PASSO, SEG_Y, SEG_W, SEG_H, aceso ? corSegmento(i) : APAGADO);
      }
    }
    segAnterior = seg;
  }

  int som = altoDesde ? 2 : (pp > LIMITE_SOM ? 1 : 0);
  char rotulo[16];
  if (som == 2) snprintf(rotulo, sizeof(rotulo), "ALTO %lus", (unsigned long)((millis() - altoDesde) / 1000));
  else strcpy(rotulo, som ? "SOM!" : "Silencio");
  static char rotuloAnterior[16] = "";
  if (som != somAnterior || strcmp(rotulo, rotuloAnterior)) {
    const uint16_t cores[] = {APAGADO, VERDE, VERMELHO};
    if (som != somAnterior) tft.fillRoundRect(226, SOM_Y + 3, 84, 18, 9, cores[som]);
    texto(rotulo, 268, SOM_Y + 12, MC_DATUM, som ? TFT_BLACK : TFT_WHITE, cores[som], 2, 70);
    strcpy(rotuloAnterior, rotulo);
    somAnterior = som;
  }

  if (millis() - ultimoNumero >= 250) {
    ultimoNumero = millis();
    char txt[16];
    snprintf(txt, sizeof(txt), "nivel %d", pp);
    texto(txt, 218, SOM_Y + 12, MR_DATUM, ROTULO, CARTAO, 2, 90);
  }
}

void lerPIR() {
  static uint32_t ultimo = 0;
  static uint32_t ultimoMovimento = 0;
  static bool jaDetectou = false;
  static int estadoAnterior = -1;
  if (ultimo && millis() - ultimo < 250) return;
  ultimo = millis();

  bool aquecendo = millis() < PIR_AQUECIMENTO_MS;
  bool movimento = !aquecendo && digitalRead(PINO_PIR) == HIGH;
  if (movimento) { ultimoMovimento = millis(); jaDetectou = true; }

  int estado = aquecendo ? 0 : (movimento ? 1 : 2);
  if (estado != estadoAnterior) {
    const char* nomes[] = {"aquecendo", "MOVIMENTO", "sem movimento"};
    Serial.printf("PIR %s\n", nomes[estado]);
  }

  char txt[24];
  uint16_t cor;
  if (aquecendo) {
    snprintf(txt, sizeof(txt), "PIR iniciando %lus", (unsigned long)((PIR_AQUECIMENTO_MS - millis()) / 1000 + 1));
    cor = APAGADO;
  } else if (movimento) {
    strcpy(txt, "MOVIMENTO!");
    cor = LARANJA;
  } else if (jaDetectou) {
    uint32_t s = (millis() - ultimoMovimento) / 1000;
    if (s < 60) snprintf(txt, sizeof(txt), "parado ha %lus", (unsigned long)s);
    else snprintf(txt, sizeof(txt), "parado ha %lum", (unsigned long)(s / 60));
    cor = APAGADO;
  } else {
    strcpy(txt, "sem movimento");
    cor = APAGADO;
  }

  if (estado != estadoAnterior) tft.fillRoundRect(164, 4, 152, 22, 11, cor);
  texto(txt, 240, 15, MC_DATUM, movimento ? TFT_BLACK : TFT_WHITE, cor, 2, 140);
  estadoAnterior = estado;
}

// ---------- Leituras ----------

void lerMicrofone() {
  int minimo = 4095, maximo = 0;
  for (int i = 0; i < AMOSTRAS; i++) {
    int v = analogRead(PINO_MIC);
    if (v < minimo) minimo = v;
    if (v > maximo) maximo = v;
    delayMicroseconds(60);
  }
  int pp = maximo - minimo;
  static float media = 0;
  media += (pp - media) * SUAVIZACAO;
  int nivel = (int)media;
  verificarAlarmeSom(nivel);
  desenharSom(nivel);

  static uint32_t ultimoLog = 0;
  if (millis() - ultimoLog >= 500) {
    ultimoLog = millis();
    Serial.printf("MIC nivel=%d pp=%d %s\n", nivel, pp,
                  altoDesde ? "ALTO" : (nivel > LIMITE_SOM ? "SOM" : "silencio"));
  }
}

void lerCO2() {
  static uint32_t ultimo = 0;
  if (ultimo && millis() - ultimo < 1000) return;
  ultimo = millis();

  static uint32_t ultimaBusca = 0;
  if (!ensAddr && millis() - ultimaBusca >= 5000) {
    ultimaBusca = millis();
    ensIniciar();
  }

  uint8_t st, aqi, tvoc[2], eco2[2];
  bool ok = ensAddr && ensLer(0x20, &st, 1) && ensLer(0x21, &aqi, 1) &&
            ensLer(0x22, tvoc, 2) && ensLer(0x24, eco2, 2);
  static uint8_t falhas = 0;
  if (ok) falhas = 0;
  else if (ensAddr && ++falhas >= 5) { ensAddr = 0; falhas = 0; }  // reconecta apos 5 s de erro
  if (!ok) {
    const char* erro = ensAddr ? "erro de leitura" : "sensor ausente";
    desenharValor(CO2_X, 0, false, {});
    desenharValor(TVOC_X, 0, false, {});
    desenharAQI(0, erro, VERMELHO);
    Serial.printf("ENS160 %s\n", erro);
    return;
  }

  const char* estados[] = {"leitura ok", "aquecendo...", "estabilizando", "invalido"};
  const uint16_t coresEstado[] = {VERDE, LARANJA, AMARELO, VERMELHO};
  int validade = (st >> 2) & 3;
  int e = eco2[0] | (eco2[1] << 8), t = tvoc[0] | (tvoc[1] << 8);
  int indice = aqi & 7;
  bool valido = validade != 3;

  desenharValor(CO2_X, e, valido, nivelCO2(e));
  desenharValor(TVOC_X, t, valido, nivelTVOC(t));
  desenharAQI(valido ? indice : 0, estados[validade], coresEstado[validade]);
  Serial.printf("ENS160 eCO2=%d TVOC=%d AQI=%d status=%s\n", e, t, indice, estados[validade]);
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("== Tela + MAX9814 (GPIO34) + ENS160 (I2C 33/22) + PIR (GPIO35) + buzzer (GPIO13) ==");

  analogSetPinAttenuation(PINO_MIC, ADC_11db);
  pinMode(PINO_PIR, INPUT);
  ledcSetup(BUZZER_CANAL, BUZZER_FREQ, 8);
  ledcAttachPin(PINO_BUZZER, BUZZER_CANAL);
  ledcWrite(BUZZER_CANAL, 0);

  Wire.begin(PINO_SDA, PINO_SCL);
  escanearI2C();
  ensIniciar();

  tft.init();
  tft.setRotation(1);
  desenharFixo();
}

void loop() {
  lerMicrofone();
  atualizarBuzzer();
  lerCO2();
  lerPIR();
}
