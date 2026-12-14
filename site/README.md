# Site do projeto (AirSense)

Site estático (HTML + CSS + JS, sem dependências) com duas páginas que compartilham a conexão USB com o ESP32.

**`index.html` — AirSense** (página inicial)
- `style.css`, `modelo.js` — modelo 3D do protótipo, simulador por cenários, leituras, histórico de CO₂, fotos (`fotos/`) e equipe
- Botão **Conectar ESP32 (USB)** / **Desconectar ESP32**: com o ESP32 conectado, o display do modelo, os cartões de leitura e o histórico passam a mostrar os dados reais; ao desconectar volta para a simulação

**`apresentacao.html` — Como funciona** (slides sobre o `../src/main.cpp`)
- `styles.css` — visual
- `app.js` — navegação (setas, espaço, swipe, `F` = tela cheia, `#N` na URL abre o slide N) e demos
- `simulador.js` — `TelaESP`, a réplica da tela 320×240 com a mesma lógica do firmware, e o simulador com controles
- `serial.js` — slide 20 "ESP32 ao vivo pela USB": réplica da tela com os dados reais, log da serial, Conectar/Desconectar e Reiniciar ESP32 (pulso no EN pelo RTS)

**`esp-serial.js` — conexão compartilhada** (Web Serial, 115200 baud)
- Interpreta as linhas que o firmware já imprime: `MIC nivel=…`, `ENS160 eCO2=… TVOC=… AQI=… status=…`, `PIR …`, `BUZZER …`. O firmware não precisa de alteração.
- Só funciona no Chrome/Edge do computador, em HTTPS ou `localhost`, e a porta não pode estar aberta em outro programa (feche o Serial Monitor do PlatformIO).

`server.mjs` é um servidor local opcional (`node site/server.mjs`, porta 4173).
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