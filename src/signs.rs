//! Bleeding patterns in the records worth a doctor's opinion.  Not in the
//! desktop app (decision of 2026-11-15 in `doc/admin.md`); an indication,
//! not a diagnosis.  Thresholds from ACOG's patient FAQ "Abnormal Uterine
//! Bleeding" (acog.org/womens-health/faqs/abnormal-uterine-bleeding):
//!
//! - bleeding after menopause: a period after 12 months without one
//!   (`stage::POSTMENOPAUSE_DAYS`);
//! - frequent periods: the last cycle shorter than 21 days;
//! - long bleeding: the last period lasted more than 7 days (its end
//!   recorded: a period still open may only lack its end).
//!
//! Only the last period counts: a single odd cycle is common in
//! perimenopause, and the sign goes once the next period is recorded.

use serde::Serialize;

use crate::cycles::Cycle;
use crate::stage::POSTMENOPAUSE_DAYS;

/// A cycle shorter than this many days: periods too frequent.
pub const FREQUENT_BELOW_DAYS: i64 = 21;
/// Bleeding longer than this many days: too long.
pub const LONG_BLEEDING_ABOVE_DAYS: i64 = 7;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SignId {
    BleedingAfterMenopause,
    FrequentPeriods,
    LongBleeding,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct Sign {
    pub sign: SignId,
    /// Days without a period before the last one, the last cycle's
    /// length, or the last period's length, by `sign`.
    pub days: i64,
}

/// `cycles` newest first, as stored.
pub fn find(cycles: &[Cycle]) -> Vec<Sign> {
    let mut signs = Vec::new();
    let Some(last) = cycles.first() else {
        return signs;
    };
    if let Some(previous) = cycles.get(1) {
        let previous_last_day = previous.end.unwrap_or(previous.start);
        let without = (last.start - previous_last_day).num_days() - 1;
        let length = (last.start - previous.start).num_days();
        if without >= POSTMENOPAUSE_DAYS {
            signs.push(Sign {
                sign: SignId::BleedingAfterMenopause,
                days: without,
            });
        } else if length < FREQUENT_BELOW_DAYS {
            signs.push(Sign {
                sign: SignId::FrequentPeriods,
                days: length,
            });
        }
    }
    if let Some(bleeding) = last
        .length()
        .filter(|days| *days > LONG_BLEEDING_ABOVE_DAYS)
    {
        signs.push(Sign {
            sign: SignId::LongBleeding,
            days: bleeding,
        });
    }
    signs
}

#[cfg(test)]
mod tests {
    use chrono::NaiveDate;

    use super::*;

    fn day(n: i64) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 1, 1).expect("date") + chrono::Duration::days(n)
    }

    /// Periods as (first day, days of bleeding or None if open), oldest
    /// first; returned newest first.
    fn periods(list: &[(i64, Option<i64>)]) -> Vec<Cycle> {
        let mut cycles: Vec<Cycle> = list
            .iter()
            .enumerate()
            .map(|(i, (start, days))| Cycle {
                id: i as u64,
                start: day(*start),
                end: days.map(|d| day(*start + d - 1)),
            })
            .collect();
        cycles.reverse();
        cycles
    }

    fn sign(sign: SignId, days: i64) -> Vec<Sign> {
        vec![Sign { sign, days }]
    }

    #[test]
    fn regular_periods_show_nothing() {
        assert!(find(&periods(&[(0, Some(5)), (28, Some(5)), (56, Some(6))])).is_empty());
        assert!(find(&[]).is_empty());
        assert!(find(&periods(&[(0, Some(5))])).is_empty());
    }

    #[test]
    fn a_period_after_twelve_months_without_one() {
        // Last bleeding day 4, next period on day 370: 365 days without.
        assert_eq!(
            find(&periods(&[(0, Some(5)), (370, Some(3))])),
            sign(SignId::BleedingAfterMenopause, 365)
        );
        assert!(find(&periods(&[(0, Some(5)), (369, Some(3))])).is_empty());
        // Without its end, the previous period counts from its first day.
        assert_eq!(
            find(&periods(&[(0, None), (366, Some(3))])),
            sign(SignId::BleedingAfterMenopause, 365)
        );
    }

    #[test]
    fn a_last_cycle_shorter_than_21_days() {
        assert_eq!(
            find(&periods(&[(0, Some(5)), (28, Some(5)), (48, Some(5))])),
            sign(SignId::FrequentPeriods, 20)
        );
        assert!(find(&periods(&[(0, Some(5)), (28, Some(5)), (49, Some(5))])).is_empty());
        // Only the last cycle: an older short one is not shown.
        assert!(find(&periods(&[(0, Some(5)), (15, Some(5)), (43, Some(5))])).is_empty());
    }

    #[test]
    fn a_last_period_longer_than_7_days() {
        assert_eq!(
            find(&periods(&[(0, Some(5)), (28, Some(8))])),
            sign(SignId::LongBleeding, 8)
        );
        assert!(find(&periods(&[(0, Some(5)), (28, Some(7))])).is_empty());
        // Alone, too.
        assert_eq!(
            find(&periods(&[(0, Some(9))])),
            sign(SignId::LongBleeding, 9)
        );
        // Still open: maybe only its end is missing.
        assert!(find(&periods(&[(0, Some(5)), (28, None)])).is_empty());
        // An older long period is not shown.
        assert!(find(&periods(&[(0, Some(9)), (28, Some(5))])).is_empty());
    }

    #[test]
    fn several_signs_at_once() {
        assert_eq!(
            find(&periods(&[(0, Some(5)), (18, Some(10))])),
            vec![
                Sign {
                    sign: SignId::FrequentPeriods,
                    days: 18
                },
                Sign {
                    sign: SignId::LongBleeding,
                    days: 10
                },
            ]
        );
    }
}
