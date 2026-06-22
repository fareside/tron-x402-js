# tron-js

x402 exact payment scheme for TRON — client, server, and facilitator.

Implements the [x402 protocol](https://x402.org) on top of TRON's TRC-20 stablecoins (USDT/USDC). Supports two settlement methods:

- **EIP-3009** (`transferWithAuthorization`) — the payer signs an off-chain authorization; the facilitator submits the on-chain transfer directly against the token contract.
- **Permit2** — the payer signs a Permit2 witness transfer; the facilitator calls `x402ExactPermit2Proxy.settle` which atomically pulls tokens via the SUN.io Permit2 deployment.

## Packages

| Package | Description |
|---|---|
| [`server/`](server/) | x402 resource server — Hono app that gates endpoints behind payment |
| [`client/`](client/) | x402 client — makes HTTP requests and pays automatically |
| [`facilitator/`](facilitator/) | x402 facilitator — verifies and settles payments on-chain |

## Networks

| Network | CAIP-2 ID | Permit2 |
|---|---|---|
| Nile testnet | `tron:0xcd8690dc` | `TCJjTtzwRJYPapGTdyJdKcr7MqkngRRWQx` |
| Mainnet | `tron:0x2b6653dc` | `TTJxU3P8rHycAyFY4kVtGNfmnMH4ezcuM9` |

## Prerequisites

- Node.js 20+
- pnpm 11+

## Setup

```sh
pnpm install
```

Each package has its own `.env` (copy from `.env.example` and fill in your values):

```sh
cp facilitator/.env.example facilitator/.env
cp server/.env.example server/.env
cp client/.env.example client/.env
```

## Quick start

Run in three terminals:

```sh
# 1. Facilitator
cd facilitator && pnpm dev

# 2. Resource server
cd server && pnpm dev

# 3. Client (makes one paid request)
cd client && pnpm start
```
