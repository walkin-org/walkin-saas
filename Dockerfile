FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY client-build.js ./
COPY client/ client/
COPY public/ public/
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_AUTO_MIGRATE=false
COPY --from=build /app/node_modules/ node_modules/
COPY --from=build /app/public/ public/
COPY --from=build /app/client/pages.js client/pages.js
COPY package.json server.js client-build.js ./
COPY config/ config/
COPY controllers/ controllers/
COPY database/ database/
COPY middlewares/ middlewares/
COPY models/ models/
COPY platform/ platform/
COPY routes/ routes/
USER node
EXPOSE 3000
CMD ["node", "server.js"]
