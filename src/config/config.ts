import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import { BotConfig } from '../types';

dotenv.config();

const DEFAULT_CONFIG: BotConfig = {
  network: 'mainnet-beta',
  mockMode: true, // Default to mock mode for safety
  scanIntervalMs: 500,
  maxConcurrentScans: 5,
  minProfitSol: 0.05,
  maxSlippageBps: 50, // 0.5%
  jito: {
    enabled: true,
    blockEngineUrl: 'https://tokyo.mainnet.block-engine.jito.wtf',
    tipWallet: 'Cw8CFyM9F5yXC17FvsWoPBVJz8y2dBf3DXvFmafvwueq', // Jito Tokyo tip wallet
    defaultTipSol: 0.001,
    maxTipSol: 0.05,
    tipPercentOfProfit: 0.10, // 10%
  },
  rpc: {
    urls: [
      'https://api.mainnet-beta.solana.com',
      'https://solana-api.projectserum.com'
    ],
    healthCheckIntervalMs: 5000,
    timeoutMs: 3000,
  },
  wallets: {
    encryptedKeys: [],
    rotationStrategy: 'rotating',
    maxGasBudgetSol: 1.0,
  },
  safety: {
    cooldownPeriodMs: 5000,
    maxDailyLossSol: 5.0,
    duplicateExecutionWindowMs: 2000,
    minLiquidityUsd: 10000, // Filter out pools with < $10k liquidity
    tokenBlacklist: [
      'DezXAZ8z7PnrFcESrpVtG1Eb8t22LYt94p7vZQXDG5A', // BONK (example or spam)
    ],
    tokenWhitelist: [
      'So11111111111111111111111111111111111111112', // SOL
      'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
      'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
      'mSoLzZy4nWUNpoNWwJg8tTXNMu8gmL2FD87pCAw6gaj', // mSOL
      'J1toso2Cf6kyStkg79qg7pWsxusec76u58CUAMJfxs43', // JitoSOL
    ],
    maxPriceImpactBps: 200, // 2%
  },
  strategy: {
    preset: 'balanced',
    aiScoringEnabled: true,
    dynamicSpreadThreshold: true,
    volatilityAwareExecution: true,
    liquidityImpactPrediction: true,
  },
};

export class ConfigManager {
  private config: BotConfig;

  constructor() {
    this.config = this.loadConfig();
  }

  private loadConfig(): BotConfig {
    const rootDir = process.cwd();
    const yamlPath = path.join(rootDir, 'config.yaml');
    let loadedConfig: Partial<BotConfig> = {};

    // 1. Load from config.yaml if exists
    if (fs.existsSync(yamlPath)) {
      try {
        const fileContent = fs.readFileSync(yamlPath, 'utf8');
        loadedConfig = YAML.parse(fileContent);
      } catch (err) {
        console.error('Failed to parse config.yaml, using defaults:', err);
      }
    }

    // 2. Merge defaults with config.yaml
    const merged: BotConfig = {
      ...DEFAULT_CONFIG,
      ...loadedConfig,
      jito: { ...DEFAULT_CONFIG.jito, ...loadedConfig.jito },
      rpc: { ...DEFAULT_CONFIG.rpc, ...loadedConfig.rpc },
      wallets: { ...DEFAULT_CONFIG.wallets, ...loadedConfig.wallets },
      safety: { ...DEFAULT_CONFIG.safety, ...loadedConfig.safety },
      strategy: { ...DEFAULT_CONFIG.strategy, ...loadedConfig.strategy },
    };

    // 3. Override with Env secrets/parameters if present
    if (process.env.SOLANA_NETWORK) {
      merged.network = process.env.SOLANA_NETWORK as any;
    }
    if (process.env.MOCK_MODE !== undefined) {
      merged.mockMode = process.env.MOCK_MODE === 'true';
    }
    if (process.env.RPC_URLS) {
      merged.rpc.urls = process.env.RPC_URLS.split(',').map((u) => u.trim());
    }
    if (process.env.MIN_PROFIT_SOL) {
      merged.minProfitSol = parseFloat(process.env.MIN_PROFIT_SOL);
    }
    if (process.env.MAX_SLIPPAGE_BPS) {
      merged.maxSlippageBps = parseInt(process.env.MAX_SLIPPAGE_BPS);
    }
    if (process.env.WALLETS_ENCRYPTED_KEYS) {
      merged.wallets.encryptedKeys = process.env.WALLETS_ENCRYPTED_KEYS.split(',').map((k) => k.trim());
    }
    if (process.env.WALLETS_PASSPHRASE) {
      merged.wallets.encryptionPassphrase = process.env.WALLETS_PASSPHRASE;
    }

    // Apply strategy preset modifications
    this.applyPreset(merged);

    return merged;
  }

  private applyPreset(cfg: BotConfig) {
    const preset = cfg.strategy.preset;
    if (preset === 'conservative') {
      cfg.minProfitSol = Math.max(cfg.minProfitSol, 0.08);
      cfg.maxSlippageBps = Math.min(cfg.maxSlippageBps, 30); // Low slippage tolerance
      cfg.safety.minLiquidityUsd = Math.max(cfg.safety.minLiquidityUsd, 25000);
      cfg.strategy.aiScoringEnabled = true;
    } else if (preset === 'aggressive') {
      cfg.minProfitSol = Math.min(cfg.minProfitSol, 0.02);
      cfg.maxSlippageBps = Math.max(cfg.maxSlippageBps, 150); // Up to 1.5% slippage tolerance
      cfg.safety.minLiquidityUsd = Math.min(cfg.safety.minLiquidityUsd, 3000);
      cfg.strategy.volatilityAwareExecution = false; // Execute quickly anyway
    }
  }

  public getConfig(): BotConfig {
    return this.config;
  }

  public updateConfig(newConfig: Partial<BotConfig>): BotConfig {
    this.config = {
      ...this.config,
      ...newConfig,
      jito: { ...this.config.jito, ...newConfig.jito },
      rpc: { ...this.config.rpc, ...newConfig.rpc },
      wallets: { ...this.config.wallets, ...newConfig.wallets },
      safety: { ...this.config.safety, ...newConfig.safety },
      strategy: { ...this.config.strategy, ...newConfig.strategy },
    };
    this.applyPreset(this.config);
    return this.config;
  }
}

export const configManager = new ConfigManager();
