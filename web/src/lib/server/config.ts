import "server-only";
import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";

function env(name: string, fallback = ""): string {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : fallback;
}

export const config = {
  twApiKey: env("TRUSTLESS_WORK_API_KEY"),
  twBaseUrl: env("TRUSTLESS_WORK_BASE_URL", "https://dev.api.trustlesswork.com"),
  rpcUrl: env("STELLAR_RPC_URL", "https://soroban-testnet.stellar.org"),
  networkPassphrase: env(
    "STELLAR_NETWORK_PASSPHRASE",
    "Test SDF Network ; September 2015",
  ),
  usdcIssuer: env(
    "USDC_ISSUER",
    "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  ),
  platformSecret: env("PLATFORM_SECRET_KEY"),
  passportId: env("PASSPORT_CONTRACT_ID"),
  demoScale: Number(env("DEMO_SCALE", "0.001")) || 0.001,
  /** Demo hesap çifti. Değiştirmek, sicili temiz yeni bir alıcı/satıcı çifti üretir. */
  demoAccountSet: env("DEMO_ACCOUNT_SET"),
  anthropicKey: env("ANTHROPIC_API_KEY"),
  anthropicModel: env("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
};

export function platformKeypair(): Keypair | null {
  if (!config.platformSecret) return null;
  try {
    return Keypair.fromSecret(config.platformSecret);
  } catch {
    return null;
  }
}

/**
 * Tek cüzdanla demo yapılırken Pasaport kontratı alıcı ile satıcının aynı adres
 * olmasına izin vermez. Bu yüzden demo modunda karşı taraf (alıcı) olarak
 * platform anahtarından türetilen sabit bir adres kullanılır.
 */
export function demoKeypair(role: "buyer" | "seller"): Keypair | null {
  if (!config.platformSecret) return null;
  const set = config.demoAccountSet ? `-${config.demoAccountSet}` : "";
  const seed = createHash("sha256").update(`kervan-demo-${role}${set}:${config.platformSecret}`).digest();
  return Keypair.fromRawEd25519Seed(seed);
}

function demoCounterparty(): string | null {
  return demoKeypair("buyer")?.publicKey() ?? null;
}

export function publicConfig() {
  const kp = platformKeypair();
  return {
    platformAddress: kp?.publicKey() ?? null,
    demoCounterparty: demoCounterparty(),
    demoAccounts:
      kp && demoKeypair("buyer") && demoKeypair("seller")
        ? { buyer: demoKeypair("buyer")!.publicKey(), seller: demoKeypair("seller")!.publicKey() }
        : null,
    networkPassphrase: config.networkPassphrase,
    usdcIssuer: config.usdcIssuer,
    demoScale: config.demoScale,
    trustlessWorkReady: Boolean(config.twApiKey),
    passportReady: Boolean(config.passportId && kp),
    aiReady: Boolean(config.anthropicKey),
  };
}

export type PublicConfig = ReturnType<typeof publicConfig>;
