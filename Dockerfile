FROM node:20-alpine
WORKDIR /app

COPY package.json package-lock.json* ./
COPY prisma ./prisma
RUN npm ci

COPY server.mjs index.html ./

ENV NODE_ENV=production
ENV PORT=4000

EXPOSE 4000

# Seed once manually if needed: railway run node prisma/seed.js
CMD ["sh", "-c", "npx prisma migrate deploy && node server.mjs"]
