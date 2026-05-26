import { EventEmitter } from 'events';
import { configManager } from '../config/config';
import { Opportunity, Route, DEXType, RouteStep } from '../types';
import { logger, opportunitiesScanned, opportunitiesDetected } from '../utils/logger';
import { aiScorer } from './ai-score';

export class ScannerEngine extends EventEmitter {
  private active: boolean = false;
  private timerId: NodeJS.Timeout | null = null;
  private mockMode: boolean = false;
  private isScanning: boolean = false;

  // Track prices for mock mode
  private mockPrices: Record<string, number> = {
    'SOL': 165.25,
    'USDC': 1.00,
    'USDT': 1.00,
    'mSOL': 192.10,
    'JitoSOL': 188.50,
  };

  constructor() {
    super();
  }

  public start() {
    if (this.active) return;
    this.active = true;
    const config = configManager.getConfig();
    this.mockMode = config.mockMode;

    logger.info('Scanner Engine started', {
      intervalMs: config.scanIntervalMs,
      mockMode: this.mockMode
    });

    this.runScanLoop();
  }

  private async runScanLoop() {
    if (!this.active) return;
    const config = configManager.getConfig();

    if (!this.isScanning) {
      this.isScanning = true;
      try {
        await this.scan();
      } catch (err) {
        logger.error('Error during scanner execution:', { error: (err as Error).message });
      } finally {
        this.isScanning = false;
      }
    }

    this.timerId = setTimeout(() => {
      this.runScanLoop();
    }, config.scanIntervalMs);
  }

  private async scan() {
    const config = configManager.getConfig();
    opportunitiesScanned.inc({ dex_route: 'all' });

    let opportunities: Opportunity[] = [];

    if (this.mockMode) {
      opportunities = this.generateMockOpportunities();
    } else {
      opportunities = await this.queryLiveMarkets();
    }

    // Filter by minimum profit
    const profitable = opportunities.filter(opp => {
      // Filter token blacklists
      const containsBlacklisted = opp.route.tokens.some(t => config.safety.tokenBlacklist.includes(t));
      if (containsBlacklisted) return false;

      // Filter min profit
      return opp.route.netProfitSol >= config.minProfitSol;
    });

    if (profitable.length > 0) {
      // Sort: highest profit net profit first
      profitable.sort((a, b) => b.route.netProfitSol - a.route.netProfitSol);
      
      for (const opp of profitable) {
        opportunitiesDetected.inc({ dex_route: opp.route.steps.map(s => s.dex).join('-') });
        this.emit('opportunity', opp);
      }
    }
  }

  private generateMockOpportunities(): Opportunity[] {
    const config = configManager.getConfig();
    const list: Opportunity[] = [];

    // Simulate price fluctuation
    const fluctuation = (Math.random() - 0.5) * 0.008; // 0.8% max fluctuation
    this.mockPrices.SOL = this.mockPrices.SOL * (1 + fluctuation);
    aiScorer.trackPrice('SOL-USDC', this.mockPrices.SOL);

    // Mock 3 types of arbitrage paths
    const paths = [
      {
        tokens: [
          'So11111111111111111111111111111111111111112', // SOL
          'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
          'So11111111111111111111111111111111111111112'  // SOL
        ],
        symbols: ['SOL', 'USDC', 'SOL'],
        dexes: ['Raydium', 'Orca'] as DEXType[],
        inputSol: 10,
        spread: 0.008 + (Math.random() * 0.015), // 0.8% - 2.3%
      },
      {
        tokens: [
          'So11111111111111111111111111111111111111112', // SOL
          'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
          'So11111111111111111111111111111111111111112'  // SOL
        ],
        symbols: ['SOL', 'USDT', 'SOL'],
        dexes: ['Orca', 'Meteora'] as DEXType[],
        inputSol: 20,
        spread: 0.005 + (Math.random() * 0.012),
      },
      {
        tokens: [
          'So11111111111111111111111111111111111111112', // SOL
          'mSoLzZy4nWUNpoNWwJg8tTXNMu8gmL2FD87pCAw6gaj',   // mSOL
          'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
          'So11111111111111111111111111111111111111112'  // SOL
        ],
        symbols: ['SOL', 'mSOL', 'USDC', 'SOL'],
        dexes: ['Jupiter', 'Phoenix', 'Raydium'] as DEXType[], // Multi-hop!
        inputSol: 15,
        spread: 0.012 + (Math.random() * 0.02),
      }
    ];

    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      // Random skip chance to simulate scan interval gaps
      if (Math.random() > 0.45) continue;

      const inputAmount = BigInt(p.inputSol * 1e9);
      const expectedOutputAmount = BigInt(Math.floor(p.inputSol * (1 + p.spread) * 1e9));

      const steps: RouteStep[] = p.dexes.map((dex, idx) => ({
        dex,
        poolId: `mock-pool-${dex.toLowerCase()}-${idx}`,
        inputMint: p.tokens[idx],
        outputMint: p.tokens[idx + 1],
        feeBps: 20, // 0.2%
      }));

      const estGasFeeSol = 0.0005 + (steps ? steps.length * 0.0002 : 0.0004);
      const estJitoTipSol = p.spread * p.inputSol * config.jito.tipPercentOfProfit;

      const expectedProfitSol = Number(expectedOutputAmount - inputAmount) / 1e9;
      const expectedProfitUsd = expectedProfitSol * this.mockPrices.SOL;
      const netProfitSol = expectedProfitSol - estGasFeeSol - estJitoTipSol;

      const route: Route = {
        id: `mock-route-${Date.now()}-${i}`,
        steps,
        tokens: p.tokens,
        inputAmount,
        expectedOutputAmount,
        expectedProfitSol,
        expectedProfitUsd,
        estimatedGasFeeSol: estGasFeeSol,
        estimatedJitoTipSol: estJitoTipSol,
        netProfitSol,
        latencyMs: Math.floor(Math.random() * 30) + 10, // 10-40ms scanner latency
        stale: false,
      };

      const scores = aiScorer.scoreOpportunity(route);

      list.push({
        id: route.id,
        route,
        spreadPercentage: parseFloat((p.spread * 100).toFixed(3)),
        riskScore: scores.riskScore,
        aiScore: scores.aiScore,
        volatilityIndex: scores.volatilityIndex,
        timestamp: Date.now(),
      });
    }

    return list;
  }

  private async queryLiveMarkets(): Promise<Opportunity[]> {
    // Live mode scans via Jupiter HTTP /quote endpoint or RPC direct logs.
    // We implement a dual loop checking popular liquid pools.
    const config = configManager.getConfig();
    const list: Opportunity[] = [];
    const solMint = 'So11111111111111111111111111111111111111112';

    // We scan SOL -> Token -> SOL loops
    const targetTokens = config.safety.tokenWhitelist.filter(t => t !== solMint);

    for (const token of targetTokens) {
      try {
        const start = Date.now();
        const amountSol = 10; // 10 SOL trade size
        const amountLamports = amountSol * 1e9;

        // Fetch quote SOL -> Token
        const urlA = `https://quote-api.jup.ag/v6/quote?inputMint=${solMint}&outputMint=${token}&amount=${amountLamports}&slippageBps=${config.maxSlippageBps}`;
        const resA = await fetch(urlA);
        if (!resA.ok) continue;
        const quoteA = (await resA.json()) as any;

        // Extract received token amount
        const intermediaryAmount = quoteA.outAmount;

        // Fetch quote Token -> SOL
        const urlB = `https://quote-api.jup.ag/v6/quote?inputMint=${token}&outputMint=${solMint}&amount=${intermediaryAmount}&slippageBps=${config.maxSlippageBps}`;
        const resB = await fetch(urlB);
        if (!resB.ok) continue;
        const quoteB = (await resB.json()) as any;

        const finalAmountLamports = BigInt(quoteB.outAmount);
        const inputAmount = BigInt(amountLamports);

        if (finalAmountLamports > inputAmount) {
          const expectedProfitSol = Number(finalAmountLamports - inputAmount) / 1e9;
          const spread = expectedProfitSol / amountSol;

          const steps: RouteStep[] = [
            {
              dex: 'Jupiter',
              poolId: 'jup-aggregator-a',
              inputMint: solMint,
              outputMint: token,
              feeBps: 10,
            },
            {
              dex: 'Jupiter',
              poolId: 'jup-aggregator-b',
              inputMint: token,
              outputMint: solMint,
              feeBps: 10,
            }
          ];

          const estGasFeeSol = 0.001; // standard prioritize gas limit
          const estJitoTipSol = expectedProfitSol * config.jito.tipPercentOfProfit;
          const netProfitSol = expectedProfitSol - estGasFeeSol - estJitoTipSol;

          const route: Route = {
            id: `live-route-${Date.now()}-${token.slice(0, 4)}`,
            steps,
            tokens: [solMint, token, solMint],
            inputAmount,
            expectedOutputAmount: finalAmountLamports,
            expectedProfitSol,
            expectedProfitUsd: expectedProfitSol * 165.0, // base estimated rate
            estimatedGasFeeSol: estGasFeeSol,
            estimatedJitoTipSol: estJitoTipSol,
            netProfitSol,
            latencyMs: Date.now() - start,
            stale: false,
          };

          const scores = aiScorer.scoreOpportunity(route);

          list.push({
            id: route.id,
            route,
            spreadPercentage: parseFloat((spread * 100).toFixed(3)),
            riskScore: scores.riskScore,
            aiScore: scores.aiScore,
            volatilityIndex: scores.volatilityIndex,
            timestamp: Date.now(),
          });
        }
      } catch (err) {
        logger.debug(`Error checking live arbitrage loop for token: ${token}`, { error: (err as Error).message });
      }
    }

    return list;
  }

  public stop() {
    this.active = false;
    if (this.timerId) {
      clearTimeout(this.timerId);
    }
  }
}

export const scannerEngine = new ScannerEngine();
