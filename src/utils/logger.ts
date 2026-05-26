import winston from 'winston';
import client from 'prom-client';

// Define Custom Winston Formats
const customFormat = winston.format.printf(({ level, message, timestamp, ...metadata }) => {
  let msg = `[${timestamp}] [${level.toUpperCase()}]: ${message}`;
  if (Object.keys(metadata).length > 0) {
    msg += ` | ${JSON.stringify(metadata)}`;
  }
  return msg;
});

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
    winston.format.metadata({ fillExcept: ['message', 'level', 'timestamp'] })
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        customFormat
      )
    }),
    new winston.transports.File({
      filename: 'logs/combined.log',
      format: winston.format.combine(
        winston.format.json()
      )
    }),
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
      format: winston.format.combine(
        winston.format.json()
      )
    })
  ]
});

// Setup Prometheus Metrics Registry
export const register = new client.Registry();

// Default metrics (CPU, Memory, etc.)
client.collectDefaultMetrics({ register });

// Custom MEV Bot Metrics
export const opportunitiesScanned = new client.Counter({
  name: 'mev_bot_opportunities_scanned_total',
  help: 'Total number of arbitrage opportunities checked',
  labelNames: ['dex_route'],
});

export const opportunitiesDetected = new client.Counter({
  name: 'mev_bot_opportunities_detected_total',
  help: 'Total number of profitable arbitrage opportunities detected',
  labelNames: ['dex_route'],
});

export const arbitragesExecuted = new client.Counter({
  name: 'mev_bot_arbitrages_executed_total',
  help: 'Total number of arbitrage transactions sent to block',
  labelNames: ['status'], // success, failed, simulation_failed
});

export const arbitrageProfit = new client.Counter({
  name: 'mev_bot_profit_sol_total',
  help: 'Total realized profit in SOL',
});

export const rpcLatency = new client.Histogram({
  name: 'mev_bot_rpc_latency_seconds',
  help: 'Latency of RPC requests in seconds',
  labelNames: ['rpc_url', 'method'],
  buckets: [0.01, 0.05, 0.1, 0.2, 0.5, 1.0, 2.0, 5.0],
});

export const executionLatency = new client.Histogram({
  name: 'mev_bot_execution_latency_seconds',
  help: 'Total latency of execution from detection to transaction block confirmation',
  buckets: [0.1, 0.2, 0.5, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0],
});

export const walletBalances = new client.Gauge({
  name: 'mev_bot_wallet_balance_sol',
  help: 'Current balance of bot wallets in SOL',
  labelNames: ['public_key'],
});

export const systemEmergencyStatus = new client.Gauge({
  name: 'mev_bot_emergency_shutdown_status',
  help: 'System emergency shutdown state: 1 if active, 0 if normal',
});

// Register all custom metrics
register.registerMetric(opportunitiesScanned);
register.registerMetric(opportunitiesDetected);
register.registerMetric(arbitragesExecuted);
register.registerMetric(arbitrageProfit);
register.registerMetric(rpcLatency);
register.registerMetric(executionLatency);
register.registerMetric(walletBalances);
register.registerMetric(systemEmergencyStatus);
export const metricsMempoolRate = new client.Gauge({
  name: 'mev_bot_mempool_rate_txs_per_sec',
  help: 'Incoming mempool transaction tracking rate',
});
register.registerMetric(metricsMempoolRate);
