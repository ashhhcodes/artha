# Artha v1.1 Dual-Detector Anomaly Evaluation Results

> **Synthetic Benchmark Notice:** This evaluation uses the untouched deterministic synthetic FOCUS 1.2 dataset ([aws-azure-focus-45d.csv](../sample-data/aws-azure-focus-45d.csv)) and its separate labeled ground truth manifest ([ground-truth-spikes.json](../sample-data/ground-truth-spikes.json)) (`isSynthetic: true`). It measures statistical behavior on synthetic multi-cloud billing scenarios and does not represent production billing accuracy claims. The original v1.0 baseline log remains untouched in [eval-results.md](./eval-results.md).

- **Run Date / Timestamp (UTC):** `2026-12-19T11:08:18.236Z`
- **Command:** `node scripts/eval-anomalies.js` (inside `server/`)
- **Classic Z-Score Default (unchanged):** `windowDays = 7`, `zThreshold = 3.0` (`>= 3.0`), `minDollarDeltaUsd = $10.00`, `sample_n_minus_1`
- **Modified Z-Score (MAD) Default:** `windowDays = 7`, `threshold = 3.5` (`> 3.5`), `minDollarDeltaUsd = $10.00`, `iglewicz_hoaglin_mad` (`0.6745 * (x - median) / MAD`)

## Exact Unedited Terminal Output

```text
=== Artha v1.1 Dual-Detector Anomaly Evaluation ===
Evaluation timestamp (UTC): 2026-12-19T11:08:18.236Z
Dataset: aws-azure-focus-45d.csv (isSynthetic=true)
Parsed rows: total=364, accepted=360, quarantined=4
Classic default: windowDays=7, zThreshold=3, minDollarDeltaUsd=$10, method=sample_n_minus_1
MAD default:     windowDays=7, threshold=3.5, minDollarDeltaUsd=$10, method=iglewicz_hoaglin_mad

--- Side-by-Side Comparison (Locked Textbook Defaults) ---
Detector              | Threshold | TP | FP | FN | TN  | Precision | Recall  | F1      | FPR
----------------------+-----------+----+----+----+-----+-----------+---------+---------+--------
classic_zscore        |    >= 3.0 |  2 |  0 |  2 | 262 |   100.00% |  50.00% |  66.67% |  0.00%
modified_zscore_mad   |     > 3.5 |  3 |  0 |  1 | 262 |   100.00% |  75.00% |  85.71% |  0.00%

--- Key Case Comparison (Masking Effect & Tiny-Dollar Trap) ---
* spike-02 Day 31 (Azure VM 2026-10-31)
    classic_zscore:      flagged=true | flagged | observed=$321.172697, baselineMean=$146.568259, sampleStdDev=$3.078556, zScore=56.7163, delta=$174.604438
    modified_zscore_mad: flagged=true | flagged | observed=$321.172697, median=$146.954696, MAD=$2.383537, modZ=49.3007, delta=$174.218001
* spike-02 Day 32 (Azure VM 2026-11-01)
    classic_zscore:      flagged=false | normal | observed=$320.583852, baselineMean=$171.797050, sampleStdDev=$65.934491, zScore=2.2566, delta=$148.786802
    modified_zscore_mad: flagged=true | flagged | observed=$320.583852, median=$147.324457, MAD=$2.885230, modZ=40.504, delta=$173.259395
* trap-04 Day 27 (Secrets Manager 2026-10-27)
    classic_zscore:      flagged=false | suppressed_dollar_floor | observed=$0.449202, baselineMean=$0.049749, sampleStdDev=$0.000246, zScore=1625.4478, delta=$0.399453
    modified_zscore_mad: flagged=false | suppressed_dollar_floor | observed=$0.449202, median=$0.049793, MAD=$0.000171, modZ=1575.4466, delta=$0.399409

=== Detector 1: classic_zscore ===
Config: detector=classic_zscore, windowDays=7, threshold=3, minDollarDeltaUsd=$10, method=sample_n_minus_1
Partition: totalServiceDays=315, skippedColdStart=49, evaluatedPoints=266, skippedZeroVariance=0, skippedZeroMad=0, suppressedByDollarFloor=3, flagged=2
Confusion Matrix: TP=2 | FP=0 | FN=2 | TN=262 (Total Evaluated=266)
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

=== Detector 2: modified_zscore_mad ===
Config: detector=modified_zscore_mad, windowDays=7, threshold=3.5, minDollarDeltaUsd=$10, method=iglewicz_hoaglin_mad
Partition: totalServiceDays=315, skippedColdStart=49, evaluatedPoints=266, skippedZeroVariance=0, skippedZeroMad=0, suppressedByDollarFloor=9, flagged=3
Confusion Matrix: TP=3 | FP=0 | FN=1 | TN=262 (Total Evaluated=266)
Precision: 100.00% (3/3)
Recall:    75.00% (3/4)
F1 Score:  85.71%
False Positive Rate: 0.00% (0/262)

--- Ground-Truth Scenario Verdicts ---
[PASS] spike-01-obvious-nat-gateway (day 22 2026-10-22) | expectedAlert=true | actualFlagged=true | classification=flagged | observed=$188.781245, median=$42.683712, MAD=$0.737182, modZ=133.675, delta=$146.097533
[PASS] spike-02-sustained-azure-vm (day 31 2026-10-31) | expectedAlert=true | actualFlagged=true | classification=flagged | observed=$321.172697, median=$146.954696, MAD=$2.383537, modZ=49.3007, delta=$174.218001
[PASS] spike-02-sustained-azure-vm (day 32 2026-11-01) | expectedAlert=true | actualFlagged=true | classification=flagged | observed=$320.583852, median=$147.324457, MAD=$2.885230, modZ=40.504, delta=$173.259395
[MISS] spike-03-subtle-rds (day 38 2026-11-07) | expectedAlert=true | actualFlagged=false | classification=normal | observed=$158.246070, median=$112.662763, MAD=$9.673842, modZ=3.1783, delta=$45.583307
[PASS] trap-04-tiny-dollar-noise (day 27 2026-10-27) | expectedAlert=false | actualFlagged=false | classification=suppressed_dollar_floor | observed=$0.449202, median=$0.049793, MAD=$0.000171, modZ=1575.4466, delta=$0.399409

--- False Positives (FP) ---
None (0 false positives)

--- False Negatives (FN) ---
  - AWS|Amazon RDS|2026-11-07|modified_zscore_mad: classification=normal | observed=$158.246070, median=$112.662763, MAD=$9.673842, modZ=3.1783, delta=$45.583307

--- Suppressed By Dollar Floor ($10.00) ---
  - AWS|Amazon S3|2026-10-12|modified_zscore_mad: observed=$37.923709, median=$36.914512, MAD=$0.179226, modZ=3.798, delta=$1.009197
  - AWS|Amazon S3|2026-10-30|modified_zscore_mad: observed=$37.096809, median=$36.662905, MAD=$0.042374, modZ=6.9068, delta=$0.433904
  - AWS|AWS Secrets Manager|2026-10-16|modified_zscore_mad: observed=$0.050846, median=$0.049846, MAD=$0.000155, modZ=4.3516, delta=$0.001000
  - AWS|AWS Secrets Manager|2026-10-27|modified_zscore_mad: observed=$0.449202, median=$0.049793, MAD=$0.000171, modZ=1575.4466, delta=$0.399409
  - AWS|AWS Secrets Manager|2026-11-12|modified_zscore_mad: observed=$0.050420, median=$0.050058, MAD=$0.000051, modZ=4.7876, delta=$0.000362
  - Azure|Azure Bandwidth|2026-10-27|modified_zscore_mad: observed=$28.850704, median=$27.857704, MAD=$0.171328, modZ=3.9093, delta=$0.993000
  - Azure|Azure Bandwidth|2026-10-29|modified_zscore_mad: observed=$28.799946, median=$27.770881, MAD=$0.084505, modZ=8.2138, delta=$1.029065
  - Azure|Azure Bandwidth|2026-11-10|modified_zscore_mad: observed=$28.880583, median=$28.457866, MAD=$0.057028, modZ=4.9997, delta=$0.422717
  - Azure|Azure Bandwidth|2026-11-13|modified_zscore_mad: observed=$29.170607, median=$28.363112, MAD=$0.125756, modZ=4.331, delta=$0.807495

--- Classic Z-Score Sensitivity Sweep (Default Remains 3.0) ---
zThreshold=2.0: TP=4, FP=0, FN=0, TN=262 | Precision=100.00%, Recall=100.00%, F1=100.00%, FPR=0.00%, SuppressedByFloor=6
zThreshold=2.5: TP=3, FP=0, FN=1, TN=262 | Precision=100.00%, Recall=75.00%, F1=85.71%, FPR=0.00%, SuppressedByFloor=4
zThreshold=3.0 [LOCKED DEFAULT]: TP=2, FP=0, FN=2, TN=262 | Precision=100.00%, Recall=50.00%, F1=66.67%, FPR=0.00%, SuppressedByFloor=3
zThreshold=3.5: TP=2, FP=0, FN=2, TN=262 | Precision=100.00%, Recall=50.00%, F1=66.67%, FPR=0.00%, SuppressedByFloor=2
```

## Plain-English Takeaway (v1.0 Classic vs. v1.1 MAD)

1. **Sustained-Spike Masking Defeated (`Azure Virtual Machines`, Day 32 / `2026-11-01`):**
   - `classic_zscore` dropped to `Z = 2.2566` (missed) because Day 31 contaminated the trailing 7-day mean (`$146.57 → $171.80`) and inflated `sampleStdDev` (`$3.08 → $65.93`).
   - `modified_zscore_mad` stayed robust (`median = $147.32`, `MAD = $2.89`, `modZ = 40.504`) and caught Day 32 cleanly, raising Recall from **`50.00%` to `75.00%`** and F1 from **`66.67%` to `85.71%`** at `100.00%` Precision (`FP = 0`).
2. **Subtle RDS Spike (`Amazon RDS`, Day 38 / `2026-11-07`) Remains a Honest Miss:**
   - Even with MAD, `modZ = 3.1783` stayed below the locked textbook threshold `3.5`, leaving `FN = 1`.
3. **Why the Dollar Floor Matters Even More with MAD:**
   - Because `MAD` shrinks tightly on low-variance services (`Amazon S3`, `Azure Bandwidth`, `AWS Secrets Manager`), `modified_zscore_mad` flagged **`9`** sub-dollar points (`delta <= $1.03`) above `3.5` (vs. `3` for classic). All `9` — including `trap-04` (`modZ = 1575.4466`, `delta = $0.399409`) — were safely suppressed by the `$10.00` dollar floor.
