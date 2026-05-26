import { Opportunity, Route } from '../types';
import { logger } from '../utils/logger';

export class AIScorer {
  private volatilityHistory: Map<string, number[]> = new Map();
  private routeSuccessStats: Map<string, { success: number; total: number }> = new Map();

  constructor() {
    // Populate some default stats for common routes to simulate ML history
    this.routeSuccessStats.set('Raydium-Orca-USDC', { success: 92, total: 100 });
    this.routeSuccessStats.set('Orca-Meteora-USDT', { success: 85, total: 100 });
    this.routeSuccessStats.set('Jupiter-Raydium-mSOL', { success: 96, total: 100 });
  }

  /**
   * Tracks volatility of a token pair by recording price variations.
   */
  public trackPrice(pairKey: string, price: number) {
    if (!this.volatilityHistory.has(pairKey)) {
      this.volatilityHistory.set(pairKey, []);
    }
    const history = this.volatilityHistory.get(pairKey)!;
    history.push(price);
    if (history.length > 50) {
      history.shift(); // Keep moving window of 50 samples
    }
  }

  /**
   * Calculates volatility index between 0.0 (stable) and 1.0 (extremely volatile).
   */
  public getVolatilityIndex(pairKey: string): number {
    const history = this.volatilityHistory.get(pairKey);
    if (!history || history.length < 5) return 0.15; // default moderate volatility

    const mean = history.reduce((sum, val) => sum + val, 0) / history.length;
    const variance = history.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / history.length;
    const stdDev = Math.sqrt(variance);

    // Normalize standard deviation relative to mean
    const relativeVolatility = mean > 0 ? stdDev / mean : 0;
    
    // Scale to range 0.0 - 1.0 (clamping maximums)
    const scaled = Math.min(relativeVolatility * 15, 1.0);
    return Math.max(scaled, 0.02);
  }

  /**
   * Predicts price impact of swap size based on available pool reserves or Jupiter quotes.
   */
  public predictPriceImpact(inputAmount: bigint, baseReserve: bigint): number {
    if (baseReserve === 0n) return 0.99; // 99% impact on zero liquidity
    
    // Constant product formula impact approximation: dx / (x + dx)
    const dx = Number(inputAmount);
    const x = Number(baseReserve);
    const impact = dx / (x + dx);
    return parseFloat(impact.toFixed(4));
  }

  /**
   * Evaluates and scores an opportunity. Returns a score between 0 and 100.
   */
  public scoreOpportunity(route: Route): { aiScore: number; riskScore: number; volatilityIndex: number } {
    const routeKey = route.steps.map(s => s.dex).join('-') + '-' + route.id.slice(0, 4);
    
    // 1. Calculate volatility
    const pairKey = route.tokens.slice(0, 2).join('-');
    const volIndex = this.getVolatilityIndex(pairKey);

    // 2. Compute Risk Score (0-100, where higher is riskier)
    let riskScore = 15; // base risk

    // Add risk for multi-hop
    if (route.steps.length > 2) riskScore += 20;

    // Add risk based on volatility
    riskScore += volIndex * 40;

    // Add risk for small margins
    if (route.expectedProfitSol < 0.08) {
      riskScore += 15;
    }

    // 3. Compute AI Opportunity Score (0-100, where higher is better execution likelihood)
    let aiScore = 70; // base score

    // Boost score if we have historical success with these DEXes
    const stats = this.routeSuccessStats.get(routeKey);
    if (stats) {
      const successRate = stats.success / stats.total;
      aiScore += (successRate - 0.5) * 30; // Shift score up or down by up to 15 points
    }

    // Penalty for high volatility (harder to land transaction)
    aiScore -= volIndex * 25;

    // Penalty for higher risk scores
    aiScore -= (riskScore / 100) * 15;

    // Bonus for high expected profits
    const profitBonus = Math.min(route.expectedProfitSol * 100, 20);
    aiScore += profitBonus;

    // Clamp scores
    aiScore = Math.max(5, Math.min(99, Math.round(aiScore)));
    riskScore = Math.max(5, Math.min(99, Math.round(riskScore)));

    return {
      aiScore,
      riskScore,
      volatilityIndex: parseFloat(volIndex.toFixed(4)),
    };
  }

  /**
   * Tracks dynamic outcomes for future optimization.
   */
  public recordExecutionResult(routeKey: string, success: boolean) {
    const stats = this.routeSuccessStats.get(routeKey) || { success: 0, total: 0 };
    stats.total++;
    if (success) stats.success++;
    this.routeSuccessStats.set(routeKey, stats);
  }

  /**
   * Adjusts slippage toleration dynamically according to volatility.
   */
  public getAdaptiveSlippage(volIndex: number, baseSlippageBps: number): number {
    // If volatility is extremely high, we actually want lower slippage limits
    // to protect against toxic flow or being sandwiched.
    // However, if volatility is very low, we can afford tight slippage to optimize profit.
    if (volIndex > 0.6) {
      // High volatility: restrict slippage window to prevent bad executions
      return Math.max(10, Math.round(baseSlippageBps * 0.6));
    } else if (volIndex < 0.1) {
      // Low volatility: standard slippage is safe
      return baseSlippageBps;
    }
    return baseSlippageBps;
  }
}

export const aiScorer = new AIScorer();
