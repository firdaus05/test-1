import { Keypair, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { configManager } from '../config/config';
import { WalletStatus } from '../types';
import { logger, walletBalances } from '../utils/logger';
import { rpcManager } from '../rpc/rpc-manager';
import bs58 from 'bs58';

export class WalletManager {
  private wallets: Keypair[] = [];
  private balances: Map<string, { sol: number; tokens: Record<string, number> }> = new Map();
  private ataCache: Map<string, boolean> = new Map(); // Key: "walletAddress-tokenMint" -> exists
  private currentRotationIdx: number = 0;
  private mockMode: boolean = false;

  constructor() {
    this.initialize();
  }

  public initialize() {
    const config = configManager.getConfig();
    this.mockMode = config.mockMode;
    this.wallets = [];
    this.balances.clear();
    this.ataCache.clear();
    this.currentRotationIdx = 0;

    if (this.mockMode) {
      logger.info('Wallet Manager starting in MOCK MODE - Generating dummy execution wallets');
      // Generate 3 dummy execution wallets
      for (let i = 0; i < 3; i++) {
        const dummy = Keypair.generate();
        this.wallets.push(dummy);
        this.balances.set(dummy.publicKey.toBase58(), {
          sol: 10.0 + i * 2.5, // Mock SOL
          tokens: {
            'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': 500.0, // USDC
            'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': 500.0, // USDT
          }
        });
        walletBalances.set({ public_key: dummy.publicKey.toBase58() }, 10.0 + i * 2.5);
      }
    } else {
      // Production load
      const encKeys = config.wallets.encryptedKeys;
      const passphrase = config.wallets.encryptionPassphrase;

      for (const encKey of encKeys) {
        try {
          let rawKey = encKey;
          if (passphrase) {
            rawKey = this.decryptKey(encKey, passphrase);
          }

          let keypair: Keypair;
          if (rawKey.startsWith('[') && rawKey.endsWith(']')) {
            const rawBytes = JSON.parse(rawKey);
            keypair = Keypair.fromSecretKey(new Uint8Array(rawBytes));
          } else {
            // Assume base58 private key
            const decoded = bs58.decode(rawKey);
            keypair = Keypair.fromSecretKey(decoded);
          }
          this.wallets.push(keypair);
          this.balances.set(keypair.publicKey.toBase58(), { sol: 0, tokens: {} });
          logger.info(`Loaded wallet: ${keypair.publicKey.toBase58().slice(0, 8)}...`);
        } catch (err) {
          logger.error('Failed to load execution wallet keypair', { error: (err as Error).message });
        }
      }

      if (this.wallets.length === 0) {
        logger.warn('WARNING: Running in LIVE mode but no valid wallets loaded. Defaulting to mock keypair.');
        const fallback = Keypair.generate();
        this.wallets.push(fallback);
        this.balances.set(fallback.publicKey.toBase58(), { sol: 0, tokens: {} });
      }

      // Fetch initial balances
      this.updateBalances();
    }
  }

  // Simple XOR-based/mock decryption for demonstration or env loading
  // In real production, the user would use standard decrypt algorithms
  private decryptKey(cipher: string, passphrase: string): string {
    // Decrypt key with password if required
    // If it does not start with encrypted prefix, return it as-is
    if (!cipher.startsWith('enc:')) return cipher;
    const encryptedBase64 = cipher.replace('enc:', '');
    const encryptedBytes = Buffer.from(encryptedBase64, 'base64');
    const key = Buffer.from(passphrase.padEnd(32, 'x')).slice(0, 32);

    const decrypted = Buffer.alloc(encryptedBytes.length);
    for (let i = 0; i < encryptedBytes.length; i++) {
      decrypted[i] = encryptedBytes[i] ^ key[i % key.length];
    }
    return decrypted.toString('utf8');
  }

  public async updateBalances() {
    if (this.mockMode) return;
    const connection = rpcManager.getConnection();
    const config = configManager.getConfig();

    for (const kp of this.wallets) {
      const pubkey = kp.publicKey;
      const addressStr = pubkey.toBase58();
      try {
        const solBalance = await connection.getBalance(pubkey);
        const solAmount = solBalance / 1e9;
        walletBalances.set({ public_key: addressStr }, solAmount);

        const tokenBalances: Record<string, number> = {};

        // Query whitelisted token balances
        for (const tokenMint of config.safety.tokenWhitelist) {
          if (tokenMint === 'So11111111111111111111111111111111111111112') {
            tokenBalances[tokenMint] = solAmount; // Wrapped SOL mapped to direct SOL for simplicity
            continue;
          }

          try {
            const ata = getAssociatedTokenAddressSync(new PublicKey(tokenMint), pubkey);
            const tokenAccountInfo = await connection.getTokenAccountBalance(ata);
            const amount = tokenAccountInfo.value.uiAmount || 0;
            tokenBalances[tokenMint] = amount;
            this.ataCache.set(`${addressStr}-${tokenMint}`, true);
          } catch {
            tokenBalances[tokenMint] = 0;
            this.ataCache.set(`${addressStr}-${tokenMint}`, false);
          }
        }

        this.balances.set(addressStr, { sol: solAmount, tokens: tokenBalances });
      } catch (err) {
        logger.error(`Failed to update balances for wallet: ${addressStr}`, { error: (err as Error).message });
      }
    }
  }

  public getWalletForExecution(): Keypair {
    const config = configManager.getConfig();
    const strategy = config.wallets.rotationStrategy;

    if (this.wallets.length === 0) {
      throw new Error('No execution wallets initialized!');
    }

    if (strategy === 'single') {
      return this.wallets[0];
    }

    if (strategy === 'highest-balance') {
      let highestBalanceWallet = this.wallets[0];
      let maxSol = -1;

      for (const w of this.wallets) {
        const bal = this.balances.get(w.publicKey.toBase58())?.sol || 0;
        if (bal > maxSol) {
          maxSol = bal;
          highestBalanceWallet = w;
        }
      }
      return highestBalanceWallet;
    }

    // Default 'rotating' (round-robin)
    const wallet = this.wallets[this.currentRotationIdx];
    this.currentRotationIdx = (this.currentRotationIdx + 1) % this.wallets.length;
    return wallet;
  }

  public getWalletStatus(): WalletStatus[] {
    return this.wallets.map(kp => {
      const addr = kp.publicKey.toBase58();
      const bal = this.balances.get(addr) || { sol: 0, tokens: {} };
      return {
        publicKey: addr,
        solBalance: bal.sol,
        tokenBalances: bal.tokens,
        activeCount: 0, // Filled in by executor tracking
      };
    });
  }

  public isATACached(wallet: PublicKey, tokenMint: PublicKey): boolean {
    const key = `${wallet.toBase58()}-${tokenMint.toBase58()}`;
    return this.ataCache.get(key) === true;
  }

  public cacheATA(wallet: PublicKey, tokenMint: PublicKey, exists: boolean) {
    const key = `${wallet.toBase58()}-${tokenMint.toBase58()}`;
    this.ataCache.set(key, exists);
  }

  public getWallets(): Keypair[] {
    return this.wallets;
  }
}

export const walletManager = new WalletManager();
