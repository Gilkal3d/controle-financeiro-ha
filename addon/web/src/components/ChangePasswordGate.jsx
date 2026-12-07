import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { Button, Field, Input, Logo } from './ui';
import { Eye, EyeOff, LogOut, ShieldCheck } from './icons';

/**
 * Tela exibida quando o usuário está autenticado mas obrigado a trocar a
 * senha (senha temporária definida pelo administrador ou pelo CLI).
 * Bloqueia todo o app até que /auth/password seja concluído.
 */
export function ChangePasswordGate() {
  const { logout, refreshSession } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (form.newPassword.length < 8) {
      setError('A nova senha precisa ter pelo menos 8 caracteres.');
      return;
    }
    if (form.newPassword !== form.confirm) {
      setError('As senhas não conferem.');
      return;
    }
    setLoading(true);
    try {
      await api.post('/auth/password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword
      });
      await refreshSession();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-form-side" style={{ gridColumn: '1 / -1' }}>
        <div className="auth-form-card">
          <div className="auth-mobile-brand">
            <Logo size={36} />
          </div>

          <span className="auth-eyebrow"><ShieldCheck size={15} /> Acesso temporário</span>

          <div className="auth-heading">
            <h2>Defina uma nova senha</h2>
            <p>
              Sua senha foi redefinida por um administrador ou pela recuperação de senha.
              Crie uma nova para continuar usando o Fluxo.
            </p>
          </div>

          <form className="form-stack" onSubmit={submit}>
            <Field label="Senha temporária" hint="A senha que você acabou de receber.">
              <div className="password-field">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={form.currentPassword}
                  onChange={(event) => set('currentPassword', event.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </Field>

            <Field label="Nova senha" hint="Use pelo menos 8 caracteres.">
              <Input
                type={showPassword ? 'text' : 'password'}
                value={form.newPassword}
                onChange={(event) => set('newPassword', event.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
              />
            </Field>

            <Field label="Confirmar nova senha">
              <Input
                type={showPassword ? 'text' : 'password'}
                value={form.confirm}
                onChange={(event) => set('confirm', event.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
              />
            </Field>

            {error && <div className="form-error">{error}</div>}

            <Button type="submit" size="lg" loading={loading} className="auth-submit">
              Salvar nova senha
            </Button>
          </form>

          <button type="button" className="auth-forgot" onClick={logout}>
            <LogOut size={13} /> Sair da conta
          </button>
        </div>
      </div>
    </div>
  );
}
