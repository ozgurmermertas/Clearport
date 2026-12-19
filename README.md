# Clearport

**Trade with strangers. Carry your reputation.**

Clearport lets two small businesses on different continents trade without a bank: the buyer's USDC is locked in a milestone escrow on Stellar, an AI Document Agent checks the shipping documents before any money moves, and every completed trade is written to the supplier's on-chain **Trade Passport**, a reputation record the company owns and takes anywhere.

**Live demo: https://clearport-gamma.vercel.app** (Stellar testnet; press *Start the quick demo*, no wallet needed)

> Built for **Build Your Bridge** (Stellar Chile × Stellar Türkiye × Rise In), December 2026.
> Track: **Build Your Bridge**, category **Payments & Remittances**. Runs on **Stellar testnet** only.

![Clearport home](docs/home.png)

## The problem

A São Paulo clothing brand wants 3,000 T-shirts from a workshop in Ho Chi Minh City. The buyer is afraid to pay upfront; the supplier is afraid to ship before being paid. Big companies solve this with a **letter of credit**: a bank holds the money and pays only when the shipping documents match the order. For SMEs a letter of credit is slow, expensive and needs a bank credit line. So small firms either wire the money and hope, or don't trade at all.

And when they do trade successfully, the track record stays inside whatever marketplace they used. The next new buyer starts from zero again.

## What Clearport does

1. **Milestone escrow on Stellar (Trustless Work).** The order is split into *production* and *shipment* milestones. The buyer locks USDC once; the supplier can check the locked funds publicly and start production without asking for a deposit.
2. **Document Agent.** It reads the proforma invoice to build the escrow terms (quantity, unit price, ports, latest shipment date). At each milestone it cross-checks the seller's documents (commercial invoice, packing list, bill of lading, certificate of origin) against the order and against each other. A critical mismatch blocks the milestone. Each document set is fingerprinted (SHA-256) and the hash goes on-chain as milestone evidence.
3. **Trade Passport (Soroban contract).** When a trade ends, its outcome (on time? disputed? amount *bucket*, never the exact amount; document-set hash) is recorded on-chain. The resulting score **changes the terms of the next deal**: a new supplier gets 10% released at production, a Gold supplier gets 30%.
4. **Local-currency payout.** Released USDC goes from a Fystack MPC wallet (policy-checked) to Gaian, which pays the supplier's bank in local currency (simulated, see below).

![Document Agent stopping a payment](docs/document-agent.png)

*The seller uploads a bill of lading for 2,800 pcs instead of 3,000. The agent blocks the milestone, so the seller cannot even mark it as done.*

### Why not a marketplace escrow?

| | Marketplace escrow (e.g. Alibaba Trade Assurance) | Custodial escrow service | **Clearport** |
|---|---|---|---|
| Who holds the money | the platform | the company | a Soroban contract |
| Publicly verifiable | no | no | yes |
| Works outside one marketplace | no | via integration | yes |
| Reputation is portable | no | no | **yes, the company's own on-chain record** |
| Document checks for SMEs | no | no | yes |

## Stellar tools used

| Tool | How Clearport uses it |
|---|---|
| **Trustless Work** (multi-release escrow, REST API) | Deploy, fund, change milestone status (with document hash as evidence), approve, release, dispute. The server gets unsigned XDR from Trustless Work; the wallet (or the demo signer) signs; the server submits. Platform address = dispute resolver, 0.5% platform fee. |
| **Soroban smart contract** (`contracts/passport`, Rust) | The Trade Passport: `record_trade`, `get_profile`, `score`, `tier`, `suggested_upfront_bps`. Only an approved recorder (the platform) can write; duplicate escrows and self-trades are rejected. |
| **Stellar testnet USDC** | Escrow currency. The app opens the USDC trustline for the user and swaps XLM to test USDC on the **Stellar DEX** (`pathPaymentStrictReceive`), since the Circle faucet no longer offers Stellar testnet. |
| **Stellar Wallets Kit** | Lets users sign with xBull, Albedo, Varial (formerly Freighter) and others. |
| **Horizon + Soroban RPC** | Account and balance checks, contract simulation (reads) and transaction submission. |
| **Fystack + Gaian** | Payout leg: Fystack policy engine (whitelisted settlement address, limits) and Gaian quote to local currency. **Simulated** in this MVP. |

### Deployed on testnet

| | Address |
|---|---|
| Trade Passport contract | [`CB6O3ZE6WQOKLVXTK7D2S6QJCYKWMNLLAY4VAO5YSH2ODKKWUWROF2JZ`](https://stellar.expert/explorer/testnet/contract/CB6O3ZE6WQOKLVXTK7D2S6QJCYKWMNLLAY4VAO5YSH2ODKKWUWROF2JZ) |
| Platform account (recorder, dispute resolver) | [`GDNZ4ZYADGAE66GJVFH7Z2FIFPKZM4BM6YCLUBQBFDHJTJNODQLAQ46Q`](https://stellar.expert/explorer/testnet/account/GDNZ4ZYADGAE66GJVFH7Z2FIFPKZM4BM6YCLUBQBFDHJTJNODQLAQ46Q) |

Each order's escrow can be opened in the public Trustless Work Escrow Viewer from the order screen.

## Demo walkthrough (about 3 minutes)

Fictional companies: **Bruna Modas Ltda.** (buyer, São Paulo) orders 3,000 T-shirts for USD 6,450 from **Mekong Loom Garment Co.** (seller, Ho Chi Minh City). On testnet, amounts are scaled 1/1000 (6.45 USDC).

1. **Home → Prepare demo accounts.** Two testnet accounts (buyer and seller) are funded, get a USDC trustline and test USDC. In *quick demo* mode the server signs for them, so there are no wallet pop-ups. *Start with my own wallet* runs the same flow with real wallet signatures.
2. **New order → Use the demo proforma.** The agent extracts the terms. The seller's Trade Passport is *New*, so production releases only 10%.
3. **Buyer view:** create the escrow, lock 6.45 USDC. **Invite the seller** produces a link that opens the order in seller view.
4. **Seller view:** upload the demo production report → the agent approves → *Mark with evidence*. **Buyer view:** approve → release milestone 1.
5. **Seller view:** shipment documents **with a wrong B/L** → the agent stops the payment. Then the correct set → approved → mark. **Buyer view:** approve → release.
6. **Pay the supplier in local currency** (Fystack → Gaian simulation, USDC → VND).
7. **Record trade on the Passport** → the seller's score and tier go up, so the next order starts with better terms. Anyone can look a company up in the **Passport** tab.

The whole UI switches between **Turkish and English** (TR | EN in the header).

![Buyer view of an order](docs/buyer-view.png)

## Run it locally

Requirements: Node.js 20+, Rust with the `wasm32v1-none` target, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+ (required by soroban-sdk 30), a Trustless Work API key (dev environment).

```bash
# 1. Build and test the Soroban contract
cd contracts/passport
cargo test
stellar contract build            # -> target/wasm32v1-none/release/clearport_passport.wasm

# 2. Web app
cd ../../web
npm install
cp .env.example .env.local        # put your TRUSTLESS_WORK_API_KEY in .env.local
npm run setup:testnet -- ../contracts/passport/target/wasm32v1-none/release/clearport_passport.wasm
npm run dev                        # http://localhost:3000
```

`setup:testnet` creates and funds the platform account, opens its USDC trustline, uploads and deploys the contract, initialises it, registers the platform as recorder, and writes `PLATFORM_SECRET_KEY` and `PASSPORT_CONTRACT_ID` into `.env.local`. Never commit `.env.local`.

Optional: set `ANTHROPIC_API_KEY` to let Claude read free-form documents. Without it the agent uses a deterministic rule-based extractor that works on the demo documents.

A step-by-step Windows guide in Turkish is in [KURULUM.md](KURULUM.md).

## Architecture

```
contracts/passport/        Soroban contract (Rust) + unit tests
web/                       Next.js app (TypeScript)
  src/app/api/tw           Server bridge to Trustless Work (API key never reaches the browser)
  src/app/api/demo         Quick demo: two derived testnet accounts, server-side signing (testnet only)
  src/app/api/agent        Document Agent: PDF text extraction, optional Claude, deterministic cross-checks
  src/app/api/passport     Reads the Passport by simulation; records trades signed by the platform key
  src/app/api/trustline    USDC trustline + XLM→USDC DEX swap (unsigned tx for the wallet)
  src/app/api/payout       Fystack + Gaian payout simulation
  scripts/setup-testnet    One-command testnet setup
  public/demo/             Demo documents, including a deliberately wrong bill of lading
```

The AI never decides alone. It reads documents; the approval logic is explicit and auditable (quantities, prices, parties, ports, HS code, cartons, weights, dates). Releasing money still needs the buyer's signature, and in Trustless Work approving a milestone does not move funds by itself.

## What is real and what is simulated

| Part | Status |
|---|---|
| Trustless Work escrow (deploy, fund, mark, approve, release, dispute) | **Real**, Stellar testnet |
| Trade Passport contract | **Real**, Soroban testnet, 6 unit tests |
| Document Agent | **Real**: rule engine always on; Claude extraction when a key is set |
| USDC trustline and XLM→USDC swap | **Real**, Stellar testnet DEX |
| Gaian payout | **Simulated**: follows Gaian's documented flow (quote with rate and fee, settlement wallet). Rates are illustrative. |
| Fystack MPC wallet | **Simulated** policy check |
| Order storage | Browser storage + invite link; escrow state is re-read from the chain ("Refresh from chain") |

## Regulatory note

Türkiye's central bank rules prohibit using crypto assets directly or indirectly for payments, so the first corridors are LatAm ↔ Southeast Asia through licensed off-ramp partners. Türkiye comes later, with a compliant partner.

## Roadmap

- Shared order storage (database or on-chain index) and email/passkey sign-in with embedded wallets for non-crypto SMEs.
- Live Gaian and Fystack integration on their sandboxes.
- Escrow-backed receivable financing: an approved but unreleased milestone is a verified receivable.
- Zero-knowledge reputation proofs ("50+ trades, no disputes") without revealing counterparties.
- Carrier APIs and electronic bills of lading as extra evidence; other escrow providers writing to the same Passport.

## Notes

- Working name during development was *Kervan* (Turkish for caravan).
- All companies and documents in the demo are fictional. Testnet only; not audited; not financial or legal advice.

## License

MIT
