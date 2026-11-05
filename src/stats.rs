//! Exact date-only port of the desktop cycle statistics.

use serde::Serialize;

use crate::cycles::Cycle;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct Stats {
    pub avg_cycle_length: i64,
    #[serde(serialize_with = "serialize_js_number")]
    pub avg_period_length: f64,
    pub cycle_variation: i64,
    pub cycle_lengths: Vec<i64>,
    pub trend: Trend,
    pub trend_diff: i64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Trend {
    Lengthening,
    Shortening,
    Stable,
}

/// JavaScript `Math.round`: ties go toward positive infinity.
pub fn js_round(value: f64) -> i64 {
    (value + 0.5).floor() as i64
}

fn serialize_js_number<S>(value: &f64, serializer: S) -> Result<S::Ok, S::Error>
where
    S: serde::Serializer,
{
    if value.fract() == 0.0 {
        serializer.serialize_i64(*value as i64)
    } else {
        serializer.serialize_f64(*value)
    }
}

pub fn calculate(cycles: &[Cycle]) -> Option<Stats> {
    if cycles.len() < 2 {
        return None;
    }
    let cycle_lengths: Vec<i64> = cycles
        .windows(2)
        .map(|pair| (pair[0].start - pair[1].start).num_days())
        .collect();
    let avg_cycle = cycle_lengths.iter().sum::<i64>() as f64 / cycle_lengths.len() as f64;
    let completed: Vec<i64> = cycles
        .iter()
        .filter_map(Cycle::length)
        .filter(|x| *x > 0)
        .collect();
    let avg_period = if completed.is_empty() {
        5.0
    } else {
        completed.iter().sum::<i64>() as f64 / completed.len() as f64
    };
    let min = cycle_lengths.iter().min().copied()?;
    let max = cycle_lengths.iter().max().copied()?;
    let recent = &cycle_lengths[..cycle_lengths.len().min(3)];
    let older = &cycle_lengths[recent.len()..];
    let average = |values: &[i64], fallback: f64| {
        if values.is_empty() {
            fallback
        } else {
            values.iter().sum::<i64>() as f64 / values.len() as f64
        }
    };
    let recent_avg = average(recent, avg_cycle);
    let older_avg = average(older, avg_cycle);
    let trend = if recent_avg > older_avg + 1.0 {
        Trend::Lengthening
    } else if recent_avg < older_avg - 1.0 {
        Trend::Shortening
    } else {
        Trend::Stable
    };
    Some(Stats {
        avg_cycle_length: js_round(avg_cycle),
        avg_period_length: js_round(avg_period * 10.0) as f64 / 10.0,
        cycle_variation: max - min,
        cycle_lengths,
        trend,
        trend_diff: js_round(recent_avg - older_avg),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_is_javascript_rounding() {
        assert_eq!(js_round(-2.5), -2);
        assert_eq!(js_round(-0.5), 0);
        assert_eq!(js_round(0.5), 1);
        assert_eq!(js_round(2.5), 3);
    }
}
