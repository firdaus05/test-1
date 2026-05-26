import { configManager } from '../config/config';
import { rpcManager } from '../rpc/rpc-manager';
import { walletManager } from '../wallet/wallet-manager';
import { safetySystem } from '../safety/safety-system';
import { aiScorer } from '../scanner/ai-score';
import { transactionOptimizer } from '../optimizer/optimizer';
import { Route, Opportunity } from '../types';

describe('Solana Arbitrage Ultra MEV Bot v3 Test Suite', () => {
  
  beforeAll(() => {
    // Lock into mock mode for test validation consistency
    configManager.updateConfig({ mockMode: true });
  });

  describe('Configuration & Preset Strategy', () => {
    it('should load default mock mode configs successfully', () => {
      const cfg = configManager.getConfig();
      expect(cfg.mockMode).toBe(true);
      expect(cfg.minProfitSol).toBeGreaterThan(0);
    });

    it('should adjust parameters based on presets', () => {
      // Test Conservative preset
      configManager.updateConfig({ strategy: { preset: 'conservative', aiScoringEnabled: true, dynamicSpreadThreshold: true, volatilityAwareExecution: true, liquidityImpactPrediction: true } });
      const conservativeCfg = configManager.getConfig();
      expect(conservativeCfg.minProfitSol).toBeGreaterThanOrEqual(0.05);

      // Reset to balanced
      configManager.updateConfig({ strategy: { preset: 'balanced', aiScoringEnabled: true, dynamicSpreadThreshold: true, volatilityAwareExecution: true, liquidityImpactPrediction: true } });
    });
  });

  describe('RPC Connection Pool & Failover Manager', () => {
    it('should initialize healthy mock node lists', () => {
      rpcManager.initialize();
      const nodes = rpcManager.getAllNodes();
      expect(nodes.length).toBeGreaterThan(0);
      expect(nodes.every(n => n.isHealthy)).toBe(true);
    });

    it('should fetch connections without error', () => {
      const conn = rpcManager.getConnection();
      expect(conn).toBeDefined();
    });
  });

  describe('Wallet Manager & ATA Preparer', () => {
    it('should initialize and rotate mock wallets', () => {
      walletManager.initialize();
      const w1 = walletManager.getWalletForExecution();
      const w2 = walletManager.getWalletForExecution();
      expect(w1.publicKey.toBase58()).not.toEqual(w2.publicKey.toBase58());
    });

    it('should accurately fetch wallet balances', () => {
      const wallets = walletManager.getWalletStatus();
      expect(wallets.length).toBeGreaterThan(0);
      expect(wallets[0].solBalance).toBeGreaterThan(0);
    });
  });

  describe('AI scoring and Spread Evaluator', () => {
    it('should assign valid scores to opportunities', () => {
      const route: Route = {
        id: 'test-route',
        steps: [],
        tokens: ['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'So11111111111111111111111111111111111111112'],
        inputAmount: 10000000000n,
        expectedOutputAmount: 10100000000n,
        expectedProfitSol: 0.1,
        expectedProfitUsd: 16.5,
        estimatedGasFeeSol: 0.001,
        estimatedJitoTipSol: 0.01,
        netProfitSol: 0.089,
        latencyMs: 15,
        stale: false,
      };

      const metrics = aiScorer.scoreOpportunity(route);
      expect(metrics.aiScore).toBeGreaterThan(0);
      expect(metrics.aiScore).toBeLessThan(100);
      expect(metrics.riskScore).toBeGreaterThan(0);
      expect(metrics.riskScore).toBeLessThan(100);
    });

    it('should calculate volatility boundaries', () => {
      aiScorer.trackPrice('SOL-USDC', 160.0);
      aiScorer.trackPrice('SOL-USDC', 161.0);
      aiScorer.trackPrice('SOL-USDC', 159.0);
      aiScorer.trackPrice('SOL-USDC', 160.5);
      aiScorer.trackPrice('SOL-USDC', 162.0);

      const vol = aiScorer.getVolatilityIndex('SOL-USDC');
      expect(vol).toBeGreaterThan(0);
    });
  });

  describe('Runtime Safety Guard', () => {
    it('should reject trades when emergency shutdown is toggled', () => {
      const opp: Opportunity = {
        id: 'route-safety',
        spreadPercentage: 1.5,
        riskScore: 20,
        aiScore: 90,
        volatilityIndex: 0.1,
        timestamp: Date.now(),
        route: {
          id: 'route-safety',
          steps: [],
          tokens: ['SOL', 'USDC', 'SOL'],
          inputAmount: 1000000000n,
          expectedOutputAmount: 1200000000n,
          expectedProfitSol: 0.2,
          expectedProfitUsd: 33,
          estimatedGasFeeSol: 0.001,
          estimatedJitoTipSol: 0.02,
          netProfitSol: 0.179,
          latencyMs: 12,
          stale: false
        }
      };

      // Set emergency shutdown
      safetySystem.toggleEmergencyShutdown(true);
      const evalShutdown = safetySystem.evaluateOpportunity(opp, 10.0);
      expect(evalShutdown.safe).toBe(false);
      expect(evalShutdown.reason).toBe('EMERGENCY SHUTDOWN ACTIVE');

      // Lift shutdown
      safetySystem.toggleEmergencyShutdown(false);
      const evalLift = safetySystem.evaluateOpportunity(opp, 10.0);
      expect(evalLift.safe).toBe(true);
    });

    it('should block trades if wallet balance is dry', () => {
      const opp: Opportunity = {
        id: 'route-safety-dry',
        spreadPercentage: 1.5,
        riskScore: 20,
        aiScore: 90,
        volatilityIndex: 0.1,
        timestamp: Date.now(),
        route: {
          id: 'route-safety-dry',
          steps: [],
          tokens: ['SOL', 'USDC', 'SOL'],
          inputAmount: 1000000000n,
          expectedOutputAmount: 1200000000n,
          expectedProfitSol: 0.2,
          expectedProfitUsd: 33,
          estimatedGasFeeSol: 0.001,
          estimatedJitoTipSol: 0.02,
          netProfitSol: 0.179,
          latencyMs: 12,
          stale: false
        }
      };

      const evalDry = safetySystem.evaluateOpportunity(opp, 0.02); // 0.02 is below the 0.05 limit
      expect(evalDry.safe).toBe(false);
      expect(evalDry.reason).toContain('balance too low');
    });
  });

  describe('Transaction Fee Optimizer', () => {
    it('should format Jito tips and scale fees with profitability', () => {
      const route: Route = {
        id: 'test-optimizer-route',
        steps: [
          { dex: 'Raydium', poolId: 'p1', inputMint: 'SOL', outputMint: 'USDC', feeBps: 20 },
          { dex: 'Orca', poolId: 'p2', inputMint: 'USDC', outputMint: 'SOL', feeBps: 20 }
        ],
        tokens: ['SOL', 'USDC', 'SOL'],
        inputAmount: 10000000000n, // 10 SOL
        expectedOutputAmount: 10500000000n, // 10.5 SOL
        expectedProfitSol: 0.5,
        expectedProfitUsd: 82.5,
        estimatedGasFeeSol: 0.001,
        estimatedJitoTipSol: 0.05,
        netProfitSol: 0.449,
        latencyMs: 10,
        stale: false
      };

      const fees = transactionOptimizer.calculateOptimalFees(route);
      expect(fees.jitoTipLamports).toBeGreaterThan(0n);
      expect(fees.priorityFeeMicroLamports).toBeGreaterThan(0);
    });
  });
});
