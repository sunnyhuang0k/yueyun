//! Logging adapter over `kal-log`.

pub use kal_log::LogHandle;

pub fn setup(args: &kal_log::LogArgs) -> Result<LogHandle, String> {
    kal_log::setup(&kal_log::LogConfig::default(), args).map_err(|error| error.to_string())
}
