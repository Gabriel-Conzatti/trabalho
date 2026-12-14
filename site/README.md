# Site de apresentação do projeto

Site estático (HTML + CSS + JS, sem dependências) que explica como o firmware em `../src/main.cpp` funciona, em formato de slides.

- `index.html` — conteúdo dos slides
- `styles.css` — visual
- `app.js` — navegação (setas, espaço, swipe, `F` = tela cheia, `#N` na URL abre o slide N) e demos
- `simulador.js` — `TelaESP`, a réplica da tela 320×240 com a mesma lógica do firmware, e o simulador com controles
- `serial.js` — modo ao vivo (slide 20): conecta no ESP32 pela USB com a Web Serial (Chrome/Edge, 115200 baud), interpreta as linhas `MIC`, `ENS160`, `PIR` e `BUZZER` que o firmware já imprime e mostra na réplica da tela; botões Conectar/Desconectar e Reiniciar ESP32 (pulso no EN pelo RTS)

A Web Serial só funciona em HTTPS ou `localhost`, e a porta não pode estar aberta em outro programa (feche o Serial Monitor do PlatformIO).

## Testar localmente

```bash
cd site
python -m http.server 8080
# abra http://localhost:8080
```

## Publicação

Produção: https://esp.zhattiver.com

Os arquivos de deploy ficam em `../deploy/`:

- `docker-compose.yml` + `nginx.conf` — container `esp` (nginx) servindo esta pasta, sem portas publicadas, na rede `esp_proxy`;
- `Caddyfile.sites` — importa o Caddyfile do proxy existente (lynk / funil.zhattiver.com) sem alterá-lo e acrescenta `esp.zhattiver.com` (HTTPS automático);
- `lynk-compose.override.yaml` — copiado para `/opt/lynk/app/compose.override.yaml`; faz o proxy `app-web-1` carregar o `Caddyfile.sites` e entrar na rede `esp_proxy`;
- `deploy-esp.sh` — instala em `/opt/esp`, sobe o container, valida o Caddyfile, aplica o override e confere que funil e esp respondem 200 (desfaz o override se o funil cair).

Atualizar o site (no PC, na raiz do repositório):

```powershell
git archive --format=tar.gz -o esp-release.tar.gz HEAD site deploy
scp -i ~\.ssh\funil_vps_ed25519 esp-release.tar.gz deploy\deploy-esp.sh root@179.197.72.43:/tmp/
ssh -i ~\.ssh\funil_vps_ed25519 root@179.197.72.43 "bash /tmp/deploy-esp.sh /tmp/esp-release.tar.gz"
```

Desfazer: `rm /opt/lynk/app/compose.override.yaml && cd /opt/lynk/app && docker compose up -d --no-deps web`, depois `cd /opt/esp/deploy && docker compose down`.