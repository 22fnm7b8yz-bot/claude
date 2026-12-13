# Home-Assistant-Add-on (läuft auch als normaler Container: docker build -t autosuche autos/)
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js app.js index.html style.css icon.svg manifest.webmanifest ./
COPY lib ./lib
# /data stellt Home Assistant bereit und behält es bei Updates (gemeinsame Merkliste).
ENV HOST=0.0.0.0 PORT=8092 NODE_ENV=production DATA_DIR=/data
EXPOSE 8092
CMD ["node", "server.js"]
