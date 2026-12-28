FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY scripts ./scripts
COPY web ./web
COPY .env.example ./
RUN node scripts/setup.mjs && rm -f .env && mkdir -p data && chown node:node data
USER node
EXPOSE 8787
CMD ["node", "server/index.mjs"]
