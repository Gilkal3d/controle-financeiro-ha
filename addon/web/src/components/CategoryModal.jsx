import { useEffect, useState } from 'react';
import { Check, CircleAlert } from './icons';
import { useUi } from '../context/UiContext';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import { CategoryIcon, iconNames } from './icons';
import { Button, Field, Input, Modal, Segmented } from './ui';

const COLORS = ['#F59E0B', '#D97706', '#3B82F6', '#6366F1', '#10B981', '#059669', '#0D9488', '#EF4444', '#8B5CF6', '#EC4899', '#F97316', '#A855F7', '#64748B', '#DC2626', '#0891B2', '#DB2777', '#16A34A', '#0EA5E9', '#22C55E', '#14B8A6', '#94A3B8'];
const QUICK_ICONS = ['utensils', 'shopping-basket', 'home', 'building-2', 'bus', 'fuel', 'car', 'heart-pulse', 'graduation-cap', 'gamepad-2', 'shopping-bag', 'repeat', 'shield', 'receipt', 'briefcase', 'user', 'credit-card', 'circle-ellipsis', 'wallet', 'laptop', 'trending-up', 'rotate-ccw', 'plus-circle', 'piggy-bank', 'hand-coins', 'calendar-clock'];

export function CategoryModal({ open, onClose, category, defaultKind = 'expense', onSaved }) {
  const { toast } = useUi();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [allIcons, setAllIcons] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: category?.name || '',
      kind: category?.kind || defaultKind,
      color: category?.color || (defaultKind === 'income' ? '#16A34A' : '#64748B'),
      icon: category?.icon || 'circle-ellipsis'
    });
    setError('');
    setAllIcons(false);
  }, [open, category, defaultKind]);

  if (!form) return null;
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (form.name.trim().length < 2) return setError('Informe um nome.');
    setSaving(true);
    setError('');
    try {
      const payload = { name: form.name.trim(), kind: form.kind, color: form.color, icon: form.icon };
      if (category) await api.put(`/categories/${category.id}`, payload);
      else await api.post('/categories', payload);
      toast(category ? 'Categoria atualizada.' : 'Categoria criada.');
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const icons = allIcons ? iconNames : QUICK_ICONS;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={category ? 'Editar categoria' : 'Nova categoria'}
      size="md"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="category-form" loading={saving} icon={Check}>{category ? 'Salvar' : 'Criar'}</Button>
        </>
      )}
    >
      <form id="category-form" onSubmit={submit} className="form-stack">
        {!category && (
          <Segmented
            fullWidth
            value={form.kind}
            onChange={(value) => set('kind', value)}
            options={[{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Ganho' }]}
          />
        )}
        <Field label="Nome">
          <Input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="Ex.: Pets, Viagens, Assinaturas..." />
        </Field>
        <Field label="Cor">
          <div className="color-picker">
            {COLORS.map((color) => (
              <button key={color} type="button" className={cn('color-swatch', form.color === color && 'is-active')} style={{ background: color }} onClick={() => set('color', color)}>
                {form.color === color && <Check size={14} />}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Ícone">
          <div className="icon-picker">
            {icons.map((icon) => (
              <button key={icon} type="button" className={cn('icon-choice', form.icon === icon && 'is-active')} onClick={() => set('icon', icon)} title={icon}>
                <CategoryIcon name={icon} size={18} />
              </button>
            ))}
          </div>
          <button type="button" className="link-button" onClick={() => setAllIcons((v) => !v)}>
            {allIcons ? 'Mostrar menos ícones' : 'Ver todos os ícones'}
          </button>
        </Field>
        {error && <div className="form-error"><CircleAlert size={17} /> {error}</div>}
      </form>
    </Modal>
  );
}
