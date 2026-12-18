# Kervan: portable trade reputation for emerging-market SMEs

> Built for **Build Your Bridge**, the Stellar & Soroban hackathon for builders from Türkiye, LatAm and APAC.

Two small businesses on different continents rarely trust each other enough to trade. The buyer fears paying upfront; the supplier fears shipping before being paid. Letters of credit solve this for big companies, but they are slow, expensive and need a bank credit line, so SMEs either wire money upfront and hope, or don't trade at all.

**Kervan** (Turkish for *caravan*: on the Silk Road, caravanserais let strangers trade safely) combines three things:

1. **Milestone escrow on Stellar** via Trustless Work: the buyer's USDC is locked; the supplier can verify it on-chain and start production without asking for a deposit.
2. **Belge Ajanı (Document Agent)**: an AI agent reads the proforma to build the escrow terms, then cross-checks the shipping documents (commercial invoice, packing list, bill of lading, certificate of origin) against the order before anyone approves a release. Every document set is fingerprinted (SHA-256) and the hash is written on-chain as milestone evidence.
3. **Kervan Pasaportu (Passport)**: a Soroban contract that records each completed trade (on time? disputed? amount *bucket* only, never the exact amount). The score is owned by the company, not by a marketplace, and it **changes the terms of the next deal**: a new supplier gets 10% released at production, a Gold supplier gets 30%.

Released funds reach the supplier's bank in local currency (VND, PHP, BRL, PEN) through **Gaian**, from a **Fystack** MPC wallet whose policy engine only allows transfers to whitelisted settlement addresses.

## Why not Alibaba Trade Assurance or a custodial escrow?

| | Platform escrow (e.g. Alibaba) | Custodial digital escrow | **Kervan** |
|---|---|---|---|
| Who holds the money | the platform | the company | a Soroban contract |
| Publicly verifiable | no | no | yes |
| Works off-platform | no | via integration | yes |
| Reputation portable | no, stays on the platform | no | **yes, the company's own on-chain record** |
| AI document checks for SMEs | no | no | yes |

## Demo flow (≈3 min)

São Paulo apparel brand *Bruna Modas* orders 3,000 T-shirts (USD 6,450) from Ho Chi Minh City workshop *Mekong Loom* (fictional companies).

1. Upload the proforma, and the agent extracts quantity, price, ports and the latest shipment date.
2. The supplier's Passport is "New", so production releases only 10% (shown live).
3. Buyer deploys and funds a Trustless Work multi-release escrow (Freighter signs).
4. Supplier uploads the production report, the agent approves it, then mark, approve and release milestone 1.
5. Supplier uploads shipping documents **with a wrong bill of lading (2,800 pcs instead of 3,000)**. The agent stops the release with a critical finding, so the supplier cannot even mark the milestone.
6. Correct documents are uploaded, the agent approves, and milestone 2 is released.
7. Payout: Fystack policy check → Gaian quote → VND to the supplier's bank (simulated, see below).
8. The trade is written to the Passport and the supplier's score jumps, so the next order gets better terms.

## Architecture

```
contracts/passport/      Soroban contract (Rust): record_trade, get_profile, score, tier, suggested_upfront_bps
web/                     Next.js app
  src/app/api/tw         Server-side bridge to the Trustless Work REST API (API key never reaches the browser)
  src/app/api/agent      Document Agent: PDF text extraction + Claude (optional) + deterministic cross-checks
  src/app/api/passport   Reads the Passport via simulation; records trades signed by the platform key
  src/app/api/payout     Fystack + Gaian payout SIMULATION
  scripts/setup-testnet  Funds the platform account, USDC trustline, deploys + initialises the Passport
  public/demo/           Demo document set (including a deliberately wrong bill of lading)
```

All escrow actions follow the same pattern: the server asks Trustless Work for an unsigned XDR, the browser signs it with Freighter, and the server submits it.

The AI never decides alone. Claude (if an API key is set) only *reads* documents; approval is driven by explicit, auditable rules (quantities, prices, parties, ports, HS codes, cartons/weights, dates). Escrow approval still needs the buyer's signature, and in Trustless Work approving a milestone does not move funds; a separate release signer does.

## What is real and what is simulated

| Part | Status |
|---|---|
| Trustless Work escrow (deploy, fund, mark, approve, release, dispute) | **real, Stellar testnet** |
| Kervan Passport contract | **real, Soroban testnet** (6 unit tests) |
| Document Agent | **real**: rule engine always runs; Claude extraction when `ANTHROPIC_API_KEY` is set |
| Gaian payout | **simulated**: Gaian has no Stellar testnet; the mock follows its documented flow (quote with rate + fees, settlement wallet, tx-hash verification) |
| Fystack MPC wallet | **simulated policy check**: Fystack's Stellar wallet does not yet sign Soroban calls, so it is used only for the classic payout leg |

Testnet amounts are scaled by `DEMO_SCALE` (default 1/1000) so the demo fits faucet balances.

## Run it

See **[KURULUM.md](KURULUM.md)** (Turkish, step by step for Windows/WSL). Short version:

```bash
# 1. Contract
cd contracts/passport
cargo test
cargo build --target wasm32v1-none --release

# 2. Web app
cd ../../web
npm install
cp .env.example .env.local           # add TRUSTLESS_WORK_API_KEY
npm run setup:testnet -- ../contracts/passport/target/wasm32v1-none/release/kervan_passport.wasm
npm run dev                           # http://localhost:3000
```

Wallets need the Freighter extension on **Testnet**, a USDC trustline (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) and testnet USDC from the Circle faucet.

## Regulatory note

Türkiye's central bank regulation prohibits using crypto assets directly or indirectly in payments, so the first corridors are LatAm ↔ APAC markets served by a licensed off-ramp partner. Türkiye is a later corridor, pending a compliant partner.

## Roadmap

- Escrow-backed receivable financing: an approved-but-unreleased milestone is a verified receivable (RWA).
- Zero-knowledge reputation proofs ("50+ trades, no disputes") without revealing counterparties.
- Carrier APIs and electronic bills of lading as additional evidence sources.
- Let other escrow providers write to the same Passport.
