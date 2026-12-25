//! Pairing two devices.
//!
//! The inviting device shows a code (QR code and text), valid once and for
//! ten minutes: its address and a random token.  The joining device reads
//! it and asks, on the `yueyun/pair/1` protocol, sending the token and its
//! name.  The inviting device's user sees "pair with <name>?" and accepts
//! or refuses.  Once accepted, each device lists the other in its paired
//! devices, and they sync.

use std::fmt;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use data_encoding::{BASE32_NOPAD, HEXLOWER};
use iroh::endpoint::{Connection, VarInt};
use iroh::protocol::{AcceptError, ProtocolHandler};
use iroh::EndpointAddr;
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;

use super::peers::Peers;
use crate::settings::SettingsStore;
use crate::version::DeviceId;

pub const ALPN: &[u8] = b"yueyun/pair/1";
const CODE_PREFIX: &str = "YUEYUN1";
pub const INVITATION_LIFETIME: Duration = Duration::from_secs(10 * 60);
/// How long the joining device waits for the other user's answer.
pub const ANSWER_TIMEOUT: Duration = Duration::from_secs(3 * 60);
const TOKEN_LENGTH: usize = 16;
const MAX_MESSAGE_BYTES: usize = 4096;

type Token = [u8; TOKEN_LENGTH];

/// Why the inviting device closed the connection (sent to the joiner).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Refusal {
    /// No invitation, or it expired.
    Expired,
    /// The token is not the invitation's.
    Invalid,
    /// Another device is already asking.
    Busy,
    /// The user said no (or closed the invitation).
    Refused,
    /// The user did not answer in time.
    NoAnswer,
}

impl Refusal {
    const ALL: [Refusal; 5] = [
        Self::Expired,
        Self::Invalid,
        Self::Busy,
        Self::Refused,
        Self::NoAnswer,
    ];

    fn reason(self) -> &'static [u8] {
        match self {
            Self::Expired => b"expired",
            Self::Invalid => b"invalid",
            Self::Busy => b"busy",
            Self::Refused => b"refused",
            Self::NoAnswer => b"no answer",
        }
    }

    fn from_reason(reason: &[u8]) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|refusal| refusal.reason() == reason)
    }

    fn close(self, conn: &Connection) {
        conn.close(VarInt::from_u32(1), self.reason());
    }
}

/// What a pairing code holds.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Code {
    pub addr: EndpointAddr,
    token: Token,
}

impl Code {
    /// Upper-case letters and digits only: compact in a QR code, easy to
    /// copy.
    pub fn encode(&self) -> Result<String, String> {
        let bytes = postcard::to_allocvec(self)
            .map_err(|error| format!("cannot encode the pairing code: {error}"))?;
        Ok(format!("{CODE_PREFIX}{}", BASE32_NOPAD.encode(&bytes)))
    }

    /// Read a code as typed or pasted: spaces, line breaks and case do
    /// not matter.
    pub fn decode(text: &str) -> Result<Self, String> {
        let text: String = text
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect::<String>()
            .to_uppercase();
        let invalid = || "this is not a Yueyun pairing code".to_string();
        let data = text.strip_prefix(CODE_PREFIX).ok_or_else(invalid)?;
        let bytes = BASE32_NOPAD
            .decode(data.as_bytes())
            .map_err(|_| invalid())?;
        postcard::from_bytes(&bytes).map_err(|_| invalid())
    }
}

/// The joining device's request.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
struct Request {
    token: String,
    name: String,
}

/// The inviting device's answer, once its user accepted.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
struct Answer {
    name: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct DeviceView {
    pub id: DeviceId,
    pub name: String,
}

/// The current invitation, as the interface shows it.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct InvitationView {
    pub code: String,
    /// Milliseconds since the epoch.
    pub expires_at: i64,
    /// The device asking to pair, waiting for the user's answer.
    pub request: Option<DeviceView>,
}

struct Pending {
    device: DeviceView,
    answer: oneshot::Sender<bool>,
}

struct Invitation {
    code: String,
    token: Token,
    deadline: Instant,
    expires_at: i64,
    pending: Option<Pending>,
}

/// The inviting side: the current invitation and the request waiting for
/// the user, shared by the protocol handler and the interface.
pub struct Pairing {
    invitation: Mutex<Option<Invitation>>,
    peers: Arc<Peers>,
    settings: Arc<SettingsStore>,
}

impl fmt::Debug for Pairing {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Pairing")
    }
}

impl Pairing {
    pub fn new(peers: Arc<Peers>, settings: Arc<SettingsStore>) -> Self {
        Self {
            invitation: Mutex::new(None),
            peers,
            settings,
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Invitation>> {
        let mut invitation = self
            .invitation
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if invitation
            .as_ref()
            .is_some_and(|current| current.deadline <= Instant::now())
        {
            *invitation = None;
        }
        invitation
    }

    /// A new invitation for this device at `addr`, replacing any other
    /// (a device asking on the old one is refused).
    pub fn invite(&self, addr: EndpointAddr) -> Result<InvitationView, String> {
        let token: Token = rand::random();
        let code = Code { addr, token }.encode()?;
        let lifetime = i64::try_from(INVITATION_LIFETIME.as_millis()).expect("ten minutes");
        let invitation = Invitation {
            code,
            token,
            deadline: Instant::now() + INVITATION_LIFETIME,
            expires_at: chrono::Utc::now().timestamp_millis() + lifetime,
            pending: None,
        };
        let view = view(&invitation);
        *self.lock() = Some(invitation);
        Ok(view)
    }

    pub fn invitation(&self) -> Option<InvitationView> {
        self.lock().as_ref().map(view)
    }

    /// Withdraw the invitation (a device asking is refused).
    pub fn cancel(&self) {
        *self.lock() = None;
    }

    /// The user's answer to the device asking; it is paired if accepted.
    /// The invitation is used up either way.  None if no device asks.
    pub fn answer(&self, accept: bool) -> Result<Option<DeviceView>, String> {
        let mut invitation = self.lock();
        let Some(pending) = invitation
            .as_mut()
            .and_then(|current| current.pending.take())
        else {
            return Ok(None);
        };
        if accept {
            self.peers
                .add(pending.device.id.clone(), &pending.device.name)?;
        }
        *invitation = None;
        // The asking device may have left meanwhile: nothing to tell it then.
        let _ = pending.answer.send(accept);
        Ok(Some(pending.device))
    }

    /// A device asks to pair: wait for the user's answer, or why not.
    fn ask(&self, device: DeviceView, token: &[u8]) -> Result<oneshot::Receiver<bool>, Refusal> {
        let mut invitation = self.lock();
        let current = invitation.as_mut().ok_or(Refusal::Expired)?;
        if token != current.token {
            return Err(Refusal::Invalid);
        }
        if current.pending.is_some() {
            return Err(Refusal::Busy);
        }
        let (answer, receiver) = oneshot::channel();
        current.pending = Some(Pending { device, answer });
        Ok(receiver)
    }

    /// The device asking gave up or was not answered in time.
    fn withdraw(&self, id: &DeviceId) {
        let mut invitation = self.lock();
        if let Some(current) = invitation.as_mut() {
            if current
                .pending
                .as_ref()
                .is_some_and(|pending| &pending.device.id == id)
            {
                current.pending = None;
            }
        }
    }
}

fn view(invitation: &Invitation) -> InvitationView {
    InvitationView {
        code: invitation.code.clone(),
        expires_at: invitation.expires_at,
        request: invitation
            .pending
            .as_ref()
            .map(|pending| pending.device.clone()),
    }
}

fn valid_name(name: &str) -> bool {
    crate::settings::Settings {
        name: name.to_string(),
        relays: Vec::new(),
        last_backup: None,
    }
    .validate()
    .is_ok()
}

/// The inviting side of the protocol.
#[derive(Debug, Clone)]
pub struct Handler(pub Arc<Pairing>);

#[derive(Debug)]
struct Failed(String);

impl fmt::Display for Failed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Failed {}

impl ProtocolHandler for Handler {
    async fn accept(&self, conn: Connection) -> Result<(), AcceptError> {
        let id = DeviceId::from(conn.remote_id());
        let (mut send, mut recv) = conn.accept_bi().await?;
        let bytes = recv
            .read_to_end(MAX_MESSAGE_BYTES)
            .await
            .map_err(AcceptError::from_err)?;
        let request = serde_json::from_slice::<Request>(&bytes)
            .ok()
            .and_then(|request| {
                let token = HEXLOWER.decode(request.token.as_bytes()).ok()?;
                valid_name(&request.name).then_some((token, request.name))
            });
        let Some((token, name)) = request else {
            Refusal::Invalid.close(&conn);
            return Err(AcceptError::from_err(Failed(format!(
                "invalid pairing request from {}",
                id.short()
            ))));
        };
        let device = DeviceView {
            id: id.clone(),
            name,
        };
        let pairing = &self.0;
        let receiver = match pairing.ask(device, &token) {
            Ok(receiver) => receiver,
            Err(refusal) => {
                refusal.close(&conn);
                log::warn!("pairing request from {}: {refusal:?}", id.short());
                return Ok(());
            }
        };
        log::info!("pairing request from {}: waiting for the user", id.short());
        let accepted = tokio::select! {
            answer = receiver => answer.unwrap_or(false),
            () = tokio::time::sleep(ANSWER_TIMEOUT) => {
                pairing.withdraw(&id);
                Refusal::NoAnswer.close(&conn);
                return Ok(());
            }
            _ = conn.closed() => {
                pairing.withdraw(&id);
                log::info!("pairing request from {}: withdrawn", id.short());
                return Ok(());
            }
        };
        if !accepted {
            Refusal::Refused.close(&conn);
            return Ok(());
        }
        let answer = Answer {
            name: pairing.settings.get().name,
        };
        let bytes = serde_json::to_vec(&answer).map_err(AcceptError::from_err)?;
        send.write_all(&bytes)
            .await
            .map_err(AcceptError::from_err)?;
        send.finish()?;
        log::info!("paired with {}", id.short());
        conn.closed().await;
        Ok(())
    }
}

/// How asking to pair ended, on the joining side.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case", tag = "outcome")]
pub enum JoinOutcome {
    Paired {
        device: DeviceView,
    },
    Refused {
        refusal: Refusal,
    },
    /// The other device could not be reached, or stopped answering.
    Unreachable {
        detail: String,
    },
}

/// Ask the device of `code` to pair, as `name`; on acceptance it is in
/// `peers`.
pub async fn join(
    endpoint: &iroh::Endpoint,
    peers: &Peers,
    code: Code,
    name: &str,
) -> Result<JoinOutcome, String> {
    let request = Request {
        token: HEXLOWER.encode(&code.token),
        name: name.to_string(),
    };
    let request = serde_json::to_vec(&request)
        .map_err(|error| format!("cannot encode the pairing request: {error}"))?;
    let unreachable = |detail: String| Ok(JoinOutcome::Unreachable { detail });
    let conn = match endpoint.connect(code.addr.clone(), ALPN).await {
        Ok(conn) => conn,
        Err(error) => return unreachable(error.to_string()),
    };
    let exchange = async {
        let (mut send, mut recv) = conn.open_bi().await.map_err(|e| e.to_string())?;
        send.write_all(&request).await.map_err(|e| e.to_string())?;
        send.finish().map_err(|e| e.to_string())?;
        recv.read_to_end(MAX_MESSAGE_BYTES)
            .await
            .map_err(|e| e.to_string())
    };
    let answer =
        match tokio::time::timeout(ANSWER_TIMEOUT + Duration::from_secs(30), exchange).await {
            Ok(Ok(bytes)) => bytes,
            Ok(Err(error)) => {
                if let Some(iroh::endpoint::ConnectionError::ApplicationClosed(close)) =
                    conn.close_reason()
                {
                    if let Some(refusal) = Refusal::from_reason(&close.reason) {
                        return Ok(JoinOutcome::Refused { refusal });
                    }
                }
                return unreachable(error);
            }
            Err(_) => return unreachable("no answer".to_string()),
        };
    let answer: Answer = serde_json::from_slice(&answer)
        .map_err(|error| format!("invalid pairing answer: {error}"))?;
    if !valid_name(&answer.name) {
        return Err(format!("invalid device name {:?}", answer.name));
    }
    let id = DeviceId::from(code.addr.id);
    peers.add(id.clone(), &answer.name)?;
    conn.close(VarInt::from_u32(0), b"paired");
    Ok(JoinOutcome::Paired {
        device: DeviceView {
            id,
            name: answer.name,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_survive_copying() {
        let key = iroh::SecretKey::from_bytes(&[3; 32]).public();
        let addr = EndpointAddr::new(key)
            .with_relay_url("https://euc1-1.relay.n0.iroh.link./".parse().expect("url"))
            .with_ip_addr("192.168.1.20:41234".parse().expect("ip"))
            .with_ip_addr("[2a01:e0a::1]:41234".parse().expect("ip6"));
        let code = Code {
            addr,
            token: [9; TOKEN_LENGTH],
        };
        let text = code.encode().expect("encode");
        assert!(text
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()));
        assert!(text.len() < 300, "{} characters", text.len());
        let pasted = format!("  {}\n{} ", text[..40].to_lowercase(), &text[40..]);
        assert_eq!(Code::decode(&pasted).expect("decode"), code);
        for bad in [
            "",
            "hello",
            "YUEYUN1",
            "YUEYUN1AAAA",
            &text[..text.len() - 3],
        ] {
            assert!(Code::decode(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn refusals_round_trip() {
        for refusal in Refusal::ALL {
            assert_eq!(Refusal::from_reason(refusal.reason()), Some(refusal));
        }
        assert_eq!(Refusal::from_reason(b"other"), None);
    }
}
