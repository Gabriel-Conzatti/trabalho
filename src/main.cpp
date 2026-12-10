#include <Arduino.h>
#include <TFT_eSPI.h>
#include <Wire.h>

// Microfone MAX9814: OUT -> GPIO15, VCC -> 3V3, GND -> GND.
// Mostra a forma de onda (osciloscopio) na tela, centrada na media do sinal.

TFT_eSPI tft = TFT_eSPI();

const uint8_t PINO_MIC = 36;  // VP
const uint8_t PINO_SDA = 15, PINO_SCL = 2;  // sensor de CO2 (I2C)
const int LIMITE_SOM = 400;   // pico-a-pico acima disso = "som detectado"
const int ESCALA = 1200;      // variacao ADC que ocupa meia altura da area (menor = mais zoom)
const int ATRASO_US = 60;     // intervalo entre amostras (~ janela de 40 ms)

const int WY = 54, WH = 100;  // area da onda
const int TEXTO_Y = 218;
const int ENS_Y = 164;        // leituras do sensor de CO2
uint8_t ensAddr = 0;          // 0 = nao encontrado

bool ensLer(uint8_t reg, uint8_t* buf, uint8_t n) {
  Wire.beginTransmission(ensAddr);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom(ensAddr, n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

bool ensEscrever(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(ensAddr);
  Wire.write(reg);
  Wire.write(val);
  return Wire.endTransmission() == 0;
}

void ensIniciar() {
  uint8_t id[2];
  if (!ensLer(0x00, id, 2) || id[0] != 0x60 || id[1] != 0x01) {
    Serial.println("ENS160: PART_ID invalido");
    ensAddr = 0;
    return;
  }
  ensEscrever(0x10, 0x02);  // modo standard
  Serial.println("ENS160 OK (modo standard)");
}

void ensMostrar() {
  static uint32_t ultimo = 0;
  if (millis() - ultimo < 1000) return;
  ultimo = millis();
  char txt[64];
  tft.setTextDatum(TL_DATUM);
  if (!ensAddr) {
    tft.setTextColor(TFT_RED, TFT_BLACK);
    tft.drawString("CO2: sensor nao encontrado       ", 6, ENS_Y, 2);
    return;
  }
  uint8_t st, aqi, tvoc[2], eco2[2];
  if (!ensLer(0x20, &st, 1) || !ensLer(0x21, &aqi, 1) ||
      !ensLer(0x22, tvoc, 2) || !ensLer(0x24, eco2, 2)) {
    tft.setTextColor(TFT_RED, TFT_BLACK);
    tft.drawString("CO2: erro de leitura I2C         ", 6, ENS_Y, 2);
    return;
  }
  int validade = (st >> 2) & 3;
  const char* v[] = {"ok", "aquecendo", "inicial", "invalido"};
  int e = eco2[0] | (eco2[1] << 8), t = tvoc[0] | (tvoc[1] << 8);
  tft.setTextColor(validade == 0 ? TFT_YELLOW : TFT_ORANGE, TFT_BLACK);
  snprintf(txt, sizeof(txt), "eCO2:%5d ppm  TVOC:%4d ppb   ", e, t);
  tft.drawString(txt, 6, ENS_Y, 2);
  snprintf(txt, sizeof(txt), "AQI:%d  status: %-10s       ", aqi & 7, v[validade]);
  tft.drawString(txt, 6, ENS_Y + 20, 2);
  Serial.printf("ENS160 eCO2=%d TVOC=%d AQI=%d status=%s\n", e, t, aqi & 7, v[validade]);
}
const int MAX_W = 480;

int W;
int amostras[MAX_W];
int yAtual[MAX_W];
int yAnterior[MAX_W];
bool temAnterior = false;

void desenharFixo() {
  tft.fillScreen(TFT_BLACK);
  tft.setTextDatum(TC_DATUM);
  tft.setTextColor(TFT_CYAN, TFT_BLACK);
  tft.drawString("Teste dos Sensores", tft.width() / 2, 4, 4);
  tft.drawRect(0, WY - 1, W, WH + 2, TFT_DARKGREY);
}

void desenharOnda(int media) {
  const int centro = WY + WH / 2;
  for (int x = 0; x < W; x++) {
    int y = centro - (amostras[x] - media) * (WH / 2) / ESCALA;
    yAtual[x] = constrain(y, WY + 1, WY + WH - 2);
  }
  if (temAnterior) {
    for (int x = 1; x < W; x++) {
      tft.drawLine(x - 1, yAnterior[x - 1], x, yAnterior[x], TFT_BLACK);
    }
  }
  tft.drawFastHLine(1, centro, W - 2, 0x2104);
  for (int x = 1; x < W; x++) {
    tft.drawLine(x - 1, yAtual[x - 1], x, yAtual[x], TFT_GREEN);
  }
  memcpy(yAnterior, yAtual, sizeof(int) * W);
  temAnterior = true;
}

void desenharTexto(int pp, int media) {
  bool som = pp > LIMITE_SOM;
  char txt[48];
  tft.setTextDatum(TL_DATUM);
  tft.setTextColor(som ? TFT_GREEN : TFT_LIGHTGREY, TFT_BLACK);
  snprintf(txt, sizeof(txt), "%-9s pp:%4d media:%4d  ", som ? "SOM!" : "silencio", pp, media);
  tft.drawString(txt, 6, TEXTO_Y, 2);
}

void setup() {
  Serial.begin(115200);
  delay(300);

  analogSetPinAttenuation(PINO_MIC, ADC_11db);
  pinMode(PINO_MIC, INPUT);

  tft.init();
  tft.setRotation(1);
  W = min((int)tft.width(), MAX_W);
  desenharFixo();
  Serial.println("== Microfone MAX9814 no GPIO36 ==");

  Wire.begin(PINO_SDA, PINO_SCL);
  char achados[48] = "I2C:";
  int total = 0;
  for (uint8_t a = 1; a < 127; a++) {
    Wire.beginTransmission(a);
    if (Wire.endTransmission() == 0) {
      Serial.printf("I2C achou 0x%02X\n", a);
      size_t l = strlen(achados);
      snprintf(achados + l, sizeof(achados) - l, " 0x%02X", a);
      total++;
    }
  }
  if (!total) strcat(achados, " nenhum");
  Serial.println(achados);
  tft.setTextDatum(TL_DATUM);
  tft.setTextColor(total ? TFT_GREEN : TFT_RED, TFT_BLACK);
  tft.drawString(achados, 6, 34, 2);

  Wire.beginTransmission(0x52);
  if (Wire.endTransmission() == 0) ensAddr = 0x52;
  else {
    Wire.beginTransmission(0x53);
    if (Wire.endTransmission() == 0) ensAddr = 0x53;
  }
  if (ensAddr) ensIniciar();
}

void loop() {
  int minimo = 4095, maximo = 0;
  long soma = 0;

  for (int x = 0; x < W; x++) {
    int v = analogRead(PINO_MIC);
    amostras[x] = v;
    if (v < minimo) minimo = v;
    if (v > maximo) maximo = v;
    soma += v;
    delayMicroseconds(ATRASO_US);
  }

  int media = soma / W;
  int pp = maximo - minimo;
  desenharOnda(media);
  desenharTexto(pp, media);
  ensMostrar();
  Serial.printf("pp=%d media=%d min=%d max=%d\n", pp, media, minimo, maximo);
}
