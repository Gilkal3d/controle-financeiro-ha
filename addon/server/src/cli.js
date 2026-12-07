'use strict';

/**
 * Utilitário de linha de comando do Fluxo · Controle Financeiro.
 *
 * Uso (no add-on):
 *   docker exec addon_controle_financeiro node /app/server/src/cli.js reset-password voce@email.com
 *
 * Uso (local, na pasta addon/server):
 *   DATA_DIR=../../data node src/cli.js reset-password voce@email.com [nova-senha]
 *
 * Sem senha informada, uma senha temporária é gerada e exibida na saída.
 * A operação revoga todas as sessões do usuário e exige a troca da senha
 * no próximo login (must_change_password).
 */

const { get, run } = require('./db');
const { hashPassword } = require('./auth');
const { generateTemporaryPassword } = require('./utils');

function usage() {
  console.error('Uso: node cli.js reset-password <email> [nova-senha]');
  process.exit(1);
}

const [, , command, emailArg, passwordArg] = process.argv;

if (command !== 'reset-password' || !emailArg) usage();

const email = String(emailArg).trim().toLowerCase();
const user = get('SELECT id, name, email FROM users WHERE email = ?', [email]);
if (!user) {
  console.error(`Usuário não encontrado: ${email}`);
  process.exit(1);
}

const temporaryPassword = passwordArg || generateTemporaryPassword();
run(
  `UPDATE users SET password_hash = ?, session_version = session_version + 1,
     must_change_password = 1, updated_at = ?
   WHERE id = ?`,
  [hashPassword(temporaryPassword), new Date().toISOString(), user.id]
);

console.log(`Senha redefinida para ${user.email} (${user.name}).`);
console.log(`Nova senha: ${temporaryPassword}`);
console.log('Sessões antigas foram revogadas e a troca será exigida no próximo login.');
process.exit(0);
