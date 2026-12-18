"use client";

/**
 * Cüzdan katmanı: Stellar Wallets Kit ile Varial (eski Freighter), xBull, Albedo,
 * Lobstr, Rabet ve diğer Stellar cüzdanlarını destekler.
 * Kit yalnızca tarayıcıda, ilk kullanımda yüklenir.
 */

const WALLET_KEY = "kervan.wallet.v1";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;
let kitPromise: Promise<Kit> | null = null;

function savedWalletId(): string | undefined {
  try {
    return window.localStorage.getItem(WALLET_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveWalletId(id: string | null) {
  try {
    if (id) window.localStorage.setItem(WALLET_KEY, id);
    else window.localStorage.removeItem(WALLET_KEY);
  } catch {
    // depolama kapalıysa cüzdan seçimi yalnızca bu oturumda kalır
  }
}

async function kit(): Promise<Kit> {
  if (!kitPromise) {
    kitPromise = (async () => {
      const [{ StellarWalletsKit }, { defaultModules }, { Networks }] = await Promise.all([
        import("@creit.tech/stellar-wallets-kit/sdk"),
        import("@creit.tech/stellar-wallets-kit/modules/utils"),
        import("@creit.tech/stellar-wallets-kit/types"),
      ]);
      StellarWalletsKit.init({
        modules: defaultModules(),
        network: Networks.TESTNET,
        selectedWalletId: savedWalletId(),
      });
      return StellarWalletsKit;
    })();
  }
  return kitPromise;
}

/** Cüzdan seçme penceresini açar ve seçilen hesabın adresini döndürür. */
export async function connectWallet(): Promise<string> {
  const k = await kit();
  const { address } = await k.authModal();
  try {
    saveWalletId(k.selectedModule.productId);
  } catch {
    // seçili modül okunamazsa bir sonraki açılışta yeniden sorulur
  }
  return address;
}

/** Daha önce bağlanmış bir cüzdan varsa adresini sessizce döndürür. */
export async function currentAddress(): Promise<string | null> {
  if (!savedWalletId()) return null;
  try {
    const k = await kit();
    const { address } = await k.getAddress();
    return address || null;
  } catch {
    return null;
  }
}

export async function disconnectWallet() {
  saveWalletId(null);
  try {
    const k = await kit();
    await k.disconnect();
  } catch {
    // zaten bağlı değil
  }
}

export async function signXdr(xdr: string, networkPassphrase: string, address: string): Promise<string> {
  const k = await kit();
  try {
    const { signedTxXdr } = await k.signTransaction(xdr, { networkPassphrase, address });
    if (!signedTxXdr) throw new Error("Cüzdan imzalı işlem döndürmedi");
    return signedTxXdr;
  } catch (e) {
    const err = e as { message?: string; code?: number };
    throw new Error(`İmza alınamadı: ${err.message ?? String(e)}`);
  }
}
