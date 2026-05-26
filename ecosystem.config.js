module.exports = {
  apps: [
    {
      name: 'solana-mev-bot-engine',
      script: 'dist/index.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
        MOCK_MODE: 'false',
      },
    },
    {
      name: 'solana-mev-bot-dashboard',
      script: 'node_modules/next/dist/bin/next',
      args: 'start src/dashboard',
      instances: 'max',
      exec_mode: 'cluster',
      autorestart: true,
      watch: false,
      max_memory_restart: '2G',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
  ],
};
