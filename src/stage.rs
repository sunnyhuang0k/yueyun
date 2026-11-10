//! Where the user is in the menopausal transition, judged from the period
//! records alone by the bleeding criteria of STRAW+10 (Harlow et al.,
//! 2012).  Not in the desktop app (decision of 2026-11-10 in
//! `doc/admin.md`); an indication, not a diagnosis.
//!
//! - early transition (stage −2): a persistent difference of 7 days or
//!   more between consecutive cycle lengths — here, at least twice among
//!   the last 10 cycles;
//! - late transition (stage −1): 60 days or more without a period —
//!   here, within the last year (a gap still running counts);
//! - postmenopause, possibly: 12 months since the last period;
//! - fewer than 4 periods recorded: too early to tell.

use chrono::NaiveDate;
use serde::Serialize;

use crate::cycles::Cycle;

/// Consecutive cycles differing by this many days or more are "variable".
pub const VARIABLE_DIFFERENCE: i64 = 7;
/// How many recent cycles are looked at for variability.
pub const RECENT_CYCLES: usize = 10;
/// Variable pairs among the recent cycles making the variability
/// "persistent".
pub const PERSISTENT_PAIRS: usize = 2;
/// Days without a period marking the late transition.
pub const LONG_GAP_DAYS: i64 = 60;
/// Days without a period after which menopause is likely.
pub const POSTMENOPAUSE_DAYS: i64 = 365;
/// Periods needed before judging.
pub const MIN_PERIODS: usize = 4;
const YEAR_DAYS: i64 = 365;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum StageId {
    NotEnough,
    NoChange,
    Early,
    Late,
    Post,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct Stage {
    pub stage: StageId,
    /// Recent cycle lengths looked at (newest first).
    pub cycles: usize,
    /// Times consecutive recent cycles differed by `VARIABLE_DIFFERENCE`
    /// days or more (one odd cycle counts once).
    pub variable_pairs: usize,
    /// Longest stretch without a period within the last year, in days
    /// (the one still running included).
    pub longest_gap: i64,
    /// Days since the last period started.
    pub since_last: i64,
}

/// `cycles` newest first, as stored.
pub fn judge(cycles: &[Cycle], today: NaiveDate) -> Stage {
    let since_last = cycles
        .first()
        .map_or(0, |last| (today - last.start).num_days());
    let lengths: Vec<i64> = cycles
        .windows(2)
        .map(|pair| (pair[0].start - pair[1].start).num_days())
        .take(RECENT_CYCLES)
        .collect();
    // One odd cycle between regular ones differs from both neighbours:
    // counted once (pairs sharing a cycle with a counted one are skipped).
    let mut variable_pairs = 0;
    let mut skip_next = false;
    for pair in lengths.windows(2) {
        if skip_next {
            skip_next = false;
        } else if (pair[0] - pair[1]).abs() >= VARIABLE_DIFFERENCE {
            variable_pairs += 1;
            skip_next = true;
        }
    }
    let year_ago = today - chrono::Duration::days(YEAR_DAYS);
    let longest_gap = cycles
        .windows(2)
        .filter(|pair| pair[0].start > year_ago)
        .map(|pair| (pair[0].start - pair[1].start).num_days())
        .chain(std::iter::once(since_last))
        .max()
        .unwrap_or(0);
    let stage = if cycles.len() < MIN_PERIODS {
        StageId::NotEnough
    } else if since_last >= POSTMENOPAUSE_DAYS {
        StageId::Post
    } else if longest_gap >= LONG_GAP_DAYS {
        StageId::Late
    } else if variable_pairs >= PERSISTENT_PAIRS {
        StageId::Early
    } else {
        StageId::NoChange
    };
    Stage {
        stage,
        cycles: lengths.len(),
        variable_pairs,
        longest_gap,
        since_last,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(n: i64) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 1, 1).expect("date") + chrono::Duration::days(n)
    }

    /// Periods starting on the given days (oldest first), newest first.
    fn periods(starts: &[i64]) -> Vec<Cycle> {
        let mut cycles: Vec<Cycle> = starts
            .iter()
            .enumerate()
            .map(|(i, start)| Cycle {
                id: i as u64,
                start: day(*start),
                end: Some(day(*start + 4)),
            })
            .collect();
        cycles.reverse();
        cycles
    }

    #[test]
    fn regular_cycles_show_no_change() {
        let stage = judge(&periods(&[0, 28, 57, 85, 113, 142]), day(150));
        assert_eq!(stage.stage, StageId::NoChange);
        assert_eq!(
            (stage.cycles, stage.variable_pairs, stage.since_last),
            (5, 0, 8)
        );
    }

    #[test]
    fn too_few_periods_cannot_tell() {
        assert_eq!(
            judge(&periods(&[0, 28, 56]), day(60)).stage,
            StageId::NotEnough
        );
        assert_eq!(judge(&[], day(60)).stage, StageId::NotEnough);
    }

    #[test]
    fn varying_cycles_twice_are_the_early_transition() {
        // Lengths (oldest first): 28, 36, 28, 20: two changes of 7+ days.
        let stage = judge(&periods(&[0, 28, 64, 92, 112]), day(118));
        assert_eq!(stage.stage, StageId::Early);
        assert_eq!(stage.variable_pairs, 2);
        // One odd cycle (28, 36, 28, 28) counts once: not yet persistent.
        let once = judge(&periods(&[0, 28, 64, 92, 120]), day(125));
        assert_eq!((once.stage, once.variable_pairs), (StageId::NoChange, 1));
    }

    #[test]
    fn sixty_days_without_period_is_the_late_transition() {
        let stage = judge(&periods(&[0, 28, 56, 84, 150]), day(160));
        assert_eq!((stage.stage, stage.longest_gap), (StageId::Late, 66));
        // A gap still running counts too.
        let running = judge(&periods(&[0, 28, 56, 84]), day(150));
        assert_eq!((running.stage, running.longest_gap), (StageId::Late, 66));
        // Older than a year: no longer.
        let old = judge(
            &periods(&[
                0, 70, 98, 126, 154, 182, 210, 238, 266, 294, 322, 350, 378, 406, 434,
            ]),
            day(440),
        );
        assert_eq!(old.stage, StageId::NoChange);
    }

    #[test]
    fn a_year_without_period_is_possibly_menopause() {
        let stage = judge(&periods(&[0, 28, 56, 84]), day(84 + 365));
        assert_eq!((stage.stage, stage.since_last), (StageId::Post, 365));
    }
}
