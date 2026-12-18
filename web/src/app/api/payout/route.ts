import { createHash, randomUUID } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

/**
 * ÖDEME ÇIKIŞI SİMÜLASYONU (mock).
 * Gerçek üründe:
 *  1) Escrow'dan serbest kalan USDC, tedarikçi adına işletilen Fystack MPC cüzdanına gelir.
 *  2) Fystack kural motoru yalnızca beyaz listedeki Gaian takas adresine gönderime izin verir;
 *     işlem 3 imza düğümünden 2'siyle imzalanır.
 *  3) Gaian teklif (kur + ücret) verir, USDC'yi alır, tedarikçinin bankasına VND yatırır.
 * Gaian'ın Stellar testnet'i olmadığı için bu adım burada taklit edilir; ekran bunu açıkça belirtir.
 */

const ILLUSTRATIVE_RATE: Record<string, { currency: string; rate: number }> = {
  VN: { currency: "VND", rate: 26_000 }, // örnek kur, gerçek değildir
  PH: { currency: "PHP", rate: 58 },
  BR: { currency: "BRL", rate: 5.4 },
  PE: { currency: "PEN", rate: 3.7 },
};

const DAILY_LIMIT_USDC = 50_000;

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Geçersiz JSON" }, { status: 400 });

  const en = body.lang === "en";
  const amount = Number(body.amountUsdc);
  const country = String(body.country ?? "VN").toUpperCase();
  const fromAddress = String(body.fromAddress ?? "");
  if (!(amount > 0)) return Response.json({ error: "Tutar sıfırdan büyük olmalı" }, { status: 400 });
  if (fromAddress && !StrKey.isValidEd25519PublicKey(fromAddress)) {
    return Response.json({ error: "fromAddress geçersiz" }, { status: 400 });
  }
  const fx = ILLUSTRATIVE_RATE[country];
  if (!fx) return Response.json({ error: "Bu ülke Gaian kapsamında değil (VN, PH, BR, PE)" }, { status: 400 });

  // Gaian'ın her ülke için sabit bir takas adresi varmış gibi deterministik bir adres üret
  const seed = createHash("sha256").update(`kervan-gaian-settlement-${country}`).digest();
  const settlementWallet = Keypair.fromRawEd25519Seed(seed).publicKey();

  const destination = String(body.destination ?? settlementWallet);
  const whitelisted = destination === settlementWallet;
  const withinLimit = amount <= DAILY_LIMIT_USDC;
  const allowed = whitelisted && withinLimit;

  const feeUsdc = Math.round(amount * 0.005 * 1e7) / 1e7; // örnek %0,5 ücret
  const netUsdc = amount - feeUsdc;
  const fiatAmount = Math.round(netUsdc * fx.rate * 100) / 100;

  const now = Date.now();
  const at = (s: number) => new Date(now + s * 1000).toISOString();

  return Response.json({
    simulated: true,
    fystack: {
      wallet: en ? "Fystack MPC wallet (2-of-3 threshold signing)" : "Fystack MPC cüzdanı (2-of-3 eşik imza)",
      policies: [
        { rule: en ? "Destination is whitelisted (Gaian settlement address)" : "Hedef adres beyaz listede (Gaian takas adresi)", pass: whitelisted },
        {
          rule: en
            ? `Amount within daily limit (${DAILY_LIMIT_USDC.toLocaleString("en-US")} USDC)`
            : `Tutar günlük limit içinde (${DAILY_LIMIT_USDC.toLocaleString("tr-TR")} USDC)`,
          pass: withinLimit,
        },
        { rule: en ? "Signature: at least 2 of 3 nodes approved" : "İmza: 3 düğümden en az 2'si onayladı", pass: allowed },
      ],
      signers: allowed
        ? en
          ? ["mpc-node-1: signed", "mpc-node-2: signed", "mpc-node-3: standby"]
          : ["mpc-node-1: imzaladı", "mpc-node-2: imzaladı", "mpc-node-3: yedekte"]
        : [en ? "Blocked by the policy engine, no signature requested" : "İşlem kural motoru tarafından durduruldu, imza istenmedi"],
      allowed,
    },
    gaian: allowed
      ? {
          quoteId: `q_${randomUUID().slice(0, 8)}`,
          orderId: `ord_${randomUUID().slice(0, 8)}`,
          settlementWallet,
          amountUsdc: amount,
          feeUsdc,
          rate: fx.rate,
          rateNote: en
            ? "Illustrative rate (simulation). A real Gaian quote shows the live rate and fees."
            : "Örnek kur (simülasyon). Gerçek teklifte Gaian kuru ve ücretleri gösterir.",
          fiatCurrency: fx.currency,
          fiatAmount,
          bank: body.bank ?? null,
          timeline: [
            { at: at(0), text: en ? "Gaian quote received (rate + fee locked)" : "Gaian teklifi alındı (kur + ücret sabitlendi)" },
            { at: at(4), text: en ? "USDC sent to the Gaian settlement address" : "USDC, Gaian takas adresine gönderildi" },
            { at: at(9), text: en ? "Gaian verified the transfer on-chain (by tx hash)" : "Gaian transferi zincir üstünde doğruladı (tx hash ile)" },
            {
              at: at(20),
              text: en ? `${fx.currency} credited to the supplier's bank account` : `${fx.currency} tedarikçinin banka hesabına yatırıldı`,
            },
          ],
        }
      : null,
  });
}
