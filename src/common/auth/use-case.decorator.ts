import { applyDecorators, SetMetadata } from '@nestjs/common';

/**
 * Who may call an endpoint: the actor column of CLAUDE.md section 5.
 *  - CentralAdministrator / FacilityAdministrator: a portal session whose user holds that live
 *    administrative scope (decision 7).
 *  - ServiceUser: any signed-in user (for example UC-ASS-01 change password).
 * Participating apps calling with service credentials (UC-AGA-07, UC-IAL-03) are added with
 * those use cases.
 */
export type Actor = 'CentralAdministrator' | 'FacilityAdministrator' | 'ServiceUser';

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
