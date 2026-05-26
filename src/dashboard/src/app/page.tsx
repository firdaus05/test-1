'use client';

import React, { useEffect, useState } from 'react';
import { 
  Play, 
  Square, 
  Cpu, 
  Database, 
  TrendingUp, 
  Activity, 
  Layers, 
  ShieldAlert, 
  Settings, 
  RefreshCw, 
  Search, 
  Zap, 
  AlertTriangle,
  History,
  Info,
  DollarSign,
  Download,
  AlertCircle
} from 'lucide-react';
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  Tooltip, 
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell
} from 'recharts';
import { motion, AnimatePresence } from 'framer-motion';

// Webpack/Recharts responsive containment fallback fix
const SimpleTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-slate-900 border border-blue-500/30 p-2 rounded text-xs text-slate-200">
        <p className="font-semibold">{label}</p>
        <p className="text-blue-400">Profit: {payload[0].value} SOL</p>
      </div>
    );
  }
  return null;
};

export default function Home() {
  const [status, setStatus] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [config, setConfig] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'config' | 'logs'>('dashboard');
  
  // Local Config Form State
  const [mockMode, setMockMode] = useState(true);
  const [minProfit, setMinProfit] = useState(0.05);
  const [slippage, setSlippage] = useState(50);
  const [rotationStrategy, setRotationStrategy] = useState('rotating');

  // Logs stream
  const [mempoolWarnings, setMempoolWarnings] = useState<any[]>([]);

  useEffect(() => {
    let ws: WebSocket;
    
    function connectWS() {
      // Points to Express WebSocket backend
      ws = new WebSocket('ws://localhost:3001');

      ws.onopen = () => {
        setWsConnected(true);
        console.log('Connected to Bot WS Engine');
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'status_update') {
            setStatus(msg.data);
          } else if (msg.type === 'analytics_update') {
            setAnalytics(msg.data);
          } else if (msg.type === 'mempool_warning') {
            setMempoolWarnings(prev => [msg.data, ...prev].slice(0, 30));
          } else if (msg.type === 'execution') {
            // Flash banner/sound alert if user wants
          }
        } catch (err) {
          console.error('WS parse error:', err);
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        console.log('WS connection lost, retrying in 3s...');
        setTimeout(connectWS, 3000);
      };
    }

    connectWS();

    // Fetch config on mount
    fetch('http://localhost:3001/api/config')
      .then(res => res.json())
      .then(data => {
        setConfig(data);
        setMockMode(data.mockMode);
        setMinProfit(data.minProfitSol);
        setSlippage(data.maxSlippageBps);
        setRotationStrategy(data.wallets.rotationStrategy);
      })
      .catch(err => console.error('Failed to load config:', err));

    return () => {
      if (ws) ws.close();
    };
  }, []);

  const handleToggleEmergency = async () => {
    if (!status) return;
    const target = !status.emergencyShutdown;
    try {
      const res = await fetch('http://localhost:3001/api/emergency-shutdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: target })
      });
      const data = await res.json();
      console.log('Emergency shutdown response:', data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        mockMode,
        minProfitSol: Number(minProfit),
        maxSlippageBps: Number(slippage),
        wallets: {
          ...config?.wallets,
          rotationStrategy
        }
      };

      const res = await fetch('http://localhost:3001/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        setConfig(data.config);
        alert('Configuration saved & engine updated successfully!');
      }
    } catch (err) {
      console.error(err);
      alert('Failed to update config');
    }
  };

  // Process data for charts
  const getChartData = () => {
    if (!analytics?.recentTrades) return [];
    
    // Aggregate profit accumulation curve
    let runningProfit = 0;
    return [...analytics.recentTrades].reverse().map((t: any) => {
      if (t.status === 'success') {
        runningProfit += t.profitRealized;
      } else {
        runningProfit -= t.gasUsed;
      }
      return {
        time: new Date(t.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        profit: parseFloat(runningProfit.toFixed(5))
      };
    });
  };

  const chartData = getChartData();

  return (
    <div className="min-h-screen flex flex-col selection:bg-blue-500/30 selection:text-blue-200">
      
      {/* HEADER NAVBAR */}
      <header className="glass-panel sticky top-0 z-50 px-6 py-4 flex items-center justify-between border-b border-blue-500/20">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Zap className="h-8 w-8 text-blue-500 fill-blue-500/20 neon-active" />
            <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-emerald-500 border-2 border-slate-950"></span>
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-wider bg-gradient-to-r from-blue-400 via-indigo-200 to-emerald-400 bg-clip-text text-transparent">
              SOLANA ARBITRAGE ULTRA MEV v3
            </h1>
            <p className="text-[10px] text-slate-400 font-mono tracking-widest uppercase">Institutional High-Performance Engine</p>
          </div>
        </div>

        {/* Global Stats bar */}
        <div className="hidden lg:flex items-center gap-6 text-xs font-mono">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-900/60 border border-slate-800">
            <span className="text-slate-500">RPC PING:</span>
            <span className="text-blue-400 font-bold">
              {status?.rpcNodes?.find((n: any) => n.isHealthy)?.latencyMs || 0}ms
            </span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-900/60 border border-slate-800">
            <span className="text-slate-500">JITO:</span>
            <span className="text-indigo-400 font-bold">{status?.healthMetrics?.jitoLatencyMs || 0}ms</span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-900/60 border border-slate-800">
            <span className="text-slate-500">ENGINE STATUS:</span>
            <span className={status?.isRunning ? "text-emerald-400 font-bold" : "text-amber-500 font-bold"}>
              {status?.isRunning ? 'ACTIVE RUNTIME' : 'IDLE'}
            </span>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded bg-slate-900/60 border border-slate-800">
            <span className="text-slate-500">WS GATEWAY:</span>
            <span className={wsConnected ? 'text-emerald-400 font-bold' : 'text-rose-500 font-bold'}>
              {wsConnected ? 'SYNC' : 'LOST'}
            </span>
          </div>
        </div>

        {/* System Controls */}
        <div className="flex items-center gap-3">
          <button 
            onClick={handleToggleEmergency}
            className={`px-4 py-2 rounded font-mono text-xs font-bold transition-all duration-300 flex items-center gap-2 shadow-lg ${
              status?.emergencyShutdown 
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 hover:bg-emerald-500/30' 
                : 'bg-rose-600 text-white border border-rose-500 hover:bg-rose-700 hover:shadow-rose-600/20'
            }`}
          >
            {status?.emergencyShutdown ? (
              <>
                <Play className="h-4 w-4 fill-emerald-400" /> RESUME ENGINE
              </>
            ) : (
              <>
                <Square className="h-4 w-4 fill-white" /> EMERGENCY HALT
              </>
            )}
          </button>
        </div>
      </header>

      {/* SUB-HEADER / TAB NAVIGATION */}
      <div className="bg-slate-950 px-6 py-2 border-b border-slate-900 flex justify-between items-center text-xs">
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={`px-4 py-2 font-medium transition-all ${
              activeTab === 'dashboard' ? 'text-blue-400 border-b-2 border-blue-500 font-semibold' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Terminal Dashboard
          </button>
          <button 
            onClick={() => setActiveTab('config')}
            className={`px-4 py-2 font-medium transition-all ${
              activeTab === 'config' ? 'text-blue-400 border-b-2 border-blue-500 font-semibold' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Strategy Configuration
          </button>
          <button 
            onClick={() => setActiveTab('logs')}
            className={`px-4 py-2 font-medium transition-all ${
              activeTab === 'logs' ? 'text-blue-400 border-b-2 border-blue-500 font-semibold' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Mempool & Logs Feed
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono bg-slate-900/60 px-3 py-1 rounded border border-slate-800/80">
          <span className="h-2 w-2 rounded-full bg-blue-500 animate-ping"></span>
          <span className="text-slate-400">NETWORK:</span>
          <span className="text-blue-400 font-bold uppercase">{status?.mockMode ? 'LOCAL MOCKNET' : 'SOLANA MAINNET-BETA'}</span>
        </div>
      </div>

      {/* CORE WORKSPACE */}
      <main className="flex-1 p-6 space-y-6">

        {status?.emergencyShutdown && (
          <div className="bg-rose-950/40 border border-rose-500/50 rounded-lg p-4 flex items-center gap-4 text-rose-200">
            <AlertTriangle className="h-6 w-6 text-rose-500 animate-bounce flex-shrink-0" />
            <div>
              <h3 className="font-bold text-sm">System Halted: Emergency Shutdown Active</h3>
              <p className="text-xs text-rose-300">All trade execution loops have been completely locked. The bot will scan and detect but will not transmit any orders until the shutdown is manually deactivated.</p>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait">
          {activeTab === 'dashboard' && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              
              {/* TOP LEVEL METRICS ROW */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                
                <div className="glass-panel rounded-xl p-5 flex items-center justify-between">
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 font-mono tracking-wider uppercase">Net Profit Realized</p>
                    <p className="text-3xl font-extrabold text-emerald-400 tracking-tight glow-text-green">
                      {status?.totalProfitSol?.toFixed(4) || '0.0000'} <span className="text-lg">SOL</span>
                    </p>
                    <p className="text-[10px] text-slate-400">≈ ${(status?.totalProfitSol * 165.2).toFixed(2) || '0.00'}</p>
                  </div>
                  <div className="p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/20">
                    <TrendingUp className="h-6 w-6 text-emerald-400" />
                  </div>
                </div>

                <div className="glass-panel rounded-xl p-5 flex items-center justify-between">
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 font-mono tracking-wider uppercase">Success Rate</p>
                    <p className="text-3xl font-extrabold text-blue-400 tracking-tight glow-text-blue">
                      {analytics?.successRate || '0.0'}%
                    </p>
                    <p className="text-[10px] text-slate-400">{analytics?.totalTrades || '0'} Executed Trades</p>
                  </div>
                  <div className="p-3 bg-blue-500/10 rounded-xl border border-blue-500/20">
                    <Activity className="h-6 w-6 text-blue-400" />
                  </div>
                </div>

                <div className="glass-panel rounded-xl p-5 flex items-center justify-between">
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 font-mono tracking-wider uppercase">Average Execution Latency</p>
                    <p className="text-3xl font-extrabold text-indigo-400 tracking-tight">
                      {analytics?.avgLatencyMs || '0'} <span className="text-lg">ms</span>
                    </p>
                    <p className="text-[10px] text-slate-400">Sub-second execution path</p>
                  </div>
                  <div className="p-3 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                    <Cpu className="h-6 w-6 text-indigo-400" />
                  </div>
                </div>

                <div className="glass-panel rounded-xl p-5 flex items-center justify-between">
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500 font-mono tracking-wider uppercase">Mempool Monitor Rate</p>
                    <p className="text-3xl font-extrabold text-amber-500 tracking-tight">
                      {status?.healthMetrics?.mempoolTxRate || '0'} <span className="text-lg">tx/s</span>
                    </p>
                    <p className="text-[10px] text-slate-400">Dynamic Jito Monitoring</p>
                  </div>
                  <div className="p-3 bg-amber-500/10 rounded-xl border border-amber-500/20">
                    <Database className="h-6 w-6 text-amber-400" />
                  </div>
                </div>

              </div>

              {/* DUAL WORKSPACE LAYOUT (ASYNCHRONOUS PANELS) */}
              <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                
                {/* COLUMN 1 & 2: LIVE CHART & OPPORTUNITIES FEED */}
                <div className="xl:col-span-2 space-y-6">
                  
                  {/* CHARTS CONTAINER */}
                  <div className="glass-panel rounded-xl p-6 border border-blue-500/20">
                    <div className="flex justify-between items-center mb-6">
                      <div>
                        <h2 className="text-sm font-bold tracking-wider text-slate-200 uppercase font-mono">Profit Performance Index</h2>
                        <p className="text-xs text-slate-400">Real-time cumulative arbitrage returns (SOL)</p>
                      </div>
                      <div className="flex gap-2">
                        <a 
                          href="http://localhost:3001/api/export-csv"
                          download="arbitrage_history.csv" 
                          className="px-3 py-1.5 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-300 hover:bg-slate-800 flex items-center gap-1.5"
                        >
                          <Download className="h-3.5 w-3.5" /> CSV EXPORT
                        </a>
                      </div>
                    </div>

                    <div className="h-64 w-full">
                      {chartData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={chartData} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                            <defs>
                              <linearGradient id="profitGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3}/>
                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                              </linearGradient>
                            </defs>
                            <XAxis dataKey="time" stroke="#475569" fontSize={9} tickLine={false} />
                            <YAxis stroke="#475569" fontSize={9} tickLine={false} />
                            <Tooltip content={<SimpleTooltip />} />
                            <Area type="monotone" dataKey="profit" stroke="#3b82f6" strokeWidth={2.5} fillOpacity={1} fill="url(#profitGrad)" />
                          </AreaChart>
                        </ResponsiveContainer>
                      ) : (
                        <div className="h-full flex items-center justify-center flex-col text-slate-500 text-xs">
                          <Activity className="h-10 w-10 text-slate-700 animate-pulse mb-2" />
                          Waiting for execution events to plot graph
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ACTIVE OPPORTUNITIES FEED */}
                  <div className="glass-panel rounded-xl p-6">
                    <h2 className="text-sm font-bold tracking-wider text-slate-200 uppercase font-mono mb-4 flex items-center gap-2">
                      <Zap className="h-4 w-4 text-amber-400 animate-pulse" /> Live Opportunity Pipeline
                    </h2>
                    
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs font-mono text-left">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-500 uppercase tracking-wider">
                            <th className="pb-3 pl-2">Expected Path</th>
                            <th className="pb-3">Spread</th>
                            <th className="pb-3">Est. Jito Tip</th>
                            <th className="pb-3">Est. Net Profit</th>
                            <th className="pb-3">AI / Risk</th>
                            <th className="pb-3 pr-2 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-900">
                          {analytics?.recentOpportunities && analytics.recentOpportunities.length > 0 ? (
                            analytics.recentOpportunities.slice(0, 7).map((opp: any) => (
                              <tr key={opp.id} className="hover:bg-slate-900/40 transition-colors">
                                <td className="py-3.5 pl-2">
                                  <div className="flex items-center gap-2">
                                    <span className="text-slate-100 font-bold bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                                      {opp.route.steps.map((s: any) => s.dex).join(' ➜ ')}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-3.5 text-blue-400 font-bold">
                                  +{opp.spreadPercentage}%
                                </td>
                                <td className="py-3.5 text-slate-400">
                                  {opp.route.estimatedJitoTipSol.toFixed(4)} SOL
                                </td>
                                <td className="py-3.5 text-emerald-400 font-bold">
                                  {opp.route.netProfitSol.toFixed(4)} SOL
                                </td>
                                <td className="py-3.5">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] ${
                                    opp.aiScore >= 80 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-blue-500/20 text-blue-400'
                                  }`}>
                                    AI: {opp.aiScore}
                                  </span>
                                  <span className="ml-1.5 text-slate-500">
                                    R: {opp.riskScore}
                                  </span>
                                </td>
                                <td className="py-3.5 pr-2 text-right">
                                  <span className="px-2 py-0.5 rounded-full text-[9px] bg-blue-500/10 text-blue-400 border border-blue-500/20 animate-pulse uppercase">
                                    Scanning
                                  </span>
                                </td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-500">
                                Scanning DEX APIs for price discrepancies...
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                </div>

                {/* COLUMN 3: SIDEBAR PANEL (WALLETS, RPCS, HEALTH MAPS) */}
                <div className="space-y-6">

                  {/* ROTATING EXECUTION WALLETS */}
                  <div className="glass-panel rounded-xl p-5 space-y-4">
                    <h2 className="text-xs font-bold font-mono tracking-widest text-slate-400 uppercase">Execution Wallets</h2>
                    
                    <div className="space-y-3">
                      {status?.wallets?.map((wallet: any, idx: number) => (
                        <div key={wallet.publicKey} className="p-3.5 bg-slate-900/60 border border-slate-800 rounded-lg flex justify-between items-center">
                          <div className="space-y-1">
                            <p className="text-xs font-bold text-slate-200">
                              Wallet {idx + 1} <span className="text-[10px] text-slate-500 font-normal">({wallet.publicKey.slice(0, 6)}...{wallet.publicKey.slice(-4)})</span>
                            </p>
                            <div className="flex gap-3 text-[10px] text-slate-400">
                              <span>USDC: {wallet.tokenBalances?.['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v']?.toFixed(2) || '0.00'}</span>
                              <span>USDT: {wallet.tokenBalances?.['Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']?.toFixed(2) || '0.00'}</span>
                            </div>
                          </div>
                          <div className="text-right">
                            <span className="text-sm font-extrabold text-emerald-400 font-mono">{wallet.solBalance.toFixed(3)}</span>
                            <span className="text-[10px] text-slate-500 block">SOL</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* RPC LOAD NODES STATUS */}
                  <div className="glass-panel rounded-xl p-5 space-y-4">
                    <h2 className="text-xs font-bold font-mono tracking-widest text-slate-400 uppercase">RPC Load Balancing Pool</h2>
                    
                    <div className="space-y-3 font-mono text-xs">
                      {status?.rpcNodes?.map((node: any) => (
                        <div key={node.url} className="flex items-center justify-between p-2.5 rounded bg-slate-950/40 border border-slate-900">
                          <div className="flex items-center gap-2">
                            <span className={`h-2 w-2 rounded-full ${node.isHealthy ? 'bg-emerald-400 shadow-sm shadow-emerald-400' : 'bg-rose-500'}`}></span>
                            <span className="text-slate-300 text-[11px] truncate max-w-[130px]">{node.alias}</span>
                          </div>
                          <div className="flex gap-4 items-center">
                            <span className="text-[10px] text-slate-500">Block: {node.blockHeight}</span>
                            <span className={`font-bold ${node.latencyMs > 200 ? 'text-rose-400' : 'text-blue-400'}`}>{node.latencyMs}ms</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* COMPONENT HEALTH MAP */}
                  <div className="glass-panel rounded-xl p-5 space-y-4">
                    <h2 className="text-xs font-bold font-mono tracking-widest text-slate-400 uppercase">Resource & Node Logs</h2>
                    
                    <div className="space-y-3 font-mono text-[10px]">
                      <div className="flex justify-between items-center pb-2 border-b border-slate-900">
                        <span className="text-slate-500">SYSTEM THREAD LOAD</span>
                        <span className="text-slate-200">{(status?.healthMetrics?.cpuUsage * 100).toFixed(1)}%</span>
                      </div>
                      <div className="flex justify-between items-center pb-2 border-b border-slate-900">
                        <span className="text-slate-500">RAM USAGE</span>
                        <span className="text-slate-200">{(status?.healthMetrics?.memoryUsageBytes / 1024 / 1024 / 1024).toFixed(2)} GB</span>
                      </div>
                      <div className="flex justify-between items-center pb-2 border-b border-slate-900">
                        <span className="text-slate-500">ATA CACHE COORD</span>
                        <span className="text-emerald-400">ACTIVE SYNCED</span>
                      </div>
                    </div>
                  </div>

                </div>

              </div>

              {/* RECENT HISTORICAL EXECUTED TRADES TRACE */}
              <div className="glass-panel rounded-xl p-6">
                <h2 className="text-sm font-bold tracking-wider text-slate-200 uppercase font-mono mb-4 flex items-center gap-2">
                  <History className="h-4 w-4 text-indigo-400" /> Transaction Execution Audit Trail
                </h2>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs font-mono text-left">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-500 uppercase tracking-wider">
                        <th className="pb-3 pl-2">Signature</th>
                        <th className="pb-3">Timestamp</th>
                        <th className="pb-3">Gas Spent</th>
                        <th className="pb-3">Profit Realized</th>
                        <th className="pb-3">Execution Latency</th>
                        <th className="pb-3 pr-2 text-right">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900">
                      {analytics?.recentTrades && analytics.recentTrades.length > 0 ? (
                        analytics.recentTrades.map((trade: any) => (
                          <tr key={trade.signature} className="hover:bg-slate-900/40 transition-colors">
                            <td className="py-3.5 pl-2">
                              <span className="text-blue-400 underline font-semibold select-all">
                                {trade.signature.slice(0, 18)}...
                              </span>
                            </td>
                            <td className="py-3.5 text-slate-400">
                              {new Date(trade.timestamp).toLocaleTimeString()}
                            </td>
                            <td className="py-3.5 text-slate-400">
                              {trade.gasUsed.toFixed(5)} SOL
                            </td>
                            <td className={`py-3.5 font-bold ${trade.status === 'success' ? 'text-emerald-400' : 'text-slate-500'}`}>
                              {trade.status === 'success' ? `+${trade.profitRealized.toFixed(4)} SOL` : '0.0000 SOL'}
                            </td>
                            <td className="py-3.5 text-slate-400">
                              {trade.latencyMs}ms
                            </td>
                            <td className="py-3.5 pr-2 text-right">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                trade.status === 'success' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                              }`}>
                                {trade.status === 'success' ? 'LANDED' : 'SLIPPED / FAIL'}
                              </span>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-slate-500">
                            Waiting for arbitrage execution triggers to log trade records...
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

            </motion.div>
          )}

          {activeTab === 'config' && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="max-w-3xl mx-auto"
            >
              <div className="glass-panel rounded-xl p-8 space-y-6">
                <div>
                  <h2 className="text-lg font-bold text-slate-200">Runtime Strategy Control Panel</h2>
                  <p className="text-xs text-slate-400">Configure safety thresholds, wallets, and execution variables dynamically without restarting the process daemon.</p>
                </div>

                <form onSubmit={handleSaveConfig} className="space-y-6 text-xs font-mono">
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    
                    <div className="space-y-2">
                      <label className="block text-slate-400 uppercase tracking-wider font-semibold">Execution Sandbox Mode</label>
                      <select 
                        value={mockMode ? 'true' : 'false'}
                        onChange={(e) => setMockMode(e.target.value === 'true')}
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2.5 text-slate-100 focus:outline-none focus:border-blue-500"
                      >
                        <option value="true">Mock Strategy (Simulation Mode)</option>
                        <option value="false">Live Execution (Mainnet Accounts)</option>
                      </select>
                      <span className="text-[10px] text-slate-500 block">Mock mode validates and simulates trades without spending real SOL gas.</span>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-slate-400 uppercase tracking-wider font-semibold">Wallet Rotation Strategy</label>
                      <select 
                        value={rotationStrategy}
                        onChange={(e) => setRotationStrategy(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2.5 text-slate-100 focus:outline-none focus:border-blue-500"
                      >
                        <option value="rotating">Rotating Round Robin</option>
                        <option value="highest-balance">Prioritize Highest SOL Balance</option>
                        <option value="single">Single Target Wallet</option>
                      </select>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-slate-400 uppercase tracking-wider font-semibold">Minimum Arbitrage Profit (SOL)</label>
                      <input 
                        type="number" 
                        step="0.001"
                        value={minProfit}
                        onChange={(e) => setMinProfit(parseFloat(e.target.value))}
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2.5 text-slate-100 focus:outline-none focus:border-blue-500 font-bold"
                      />
                      <span className="text-[10px] text-slate-500 block">Arbitrages below this threshold are skipped.</span>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-slate-400 uppercase tracking-wider font-semibold">Max Slippage Tolerance (BPS)</label>
                      <input 
                        type="number" 
                        value={slippage}
                        onChange={(e) => setSlippage(parseInt(e.target.value))}
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2.5 text-slate-100 focus:outline-none focus:border-blue-500 font-bold"
                      />
                      <span className="text-[10px] text-slate-500 block">100 Basis points = 1.00% swap slippage window.</span>
                    </div>

                  </div>

                  <div className="pt-4 border-t border-slate-900 flex justify-end">
                    <button 
                      type="submit" 
                      className="px-6 py-2.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-bold transition-all text-xs flex items-center gap-2"
                    >
                      <Settings className="h-4 w-4" /> COMMIT RUNTIME CONFIG
                    </button>
                  </div>

                </form>

              </div>
            </motion.div>
          )}

          {activeTab === 'logs' && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div className="glass-panel rounded-xl p-6 space-y-4">
                <div className="flex justify-between items-center">
                  <div>
                    <h2 className="text-sm font-bold text-slate-200 uppercase tracking-wider font-mono">Live Blockchain Mempool Events</h2>
                    <p className="text-xs text-slate-400">Streams raw transactional outputs from the monitored Jito and public block engine channels.</p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] bg-rose-500/10 text-rose-400 border border-rose-500/25 animate-pulse uppercase">
                    Mempool Tracking
                  </span>
                </div>

                <div className="bg-slate-950 rounded-lg border border-slate-900 p-4 h-96 overflow-y-auto font-mono text-[11px] space-y-2.5">
                  {mempoolWarnings.length > 0 ? (
                    mempoolWarnings.map((warn, idx) => (
                      <div key={idx} className="p-3 bg-rose-950/20 border border-rose-500/20 rounded flex items-start gap-3">
                        <AlertCircle className="h-4 w-4 text-rose-400 flex-shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="text-rose-200">
                            Potential Sandwich risk detected on swap path!
                          </p>
                          <p className="text-[10px] text-slate-500 font-mono">
                            Signature: {warn.signature} | Amount: {(Number(warn.swapAmountIn) / 1e9).toFixed(2)} SOL | Fee: {warn.priorityFeeLamports} lamports
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="h-full flex items-center justify-center text-slate-500">
                      Listening to Solana network state blocks...
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </main>

      {/* FOOTER METRIC STATUS */}
      <footer className="glass-panel px-6 py-3 border-t border-slate-900 flex items-center justify-between text-[10px] font-mono text-slate-500">
        <span>© 2026 Solana Arbitrage Ultra MEV Bot v3. All Rights Reserved.</span>
        <span>Version 3.2.0-Alpha (Secure Runtime)</span>
      </footer>

    </div>
  );
}
