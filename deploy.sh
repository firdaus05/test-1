#!/usr/bin/env bash

# Exit immediately if a command exits with a non-zero status
set -e

echo "=========================================================="
echo "🚀 Deploying Solana Arbitrage Ultra MEV Bot v3 🚀"
echo "=========================================================="

# 1. Check Node.js and PM2 installation
if ! [ -x "$(command -v node)" ]; then
  echo 'Error: Node.js is not installed. Please install Node.js v20+' >&2
  exit 1
fi

if ! [ -x "$(command -v pm2)" ]; then
  echo 'Installing PM2 globally...'
  npm install -g pm2
fi

# 2. Install dependencies
echo "Installing application dependencies..."
npm install

# 3. Compile backend code
echo "Compiling TypeScript source code..."
npm run build

# 4. Install & Build dashboard
echo "Building Next.js Dashboard UI..."
cd src/dashboard
npm install
npm run build
cd ../..

# 5. Start/Restart cluster via PM2
echo "Orchestrating processes via PM2..."
pm2 startOrReload ecosystem.config.js --update-env

echo "=========================================================="
echo "🎉 Deployment completed successfully!"
echo "Server endpoints active at: http://localhost:3001"
echo "Dashboard terminal active at: http://localhost:3000"
echo "=========================================================="
