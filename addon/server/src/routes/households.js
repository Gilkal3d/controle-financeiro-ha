'use strict';

const express = require('express');
const { all, get, run, transaction } = require('../db');
const { uid, generateTemporaryPassword } = require('../utils');
const { asyncRoute, fail, generateInviteCode, getMembers, isMember } = require('../helpers');
const { hashPassword } = require('../auth');
const { seedDefaults, seedDemo } = require('../seed');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth);

router.get('/current', requireHousehold, (req, res) => {
  const household = get(
    `SELECT id, name, invite_code AS inviteCode, created_by AS createdBy, created_at AS createdAt
     FROM households WHERE id = ?`,
    [req.householdId]
  );
  res.json({
    household,
    role: req.membership.role,
    members: getMembers(req.householdId)
  });
});

router.post('/', asyncRoute(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (name.length < 2) fail(400, 'Informe um nome para o espaço financeiro.');
  const now = new Date().toISOString();
  const id = uid('hsh_');
  transaction(() => {
    run(
      'INSERT INTO households (id, name, invite_code, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, name, generateInviteCode(), req.user.id, now]
    );
    run(
      'INSERT INTO memberships (id, household_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)',
      [uid('mem_'), id, req.user.id, 'owner', now]
    );
    if (req.body?.seedDefaults !== false) seedDefaults(id, req.user.id);
  });
  res.status(201).json({ household: get('SELECT * FROM households WHERE id = ?', [id]) });
}));

router.put('/current', requireHousehold, asyncRoute(async (req, res) => {
  if (req.membership.role !== 'owner') fail(403, 'Apenas o administrador pode editar o espaço.');
  const name = String(req.body?.name || '').trim();
  if (name.length < 2) fail(400, 'Informe um nome válido.');
  run('UPDATE households SET name = ? WHERE id = ?', [name, req.householdId]);
  res.json({ ok: true, name });
}));

router.post('/current/regenerate-invite', requireHousehold, (req, res) => {
  if (req.membership.role !== 'owner') fail(403, 'Apenas o administrador pode gerar um novo convite.');
  const code = generateInviteCode();
  run('UPDATE households SET invite_code = ? WHERE id = ?', [code, req.householdId]);
  res.json({ inviteCode: code });
});

router.delete('/current/members/:userId', requireHousehold, (req, res) => {
  if (req.membership.role !== 'owner') fail(403, 'Apenas o administrador pode remover membros.');
  const target = req.params.userId;
  if (target === req.user.id) fail(400, 'Para sair do espaço, use a opção de sair da conta.');
  if (!isMember(req.householdId, target)) fail(404, 'Membro não encontrado.');
  if (get('SELECT 1 AS x FROM memberships WHERE household_id = ? AND user_id = ? AND role = ?', [req.householdId, target, 'owner'])) {
    fail(400, 'Não é possível remover o administrador do espaço.');
  }
  run('DELETE FROM memberships WHERE household_id = ? AND user_id = ?', [req.householdId, target]);
  res.json({ ok: true });
});

// O administrador gera uma senha temporária para um membro: as sessões do
// membro são revogadas e ele é obrigado a definir uma nova senha no login.
router.post('/current/members/:userId/reset-password', requireHousehold, asyncRoute(async (req, res) => {
  if (req.membership.role !== 'owner') {
    fail(403, 'Apenas o administrador pode redefinir senhas.');
  }
  const target = req.params.userId;
  if (target === req.user.id) {
    fail(400, 'Para a sua conta, use a recuperação de senha com códigos.');
  }
  if (!isMember(req.householdId, target)) fail(404, 'Membro não encontrado.');
  const temporaryPassword = generateTemporaryPassword();
  run(
    `UPDATE users SET password_hash = ?, session_version = session_version + 1,
       must_change_password = 1, updated_at = ?
     WHERE id = ?`,
    [hashPassword(temporaryPassword), new Date().toISOString(), target]
  );
  res.json({
    temporaryPassword,
    warning: 'Entregue esta senha ao membro. Ela será exibida apenas uma vez e ele deverá trocá-la no próximo login.'
  });
}));

router.post('/current/demo', requireHousehold, asyncRoute(async (req, res) => {
  if (req.membership.role !== 'owner') fail(403, 'Apenas o administrador pode carregar dados de demonstração.');
  const count = get('SELECT COUNT(*) AS total FROM transactions WHERE household_id = ?', [req.householdId]);
  if (count.total > 0 && req.body?.force !== true) {
    fail(409, 'Este espaço já possui lançamentos. Para adicionar os exemplos mesmo assim, confirme a operação.');
  }
  transaction(() => seedDemo(req.householdId, req.user.id));
  res.json({ ok: true });
}));

router.get('/current/export', requireHousehold, (req, res) => {
  // O export espelha a visão do usuário: apenas transações que ele pode ver
  // (compartilhadas consigo) e contas dele ou despersonalizadas.
  const visibleTx = `FROM transactions t
    WHERE t.household_id = ?
      AND EXISTS (SELECT 1 FROM transaction_shares s
                  WHERE s.transaction_id = t.id AND s.user_id = ?)`;
  const data = {
    exportedAt: new Date().toISOString(),
    household: get('SELECT * FROM households WHERE id = ?', [req.householdId]),
    members: getMembers(req.householdId),
    categories: all('SELECT * FROM categories WHERE household_id = ?', [req.householdId]),
    accounts: all(
      'SELECT * FROM accounts WHERE household_id = ? AND (owner_user_id IS NULL OR owner_user_id = ?)',
      [req.householdId, req.user.id]
    ),
    transactions: all(`SELECT t.* ${visibleTx} ORDER BY t.date DESC`, [req.householdId, req.user.id]),
    shares: all(
      `SELECT s.* FROM transaction_shares s
       JOIN transactions t ON t.id = s.transaction_id
       WHERE t.household_id = ?
         AND EXISTS (SELECT 1 FROM transaction_shares vs
                     WHERE vs.transaction_id = t.id AND vs.user_id = ?)`,
      [req.householdId, req.user.id]
    ),
    recurrences: all('SELECT * FROM recurrences WHERE household_id = ?', [req.householdId]),
    budgets: all('SELECT * FROM budgets WHERE household_id = ?', [req.householdId]),
    settlements: all('SELECT * FROM settlements WHERE household_id = ?', [req.householdId])
  };
  const name = data.household.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="financas-${name}-${new Date().toISOString().slice(0, 10)}.json"`);
  res.send(JSON.stringify(data, null, 2));
});

module.exports = router;
