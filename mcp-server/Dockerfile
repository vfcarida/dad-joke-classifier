# syntax=docker/dockerfile:1
# Dad Joke Classifier device bridge (Node 22). Build from the REPO ROOT, because the bundle
# embeds contracts/ (types + seed fixtures):
#   docker build -f mcp-server/Dockerfile -t djc-mcp-server .
#   docker run --rm -p 8081:8081 -e STAGE_KEY=... -e BACKEND_URL=http://host.docker.internal:8080 djc-mcp-server

FROM node:22-alpine AS build
WORKDIR /repo
COPY contracts/ contracts/
COPY mcp-server/package.json mcp-server/package-lock.json mcp-server/
RUN npm --prefix mcp-server ci --no-audit --no-fund
COPY mcp-server/tsconfig.json mcp-server/
COPY mcp-server/src/ mcp-server/src/
COPY mcp-server/scripts/ mcp-server/scripts/
RUN npm --prefix mcp-server run build

FROM node:22-alpine
ENV NODE_ENV=production \
    PORT=8081 \
    HOST=0.0.0.0
WORKDIR /app
COPY --from=build /repo/mcp-server/dist/server.cjs /repo/mcp-server/dist/server.cjs.map ./
USER node
EXPOSE 8081
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -qO- "http://127.0.0.1:${PORT}/health" > /dev/null || exit 1
CMD ["node", "--enable-source-maps", "server.cjs"]
