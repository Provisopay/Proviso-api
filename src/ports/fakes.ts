// Task: A-01 (issue #1). Test versions of every port. Each one records what it was
// asked so tests can assert on it, and each can be told to fail.

import {
  type Alert,
  type Alerts,
  type ChainBudget,
  type ChainDelivery,
  type ChainOrder,
  type ChainReader,
  type ChainTreasury,
  ChainUnavailableError,
  type Clock,
  type FileStore,
  type Mail,
  type Mailer,
  type Ports,
  type Scanner,
  ScannerOfflineError,
  type ScanResult,
  type WalletVerifier,
} from "./index.ts";

export class FakeClock implements Clock {
  private current: Date;
  constructor(start = new Date("2027-01-01T00:00:00Z")) {
    this.current = start;
  }
  now(): Date {
    return new Date(this.current);
  }
  set(date: Date): void {
    this.current = new Date(date);
  }
  advance(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

export interface FakeContract {
  codeHash: string;
  token: string;
  members: Map<string, number>;
  orders: Map<bigint, ChainOrder>;
  deliveries: Map<string, ChainDelivery>;
  budgets: Map<number, ChainBudget>;
  treasury: ChainTreasury;
  tokenBalance: bigint;
}

/** A chain with a few contracts on it. `down = true` makes every read fail. */
export class FakeChain implements ChainReader {
  readonly contracts = new Map<string, FakeContract>();
  down = false;
  readonly calls: string[] = [];

  addContract(contractId: string, partial: Partial<FakeContract> = {}): FakeContract {
    const contract: FakeContract = {
      codeHash: "ab".repeat(32),
      token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      members: new Map(),
      orders: new Map(),
      deliveries: new Map(),
      budgets: new Map(),
      treasury: { unallocated: 0n, custody: 0n },
      tokenBalance: 0n,
      ...partial,
    };
    this.contracts.set(contractId, contract);
    return contract;
  }

  private get(contractId: string, call: string): FakeContract | undefined {
    this.calls.push(call);
    if (this.down) throw new ChainUnavailableError();
    return this.contracts.get(contractId);
  }

  async codeHash(contractId: string): Promise<string | null> {
    return this.get(contractId, `codeHash:${contractId}`)?.codeHash ?? null;
  }
  async token(contractId: string): Promise<string> {
    const c = this.get(contractId, `token:${contractId}`);
    if (c === undefined) throw new ChainUnavailableError("no contract at that address");
    return c.token;
  }
  async memberRoles(contractId: string, address: string): Promise<number> {
    return this.get(contractId, `member:${address}`)?.members.get(address) ?? 0;
  }
  async order(contractId: string, poId: bigint): Promise<ChainOrder | null> {
    return this.get(contractId, `order:${poId}`)?.orders.get(poId) ?? null;
  }
  async delivery(contractId: string, poId: bigint, number: number): Promise<ChainDelivery | null> {
    return (
      this.get(contractId, `delivery:${poId}:${number}`)?.deliveries.get(`${poId}:${number}`) ??
      null
    );
  }
  async budget(contractId: string, budgetId: number): Promise<ChainBudget | null> {
    return this.get(contractId, `budget:${budgetId}`)?.budgets.get(budgetId) ?? null;
  }
  async budgetCount(contractId: string): Promise<number> {
    return this.get(contractId, "budgetCount")?.budgets.size ?? 0;
  }
  async orderCount(contractId: string): Promise<bigint> {
    return BigInt(this.get(contractId, "orderCount")?.orders.size ?? 0);
  }
  async treasury(contractId: string): Promise<ChainTreasury> {
    const c = this.get(contractId, "treasury");
    if (c === undefined) throw new ChainUnavailableError("no contract at that address");
    return { ...c.treasury };
  }
  async tokenBalance(contractId: string): Promise<bigint> {
    const c = this.get(contractId, "tokenBalance");
    if (c === undefined) throw new ChainUnavailableError("no contract at that address");
    return c.tokenBalance;
  }
}

export class FakeFiles implements FileStore {
  readonly stored = new Map<string, { bytes: Uint8Array; contentType: string }>();
  readonly links: { key: string; ttlSeconds: number }[] = [];
  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.stored.set(key, { bytes, contentType });
  }
  async signedUrl(key: string, ttlSeconds: number): Promise<string> {
    this.links.push({ key, ttlSeconds });
    return `https://files.test/${key}?expires=${ttlSeconds}`;
  }
  async exists(key: string): Promise<boolean> {
    return this.stored.has(key);
  }
}

export class FakeScanner implements Scanner {
  offline = false;
  /** Bytes that the fake calls infected. */
  readonly signatures: Uint8Array[] = [];
  readonly scanned: number[] = [];
  async scan(bytes: Uint8Array): Promise<ScanResult> {
    if (this.offline) throw new ScannerOfflineError();
    this.scanned.push(bytes.length);
    const text = Buffer.from(bytes).toString("latin1");
    for (const sig of this.signatures) {
      if (text.includes(Buffer.from(sig).toString("latin1"))) {
        return { status: "infected", detail: "test signature" };
      }
    }
    return { status: "clean" };
  }
}

export class FakeAlerts implements Alerts {
  readonly sent: Alert[] = [];
  async send(alert: Alert): Promise<void> {
    this.sent.push(alert);
  }
}

export class FakeMailer implements Mailer {
  readonly sent: Mail[] = [];
  failing = false;
  async send(mail: Mail): Promise<void> {
    if (this.failing) throw new Error("mail server unreachable");
    this.sent.push(mail);
  }
}

/** Accepts `signed` of the form `signed-by:<address>:<challenge>`; anything else fails. */
export class FakeWallet implements WalletVerifier {
  async verify(challenge: string, signed: string): Promise<string | null> {
    const prefix = "signed-by:";
    if (!signed.startsWith(prefix)) return null;
    const rest = signed.slice(prefix.length);
    const colon = rest.indexOf(":");
    if (colon === -1) return null;
    const address = rest.slice(0, colon);
    return rest.slice(colon + 1) === challenge ? address : null;
  }
}

export function fakePorts(overrides: Partial<Ports> = {}): Ports & {
  clock: FakeClock;
  chain: FakeChain;
  files: FakeFiles;
  scanner: FakeScanner;
  alerts: FakeAlerts;
  mailer: FakeMailer;
  wallet: FakeWallet;
} {
  return {
    clock: new FakeClock(),
    chain: new FakeChain(),
    files: new FakeFiles(),
    scanner: new FakeScanner(),
    alerts: new FakeAlerts(),
    mailer: new FakeMailer(),
    wallet: new FakeWallet(),
    ...(overrides as Record<string, never>),
  };
}
