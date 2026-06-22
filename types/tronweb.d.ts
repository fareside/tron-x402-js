/**
 * Minimal TronWeb v5 type declarations.
 * TronWeb does not ship TypeScript types; this covers the subset used by tron-js.
 */
declare module "tronweb" {
  interface TronWebOptions {
    fullHost?: string;
    privateKey?: string;
    headers?: Record<string, string>;
  }

  interface TronParameter {
    type: string;
    value: unknown;
  }

  interface SmartContractOptions {
    feeLimit?: number;
    callValue?: number;
  }

  interface ConstantContractResult {
    result: { result: boolean };
    constant_result: string[];
    energy_used?: number;
  }

  interface SmartContractResult {
    result: { result: boolean };
    transaction: Record<string, unknown>;
  }

  interface TransactionInfo {
    id?: string;
    receipt?: { result?: string; energy_usage?: number };
  }

  interface BroadcastResult {
    txid: string;
    result?: boolean;
    message?: string;
  }

  interface AddressUtils {
    toHex(base58: string): string;
    fromHex(hex: string): string;
  }

  interface TransactionBuilder {
    triggerConstantContract(
      contractAddress: string,
      functionSelector: string,
      options: object,
      parameters: TronParameter[],
      issuerAddress: string,
    ): Promise<ConstantContractResult>;

    triggerSmartContract(
      contractAddress: string,
      functionSelector: string,
      options: SmartContractOptions,
      parameters: TronParameter[],
      issuerAddress: string,
    ): Promise<SmartContractResult>;
  }

  interface Trx {
    sign(
      transaction: Record<string, unknown>,
      privateKey?: string,
    ): Promise<Record<string, unknown>>;
    sendRawTransaction(
      transaction: Record<string, unknown>,
    ): Promise<BroadcastResult>;
    getTransactionInfo(txid: string): Promise<TransactionInfo | null>;
  }

  class TronWeb {
    constructor(options: TronWebOptions);

    defaultAddress: {
      hex: string;
      base58: string;
    };

    address: AddressUtils;
    transactionBuilder: TransactionBuilder;
    trx: Trx;
  }

  export = TronWeb;
}
