#!/bin/bash
# Publica o site em esp.zhattiver.com. Uso: deploy-esp.sh /tmp/esp-release.tar.gz
set -euo pipefail

PKG="$1"
BASE=/opt/esp
LYNK=/opt/lynk/app
OVR="$LYNK/compose.override.yaml"
TS=$(date +%Y%m%d-%H%M%S)

echo "== 1. Arquivos em $BASE"
NEW="$BASE.new-$TS"
mkdir -p "$NEW"
tar -xzf "$PKG" -C "$NEW"
test -f "$NEW/site/index.html"
test -f "$NEW/deploy/Caddyfile.sites"
if [ -d "$BASE" ]; then mv "$BASE" "$BASE.bak-$TS"; fi
mv "$NEW" "$BASE"

echo "== 2. Rede e container esp"
docker network inspect esp_proxy >/dev/null 2>&1 || docker network create esp_proxy
cd "$BASE/deploy"
# recria sempre: o bind mount ficaria preso a pasta antiga (renomeada para .bak)
docker compose up -d --force-recreate
for i in $(seq 1 20); do
  st=$(docker inspect esp --format '{{.State.Health.Status}}')
  [ "$st" = healthy ] && break
  sleep 2
done
echo "esp: $st"
[ "$st" = healthy ]

echo "== 3. Validar Caddyfile combinado dentro do proxy atual"
docker cp "$BASE/deploy/Caddyfile.sites" app-web-1:/tmp/Caddyfile.sites
docker exec app-web-1 caddy validate --config /tmp/Caddyfile.sites --adapter caddyfile
docker exec app-web-1 rm -f /tmp/Caddyfile.sites

echo "== 4. Override do lynk"
RECRIAR=1
if [ -e "$OVR" ]; then
  if cmp -s "$OVR" "$BASE/deploy/lynk-compose.override.yaml"; then
    echo "override ja aplicado; proxy nao sera recriado"
    RECRIAR=0
  else
    echo "ERRO: $OVR ja existe com outro conteudo; nao vou sobrescrever." >&2
    exit 1
  fi
else
  cp "$BASE/deploy/lynk-compose.override.yaml" "$OVR"
fi
cd "$LYNK"
if ! docker compose config --quiet; then
  [ "$RECRIAR" = 1 ] && rm -f "$OVR"
  echo "ERRO: compose invalido com o override." >&2
  exit 1
fi

rollback() {
  echo "!! Falhou: removendo override e voltando o proxy ao estado anterior" >&2
  rm -f "$OVR"
  cd "$LYNK" && docker compose up -d --no-deps web
}

echo "== 5. Recriar proxy (app-web-1)"
if [ "$RECRIAR" = 1 ]; then
  docker compose up -d --no-deps web || { rollback; exit 1; }
fi

echo "== 6. Verificacoes"
ok=0
for i in $(seq 1 30); do
  f=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://funil.zhattiver.com/ || true)
  e=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://esp.zhattiver.com/ || true)
  echo "tentativa $i: funil=$f esp=$e"
  if [ "$f" = 200 ] && [ "$e" = 200 ]; then ok=1; break; fi
  sleep 3
done
f=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://funil.zhattiver.com/ || true)
if [ "$f" != 200 ]; then [ "$RECRIAR" = 1 ] && rollback; exit 1; fi
[ "$ok" = 1 ] || { echo "AVISO: funil ok, mas esp ainda nao respondeu 200 (certificado pode estar sendo emitido)"; exit 2; }

rm -f "$PKG"
echo "== Publicado: https://esp.zhattiver.com"
