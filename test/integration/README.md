# Integration tests against a local network

Task: A-08 and A-10 evidence (issue #24). Not runnable yet.

These tests will run the canonical story (allocate 1,000, order 10 x 50, accept 8,
close) on a local Stellar network through `proviso-sdk`, let the indexer follow the
contract, and compare every API response with the contract's views.

They need three things this repository does not have yet:

1. `@proviso/sdk` as a dependency (adding one is locked; the package is unpublished).
2. A real `EventSource` in `src/adapters/events.ts` built on the SDK's `decodeEvent`.
3. A local network: Docker with `stellar/quickstart`, and PostgreSQL from `compose.yml`.

Until then the same story is covered without a network by `src/indexer/indexer.test.ts`,
which replays the contract's events as the SDK would decode them.
