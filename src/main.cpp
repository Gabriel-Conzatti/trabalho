#include <Arduino.h>
#include <TFT_eSPI.h>

TFT_eSPI tft;

// Reinicia a tela a cada ciclo para que ela funcione mesmo se a ligacao for corrigida com o ESP32 ligado.
const uint16_t CORES[] = {TFT_RED, TFT_GREEN, TFT_BLUE, TFT_BLACK};
uint8_t ciclo = 0;

void setup() {
  Serial.begin(115200);
}

void loop() {
  uint16_t fundo = CORES[ciclo % 4];
  tft.init();
  tft.setRotation(1);
  tft.fillScreen(fundo);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TFT_WHITE, fundo);
  tft.drawString("Oi", tft.width() / 2, tft.height() / 2, 4);
  Serial.printf("Teste TFT: ciclo %u, Oi desenhado\n", ciclo);
  ciclo++;
  delay(2000);
}
