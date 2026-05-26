import { Connection, PublicKey, SystemProgram, TransactionInstruction, ComputeBudgetProgram } from '@solana/web3.js';
import { Route } from '../types';
import { configManager } from '../config/config';
import { rpcManager } from '../rpc/rpc-manager';
import { logger } from '../utils/logger';

export class TransactionOptimizer {
  private mockMode: boolean = false;

  constructor() {
    const config = configManager.getConfig();
    this.mockMode = config.mockMode;
  }

  /**
   * Generates instructions to request compute budget (units and micro-lamports).
   */
  public createComputeBudgetInstructions(stepCount: number, recentPriorityFeeMicroLamports: number): TransactionInstruction[] {
    // 150k CU per swap step is typical
    const estimatedCU = 150000 * stepCount + 50000; // base headroom
    
    return [
      ComputeBudgetProgram.setComputeUnitLimit({
        units: estimatedCU
      }),
      ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: recentPriorityFeeMicroLamports
      })
    ];
  }

  /**
   * Queries RPC for recent priority fees and estimates what is needed to land in the next block.
   */
  public async estimatePriorityFeeMicroLamports(connection: Connection, writeLockedAccounts: PublicKey[]): Promise<number> {
    if (this.mockMode) {
      return Math.floor(Math.random() * 50000) + 10000; // 10k-60k micro-lamports (very low)
    }

    try {
      const fees = await connection.getRecentPrioritizationFees({
        lockedWritableAccounts: writeLockedAccounts
      });

      if (fees.length === 0) return 10000; // Default fallback: 10k micro-lamports

      // Extract the 75th percentile of recent fees
      const sortedFees = fees.map(f => f.prioritizationFee).sort((a, b) => a - b);
      const index = Math.floor(sortedFees.length * 0.75);
      const estimatedFee = sortedFees[index];

      // Add a 20% premium for high probability of execution, clamp between config values
      const targetFee = Math.max(15000, Math.floor(estimatedFee * 1.2));
      return targetFee;
    } catch (err) {
      logger.warn('Failed to fetch prioritization fees from RPC, using fallback', { error: (err as Error).message });
      return 25000; // Fallback: 25k micro-lamports
    }
  }

  /**
   * Builds Jito Tip transfer instruction to be appended to the transaction bundle.
   */
  public createJitoTipInstruction(fromKey: PublicKey, tipWalletAddress: string, tipLamports: bigint): TransactionInstruction {
    return SystemProgram.transfer({
      fromPubkey: fromKey,
      toPubkey: new PublicKey(tipWalletAddress),
      lamports: tipLamports
    });
  }

  /**
   * Calculates the best balance between transaction gas priority fee and Jito Tip.
   */
  public calculateOptimalFees(route: Route): { priorityFeeMicroLamports: number; jitoTipLamports: bigint } {
    const config = configManager.getConfig();

    // Default calculations
    let priorityFeeMicro = 50000; // 50k micro-lamports base
    let jitoTipLamports = BigInt(Math.floor(config.jito.defaultTipSol * 1e9));

    // Dynamic fee estimation based on expected profit
    if (config.jito.enabled) {
      const profitLamports = route.expectedProfitSol * 1e9;
      
      // Calculate tip as a percentage of the total profit
      let calculatedTipLamports = BigInt(Math.floor(profitLamports * config.jito.tipPercentOfProfit));
      
      const minTipLamports = BigInt(Math.floor(config.jito.defaultTipSol * 1e9));
      const maxTipLamports = BigInt(Math.floor(config.jito.maxTipSol * 1e9));

      if (calculatedTipLamports < minTipLamports) {
        calculatedTipLamports = minTipLamports;
      }
      if (calculatedTipLamports > maxTipLamports) {
        calculatedTipLamports = maxTipLamports;
      }

      jitoTipLamports = calculatedTipLamports;
      // In Jito, we can keep the local validator priority fee lower (e.g. 5000 micro-lamports)
      // because Jito bundle is priced primarily on the tip size.
      priorityFeeMicro = 10000;
    } else {
      // Normal transaction: scale prioritization fee with expected profit to compete in public mempool
      const multiplier = Math.min(5, Math.max(1, Math.round(route.expectedProfitSol * 10)));
      priorityFeeMicro = 100000 * multiplier; // 100k - 500k micro-lamports
    }

    return {
      priorityFeeMicroLamports: priorityFeeMicro,
      jitoTipLamports,
    };
  }

  /**
   * Helper to deduplicate accounts in transaction lists to save transaction size limit (1232 bytes).
   */
  public deduplicateAccounts(accounts: { pubkey: PublicKey; isWritable: boolean; isSigner: boolean }[]) {
    const unique = new Map<string, typeof accounts[0]>();
    
    for (const acc of accounts) {
      const key = acc.pubkey.toBase58();
      const existing = unique.get(key);
      if (existing) {
        // Upgrade flags if needed
        existing.isWritable = existing.isWritable || acc.isWritable;
        existing.isSigner = existing.isSigner || acc.isSigner;
      } else {
        unique.set(key, { ...acc });
      }
    }
    
    return Array.from(unique.values());
  }
}

export const transactionOptimizer = new TransactionOptimizer();
