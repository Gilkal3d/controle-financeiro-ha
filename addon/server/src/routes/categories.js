'use strict';

const express = require('express');
const { all, get, run } = require('../db');
const { uid, isHexColor } = require('../utils');
const { asyncRoute, fail } = require('../helpers');

const router = express.Router();
const { requireAuth, requireHousehold } = require('../auth');

router.use(requireAuth, requireHousehold);

router.get('/', (req, res) => {
  const where = ['household_id = ?'];
  const params = [req.householdId];
  if (req.query.kind === 'expense' || req.query.kind === 'income') {
    where.push('kind = ?');
    params.push(req.query.kind);
  }
  if (req.query.includeArchived !== '1') where.push('archived = 0');
  const categories = all(
    `SELECT id, household_id AS householdId, parent_id AS parentId, name, kind, color, icon,
            archived, sort_order AS sortOrder, created_at AS createdAt
     FROM categories WHERE ${where.join(' AND ')}
     ORDER BY kind DESC, sort_order, name COLLATE NOCASE`,
    params
  );
  res.json({ categories });
});

router.post('/', asyncRoute(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const kind = req.body?.kind === 'income' ? 'income' : 'expense';
  if (name.length < 2) fail(400, 'Informe um nome para a categoria.');
  const color = req.body?.color || (kind === 'income' ? '#16A34A' : '#64748B');
  if (!isHexColor(color)) fail(400, 'Cor inválida.');
  if (get('SELECT 1 AS x FROM categories WHERE household_id = ? AND name = ? AND kind = ?', [req.householdId, name, kind])) {
    fail(409, 'Já existe uma categoria com este nome.');
  }
  const id = uid('cat_');
  const maxOrder = get('SELECT COALESCE(MAX(sort_order), 0) AS v FROM categories WHERE household_id = ?', [req.householdId]).v;
  run(
    `INSERT INTO categories (id, household_id, parent_id, name, kind, color, icon, archived, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    [
      id, req.householdId, req.body?.parentId || null, name, kind,
      color,
      req.body?.icon || 'circle-ellipsis', maxOrder + 1, new Date().toISOString()
    ]
  );
  res.status(201).json({ category: get('SELECT * FROM categories WHERE id = ?', [id]) });
}));

router.put('/:id', asyncRoute(async (req, res) => {
  const category = get(
    'SELECT * FROM categories WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!category) fail(404, 'Categoria não encontrada.');
  const name = String(req.body?.name ?? category.name).trim();
  if (name.length < 2) fail(400, 'Informe um nome válido.');
  const duplicate = get(
    'SELECT 1 AS x FROM categories WHERE household_id = ? AND name = ? AND kind = ? AND id != ?',
    [req.householdId, name, category.kind, category.id]
  );
  if (duplicate) fail(409, 'Já existe uma categoria com este nome.');
  const color = req.body?.color || category.color;
  if (!isHexColor(color)) fail(400, 'Cor inválida.');
  run(
    'UPDATE categories SET name = ?, color = ?, icon = ?, parent_id = ? WHERE id = ?',
    [name, color, req.body?.icon || category.icon, req.body?.parentId ?? category.parent_id, category.id]
  );
  res.json({ category: get('SELECT * FROM categories WHERE id = ?', [category.id]) });
}));

router.delete('/:id', asyncRoute(async (req, res) => {
  const category = get(
    'SELECT * FROM categories WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!category) fail(404, 'Categoria não encontrada.');
  const used = get(
    `SELECT (SELECT COUNT(*) FROM transactions WHERE category_id = ?) AS tx,
            (SELECT COUNT(*) FROM recurrences WHERE category_id = ?) AS rec,
            (SELECT COUNT(*) FROM budgets WHERE category_id = ?) AS bud`,
    [category.id, category.id, category.id]
  );
  if (used.tx > 0 || used.rec > 0 || used.bud > 0) {
    run('UPDATE categories SET archived = 1 WHERE id = ?', [category.id]);
    return res.json({ archived: true });
  }
  run('DELETE FROM categories WHERE id = ?', [category.id]);
  res.json({ deleted: true });
}));

router.post('/:id/restore', asyncRoute(async (req, res) => {
  const category = get(
    'SELECT * FROM categories WHERE id = ? AND household_id = ?',
    [req.params.id, req.householdId]
  );
  if (!category) fail(404, 'Categoria não encontrada.');
  run('UPDATE categories SET archived = 0 WHERE id = ?', [category.id]);
  res.json({ ok: true });
}));

module.exports = router;
