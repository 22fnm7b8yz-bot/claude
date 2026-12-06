# Home-Assistant-Add-on (läuft auch als normaler Container: docker build -t zaehlerstand zaehler/)
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js notify.js index.html app.js lib.js ocr.js photos.js store.js style.css sw.js \
     manifest.webmanifest icon.svg icon-192.png icon-512.png ./
# /data stellt Home Assistant bereit und behält es bei Updates (Zählerstände, Verträge, Fotos).
ENV HOST=0.0.0.0 PORT=8091 NODE_ENV=production DATA_DIR=/data
EXPOSE 8091
CMD ["node", "server.js"]
