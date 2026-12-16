FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node . .
RUN npm ci && npm run build && chown -R node:node /app/migrations
USER node
EXPOSE 3000
CMD ["npm","start"]
