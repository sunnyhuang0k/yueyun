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

pub mod peers;

use std::fmt;
use std::sync::Arc;
use std::time::Duration;

use iroh::address_lookup::MemoryLookup;
use iroh::endpoint::{presets, Connection, ConnectionError, VarInt};
use iroh::protocol::{AcceptError, ProtocolHandler, Router};
use iroh::{Endpoint, EndpointAddr};

use crate::cycles::Store;
use crate::device::Device;
use crate::replica::Replica;
use crate::version::DeviceId;
use peers::Peers;

pub const ALPN: &[u8] = b"yueyun/sync/1";
/// Far more than years of records (a cycle is about 300 bytes).
const MAX_RECORDS_BYTES: usize = 4 * 1024 * 1024;
const EXCHANGE_TIMEOUT: Duration = Duration::from_secs(30);

/// Why a connection was closed, sent to the other device.
const DONE: u32 = 0;
const NOT_PAIRED: u32 = 1;
const RECORDS_REFUSED: u32 = 2;

/// How devices find and reach each other.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Network {
    /// n0's public relays (when no direct path exists) and address lookup
    /// (finding a device from its id).
    Public,
    /// No relay, no lookup service: only addresses learned directly.
    LocalOnly,
}

pub struct Syncer {
    router: Router,
    store: Arc<Store>,
    peers: Arc<Peers>,
    addresses: MemoryLookup,
}

impl Syncer {
    pub async fn start(
        device: &Device,
        store: Arc<Store>,
        peers: Arc<Peers>,
        network: Network,
    ) -> Result<Self, String> {
        let addresses = MemoryLookup::new();
        let builder = match network {
            Network::Public => Endpoint::builder(presets::N0),
            Network::LocalOnly => Endpoint::builder(presets::Minimal),
        };
        let endpoint = builder
            .secret_key(device.secret_key().clone())
            .address_lookup(addresses.clone())
            .bind()
            .await
            .map_err(|error| format!("cannot start the sync endpoint: {error}"))?;
        let exchange = Exchange {
            store: Arc::clone(&store),
            peers: Arc::clone(&peers),
        };
        let router = Router::builder(endpoint).accept(ALPN, exchange).spawn();
        Ok(Self {
            router,
            store,
            peers,
            addresses,
        })
    }

    pub fn endpoint(&self) -> &Endpoint {
        self.router.endpoint()
    }

    /// Remember where a device can be reached (from a pairing code).
    pub fn learn_address(&self, addr: EndpointAddr) {
        self.addresses.add_endpoint_info(addr);
    }

    /// One exchange with the paired device `peer`; true if the records
    /// changed here.
    pub async fn sync_with(&self, peer: &DeviceId) -> Result<bool, String> {
        if !self.peers.contains(peer) {
            return Err(format!("device {} is not paired", peer.short()));
        }
        let key = peer.public_key()?;
        tokio::time::timeout(EXCHANGE_TIMEOUT, self.exchange(key))
            .await
            .map_err(|_| format!("no answer within {}s", EXCHANGE_TIMEOUT.as_secs()))?
    }

    async fn exchange(&self, peer: iroh::PublicKey) -> Result<bool, String> {
        let conn = self
            .endpoint()
            .connect(peer, ALPN)
            .await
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

    /// One exchange with every paired device, one after the other.
    pub async fn sync_all(&self) {
        for peer in self.peers.list() {
            let who = format!("{} ({})", peer.name, peer.id.short());
            match self.sync_with(&peer.id).await {
                Ok(true) => log::info!("synced with {who}: records updated"),
                Ok(false) => log::info!("synced with {who}: nothing new"),
                Err(error) => log::warn!("cannot sync with {who}: {error}"),
            }
        }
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
struct Refused(String);

impl fmt::Display for Refused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Refused {}

fn refuse(conn: &Connection, code: u32, reason: &str, detail: String) -> AcceptError {
    conn.close(VarInt::from_u32(code), reason.as_bytes());
    log::warn!("{detail}");
    AcceptError::from_err(Refused(detail))
}

impl ProtocolHandler for Exchange {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        let peer = DeviceId::from(conn.remote_id());
        if !self.peers.contains(&peer) {
            let detail = format!("refused a sync from unpaired device {}", peer.short());
            return Err(refuse(&conn, NOT_PAIRED, "not paired", detail));
        }
        let (mut send, mut recv) = conn.accept_bi().await?;
        let received = recv
            .read_to_end(MAX_RECORDS_BYTES)
            .await
            .map_err(AcceptError::from_err)?;
        let merged = decode(&received)
            .and_then(|theirs| self.store.merge(&theirs).map_err(|error| error.to_string()));
        let changed = match merged {
            Ok(changed) => changed,
            Err(error) => {
                let detail = format!("refused the records of {}: {error}", peer.short());
                return Err(refuse(&conn, RECORDS_REFUSED, "records refused", detail));
            }
        };
        let answer =
            encode(&self.store.replica()).map_err(|error| AcceptError::from_err(Refused(error)))?;
        send.write_all(&answer)
            .await
            .map_err(AcceptError::from_err)?;
        send.finish()?;
        log::info!(
            "sync from {}: {}",
            peer.short(),
            if changed {
                "records updated"
            } else {
                "nothing new"
            }
        );
        conn.closed().await;
        Ok(())
    }
}
