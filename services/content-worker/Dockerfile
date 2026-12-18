# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f services/content-worker/Dockerfile .
# Not deployed yet. See infrastructure/README.md.

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/domain/package.json packages/domain/
COPY packages/content-contracts/package.json packages/content-contracts/
COPY packages/server-core/package.json packages/server-core/
COPY packages/curriculum-engine/package.json packages/curriculum-engine/
COPY packages/ui/package.json packages/ui/
COPY services/content-api/package.json services/content-api/
COPY services/content-worker/package.json services/content-worker/
COPY apps/admin-web/package.json apps/admin-web/
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY packages/domain packages/domain
COPY packages/content-contracts packages/content-contracts
COPY packages/server-core packages/server-core
COPY packages/curriculum-engine packages/curriculum-engine
COPY services/content-worker services/content-worker
RUN npm run build -w @learnapy/domain -w @learnapy/content-contracts -w @learnapy/server-core -w @learnapy/curriculum-engine -w @learnapy/content-worker

FROM node:24-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/packages/domain/package.json packages/domain/
COPY --from=build /app/packages/content-contracts/package.json packages/content-contracts/
COPY --from=build /app/packages/server-core/package.json packages/server-core/
COPY --from=build /app/packages/curriculum-engine/package.json packages/curriculum-engine/
COPY --from=build /app/packages/ui/package.json packages/ui/
COPY --from=build /app/services/content-api/package.json services/content-api/
COPY --from=build /app/services/content-worker/package.json services/content-worker/
COPY --from=build /app/apps/admin-web/package.json apps/admin-web/
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund -w @learnapy/content-worker && npm cache clean --force
COPY --from=build /app/packages/domain/dist packages/domain/dist
COPY --from=build /app/packages/content-contracts/dist packages/content-contracts/dist
COPY --from=build /app/packages/server-core/dist packages/server-core/dist
COPY --from=build /app/packages/curriculum-engine/dist packages/curriculum-engine/dist
COPY --from=build /app/services/content-worker/dist services/content-worker/dist
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "services/content-worker/dist/server.js"]
