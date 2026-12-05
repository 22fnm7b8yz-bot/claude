# Home-Assistant-Add-on (läuft auch als normaler Container: docker build -t wohnungssuche wohnungen/)
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js app.js index.html style.css icon.svg manifest.webmanifest ./
COPY lib ./lib
# /data stellt Home Assistant bereit und behält es bei Updates (gemeinsame Merkliste).
# Läuft als root wie Home-Assistant-Add-ons üblich, damit /data beschreibbar ist.
ENV HOST=0.0.0.0 PORT=8090 NODE_ENV=production DATA_DIR=/data
EXPOSE 8090
CMD ["node", "server.js"]
