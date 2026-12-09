FROM node:24-bookworm-slim

WORKDIR /app
COPY LICENSE server.mjs ./
COPY src/ ./src/

ENV HOST=0.0.0.0 PORT=4173
USER node
EXPOSE 4173
CMD ["node", "server.mjs"]
