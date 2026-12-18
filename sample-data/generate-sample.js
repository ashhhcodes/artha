/**
 * Deterministic synthetic FOCUS 1.2 multi-cloud billing generator (Slice 1).
 *
 * Generates:
 *   1. sample-data/aws-azure-focus-45d.csv (45 continuous UTC days + 4 malformed rows)
 *   2. sample-data/ground-truth-spikes.json (labeled anomaly & noise-trap ground truth)
 *
 * Zero randomness drift: uses a seeded Mulberry32 PRNG and integer micro-USD math.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SEED = 20261218;
const TOTAL_DAYS = 45;
const START_DATE_UTC = '2026-10-01T00:00:00.000Z';
const MICROS_PER_USD = 1_000_000;

const FOCUS_COLUMNS = [
  'ProviderName',
  'InvoiceIssuerName',
  'BillingAccountId',
  'BillingAccountName',
  'BillingCurrency',
  'BillingPeriodStart',
  'BillingPeriodEnd',
  'ChargeCategory',
  'ChargeClass',
  'ChargeFrequency',
  'ChargePeriodStart',
  'ChargePeriodEnd',
  'ServiceCategory',
  'ServiceName',
  'RegionId',
  'ResourceId',
  'ResourceName',
  'BilledCost',
  'EffectiveCost',
  'ContractedCost',
  'ListCost',
  'ConsumedQuantity',
  'ConsumedUnit',
  'Tags',
];

/**
 * Seeded Mulberry32 PRNG returning floats in [0, 1).
 * @param {number} seed
 * @returns {() => number}
 */
function createSeededRng(seed) {
  let state = seed >>> 0;
  return function nextFloat() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Zero-centered, roughly bell-shaped deterministic noise in [-1, 1] (Irwin-Hall n=3).
 * @param {() => number} rng
 * @returns {number}
 */
function nextBellNoise(rng) {
  return ((rng() + rng() + rng()) / 3) * 2 - 1;
}

/**
 * Formats integer micro-USD as exact 6-decimal USD string without float drift.
 * @param {number} micros
 * @returns {string}
 */
function formatMicrosAsUsd(micros) {
  const intMicros = Math.round(micros);
  const sign = intMicros < 0 ? '-' : '';
  const abs = Math.abs(intMicros);
  const whole = Math.floor(abs / MICROS_PER_USD);
  const frac = String(abs % MICROS_PER_USD).padStart(6, '0');
  return `${sign}${whole}.${frac}`;
}

/**
 * Escapes a single CSV field per RFC 4180.
 * @param {string|number} value
 * @returns {string}
 */
function csvEscape(value) {
  const str = String(value ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Returns UTC day start/end and FOCUS billing period start/end ISO strings.
 * @param {number} dayOffset 0-based offset from START_DATE_UTC
 */
function getUtcDayContext(dayOffset) {
  const baseMs = Date.parse(START_DATE_UTC);
  const start = new Date(baseMs + dayOffset * 86_400_000);
  const end = new Date(baseMs + (dayOffset + 1) * 86_400_000);

  const year = start.getUTCFullYear();
  const month = start.getUTCMonth();
  const billingStart = new Date(Date.UTC(year, month, 1, 0, 0, 0));
  const billingEnd = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0));

  return {
    dayNumber: dayOffset + 1,
    dateKey: start.toISOString().slice(0, 10),
    chargePeriodStart: start.toISOString().replace('.000Z', 'Z'),
    chargePeriodEnd: end.toISOString().replace('.000Z', 'Z'),
    billingPeriodStart: billingStart.toISOString().replace('.000Z', 'Z'),
    billingPeriodEnd: billingEnd.toISOString().replace('.000Z', 'Z'),
    dayOfWeek: start.getUTCDay(),
  };
}

/**
 * Service & resource catalog across AWS and Azure (7 services, 10 resources).
 */
const RESOURCE_CATALOG = [
  {
    providerName: 'AWS',
    invoiceIssuerName: 'Amazon Web Services, Inc.',
    billingAccountId: '123456789012',
    billingAccountName: 'Artha-AWS-Prod',
    serviceCategory: 'Compute',
    serviceName: 'Amazon EC2',
    regionId: 'us-east-1',
    resourceId: 'arn:aws:ec2:us-east-1:123456789012:instance/i-0a1b2c3d4e5f0001',
    resourceName: 'prod-api-fleet-01',
    baseDailyUsd: 145.0,
    jitterPct: 0.045,
    weekdayBoost: 0.06,
    unitPriceUsd: 0.192,
    consumedUnit: 'Hours',
    effectiveDiscount: 0.92,
    contractedDiscount: 0.95,
    tags: { env: 'prod', team: 'core-api', owner: 'platform' },
  },
  {
    providerName: 'AWS',
    invoiceIssuerName: 'Amazon Web Services, Inc.',
    billingAccountId: '123456789012',
    billingAccountName: 'Artha-AWS-Prod',
    serviceCategory: 'Compute',
    serviceName: 'Amazon EC2',
    regionId: 'us-east-1',
    resourceId: 'arn:aws:ec2:us-east-1:123456789012:instance/i-0a1b2c3d4e5f0002',
    resourceName: 'prod-worker-pool-02',
    baseDailyUsd: 95.0,
    jitterPct: 0.05,
    weekdayBoost: 0.05,
    unitPriceUsd: 0.17,
    consumedUnit: 'Hours',
    effectiveDiscount: 0.92,
    contractedDiscount: 0.95,
    tags: { env: 'prod', team: 'data-eng', owner: 'platform' },
  },
  {
    providerName: 'AWS',
    invoiceIssuerName: 'Amazon Web Services, Inc.',
    billingAccountId: '123456789012',
    billingAccountName: 'Artha-AWS-Prod',
    serviceCategory: 'Networking',
    serviceName: 'AWS NAT Gateway',
    regionId: 'us-east-1',
    resourceId: 'arn:aws:ec2:us-east-1:123456789012:natgateway/nat-0891f2a3b4c5d6e7',
    resourceName: 'prod-vpc-nat-gw-az1',
    baseDailyUsd: 42.0,
    jitterPct: 0.04,
    weekdayBoost: 0.03,
    unitPriceUsd: 0.045,
    consumedUnit: 'GB',
    effectiveDiscount: 1.0,
    contractedDiscount: 1.0,
    tags: { env: 'prod', team: 'networking', owner: 'sre' },
  },
  {
    providerName: 'AWS',
    invoiceIssuerName: 'Amazon Web Services, Inc.',
    billingAccountId: '123456789012',
    billingAccountName: 'Artha-AWS-Prod',
    serviceCategory: 'Databases',
    serviceName: 'Amazon RDS',
    regionId: 'us-east-1',
    resourceId: 'arn:aws:rds:us-east-1:123456789012:db:artha-orders-pg-primary',
    resourceName: 'artha-orders-pg-primary',
    baseDailyUsd: 112.0,
    jitterPct: 0.35,
    weekdayBoost: 0.30,
    unitPriceUsd: 0.34,
    consumedUnit: 'Hours',
    effectiveDiscount: 0.9,
    contractedDiscount: 0.95,
    tags: { env: 'prod', team: 'checkout', owner: 'dba' },
  },
  {
    providerName: 'AWS',
    invoiceIssuerName: 'Amazon Web Services, Inc.',
    billingAccountId: '123456789012',
    billingAccountName: 'Artha-AWS-Prod',
    serviceCategory: 'Storage',
    serviceName: 'Amazon S3',
    regionId: 'us-east-1',
    resourceId: 'arn:aws:s3:::artha-prod-analytics-lake',
    resourceName: 'artha-prod-analytics-lake',
    baseDailyUsd: 38.5,
    jitterPct: 0.035,
    weekdayBoost: 0.0,
    unitPriceUsd: 0.023,
    consumedUnit: 'GB-Month',
    effectiveDiscount: 0.96,
    contractedDiscount: 0.98,
    tags: { env: 'prod', team: 'analytics', owner: 'data-eng' },
  },
  {
    providerName: 'AWS',
    invoiceIssuerName: 'Amazon Web Services, Inc.',
    billingAccountId: '123456789012',
    billingAccountName: 'Artha-AWS-Prod',
    serviceCategory: 'Security',
    serviceName: 'AWS Secrets Manager',
    regionId: 'us-east-1',
    resourceId: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:artha/dev/webhook-key',
    resourceName: 'dev-webhook-rotation-secret',
    baseDailyUsd: 0.05,
    jitterPct: 0.02,
    weekdayBoost: 0.0,
    unitPriceUsd: 0.0005,
    consumedUnit: 'Requests',
    effectiveDiscount: 1.0,
    contractedDiscount: 1.0,
    tags: { env: 'dev', team: 'integrations', owner: 'platform' },
  },
  {
    providerName: 'Azure',
    invoiceIssuerName: 'Microsoft Corporation',
    billingAccountId: 'sub-98765432-1111-4444-8888-artha0000001',
    billingAccountName: 'Artha-Azure-Prod',
    serviceCategory: 'Compute',
    serviceName: 'Azure Virtual Machines',
    regionId: 'eastus',
    resourceId: '/subscriptions/sub-98765432/resourceGroups/rg-prod-app/providers/Microsoft.Compute/virtualMachines/vm-inference-01',
    resourceName: 'vm-inference-01',
    baseDailyUsd: 160.0,
    jitterPct: 0.045,
    weekdayBoost: 0.04,
    unitPriceUsd: 0.384,
    consumedUnit: 'Hours',
    effectiveDiscount: 0.91,
    contractedDiscount: 0.95,
    tags: { env: 'prod', team: 'ml-serving', owner: 'platform' },
  },
  {
    providerName: 'Azure',
    invoiceIssuerName: 'Microsoft Corporation',
    billingAccountId: 'sub-98765432-1111-4444-8888-artha0000001',
    billingAccountName: 'Artha-Azure-Prod',
    serviceCategory: 'Networking',
    serviceName: 'Azure Bandwidth',
    regionId: 'eastus',
    resourceId: '/subscriptions/sub-98765432/resourceGroups/rg-prod-net/providers/Microsoft.Network/publicIPAddresses/pip-prod-egress',
    resourceName: 'pip-prod-egress-gateway',
    baseDailyUsd: 29.0,
    jitterPct: 0.045,
    weekdayBoost: 0.03,
    unitPriceUsd: 0.087,
    consumedUnit: 'GB',
    effectiveDiscount: 0.97,
    contractedDiscount: 1.0,
    tags: { env: 'prod', team: 'networking', owner: 'sre' },
  },
];

/**
 * Planted scenario multipliers by (serviceName, dayNumber).
 * Kept out of the CSV and recorded separately in ground-truth-spikes.json.
 */
function getScenarioMultiplier(serviceName, dayNumber) {
  if (serviceName === 'AWS NAT Gateway' && dayNumber === 22) {
    return 4.5;
  }
  if (serviceName === 'Azure Virtual Machines' && (dayNumber === 31 || dayNumber === 32)) {
    return 2.2;
  }
  if (serviceName === 'Amazon RDS' && dayNumber === 38) {
    return 1.55;
  }
  if (serviceName === 'AWS Secrets Manager' && dayNumber === 27) {
    return 9.0;
  }
  return 1.0;
}

/**
 * Builds the 4 intentionally malformed rows appended at the end of the CSV
 * to exercise row-level quarantine without crashing batch ingestion.
 */
function createMalformedRows() {
  return [
    {
      description: 'Missing ChargePeriodStart',
      field: 'ChargePeriodStart',
      reason: 'MISSING_CHARGE_PERIOD_START',
      row: [
        'AWS',
        'Amazon Web Services, Inc.',
        '123456789012',
        'Artha-AWS-Prod',
        'USD',
        '2026-11-01T00:00:00Z',
        '2026-12-01T00:00:00Z',
        'Usage',
        '',
        'Usage-Based',
        '',
        '2026-11-15T00:00:00Z',
        'Compute',
        'Amazon EC2',
        'us-east-1',
        'arn:aws:ec2:us-east-1:123456789012:instance/i-malformed01',
        'malformed-missing-start',
        '12.500000',
        '11.500000',
        '12.500000',
        '13.000000',
        '65.10',
        'Hours',
        '{"env":"prod","corrupt":"missing_start"}',
      ],
    },
    {
      description: 'Non-numeric EffectiveCost',
      field: 'EffectiveCost',
      reason: 'INVALID_NUMERIC_COST',
      row: [
        'AWS',
        'Amazon Web Services, Inc.',
        '123456789012',
        'Artha-AWS-Prod',
        'USD',
        '2026-11-01T00:00:00Z',
        '2026-12-01T00:00:00Z',
        'Usage',
        '',
        'Usage-Based',
        '2026-11-14T00:00:00Z',
        '2026-11-15T00:00:00Z',
        'Storage',
        'Amazon S3',
        'us-east-1',
        'arn:aws:s3:::artha-malformed-bucket',
        'malformed-bad-cost',
        '24.000000',
        'NaN_COST',
        '24.000000',
        '25.000000',
        '1043.48',
        'GB-Month',
        '{"env":"prod","corrupt":"non_numeric_cost"}',
      ],
    },
    {
      description: 'Invalid BillingCurrency code',
      field: 'BillingCurrency',
      reason: 'INVALID_CURRENCY_CODE',
      row: [
        'Azure',
        'Microsoft Corporation',
        'sub-98765432-1111-4444-8888-artha0000001',
        'Artha-Azure-Prod',
        'USDX',
        '2026-11-01T00:00:00Z',
        '2026-12-01T00:00:00Z',
        'Usage',
        '',
        'Usage-Based',
        '2026-11-14T00:00:00Z',
        '2026-11-15T00:00:00Z',
        'Compute',
        'Azure Virtual Machines',
        'eastus',
        '/subscriptions/sub-98765432/resourceGroups/rg-prod-app/providers/Microsoft.Compute/virtualMachines/vm-malformed',
        'malformed-bad-currency',
        '88.000000',
        '80.080000',
        '83.600000',
        '88.000000',
        '208.54',
        'Hours',
        '{"env":"prod","corrupt":"invalid_currency"}',
      ],
    },
    {
      description: 'Negative unflagged Usage cost without ChargeClass Correction',
      field: 'EffectiveCost',
      reason: 'NEGATIVE_UNFLAGGED_USAGE_COST',
      row: [
        'AWS',
        'Amazon Web Services, Inc.',
        '123456789012',
        'Artha-AWS-Prod',
        'USD',
        '2026-11-01T00:00:00Z',
        '2026-12-01T00:00:00Z',
        'Usage',
        '',
        'Usage-Based',
        '2026-11-14T00:00:00Z',
        '2026-11-15T00:00:00Z',
        'Networking',
        'AWS NAT Gateway',
        'us-east-1',
        'arn:aws:ec2:us-east-1:123456789012:natgateway/nat-malformed04',
        'malformed-negative-usage',
        '-42.500000',
        '-42.500000',
        '-42.500000',
        '-42.500000',
        '100.00',
        'GB',
        '{"env":"prod","corrupt":"negative_unflagged_usage"}',
      ],
    },
  ];
}

function generate() {
  const rng = createSeededRng(SEED);
  const csvLines = [FOCUS_COLUMNS.join(',')];

  // Track daily EffectiveCost totals (micro-USD) per service for reporting
  const dailyServiceTotalsMicros = new Map();
  const plantedDaySnapshots = {
    'AWS NAT Gateway': {},
    'Azure Virtual Machines': {},
    'Amazon RDS': {},
    'AWS Secrets Manager': {},
  };

  let validRowCount = 0;

  for (let dayOffset = 0; dayOffset < TOTAL_DAYS; dayOffset += 1) {
    const day = getUtcDayContext(dayOffset);
    const isWeekday = day.dayOfWeek >= 1 && day.dayOfWeek <= 5;

    for (const item of RESOURCE_CATALOG) {
      const multiplier = getScenarioMultiplier(item.serviceName, day.dayNumber);
      // Deterministic symmetric jitter in [-jitterPct, +jitterPct]
      // For planted spike days, keep jitter tight so target multiplier stays true
      const rawNoise = nextBellNoise(rng) * item.jitterPct;
      const noiseFactor = multiplier > 1.0 ? 1.0 + rawNoise * 0.15 : 1.0 + rawNoise;
      const weekdayFactor =
        multiplier > 1.0 ? 1.0 : isWeekday ? 1.0 + item.weekdayBoost * 0.5 : 1.0 - item.weekdayBoost * 0.5;

      const listUsd = item.baseDailyUsd * multiplier * noiseFactor * weekdayFactor;
      const listMicros = Math.max(1_000, Math.round(listUsd * MICROS_PER_USD));
      const contractedMicros = Math.round(listMicros * item.contractedDiscount);
      const effectiveMicros = Math.round(listMicros * item.effectiveDiscount);
      const billedMicros = contractedMicros;

      const consumedQuantity = (listMicros / MICROS_PER_USD / item.unitPriceUsd).toFixed(2);

      const row = [
        item.providerName,
        item.invoiceIssuerName,
        item.billingAccountId,
        item.billingAccountName,
        'USD',
        day.billingPeriodStart,
        day.billingPeriodEnd,
        'Usage',
        '',
        'Usage-Based',
        day.chargePeriodStart,
        day.chargePeriodEnd,
        item.serviceCategory,
        item.serviceName,
        item.regionId,
        item.resourceId,
        item.resourceName,
        formatMicrosAsUsd(billedMicros),
        formatMicrosAsUsd(effectiveMicros),
        formatMicrosAsUsd(contractedMicros),
        formatMicrosAsUsd(listMicros),
        consumedQuantity,
        item.consumedUnit,
        JSON.stringify(item.tags),
      ];

      csvLines.push(row.map(csvEscape).join(','));
      validRowCount += 1;

      if (!dailyServiceTotalsMicros.has(item.serviceName)) {
        dailyServiceTotalsMicros.set(item.serviceName, new Map());
      }
      const svcDays = dailyServiceTotalsMicros.get(item.serviceName);
      svcDays.set(day.dateKey, (svcDays.get(day.dateKey) ?? 0) + effectiveMicros);

      if (item.serviceName in plantedDaySnapshots) {
        plantedDaySnapshots[item.serviceName][day.dayNumber] = {
          date: day.chargePeriodStart,
          effectiveUsd: formatMicrosAsUsd(effectiveMicros),
          effectiveMicros,
        };
      }
    }
  }

  const malformed = createMalformedRows();
  const malformedGroundTruth = malformed.map((entry, idx) => {
    const csvLineNumber = csvLines.length + 1; // 1-based line number (header = 1)
    csvLines.push(entry.row.map(csvEscape).join(','));
    return {
      malformedIndex: idx + 1,
      csvLineNumber,
      field: entry.field,
      reason: entry.reason,
      description: entry.description,
    };
  });

  const csvPath = path.join(__dirname, 'aws-azure-focus-45d.csv');
  const groundTruthPath = path.join(__dirname, 'ground-truth-spikes.json');

  fs.writeFileSync(csvPath, `${csvLines.join('\n')}\n`, 'utf8');

  const computePrior7dMetrics = (serviceName, dayNumber) => {
    const dayMap = dailyServiceTotalsMicros.get(serviceName);
    const priorValues = [];
    for (let offset = dayNumber - 8; offset <= dayNumber - 2; offset += 1) {
      const d = getUtcDayContext(offset).dateKey;
      priorValues.push(dayMap.get(d));
    }
    const avgMicros = Math.round(priorValues.reduce((a, b) => a + b, 0) / priorValues.length);
    const targetDate = getUtcDayContext(dayNumber - 1).dateKey;
    const actualMicros = dayMap.get(targetDate);
    return {
      prior7dAvgEffectiveUsd: formatMicrosAsUsd(avgMicros),
      actualRatioVsPrior7d: Number((actualMicros / avgMicros).toFixed(6)),
    };
  };

  const natDay22 = computePrior7dMetrics('AWS NAT Gateway', 22);
  const azDay31 = computePrior7dMetrics('Azure Virtual Machines', 31);
  const azDay32 = computePrior7dMetrics('Azure Virtual Machines', 32);
  const rdsDay38 = computePrior7dMetrics('Amazon RDS', 38);
  const secDay27 = computePrior7dMetrics('AWS Secrets Manager', 27);

  const groundTruth = {
    dataset: 'aws-azure-focus-45d.csv',
    focusVersion: '1.2',
    isSynthetic: true,
    seed: SEED,
    totalDays: TOTAL_DAYS,
    startDate: START_DATE_UTC,
    endDate: getUtcDayContext(TOTAL_DAYS - 1).chargePeriodStart.replace('Z', '.000Z'),
    validRows: validRowCount,
    malformedRowsCount: malformed.length,
    totalDataRows: validRowCount + malformed.length,
    scenarios: [
      {
        id: 'spike-01-obvious-nat-gateway',
        scenarioType: 'obvious_large_spike',
        expectedAlert: true,
        providerName: 'AWS',
        serviceName: 'AWS NAT Gateway',
        days: [22],
        dates: [plantedDaySnapshots['AWS NAT Gateway'][22].date],
        targetMultiplier: 4.5,
        plantedEffectiveUsd: [plantedDaySnapshots['AWS NAT Gateway'][22].effectiveUsd],
        prior7dAvgEffectiveUsd: [natDay22.prior7dAvgEffectiveUsd],
        actualRatioVsPrior7d: [natDay22.actualRatioVsPrior7d],
        notes: 'Single-day ~4.5x egress/NAT spike on day 22.',
      },
      {
        id: 'spike-02-sustained-azure-vm',
        scenarioType: 'moderate_sustained_spike',
        expectedAlert: true,
        providerName: 'Azure',
        serviceName: 'Azure Virtual Machines',
        days: [31, 32],
        dates: [
          plantedDaySnapshots['Azure Virtual Machines'][31].date,
          plantedDaySnapshots['Azure Virtual Machines'][32].date,
        ],
        targetMultiplier: 2.2,
        plantedEffectiveUsd: [
          plantedDaySnapshots['Azure Virtual Machines'][31].effectiveUsd,
          plantedDaySnapshots['Azure Virtual Machines'][32].effectiveUsd,
        ],
        prior7dAvgEffectiveUsd: [azDay31.prior7dAvgEffectiveUsd, azDay32.prior7dAvgEffectiveUsd],
        actualRatioVsPrior7d: [azDay31.actualRatioVsPrior7d, azDay32.actualRatioVsPrior7d],
        notes: 'Two-day sustained ~2.2x compute spike vs static base across month boundary (days 31-32); day 32 prior-7d rolling ratio drops due to day 31 entering the baseline window.',
      },
      {
        id: 'spike-03-subtle-rds',
        scenarioType: 'subtle_borderline_spike',
        expectedAlert: true,
        providerName: 'AWS',
        serviceName: 'Amazon RDS',
        days: [38],
        dates: [plantedDaySnapshots['Amazon RDS'][38].date],
        targetMultiplier: 1.55,
        plantedEffectiveUsd: [plantedDaySnapshots['Amazon RDS'][38].effectiveUsd],
        prior7dAvgEffectiveUsd: [rdsDay38.prior7dAvgEffectiveUsd],
        actualRatioVsPrior7d: [rdsDay38.actualRatioVsPrior7d],
        notes: 'Intentionally subtle ~1.54x (target multiplier 1.55x vs static base, actual 1.535559x vs prior 7d avg) database spend rise on day 38 for honest recall benchmarking.',
      },
      {
        id: 'trap-04-tiny-dollar-noise',
        scenarioType: 'tiny_dollar_noise_trap',
        expectedAlert: false,
        providerName: 'AWS',
        serviceName: 'AWS Secrets Manager',
        days: [27],
        dates: [plantedDaySnapshots['AWS Secrets Manager'][27].date],
        targetMultiplier: 9.0,
        plantedEffectiveUsd: [plantedDaySnapshots['AWS Secrets Manager'][27].effectiveUsd],
        prior7dAvgEffectiveUsd: [secDay27.prior7dAvgEffectiveUsd],
        actualRatioVsPrior7d: [secDay27.actualRatioVsPrior7d],
        notes: 'Jumps ~9x from ~$0.05 to ~$0.45 on day 27; tiny dollar delta (~$0.40) must be suppressed by dollar floor.',
      },
    ],
    malformedRows: malformedGroundTruth,
  };

  fs.writeFileSync(groundTruthPath, `${JSON.stringify(groundTruth, null, 2)}\n`, 'utf8');

  // Print exact verification summary
  const firstDay = getUtcDayContext(0).dateKey;
  const lastDay = getUtcDayContext(TOTAL_DAYS - 1).dateKey;

  console.log(`Generated CSV: ${csvPath}`);
  console.log(`Generated Ground Truth: ${groundTruthPath}`);
  console.log(`Valid rows: ${validRowCount}`);
  console.log(`Malformed rows: ${malformed.length}`);
  console.log(`Total data rows: ${validRowCount + malformed.length}`);
  console.log(`UTC Date Range (valid rows): ${firstDay} to ${lastDay} (${TOTAL_DAYS} days)`);
  console.log('\nDaily EffectiveCost Min / Max per Service (USD):');

  for (const [serviceName, dayMap] of dailyServiceTotalsMicros.entries()) {
    const totals = Array.from(dayMap.values());
    const minMicros = Math.min(...totals);
    const maxMicros = Math.max(...totals);
    console.log(
      `  - ${serviceName.padEnd(24, ' ')} min: $${formatMicrosAsUsd(minMicros)} | max: $${formatMicrosAsUsd(maxMicros)}`
    );
  }
}

generate();
