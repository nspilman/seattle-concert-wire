FROM node:20-alpine AS base
WORKDIR /app

# Install dependencies
COPY package*.json .npmrc ./
RUN npm ci

# Copy source
COPY src/ ./src/
COPY drizzle.config.ts tsconfig.json ./

# Build frontend
COPY web/ ./web/
RUN cd web && npm ci && npm run build

# Production image
FROM node:20-alpine
WORKDIR /app

# Non-root user for security
RUN addgroup -S app && adduser -S app -G app

COPY --from=base /app/node_modules ./node_modules
COPY --from=base /app/src ./src
COPY --from=base /app/web/dist ./web/dist
COPY --from=base /app/package.json ./
COPY --from=base /app/tsconfig.json ./
COPY --from=base /app/drizzle.config.ts ./

# Create dirs for logs and artifacts
RUN mkdir -p logs artifacts && chown -R app:app /app

USER app

ENV NODE_ENV=production
ENV PORT=4000

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -q --spider http://localhost:4000/health || exit 1

# Default: run the API server
CMD ["npx", "tsx", "src/index.ts", "serve", "--port", "4000"]
