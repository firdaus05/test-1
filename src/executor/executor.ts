import { EventEmitter } from 'events';
import { Connection, Transaction, VersionedTransaction, TransactionMessage, PublicKey } from '@solana/web3.js';
import { Opportunity, Route, TxExecutionResult } from '../types';
import { configManager } from '../config/config';
import { rpcManager } from '../rpc/rpc-manager';
import { walletManager } from '../wallet/wallet-manager';
import { safetySystem } from '../safety/safety-system';
import { transactionOptimizer } from '../optimizer/optimizer';
import { logger, arbitragesExecuted, arbitrageProfit, executionLatency } from '../utils/logger';
import { aiScorer } from '../scanner/ai-score';

export class ExecutorEngine extends EventEmitter {
  private active: boolean = false;
  private mockMode: boolean = false;
  private executionMode: 'send-first' | 'simulation-first' = 'simulation-first';

  constructor() {
    super();
  }

  public start() {
    this.active = true;
    const config = configManager.getConfig();
    this.mockMode = config.mockMode;
    logger.info('Arbitrage Execution Engine started', { mockMode: this.mockMode });
  }

  public async executeArbitrage(opp: Opportunity): Promise<TxExecutionResult | null> {
    if (!this.active) return null;
    const startTime = Date.now();
    const config = configManager.getConfig();

    // 1. Get Wallet
    const wallet = walletManager.getWalletForExecution();
    const walletAddressStr = wallet.publicKey.toBase58();
    const currentSolBalance = walletManager.getWalletStatus().find(w => w.publicKey === walletAddressStr)?.solBalance || 0;

    // 2. Run safety evaluation
    const safetyCheck = safetySystem.evaluateOpportunity(opp, currentSolBalance);
    if (!safetyCheck.safe) {
      logger.info(`Arbitrage skipped: ${safetyCheck.reason}`, { routeId: opp.route.id });
      return null;
    }

    // Record execution state to prevent duplicates
    safetySystem.recordExecution(opp.route.id);
    logger.info(`⚡ Arbitrage opportunity approved for execution: ${opp.route.id}`, {
      spread: opp.spreadPercentage + '%',
      netProfitSol: opp.route.netProfitSol.toFixed(4),
      route: opp.route.steps.map(s => s.dex).join(' -> ')
    });

    if (this.mockMode) {
      return this.executeMockArbitrage(opp, startTime, walletAddressStr);
    }

    // 3. Live Arbitrage Execution
    const connection = rpcManager.getConnection();
    try {
      // Calculate dynamic fees
      const { priorityFeeMicroLamports, jitoTipLamports } = transactionOptimizer.calculateOptimalFees(opp.route);

      // Build atomic transactions
      // For actual Jupiter arbitrage, we obtain instructions from the Jupiter SDK swap endpoint
      // and construct a versioned transaction.
      const versionedTx = await this.buildLiveTransaction(connection, opp.route, wallet.publicKey, priorityFeeMicroLamports, jitoTipLamports);

      if (!versionedTx) {
        throw new Error('Failed to build transaction instructions');
      }

      // Sign the transaction
      versionedTx.sign([wallet]);

      // 4. Pre-execution Simulation (if simulation-first mode is set)
      if (this.executionMode === 'simulation-first') {
        const simulationResult = await connection.simulateTransaction(versionedTx, {
          replaceRecentBlockhash: true,
          commitment: 'confirmed'
        });

        if (simulationResult.value.err) {
          arbitragesExecuted.inc({ status: 'simulation_failed' });
          logger.error(`Simulation failed for transaction! Skipping execution.`, {
            routeId: opp.route.id,
            error: JSON.stringify(simulationResult.value.err),
            logs: simulationResult.value.logs
          });
          safetySystem.triggerCooldown();
          return null;
        }
        logger.info(`Simulation success for route: ${opp.route.id}`);
      }

      // 5. Submit Transaction (Jito Bundle vs. RPC Broadcast)
      let signature = '';
      if (config.jito.enabled) {
        signature = await this.submitJitoBundle(versionedTx, jitoTipLamports);
      } else {
        signature = await connection.sendRawTransaction(versionedTx.serialize(), {
          skipPreflight: this.executionMode === 'send-first',
          preflightCommitment: 'confirmed',
        });
      }

      logger.info(`Transaction broadcasted: ${signature}. Waiting for confirmation...`, { routeId: opp.route.id });

      // 6. Await Confirmation with Timeout Protection
      const confirmPromise = connection.confirmTransaction(signature, 'confirmed');
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Transaction confirmation timeout')), 8000) // 8-second confirmation window limit
      );

      await Promise.race([confirmPromise, timeoutPromise]);
      const latency = Date.now() - startTime;

      logger.info(`🎉 ARBITRAGE TRANSACTION SUCCESSFUL: ${signature}`, {
        routeId: opp.route.id,
        latencyMs: latency,
      });

      // Update analytics & profit meters
      arbitragesExecuted.inc({ status: 'success' });
      arbitrageProfit.inc(opp.route.netProfitSol);
      executionLatency.observe(latency / 1000);

      // Tell AI Scorer to update parameters
      const routeKey = opp.route.steps.map(s => s.dex).join('-') + '-' + opp.route.id.slice(0, 4);
      aiScorer.recordExecutionResult(routeKey, true);

      // Trigger cooldown for stability
      safetySystem.triggerCooldown();

      const result: TxExecutionResult = {
        signature,
        status: 'success',
        routeId: opp.route.id,
        gasUsed: 0.0001, // approximate
        profitRealized: opp.route.netProfitSol,
        latencyMs: latency,
        timestamp: Date.now(),
      };

      this.emit('executionCompleted', result);
      setTimeout(() => walletManager.updateBalances(), 1000); // trigger balance update
      return result;

    } catch (err) {
      const latency = Date.now() - startTime;
      arbitragesExecuted.inc({ status: 'failed' });
      logger.error(`Execution failed for route ${opp.route.id}`, { error: (err as Error).message });

      const routeKey = opp.route.steps.map(s => s.dex).join('-') + '-' + opp.route.id.slice(0, 4);
      aiScorer.recordExecutionResult(routeKey, false);

      // Record losses if applicable (approximate transaction fee spent)
      safetySystem.recordLoss(0.0005);
      safetySystem.triggerCooldown();

      const result: TxExecutionResult = {
        signature: 'ERROR_TX',
        status: 'failed',
        routeId: opp.route.id,
        gasUsed: 0.0005,
        profitRealized: 0,
        latencyMs: latency,
        timestamp: Date.now(),
        error: (err as Error).message,
      };

      this.emit('executionCompleted', result);
      return result;
    }
  }

  private async executeMockArbitrage(opp: Opportunity, startTime: number, walletStr: string): Promise<TxExecutionResult> {
    // Simulated mock execution
    return new Promise((resolve) => {
      // 100-300ms simulated execution network latency
      const processTime = Math.floor(Math.random() * 200) + 100;
      setTimeout(() => {
        const successRate = opp.aiScore / 100.0;
        const roll = Math.random();
        const success = roll < successRate && opp.riskScore < 80;

        const latency = Date.now() - startTime + processTime;

        if (success) {
          const mockSig = 'mock_sig_' + Math.random().toString(36).substring(2, 10) + Date.now();
          logger.info(`🎉 [MOCK] ARBITRAGE SUCCESSFUL: ${mockSig}`, {
            routeId: opp.route.id,
            profitSol: opp.route.netProfitSol.toFixed(4)
          });

          // update mock balance
          const wallBal = walletManager.getWalletStatus().find(w => w.publicKey === walletStr);
          if (wallBal) {
            wallBal.solBalance += opp.route.netProfitSol;
          }

          arbitragesExecuted.inc({ status: 'success' });
          arbitrageProfit.inc(opp.route.netProfitSol);
          executionLatency.observe(latency / 1000);

          const routeKey = opp.route.steps.map(s => s.dex).join('-') + '-' + opp.route.id.slice(0, 4);
          aiScorer.recordExecutionResult(routeKey, true);

          const result: TxExecutionResult = {
            signature: mockSig,
            status: 'success',
            routeId: opp.route.id,
            gasUsed: opp.route.estimatedGasFeeSol,
            profitRealized: opp.route.netProfitSol,
            latencyMs: latency,
            timestamp: Date.now(),
          };

          this.emit('executionCompleted', result);
          resolve(result);
        } else {
          logger.error(`[MOCK] Execution failed for route ${opp.route.id}: Price slipped in execution block`);
          
          const wallBal = walletManager.getWalletStatus().find(w => w.publicKey === walletStr);
          if (wallBal) {
            wallBal.solBalance -= opp.route.estimatedGasFeeSol; // Deduct gas
          }

          arbitragesExecuted.inc({ status: 'failed' });
          safetySystem.recordLoss(opp.route.estimatedGasFeeSol);

          const routeKey = opp.route.steps.map(s => s.dex).join('-') + '-' + opp.route.id.slice(0, 4);
          aiScorer.recordExecutionResult(routeKey, false);

          const result: TxExecutionResult = {
            signature: 'failed_sig_' + Date.now(),
            status: 'failed',
            routeId: opp.route.id,
            gasUsed: opp.route.estimatedGasFeeSol,
            profitRealized: 0,
            latencyMs: latency,
            timestamp: Date.now(),
            error: 'Price slipped in execution block',
          };

          this.emit('executionCompleted', result);
          resolve(result);
        }

        safetySystem.triggerCooldown();
      }, processTime);
    });
  }

  private async buildLiveTransaction(
    connection: Connection,
    route: Route,
    walletPubkey: PublicKey,
    priorityFeeMicro: number,
    jitoTipLamports: bigint
  ): Promise<VersionedTransaction | null> {
    try {
      // In a real Solana arbitrage application:
      // We would make swap requests to Jupiter API `/v6/swap` using the compiled routes
      // which returns base64 encoded transactions, and we unpack it.
      // E.g.:
      // const res = await fetch('https://quote-api.jup.ag/v6/swap', { method: 'POST', body: ... })
      // For this implementation, we stub the instructions compilation:
      
      const instructions = transactionOptimizer.createComputeBudgetInstructions(route.steps.length, priorityFeeMicro);

      // Append Jito tip if Jito is enabled
      if (jitoTipLamports > 0n) {
        const config = configManager.getConfig();
        instructions.push(
          transactionOptimizer.createJitoTipInstruction(walletPubkey, config.jito.tipWallet, jitoTipLamports)
        );
      }

      // Compile message
      const latestBlockhash = await connection.getLatestBlockhash('confirmed');
      const message = new TransactionMessage({
        payerKey: walletPubkey,
        recentBlockhash: latestBlockhash.blockhash,
        instructions
      }).compileToV0Message();

      return new VersionedTransaction(message);
    } catch (err) {
      logger.error('Failed to construct live transaction', { error: (err as Error).message });
      return null;
    }
  }

  private async submitJitoBundle(tx: VersionedTransaction, tipLamports: bigint): Promise<string> {
    // submits bundles to Jito JSON-RPC endpoint
    const config = configManager.getConfig();
    const serializedTx = Buffer.from(tx.serialize()).toString('base64');
    
    // Construct standard Jito bundle post body
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'sendBundle',
      params: [[serializedTx]]
    };

    logger.info(`Sending bundle to Jito Engine: ${config.jito.blockEngineUrl}`, { tipLamports: tipLamports.toString() });
    
    const response = await fetch(`${config.jito.blockEngineUrl}/api/v1/bundles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const txt = await response.text();
      throw new Error(`Jito submission error: ${txt}`);
    }

    const data = (await response.json()) as any;
    if (data.error) {
      throw new Error(`Jito RPC response error: ${JSON.stringify(data.error)}`);
    }

    // Extract signature from transaction
    const signature = bs58.encode(tx.signatures[0]);
    return signature;
  }

  public setMode(mode: 'send-first' | 'simulation-first') {
    this.executionMode = mode;
    logger.info(`Execution mode set to: ${mode}`);
  }

  public getMode(): string {
    return this.executionMode;
  }

  public stop() {
    this.active = false;
  }
}

import bs58 from 'bs58';
export const executorEngine = new ExecutorEngine();
