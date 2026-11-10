//! Sync of the records between paired devices, over iroh.
//!
//! Like Syncthing: no server and nothing running in the background.  While
//! the app runs on two paired devices that can reach each other, they
//! exchange their records; each device keeps its own copy.
//!
//! One exchange is one bidirectional stream on the `yueyun/sync/1`
//! protocol: the device that connects sends its records (JSON `Replica`)
//! and finishes; the other merges them into its store and answers with
//! the result; the first merges the answer.  Both then hold the same
//! records.  A device only answers
//! devices it is paired with (iroh authenticates every device by its key),
//! and only connects to those.

pub mod pairing;
pub mod peers;

use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::time::Instant;

use iroh::address_lookup::MemoryLookup;
use iroh::endpoint::{presets, Connection, ConnectionError, VarInt};
use iroh::protocol::{AcceptError, ProtocolHandler, Router};
use iroh::{Endpoint, EndpointAddr, RelayConfig, RelayMap, RelayMode, RelayUrl, Watcher};
use serde::Serialize;

use crate::cycles::Store;
use crate::device::Device;
use crate::replica::Replica;
use crate::settings::SettingsStore;
use crate::version::DeviceId;
use pairing::{InvitationView, JoinOutcome, Pairing};
use peers::Peers;

pub const ALPN: &[u8] = b"yueyun/sync/1";
/// Far more than years of records (a cycle is about 300 bytes).
const MAX_RECORDS_BYTES: usize = 4 * 1024 * 1024;
/// Reaching a device that is off fails only by waiting: not too long, as
/// the next attempt waits for this one.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const EXCHANGE_TIMEOUT: Duration = Duration::from_secs(30);
/// A device that could not be reached is tried again after this, then
/// twice as long each time, up to `LAST_RETRY`.
const FIRST_RETRY: Duration = Duration::from_secs(5);
const LAST_RETRY: Duration = Duration::from_secs(2 * 60);
/// Devices in sync are checked again after this, changes or not.
const CHECK_AGAIN: Duration = Duration::from_secs(5 * 60);
/// The sync loop looks for new paired devices this often.
const LOOK_AGAIN: Duration = Duration::from_secs(1);

/// Why a connection was closed, sent to the other device.
const DONE: u32 = 0;
const NOT_PAIRED: u32 = 1;
const RECORDS_REFUSED: u32 = 2;

/// How devices find and reach each other.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Network {
    /// Relays (n0's public ones unless the settings name others, used when
    /// no direct path exists) and n0's address lookup (finding a device
    /// from its id).
    Public,
    /// No relay, no lookup service: only addresses learned directly.
    LocalOnly,
}

/// A paired device as the interface shows it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct PeerStatus {
    pub id: DeviceId,
    pub name: String,
    /// Last exchange of records (milliseconds since the epoch).
    pub last_seen: Option<i64>,
    /// Why the last attempt failed, if it did (since the app started).
    pub error: Option<String>,
}

/// mDNS service name: devices running Yueyun find each other on the
/// local network (no relay, no internet needed), and only them.
const MDNS_SERVICE: &str = "yueyun";

/// Advertise this device on the local network and tell `found` of the
/// devices seen there.  Without multicast (some networks, a phone without
/// Wi-Fi), the relays still work: only logged.
fn watch_local_network(endpoint: &Endpoint, found: tokio::sync::mpsc::UnboundedSender<DeviceId>) {
    let mdns = match iroh_mdns_address_lookup::MdnsAddressLookup::builder()
        .service_name(MDNS_SERVICE)
        .build(endpoint.id())
    {
        Ok(mdns) => mdns,
        Err(error) => {
            log::warn!("no local network discovery: {error}");
            return;
        }
    };
    match endpoint.address_lookup() {
        Ok(lookup) => lookup.add(mdns.clone()),
        Err(error) => {
            log::warn!("no local network discovery: {error}");
            return;
        }
    }
    tokio::spawn(async move {
        use n0_future::StreamExt;
        let mut events = mdns.subscribe().await;
        while let Some(event) = events.next().await {
            if let iroh_mdns_address_lookup::DiscoveryEvent::Discovered { endpoint_info, .. } =
                event
            {
                if found
                    .send(DeviceId::from(endpoint_info.endpoint_id))
                    .is_err()
                {
                    return;
                }
            }
        }
    });
}

/// When to sync next with one paired device.
struct Plan {
    next: Instant,
    /// Since the last success; None after a success.
    retry: Option<Duration>,
    running: bool,
    /// The records changed during the running exchange: go again after.
    again: bool,
    /// Seen on the local network (logged once).
    local: bool,
}

impl Plan {
    fn due(now: Instant) -> Self {
        Self {
            next: now,
            retry: None,
            running: false,
            again: false,
            local: false,
        }
    }

    fn changed(&mut self, now: Instant) {
        if self.running {
            self.again = true;
        } else {
            self.next = now;
        }
    }

    fn finished(&mut self, peer: &peers::Peer, result: &Result<bool, String>, now: Instant) {
        self.running = false;
        let who = format!("{} ({})", peer.name, peer.id.short());
        match result {
            Ok(changed) => {
                if self.retry.is_some() {
                    log::info!("{who} reached again");
                }
                if *changed {
                    log::info!("synced with {who}: records updated");
                }
                self.retry = None;
                self.next = now + CHECK_AGAIN;
            }
            Err(error) => {
                let retry = self
                    .retry
                    .map_or(FIRST_RETRY, |retry| (retry * 2).min(LAST_RETRY));
                if self.retry.is_none() {
                    log::warn!("cannot sync with {who}: {error}");
                } else {
                    log::debug!("cannot sync with {who}: {error}");
                }
                self.retry = Some(retry);
                self.next = now + retry;
            }
        }
        if self.again {
            self.again = false;
            self.next = now;
        }
    }
}

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

pub struct Syncer {
    router: Router,
    store: Arc<Store>,
    peers: Arc<Peers>,
    settings: Arc<SettingsStore>,
    pairing: Arc<Pairing>,
    addresses: MemoryLookup,
    network: Network,
    /// The relays in use (none when the network is local only).
    relays: tokio::sync::Mutex<Vec<RelayUrl>>,
    errors: Mutex<HashMap<DeviceId, String>>,
    /// Devices found on the local network: sync with them now.
    found_rx: Mutex<Option<tokio::sync::mpsc::UnboundedReceiver<DeviceId>>>,
}

/// The relays for the custom URLs of the settings (none: n0's).
fn relays_for(custom: Vec<RelayUrl>) -> Vec<RelayUrl> {
    if custom.is_empty() {
        RelayMode::Default.relay_map().urls()
    } else {
        custom
    }
}

impl Syncer {
    pub async fn start(
        device: &Device,
        store: Arc<Store>,
        peers: Arc<Peers>,
        settings: Arc<SettingsStore>,
        network: Network,
    ) -> Result<Self, String> {
        let addresses = MemoryLookup::new();
        let (builder, relays) = match network {
            Network::Public => {
                let relays = relays_for(settings.get().relay_urls()?);
                let map = RelayMap::from_iter(relays.iter().cloned());
                let builder = Endpoint::builder(presets::N0).relay_mode(RelayMode::Custom(map));
                (builder, relays)
            }
            Network::LocalOnly => (Endpoint::builder(presets::Minimal), Vec::new()),
        };
        let endpoint = builder
            .secret_key(device.secret_key().clone())
            .address_lookup(addresses.clone())
            .bind()
            .await
            .map_err(|error| format!("cannot start the sync endpoint: {error}"))?;
        let (found, found_rx) = tokio::sync::mpsc::unbounded_channel();
        if network == Network::Public {
            watch_local_network(&endpoint, found);
        }
        let exchange = Exchange {
            store: Arc::clone(&store),
            peers: Arc::clone(&peers),
        };
        let pairing = Arc::new(Pairing::new(Arc::clone(&peers), Arc::clone(&settings)));
        let router = Router::builder(endpoint)
            .accept(ALPN, exchange)
            .accept(pairing::ALPN, pairing::Handler(Arc::clone(&pairing)))
            .spawn();
        Ok(Self {
            router,
            store,
            peers,
            settings,
            pairing,
            addresses,
            network,
            relays: tokio::sync::Mutex::new(relays),
            errors: Mutex::new(HashMap::new()),
            found_rx: Mutex::new(Some(found_rx)),
        })
    }

    pub fn endpoint(&self) -> &Endpoint {
        self.router.endpoint()
    }

    /// Stop answering and close the endpoint.
    pub async fn shutdown(&self) {
        if let Err(error) = self.router.shutdown().await {
            log::error!("sync shutdown: {error}");
        }
    }

    /// Remember where a device can be reached (from a pairing code).
    pub fn learn_address(&self, addr: EndpointAddr) {
        self.addresses.add_endpoint_info(addr);
    }

    /// Use the relays the settings now name (n0's if none).
    pub async fn apply_relays(&self) -> Result<(), String> {
        if self.network == Network::LocalOnly {
            return Ok(());
        }
        let wanted = relays_for(self.settings.get().relay_urls()?);
        let mut current = self.relays.lock().await;
        for url in current.iter().filter(|url| !wanted.contains(url)) {
            self.endpoint().remove_relay(url).await;
        }
        for url in wanted.iter().filter(|url| !current.contains(url)) {
            let config = Arc::new(RelayConfig::from(url.clone()));
            self.endpoint().insert_relay(url.clone(), config).await;
        }
        log::info!(
            "relays: {}",
            wanted
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
                .join(", ")
        );
        *current = wanted;
        Ok(())
    }

    /// Whether a relay server is connected (other devices can then reach
    /// this one through it).
    pub fn relay_connected(&self) -> bool {
        self.endpoint()
            .home_relay_status()
            .get()
            .iter()
            .any(|status| status.is_connected())
    }

    fn errors(&self) -> std::sync::MutexGuard<'_, HashMap<DeviceId, String>> {
        self.errors
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn peers(&self) -> Vec<PeerStatus> {
        let errors = self.errors();
        self.peers
            .list()
            .into_iter()
            .map(|peer| PeerStatus {
                error: errors.get(&peer.id).cloned(),
                id: peer.id,
                name: peer.name,
                last_seen: peer.last_seen,
            })
            .collect()
    }

    /// Unpair `peer`; false if it was not paired.
    pub fn unpair(&self, peer: &DeviceId) -> Result<bool, String> {
        self.errors().remove(peer);
        self.peers.remove(peer)
    }

    /// One exchange with the paired device `peer`; true if the records
    /// changed here.
    pub async fn sync_with(&self, peer: &DeviceId) -> Result<bool, String> {
        if !self.peers.contains(peer) {
            return Err(format!("device {} is not paired", peer.short()));
        }
        let key = peer.public_key()?;
        let result = tokio::time::timeout(EXCHANGE_TIMEOUT, self.exchange(key))
            .await
            .unwrap_or_else(|_| Err(format!("no answer within {}s", EXCHANGE_TIMEOUT.as_secs())));
        match &result {
            Ok(_) => {
                self.errors().remove(peer);
                self.peers.seen(peer, now())?;
            }
            Err(error) => {
                self.errors().insert(peer.clone(), error.clone());
            }
        }
        result
    }

    async fn exchange(&self, peer: iroh::PublicKey) -> Result<bool, String> {
        let conn = tokio::time::timeout(CONNECT_TIMEOUT, self.endpoint().connect(peer, ALPN))
            .await
            .map_err(|_| format!("not reached within {}s", CONNECT_TIMEOUT.as_secs()))?
            .map_err(|error| format!("cannot connect: {error}"))?;
        let (mut send, mut recv) = conn
            .open_bi()
            .await
            .map_err(|error| format!("cannot open a stream: {error}"))?;
        send.write_all(&encode(&self.store.replica())?)
            .await
            .map_err(|error| failure(&conn, "cannot send the records", error))?;
        send.finish()
            .map_err(|error| failure(&conn, "cannot send the records", error))?;
        let answer = recv
            .read_to_end(MAX_RECORDS_BYTES)
            .await
            .map_err(|error| failure(&conn, "no records received", error))?;
        let changed = self
            .store
            .merge(&decode(&answer)?)
            .map_err(|error| error.to_string())?;
        conn.close(VarInt::from_u32(DONE), b"done");
        Ok(changed)
    }

    /// Keep the paired devices up to date while the app runs: every change
    /// of the records (here, or merged from another device) is sent to
    /// all of them at once; a device that cannot be reached is tried again
    /// later and later (it may be off); the others are checked from time to
    /// time anyway.
    pub async fn run(self: Arc<Self>) {
        let mut changes = self.store.subscribe();
        let mut found = self
            .found_rx
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take()
            .expect("the sync loop runs once");
        changes.mark_unchanged();
        let (done, mut finished) = tokio::sync::mpsc::unbounded_channel();
        let mut plans: HashMap<DeviceId, Plan> = HashMap::new();
        loop {
            let now = Instant::now();
            let peers = self.peers.list();
            plans.retain(|id, _| peers.iter().any(|peer| &peer.id == id));
            for peer in peers {
                let plan = plans
                    .entry(peer.id.clone())
                    .or_insert_with(|| Plan::due(now));
                if plan.running || plan.next > now {
                    continue;
                }
                plan.running = true;
                plan.again = false;
                let (syncer, done) = (Arc::clone(&self), done.clone());
                tokio::spawn(async move {
                    let result = syncer.sync_with(&peer.id).await;
                    // The loop outlives every attempt it starts.
                    let _ = done.send((peer, result));
                });
            }
            let wake = plans
                .values()
                .filter(|plan| !plan.running)
                .map(|plan| plan.next)
                .min()
                .unwrap_or(now + LOOK_AGAIN)
                .min(now + LOOK_AGAIN);
            tokio::select! {
                changed = changes.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    for plan in plans.values_mut() {
                        plan.changed(Instant::now());
                    }
                }
                Some((peer, result)) = finished.recv() => {
                    if let Some(plan) = plans.get_mut(&peer.id) {
                        plan.finished(&peer, &result, Instant::now());
                    }
                }
                Some(id) = found.recv() => {
                    if let Some(plan) = plans.get_mut(&id) {
                        if !plan.local {
                            plan.local = true;
                            log::info!("{} is on the local network", id.short());
                        }
                        // It was unreachable: try again now.
                        if plan.retry.is_some() {
                            plan.changed(Instant::now());
                        }
                    }
                }
                () = tokio::time::sleep_until(wake) => {}
            }
        }
    }

    /// Invite a device to pair: a code for it to read.
    pub fn invite(&self) -> Result<InvitationView, String> {
        self.pairing.invite(self.endpoint().addr())
    }

    pub fn invitation(&self) -> Option<InvitationView> {
        self.pairing.invitation()
    }

    pub fn cancel_invitation(&self) {
        self.pairing.cancel();
    }

    /// The user's answer to the device asking to pair (None if none asks).
    pub fn answer(&self, accept: bool) -> Result<Option<pairing::DeviceView>, String> {
        self.pairing.answer(accept)
    }

    /// Ask the device whose pairing `code` this is to pair; once it
    /// accepted, sync with it.  Err: the code itself is wrong.
    pub async fn join(&self, code: &str) -> Result<JoinOutcome, String> {
        let code = pairing::Code::decode(code)?;
        if code.addr.id == self.endpoint().id() {
            return Err("this is this device's own pairing code".to_string());
        }
        self.learn_address(code.addr.clone());
        let name = self.settings.get().name;
        let outcome = pairing::join(self.endpoint(), &self.peers, code, &name).await?;
        if let JoinOutcome::Paired { device } = &outcome {
            log::info!("paired with {} ({})", device.name, device.id.short());
            if let Err(error) = self.sync_with(&device.id).await {
                log::warn!("first sync with {}: {error}", device.name);
            }
        }
        Ok(outcome)
    }
}

/// What went wrong, with the other device's reason if it closed the
/// connection itself.
fn failure(conn: &Connection, what: &str, error: impl fmt::Display) -> String {
    match conn.close_reason() {
        Some(ConnectionError::ApplicationClosed(close)) => format!(
            "{what}: refused by the other device: {}",
            String::from_utf8_lossy(&close.reason)
        ),
        _ => format!("{what}: {error}"),
    }
}

fn encode(replica: &Replica) -> Result<Vec<u8>, String> {
    serde_json::to_vec(replica).map_err(|error| format!("cannot serialize the records: {error}"))
}

fn decode(bytes: &[u8]) -> Result<Replica, String> {
    serde_json::from_slice(bytes).map_err(|error| format!("invalid records received: {error}"))
}

/// The answering side of an exchange.
struct Exchange {
    store: Arc<Store>,
    peers: Arc<Peers>,
}

impl fmt::Debug for Exchange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Exchange")
    }
}

#[derive(Debug)]
struct Failed(String);

impl fmt::Display for Failed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Failed {}

/// Close with `reason` for the other device, and say why here.
fn refuse(conn: &Connection, code: u32, reason: &str, detail: String) {
    conn.close(VarInt::from_u32(code), reason.as_bytes());
    log::warn!("{detail}");
}

impl ProtocolHandler for Exchange {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        let peer = DeviceId::from(conn.remote_id());
        if !self.peers.contains(&peer) {
            let detail = format!("refused a sync from unpaired device {}", peer.short());
            refuse(&conn, NOT_PAIRED, "not paired", detail);
            return Ok(());
        }
        let (mut send, mut recv) = conn.accept_bi().await?;
        let received = recv
            .read_to_end(MAX_RECORDS_BYTES)
            .await
            .map_err(AcceptError::from_err)?;
        let merged = decode(&received)
            .and_then(|theirs| self.store.merge(&theirs).map_err(|error| error.to_string()));
        let changed = match merged {
            Ok(changed) => {
                if let Err(error) = self.peers.seen(&peer, now()) {
                    log::error!("{error}");
                }
                changed
            }
            Err(error) => {
                let detail = format!("refused the records of {}: {error}", peer.short());
                refuse(&conn, RECORDS_REFUSED, "records refused", detail);
                return Ok(());
            }
        };
        let answer =
            encode(&self.store.replica()).map_err(|error| AcceptError::from_err(Failed(error)))?;
        send.write_all(&answer)
            .await
            .map_err(AcceptError::from_err)?;
        send.finish()?;
        if changed {
            log::info!("sync from {}: records updated", peer.short());
        } else {
            log::debug!("sync from {}: nothing new", peer.short());
        }
        conn.closed().await;
        Ok(())
    }
}
