'use strict';

/**
 * Teste de ponta a ponta da API (multiusuário + despesa compartilhada).
 * Uso: BASE=http://localhost:3100 ALLOW_DEMO=1 node scripts/smoke-test.js
 * Com DATA_DIR definido, também testa o CLI reset-password no mesmo banco.
 */

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const BASE = process.env.BASE || 'http://localhost:3100';

// Acertos e relatórios filtram por mês, então o teste precisa viver no mesmo
// mês das transações. Datas derivadas do mês corrente em hora local (igual ao
// todayISO do servidor) e limitadas ao dia de hoje, para não gerar data futura.
const agora = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const HOJE = `${agora.getFullYear()}-${pad2(agora.getMonth() + 1)}-${pad2(agora.getDate())}`;
const MES = HOJE.slice(0, 7);
const DIA_HOJE = Number(HOJE.slice(8, 10));
const diaDe = (dia) => `${MES}-${pad2(Math.min(dia, DIA_HOJE))}`;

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
    date: diaDe(5),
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
  const settlements = await u1.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  const summary = settlements.summary || settlements;
  console.log('  acertos:', JSON.stringify(summary));

  const dash = await u1.req('GET', `/api/reports/dashboard?month=${MES}&scope=space`, undefined, hh);
  const owed = dash.shared?.summary ?? dash.shared ?? {};
  console.log('  compartilhado:', JSON.stringify(owed));
  assert(
    Number(owed.owedToMe ?? 0) === 60 || Number(owed.net ?? 0) === 60,
    'usuário 1 tem R$ 60 a receber no acerto'
  );

  const dash2 = await u2.req('GET', `/api/reports/dashboard?month=${MES}&scope=me`, undefined, hh);
  const owed2 = dash2.shared?.summary ?? dash2.shared ?? {};
  assert(
    Number(owed2.iOwe ?? 0) === 60 || Number(owed2.net ?? 0) === -60,
    'usuário 2 deve R$ 60 no acerto'
  );

  // ---------- Acerto mês a mês ----------
  // Uma parcela que vence em outro mês não pode entrar no saldo do mês corrente.
  const [anoAtual, mesNum] = MES.split('-').map(Number);
  const mesAnterior = mesNum === 1 ? `${anoAtual - 1}-12` : `${anoAtual}-${pad2(mesNum - 1)}`;
  await u1.req('POST', '/api/transactions', {
    type: 'expense',
    description: 'Parcela do mes passado',
    amount: 40,
    date: `${mesAnterior}-15`,
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id],
    status: 'pending'
  }, hh);

  const soEsteMes = await u1.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  assert(
    Number(soEsteMes.summary?.owedToMe) === 60,
    `mês corrente não soma parcela de outro mês (recebeu ${soEsteMes.summary?.owedToMe})`
  );
  const mesPassado = await u1.req('GET', `/api/settlements?month=${mesAnterior}`, undefined, hh);
  assert(
    Number(mesPassado.summary?.owedToMe) === 20,
    `mês anterior mostra só a parcela de R$ 20,00 (recebeu ${mesPassado.summary?.owedToMe})`
  );

  // ---------- Escopo "espaço inteiro" sem divisão ----------
  // Mesmo pagando sozinho, o lançamento aparece para todo o espaço, mas não
  // gera dívida para ninguém.
  const onlyPayer = await u1.req('POST', '/api/transactions', {
    type: 'expense',
    description: 'Mercado da família',
    amount: 300,
    date: diaDe(6),
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id],
    shares: [{ userId: demo.user.id, amount: 300 }],
    status: 'paid'
  }, hh);
  const onlyPayerTx = (onlyPayer.transactions || [])[0];
  assert(onlyPayerTx?.visibility === 'shared', 'lançamento do espaço criado sem divisão');

  const list3 = await u2.req('GET', '/api/transactions?limit=200', undefined, hh);
  const spaceTx = (list3.transactions || []).find((t) => t.description === 'Mercado da família');
  assert(spaceTx, 'usuário 2 vê o lançamento do espaço inteiro');
  const shareOf2 = spaceTx?.shares?.find((s) => s.userId === joined.user.id);
  assert(shareOf2 && Number(shareOf2.amount) === 0, 'parte de quem não divide é R$ 0,00');
  const shareOf1 = spaceTx?.shares?.find((s) => s.userId === demo.user.id);
  assert(shareOf1 && Number(shareOf1.amount) === 300, 'quem paga assume o valor inteiro');

  const spaceList = await u1.req('GET', '/api/transactions?shared=1&limit=200', undefined, hh);
  assert(
    (spaceList.transactions || []).some((t) => t.description === 'Mercado da família'),
    'filtro "espaço inteiro" encontra o lançamento'
  );

  const dashAfter = await u1.req('GET', `/api/reports/dashboard?month=${MES}&scope=space`, undefined, hh);
  const owedAfter = dashAfter.shared?.summary ?? dashAfter.shared ?? {};
  assert(
    Number(owedAfter.owedToMe ?? 0) === 60 || Number(owedAfter.net ?? 0) === 60,
    'lançamento sem divisão não cria dívida nova no acerto'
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
    date: diaDe(6),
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
    date: diaDe(7),
    accountId: account.id,
    visibility: 'personal',
    participantIds: [demo.user.id],
    status: 'paid'
  }, hh);
  assert(evilTx.transactions?.length === 1, 'despesa com descrição-hostil criada');
  const csvRes = await fetch(`${BASE}/api/reports/export.csv?month=${MES}`, {
    headers: { Cookie: u1.cookieHeader() }
  });
  const csvText = await csvRes.text();
  assert(csvRes.ok && csvText.includes("'=SUM"), 'célula de fórmula no CSV recebe apóstrofo');
  assert(!csvText.includes('"=SUM'), 'CSV não contém fórmula exposta entre aspas');

  // 4) Token do Home Assistant: somente no cabeçalho Authorization
  const tok = await u1.req('POST', '/api/ha/tokens', { name: 'Smoke Token' }, hh);
  assert(typeof tok.token === 'string' && tok.token.startsWith('cfn_'), 'token de API criado');
  const viaQuery = await rawReq('GET', `/api/public/ha/summary?month=${MES}&token=${tok.token}`);
  assert(viaQuery.status === 401, `token na query string é recusado (recebeu ${viaQuery.status})`);
  const viaHeader = await rawReq('GET', `/api/public/ha/summary?month=${MES}`, undefined, {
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

  // 5b) Tema (paleta completa) da conta: validação e persistência
  const badTheme = await rawReq('PUT', '/api/auth/theme', { theme: 'invasao<script>' }, { Cookie: u1.cookieHeader() });
  assert(badTheme.status === 400, `tema inválido rejeitado (recebeu ${badTheme.status})`);
  const savedTheme = await u1.req('PUT', '/api/auth/theme', { theme: 'oceano' });
  assert(savedTheme.user?.theme === 'oceano', `tema salvo na conta (${savedTheme.user?.theme})`);
  const meTheme = await u1.req('GET', '/api/auth/me');
  assert(meTheme.user?.theme === 'oceano', 'tema volta no /auth/me (vale em outro aparelho)');
  const backTheme = await u1.req('PUT', '/api/auth/theme', { theme: 'padrao' });
  assert(backTheme.user?.theme === 'padrao', 'volta ao tema padrão');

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
    date: diaDe(8), accountId: acc2Id, visibility: 'personal',
    participantIds: [demo.user.id], status: 'paid'
  }, hh);
  await u2.req('POST', '/api/transactions', {
    type: 'expense', description: 'Lancamento u2 na conta', amount: 2,
    date: diaDe(8), accountId: acc2Id, visibility: 'personal',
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
    date: diaDe(9), accountId: acc2Id, visibility: 'personal',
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

  // ---------- Recuperação de senha (combo: códigos + admin + CLI) ----------

  // 10) Geração de códigos de recuperação
  const codesRes = await u1.req('POST', '/api/auth/recovery-codes', { currentPassword: 'senhaNova123' });
  assert(
    Array.isArray(codesRes.codes) && codesRes.codes.length === 8,
    `8 códigos de recuperação gerados (recebidos: ${codesRes.codes?.length})`
  );
  assert(
    codesRes.codes.every((c) => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c)),
    'códigos no formato XXXX-XXXX sem caracteres ambíguos (0/O, 1/I/L)'
  );
  const countRes = await u1.req('GET', '/api/auth/recovery-codes');
  assert(countRes.count === 8, `contagem de códigos disponíveis = 8 (recebido: ${countRes.count})`);
  const wrongPw = await rawReq('POST', '/api/auth/recovery-codes', { currentPassword: 'senha-errada' }, { Cookie: u1.cookieHeader() });
  assert(wrongPw.status === 400, `gerar códigos exige a senha atual (recebeu ${wrongPw.status})`);

  // 11) Recuperação pública com código de uso único
  const beforeRecover = u1.cookieHeader();
  const recovered = await u1.req('POST', '/api/auth/recover', {
    email: demo.user.email,
    code: codesRes.codes[0],
    newPassword: 'senhaRecupera1'
  });
  assert(recovered.user?.id === demo.user.id, 'código válido recupera a conta e autentica');
  const revoked = await rawReq('GET', '/api/auth/me', undefined, { Cookie: beforeRecover });
  assert(revoked.status === 401, `sessão antiga revogada após a recuperação (recebeu ${revoked.status})`);
  const reuse = await rawReq('POST', '/api/auth/recover', {
    email: demo.user.email,
    code: codesRes.codes[0],
    newPassword: 'senhaRecupera1'
  });
  assert(reuse.status === 400, `código já usado é recusado (recebeu ${reuse.status})`);
  const badCode = await rawReq('POST', '/api/auth/recover', {
    email: demo.user.email,
    code: 'AAAA-AAAA',
    newPassword: 'senhaRecupera1'
  });
  assert(badCode.status === 400, `código inválido é recusado (recebeu ${badCode.status})`);
  assert(
    badCode.data?.error === reuse.data?.error,
    'resposta genérica: não distingue código inválido de já usado'
  );
  const countAfter = await u1.req('GET', '/api/auth/recovery-codes');
  assert(countAfter.count === 7, `código consumido no uso (restam ${countAfter.count})`);
  const oldLogin = await rawReq('POST', '/api/auth/login', { email: demo.user.email, password: 'senhaNova123' });
  assert(oldLogin.status === 401, `senha antiga não funciona após a recuperação (recebeu ${oldLogin.status})`);
  const newLogin = await rawReq('POST', '/api/auth/login', { email: demo.user.email, password: 'senhaRecupera1' });
  assert(newLogin.ok, 'nova senha definida na recuperação permite login');

  // 12) Redefinição de senha pelo administrador do espaço
  const resetRes = await u1.req(
    'POST',
    `/api/households/current/members/${joined.user.id}/reset-password`,
    {},
    hh
  );
  assert(
    typeof resetRes.temporaryPassword === 'string' && resetRes.temporaryPassword.length >= 12,
    'administrador gera senha temporária para o membro'
  );
  const u2Old = await rawReq('GET', '/api/transactions?limit=5', undefined, { Cookie: u2.cookieHeader(), ...hh });
  assert(u2Old.status === 401, `sessões do membro revogadas pelo reset (recebeu ${u2Old.status})`);
  const tempLogin = await u2.req('POST', '/api/auth/login', {
    email: joined.user.email,
    password: resetRes.temporaryPassword
  });
  assert(tempLogin.user?.mustChangePassword === true, 'login com senha temporária sinaliza troca obrigatória');
  const gated = await rawReq('GET', '/api/transactions?limit=5', undefined, { Cookie: u2.cookieHeader(), ...hh });
  assert(
    gated.status === 409 && gated.data?.mustChangePassword === true,
    `rota normal bloqueada até trocar a senha (recebeu ${gated.status})`
  );
  const meAllowed = await rawReq('GET', '/api/auth/me', undefined, { Cookie: u2.cookieHeader() });
  assert(meAllowed.ok, '/auth/me continua acessível para permitir a troca');
  const change2 = await u2.req('POST', '/api/auth/password', {
    currentPassword: resetRes.temporaryPassword,
    newPassword: 'senhaMembru123'
  });
  assert(change2.ok === true, 'membro troca a senha temporária pela definitiva');
  const afterChange = await u2.req('GET', '/api/transactions?limit=5', undefined, hh);
  assert(Array.isArray(afterChange.transactions), 'após a troca, o membro acessa as rotas normalmente');
  const tempAgain = await rawReq('POST', '/api/auth/login', {
    email: joined.user.email,
    password: resetRes.temporaryPassword
  });
  assert(tempAgain.status === 401, `senha temporária não vale mais após a troca (recebeu ${tempAgain.status})`);

  // 13) CLI de reset (roda apenas com DATA_DIR apontando para o banco do servidor)
  if (process.env.DATA_DIR) {
    const cliOut = execFileSync(
      process.execPath,
      [path.join(__dirname, '..', 'addon', 'server', 'src', 'cli.js'), 'reset-password', joined.user.email],
      { env: process.env, encoding: 'utf8' }
    );
    assert(cliOut.includes('Nova senha:'), 'CLI reset-password imprime a senha temporária');
    const temp = (cliOut.match(/Nova senha:\s*(\S+)/) || [])[1];
    assert(temp && temp.length >= 8, 'senha temporária do CLI tem tamanho válido');
    const cliLogin = await u2.req('POST', '/api/auth/login', { email: joined.user.email, password: temp });
    assert(cliLogin.user?.mustChangePassword === true, 'login com senha do CLI exige troca');
    const cliChange = await u2.req('POST', '/api/auth/password', {
      currentPassword: temp,
      newPassword: 'senhaMembru123'
    });
    assert(cliChange.ok === true, 'membro define senha definitiva após reset do CLI');
  } else {
    console.log('  -- teste do CLI pulado (DATA_DIR não definido)');
  }

  // ---------- Recorrências com escopo (espaço inteiro / só para mim) ----------
  const acertosAntes = await u2.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  const antes = acertosAntes.summary || acertosAntes;

  const recSpace = await u1.req('POST', '/api/recurrences', {
    description: 'Fixa espaço sem divisão',
    amount: 120,
    type: 'expense',
    frequency: 'monthly',
    startDate: HOJE,
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id],
    shareValues: [{ userId: demo.user.id, amount: 120 }]
  }, hh);
  assert(recSpace.recurrence?.visibility === 'shared', 'recorrência do espaço criada com escopo compartilhado');

  const recEqual = await u1.req('POST', '/api/recurrences', {
    description: 'Fixa dividida igual',
    amount: 200,
    type: 'expense',
    frequency: 'monthly',
    startDate: HOJE,
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id],
    shareValues: [
      { userId: demo.user.id, amount: 100 },
      { userId: joined.user.id, amount: 100 }
    ]
  }, hh);
  assert(recEqual.recurrence?.shareValues?.length === 2, 'divisão igual gravada na recorrência');

  const recMine = await u1.req('POST', '/api/recurrences', {
    description: 'Fixa só minha',
    amount: 50,
    type: 'expense',
    frequency: 'monthly',
    startDate: HOJE,
    accountId: account.id,
    visibility: 'personal',
    participantIds: [demo.user.id],
    shareValues: null
  }, hh);
  assert(recMine.recurrence?.visibility === 'personal', 'recorrência pessoal criada');

  // Contrato antigo (sem shareValues): mantém a divisão igual entre os participantes.
  const recLegacy = await u1.req('POST', '/api/recurrences', {
    description: 'Fixa legada igual',
    amount: 90,
    type: 'expense',
    frequency: 'monthly',
    startDate: HOJE,
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id]
  }, hh);
  assert(
    recLegacy.recurrence?.visibility === 'shared' && recLegacy.recurrence?.shareValues == null,
    'recorrência sem divisão explícita fica gravada sem shareValues (legado)'
  );

  const badSplit = await rawReq('POST', '/api/recurrences', {
    description: 'Fixa divisão errada',
    amount: 100,
    type: 'expense',
    frequency: 'monthly',
    startDate: HOJE,
    accountId: account.id,
    visibility: 'shared',
    participantIds: [demo.user.id, joined.user.id],
    shareValues: [{ userId: demo.user.id, amount: 90 }]
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(badSplit.status === 400, `soma da divisão divergente é rejeitada (recebeu ${badSplit.status})`);

  const proc = await u1.req('POST', '/api/recurrences/process', {}, hh);
  assert(proc.created === 4, `processamento gera as 4 recorrências vencidas (gerou ${proc.created})`);

  const listRec = await u2.req('GET', '/api/transactions?limit=200', undefined, hh);
  const txs = listRec.transactions || [];
  const genSpace = txs.find((t) => t.description === 'Fixa espaço sem divisão');
  assert(genSpace, 'membro vê o lançamento gerado da recorrência do espaço');
  assert(
    Number(genSpace?.shares?.find((s) => s.userId === joined.user.id)?.amount) === 0,
    'parte do membro na recorrência sem divisão é R$ 0,00'
  );
  assert(
    Number(genSpace?.shares?.find((s) => s.userId === demo.user.id)?.amount) === 120,
    'quem paga assume o valor integral na recorrência'
  );

  const genEqual = txs.find((t) => t.description === 'Fixa dividida igual');
  assert(
    Number(genEqual?.shares?.find((s) => s.userId === joined.user.id)?.amount) === 100
      && Number(genEqual?.shares?.find((s) => s.userId === demo.user.id)?.amount) === 100,
    'recorrência dividida igual gera partes de R$ 100,00 para cada um'
  );

  assert(
    !txs.some((t) => t.description === 'Fixa só minha'),
    'membro não vê a recorrência pessoal do outro usuário'
  );

  const genLegacy = txs.find((t) => t.description === 'Fixa legada igual');
  assert(
    Number(genLegacy?.shares?.find((s) => s.userId === joined.user.id)?.amount) === 45
      && Number(genLegacy?.shares?.find((s) => s.userId === demo.user.id)?.amount) === 45,
    'recorrência legada sem shareValues divide igual entre os participantes'
  );

  const espacoFiltro = await u1.req('GET', '/api/transactions?shared=1&limit=200', undefined, hh);
  assert(
    (espacoFiltro.transactions || []).some((t) => t.description === 'Fixa espaço sem divisão'),
    'filtro "espaço inteiro" encontra o lançamento gerado'
  );

  const acertosDepois = await u2.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  const depois = acertosDepois.summary || acertosDepois;
  assert(
    Number(depois.iOwe ?? 0) === Number(antes.iOwe ?? 0) + 145,
    `sem divisão não cria dívida; igual cria +100 e a legada +45 (antes ${antes.iOwe}, depois ${depois.iOwe})`
  );

  // ---------- Pagamento de despesas fixas (escolhe a conta e abate o saldo) ----------
  const r2 = (n) => Math.round(n * 100) / 100;
  const saldoDe = async (id) => r2(Number(
    (await u1.req('GET', '/api/accounts', undefined, hh)).accounts.find((a) => a.id === id).balance
  ));

  const sumFix = await u1.req('GET', `/api/recurrences/summary?month=${MES}`, undefined, hh);
  const pendFix = (sumFix.fixed || []).filter((f) => f.type === 'expense' && f.status === 'pending');
  assert(
    sumFix.pendingFixedCount === 4 && Number(sumFix.pendingFixed) === 460,
    `resumo lista 4 fixas pendentes somando R$ 460,00 (recebido ${sumFix.pendingFixedCount} / ${sumFix.pendingFixed})`
  );

  const contaFix = account.id;
  const saldo0 = await saldoDe(contaFix);

  // a) Paga uma fixa específica escolhendo a conta (transactionIds).
  const alvoUm = pendFix.find((f) => f.description === 'Fixa só minha');
  assert(alvoUm, 'fixa pendente encontrada para o pagamento individual');
  const payUm = await u1.req('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, transactionIds: [alvoUm.id]
  }, hh);
  assert(
    payUm.paidCount === 1 && Number(payUm.paidAmount) === 50,
    `pagamento lista quita 1 fixa de R$ 50,00 (recebido ${payUm.paidCount} / ${payUm.paidAmount})`
  );
  const saldo1 = await saldoDe(contaFix);
  assert(r2(saldo1 - saldo0) === -50, `saldo abatido pelo pagamento individual (${saldo0} -> ${saldo1})`);

  // b) Paga pela recorrência com lançamento em aberto (não gera parcela nova).
  const recEqualRow = (await u1.req('GET', '/api/recurrences', undefined, hh)).recurrences
    .find((r) => r.description === 'Fixa dividida igual');
  const nextAntes = recEqualRow.nextDate;
  const payRec = await u1.req('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, recurrenceId: recEqualRow.id
  }, hh);
  assert(
    payRec.paidCount === 1 && Number(payRec.paidAmount) === 200,
    `pagamento pela recorrência quita a parcela em aberto (recebido ${payRec.paidCount} / ${payRec.paidAmount})`
  );
  const recDepois = (await u1.req('GET', '/api/recurrences', undefined, hh)).recurrences
    .find((r) => r.id === recEqualRow.id);
  assert(recDepois.nextDate === nextAntes, `parcela em aberto paga sem adiantar o próximo vencimento (${nextAntes})`);
  const saldo2 = await saldoDe(contaFix);
  assert(r2(saldo2 - saldo1) === -200, `saldo abatido pelo pagamento da recorrência (${saldo1} -> ${saldo2})`);

  // c) Paga todas as fixas pendentes do mês de uma vez.
  const payMes = await u1.req('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, month: MES
  }, hh);
  assert(
    payMes.paidCount === 2 && Number(payMes.paidAmount) === 210,
    `pagamento do mês quita as 2 fixas restantes (recebido ${payMes.paidCount} / ${payMes.paidAmount})`
  );
  const saldo3 = await saldoDe(contaFix);
  assert(r2(saldo3 - saldo2) === -210, `saldo abatido pelo pagamento do mês (${saldo2} -> ${saldo3})`);

  const sumDepois = await u1.req('GET', `/api/recurrences/summary?month=${MES}`, undefined, hh);
  assert(
    sumDepois.pendingFixedCount === 0 && Number(sumDepois.pendingFixed) === 0,
    `nenhuma fixa pendente após o pagamento do mês (recebido ${sumDepois.pendingFixedCount} / ${sumDepois.pendingFixed})`
  );

  // d) Mês sem pendências é recusado.
  const payVazio = await rawReq('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, month: MES
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(payVazio.status === 400, `mês sem fixas pendentes é recusado (recebido ${payVazio.status})`);

  // e) Cartão de crédito não pode ser conta de pagamento.
  const cartaoFix = (await u1.req('GET', '/api/accounts', undefined, hh)).accounts
    .find((a) => a.type === 'credit_card');
  if (cartaoFix) {
    const payCard = await rawReq('POST', '/api/recurrences/pay', {
      accountId: cartaoFix.id, date: HOJE, month: MES
    }, { Cookie: u1.cookieHeader(), ...hh });
    assert(payCard.status === 400, `cartão de crédito recusado como conta de pagamento (recebido ${payCard.status})`);
  }

  // f) Adiantar: abrir o mês seguinte, ver a parcela prevista e quitar por lá.
  const proxMes = (() => {
    const [y, m] = MES.split('-').map(Number);
    const d = new Date(y, m, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  })();
  const sumProx = await u1.req('GET', `/api/recurrences/summary?month=${proxMes}`, undefined, hh);
  const previstas = (sumProx.fixed || []).filter((f) => f.planned);
  assert(
    previstas.length === 4,
    `mês seguinte mostra as 4 parcelas previstas sem gerar lançamento (recebido ${previstas.length})`
  );
  const prevista = previstas.find((f) => f.description === 'Fixa dividida igual');
  assert(Boolean(prevista), 'parcela prevista da recorrência encontrada no mês de referência');

  const saldo4 = await saldoDe(contaFix);
  const payAdianta = await u1.req('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, recurrenceId: recEqualRow.id, occurrenceDate: prevista.date
  }, hh);
  assert(
    payAdianta.paidCount === 1 && Number(payAdianta.paidAmount) === 200,
    `parcela do mês futuro quitada ao abrir o mês dela (recebido ${payAdianta.paidCount} / ${payAdianta.paidAmount})`
  );

  const recAdiantada = (await u1.req('GET', '/api/recurrences', undefined, hh)).recurrences
    .find((r) => r.id === recEqualRow.id);
  assert(
    recAdiantada.nextDate === nextAntes,
    `adiantar não pula vencimento nenhum (next_date segue ${recAdiantada.nextDate})`
  );

  const sumProxDepois = await u1.req('GET', `/api/recurrences/summary?month=${proxMes}`, undefined, hh);
  const quitada = (sumProxDepois.fixed || []).find((f) => f.description === 'Fixa dividida igual');
  assert(
    Boolean(quitada) && !quitada.planned && quitada.status === 'paid',
    `parcela deixou de ser prevista e ficou marcada como paga (status ${quitada?.status})`
  );
  const saldo5 = await saldoDe(contaFix);
  assert(r2(saldo5 - saldo4) === -200, `saldo abatido pela parcela adiantada (${saldo4} -> ${saldo5})`);

  // f2) Sem parcela em aberto, pagar pela recorrência não gera mais a próxima.
  const paySemAlvo = await rawReq('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, recurrenceId: recEqualRow.id
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(
    paySemAlvo.status === 400,
    `pagar sem parcela em aberto não gera parcela nova (recebido ${paySemAlvo.status})`
  );
  const recSemAlvo = (await u1.req('GET', '/api/recurrences', undefined, hh)).recurrences
    .find((r) => r.id === recEqualRow.id);
  assert(
    recSemAlvo.nextDate === nextAntes,
    `recorrência intacta após tentativa sem parcela em aberto (${recSemAlvo.nextDate})`
  );

  // g) Pagar de novo a mesma fixa já quitada é recusado.
  const payRepetido = await rawReq('POST', '/api/recurrences/pay', {
    accountId: contaFix, date: HOJE, transactionIds: [alvoUm.id]
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(payRepetido.status === 400, `fixa já paga não é paga duas vezes (recebido ${payRepetido.status})`);

  // ---------- Transferência entre membros do espaço ----------
  const targets0 = await u1.req('GET', '/api/accounts/transfer-targets', undefined, hh);
  assert(
    Array.isArray(targets0.members) && targets0.members.length === 2,
    `destino de transferência lista os ${targets0.members?.length} membros`
  );
  assert(
    !JSON.stringify(targets0).includes('balance'),
    'destino de transferência não expõe saldos dos outros membros'
  );

  // O membro cria a própria conta bancária.
  const accGraceRes = await u2.req('POST', '/api/accounts', { name: 'Conta da Grace', type: 'checking' }, hh);
  const accGrace = accGraceRes.account;
  assert(accGrace?.id, 'membro cria a própria conta');

  const targets1 = await u1.req('GET', '/api/accounts/transfer-targets', undefined, hh);
  const alvoGrace = targets1.members.find((m) => m.id === joined.user.id);
  assert(
    alvoGrace?.accounts.some((a) => a.id === accGrace.id) === true,
    'conta do membro aparece como destino de transferência'
  );

  const saldoOrigemAntes = await saldoDe(account.id);
  const saldoGraceAntes = r2(Number(
    (await u2.req('GET', '/api/accounts', undefined, hh)).accounts.find((a) => a.id === accGrace.id).balance
  ));

  // Antes era bloqueado com 403; agora a transferência para outro membro passa.
  const xfer = await u1.req('POST', '/api/transactions', {
    type: 'transfer',
    description: 'Empréstimo para Grace',
    amount: 150,
    date: diaDe(7),
    accountId: account.id,
    transferAccountId: accGrace.id,
    status: 'paid'
  }, hh);
  assert(xfer.transactions?.length === 1, 'transferência para conta de outro membro criada');

  const listaGrace = await u2.req('GET', '/api/transactions?limit=200', undefined, hh);
  assert(
    (listaGrace.transactions || []).some((t) => t.description === 'Empréstimo para Grace'),
    'quem recebe a transferência vê o lançamento na própria lista'
  );

  const saldoGraceDepois = r2(Number(
    (await u2.req('GET', '/api/accounts', undefined, hh)).accounts.find((a) => a.id === accGrace.id).balance
  ));
  const saldoOrigemDepois = await saldoDe(account.id);
  assert(
    r2(saldoGraceDepois - saldoGraceAntes) === 150,
    `conta do destinatário creditada em R$ 150 (recebeu ${saldoGraceAntes} -> ${saldoGraceDepois})`
  );
  assert(
    r2(saldoOrigemDepois - saldoOrigemAntes) === -150,
    `conta de origem debitada em R$ 150 (recebeu ${saldoOrigemAntes} -> ${saldoOrigemDepois})`
  );

  // A origem continua restrita às contas do próprio usuário.
  const stealXfer = await rawReq('POST', '/api/transactions', {
    type: 'transfer', description: 'Tentativa de origem alheia', amount: 10, date: diaDe(7),
    accountId: accGrace.id, transferAccountId: account.id, status: 'paid'
  }, { Cookie: u1.cookieHeader(), ...hh });
  assert(stealXfer.status === 403, `origem de outro membro continua bloqueada (recebeu ${stealXfer.status})`);

  // ---------- Acerto que move o dinheiro de verdade ----------
  const acertosMembro = await u2.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  const pendencia = (acertosMembro.balances || []).find(
    (b) => b.fromUserId === joined.user.id && b.toUserId === demo.user.id
  );
  assert(
    pendencia && Number(pendencia.amount) > 0,
    `acerto mostra quanto o membro deve (recebeu ${pendencia?.amount})`
  );
  const valorAcerto = r2(Number(pendencia.amount));

  const gAntesAcerto = saldoGraceDepois;
  const oAntesAcerto = await saldoDe(account.id);

  const acerto = await u2.req('POST', '/api/settlements', {
    toUserId: demo.user.id,
    amount: valorAcerto,
    date: diaDe(8),
    notes: 'Pix do acerto',
    fromAccountId: accGrace.id,
    toAccountId: account.id
  }, hh);
  assert(acerto.transactionId, 'acerto criou o lançamento de transferência');

  const gDepoisAcerto = r2(Number(
    (await u2.req('GET', '/api/accounts', undefined, hh)).accounts.find((a) => a.id === accGrace.id).balance
  ));
  const oDepoisAcerto = await saldoDe(account.id);
  assert(
    r2(gDepoisAcerto - gAntesAcerto) === -valorAcerto,
    `valor saiu da conta de quem pagou (${gAntesAcerto} -> ${gDepoisAcerto})`
  );
  assert(
    r2(oDepoisAcerto - oAntesAcerto) === valorAcerto,
    `valor caiu na conta de quem recebeu (${oAntesAcerto} -> ${oDepoisAcerto})`
  );

  const listaU1 = await u1.req('GET', '/api/transactions?limit=200', undefined, hh);
  const txAcerto = (listaU1.transactions || []).find((t) => t.id === acerto.transactionId);
  assert(txAcerto, 'quem recebeu o acerto vê a transferência no histórico');

  const histAcerto = await u1.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  const entryAcerto = (histAcerto.history || []).find((h) => h.id === acerto.id);
  assert(
    entryAcerto?.fromAccountName && entryAcerto?.toAccountName,
    `histórico do acerto mostra as contas (${entryAcerto?.fromAccountName} -> ${entryAcerto?.toAccountName})`
  );
  assert(
    !(histAcerto.balances || []).some(
      (b) => b.fromUserId === joined.user.id && b.toUserId === demo.user.id
    ),
    'acerto com transferência zera a pendência entre os dois'
  );

  // Validações do acerto com contas.
  const soOrigem = await rawReq('POST', '/api/settlements', {
    toUserId: demo.user.id, amount: 10, date: HOJE, fromAccountId: accGrace.id
  }, { Cookie: u2.cookieHeader(), ...hh });
  assert(soOrigem.status === 400, `conta só de origem é recusada (recebeu ${soOrigem.status})`);

  const contaErrada = await rawReq('POST', '/api/settlements', {
    toUserId: demo.user.id, amount: 10, date: HOJE,
    fromAccountId: accGrace.id, toAccountId: accGrace.id
  }, { Cookie: u2.cookieHeader(), ...hh });
  assert(
    contaErrada.status === 400,
    `conta de destino que não pertence ao recebedor é recusada (recebeu ${contaErrada.status})`
  );

  const cartaoAcerto = (await u1.req('GET', '/api/accounts', undefined, hh)).accounts
    .find((a) => a.type === 'credit_card');
  if (cartaoAcerto) {
    const comCartao = await rawReq('POST', '/api/settlements', {
      toUserId: demo.user.id, amount: 10, date: HOJE,
      fromAccountId: cartaoAcerto.id, toAccountId: accGrace.id
    }, { Cookie: u1.cookieHeader(), ...hh });
    assert(comCartao.status === 400, `cartão de crédito recusado no acerto (recebeu ${comCartao.status})`);
  }

  // Remover o acerto estorna a transferência junto.
  await u2.req('DELETE', `/api/settlements/${acerto.id}`, undefined, hh);
  const gAposRemover = r2(Number(
    (await u2.req('GET', '/api/accounts', undefined, hh)).accounts.find((a) => a.id === accGrace.id).balance
  ));
  const oAposRemover = await saldoDe(account.id);
  assert(
    r2(gAposRemover - gDepoisAcerto) === valorAcerto,
    `remover o acerto devolve o valor na conta de quem pagou (${gDepoisAcerto} -> ${gAposRemover})`
  );
  assert(
    r2(oAposRemover - oDepoisAcerto) === -valorAcerto,
    `remover o acerto estorna na conta de quem recebeu (${oDepoisAcerto} -> ${oAposRemover})`
  );
  const histRemovido = await u1.req('GET', `/api/settlements?month=${MES}`, undefined, hh);
  assert(
    !(histRemovido.history || []).some((h) => h.id === acerto.id),
    'acerto removido do histórico'
  );

  console.log('\nTodos os testes passaram.');
})().catch((err) => {
  console.error('\nERRO:', err.message);
  process.exit(1);
});
