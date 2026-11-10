//! Logging adapter over `kal-log`.

pub use kal_log::LogHandle;

use crate::app::NOISY_LOG_TARGETS;

/// Network libraries show their warnings only (`-l iroh:DEBUG` brings
/// the rest back).
pub fn setup(args: &kal_log::LogArgs) -> Result<LogHandle, String> {
    let config = kal_log::LogConfig {
        filters: NOISY_LOG_TARGETS
            .iter()
            .map(|(target, level)| format!("{target}:{level}"))
            .collect(),
        ..kal_log::LogConfig::default()
    };
    kal_log::setup(&config, args).map_err(|error| error.to_string())
}
