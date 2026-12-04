# Etapa de build: frontend (Vite) + dependências de produção do backend
# Imagem fixada por digest (multi-arch: amd64/arm64) para builds reprodutíveis.
# Atualize o digest manualmente quando quiser subir a versão da imagem base.
FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS build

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
FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data

WORKDIR /app

COPY --from=build /app/server /app/server
RUN chmod +x /app/server/entrypoint.sh

EXPOSE 3000
VOLUME /data

ENTRYPOINT ["/app/server/entrypoint.sh"]
