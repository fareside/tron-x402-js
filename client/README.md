# client

x402 client for TRON. Makes a single HTTP request to the resource server and pays automatically using the x402 protocol.

Implements `TronExactClientScheme` which builds payment payloads via EIP-712 typed-data signatures (viem). Supports both settlement methods:

- **EIP-3009** — signs a `TransferWithAuthorization` against the token contract domain.
- **Permit2** — ensures the token has a Permit2 allowance (submitting an on-chain `approve` if needed), then signs a `PermitWitnessTransferFrom`.

The client registers for all `tron:*` networks and wraps `fetch` with automatic payment handling via `@x402/fetch`.

## Environment variables

Copy `.env.example` to `.env` and fill in your values.

| Variable | Required | Default | Description |
|---|---|---|---|
| `TRON_PRIVATE_KEY` | yes | — | 32-byte hex private key (no `0x` prefix); this account pays |
| `RESOURCE_SERVER_URL` | no | `http://localhost:4022` | URL of the resource server to call |
| `TRON_FULL_HOST` | no | `https://nile.trongrid.io` | TronGrid node URL (needed for Permit2 allowance check) |
| `TRON_PRO_API_KEY` | no | — | TronGrid Pro API key |
| `TRON_PERMIT2_PROXY_ADDRESS` | no | — | Required when the server uses `permit2` transfer method |

The paying account must hold the TRC-20 token configured on the server and enough TRX for energy/bandwidth (Permit2 path only, for the one-time `approve` transaction).

## Run

```sh
pnpm start
```

Makes a `GET /api/greet` request to the resource server, pays the 402 challenge automatically, and logs the response and settlement details.
