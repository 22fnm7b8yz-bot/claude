ARG BUILD_FROM=ghcr.io/home-assistant/amd64-base:3.20
FROM ${BUILD_FROM}

# Nur Python aus Alpine, keine weiteren Pakete
RUN apk add --no-cache python3

COPY server.py /srv/server.py
COPY app /srv/app

ENV GRIFFBILD_DATA=/data \
    GRIFFBILD_PORT=8099

CMD ["python3", "/srv/server.py"]
