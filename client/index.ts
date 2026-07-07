import "dotenv/config";
import TronWeb from "tronweb";
import { x402Client, wrapFetchWithPayment, decodePaymentResponseHeader } from "@x402/fetch";
import type {
  SchemeNetworkClient,
  PaymentRequirements,
  PaymentPayloadResult,
  PaymentPayloadContext,
} from "@x402/core/types";
import { privateKeyToAccount } from "viem/accounts";

// ─── Configuration ─────────────────────────────────────────────────────────────

const MAINNET_CHAIN_ID = "tron:0x2b6653dc"
const NILE_CHAIN_ID="tron:0xcd8690dc"

const NETWORK = MAINNET_CHAIN_ID

const TRON_CHAIN_IDS: Record<string, bigint> = {
  [MAINNET_CHAIN_ID]: 728126428n, // MAINNET
  [NILE_CHAIN_ID]: 3448148188n, // NILE
};

const SUN2_PERMIT: Record<string, string> = {
  [MAINNET_CHAIN_ID]: "TTJxU3P8rHycAyFY4kVtGNfmnMH4ezcuM9",
  [NILE_CHAIN_ID]: "TCJjTtzwRJYPapGTdyJdKcr7MqkngRRWQx",
}

const X402_EXACT_PERMIT2_PROXY_ADDRESS: Record<string, string> = {
  [MAINNET_CHAIN_ID]: "TNtw4Wg6uQe4bqFywtcn5qagVZesSdYBSs",
  [NILE_CHAIN_ID]: "TTjbkCh8sC4gNTWG48iWNssrLBqZq2tiTy",
}

const ENDPOINTS: Record<string, string> = {
  [MAINNET_CHAIN_ID]: "https://api.trongrid.io",
  [NILE_CHAIN_ID]: "https://api.nileex.io",
}

const ENDPOINT = ENDPOINTS[NETWORK]

const MAX_UINT256 = "999999999999999999999999999999999999999999999999999999999999999999";

const tronPrivateKey = process.env.TRON_PRIVATE_KEY;
if (!tronPrivateKey) {
  console.error("Missing TRON_PRIVATE_KEY env var");
  process.exit(1);
}

const serverUrl = process.env.RESOURCE_SERVER_URL ?? "http://localhost:4022";

const x402ExactPermit2ProxyAddress = X402_EXACT_PERMIT2_PROXY_ADDRESS[NETWORK]

// ─── Simple logger ────────────────────────────────────────────────────────────

function log(step: string, data?: unknown) {
  const prefix = `[x402:tron] ${step}`;
  if (data === undefined) {
    console.log(prefix);
  } else {
    console.log(prefix, JSON.stringify(data, bigintReplacer, 2));
  }
}

function bigintReplacer(_key: string, value: unknown) {
  return typeof value === "bigint" ? value.toString() : value;
}

// ─── TRON address utilities ───────────────────────────────────────────────────

const tronAddress = new TronWeb({ fullHost: ENDPOINT }).address;

function base58ToEvmHex(base58Addr: string): `0x${string}` {
  const tronHex = tronAddress.toHex(base58Addr);
  return `0x${tronHex.slice(2)}` as `0x${string}`;
}

function evmHexToBase58(evmHex: string): string {
  return tronAddress.fromHex(`41${evmHex.slice(2)}`);
}

// ─── TRON chain IDs ───────────────────────────────────────────────────────────

function getTronChainId(network: string): bigint {
  const id = TRON_CHAIN_IDS[network];
  if (id === undefined) throw new Error(`Unknown TRON network: ${network}`);
  return id;
}

// ─── Random bytes32 nonce ─────────────────────────────────────────────────────

function generateNonce(): `0x${string}` {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}` as `0x${string}`;
}

// ─── EIP-712 typed data types ─────────────────────────────────────────────────

const EIP3009_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

const PERMIT2_TYPES = {
  PermitWitnessTransferFrom: [
    { name: "permitted", type: "TokenPermissions" },
    { name: "spender", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
    { name: "witness", type: "Witness" },
  ],
  TokenPermissions: [
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
  ],
  Witness: [
    { name: "to", type: "address" },
    { name: "validAfter", type: "uint256" },
  ],
} as const;

// ─── TronExactClientScheme ────────────────────────────────────────────────────

type ViemSignerAccount = {
  address: `0x${string}`;
  signTypedData(args: {
    domain: {
      name?: string;
      version?: string;
      chainId?: bigint | number;
      verifyingContract?: `0x${string}`;
    };
    types: Record<string, ReadonlyArray<{ name: string; type: string }>>;
    primaryType: string;
    message: Record<string, unknown>;
  }): Promise<`0x${string}`>;
};

/**
 * Ensure the owner has approved permit2Base58 to spend at least `amount` of
 * tokenBase58. If not, submits approve(permit2, MaxUint256) from the client
 * (TRON Option 1 — client pays its own energy/bandwidth).
 *
 * On EVM the facilitator can sponsor the approve; on TRON, approve() requires
 * msg.sender == token owner, so the client must do it directly.
 */
async function ensurePermit2Allowance(
  tronWeb: TronWeb,
  tokenBase58: string,
  ownerBase58: string,
  permit2Base58: string,
  amount: bigint,
): Promise<void> {
  log("permit2 → checking allowance", { token: tokenBase58, owner: ownerBase58, spender: permit2Base58 });

  const result = await tronWeb.transactionBuilder.triggerConstantContract(
    tokenBase58,
    "allowance(address,address)",
    {},
    [{ type: "address", value: ownerBase58 }, { type: "address", value: permit2Base58 }],
    ownerBase58,
  );

  const allowance = result?.constant_result?.length
    ? BigInt(`0x${result.constant_result[0]}`)
    : 0n;

  log("permit2 → allowance", { allowance: allowance.toString(), need: amount.toString() });

  if (allowance >= amount) return;

  log("permit2 → allowance insufficient — submitting approve(Permit2, MaxUint256)");

  const txObj = await tronWeb.transactionBuilder.triggerSmartContract(
    tokenBase58,
    "approve(address,uint256)",
    { feeLimit: 50_000_000 }, // 50 TRX
    [
      { type: "address", value: permit2Base58 },
      { type: "uint256", value: MAX_UINT256 },
    ],
    ownerBase58,
  );

  if (!txObj?.transaction) throw new Error("approve: triggerSmartContract returned no transaction");

  const signed = await tronWeb.trx.sign(txObj.transaction);
  const broadcast = await tronWeb.trx.sendRawTransaction(signed);
  log("permit2 → approve tx sent", { txid: broadcast.txid });

  // Wait for confirmation (~3 s per block, up to ~30 s)
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const info = await tronWeb.trx.getTransactionInfo(broadcast.txid).catch(() => null);
    if (info?.receipt?.result) {
      if (info.receipt.result === "SUCCESS") {
        log("permit2 → approve confirmed ✓", { txid: broadcast.txid });
        return;
      }
      throw new Error(`approve tx reverted: ${info.receipt.result}`);
    }
  }

  // Still pending — continue anyway; Permit2 will reject if not confirmed
  log("permit2 → approve still pending, proceeding", { txid: broadcast.txid });
}

class TronExactClientScheme implements SchemeNetworkClient {
  readonly scheme = "exact";

  constructor(
    private readonly account: ViemSignerAccount,
    private readonly tronWeb: TronWeb,
    private readonly x402ExactPermitProxyAddress: string,
  ) {}

  async createPaymentPayload(
    x402Version: number,
    requirements: PaymentRequirements,
    _context?: PaymentPayloadContext,
  ): Promise<PaymentPayloadResult> {
    const method = (requirements.extra?.assetTransferMethod as string) ?? "eip3009";
    log("createPaymentPayload", { method, network: requirements.network, amount: requirements.amount, asset: requirements.asset });

    if (method === "eip3009") return this.createEip3009Payload(x402Version, requirements);
    if (method === "permit2") return this.createPermit2Payload(x402Version, requirements);
    throw new Error(`Unsupported assetTransferMethod: ${method}`);
  }

  private async createEip3009Payload(
    x402Version: number,
    requirements: PaymentRequirements,
  ): Promise<PaymentPayloadResult> {
    const chainId = getTronChainId(requirements.network);
    const tokenHex = base58ToEvmHex(requirements.asset);
    const payToHex = base58ToEvmHex(requirements.payTo);
    const fromHex = this.account.address;

    const now = Math.floor(Date.now() / 1000);
    const validAfter = now - 10;
    const validBefore = now + requirements.maxTimeoutSeconds;
    const nonce = generateNonce();

    const domain = {
      name: requirements.extra.name as string,
      version: requirements.extra.version as string,
      chainId,
      verifyingContract: tokenHex,
    };

    log("eip3009 → domain", domain);
    log("eip3009 → message", {
      from: fromHex,
      to: payToHex,
      value: requirements.amount,
      validAfter,
      validBefore,
      nonce,
    });

    let signature: `0x${string}`;
    try {
      signature = await this.account.signTypedData({
        domain,
        types: EIP3009_TYPES,
        primaryType: "TransferWithAuthorization",
        message: {
          from: fromHex,
          to: payToHex,
          value: BigInt(requirements.amount),
          validAfter: BigInt(validAfter),
          validBefore: BigInt(validBefore),
          nonce,
        },
      });
    } catch (err) {
      log("eip3009 → signTypedData FAILED", { error: String(err) });
      throw err;
    }

    log("eip3009 → signature", { signature });

    const result: PaymentPayloadResult = {
      x402Version,
      payload: {
        signature,
        authorization: {
          from: fromHex,
          to: payToHex,
          value: requirements.amount,
          validAfter: validAfter.toString(),
          validBefore: validBefore.toString(),
          nonce,
        },
      },
    };

    log("eip3009 → payload ready", result.payload);
    return result;
  }

  private async createPermit2Payload(
    x402Version: number,
    requirements: PaymentRequirements,
  ): Promise<PaymentPayloadResult> {
    const proxyBase58 = this.x402ExactPermitProxyAddress;
    if (!proxyBase58) {
      throw new Error(
        "x402ExactPermit2Proxy address not configured (set TRON_PERMIT2_PROXY_ADDRESS).",
      );
    }

    const chainId = getTronChainId(requirements.network);
    const permit2Base58 = SUN2_PERMIT[requirements.network];
    if (!permit2Base58) throw new Error(`No Permit2 address for ${requirements.network}`);

    const permit2Hex = base58ToEvmHex(permit2Base58);
    const proxyHex = base58ToEvmHex(proxyBase58);
    const tokenHex = base58ToEvmHex(requirements.asset);
    const payToHex = base58ToEvmHex(requirements.payTo);
    const fromHex = this.account.address;
    const fromBase58 = evmHexToBase58(fromHex);
    const tokenBase58 = requirements.asset;

    // Ensure client has approved Permit2 to spend this token.
    // On TRON, approve() requires msg.sender == token owner, so the client
    // does this directly (unlike EVM where the facilitator can sponsor it).
    await ensurePermit2Allowance(
      this.tronWeb,
      tokenBase58,
      fromBase58,
      permit2Base58,
      BigInt(requirements.amount),
    );

    const now = Math.floor(Date.now() / 1000);
    const validAfter = now - 10;
    const deadline = now + requirements.maxTimeoutSeconds;

    const nonceBytes = new Uint8Array(32);
    crypto.getRandomValues(nonceBytes);
    const nonce = BigInt(
      `0x${Array.from(nonceBytes, (b) => b.toString(16).padStart(2, "0")).join("")}`,
    );

    const domain = { name: "Permit2", chainId, verifyingContract: permit2Hex };
    const message = {
      permitted: { token: tokenHex, amount: BigInt(requirements.amount) },
      spender: proxyHex,
      nonce,
      deadline: BigInt(deadline),
      witness: { to: payToHex, validAfter: BigInt(validAfter) },
    };

    log("permit2 → domain", domain);
    log("permit2 → message", message);

    let signature: `0x${string}`;
    try {
      signature = await this.account.signTypedData({
        domain,
        types: PERMIT2_TYPES,
        primaryType: "PermitWitnessTransferFrom",
        message,
      });
    } catch (err) {
      log("permit2 → signTypedData FAILED", { error: String(err) });
      throw err;
    }

    log("permit2 → signature", { signature });

    const result: PaymentPayloadResult = {
      x402Version,
      payload: {
        signature,
        permit2Authorization: {
          permitted: { token: tokenHex, amount: requirements.amount },
          from: fromHex,
          spender: proxyHex,
          nonce: nonce.toString(),
          deadline: deadline.toString(),
          witness: { to: payToHex, validAfter: validAfter.toString() },
        },
      },
    };

    log("permit2 → payload ready", result.payload);
    return result;
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const account = privateKeyToAccount(`0x${tronPrivateKey}` as `0x${string}`);

// TronWeb with private key — used by the scheme to submit the one-time
// approve(Permit2) transaction when the client lacks Permit2 allowance.
const clientTronWeb = new TronWeb({
  fullHost: ENDPOINT,
  privateKey: tronPrivateKey,
  ...(process.env.TRON_PRO_API_KEY
    ? { headers: { "TRON-PRO-API-KEY": process.env.TRON_PRO_API_KEY } }
    : {}),
});

log("client ready", {
  evmAddress: account.address,
  tronAddress: evmHexToBase58(account.address),
  serverUrl,
});

const scheme = new TronExactClientScheme(account, clientTronWeb, x402ExactPermit2ProxyAddress);
const client = new x402Client();
client.register("tron:*", scheme);

// ── x402Client lifecycle hooks ────────────────────────────────────────────────

client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
  log("hook:beforePaymentCreation", {
    scheme: selectedRequirements.scheme,
    network: selectedRequirements.network,
    amount: selectedRequirements.amount,
    asset: selectedRequirements.asset,
    payTo: selectedRequirements.payTo,
    extra: selectedRequirements.extra,
  });
});

client.onAfterPaymentCreation(async ({ paymentPayload }) => {
  log("hook:afterPaymentCreation — payload built", {
    x402Version: paymentPayload.x402Version,
    scheme: paymentPayload.accepted.scheme,
    network: paymentPayload.accepted.network,
    payloadKeys: Object.keys(paymentPayload.payload),
  });
});

client.onPaymentCreationFailure(async ({ error }) => {
  log("hook:paymentCreationFailure", { error: error.message, stack: error.stack });
});

client.onPaymentResponse(async ({ settleResponse, paymentRequired, error }) => {
  if (error) {
    log("hook:paymentResponse — transport error", { error: error.message });
    return;
  }
  if (paymentRequired) {
    log("hook:paymentResponse — verify failed (got 402 back)", paymentRequired);
    return;
  }
  if (settleResponse) {
    if (settleResponse.success) {
      log("hook:paymentResponse — settled ✓", {
        txid: settleResponse.transaction,
        network: settleResponse.network,
        payer: settleResponse.payer,
        amount: settleResponse.amount,
      });
    } else {
      log("hook:paymentResponse — settlement FAILED", {
        errorReason: settleResponse.errorReason,
        errorMessage: settleResponse.errorMessage,
        txid: settleResponse.transaction,
      });
    }
  }
});

// ── Request ───────────────────────────────────────────────────────────────────

const url = `${serverUrl}/api/greet`;
log("→ GET", url);

const response = await wrapFetchWithPayment(fetch, client)(url);

log("← response", { status: response.status, statusText: response.statusText });

// Log all response headers for debugging
const headers: Record<string, string> = {};
response.headers.forEach((value, key) => { headers[key] = value; });
log("← headers", headers);

const body = await response.json();
log("← body", body);

const rawHeader =
  response.headers.get("PAYMENT-RESPONSE") ?? response.headers.get("X-PAYMENT-RESPONSE");
if (rawHeader) {
  try {
    log("← PAYMENT-RESPONSE (decoded)", decodePaymentResponseHeader(rawHeader));
  } catch {
    log("← PAYMENT-RESPONSE (raw)", rawHeader);
  }
} else {
  log("← no PAYMENT-RESPONSE header");
}
