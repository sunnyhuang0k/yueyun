//! Devices syncing over iroh on this computer: offline (no relay, no lookup
//! service), each with its own data directory and synthetic records.

use std::net::{Ipv4Addr, SocketAddr};
use std::sync::Arc;

use chrono::NaiveDate;
use iroh::endpoint::{presets, ConnectionError};
use iroh::{Endpoint, EndpointAddr};
use yueyun_ng::cycles::{Cycle, NewCycle, Store};
use yueyun_ng::device::Device;
use yueyun_ng::settings::SettingsStore;
use yueyun_ng::sync::pairing::{JoinOutcome, Refusal};
use yueyun_ng::sync::peers::Peers;
use yueyun_ng::sync::{Network, Syncer, ALPN};
use yueyun_ng::version::DeviceId;

struct Node {
    _dir: Arc<tempfile::TempDir>,
    id: DeviceId,
    store: Arc<Store>,
    peers: Arc<Peers>,
    syncer: Arc<Syncer>,
}

impl Node {
    async fn new() -> Self {
        Self::in_dir(Arc::new(tempfile::tempdir().expect("temporary directory"))).await
    }

    /// The device whose files are in `dir` (again, after a restart).
    async fn in_dir(dir: Arc<tempfile::TempDir>) -> Self {
        let device = Device::open(dir.path()).expect("device");
        let store = Arc::new(Store::open(dir.path(), device.id()).expect("store"));
        let peers = Arc::new(Peers::open(dir.path()).expect("peers"));
        let settings = Arc::new(SettingsStore::open(dir.path()).expect("settings"));
        let syncer = Syncer::start(
            &device,
            store.clone(),
            peers.clone(),
            settings,
            Network::LocalOnly,
        )
        .await
        .expect("syncer");
        let syncer = Arc::new(syncer);
        Self {
            id: device.id(),
            _dir: dir,
            store,
            peers,
            syncer,
        }
    }

    /// Where this node listens, on the loopback interface.
    fn addr(&self) -> EndpointAddr {
        let port = self.syncer.endpoint().bound_sockets()[0].port();
        let key = self.id.public_key().expect("key");
        EndpointAddr::new(key).with_ip_addr(SocketAddr::from((Ipv4Addr::LOCALHOST, port)))
    }

    /// Trust `other` and know where it is.
    fn pair_with(&self, other: &Node, name: &str) {
        self.peers.add(other.id.clone(), name).expect("pair");
        self.syncer.learn_address(other.addr());
    }

    fn add(&self, start: &str, end: Option<&str>) -> u64 {
        self.store.add(cycle(start, end)).expect("add").id
    }
}

fn day(value: &str) -> NaiveDate {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("test date")
}

fn cycle(start: &str, end: Option<&str>) -> NewCycle {
    NewCycle {
        start: day(start),
        end: end.map(day),
    }
}

fn starts(store: &Store) -> Vec<(NaiveDate, Option<NaiveDate>)> {
    let records = store.records();
    records
        .cycles
        .iter()
        .map(|c: &Cycle| (c.start, c.end))
        .collect()
}

async fn pair() -> (Node, Node) {
    let (a, b) = (Node::new().await, Node::new().await);
    a.pair_with(&b, "B");
    b.pair_with(&a, "A");
    (a, b)
}

#[tokio::test(flavor = "multi_thread")]
async fn two_devices_end_with_the_same_records() {
    let (a, b) = pair().await;
    let shared = a.add("2026-01-01", Some("2026-01-05"));
    b.add("2026-02-01", None);
    assert!(a.syncer.sync_with(&b.id).await.expect("sync"));
    assert_eq!(starts(&a.store), starts(&b.store));
    assert_eq!(starts(&a.store).len(), 2);
    assert!(
        !a.syncer.sync_with(&b.id).await.expect("again"),
        "nothing new"
    );

    // Changes and a deletion travel the other way.
    b.store
        .update(shared, cycle("2026-01-01", Some("2026-01-06")))
        .expect("edit on b");
    let second = b.store.records().cycles[0].id;
    b.store.delete(second).expect("delete on b");
    // B already had everything A has: nothing new on B, A takes B's changes.
    assert!(!b.syncer.sync_with(&a.id).await.expect("sync back"));
    assert_eq!(
        starts(&a.store),
        vec![(day("2026-01-01"), Some(day("2026-01-06")))]
    );
    assert_eq!(a.store.replica(), b.store.replica());
}

#[tokio::test(flavor = "multi_thread")]
async fn concurrent_edits_leave_the_same_note_on_both() {
    let (a, b) = pair().await;
    let id = a.add("2026-03-01", None);
    a.syncer.sync_with(&b.id).await.expect("first sync");
    a.store
        .update(id, cycle("2026-03-01", Some("2026-03-04")))
        .expect("edit on a");
    b.store
        .update(id, cycle("2026-03-01", Some("2026-03-06")))
        .expect("edit on b");
    a.syncer.sync_with(&b.id).await.expect("sync");
    assert_eq!(a.store.replica(), b.store.replica(), "notes included");
    let replica = a.store.replica();
    assert_eq!(replica.conflicts.len(), 1);
    assert_eq!(
        replica.conflicts[0].end,
        Some(day("2026-03-04")),
        "the older edit is noted"
    );
    assert_eq!(
        starts(&a.store),
        vec![(day("2026-03-01"), Some(day("2026-03-06")))]
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unpaired_device_gets_nothing_and_changes_nothing() {
    let (a, stranger) = (Node::new().await, Node::new().await);
    a.add("2026-04-01", None);
    stranger.add("2026-05-01", None);
    // The stranger trusts A, but A does not know it.
    stranger.pair_with(&a, "A");
    let error = stranger
        .syncer
        .sync_with(&a.id)
        .await
        .expect_err("accepted");
    assert!(error.contains("not paired"), "{error}");
    assert_eq!(starts(&a.store), vec![(day("2026-04-01"), None)]);
    assert_eq!(starts(&stranger.store), vec![(day("2026-05-01"), None)]);
    // Nor does a device sync with one it has not paired.
    let error = a.syncer.sync_with(&stranger.id).await.expect_err("synced");
    assert!(error.contains("is not paired"), "{error}");
}

#[tokio::test(flavor = "multi_thread")]
async fn invalid_records_are_refused_whole() {
    let (a, b) = pair().await;
    a.add("2026-06-01", None);
    let before = a.store.replica();
    // B's own key, but not the app: it sends records that do not validate.
    let dir = tempfile::tempdir().expect("temporary directory");
    std::fs::copy(
        b._dir.path().join("device.key"),
        dir.path().join("device.key"),
    )
    .expect("key");
    let device = Device::open(dir.path()).expect("device");
    let rogue = Endpoint::builder(presets::Minimal)
        .secret_key(device.secret_key().clone())
        .bind()
        .await
        .expect("endpoint");
    let conn = rogue.connect(a.addr(), ALPN).await.expect("connect");
    let (mut send, mut recv) = conn.open_bi().await.expect("stream");
    let bad = r#"{"age": 44, "cycles": [{"id": 1, "start": "2026-07-10", "end": "2026-07-01"}]}"#;
    send.write_all(bad.as_bytes()).await.expect("send");
    send.finish().expect("finish");
    recv.read_to_end(1 << 20).await.expect_err("answered");
    match conn.close_reason() {
        Some(ConnectionError::ApplicationClosed(close)) => {
            assert_eq!(&close.reason[..], b"records refused");
        }
        other => panic!("unexpected close: {other:?}"),
    }
    assert_eq!(a.store.replica(), before);
}

/// `joiner` asks to pair with `inviter`'s current invitation; the
/// inviter's user answers `accept` once the request shows.
async fn join(inviter: &Node, joiner: &Node, code: &str, accept: Option<bool>) -> JoinOutcome {
    joiner.syncer.learn_address(inviter.addr());
    let syncer = joiner.syncer.clone();
    let code = code.to_string();
    let asking = tokio::spawn(async move { syncer.join(&code).await });
    if let Some(accept) = accept {
        let request = wait_for_request(inviter).await;
        assert_eq!(request.id, joiner.id);
        let device = inviter
            .syncer
            .answer(accept)
            .expect("answer")
            .expect("a request");
        assert_eq!(device.id, joiner.id);
    }
    asking.await.expect("task").expect("join")
}

async fn wait_for_request(inviter: &Node) -> yueyun_ng::sync::pairing::DeviceView {
    for _ in 0..100 {
        let request = inviter
            .syncer
            .invitation()
            .and_then(|invitation| invitation.request);
        if let Some(request) = request {
            return request;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("no pairing request arrived");
}

#[tokio::test(flavor = "multi_thread")]
async fn pairing_by_code_then_syncing() {
    let (a, b) = (Node::new().await, Node::new().await);
    a.add("2026-01-01", None);
    b.add("2026-02-01", None);
    let code = a.syncer.invite().expect("invite").code;
    match join(&a, &b, &code, Some(true)).await {
        JoinOutcome::Paired { device } => assert_eq!(device.id, a.id),
        other => panic!("not paired: {other:?}"),
    }
    assert!(a.peers.contains(&b.id) && b.peers.contains(&a.id));
    assert_eq!(
        starts(&a.store),
        starts(&b.store),
        "synced right after pairing"
    );
    assert_eq!(starts(&a.store).len(), 2);
    assert!(b.peers.list()[0].last_seen.is_some());
    assert!(a.syncer.invitation().is_none(), "a code works once");
    let again = join(&a, &b, &code, None).await;
    assert_eq!(
        again,
        JoinOutcome::Refused {
            refusal: Refusal::Expired
        }
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_or_replaced_invitation_pairs_nobody() {
    let (a, b) = (Node::new().await, Node::new().await);
    let old = a.syncer.invite().expect("invite").code;
    let code = a.syncer.invite().expect("new invite").code;
    let outcome = join(&a, &b, &old, None).await;
    assert_eq!(
        outcome,
        JoinOutcome::Refused {
            refusal: Refusal::Invalid
        }
    );
    let outcome = join(&a, &b, &code, Some(false)).await;
    assert_eq!(
        outcome,
        JoinOutcome::Refused {
            refusal: Refusal::Refused
        }
    );
    assert!(a.peers.list().is_empty() && b.peers.list().is_empty());
    let error = b
        .syncer
        .join(&b.syncer.invite().expect("own").code)
        .await
        .expect_err("own code");
    assert!(error.contains("own pairing code"), "{error}");
    assert!(b
        .syncer
        .join("hello")
        .await
        .expect_err("not a code")
        .contains("not a Yueyun"));
}

#[tokio::test(flavor = "multi_thread")]
async fn one_device_asks_at_a_time_and_cancelling_refuses_it() {
    let (a, b, c) = (Node::new().await, Node::new().await, Node::new().await);
    let code = a.syncer.invite().expect("invite").code;
    b.syncer.learn_address(a.addr());
    let syncer = b.syncer.clone();
    let first = code.clone();
    let asking = tokio::spawn(async move { syncer.join(&first).await });
    wait_for_request(&a).await;
    let outcome = join(&a, &c, &code, None).await;
    assert_eq!(
        outcome,
        JoinOutcome::Refused {
            refusal: Refusal::Busy
        }
    );
    a.syncer.cancel_invitation();
    let outcome = asking.await.expect("task").expect("join");
    assert_eq!(
        outcome,
        JoinOutcome::Refused {
            refusal: Refusal::Refused
        }
    );
    assert!(a.peers.list().is_empty());
}

/// Wait until `check` holds, at most `seconds`.
async fn eventually(seconds: u64, what: &str, check: impl Fn() -> bool) {
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(seconds);
    while !check() {
        assert!(
            tokio::time::Instant::now() < deadline,
            "not within {seconds}s: {what}"
        );
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn changes_travel_as_they_happen() {
    let (a, b) = pair().await;
    tokio::spawn(Arc::clone(&a.syncer).run());
    tokio::spawn(Arc::clone(&b.syncer).run());
    let id = a.add("2026-03-01", None);
    eventually(10, "the new cycle on B", || starts(&b.store).len() == 1).await;
    b.store
        .update(id, cycle("2026-03-01", Some("2026-03-05")))
        .expect("end on b");
    let ended = vec![(day("2026-03-01"), Some(day("2026-03-05")))];
    eventually(10, "the end date on A", || starts(&a.store) == ended).await;
    a.store.delete(id).expect("delete on a");
    eventually(10, "the deletion on B", || starts(&b.store).is_empty()).await;
    assert_eq!(a.store.replica(), b.store.replica());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_that_was_off_gets_the_changes_when_back() {
    let (a, b) = pair().await;
    let b_dir = Arc::clone(&b._dir);
    b.syncer.shutdown().await;
    drop(b);
    tokio::spawn(Arc::clone(&a.syncer).run());
    // Changed while B is off: the first attempt fails, A tries again later.
    a.add("2026-04-01", None);
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    let back = Node::in_dir(b_dir).await;
    assert!(starts(&back.store).is_empty(), "B missed the change");
    a.syncer.learn_address(back.addr());
    // A's attempt at the old address times out (10 s), the retry comes 5 s later.
    eventually(30, "A's retry reaching B", || {
        starts(&back.store).len() == 1
    })
    .await;
}
