# Proviso API

Private details, search and indexing for [Proviso](https://github.com/Provisopay/Proviso-contracts): purchasing and budgeting on Stellar. This service is never in the path that moves money.

> **Status: scaffold.** The server starts and the database tables are drafted. Every route except the health check replies 501.

## What it will do

- Keep names, descriptions and documents private. The chain holds only their hashes
- Copy contract events into PostgreSQL, so orders and budgets are easy to search
- Sign people in with their own wallet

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
| `pnpm dev` | Starts the server on port 4000 |
| `pnpm check` | Everything CI runs: lint, types and tests |
| `pnpm test` | Tests only |
| `docker compose up -d` | Optional local PostgreSQL. Nothing uses it yet |

Try it: `curl http://127.0.0.1:4000/v1/health`

## Tests

`pnpm check` passes today. Two real tests cover the health check and the 501 reply. There are no database tests yet.

## Deployment

Not deployed anywhere.

## Layout

| Path | Contents |
|---|---|
| `src/modules/` | One folder per feature, each with routes, rules, queries and shapes |
| `src/db/schema/` | Tables. Changes need maintainer approval |
| `src/indexer/` | The only code that may write chain-derived tables |
| `drizzle/` | Migrations. None yet |

Planned routes are listed in [architecture section 7.5](https://github.com/Provisopay/Proviso-contracts/blob/main/docs/ARCHITECTURE.md#75-api).

## Environment variables

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development`, `test` or `production` |
| `PORT` | Server port |
| `DATABASE_URL` | PostgreSQL connection. The example is for local use only |
| `WEB_ORIGIN` | Address of the web app |
| `STELLAR_RPC_URL` | Stellar RPC server |
| `SEP10_SIGNING_KEY` | **Secret.** Signs sign-in challenges only. Its account must hold no funds |
| `FILES_ENDPOINT` | File storage server |
| `FILES_BUCKET` | File storage bucket |
| `FILES_ACCESS_KEY` | **Secret.** File storage key |
| `FILES_SECRET_KEY` | **Secret.** File storage key |

Only `NODE_ENV` and `PORT` are read today.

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

No license has been chosen yet (P-09 in the roadmap). Until then, all rights are reserved and outside contributions cannot be merged.
