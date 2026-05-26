# Solana Arbitrage Ultra MEV Bot v3

**Solana Arbitrage Ultra MEV Bot v3** is an institutional-grade, low-latency, modular arbitrage platform designed for the Solana mainnet-beta network. The bot features real-time WebSocket market streams, multi-wallet rotation, simulation-first safety pipelines, transaction optimization (custom priority fees & Jito bundle integration), and a responsive Next.js dark-mode terminal dashboard.

---

## Technical Architecture Overview

The system architecture consists of a high-performance backend engine coupled with a real-time web terminal:

- **Scanner Engine:** Continuously tracks price feeds across Raydium, Orca, Meteora, OpenBook, Phoenix, and Lifinity pools using multi-hop routing paths. Includes volatility metrics, dynamic spread adjustments, and AI opportunity scoring.
- **Arbitrage Executor:** Handles transaction preparation, pre-flight simulation validation, atomic execution paths, timeouts, and cooldown gate checks.
- **Transaction Optimizer:** Controls priority fees based on write-locked accounts and compiles Jito tips into bundles.
- **Wallet & ATA Manager:** Encrypted private key loads, round-robin rotating wallets, and Associated Token Account (ATA) auto-provision cache logic.
- **Safety System:** Emergency kill switch, cooldown timers, slippage protection, and daily loss safeguards.
- **Dashboard UI:** Deep-navy slate interface built with Next.js, TailwindCSS, Framer Motion, and Recharts. Connects to backend via WebSockets.

---

## Installation & Setup

### Prerequisites
- Node.js 20+
- npm or pnpm
- Linux VPS (recommended for production deployment)

### Local Configuration
1. Clone the project and navigate to the directory:
   ```bash
   cd "future project kawin guys"
   ```
2. Create your `.env` configuration:
   ```bash
   cp .env.example .env
   ```
3. Open `.env` and fill in your custom mainnet endpoints, keys, and values.

---

## Deployment Instructions

### Method 1: Local Development Shell
1. Install dependencies:
   ```bash
   npm install
   ```
2. Launch the backend bot engine:
   ```bash
   npm run dev
   ```
3. Run the Next.js Dashboard UI dev server:
   ```bash
   npm run dashboard:dev
   ```
4. Access the Dashboard at: `http://localhost:3000`

### Method 2: Linux Production Server (PM2)
Ensure PM2 is installed globally, then run the deploy script:
```bash
chmod +x deploy.sh
./deploy.sh
```

### Method 3: Containerized Deployment (Docker Compose)
Launch all dependencies (Backend engine, Next.js, and Redis cache layer) in isolated containers:
```bash
docker-compose up --build -d
```

---

## Security Recommendations
- **Encrypted Env Secrets:** Always encrypt your hot wallet keys using the `WALLETS_PASSPHRASE` variable in your `.env`.
- **API Access Controls:** Secure port `3001` with local firewall restrictions (`ufw`) to prevent external callers from triggering backend route updates or toggling the emergency halt buttons.
- **Isolated Target Budgets:** Fund hot execution wallets with only the required gas and trade balances. Never store your primary treasury key on the execution VPS.
