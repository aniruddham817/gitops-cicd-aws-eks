# syntax=docker/dockerfile:1

# Small, pinned base image. The app has no npm dependencies, so there is
# no install step to cache or break.
FROM node:20-alpine

ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app

COPY app/package.json ./package.json
COPY app/server.js ./server.js

# Run as the unprivileged user that ships with the Node image.
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "server.js"]
