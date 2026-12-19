// Clearport testnet kurulumu (tek komut):
//   1) Platform hesabı oluşturur ve Friendbot ile fonlar (yoksa)
//   2) Platform hesabına USDC trustline açar (platform ücreti için)
//   3) Pasaport kontratının WASM'ını yükler, kontratı oluşturur, initialize + set_recorder çağırır
//   4) PLATFORM_SECRET_KEY ve PASSPORT_CONTRACT_ID değerlerini .env.local'e yazar
//
// Kullanım (web klasöründe):
//   node scripts/setup-testnet.mjs ../contracts/passport/target/wasm32v1-none/release/clearport_passport.wasm
//
// Önce kontratı derleyin:  cd ../contracts/passport && cargo build --target wasm32v1-none --release
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import {
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
} from "@stellar/stellar-sdk";

const ENV_FILE = resolve(process.cwd(), ".env.local");
const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

function readEnv() {
  const env = {};
  if (!existsSync(ENV_FILE)) return env;
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

function writeEnv(updates) {
  let text = existsSync(ENV_FILE)
    ? readFileSync(ENV_FILE, "utf8")
    : readFileSync(resolve(process.cwd(), ".env.example"), "utf8");
  for (const [k, v] of Object.entries(updates)) {
    const re = new RegExp(`^\\s*${k}\\s*=.*$`, "m");
    text = re.test(text) ? text.replace(re, `${k}=${v}`) : `${text.trimEnd()}\n${k}=${v}\n`;
  }
  writeFileSync(ENV_FILE, text);
}

const server = new rpc.Server(RPC_URL);

async function submit(tx, label) {
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`${label}: reddedildi (${sent.errorResult?.toXDR("base64")})`);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const res = await server.getTransaction(sent.hash);
    if (res.status === "SUCCESS") {
      console.log(`  ✓ ${label} (${sent.hash.slice(0, 10)}…)`);
      return res;
    }
    if (res.status === "FAILED") throw new Error(`${label}: başarısız (tx ${sent.hash})`);
  }
  throw new Error(`${label}: zaman aşımı (tx ${sent.hash})`);
}

async function build(kp, op, { soroban = false } = {}) {
  const account = await server.getAccount(kp.publicKey());
  let tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(op)
    .setTimeout(120)
    .build();
  if (soroban) tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  return tx;
}

async function main() {
  const env = readEnv();

  // 1) Platform hesabı
  let kp;
  if (env.PLATFORM_SECRET_KEY) {
    kp = Keypair.fromSecret(env.PLATFORM_SECRET_KEY);
    console.log(`Platform hesabı: ${kp.publicKey()} (.env.local'den)`);
  } else {
    kp = Keypair.random();
    console.log(`Yeni platform hesabı: ${kp.publicKey()}`);
  }
  try {
    await server.getAccount(kp.publicKey());
  } catch {
    console.log("  Friendbot ile fonlanıyor…");
    const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (!res.ok) throw new Error(`Friendbot hatası: ${res.status}`);
    console.log("  ✓ fonlandı");
  }
  writeEnv({ PLATFORM_SECRET_KEY: kp.secret() });

  // 2) USDC trustline (zaten varsa işlem limiti günceller, zararsızdır)
  await submit(
    await build(kp, Operation.changeTrust({ asset: new Asset("USDC", USDC_ISSUER) })),
    "USDC trustline",
  );

  // 3) Pasaport kontratı
  if (env.PASSPORT_CONTRACT_ID) {
    console.log(`Pasaport kontratı zaten tanımlı: ${env.PASSPORT_CONTRACT_ID}`);
  } else {
    const wasmPath = process.argv[2];
    if (!wasmPath || !existsSync(wasmPath)) {
      throw new Error(
        "WASM dosyası bulunamadı. Önce kontratı derleyin ve yolunu verin:\n" +
          "  node scripts/setup-testnet.mjs ../contracts/passport/target/wasm32v1-none/release/clearport_passport.wasm",
      );
    }
    const wasm = readFileSync(wasmPath);
    const wasmHash = createHash("sha256").update(wasm).digest();
    await submit(await build(kp, Operation.uploadContractWasm({ wasm }), { soroban: true }), "WASM yüklendi");

    const created = await submit(
      await build(
        kp,
        Operation.createCustomContract({
          address: new Address(kp.publicKey()),
          wasmHash,
          salt: createHash("sha256").update(`clearport-passport-${Date.now()}`).digest(),
        }),
        { soroban: true },
      ),
      "Kontrat oluşturuldu",
    );
    const contractId = Address.fromScVal(created.returnValue).toString();
    console.log(`  Kontrat kimliği: ${contractId}`);
    writeEnv({ PASSPORT_CONTRACT_ID: contractId });

    const contract = new Contract(contractId);
    const me = new Address(kp.publicKey()).toScVal();
    await submit(await build(kp, contract.call("initialize", me), { soroban: true }), "initialize(admin)");
    await submit(
      await build(kp, contract.call("set_recorder", me, nativeToScVal(true)), { soroban: true }),
      "set_recorder(platform)",
    );
  }

  console.log("\nTamam. .env.local güncellendi. Şimdi:");
  console.log("  1) .env.local içine TRUSTLESS_WORK_API_KEY değerini yazın");
  console.log("  2) npm run dev");
}

main().catch((e) => {
  console.error("\nHATA:", e.message);
  process.exit(1);
});
