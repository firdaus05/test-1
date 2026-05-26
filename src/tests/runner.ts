import assert from 'assert';
import { configManager } from '../config/config';
import { rpcManager } from '../rpc/rpc-manager';
import { walletManager } from '../wallet/wallet-manager';
import { safetySystem } from '../safety/safety-system';
import { aiScorer } from '../scanner/ai-score';
import { transactionOptimizer } from '../optimizer/optimizer';
import { Route, Opportunity } from '../types';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void | Promise<void>) {
  try {
    const start = Date.now();
    fn();
    const duration = Date.now() - start;
    console.log(`  \x1b[32m✓\x1b[0m ${name} (${duration}ms)`);
    passed++;
  } catch (err) {
    console.error(`  \x1b[31m✗\x1b[0m ${name}`);
    console.error(`    \x1b[31mError:\x1b[0m ${(err as Error).message}`);
    failed++;
  }
}

async function testAsync(name: string, fn: () => Promise<void>) {
  try {
    const start = Date.now();
    await fn();
    const duration = Date.now() - start;
    console.log(`  \x1b[32m✓\x1b[0m ${name} (${duration}ms)`);
    passed++;
  } catch (err) {
    console.error(`  \x1b[31m✗\x1b[0m ${name}`);
    console.error(`    \x1b[31mError:\x1b[0m ${(err as Error).message}`);
    failed++;
  }
}

async function run() {
  console.log('\n\x1b[36m==================================================\x1b[0m');
  console.log('\x1b[36m🚀 RUNNING SOLANA ARBITRAGE BOT TEST SUITE 🚀\x1b[0m');
  console.log('\x1b[36m==================================================\x1b[0m\n');

  // Set mock mode for safety and stability during testing
  configManager.updateConfig({ mockMode: true });

  console.log('\x1b[33m[1/6] Configuration & Preset Strategy\x1b[0m');
  test('should load default mock mode configs successfully', () => {
    const cfg = configManager.getConfig();
    assert.strictEqual(cfg.mockMode, true);
    assert.ok(cfg.minProfitSol > 0);
  });

  test('should adjust parameters based on presets', () => {
    configManager.updateConfig({ strategy: { preset: 'conservative', aiScoringEnabled: true, dynamicSpreadThreshold: true, volatilityAwareExecution: true, liquidityImpactPrediction: true } });
    const conservativeCfg = configManager.getConfig();
    assert.ok(conservativeCfg.minProfitSol >= 0.05);

    // Reset to balanced
    configManager.updateConfig({ strategy: { preset: 'balanced', aiScoringEnabled: true, dynamicSpreadThreshold: true, volatilityAwareExecution: true, liquidityImpactPrediction: true } });
  });

  console.log('\n\x1b[33m[2/6] RPC Connection Pool & Failover Manager\x1b[0m');
  test('should initialize healthy mock node lists', () => {
    rpcManager.initialize();
    const nodes = rpcManager.getAllNodes();
    assert.ok(nodes.length > 0);
    assert.ok(nodes.every(n => n.isHealthy));
  });

  test('should fetch connections without error', () => {
    const conn = rpcManager.getConnection();
    assert.ok(conn !== null);
  });

  console.log('\n\x1b[33m[3/6] Wallet Manager & ATA Preparer\x1b[0m');
  test('should initialize and rotate mock wallets', () => {
    walletManager.initialize();
    const w1 = walletManager.getWalletForExecution();
    const w2 = walletManager.getWalletForExecution();
    assert.notStrictEqual(w1.publicKey.toBase58(), w2.publicKey.toBase58());
  });

  test('should accurately fetch wallet balances', () => {
    const wallets = walletManager.getWalletStatus();
    assert.ok(wallets.length > 0);
    assert.ok(wallets[0].solBalance > 0);
  });

  console.log('\n\x1b[33m[4/6] AI scoring and Spread Evaluator\x1b[0m');
  test('should assign valid scores to opportunities', () => {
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
    assert.ok(metrics.aiScore > 0 && metrics.aiScore < 100);
    assert.ok(metrics.riskScore > 0 && metrics.riskScore < 100);
  });

  test('should calculate volatility boundaries', () => {
    aiScorer.trackPrice('SOL-USDC', 160.0);
    aiScorer.trackPrice('SOL-USDC', 161.0);
    aiScorer.trackPrice('SOL-USDC', 159.0);
    aiScorer.trackPrice('SOL-USDC', 160.5);
    aiScorer.trackPrice('SOL-USDC', 162.0);

    const vol = aiScorer.getVolatilityIndex('SOL-USDC');
    assert.ok(vol > 0);
  });

  console.log('\n\x1b[33m[5/6] Runtime Safety Guard\x1b[0m');
  test('should reject trades when emergency shutdown is toggled', () => {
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
    assert.strictEqual(evalShutdown.safe, false);
    assert.strictEqual(evalShutdown.reason, 'EMERGENCY SHUTDOWN ACTIVE');

    // Lift shutdown
    safetySystem.toggleEmergencyShutdown(false);
    const evalLift = safetySystem.evaluateOpportunity(opp, 10.0);
    assert.strictEqual(evalLift.safe, true);
  });

  test('should block trades if wallet balance is dry', () => {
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
    assert.strictEqual(evalDry.safe, false);
    assert.ok(evalDry.reason?.includes('balance too low'));
  });

  console.log('\n\x1b[33m[6/6] Transaction Fee Optimizer\x1b[0m');
  test('should format Jito tips and scale fees with profitability', () => {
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
    assert.ok(fees.jitoTipLamports > 0n);
    assert.ok(fees.priorityFeeMicroLamports > 0);
  });

  console.log('\n\x1b[36m==================================================\x1b[0m');
  console.log(`\x1b[36m📊 SUMMARY: Passed: ${passed} | Failed: ${failed}\x1b[0m`);
  console.log('\x1b[36m==================================================\x1b[0m\n');

  // Clean up
  rpcManager.stop();

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

run();
