# Site de apresentação do projeto

Site estático (HTML + CSS + JS, sem dependências) que explica como o firmware em `../src/main.cpp` funciona, em formato de slides.

- `index.html` — conteúdo dos slides
- `styles.css` — visual
- `app.js` — navegação (setas, espaço, swipe, `F` = tela cheia, `#N` na URL abre o slide N) e demos
- `simulador.js` — simulador da tela 320×240 com a mesma lógica do firmware

## Testar localmente

```bash
cd site
python -m http.server 8080
# abra http://localhost:8080
```

## Publicar na VPS (nginx)

```bash
# no seu PC
scp -r site/* usuario@SEU_IP:/var/www/sensor/

# na VPS
sudo apt install -y nginx
sudo tee /etc/nginx/sites-available/sensor > /dev/null <<'EOF'
server {
    listen 80;
    server_name seu-dominio.com;   # ou o IP da VPS
    root /var/www/sensor;
    index index.html;
    location / { try_files $uri $uri/ =404; }
}
EOF
sudo ln -s /etc/nginx/sites-available/sensor /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

HTTPS (opcional, precisa de domínio): `sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d seu-dominio.com`
