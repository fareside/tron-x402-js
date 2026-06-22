# server

x402 resource server for TRON. Gates HTTP endpoints behind micropayments using the [x402 protocol](https://x402.org).

Built with [Hono](https://hono.dev) and `@x402/hono`. Implements `TronExactServerScheme` — a custom x402 scheme that converts dollar prices to atomic TRC-20 token units and injects EIP-712 domain metadata (token name, version, transfer method) into payment requirements.

## Endpoints

| Method | Path | Price | Description |
|---|---|---|---|
| `GET` | `/api/greet` | $0.01 | Returns a JSON greeting — costs $0.01 in the configured stablecoin |

## Environment variables

Copy `.env.example` to `.env` and fill in your values.

| Variable | Required | Default | Description |
|---|---|---|---|
| `TRON_PAY_TO` | yes | — | Base58 TRON address to receive payments |
| `TRON_TOKEN_ADDRESS` | no | USDT on Nile | TRC-20 token address (Base58) |
| `TRON_TOKEN_NAME` | no | `Tether USD` | EIP-712 domain `name` — must match on-chain value |
| `TRON_TOKEN_VERSION` | no | `1` | EIP-712 domain `version` — must match on-chain value |
| `TRON_TOKEN_DECIMALS` | no | `6` | Token decimals |
| `TRON_ASSET_TRANSFER_METHOD` | no | `eip3009` | `eip3009` or `permit2` |
| `FACILITATOR_URL` | no | `http://localhost:4023` | URL of the running facilitator |
| `PORT` | no | `4022` | HTTP port |

## Run

```sh
pnpm dev
```

The server listens on `http://localhost:4022` by default.
