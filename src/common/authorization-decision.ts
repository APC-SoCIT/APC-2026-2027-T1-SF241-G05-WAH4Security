/**
 * The decision returned by UC-AGA-07 (C1). Defined once and used everywhere (API, audit, tests) so
 * it can be renamed in one place. `Authorized` was chosen over the SRS's `Allowed` (decided
 * 2026-12-04, following the revised RTA diagram).
 */
export enum AuthorizationDecision {
  Authorized = 'Authorized',
  Denied = 'Denied',
}
