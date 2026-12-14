#include <Arduino.h>
#include <TFT_eSPI.h>

namespace {
TFT_eSPI tela;

struct Etapa {
  uint16_t fundo;
  uint16_t texto;
  const char* nome;
};

constexpr Etapa etapas[] = {
    {TFT_RED, TFT_WHITE, "VERMELHO"},
    {TFT_GREEN, TFT_BLACK, "VERDE"},
    {TFT_BLUE, TFT_WHITE, "AZUL"},
};
}

void setup() {
  Serial.begin(115200);
  // Mantem LCD_RD alto durante todo o teste de escrita.
  tela.init();
  tela.setRotation(1);
  tela.setTextDatum(MC_DATUM);
  Serial.println("Teste TFT paralelo de 8 bits - ILI9341 presumido");
}

void loop() {
  for (const Etapa& etapa : etapas) {
    tela.fillScreen(etapa.fundo);
    tela.setTextColor(etapa.texto, etapa.fundo);
    tela.drawString(etapa.nome, tela.width() / 2, tela.height() / 2, 4);
    Serial.printf("Comando de tela enviado: %s\n", etapa.nome);
    delay(1500);
  }
}
