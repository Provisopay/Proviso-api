import type { Config } from "../config.ts";
import {
  type Alerts,
  type ChainReader,
  ChainUnavailableError,
  type FileStore,
  type Mailer,
  type Ports,
  type Scanner,
  ScannerOfflineError,
  systemClock,
  type WalletVerifier,
} from "../ports/index.ts";

// Task: A-01. The real adapters. Each one that is not built yet fails closed: a read
// that cannot happen is an error, never a guess, so no route can pass a check it did not
// run. The chain reader and the wallet verifier need `@proviso/sdk` and the Stellar SDK,
// which are not dependencies yet (adding one is locked); they are the next step.

function notConfigured(what: string): never {
  throw new ChainUnavailableError(`${what} is not configured`);
}

export const unavailableChain: ChainReader = {
  codeHash: () => notConfigured("the chain reader"),
  token: () => notConfigured("the chain reader"),
  memberRoles: () => notConfigured("the chain reader"),
  order: () => notConfigured("the chain reader"),
  delivery: () => notConfigured("the chain reader"),
  budget: () => notConfigured("the chain reader"),
  budgetCount: () => notConfigured("the chain reader"),
  orderCount: () => notConfigured("the chain reader"),
  treasury: () => notConfigured("the chain reader"),
  tokenBalance: () => notConfigured("the chain reader"),
};

export const unavailableFiles: FileStore = {
  put: async () => {
    throw new Error("The file store is not configured.");
  },
  signedUrl: async () => {
    throw new Error("The file store is not configured.");
  },
  exists: async () => false,
};

export const offlineScanner: Scanner = {
  scan: async () => {
    throw new ScannerOfflineError();
  },
};

/** Alerts go to the log until a real channel exists. No private data is in an alert. */
export const logAlerts: Alerts = {
  send: async (alert) =>
    console.error(
      JSON.stringify({ alert: alert.code, severity: alert.severity, message: alert.message }),
    ),
};

export const noMailer: Mailer = {
  send: async () => {
    throw new Error("The mail adapter is not configured.");
  },
};

export const noWallet: WalletVerifier = {
  verify: async () => null,
};

export function realPorts(_config: Config): Ports {
  return {
    clock: systemClock,
    chain: unavailableChain,
    files: unavailableFiles,
    scanner: offlineScanner,
    alerts: logAlerts,
    mailer: noMailer,
    wallet: noWallet,
  };
}
