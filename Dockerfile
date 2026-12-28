# Development: everything, with the build run again at each start.
FROM node:26-alpine AS dev
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN mkdir -p data
CMD ["sh", "-c", "node scripts/build.ts && exec node server/main.ts"]

FROM dev AS build
RUN node scripts/build.ts && npm prune --omit=dev --no-audit --no-fund

# Server: only what is needed to run, without administrator rights.
FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/shared ./shared
COPY --from=build /app/server ./server
RUN mkdir data && chown node:node data
USER node
EXPOSE 8766
CMD ["node", "server/main.ts"]
