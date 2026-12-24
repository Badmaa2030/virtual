# Production image: Stage 1 builds dist/ with Vite, Stage 2 ships only runtime assets and production deps.
FROM node:22-slim AS builder

WORKDIR /app
RUN npm install -g bun@1
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY index.html vite.config.ts tsconfig.json ./
COPY client ./client
COPY public ./public
COPY src ./src
RUN npx vite build

FROM node:22-slim AS runner

WORKDIR /app
RUN npm install -g bun@1
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile && rm -rf /root/.bun/install/cache

COPY --from=builder /app/dist ./dist
COPY server.ts ./
COPY src ./src
COPY public ./public

ENV NODE_ENV=production \
    PORT=3000 \
    WORLD_STATE_PATH=/data/world.json

EXPOSE 3000
CMD ["npx", "tsx", "server.ts"]
