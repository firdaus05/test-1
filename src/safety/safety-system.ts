import { Opportunity, Route } from '../types';
import { configManager } from '../config/config';
import { logger, systemEmergencyStatus } from '../utils/logger';

export class SafetySystem {
  private emergencyShutdown: boolean = false;
  private cooldownActive: boolean = false;
  private lastExecutionTime: number = 0;
  private dailyLossSol: number = 0;
  private lastDailyReset: number = Date.now();
  private recentExecutions: Set<string> = new Set(); // Stores route IDs to prevent duplicates

  constructor() {
    systemEmergencyStatus.set(0);
  }

  /**
   * Evaluates if an opportunity is safe to execute.
   */
  public evaluateOpportunity(opp: Opportunity, currentSolBalance: number): { safe: boolean; reason?: string } {
    const config = configManager.getConfig();

    // 1. Emergency Kill Switch
    if (this.emergencyShutdown) {
      return { safe: false, reason: 'EMERGENCY SHUTDOWN ACTIVE' };
    }

    // 2. Cooldown system
    const now = Date.now();
    if (this.cooldownActive && (now - this.lastExecutionTime < config.safety.cooldownPeriodMs)) {
      return { safe: false, reason: `System in cooldown. Wait ${config.safety.cooldownPeriodMs - (now - this.lastExecutionTime)}ms` };
    }

    // 3. Duplicate execution check
    if (this.recentExecutions.has(opp.route.id)) {
      return { safe: false, reason: 'Duplicate execution prevented for this route ID' };
    }

    // 4. Profit threshold
    if (opp.route.netProfitSol < config.minProfitSol) {
      return { safe: false, reason: `Net profit ${opp.route.netProfitSol.toFixed(4)} SOL below threshold of ${config.minProfitSol} SOL` };
    }

    // 5. Wallet balance check (reserve at least 0.05 SOL for transaction gas)
    if (currentSolBalance < 0.05) {
      return { safe: false, reason: `Execution wallet SOL balance too low: ${currentSolBalance.toFixed(4)} SOL` };
    }

    // 6. Max Slippage check
    if (config.maxSlippageBps > 300) { // Safety ceiling of 3%
      return { safe: false, reason: `Configured slippage ${config.maxSlippageBps} bps exceeds maximum safety limit of 300 bps` };
    }

    // 7. Daily loss safety
    this.checkDailyReset();
    if (this.dailyLossSol >= config.safety.maxDailyLossSol) {
      return { safe: false, reason: `Daily loss limit reached: ${this.dailyLossSol.toFixed(2)} / ${config.safety.maxDailyLossSol} SOL` };
    }

    // 8. AI & Risk evaluation
    if (config.strategy.aiScoringEnabled) {
      if (opp.aiScore < 40) {
        return { safe: false, reason: `AI score ${opp.aiScore} is below conservative quality floor of 40` };
      }
      if (opp.riskScore > 85) {
        return { safe: false, reason: `Risk score ${opp.riskScore} exceeds safety maximum limit of 85` };
      }
    }

    return { safe: true };
  }

  private checkDailyReset() {
    const oneDay = 24 * 60 * 60 * 1000;
    if (Date.now() - this.lastDailyReset > oneDay) {
      this.dailyLossSol = 0;
      this.lastDailyReset = Date.now();
      logger.info('Daily loss counter reset to 0');
    }
  }

  public recordExecution(routeId: string) {
    const config = configManager.getConfig();
    this.lastExecutionTime = Date.now();
    this.recentExecutions.add(routeId);

    // Auto clean duplicate cache after window expires
    setTimeout(() => {
      this.recentExecutions.delete(routeId);
    }, config.safety.duplicateExecutionWindowMs);
  }

  public triggerCooldown() {
    this.cooldownActive = true;
    const config = configManager.getConfig();
    logger.warn(`Safety cooldown triggered for ${config.safety.cooldownPeriodMs}ms`);
    setTimeout(() => {
      this.cooldownActive = false;
      logger.info('Safety cooldown lifted');
    }, config.safety.cooldownPeriodMs);
  }

  public recordLoss(solAmount: number) {
    this.dailyLossSol += solAmount;
    logger.warn(`Safety System: Recorded loss of ${solAmount.toFixed(4)} SOL. Total daily loss: ${this.dailyLossSol.toFixed(4)} SOL`);
  }

  public toggleEmergencyShutdown(active: boolean) {
    this.emergencyShutdown = active;
    systemEmergencyStatus.set(active ? 1 : 0);
    if (active) {
      logger.error('!!! EMERGENCY SHUTDOWN TRIGGERED !!! All execution pathways locked.');
    } else {
      logger.info('Emergency shutdown lifted. Normal operations resuming.');
    }
  }

  public isShutdown(): boolean {
    return this.emergencyShutdown;
  }
}

export const safetySystem = new SafetySystem();
