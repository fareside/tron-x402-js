import "dotenv/config";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { paymentMiddleware, x402ResourceServer } from "@x402/hono";
import { HTTPFacilitatorClient } from "@x402/core/server";
import type {
  SchemeNetworkServer,
  PaymentRequirements,
  AssetAmount,
  Price,
  SupportedKind,
  Network,
} from "@x402/core/types";

// ─── TronExactServerScheme ────────────────────────────────────────────────────

class TronExactServerScheme implements SchemeNetworkServer {
  readonly scheme = "exact";

  constructor(
    private readonly tokenAddress: string, // Base58 (T...)
    private readonly tokenName: string, // EIP-712 domain name
    private readonly tokenVersion: string, // EIP-712 domain version
    private readonly tokenDecimals: number = 6,
    private readonly assetTransferMethod: "eip3009" | "permit2" = "eip3009",
  ) {}

  /**
   * Convert a user-facing price to atomic token units.
   * Supports "$0.01", "0.01", or explicit AssetAmount.
   */
  async parsePrice(price: Price, _network: Network): Promise<AssetAmount> {
    if (typeof price === "object" && "amount" in price) {
      return price as AssetAmount;
    }
    const moneyStr = String(price).replace("$", "").trim();
    const dollars = parseFloat(moneyStr);
    if (isNaN(dollars)) throw new Error(`Cannot parse price: ${price}`);
    const amount = Math.round(dollars * 10 ** this.tokenDecimals).toString();
    return { amount, asset: this.tokenAddress };
  }

  getAssetDecimals(_asset: string, _network: Network): number {
    return this.tokenDecimals;
  }

  /**
   * Inject assetTransferMethod, name, and version into payment requirements
   * so the client and facilitator know which EIP-712 domain to use.
   */
  async enhancePaymentRequirements(
    requirements: PaymentRequirements,
    _supportedKind: SupportedKind,
    _facilitatorExtensions: string[],
  ): Promise<PaymentRequirements> {
    return {
      ...requirements,
      extra: {
        assetTransferMethod: this.assetTransferMethod,
        name: this.tokenName,
        version: this.tokenVersion,
        ...requirements.extra,
      },
    };
  }
}

// ─── Configuration ────────────────────────────────────────────────────────────

const payTo = process.env.TRON_PAY_TO;
if (!payTo) {
  console.error("Missing TRON_PAY_TO env var (Base58 TRON address)");
  process.exit(1);
}

// TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf is the real USDT on Nile (confirmed via /v1/accounts).
// TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj is the address in the spec but returns zero balance.
const tokenAddress = process.env.TRON_TOKEN_ADDRESS ?? "TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf";
const tokenName = process.env.TRON_TOKEN_NAME ?? "Tether USD";
const tokenVersion = process.env.TRON_TOKEN_VERSION ?? "1";
const tokenDecimals = parseInt(process.env.TRON_TOKEN_DECIMALS ?? "6", 10);
const assetTransferMethod = (process.env.TRON_ASSET_TRANSFER_METHOD ?? "eip3009") as
  | "eip3009"
  | "permit2";

const facilitatorUrl = process.env.FACILITATOR_URL ?? "http://localhost:4023";
const MAINNET_CHAIN_ID = "tron:0x2b6653dc"
const NILE_CHAIN_ID="tron:0xcd8690dc"
const network: Network = NILE_CHAIN_ID;

// ─── x402 Resource Server Setup ───────────────────────────────────────────────

const facilitatorClient = new HTTPFacilitatorClient({ url: facilitatorUrl });
const resourceServer = new x402ResourceServer(facilitatorClient).register(
  network,
  new TronExactServerScheme(tokenAddress, tokenName, tokenVersion, tokenDecimals, assetTransferMethod),
);

// ─── Hono App ─────────────────────────────────────────────────────────────────

const app = new Hono();

app.use(
  "/api/greet",
  paymentMiddleware(
    {
      "GET /api/greet": {
        accepts: {
          scheme: "exact",
          price: "$0.01",
          network,
          payTo,
          maxTimeoutSeconds: 3600,
          extra: {
            assetTransferMethod,
            name: tokenName,
            version: tokenVersion,
          },
        },
        description: "A paid greeting — costs $0.01 in TRON stablecoin",
        mimeType: "application/json",
      },
    },
    resourceServer,
  ),
);

app.get("/api/greet", (c) => {
  return c.json({
    message: "Hello from the TRON x402 server!",
    network,
    token: tokenAddress,
    payTo,
  });
});

const port = Number(process.env.PORT ?? 4022);
serve({ fetch: app.fetch, port }, () => {
  console.log(`x402 TRON server listening at http://localhost:${port}`);
  console.log(`  GET /api/greet — costs $0.01 in ${tokenName}`);
  console.log(`  Network:               ${network}`);
  console.log(`  Token:                 ${tokenAddress}`);
  console.log(`  Pay to:                ${payTo}`);
  console.log(`  Asset transfer method: ${assetTransferMethod}`);
  console.log(`  Facilitator:           ${facilitatorUrl}`);
});
