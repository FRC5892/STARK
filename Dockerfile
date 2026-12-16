FROM node:24-bookworm-slim
WORKDIR /app
COPY . .
RUN npm ci && npm run build
USER node
EXPOSE 3000
CMD ["npm","start"]
