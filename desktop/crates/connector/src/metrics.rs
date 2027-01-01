use serde::Serialize;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Default)]
pub struct MetricsSnapshot {
    pub requests: u64,
    pub quota: u64,
    pub dropped: u64,
    pub queued: usize,
    pub latency_p50_ms: u64,
    pub latency_p95_ms: u64,
}

#[derive(Default)]
pub struct Metrics {
    requests: AtomicU64,
    quota: AtomicU64,
    dropped: AtomicU64,
    queued: AtomicU64,
    latencies: Mutex<VecDeque<u64>>,
}

impl Metrics {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn inc_requests(&self) {
        self.requests.fetch_add(1, Ordering::Relaxed);
    }
    pub fn inc_quota(&self) {
        self.quota.fetch_add(1, Ordering::Relaxed);
    }
    pub fn inc_dropped(&self) {
        self.dropped.fetch_add(1, Ordering::Relaxed);
    }
    pub fn set_queued(&self, n: usize) {
        self.queued.store(n as u64, Ordering::Relaxed);
    }
    pub fn record_latency(&self, ms: u64) {
        let mut q = self.latencies.lock().unwrap_or_else(|e| e.into_inner());
        q.push_back(ms);
        if q.len() > 120 {
            q.pop_front();
        }
    }
    pub fn snapshot(&self) -> MetricsSnapshot {
        let mut q: Vec<u64> = self
            .latencies
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .copied()
            .collect();
        q.sort_unstable();
        let pct = |p: f64| -> u64 {
            if q.is_empty() {
                0
            } else {
                // Nearest-rank percentile: 1..=100 gives p50 = 50, p95 = 95.
                q[((q.len() as f64 * p).ceil() as usize)
                    .saturating_sub(1)
                    .min(q.len() - 1)]
            }
        };
        MetricsSnapshot {
            requests: self.requests.load(Ordering::Relaxed),
            quota: self.quota.load(Ordering::Relaxed),
            dropped: self.dropped.load(Ordering::Relaxed),
            queued: self.queued.load(Ordering::Relaxed) as usize,
            latency_p50_ms: pct(0.5),
            latency_p95_ms: pct(0.95),
        }
    }
    pub fn reset(&self) {
        self.requests.store(0, Ordering::Relaxed);
        self.quota.store(0, Ordering::Relaxed);
        self.dropped.store(0, Ordering::Relaxed);
        self.queued.store(0, Ordering::Relaxed);
        self.latencies
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
    }
}

/// RMS level of a 16 kHz mono s16le PCM frame in 0.0..=1.0 (0.0 = silence).
/// One pass, no allocations.
pub fn rms_level(pcm: &[u8]) -> f32 {
    if pcm.len() < 2 {
        return 0.0;
    }
    let mut sum = 0.0f64;
    let mut samples = 0u64;
    let mut idx = 0usize;
    while idx + 1 < pcm.len() {
        let s = i16::from_le_bytes([pcm[idx], pcm[idx + 1]]) as f64;
        sum += s * s;
        samples += 1;
        idx += 2;
    }
    if samples == 0 {
        return 0.0;
    }
    let rms = (sum / samples as f64).sqrt() / 32768.0;
    (rms as f32).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rms_matches_signal_energy() {
        assert_eq!(rms_level(&[]), 0.0);
        assert_eq!(rms_level(&vec![0u8; 3200]), 0.0);
        let half = vec![0x00u8, 0x40]; // 16384 = half scale
        let mut pcm = Vec::new();
        for _ in 0..1600 {
            pcm.extend_from_slice(&half);
        }
        let level = rms_level(&pcm);
        assert!((level - 0.5).abs() < 0.01, "got {level}");
        let full = vec![0x00u8, 0x80]; // -32768? actually 0x8000 negative; use 0xff,0x7f
        let mut pcm = Vec::new();
        for _ in 0..1600 {
            pcm.extend_from_slice(&[0xff, 0x7f]);
        }
        assert!(rms_level(&pcm) > 0.99);
        assert!(rms_level(&full) > 0.9);
    }

    #[test]
    fn metrics_percentiles_and_reset() {
        let m = Metrics::new();
        for ms in 1..=100 {
            m.record_latency(ms);
        }
        m.inc_requests();
        m.set_queued(3);
        let s = m.snapshot();
        assert_eq!(s.latency_p50_ms, 50);
        assert_eq!(s.latency_p95_ms, 95);
        assert_eq!(s.requests, 1);
        assert_eq!(s.queued, 3);
        m.reset();
        assert_eq!(m.snapshot().requests, 0);
    }
}
