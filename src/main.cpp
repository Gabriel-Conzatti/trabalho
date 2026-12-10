#include <Arduino.h>
#include <TFT_eSPI.h>

TFT_eSPI tft;

void setup() {
  Serial.begin(115200);
  tft.init();
  tft.setRotation(1);
  tft.fillScreen(TFT_BLACK);
  tft.setTextDatum(MC_DATUM);
  tft.setTextColor(TFT_WHITE, TFT_BLACK);
  tft.drawString("Oi", tft.width() / 2, tft.height() / 2, 4);
  Serial.println("Teste TFT: comando para desenhar Oi enviado");
}

void loop() {
  delay(1000);
}
