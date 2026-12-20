# Prova's mock anchor, with the playground at /playground.
#   docker build -t prova .
#   docker run --rm prova keys > prova.env          # throwaway signing key and JWT secret
#   docker run -p 8080:8080 --env-file prova.env prova
# Test networks only: the public network passphrase is refused at startup.

FROM node:24-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.25.1
# Dependencies first, so code changes don't reinstall them.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/anchor/package.json packages/anchor/
COPY packages/brand/package.json packages/brand/
COPY packages/checks/package.json packages/checks/
COPY packages/playground/package.json packages/playground/
COPY packages/runner/package.json packages/runner/
COPY packages/extension/package.json packages/extension/
COPY packages/useprova/package.json packages/useprova/
COPY apps/web/package.json apps/web/
COPY apps/docs/package.json apps/docs/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build:playground

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080
COPY --from=build --chown=node:node /app /app
COPY --chown=node:node docker-entrypoint.sh /usr/local/bin/prova
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 8080) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
ENTRYPOINT ["prova"]
CMD ["anchor"]
