import { GoTrueClient } from '@supabase/auth-js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeAuthError, setSessionNotice, takeSessionNotice } from '../src/utils/authClient';

test('describeAuthError traduz cada tipo de falha pelo que o usuário pode fazer', () => {
  assert.match(describeAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }), /Sem conexão/);
  assert.match(describeAuthError({ code: 'email_address_invalid', message: 'Email address is invalid', status: 400 }), /Confira o e-mail/);
  assert.match(describeAuthError({ code: 'unexpected_failure', message: 'Error sending magic link email', status: 500 }), /não conseguiu enviar o e-mail/);
  assert.match(describeAuthError({ status: 502, message: 'bad gateway' }), /servidor está indisponível/);
  // a biblioteca chama de "retryable fetch" tanto a falta de resposta (status 0) quanto o erro 5xx do servidor
  assert.match(describeAuthError({ name: 'AuthRetryableFetchError', status: 500, message: 'Error sending magic link email' }), /não conseguiu enviar/);
  assert.match(describeAuthError({ code: 'otp_expired', message: 'Token has expired or is invalid', status: 403 }), /incorreto ou expirado/);
  assert.match(describeAuthError({ status: 429, code: 'over_request_rate_limit' }), /Muitas tentativas/);
  assert.match(describeAuthError({}), /Não foi possível entrar/);
});

test('o aviso para a tela de login é entregue uma vez só', () => {
  assert.equal(takeSessionNotice(), null);
  setSessionNotice('Sua sessão terminou.');
  assert.equal(takeSessionNotice(), 'Sua sessão terminou.');
  assert.equal(takeSessionNotice(), null);
});

const UNAVAILABLE = 'O servidor está indisponível no momento. Tente de novo em um minuto.';
const MAIL_FAILED = 'O servidor não conseguiu enviar o e-mail agora. Tente de novo em instantes ou avise quem te convidou.';

/** The real auth library against a server that always answers this, so the error has the shape the app receives. */
function clientAnswering(status: number, body: string): GoTrueClient {
  return new GoTrueClient({
    url: 'http://login.test/auth/v1',
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    fetch: async () => new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
  });
}

test('LOGIN-1 AC1 (INV-AUTH-01): erro do servidor sem falha de envio diz que o servidor está indisponível', async () => {
  for (const status of [500, 502, 503, 504, 520, 530]) {
    assert.equal(describeAuthError({ name: 'AuthRetryableFetchError', status, message: `HTTP ${status}` }), UNAVAILABLE);
    assert.equal(describeAuthError({ status }), UNAVAILABLE);
  }
  const { error } = await clientAnswering(502, '<html>bad gateway</html>').signInWithOtp({ email: 'a@exemplo.com' });
  assert.ok(error);
  assert.equal(describeAuthError(error), UNAVAILABLE);
});

test('LOGIN-1 AC2 (INV-AUTH-01): falha no envio do e-mail mantém o aviso de envio', async () => {
  assert.equal(describeAuthError({ code: 'unexpected_failure', status: 500 }), MAIL_FAILED);
  assert.equal(describeAuthError({ status: 500, message: 'Error sending confirmation mail' }), MAIL_FAILED);
  const body = JSON.stringify({ code: 500, error_code: 'unexpected_failure', msg: 'Error sending magic link email' });
  const { error } = await clientAnswering(500, body).signInWithOtp({ email: 'a@exemplo.com' });
  assert.ok(error);
  assert.equal(describeAuthError(error), MAIL_FAILED);
});

test('LOGIN-1 AC3 (INV-AUTH-01): confirmar o código com o servidor fora do ar diz que ele está indisponível', async () => {
  for (const status of [500, 503]) {
    const { error } = await clientAnswering(status, '{"msg":"Database error"}').verifyOtp({ email: 'a@exemplo.com', token: '123456', type: 'email' });
    assert.ok(error);
    assert.equal(describeAuthError(error), UNAVAILABLE);
  }
});

test('LOGIN-1 AC4 (INV-AUTH-04): os demais avisos não mudam', () => {
  assert.equal(describeAuthError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 }), 'Sem conexão. Verifique a internet.');
  assert.equal(describeAuthError({ code: 'validation_failed', message: 'Unable to validate email address: invalid format', status: 400 }), 'Confira o e-mail digitado.');
  assert.equal(describeAuthError({ status: 429, message: 'email rate limit exceeded' }), 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
  assert.equal(describeAuthError({ code: 'otp_expired', message: 'Token has expired or is invalid', status: 403 }), 'Código incorreto ou expirado.');
  assert.equal(describeAuthError({ status: 400 }), 'Não foi possível entrar agora. Tente de novo.');
});
