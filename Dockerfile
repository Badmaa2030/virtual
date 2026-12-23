# Production image: builds the client with Vite, then serves it and the API/WebSocket
# from server.ts (NODE_ENV=production serves dist/ instead of the Vite dev server).
FROM node:22-slim

WORKDIR /app

# The lockfile is bun.lock, so install with bun for reproducible dependencies
RUN npm install -g bun@1
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN npx vite build

ENV NODE_ENV=production \
    PORT=3000 \
    WORLD_STATE_PATH=/data/world.json

EXPOSE 3000
CMD ["npx", "tsx", "server.ts"]
