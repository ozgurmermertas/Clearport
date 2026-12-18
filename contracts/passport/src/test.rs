#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, BytesN, Env, String,
};

const USDC: i128 = 10_000_000;

fn setup() -> (Env, KervanPassportClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(KervanPassport, ());
    let client = KervanPassportClient::new(&env, &id);
    let admin = Address::generate(&env);
    let recorder = Address::generate(&env);
    client.initialize(&admin);
    client.set_recorder(&recorder, &true);
    (env, client, recorder)
}

fn hash(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

#[test]
fn new_company_has_zero_score() {
    let (env, client, _) = setup();
    let who = Address::generate(&env);
    assert_eq!(client.score(&who), 0);
    assert_eq!(client.tier(&who), 0);
    assert_eq!(client.suggested_upfront_bps(&who), 0);
}

#[test]
fn recording_trade_updates_both_profiles() {
    let (env, client, recorder) = setup();
    let buyer = Address::generate(&env);
    let seller = Address::generate(&env);
    let id = String::from_str(&env, "CESCROW1");

    client.record_trade(
        &recorder, &id, &buyer, &seller, &(4_500 * USDC), &true, &false, &hash(&env, 1),
    );

    let s = client.get_profile(&seller);
    assert_eq!(s.trades, 1);
    assert_eq!(s.as_seller, 1);
    assert_eq!(s.volume_points, 2);
    let b = client.get_profile(&buyer);
    assert_eq!(b.as_buyer, 1);

    // 1 ticaret: 20 + 300 + 200 + 0 = 520
    assert_eq!(client.score(&seller), 520);
    assert_eq!(client.tier(&seller), 2);
    assert_eq!(client.suggested_upfront_bps(&seller), 2_000);

    let rec = client.get_trade(&id).unwrap();
    assert_eq!(rec.amount_bucket, 2);
}

#[test]
fn duplicate_trade_rejected() {
    let (env, client, recorder) = setup();
    let buyer = Address::generate(&env);
    let seller = Address::generate(&env);
    let id = String::from_str(&env, "CESCROW1");
    client.record_trade(&recorder, &id, &buyer, &seller, &USDC, &true, &false, &hash(&env, 1));
    let res = client.try_record_trade(
        &recorder, &id, &buyer, &seller, &USDC, &true, &false, &hash(&env, 1),
    );
    assert_eq!(res, Err(Ok(Error::DuplicateTrade)));
}

#[test]
fn unknown_recorder_rejected() {
    let (env, client, _) = setup();
    let stranger = Address::generate(&env);
    let res = client.try_record_trade(
        &stranger,
        &String::from_str(&env, "X"),
        &Address::generate(&env),
        &Address::generate(&env),
        &USDC,
        &true,
        &false,
        &hash(&env, 1),
    );
    assert_eq!(res, Err(Ok(Error::NotRecorder)));
}

#[test]
fn disputes_and_late_delivery_lower_score() {
    let (env, client, recorder) = setup();
    let seller = Address::generate(&env);
    for i in 0..4u8 {
        let mut id = std::string::String::from("E");
        id.push(char::from(b'0' + i));
        client.record_trade(
            &recorder,
            &String::from_str(&env, &id),
            &Address::generate(&env),
            &seller,
            &(500 * USDC),
            &(i % 2 == 0), // 2 zamanında, 2 geç
            &(i == 3),     // 1 itiraz
            &hash(&env, i),
        );
    }
    // 4*20=80 + 2/4*300=150 + 3/4*200=150 + 0 = 380 -> Bronz
    assert_eq!(client.score(&seller), 380);
    assert_eq!(client.tier(&seller), 1);
    assert_eq!(client.suggested_upfront_bps(&seller), 1_000);
}

#[test]
fn tenure_adds_points_over_time() {
    let (env, client, recorder) = setup();
    let seller = Address::generate(&env);
    client.record_trade(
        &recorder,
        &String::from_str(&env, "A"),
        &Address::generate(&env),
        &seller,
        &USDC,
        &true,
        &false,
        &hash(&env, 1),
    );
    env.ledger().with_mut(|l| l.timestamp += 365 * 86_400);
    assert_eq!(client.score(&seller), 620);
}
