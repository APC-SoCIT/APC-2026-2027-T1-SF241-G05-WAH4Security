/**
 * Domain errors raised by use-case services. They carry no HTTP meaning; the API layer (owned by
 * another developer) maps `kind` to a status code. `code` is a fixed, non-secret reason that is
 * also written to the audit record.
 */
export type UseCaseErrorKind =
  | 'Unauthenticated' // no live session / caller not identifiable
  | 'Forbidden' // wrong actor, wrong facility, outside the allowlist, own access, ...
  | 'NotFound'
  | 'Conflict' // state changed: request no longer Pending, already fulfilled, duplicate, ...
  | 'Invalid'; // input fails validation

export class UseCaseError extends Error {
  constructor(
    readonly kind: UseCaseErrorKind,
    readonly code: string,
    message?: string,
    /** Field names only (never values) for Invalid errors. */
    readonly fields?: string[],
  ) {
    super(message ?? code);
    this.name = 'UseCaseError';
  }
}

export const forbidden = (code: string, message?: string) => new UseCaseError('Forbidden', code, message);
export const notFound = (code: string, message?: string) => new UseCaseError('NotFound', code, message);
export const conflict = (code: string, message?: string) => new UseCaseError('Conflict', code, message);
export const invalid = (code: string, fields?: string[], message?: string) => new UseCaseError('Invalid', code, message, fields);
