# TezType API — monorepo ildizidan quriladi: docker build -t teztype-api .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/teztype-core/package.json packages/teztype-core/
COPY packages/teztype-dictionary/package.json packages/teztype-dictionary/
COPY packages/teztype-matchmaking/package.json packages/teztype-matchmaking/
COPY packages/teztype-bot-ai/package.json packages/teztype-bot-ai/
COPY packages/teztype-protocol/package.json packages/teztype-protocol/
COPY apps/api/package.json apps/api/
COPY tools/sim/package.json tools/sim/
RUN npm ci
COPY packages packages
COPY apps/api apps/api
COPY tools tools
# Faqat API va uning paketlari (apps/web obrazga kirmaydi).
RUN npm run build:api && npm prune --omit=dev

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/packages packages
COPY --from=build /app/apps/api/package.json apps/api/
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/migrations apps/api/migrations
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:3000/health/live || exit 1
CMD ["node", "dist/main.js"]
