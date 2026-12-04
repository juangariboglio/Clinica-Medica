# syntax=docker/dockerfile:1
# Imagen del frontend (spec 004, T15). Node 22 compila la SPA y Nginx sin
# privilegios la sirve en 8080. Contexto: api/frontend/ (ver .dockerignore).

# ---- Etapa de compilacion -------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app

# Manifiestos primero para aprovechar la cache de npm.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ---- Etapa de ejecucion ---------------------------------------------------
FROM nginxinc/nginx-unprivileged:1.31-alpine AS runtime

# Puerto interno de la API dentro de la red de Compose. La plantilla
# nginx.conf lo expande al arrancar (20-envsubst-on-templates.sh).
ENV API_PORT=8080

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/templates/default.conf.template

# La imagen ya trae el usuario 101; se declara para que quede explicito.
USER 101

EXPOSE 8080
