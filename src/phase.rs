//! Exact date-only port of the desktop current-phase calculation.

use chrono::{Duration, NaiveDate, TimeZone};
use serde::Serialize;

use crate::cycles::Cycle;
use crate::stats::js_round;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum PhaseId {
    Menstruation,
    Follicular,
    Ovulation,
    Luteal,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct CurrentPhase {
    pub phase: PhaseId,
    pub cycle_day: i64,
    pub days_until_next: i64,
    pub next_period_date: NaiveDate,
    pub ovulation_day: i64,
    pub avg_cycle_length: i64,
    pub menstruation_end: i64,
    pub follicular_end: i64,
    pub ovulation_end: i64,
    pub is_late: bool,
    pub is_ongoing_period: bool,
    pub show_ongoing_hint: bool,
}

pub fn calculate(cycles: &[Cycle], today: NaiveDate) -> Option<CurrentPhase> {
    let latest = cycles.first()?;
    let ongoing = latest.end.is_none() || latest.length().is_none();
    let stats = crate::stats::calculate(cycles);
    let avg_cycle = stats.as_ref().map_or(28, |value| value.avg_cycle_length);
    let avg_period = stats.as_ref().map_or(5.0, |value| value.avg_period_length);
    let last_period_length = if ongoing {
        js_round(avg_period)
    } else {
        latest.length()?
    };
    // The desktop normalizes both values to local midnight and floors elapsed
    // 24-hour units; retain its Europe/Paris DST behavior exactly.
    let midnight = |date: NaiveDate| {
        chrono_tz::Europe::Paris
            .from_local_datetime(&date.and_hms_opt(0, 0, 0).expect("valid midnight"))
            .single()
            .expect("Europe/Paris midnight is unambiguous")
    };
    let elapsed_seconds = (midnight(today) - midnight(latest.start)).num_seconds();
    let days_since_start = (elapsed_seconds as f64 / 86_400.0).floor() as i64;
    let cycle_day = days_since_start + 1;
    let days_until_next = avg_cycle - days_since_start;
    let ovulation_day = (avg_cycle - 14).max(10);
    let menstruation_end = last_period_length;
    let follicular_end = ovulation_day - 2;
    let ovulation_end = ovulation_day + 2;
    let phase = if cycle_day <= menstruation_end {
        PhaseId::Menstruation
    } else if cycle_day <= follicular_end {
        PhaseId::Follicular
    } else if cycle_day <= ovulation_end {
        PhaseId::Ovulation
    } else {
        PhaseId::Luteal
    };
    Some(CurrentPhase {
        phase,
        cycle_day: cycle_day.min(avg_cycle + 30),
        days_until_next,
        next_period_date: latest.start + Duration::days(avg_cycle),
        ovulation_day,
        avg_cycle_length: avg_cycle,
        menstruation_end,
        follicular_end,
        ovulation_end,
        is_late: cycle_day > avg_cycle,
        is_ongoing_period: ongoing,
        show_ongoing_hint: ongoing && days_since_start <= 14,
    })
}

impl CurrentPhase {
    /// Take the next period from the yearly forecast's first prediction
    /// (decision 2026-11-25 in `doc/admin.md`: Today and the calendar must
    /// agree; the desktop app's Today used the plain average).  The phase,
    /// cycle day and bar stay those of the desktop calculation.
    pub fn with_next_period(mut self, next: NaiveDate, today: NaiveDate) -> Self {
        self.next_period_date = next;
        self.days_until_next = (next - today).num_days();
        self.is_late = today > next;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_cycles_has_no_phase_and_one_cycle_uses_defaults() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 6).expect("test date");
        assert_eq!(calculate(&[], today), None);
        let cycle = Cycle {
            id: 1,
            start: NaiveDate::from_ymd_opt(2026, 11, 5).expect("test date"),
            end: None,
        };
        let phase = calculate(&[cycle], today).expect("phase");
        assert_eq!(phase.phase, PhaseId::Menstruation);
        assert_eq!(phase.avg_cycle_length, 28);
        assert!(phase.show_ongoing_hint);
    }
}
