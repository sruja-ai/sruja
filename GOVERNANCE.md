# Governance

Sruja uses a single-maintainer model while its contributor base grows. Decisions are made in public on GitHub issues and pull requests whenever possible.

## Roles

| Role | Responsibilities | Current holders |
| --- | --- | --- |
| **Maintainer** | Sets product priorities, reviews and merges pull requests, cuts releases, manages repository settings, security advisories, and deployment configuration. | `@koladilip` (active) |
| **Organization admin** | Holds GitHub organization recovery access for `sruja-ai` (including 2FA enforcement and billing/settings continuity). | `@koladilip`, `@divnalam` |
| **Reviewer** | Reviews pull requests for correctness, tests, security, and clarity. Anyone in the community may review pull requests. | Open to contributors |
| **Contributor** | Opens issues, proposes fixes or features, improves docs, adds tests, and joins design discussions. | All community members |

`@divnalam` is an organization admin for access continuity but is not currently active in day-to-day development or code review.

## How decisions are made

1. **Routine changes** (bug fixes, tests, docs, small UI improvements) are proposed through issues and pull requests. The active maintainer evaluates changes against the product priorities, automated CI checks, and [contributing guidelines](CONTRIBUTING.md).
2. **Design and architecture choices** that affect file formats, system boundaries, access controls, or persistence are recorded in [docs/decisions.md](docs/decisions.md) and linked from the relevant issue or pull request.
3. **Security reports** are handled privately as described in [SECURITY.md](SECURITY.md).
4. **Community conduct** follows [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Becoming a reviewer or maintainer

Contributors who consistently ship well-tested pull requests, give constructive reviews, and understand Sruja's design rules may be invited by the maintainer to help triage issues, review pull requests, or share maintainer responsibilities.

## Releases

Releases are prepared automatically by Release Please from Conventional Commit titles on `main` and approved by the maintainer. See [docs/RELEASING.md](docs/RELEASING.md).
