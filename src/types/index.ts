export type DEXType = 'Raydium' | 'Orca' | 'Meteora' | 'OpenBook' | 'Phoenix' | 'Lifinity' | 'Jupiter';

export interface TokenInfo {
  mint: string;
  decimals: number;
  symbol: string;
  name: string;
  balance?: number;
}

export interface MarketData {
  dex: DEXType;
  poolId: string;
  baseMint: string;
  quoteMint: string;
  baseReserve: bigint;
  quoteReserve: bigint;
  bidPrice: number;
  askPrice: number;
  liquidityUsd: number;
  lastUpdated: number;
}

export interface RouteStep {
  dex: DEXType;
  poolId: string;
  inputMint: string;
  outputMint: string;
  feeBps: number;
}

export interface Route {
  id: string;
  steps: RouteStep[];
  tokens: string[]; // List of mint addresses in sequence
  inputAmount: bigint;
  expectedOutputAmount: bigint;
  expectedProfitSol: number;
  expectedProfitUsd: number;
  estimatedGasFeeSol: number;
  estimatedJitoTipSol: number;
  netProfitSol: number;
  latencyMs: number;
  stale: boolean;
}

export interface Opportunity {
  id: string;
  route: Route;
  spreadPercentage: number;
  riskScore: number;
  aiScore: number;
  volatilityIndex: number;
  timestamp: number;
}

export interface TxExecutionResult {
  signature: string;
  status: 'success' | 'failed';
  routeId: string;
  gasUsed: number;
  profitRealized: number;
  latencyMs: number;
  timestamp: number;
  error?: string;
}

export interface RPCNodeStatus {
  url: string;
  alias: string;
  isHealthy: boolean;
  latencyMs: number;
  blockHeight: number;
  lastCheck: number;
}

export interface WalletStatus {
  publicKey: string;
  solBalance: number;
  tokenBalances: Record<string, number>;
  activeCount: number;
  lastTransactionSignature?: string;
}

export interface SystemStatus {
  isRunning: boolean;
  emergencyShutdown: boolean;
  mockMode: boolean;
  rpcNodes: RPCNodeStatus[];
  wallets: WalletStatus[];
  activeOpportunities: Opportunity[];
  totalProfitSol: number;
  executionStats: {
    scannedCount: number;
    detectedCount: number;
    executedCount: number;
    successCount: number;
    failedCount: number;
    averageLatencyMs: number;
  };
  healthMetrics: {
    cpuUsage: number;
    memoryUsageBytes: number;
    mempoolTxRate: number;
    jitoLatencyMs: number;
  };
}

export interface BotConfig {
  network: 'mainnet-beta' | 'devnet' | 'localhost';
  mockMode: boolean;
  scanIntervalMs: number;
  maxConcurrentScans: number;
  minProfitSol: number;
  maxSlippageBps: number;
  jito: {
    enabled: boolean;
    blockEngineUrl: string;
    tipWallet: string;
    defaultTipSol: number;
    maxTipSol: number;
    tipPercentOfProfit: number;
  };
  rpc: {
    urls: string[];
    healthCheckIntervalMs: number;
    timeoutMs: number;
  };
  wallets: {
    encryptedKeys: string[];
    encryptionPassphrase?: string;
    rotationStrategy: 'rotating' | 'highest-balance' | 'single';
    maxGasBudgetSol: number;
  };
  safety: {
    cooldownPeriodMs: number;
    maxDailyLossSol: number;
    duplicateExecutionWindowMs: number;
    minLiquidityUsd: number;
    tokenBlacklist: string[];
    tokenWhitelist: string[];
    maxPriceImpactBps: number;
  };
  strategy: {
    preset: 'conservative' | 'balanced' | 'aggressive';
    aiScoringEnabled: boolean;
    dynamicSpreadThreshold: boolean;
    volatilityAwareExecution: boolean;
    liquidityImpactPrediction: boolean;
  };
}
