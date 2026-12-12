# Home-Assistant-Add-on (läuft auch als normaler Container: docker build -t griffbild griffbild/)
FROM python:3.12-alpine
WORKDIR /app
COPY server.py ./
COPY app ./app
# /data stellt Home Assistant bereit und behält es bei Updates (gespeicherte Lieder).
ENV GRIFFBILD_DATA=/data GRIFFBILD_PORT=8099 GRIFFBILD_STATIC=/app/app PYTHONUNBUFFERED=1
EXPOSE 8099
CMD ["python3", "server.py"]
