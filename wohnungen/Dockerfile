# Home-Assistant-Add-on (läuft auch als normaler Container: docker build -t wohnungssuche wohnungen/)
FROM node:22-alpine
WORKDIR /app
COPY package.json server.js app.js index.html style.css icon.svg manifest.webmanifest ./
COPY lib ./lib
ENV HOST=0.0.0.0 PORT=8090 NODE_ENV=production
EXPOSE 8090
USER node
CMD ["node", "server.js"]
