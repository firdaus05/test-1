import { EventEmitter } from 'events';
import { Connection } from '@solana/web3.js';
import { logger, metricsMempoolRate } from '../utils/logger';
import { configManager } from '../config/config';
import { rpcManager } from '../rpc/rpc-manager';

export interface MempoolTxInfo {
  signature: string;
  sender: string;
  programId: string;
  swapAmountIn?: bigint;
  tokenMintIn?: string;
  tokenMintOut?: string;
  priorityFeeLamports: number;
  timestamp: number;
  sandwichRisk: 'none' | 'low' | 'high';
}

export class MempoolMonitor extends EventEmitter {
  private mockMode: boolean = false;
  private wsSubscriptionId: number | null = null;
  private mockIntervalId: NodeJS.Timeout | null = null;
  private recentTxCache: Set<string> = new Set();
  private txCounter: number = 0;
  private txRateIntervalId: NodeJS.Timeout | null = null;

  constructor() {
    super();
  }

  public start() {
    const config = configManager.getConfig();
    this.mockMode = config.mockMode;
    this.txCounter = 0;

    logger.info('Mempool & MEV Monitor started', { mockMode: this.mockMode });

    if (this.mockMode) {
      this.startMockFeed();
    } else {
      this.subscribeToLiveMempool();
    }

    // Monitor transaction flow rate
    this.txRateIntervalId = setInterval(() => {
      metricsMempoolRate.set(this.txCounter);
      this.txCounter = 0;
    }, 1000);
  }

  private startMockFeed() {
    this.mockIntervalId = setInterval(() => {
      this.txCounter++;
      
      // Randomly emit sandwich risk triggers (10% chance)
      if (Math.random() < 0.10) {
        const mockTx: MempoolTxInfo = {
          signature: Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15),
          sender: '7xkx...82H9',
          programId: 'JUP6LkbZbjS1jKKppasdpaasdhasd',
          swapAmountIn: 250_000_000_000n, // 250 SOL swap
          tokenMintIn: 'So11111111111111111111111111111111111111112',
          tokenMintOut: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
          priorityFeeLamports: 15_000_000, // 0.015 SOL
          timestamp: Date.now(),
          sandwichRisk: Math.random() > 0.4 ? 'high' : 'low',
        };

        this.emit('sandwichRiskDetected', mockTx);
        logger.warn(`MEV Warning: High slippage tx detected in mempool! Potential sandwich risk.`, {
          signature: mockTx.signature.slice(0, 10) + '...',
          swapAmountSol: Number(mockTx.swapAmountIn) / 1e9,
          risk: mockTx.sandwichRisk,
        });
      }
    }, 200); // Check 5 times per second
  }

  private subscribeToLiveMempool() {
    try {
      const connection = rpcManager.getConnection();
      // On Solana mainnet, logsSubscribe or transactionSubscribe (custom RPCs) are used.
      // We will listen to program logs of popular DEXes (like Jupiter / Raydium) to monitor trades.
      const raydiumV4 = new PublicKey('675k1g2gthHGJccqBNnCervihHT74e96P31mZ7ZWEcXj');

      this.wsSubscriptionId = connection.onLogs(
        raydiumV4,
        (logs, context) => {
          this.txCounter++;
          
          // Parse swap logs for large volume swaps
          const hasSwap = logs.logs.some(log => log.includes('Instruction: Swap') || log.includes('swap'));
          if (hasSwap) {
            // Check for large amounts (usually requires transaction details, but we flag based on log indicators)
            const isLarge = logs.logs.some(log => log.includes('swap_base_in') && log.length > 120);
            
            const txInfo: MempoolTxInfo = {
              signature: logs.signature,
              sender: 'Unknown',
              programId: raydiumV4.toBase58(),
              priorityFeeLamports: 5000, // Placeholder
              timestamp: Date.now(),
              sandwichRisk: isLarge ? 'high' : 'none',
            };

            if (isLarge) {
              this.emit('sandwichRiskDetected', txInfo);
              logger.warn(`Mempool transaction flags high slippage risk on Raydium!`, { signature: logs.signature });
            }
          }
        },
        'confirmed'
      );
      logger.info('Subscribed to Raydium program logs for live mempool monitoring');
    } catch (err) {
      logger.error('Failed to subscribe to live mempool logs', { error: (err as Error).message });
    }
  }

  /**
   * Evaluates if a target route is under frontrun / sandwich danger.
   */
  public evaluateSandwichDanger(route: any, recentMempoolTxs: MempoolTxInfo[]): { safe: boolean; reason?: string } {
    // Search mempool txs for tokens that match our route
    const matchingRisk = recentMempoolTxs.find(tx => 
      tx.sandwichRisk === 'high' && 
      (route.tokens.includes(tx.tokenMintIn) || route.tokens.includes(tx.tokenMintOut))
    );

    if (matchingRisk) {
      return {
        safe: false,
        reason: `Pending large swap on ${matchingRisk.tokenMintIn === 'So11111111111111111111111111111111111111112' ? 'SOL' : 'Tokens'} in signature ${matchingRisk.signature.slice(0, 8)}...`,
      };
    }

    return { safe: true };
  }

  public stop() {
    if (this.mockIntervalId) {
      clearInterval(this.mockIntervalId);
    }
    if (this.txRateIntervalId) {
      clearInterval(this.txRateIntervalId);
    }
    if (this.wsSubscriptionId !== null) {
      try {
        const connection = rpcManager.getConnection();
        connection.removeOnLogsListener(this.wsSubscriptionId);
      } catch (err) {
        logger.error('Failed to unsubscribe from logs', { error: (err as Error).message });
      }
    }
  }
}

// Simple PublicKey stub if loaded outside browser/node Web3 scope safely
import { PublicKey } from '@solana/web3.js';

export const mempoolMonitor = new MempoolMonitor();
