#include <Arduino.h>
#include <TFT_eSPI.h>

// Dois sensores infravermelhos frente a frente.
// O ESP32 liga o emissor (pino EN) de um sensor e confere se o
// receptor (pino OUT) do outro sensor captou o sinal.

TFT_eSPI tft = TFT_eSPI();

struct SensorIR {
  const char* nome;
  uint8_t pinOut;  // saida do sensor (LOW = recebendo infravermelho)
  uint8_t pinEn;   // liga/desliga o emissor do sensor
};

SensorIR sensores[2] = {
  {"34", 34, 4},  // Sensor 34: OUT -> D34, EN -> D4
  {"35", 35, 5},  // Sensor 35: OUT -> D35, EN -> D5
};

const uint32_t INTERVALO_MS = 2000;  // tempo entre cada envio
const uint32_t TEMPO_SINAL_MS = 100; // quanto tempo o emissor fica ligado

uint8_t nivelLigado = HIGH;  // detectado automaticamente no setup
uint32_t acertos[2] = {0, 0};
uint32_t envios[2] = {0, 0};

void emissor(int i, bool ligado) {
  digitalWrite(sensores[i].pinEn, ligado ? nivelLigado : !nivelLigado);
}

// Le o OUT varias vezes e retorna true se a maioria das leituras for LOW
bool recebendo(int i) {
  int baixos = 0;
  for (int n = 0; n < 10; n++) {
    if (digitalRead(sensores[i].pinOut) == LOW) baixos++;
    delay(2);
  }
  return baixos >= 6;
}

int quantosRecebem(uint8_t nivelEN) {
  digitalWrite(sensores[0].pinEn, nivelEN);
  digitalWrite(sensores[1].pinEn, nivelEN);
  delay(150);
  return (recebendo(0) ? 1 : 0) + (recebendo(1) ? 1 : 0);
}

// Descobre se o EN liga o emissor com HIGH ou com LOW
void detectarNivelEN() {
  int comHigh = quantosRecebem(HIGH);
  int comLow = quantosRecebem(LOW);
  Serial.printf("Deteccao EN: recebendo com HIGH=%d, com LOW=%d\n", comHigh, comLow);
  if (comLow > comHigh) {
    nivelLigado = LOW;
  } else {
    nivelLigado = HIGH;
  }
  if (comHigh == comLow) {
    Serial.println("Aviso: nao deu pra detectar o EN (sensores alinhados? jumper do EN removido?). Usando HIGH.");
  }
  Serial.printf("Emissor liga com EN = %s\n", nivelLigado == HIGH ? "HIGH" : "LOW");
}

void desenharTitulo() {
  tft.fillScreen(TFT_BLACK);
  tft.setTextDatum(TC_DATUM);
  tft.setTextColor(TFT_CYAN, TFT_BLACK);
  tft.drawString("Teste Infravermelho", tft.width() / 2, 12, 4);
  tft.drawFastHLine(10, 45, tft.width() - 20, TFT_DARKGREY);
}

void desenharLinha(int y, const String& texto, uint16_t cor) {
  tft.fillRect(0, y - 16, tft.width(), 34, TFT_BLACK);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(cor, TFT_BLACK);
  tft.drawString(texto, tft.width() / 2, y, 4);
}

void desenharPlacar() {
  char txt[64];
  snprintf(txt, sizeof(txt), "%s -> %s: %lu/%lu      %s -> %s: %lu/%lu",
           sensores[0].nome, sensores[1].nome,
           (unsigned long)acertos[0], (unsigned long)envios[0],
           sensores[1].nome, sensores[0].nome,
           (unsigned long)acertos[1], (unsigned long)envios[1]);
  tft.fillRect(0, 200, tft.width(), 30, TFT_BLACK);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TFT_LIGHTGREY, TFT_BLACK);
  tft.drawString(txt, tft.width() / 2, 215, 2);
}

void enviar(int de, int para) {
  const char* nomeDe = sensores[de].nome;
  const char* nomePara = sensores[para].nome;

  // Garante os dois emissores desligados e ve se o receptor esta quieto
  emissor(0, false);
  emissor(1, false);
  delay(50);
  bool jaRecebia = recebendo(para);

  desenharLinha(95, String("Sensor ") + nomeDe + " mandou pro " + nomePara, TFT_YELLOW);
  desenharLinha(145, "...", TFT_DARKGREY);

  emissor(de, true);
  delay(TEMPO_SINAL_MS);
  bool recebeu = recebendo(para);
  emissor(de, false);

  envios[de]++;
  delay(300);  // so pra dar tempo de ler a tela

  if (jaRecebia) {
    desenharLinha(145, String("Sensor ") + nomePara + ": interferencia", TFT_ORANGE);
    Serial.printf("Sensor %s ja recebia sinal antes do envio (luz/obstaculo?)\n", nomePara);
  } else if (recebeu) {
    acertos[de]++;
    desenharLinha(145, String("Sensor ") + nomePara + " recebeu!", TFT_GREEN);
    Serial.printf("Sensor %s mandou pro %s -> %s recebeu\n", nomeDe, nomePara, nomePara);
  } else {
    desenharLinha(145, String("Sensor ") + nomePara + " nao recebeu", TFT_RED);
    Serial.printf("Sensor %s mandou pro %s -> %s NAO recebeu\n", nomeDe, nomePara, nomePara);
  }
  desenharPlacar();
}

void setup() {
  Serial.begin(115200);
  delay(300);

  for (int i = 0; i < 2; i++) {
    pinMode(sensores[i].pinEn, OUTPUT);
    pinMode(sensores[i].pinOut, INPUT);  // GPIO34/35 nao tem pull-up interno, o modulo ja tem
  }

  tft.init();
  tft.setRotation(1);
  desenharTitulo();
  desenharLinha(120, "Iniciando...", TFT_WHITE);

  detectarNivelEN();
  emissor(0, false);
  emissor(1, false);

  desenharTitulo();
  desenharPlacar();
}

void loop() {
  enviar(0, 1);  // 1 manda pro 2
  delay(INTERVALO_MS);
  enviar(1, 0);  // 2 manda pro 1
  delay(INTERVALO_MS);
}
