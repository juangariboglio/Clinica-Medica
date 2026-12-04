# syntax=docker/dockerfile:1
# Imagen de la API (spec 004, T14). Multi-stage: se compila con Maven y solo el
# jar pasa al runtime JRE 17 alpine. Contexto: api/ (ver .dockerignore).

# ---- Etapa de compilacion -------------------------------------------------
FROM maven:3.10.0-eclipse-temurin-27 AS build
WORKDIR /workspace

# Solo lo necesario para compilar: pom y codigo. El contexto ya excluye target/,
# specs/, node_modules y los ficheros de entorno.
COPY pom.xml .
COPY src ./src

# Los tests se ejecutan en CI (job backend), no al construir la imagen: asi el
# build no necesita MySQL ni secretos (RNF-2).
RUN mvn -B -DskipTests package

# ---- Etapa de ejecucion ---------------------------------------------------
FROM eclipse-temurin:17-jre-alpine AS runtime

# Puerto publicado por la imagen. En runtime Spring escucha en SERVER_PORT.
ARG API_PORT=8080
ENV SERVER_PORT=8080
ENV TZ=UTC

# El indicador de disco mide el volumen de datos de la API (RF-10/RF-20).
ENV MONITORING_DISCO_RUTA=/app/data

WORKDIR /app

# Usuario sin privilegios con UID/GID fijos (RF-22). adduser/addgroup de busybox.
RUN addgroup -g 10001 -S vollmed && adduser -u 10001 -S -H -G vollmed -h /app -s /sbin/nologin vollmed && mkdir -p /app/data && chown -R 10001:10001 /app

COPY --from=build --chown=vollmed:vollmed /workspace/target/api-*.jar /app/app.jar

USER 10001:10001

# Volumen de datos de la API (vollmed_api_data en Compose, RF-20).
VOLUME ["/app/data"]

EXPOSE ${API_PORT:-8080}

# Health publico. T13 midio 30,4 s con MySQL caido (connectionTimeout de
# Hikari), asi que el timeout supera ese valor para recibir el 503; con la base
# sana responde al instante. start-period cubre Flyway al arrancar (RF-19).
HEALTHCHECK --interval=30s --timeout=40s --start-period=60s --retries=3 CMD wget -q --spider "http://127.0.0.1:${SERVER_PORT:-8080}/actuator/health" || exit 1

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
