import type { EventSource } from "../indexer/reader.ts";

// Task: A-08. The real event source decodes contract events with `@proviso/sdk`
// (`decodeEvent`) over the Stellar RPC `getEvents` call. The SDK is not a dependency
// yet, and adding one is locked, so this source fails closed: the indexer makes no
// progress and the monitoring job raises the lag alert instead of guessing.

export const unavailableSource: EventSource = {
  read: async () => {
    throw new Error("The event source is not configured: proviso-sdk is not installed.");
  },
  latest: async () => {
    throw new Error("The event source is not configured: proviso-sdk is not installed.");
  },
};
