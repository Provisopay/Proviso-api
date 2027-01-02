# Proviso API

Private details, search and indexing for [Proviso](https://github.com/Provisopay/Proviso-contracts): purchasing and budgeting on Stellar. This service is never in the path that moves money.

> **Status: phase 5 built, not yet wired to the network.** Every route works against the in-memory data layer and is tested. The real chain reader, event source and wallet verifier need `@proviso/sdk`, which is not a dependency yet; until then they fail closed.

## What it does

- Keeps names, descriptions and documents private. The chain holds only their hashes
- Copies contract events into PostgreSQL, so orders and budgets are easy to search
- Signs people in with their own wallet
- Tells each person what they can act on, exports payments and budgets as CSV, and lets an Admin grant read-only auditor access

If this service is offline or wrong, funds are not at risk. The contract decides.

| Repository | Job |
|---|---|
| [Proviso-contracts](https://github.com/Provisopay/Proviso-contracts) | The rules and the money |
| [Proviso-sdk](https://github.com/Provisopay/Proviso-sdk) | Safe access to the contract |
| **Proviso-api** (this one) | Private details, search and indexing |
| [Proviso-web](https://github.com/Provisopay/Proviso-web) | The app people use |

## Install

Needs Node 22 or later and [pnpm](https://pnpm.io/installation).

```bash
git clone https://github.com/Provisopay/Proviso-api.git
cd Proviso-api
pnpm setup:dev
```

## Usage

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the server on port 4000 (needs `DATABASE_URL`) |
| `pnpm worker` | Starts the indexer and the scheduled jobs on pg-boss |
| `pnpm check` | Everything CI runs: lint, types, the API description and tests |
| `pnpm test` | Tests only |
| `pnpm openapi` | Rewrites `openapi.json` from the route schemas |
| `pnpm db:generate` | Writes a migration from the schema |
| `docker compose up -d` | Local PostgreSQL |
| `sh scripts/restore-check.sh` | Backup, restore into a scratch database, verify hashes |

Try it: `curl http://127.0.0.1:4000/v1/health`

## Tests

`pnpm check` runs 99 tests without a network or a database: the app is built on an in-memory copy of the tables (`src/db/memory.ts`) and fake ports (`src/ports/fakes.ts`) for the chain, the file store, the scanner, mail, alerts and the wallet. The seed in `src/db/seed.ts` has an order in every state. The Drizzle versions of the repositories compile but are not exercised by tests yet; see `test/integration/README.md`.

## Deployment

Not deployed anywhere.

## Layout

| Path | Contents |
|---|---|
| `src/modules/` | One folder per feature, each with routes, rules, queries and shapes |
| `src/ports/` | Interfaces to the outside world, and their test versions |
| `src/adapters/` | The real versions of the ports. Those that need the SDK fail closed for now |
| `src/db/schema/` | Tables. Changes need maintainer approval |
| `src/db/memory.ts` | The same tables in memory, for tests |
| `src/indexer/` | The only code that may write chain-derived tables |
| `src/jobs/` | Hourly balance comparison, monitoring and notifications |
| `drizzle/` | Migrations. Never edit a merged one |
| `openapi.json` | The API description, generated from the route schemas |

Routes are described in `openapi.json` and listed in [architecture section 7.5](https://github.com/Provisopay/Proviso-contracts/blob/main/docs/ARCHITECTURE.md#75-api).

## Environment variables

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development`, `test` or `production` |
| `PORT` | Server port |
| `DATABASE_URL` | PostgreSQL connection. The example is for local use only |
| `WEB_ORIGIN` | Address of the web app. Every request that changes data must come from it |
| `HOME_DOMAIN` | The site name a sign-in challenge is bound to |
| `STELLAR_NETWORK` | `testnet` or `local`. Named in every challenge |
| `KNOWN_CODE_HASHES` | Published contract code hashes. Only these can be registered |
| `SESSION_TTL_SECS` | How long a session lasts |
| `MAX_UPLOAD_BYTES` | Largest upload |
| `STELLAR_RPC_URL` | Stellar RPC server |
| `SEP10_SIGNING_KEY` | **Secret.** Signs sign-in challenges only. Its account must hold no funds |
| `FILES_ENDPOINT` | File storage server |
| `FILES_BUCKET` | File storage bucket |
| `FILES_ACCESS_KEY` | **Secret.** File storage key |
| `FILES_SECRET_KEY` | **Secret.** File storage key |

`STELLAR_RPC_URL`, `SEP10_SIGNING_KEY` and the `FILES_*` values are not read yet: the adapters that need them wait on the SDK.

## Contributing

1. Pick an issue labelled [`ready`](https://github.com/Provisopay/Proviso-api/issues?q=is%3Aopen+label%3Aready). Nothing blocks those.
2. Wait to be assigned.
3. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [the limits](docs/Constraints.md) first.

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Report security problems [privately](SECURITY.md).

## Read next

- [Architecture essentials](docs/ARCHITECTURE_ESSENTIALS.md): the design in two pages
- [Full architecture](https://github.com/Provisopay/Proviso-contracts/blob/main/docs/ARCHITECTURE.md), [data flows](https://github.com/Provisopay/Proviso-contracts/blob/main/docs/FLOW.md) and [requirements](https://github.com/Provisopay/Proviso-contracts/blob/main/docs/PRD.md)
- [Roadmap](https://github.com/Provisopay/Proviso-contracts/blob/main/ROADMAP.md): all remaining work
- [AGENTS.md](AGENTS.md): rules for coding agents

## License

[Apache-2.0](LICENSE).
