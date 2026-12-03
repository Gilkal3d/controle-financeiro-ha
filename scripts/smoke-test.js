'use strict';

/**
 * Teste de ponta a ponta da API (multiusuário + despesa compartilhada).
 * Uso: BASE=http://localhost:3100 ALLOW_DEMO=1 node scripts/smoke-test.js
 */

const BASE = process.env.BASE || 'http://localhost:3100';

function makeClient() {
  const jar = new Map();
  return {
    async req(method, path, body, extraHeaders = {}) {
      const cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      const res = await fetch(BASE + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(cookie ? { Cookie: cookie } : {}),
          ...extraHeaders
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual'
      });
      for (const c of res.headers.getSetCookie?.() || []) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
      }
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
      if (!res.ok) {
        throw new Error(`${method} ${path} -> ${res.status}: ${JSON.stringify(data)}`);
      }
      return data;
    }
  };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHOU: ${msg}`);
  console.log(`  ok  ${msg}`);
}

(async () => {
  console.log(`Smoke test contra ${BASE}`);

  const health = await (await fetch(`${BASE}/api/health`)).json();
  assert(health.ok === true, 'health check responde');

  const spa = await fetch(`${BASE}/`);
  const html = await spa.text();
  assert(spa.ok && /assets\/index-[\w-]+\.js/.test(html), 'SPA de produção é servido pelo backend');

  // Usuário 1: conta de demonstração
  const u1 = makeClient();
  const demo = await u1.req('POST', '/api/auth/demo');
  assert(demo.user?.name === 'Demo', 'conta demo criada');
  const h1 = demo.households[0];
  assert(h1?.inviteCode, `espaço criado com código de convite (${h1.inviteCode})`);

  // Usuário 2: entra pelo código de convite
  const u2 = makeClient();
  const joined = await u2.req('POST', '/api/auth/register', {
    name: 'Grace Teste',
    email: 'grace@teste.local',
    password: 'senha12345',
    inviteCode: h1.inviteCode
  });
  assert(joined.joinedExisting === true, 'segundo usuário entrou pelo convite');
  const householdId = h1.id;
  const hh = { 'X-Household-Id': householdId };

  const space1 = await u1.req('GET', '/api/households/current', undefined, hh);
  const members = space1.members || space1.household?.members || [];
  assert(members.length === 2, `espaço com 2 membros (recebidos: ${members.length})`);

  // Despesa compartilhada paga pelo usuário 1
  const accounts = await u1.req('GET', '/api/accounts', undefined, hh);
  const account = accounts.accounts.find((a) => a.type !== 'credit_card') || accounts.accounts[0];
  assert(account, 'conta disponível para lançamento');

  const created = await u1.req('POST', '/api/transactions', {
    type: 'expense',
    description: 'Conta de luz dividida',
    amount: 120,
    date: '2026-12-05',
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id],
    status: 'paid'
  }, hh);
  assert(created.transactions?.length === 1, 'despesa compartilhada criada');

  // O usuário 2 enxerga a despesa compartilhada
  const list2 = await u2.req('GET', '/api/transactions?limit=200', undefined, hh);
  const sharedTx = (list2.transactions || []).find((t) => t.description === 'Conta de luz dividida');
  assert(sharedTx, 'usuário 2 vê a despesa compartilhada');

  // Acertos: usuário 1 pagou R$ 120 e divide 50/50 → usuário 2 deve R$ 60
  const settlements = await u1.req('GET', '/api/settlements', undefined, hh);
  const summary = settlements.summary || settlements;
  console.log('  acertos:', JSON.stringify(summary));

  const dash = await u1.req('GET', '/api/reports/dashboard?month=2026-12&scope=space', undefined, hh);
  const owed = dash.shared?.summary ?? dash.shared ?? {};
  console.log('  compartilhado:', JSON.stringify(owed));
  assert(
    Number(owed.owedToMe ?? 0) === 60 || Number(owed.net ?? 0) === 60,
    'usuário 1 tem R$ 60 a receber no acerto'
  );

  const dash2 = await u2.req('GET', '/api/reports/dashboard?month=2026-12&scope=me', undefined, hh);
  const owed2 = dash2.shared?.summary ?? dash2.shared ?? {};
  assert(
    Number(owed2.iOwe ?? 0) === 60 || Number(owed2.net ?? 0) === -60,
    'usuário 2 deve R$ 60 no acerto'
  );

  console.log('\nTodos os testes passaram.');
})().catch((err) => {
  console.error('\nERRO:', err.message);
  process.exit(1);
});
