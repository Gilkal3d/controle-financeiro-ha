'use strict';

/**
 * Teste de ponta a ponta da API (multiusuário + despesa compartilhada).
 * Uso: BASE=http://localhost:3100 ALLOW_DEMO=1 node scripts/smoke-test.js
 */

const BASE = process.env.BASE || 'http://localhost:3100';

function makeClient() {
  const jar = new Map();
  return {
    cookieHeader() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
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

  // ---------- Regressões das correções de segurança ----------

  // Requisição que NÃO lança erro (para testes que esperam 4xx)
  const rawReq = async (method, path, body, headers = {}) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, ok: res.ok, data, headers: res.headers };
  };

  // 1) Cabeçalhos de segurança (CSP anti-clickjacking fora do ingress)
  const rootRes = await fetch(`${BASE}/`);
  const csp = rootRes.headers.get('content-security-policy') || '';
  assert(csp.includes("frame-ancestors 'self'"), 'CSP presente com frame-ancestors \'self\' em acesso direto');
  assert(rootRes.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff');
  const ingressRes = await fetch(`${BASE}/`, { headers: { 'X-Ingress-Path': '/api/hassio_ingress/xyz' } });
  const cspIngress = ingressRes.headers.get('content-security-policy') || '';
  assert(cspIngress.includes('frame-ancestors *'), 'CSP libera o iframe quando a requisição vem do ingress do HA');
  assert(!ingressRes.headers.get('x-frame-options'), 'X-Frame-Options omitido no ingress (não quebraria o iframe)');

  // 2) Export JSON: usuário 2 não vê a despesa pessoal do usuário 1
  const personal = await u1.req('POST', '/api/transactions', {
    type: 'expense',
    description: 'Segredo do usuario 1',
    amount: 10,
    date: '2026-12-06',
    accountId: account.id,
    visibility: 'personal',
    participantIds: [demo.user.id],
    status: 'paid'
  }, hh);
  assert(personal.transactions?.length === 1, 'despesa pessoal criada pelo usuário 1');
  const export1 = await u1.req('GET', '/api/households/current/export', undefined, hh);
  assert(
    (export1.transactions || []).some((t) => t.description === 'Segredo do usuario 1'),
    'export do usuário 1 inclui a despesa pessoal dele'
  );
  const export2 = await u2.req('GET', '/api/households/current/export', undefined, hh);
  assert(
    !(export2.transactions || []).some((t) => t.description === 'Segredo do usuario 1'),
    'export do usuário 2 NÃO inclui a despesa pessoal do usuário 1'
  );

  // 3) Injeção de fórmula no CSV
  const evilTx = await u1.req('POST', '/api/transactions', {
    type: 'expense',
    description: '=SUM(A1:A2)+cmd|calc',
    amount: 5,
    date: '2026-12-07',
    accountId: account.id,
    visibility: 'personal',
    participantIds: [demo.user.id],
    status: 'paid'
  }, hh);
  assert(evilTx.transactions?.length === 1, 'despesa com descrição-hostil criada');
  const csvRes = await fetch(`${BASE}/api/reports/export.csv?month=2026-12`, {
    headers: { Cookie: u1.cookieHeader() }
  });
  const csvText = await csvRes.text();
  assert(csvRes.ok && csvText.includes("'=SUM"), 'célula de fórmula no CSV recebe apóstrofo');
  assert(!csvText.includes('"=SUM'), 'CSV não contém fórmula exposta entre aspas');

  // 4) Token do Home Assistant: somente no cabeçalho Authorization
  const tok = await u1.req('POST', '/api/ha/tokens', { name: 'Smoke Token' }, hh);
  assert(typeof tok.token === 'string' && tok.token.startsWith('cfn_'), 'token de API criado');
  const viaQuery = await rawReq('GET', `/api/public/ha/summary?month=2026-12&token=${tok.token}`);
  assert(viaQuery.status === 401, `token na query string é recusado (recebeu ${viaQuery.status})`);
  const viaHeader = await rawReq('GET', '/api/public/ha/summary?month=2026-12', undefined, {
    Authorization: `Bearer ${tok.token}`
  });
  assert(viaHeader.ok, 'token no cabeçalho Authorization é aceito');

  // 5) Validação de cor (injeção de CSS/URL)
  const badCat = await rawReq('POST', '/api/categories', {
    name: 'Categoria Hostil',
    kind: 'expense',
    color: 'red; background:url(http://evil)'
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(badCat.status === 400, `cor inválida rejeitada em categoria (recebeu ${badCat.status})`);
  const badProfile = await rawReq('PUT', '/api/auth/profile', {
    name: 'Demo',
    email: demo.user.email,
    avatarColor: 'url(javascript:alert(1))'
  }, { Cookie: u1.cookieHeader() });
  assert(badProfile.status === 400, `cor de perfil inválida rejeitada (recebeu ${badProfile.status})`);

  // 6) Conta compartilhada: titularidade e restauração
  const acc2 = await u1.req('POST', '/api/accounts', {
    name: 'Conta de Teste',
    type: 'checking',
    shared: true
  }, hh);
  const acc2Id = acc2.account?.id;
  assert(acc2Id, 'conta compartilhada criada');
  await u1.req('POST', '/api/transactions', {
    type: 'expense', description: 'Lancamento u1 na conta', amount: 1,
    date: '2026-12-08', accountId: acc2Id, visibility: 'personal',
    participantIds: [demo.user.id], status: 'paid'
  }, hh);
  await u2.req('POST', '/api/transactions', {
    type: 'expense', description: 'Lancamento u2 na conta', amount: 2,
    date: '2026-12-08', accountId: acc2Id, visibility: 'personal',
    participantIds: [joined.user.id], status: 'paid'
  }, hh);

  const steal = await rawReq('PUT', `/api/accounts/${acc2Id}`, {
    ownerUserId: joined.user.id
  }, { Cookie: u2.cookieHeader(), ...hh });
  assert(
    steal.status === 403 || steal.status === 400,
    `membro não pode privatizar conta compartilhada (recebeu ${steal.status})`
  );
  const ownerPriv = await rawReq('PUT', `/api/accounts/${acc2Id}`, {
    ownerUserId: demo.user.id
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(
    ownerPriv.status === 400,
    `conta com lançamentos de outro membro não é privatizada (recebeu ${ownerPriv.status})`
  );

  const del2 = await u1.req('DELETE', `/api/accounts/${acc2Id}`, undefined, hh);
  assert(del2.archived === true, 'conta com lançamentos é arquivada ao excluir');
  const restoreMember = await rawReq('POST', `/api/accounts/${acc2Id}/restore`, {}, {
    Cookie: u2.cookieHeader(), ...hh
  });
  assert(restoreMember.status === 403, `membro não pode restaurar conta (recebeu ${restoreMember.status})`);
  const restoreOwner = await u1.req('POST', `/api/accounts/${acc2Id}/restore`, {}, hh);
  assert(restoreOwner.ok, 'proprietário restaura a conta');

  // 7) Limite de tamanho de campos de texto
  const bigText = await rawReq('POST', '/api/transactions', {
    type: 'expense', description: 'x'.repeat(1500), amount: 1,
    date: '2026-12-09', accountId: acc2Id, visibility: 'personal',
    participantIds: [demo.user.id], status: 'paid'
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(bigText.status === 400, `texto acima de 1000 caracteres rejeitado (recebeu ${bigText.status})`);

  // 8) Rate limit de login imune a X-Forwarded-For forjado
  let limited = false;
  for (let i = 0; i < 14 && !limited; i++) {
    const r = await rawReq('POST', '/api/auth/login', {
      email: 'naoexiste@teste.local',
      password: 'senha-errada'
    }, { 'X-Forwarded-For': `203.0.113.${i}` });
    if (r.status === 429) limited = true;
  }
  assert(limited, 'rate limit de login resiste a X-Forwarded-For forjado');

  // 9) Troca de senha revoga as demais sessões
  const oldCookie = u1.cookieHeader();
  const pwd = await u1.req('POST', '/api/auth/password', {
    currentPassword: 'demo1234',
    newPassword: 'senhaNova123'
  });
  assert(pwd.ok === true, 'senha alterada com sucesso');
  const oldSession = await rawReq('GET', '/api/auth/me', undefined, { Cookie: oldCookie });
  assert(oldSession.status === 401, `sessão antiga revogada após troca de senha (recebeu ${oldSession.status})`);
  const newSession = await rawReq('GET', '/api/auth/me', undefined, { Cookie: u1.cookieHeader() });
  assert(newSession.ok, 'nova sessão emitida na troca de senha continua válida');

  console.log('\nTodos os testes passaram.');
})().catch((err) => {
  console.error('\nERRO:', err.message);
  process.exit(1);
});
