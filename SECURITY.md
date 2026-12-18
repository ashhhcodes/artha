# Security Policy

## Supported Versions

| Version | Supported |
| ------- | --------- |
| v1.x    | Yes       |

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public GitHub issues.

Instead, report suspected vulnerabilities privately to the maintainers via email or your repository's private security advisory channel, including:

- A clear description of the vulnerability and potential impact.
- Minimal reproduction steps or proof-of-concept request/CSV payload.
- Affected endpoint, file path, or component.

You can expect an initial acknowledgment within 72 hours and status updates until remediation is complete.

## Security Design Practices

- All environment configuration, request bodies, query parameters, and route IDs are strictly validated using Zod schemas.
- Monetary values are normalized to integer micro-USD (`1 USD = 1_000_000` micros) to avoid floating-point drift.
- CSV ingestion enforces upload size/type caps, row-level quarantine with explicit reasons, and idempotent SHA-256 `contentHash` deduplication.
- CSV exports escape formula-injection prefixes (`=`, `+`, `-`, `@`, tab, carriage return).
- Structured logs redact sensitive headers and credentials.
