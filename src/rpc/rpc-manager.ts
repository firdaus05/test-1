import { Connection } from '@solana/web3.js';
import { RPCNodeStatus } from '../types';
import { configManager } from '../config/config';
import { logger, rpcLatency } from '../utils/logger';

export class RPCManager {
  private nodes: RPCNodeStatus[] = [];
  private connections: Map<string, Connection> = new Map();
  private activeUrl: string = '';
  private intervalId: NodeJS.Timeout | null = null;
  private mockMode: boolean = false;

  constructor() {
    this.initialize();
  }

  public initialize() {
    const config = configManager.getConfig();
    this.mockMode = config.mockMode;
    const urls = config.rpc.urls;

    this.nodes = urls.map((url, idx) => ({
      url,
      alias: `RPC-${idx + 1}-${new URL(url).hostname}`,
      isHealthy: true,
      latencyMs: 0,
      blockHeight: 0,
      lastCheck: 0,
    }));

    for (const url of urls) {
      if (!this.mockMode) {
        this.connections.set(url, new Connection(url, {
          commitment: 'confirmed',
          confirmTransactionInitialTimeout: config.rpc.timeoutMs,
        }));
      }
    }

    if (urls.length > 0) {
      this.activeUrl = urls[0];
    }

    logger.info('RPC Manager initialized', { nodes: this.nodes.map(n => n.alias) });

    // Initial check
    this.performHealthChecks();

    // Schedule regular health checks
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
    this.intervalId = setInterval(() => {
      this.performHealthChecks();
    }, config.rpc.healthCheckIntervalMs);
  }

  private async performHealthChecks() {
    const config = configManager.getConfig();
    const checks = this.nodes.map(async (node) => {
      if (this.mockMode) {
        // Simulated health check
        node.latencyMs = Math.floor(Math.random() * 80) + 20; // 20-100ms
        node.blockHeight = node.blockHeight === 0 ? 250000000 : node.blockHeight + 1;
        node.isHealthy = true;
        node.lastCheck = Date.now();
        return;
      }

      const connection = this.connections.get(node.url);
      if (!connection) return;

      const startTime = Date.now();
      try {
        // Test query (getSlot)
        const slot = await Promise.race([
          connection.getSlot(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Timeout')), config.rpc.timeoutMs)
          )
        ]);

        const latency = Date.now() - startTime;
        node.latencyMs = latency;
        node.blockHeight = slot;
        node.isHealthy = true;
        node.lastCheck = Date.now();

        // Record metrics
        rpcLatency.observe({ rpc_url: node.alias, method: 'getSlot' }, latency / 1000);
      } catch (err) {
        node.isHealthy = false;
        node.latencyMs = 9999;
        node.lastCheck = Date.now();
        logger.warn(`RPC Health Check failed for node: ${node.alias}`, { url: node.url, error: (err as Error).message });
      }
    });

    await Promise.all(checks);
    this.electBestRPC();
  }

  private electBestRPC() {
    const healthyNodes = this.nodes.filter(n => n.isHealthy);
    if (healthyNodes.length === 0) {
      logger.error('CRITICAL: All RPC endpoints are unhealthy!');
      return;
    }

    // Sort by latency ascending
    healthyNodes.sort((a, b) => a.latencyMs - b.latencyMs);

    const bestNode = healthyNodes[0];
    if (bestNode.url !== this.activeUrl) {
      logger.info(`RPC Failover: Switched to ${bestNode.alias} (Latency: ${bestNode.latencyMs}ms, Block: ${bestNode.blockHeight})`, {
        oldUrl: this.activeUrl,
        newUrl: bestNode.url,
      });
      this.activeUrl = bestNode.url;
    }
  }

  public getConnection(): Connection {
    if (this.mockMode) {
      // In mock mode we return a stubbed Connection. We will cast it to Connection
      // for TS compile, but in reality we'll mock operations inside execution/scanning.
      return {} as Connection;
    }

    const conn = this.connections.get(this.activeUrl);
    if (!conn) {
      throw new Error(`No active connection found for URL: ${this.activeUrl}`);
    }
    return conn;
  }

  public getActiveNode(): RPCNodeStatus | null {
    return this.nodes.find(n => n.url === this.activeUrl) || null;
  }

  public getAllNodes(): RPCNodeStatus[] {
    return [...this.nodes];
  }

  public stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
  }
}

export const rpcManager = new RPCManager();
