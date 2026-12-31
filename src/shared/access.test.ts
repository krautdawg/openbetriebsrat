import { expect, it } from 'vitest';
import { text } from '../web/lang/index.ts';
import { ACTION_LABEL } from './access.ts';

it('names every second-factor event as the settings page does', () => {
  for (const key of ['totp_enabled', 'totp_failed', 'totp_reset', 'passkey_registered', 'passkey_removed', 'login_recovery_code', 'step_up', 'step_up_recovery_code', 'step_up_failed', 'sessions_revoked'] as const) {
    expect(ACTION_LABEL[`auth.${key}`]).toBe(text('de', `settings.action.auth.${key}`));
  }
});
