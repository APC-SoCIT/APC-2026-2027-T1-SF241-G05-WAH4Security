import { applyDecorators, SetMetadata } from '@nestjs/common';

/**
 * Who may call an endpoint: the actor column of CLAUDE.md section 5.
 *  - CentralAdministrator / FacilityAdministrator: a portal session whose user holds that live
 *    administrative scope (decision 7).
 *  - PortalUser: any administrator (Central or Facility scope) with a portal session. The portal
 *    is for administrators only (owner, 9 Dec 2026); other users sign in only through a WAH app.
 *  - ServiceUser: any live session, portal or app (sign-out only).
 *  - ParticipatingService: WAH4C / WAH4H / WAH4PCE calling with service credentials (HTTP Basic
 *    client id and secret). Only UC-AGA-07 and UC-IAL-03 accept them (CLAUDE.md section 7); a
 *    user session is refused there, and service credentials are refused everywhere else. The
 *    guard only reads the credentials; the handler verifies them (and audits a refusal).
 *    Never combine it with the user actors.
 */
export type Actor = 'CentralAdministrator' | 'FacilityAdministrator' | 'PortalUser' | 'ServiceUser' | 'ParticipatingService';

export const USE_CASE_KEY = 'wahrden:use-case';
export const PUBLIC_KEY = 'wahrden:public';

export interface UseCaseMeta {
  code: string;
  actors: readonly Actor[];
}

/**
 * Declares the use case an endpoint implements and the actors allowed to call it. Every
 * non-public endpoint must have one: the global AccessGuard denies endpoints without it.
 *
 *   @UseCase('UC-FMG-01', 'CentralAdministrator')
 *   @UseCase('UC-IAL-01', 'CentralAdministrator', 'FacilityAdministrator')  // decision 14
 */
export const UseCase = (code: string, ...actors: [Actor, ...Actor[]]) =>
  SetMetadata(USE_CASE_KEY, { code, actors } satisfies UseCaseMeta);

/** No session needed (sign-in). Records which use case it is, for audit. */
export const Public = (code: string) =>
  applyDecorators(SetMetadata(PUBLIC_KEY, true), SetMetadata(USE_CASE_KEY, { code, actors: [] } satisfies UseCaseMeta));
