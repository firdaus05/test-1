FROM node:20-alpine AS base

# Install PNPM globally
RUN npm install -g pnpm

WORKDIR /app

# Copy root configurations
COPY package.json pnpm-workspace.yaml tsconfig.json ./

# Install dependencies
RUN pnpm install

# Copy application source code
COPY src/ ./src/

# Compile TypeScript
RUN pnpm run build

EXPOSE 3001

CMD ["pnpm", "run", "start"]
