# Artha Anomaly Detection Evaluation Results

> **Synthetic Benchmark Notice:** This evaluation uses the deterministic synthetic FOCUS 1.2 dataset ([aws-azure-focus-45d.csv](../sample-data/aws-azure-focus-45d.csv)) and its separate labeled ground truth manifest ([ground-truth-spikes.json](../sample-data/ground-truth-spikes.json)) (`isSynthetic: true`). It measures statistical behavior on synthetic multi-cloud billing scenarios and does not represent production billing accuracy claims.

- **Run Date / Timestamp (UTC):** `2026-12-18T15:52:45.287Z`
- **Command:** `npm run eval:anomalies` (inside `server/`)
- **Locked Default Configuration:** `windowDays = 7`, `zThreshold = 3.0`, `minDollarDeltaUsd = $10.00` (`10,000,000` micro-USD), `stdDevMethod = sample_n_minus_1` (Bessel's correction)

## Exact Unedited Terminal Output

```text
> artha-server@1.0.0 eval:anomalies
> node scripts/eval-anomalies.js

=== Artha Anomaly Detection Honest Evaluation ===
Evaluation timestamp (UTC): 2026-12-18T15:52:45.287Z
Dataset: aws-azure-focus-45d.csv (isSynthetic=true)
Parsed rows: total=364, accepted=360, quarantined=4
Locked Default Config: windowDays=7, zThreshold=3, minDollarDeltaUsd=$10, stdDevMethod=sample_n_minus_1
Service-Day Partition: totalServiceDays=315, skippedColdStart=49, evaluatedPoints=266, skippedZeroVariance=0, suppressedByDollarFloor=3, flagged=2

--- Confusion Matrix (Locked Default zThreshold = 3.0) ---
TP=2 | FP=0 | FN=2 | TN=262 (Total Evaluated=266)
Precision: 100.00% (2/2)
Recall:    50.00% (2/4)
F1 Score:  66.67%
False Positive Rate: 0.00% (0/262)

--- Ground-Truth Scenario Verdicts ---
[PASS] spike-01-obvious-nat-gateway (day 22 2026-10-22) | expectedAlert=true | actualFlagged=true | classification=flagged | observed=$188.781245, baselineMean=$42.454073, sampleStdDev=$0.735033, zScore=199.0757, delta=$146.327172
[PASS] spike-02-sustained-azure-vm (day 31 2026-10-31) | expectedAlert=true | actualFlagged=true | classification=flagged | observed=$321.172697, baselineMean=$146.568259, sampleStdDev=$3.078556, zScore=56.7163, delta=$174.604438
[MISS] spike-02-sustained-azure-vm (day 32 2026-11-01) | expectedAlert=true | actualFlagged=false | classification=normal | observed=$320.583852, baselineMean=$171.797050, sampleStdDev=$65.934491, zScore=2.2566, delta=$148.786802
[MISS] spike-03-subtle-rds (day 38 2026-11-07) | expectedAlert=true | actualFlagged=false | classification=normal | observed=$158.246070, baselineMean=$103.054378, sampleStdDev=$19.332550, zScore=2.8549, delta=$55.191692
[PASS] trap-04-tiny-dollar-noise (day 27 2026-10-27) | expectedAlert=false | actualFlagged=false | classification=suppressed_dollar_floor | observed=$0.449202, baselineMean=$0.049749, sampleStdDev=$0.000246, zScore=1625.4478, delta=$0.399453

--- False Positives (FP) ---
None (0 false positives)

--- False Negatives (FN) ---
  - AWS|Amazon RDS|2026-11-07: classification=normal | observed=$158.246070, baselineMean=$103.054378, sampleStdDev=$19.332550, zScore=2.8549, delta=$55.191692
  - Azure|Azure Virtual Machines|2026-11-01: classification=normal | observed=$320.583852, baselineMean=$171.797050, sampleStdDev=$65.934491, zScore=2.2566, delta=$148.786802

--- Suppressed By Dollar Floor ($10.00) ---
  - AWS|AWS Secrets Manager|2026-10-16: observed=$0.050846, baselineMean=$0.049897, sampleStdDev=$0.000213, zScore=4.4598, delta=$0.000949
  - AWS|AWS Secrets Manager|2026-10-27: observed=$0.449202, baselineMean=$0.049749, sampleStdDev=$0.000246, zScore=1625.4478, delta=$0.399453
  - AWS|AWS Secrets Manager|2026-11-12: observed=$0.050420, baselineMean=$0.050049, sampleStdDev=$0.000109, zScore=3.394, delta=$0.000371

--- Sensitivity Comparison across zThreshold (Default Remains 3.0) ---
zThreshold=2.0: TP=4, FP=0, FN=0, TN=262 | Precision=100.00%, Recall=100.00%, F1=100.00%, FPR=0.00%, SuppressedByFloor=6
zThreshold=2.5: TP=3, FP=0, FN=1, TN=262 | Precision=100.00%, Recall=75.00%, F1=85.71%, FPR=0.00%, SuppressedByFloor=4
zThreshold=3.0 [LOCKED DEFAULT]: TP=2, FP=0, FN=2, TN=262 | Precision=100.00%, Recall=50.00%, F1=66.67%, FPR=0.00%, SuppressedByFloor=3
zThreshold=3.5: TP=2, FP=0, FN=2, TN=262 | Precision=100.00%, Recall=50.00%, F1=66.67%, FPR=0.00%, SuppressedByFloor=2
```

## Plain-English Interpretation of Findings & Misses

1. **Zero False Positives (`FP = 0`) & Tiny-Dollar Trap Verified:**
   - `AWS Secrets Manager` jumped ~9x on `2026-10-27` (`$0.049749` mean → `$0.449202`, `Z = 1625.4478`), and was explicitly caught by the Z-score check and suppressed by the `$10.00` dollar floor (`classification = suppressed_dollar_floor`) because the absolute dollar increase was only `+$0.399453`.
2. **Miss #1 — Baseline Contamination on Sustained Multi-Day Spike (`Azure Virtual Machines`, `2026-11-01` / Day 32):**
   - Day 31 (`2026-10-31`, `$321.172697`) was cleanly flagged (`Z = 56.7163`).
   - On Day 32 (`2026-11-01`, `$320.583852`), Day 31 had entered the trailing 7-day baseline window (`mean` jumped from `$146.57` to `$171.80` and `sampleStdDev` jumped from `$3.08` to `$65.93`), compressing Day 32's Z-score to `2.2566` (below the locked `3.0` default). This is an expected limitation of unweighted rolling mean/sample-stdDev detectors; planned v2 improvements include median/MAD baselines or excluding previously flagged anomalous days from subsequent baseline windows.
3. **Miss #2 — Subtle Variance-Masked Spike (`Amazon RDS`, `2026-11-07` / Day 38):**
   - `Amazon RDS` exhibits wider day-to-day baseline variance (`sampleStdDev = $19.33` around a `$103.05` mean), so a `1.54x` climb (`$158.25`, `+$55.19`) produced `Z = 2.8549`, falling just below `zThreshold = 3.0`.
   - Lowering `zThreshold` to `2.5` recovers RDS Day 38 (`Recall = 75.00%`), and `2.0` recovers both misses (`Recall = 100.00%` on this synthetic dataset) at the risk of higher false-positive sensitivity on noisier production billing streams; `3.0` remains the unchanged v1 default.
