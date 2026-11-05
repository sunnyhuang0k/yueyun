//! Exact ports of the desktop next-period and yearly forecasts.

use chrono::{Datelike, Duration, NaiveDate};
use serde::Serialize;

use crate::cycles::Cycle;
use crate::stats::{js_round, Stats, Trend};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Confidence {
    High,
    Medium,
    Low,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct Prediction {
    pub date: NaiveDate,
    pub predicted_cycle_length: i64,
    pub confidence: Confidence,
    pub range_min: NaiveDate,
    pub range_max: NaiveDate,
    pub predicted_duration: i64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub struct YearlyPrediction {
    pub date: NaiveDate,
    pub end_date: NaiveDate,
    pub predicted_cycle_length: i64,
    pub confidence: Confidence,
    pub range_min: NaiveDate,
    pub range_max: NaiveDate,
    pub predicted_duration: i64,
    pub cycle_number: usize,
}

fn weighted_average(stats: &Stats) -> f64 {
    let weights = [0.4, 0.3, 0.2, 0.1];
    let mut weighted = 0.0;
    let mut total = 0.0;
    for (index, length) in stats.cycle_lengths.iter().take(4).enumerate() {
        let weight = weights.get(index).copied().unwrap_or(0.05);
        weighted += *length as f64 * weight;
        total += weight;
    }
    weighted / total
}

fn adjustment(stats: &Stats) -> f64 {
    match stats.trend {
        Trend::Lengthening => (stats.trend_diff as f64 * 0.3).min(5.0),
        Trend::Shortening => (stats.trend_diff as f64 * 0.3).max(-5.0),
        Trend::Stable => 0.0,
    }
}

fn standard_deviation(stats: &Stats) -> f64 {
    let mean = stats.avg_cycle_length as f64;
    (stats
        .cycle_lengths
        .iter()
        .map(|length| (*length as f64 - mean).powi(2))
        .sum::<f64>()
        / stats.cycle_lengths.len() as f64)
        .sqrt()
}

fn confidence(deviation: f64) -> Confidence {
    if deviation < 3.0 {
        Confidence::High
    } else if deviation < 7.0 {
        Confidence::Medium
    } else {
        Confidence::Low
    }
}

pub fn predict_next(cycles: &[Cycle]) -> Option<Prediction> {
    if cycles.len() < 3 {
        return None;
    }
    let stats = crate::stats::calculate(cycles)?;
    let predicted_length = js_round(weighted_average(&stats) + adjustment(&stats));
    let last = cycles.first()?.start;
    let deviation = standard_deviation(&stats);
    let spread = deviation.ceil() as i64;
    Some(Prediction {
        date: last + Duration::days(predicted_length),
        predicted_cycle_length: predicted_length,
        confidence: confidence(deviation),
        range_min: last + Duration::days(predicted_length - spread),
        range_max: last + Duration::days(predicted_length + spread),
        predicted_duration: js_round(stats.avg_period_length),
    })
}

/// `Date.setFullYear(+1)` semantics for February 29: overflow to March 1.
pub fn one_year_later(today: NaiveDate) -> NaiveDate {
    today
        .with_year(today.year() + 1)
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(today.year() + 1, 3, 1).expect("valid March 1"))
}

pub fn predict_year(cycles: &[Cycle], today: NaiveDate) -> Option<Vec<YearlyPrediction>> {
    if cycles.len() < 3 {
        return None;
    }
    let stats = crate::stats::calculate(cycles)?;
    let weighted = weighted_average(&stats);
    let per_cycle = adjustment(&stats);
    let deviation = standard_deviation(&stats);
    let limit = one_year_later(today);
    let mut last = cycles.first()?.start;
    let mut predictions = Vec::new();
    for cycle_index in 0..15 {
        let adjusted = per_cycle * (1.0 + cycle_index as f64 * 0.1);
        let predicted_length = js_round(weighted + adjusted).max(14);
        let date = last + Duration::days(predicted_length);
        if date > limit {
            break;
        }
        let adjusted_deviation = deviation * (1.0 + cycle_index as f64 * 0.5);
        let spread = adjusted_deviation.ceil() as i64;
        let duration = js_round(stats.avg_period_length);
        predictions.push(YearlyPrediction {
            date,
            end_date: date + Duration::days(duration - 1),
            predicted_cycle_length: predicted_length,
            confidence: confidence(adjusted_deviation),
            range_min: last + Duration::days(predicted_length - spread),
            range_max: last + Duration::days(predicted_length + spread),
            predicted_duration: duration,
            cycle_number: cycle_index + 1,
        });
        last = date;
    }
    (!predictions.is_empty()).then_some(predictions)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leap_day_overflows_like_javascript() {
        let leap = NaiveDate::from_ymd_opt(2024, 2, 29).expect("test date");
        assert_eq!(one_year_later(leap).to_string(), "2025-03-01");
    }
}
