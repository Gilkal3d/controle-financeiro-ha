# Etapa de build: frontend (Vite) + dependências de produção do backend
FROM node:24-alpine AS build

WORKDIR /app

# Dependências de produção do backend (node_modules vem do npm ci, não do contexto)
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev

# Dependências do frontend
COPY web/package.json web/package-lock.json ./web/
RUN cd web && npm ci

# Código-fonte (node_modules e server/public são ignorados pelo .dockerignore)
COPY server ./server
COPY web ./web

# Build do SPA -> /app/server/public
RUN cd web && npm run build

# Etapa de runtime: apenas o backend e o SPA construído
FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data

WORKDIR /app

COPY --from=build /app/server /app/server
RUN chmod +x /app/server/entrypoint.sh

EXPOSE 3000
VOLUME /data

ENTRYPOINT ["/app/server/entrypoint.sh"]
