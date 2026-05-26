import { TxExecutionResult, Opportunity } from '../types';
import fs from 'fs';
import path from 'path';

export interface PerformanceStats {
  totalTrades: number;
  successRate: number;
  totalProfitSol: number;
  avgLatencyMs: number;
  dexProfits: Record<string, number>;
  routeSuccessRate: Record<string, { success: number; total: number }>;
}

export class AnalyticsManager {
  private history: TxExecutionResult[] = [];
  private scannedHistory: Opportunity[] = [];
  private stats: PerformanceStats = {
    totalTrades: 0,
    successRate: 0,
    totalProfitSol: 0,
    avgLatencyMs: 0,
    dexProfits: {},
    routeSuccessRate: {},
  };

  private dbPath = 'logs/analytics_db.json';

  constructor() {
    this.loadHistory();
  }

  private loadHistory() {
    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (fs.existsSync(this.dbPath)) {
        const fileContent = fs.readFileSync(this.dbPath, 'utf8');
        this.history = JSON.parse(fileContent);
        this.recalculateStats();
      }
    } catch {
      this.history = [];
    }
  }

  private saveHistory() {
    try {
      fs.writeFileSync(this.dbPath, JSON.stringify(this.history, null, 2), 'utf8');
    } catch (err) {
      // Fail silently
    }
  }

  public recordOpportunityScanned(opp: Opportunity) {
    this.scannedHistory.push(opp);
    if (this.scannedHistory.length > 100) {
      this.scannedHistory.shift();
    }
  }

  public recordExecution(result: TxExecutionResult, opp?: Opportunity) {
    this.history.push(result);
    if (this.history.length > 1000) {
      this.history.shift(); // Keep database small
    }
    this.saveHistory();
    this.recalculateStats();

    // Dynamically track DEX statistics if opportunity routes are provided
    if (opp) {
      const dexes = opp.route.steps.map(s => s.dex);
      for (const dex of dexes) {
        if (!this.stats.dexProfits[dex]) this.stats.dexProfits[dex] = 0;
        if (result.status === 'success') {
          this.stats.dexProfits[dex] += result.profitRealized / dexes.length;
        }
      }

      const routeKey = dexes.join('->');
      if (!this.stats.routeSuccessRate[routeKey]) {
        this.stats.routeSuccessRate[routeKey] = { success: 0, total: 0 };
      }
      this.stats.routeSuccessRate[routeKey].total++;
      if (result.status === 'success') {
        this.stats.routeSuccessRate[routeKey].success++;
      }
    }
  }

  private recalculateStats() {
    const total = this.history.length;
    if (total === 0) return;

    const successes = this.history.filter(h => h.status === 'success');
    const successRate = (successes.length / total) * 100;
    
    const profit = successes.reduce((sum, h) => sum + h.profitRealized, 0) -
                   this.history.reduce((sum, h) => sum + h.gasUsed, 0);

    const totalLatency = this.history.reduce((sum, h) => sum + h.latencyMs, 0);

    this.stats.totalTrades = total;
    this.stats.successRate = parseFloat(successRate.toFixed(2));
    this.stats.totalProfitSol = parseFloat(profit.toFixed(6));
    this.stats.avgLatencyMs = Math.round(totalLatency / total);
  }

  public getStats() {
    return {
      ...this.stats,
      recentTrades: this.history.slice(-30).reverse(),
      recentOpportunities: this.scannedHistory.slice(-15).reverse()
    };
  }

  public exportCSV(): string {
    if (this.history.length === 0) {
      return 'timestamp,routeId,status,profitRealized,gasUsed,latencyMs,error\n';
    }

    let csv = 'timestamp,routeId,status,profitRealized,gasUsed,latencyMs,error\n';
    for (const row of this.history) {
      const errorMsg = row.error ? `"${row.error.replace(/"/g, '""')}"` : '';
      csv += `${new Date(row.timestamp).toISOString()},${row.routeId},${row.status},${row.profitRealized},${row.gasUsed},${row.latencyMs},${errorMsg}\n`;
    }
    return csv;
  }
}

export const analyticsManager = new AnalyticsManager();
