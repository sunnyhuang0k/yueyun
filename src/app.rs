//! The app as it runs on one device: its identity, its records, its
//! settings, the sync with the paired devices, and the web server showing
//! all that.  Used
//! by the command line and by the phone/desktop shell (`src-tauri`).

use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use crate::cycles::Store;
use crate::device::Device;
use crate::server;
use crate::settings::SettingsStore;
use crate::sync::peers::Peers;
use crate::sync::{Network, Syncer};
use crate::version::DeviceId;

/// Log targets of the network libraries, which log every probe and span
/// at info level, with the lowest level worth showing by default.
pub const NOISY_LOG_TARGETS: &[(&str, log::LevelFilter)] = &[
    ("iroh", log::LevelFilter::Warn),
    ("iroh_relay", log::LevelFilter::Warn),
    ("iroh_dns", log::LevelFilter::Warn),
    ("n0_dns_resolver", log::LevelFilter::Warn),
    ("netwatch", log::LevelFilter::Warn),
    ("swarm_discovery", log::LevelFilter::Warn),
    ("iroh_mdns_address_lookup", log::LevelFilter::Warn),
    ("noq", log::LevelFilter::Warn),
    ("portmapper", log::LevelFilter::Warn),
    ("tracing", log::LevelFilter::Warn),
    // Warns for every Android mobile-data interface it does not know.
    ("netlink_packet_route", log::LevelFilter::Error),
];

/// How long to wait for the relay before the first sync (a device may be
/// offline: the sync is then simply tried, and may fail).
const ONLINE_WAIT: Duration = Duration::from_secs(10);

pub struct App {
    device: Device,
    pub store: Arc<Store>,
    pub peers: Arc<Peers>,
    pub settings: Arc<SettingsStore>,
    /// Running once started; never, if it could not start.
    syncer: OnceLock<Arc<Syncer>>,
}

impl App {
    /// Everything stored in `data_dir`; fails on unreadable or invalid
    /// files, before anything is shown.
    pub fn open(data_dir: &Path) -> Result<Self, String> {
        let device = Device::open(data_dir)?;
        let store = Store::open(data_dir, device.id())?;
        let peers = Peers::open(data_dir)?;
        let settings = SettingsStore::open(data_dir)?;
        log::info!(
            "device {} ({}): {} cycles, {} paired devices, in {}",
            settings.get().name,
            device.id(),
            store.records().cycles.len(),
            peers.list().len(),
            data_dir.display()
        );
        Ok(Self {
            device,
            store: Arc::new(store),
            peers: Arc::new(peers),
            settings: Arc::new(settings),
            syncer: OnceLock::new(),
        })
    }

    pub fn device_id(&self) -> DeviceId {
        self.device.id()
    }

    pub fn syncer(&self) -> Option<&Arc<Syncer>> {
        self.syncer.get()
    }

    /// Start syncing with the paired devices.  The records stay usable
    /// without sync: if it cannot start, the reason is logged and the app
    /// runs alone.
    pub async fn start_sync(&self, network: Network) {
        let started = Syncer::start(
            &self.device,
            Arc::clone(&self.store),
            Arc::clone(&self.peers),
            Arc::clone(&self.settings),
            network.clone(),
        )
        .await;
        let syncer = match started {
            Ok(syncer) => Arc::new(syncer),
            Err(error) => {
                log::error!("sync unavailable: {error}");
                return;
            }
        };
        if self.syncer.set(Arc::clone(&syncer)).is_err() {
            panic!("sync started twice");
        }
        tokio::spawn(async move {
            if network == Network::Public {
                let online = tokio::time::timeout(ONLINE_WAIT, syncer.endpoint().online()).await;
                if online.is_err() {
                    log::warn!("no relay reached within {}s", ONLINE_WAIT.as_secs());
                }
            }
            syncer.run().await;
        });
    }

    /// Serve the app on `listener` until the process ends, syncing with
    /// the paired devices.
    pub async fn serve(
        self: Arc<Self>,
        listener: tokio::net::TcpListener,
        network: Network,
    ) -> Result<(), String> {
        self.start_sync(network).await;
        server::serve(listener, self).await
    }
}
