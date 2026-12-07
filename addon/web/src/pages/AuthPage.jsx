import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../hooks/useTheme';
import { api } from '../lib/api';
import { cn } from '../lib/format';
import { Button, Field, IconButton, Input, Logo, Segmented, Toggle } from '../components/ui';
import {
  ArrowRight, ChartPie, Check, ChevronLeft, CreditCard, Eye, EyeOff, Moon, Repeat,
  ShieldCheck, Sparkles, Sun, Users
} from '../components/icons';

const FEATURES = [
  { icon: ChartPie, title: 'Visão completa do mês', text: 'Receitas, despesas, saldo e economia em tempo real.' },
  { icon: Users, title: 'Despesas compartilhadas', text: 'Divida contas e saiba exatamente quem deve para quem.' },
  { icon: CreditCard, title: 'Cartões e faturas', text: 'Parcelas, limites e pagamento de fatura sem sustos.' },
  { icon: Repeat, title: 'Contas fixas no automático', text: 'Aluguel, internet e assinaturas lançados todo mês.' }
];

export default function AuthPage() {
  const { login, register, recover, refreshSession } = useAuth();
  const { theme, toggle } = useTheme();
  const [mode, setMode] = useState('login');
  const [showPassword, setShowPassword] = useState(false);
  const [useInvite, setUseInvite] = useState(false);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState('');
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [recoverForm, setRecoverForm] = useState({ email: '', code: '', newPassword: '' });
  const [registerForm, setRegisterForm] = useState({
    name: '',
    email: '',
    password: '',
    householdName: '',
    inviteCode: '',
    seedDefaults: true
  });

  const setLogin = (key, value) => setLoginForm((prev) => ({ ...prev, [key]: value }));
  const setRegister = (key, value) => setRegisterForm((prev) => ({ ...prev, [key]: value }));
  const setRecover = (key, value) => setRecoverForm((prev) => ({ ...prev, [key]: value }));

  const changeMode = (next) => {
    setMode(next);
    setError('');
    setShowPassword(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(loginForm.email.trim(), loginForm.password);
      } else if (mode === 'recover') {
        if (recoverForm.newPassword.length < 8) {
          throw new Error('A nova senha precisa ter pelo menos 8 caracteres.');
        }
        await recover({
          email: recoverForm.email.trim(),
          code: recoverForm.code.trim().toUpperCase(),
          newPassword: recoverForm.newPassword
        });
      } else {
        await register({
          name: registerForm.name.trim(),
          email: registerForm.email.trim(),
          password: registerForm.password,
          seedDefaults: registerForm.seedDefaults,
          ...(useInvite
            ? { inviteCode: registerForm.inviteCode.trim().toUpperCase() }
            : { householdName: registerForm.householdName.trim() })
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const enterDemo = async () => {
    setError('');
    setDemoLoading(true);
    try {
      await api.post('/auth/demo');
      await refreshSession();
    } catch (err) {
      setError(err.status === 404 ? 'A demonstração não está disponível neste ambiente.' : err.message);
    } finally {
      setDemoLoading(false);
    }
  };

  const isDev = typeof import.meta !== 'undefined' && import.meta.env?.DEV;

  return (
    <div className="auth-page">
      <div className="auth-visual">
        <div className="auth-visual-glow" />
        <div className="auth-brand">
          <Logo size={44} light />
          <IconButton
            icon={theme === 'dark' ? Sun : Moon}
            label={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
            className="auth-theme"
            onClick={toggle}
          />
        </div>

        <div className="auth-pitch">
          <span className="auth-eyebrow"><Sparkles size={15} /> Sua vida financeira, organizada</span>
          <h1>Menos planilhas.<br />Mais clareza sobre o seu dinheiro.</h1>
          <p>
            Um único lugar para contas, cartões, despesas fixas e tudo o que você divide
            com a família — com privacidade e relatórios que fazem sentido.
          </p>

          <div className="auth-feature-grid">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div className="auth-feature" key={feature.title}>
                  <span className="auth-feature-icon"><Icon size={18} /></span>
                  <div>
                    <strong>{feature.title}</strong>
                    <span>{feature.text}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="auth-preview">
            <div className="auth-preview-card">
              <span>Saldo do mês</span>
              <strong>R$ 2.480,00</strong>
              <div className="auth-preview-bars">
                <i style={{ height: '38%' }} />
                <i style={{ height: '58%' }} />
                <i style={{ height: '46%' }} />
                <i style={{ height: '72%' }} />
                <i style={{ height: '64%' }} />
                <i style={{ height: '88%' }} />
              </div>
            </div>
            <div className="auth-preview-pill"><ShieldCheck size={14} /> 100% local no Home Assistant</div>
          </div>
        </div>

        <div className="auth-visual-foot">
          <span>Fluxo · Controle Financeiro</span>
          <span>Feito para a sua casa</span>
        </div>
      </div>

      <div className="auth-form-side">
        <div className="auth-form-card">
          <div className="auth-mobile-brand">
            <Logo size={36} />
          </div>

          {mode === 'recover' ? (
            <button type="button" className="auth-back" onClick={() => changeMode('login')}>
              <ChevronLeft size={16} /> Voltar para o login
            </button>
          ) : (
            <Segmented
              fullWidth
              value={mode}
              onChange={changeMode}
              options={[
                { value: 'login', label: 'Entrar' },
                { value: 'register', label: 'Criar conta' }
              ]}
            />
          )}

          <div className="auth-heading">
            <h2>
              {mode === 'login' && 'Bem-vindo de volta'}
              {mode === 'register' && 'Vamos começar'}
              {mode === 'recover' && 'Recuperar senha'}
            </h2>
            <p>
              {mode === 'login' && 'Entre para continuar de onde parou.'}
              {mode === 'register' && 'Crie sua conta e organize suas finanças em poucos minutos.'}
              {mode === 'recover' && 'Use um dos seus códigos de recuperação para criar uma nova senha.'}
            </p>
          </div>

          <form className="form-stack" onSubmit={submit}>
            {mode === 'register' && (
              <Field label="Seu nome">
                <Input
                  value={registerForm.name}
                  onChange={(event) => setRegister('name', event.target.value)}
                  placeholder="Como podemos te chamar?"
                  autoComplete="name"
                />
              </Field>
            )}

            <Field label="E-mail">
              <Input
                type="email"
                value={mode === 'login' ? loginForm.email : mode === 'recover' ? recoverForm.email : registerForm.email}
                onChange={(event) => {
                  if (mode === 'login') setLogin('email', event.target.value);
                  else if (mode === 'recover') setRecover('email', event.target.value);
                  else setRegister('email', event.target.value);
                }}
                placeholder="voce@email.com"
                autoComplete="email"
              />
            </Field>

            {mode === 'recover' && (
              <Field label="Código de recuperação" hint="Um dos códigos gerados na sua conta. Cada código serve uma vez.">
                <Input
                  value={recoverForm.code}
                  onChange={(event) => setRecover('code', event.target.value.toUpperCase())}
                  placeholder="Ex.: K7M2-9QX4"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            )}

            <Field
              label={mode === 'recover' ? 'Nova senha' : 'Senha'}
              hint={mode === 'register' || mode === 'recover' ? 'Use pelo menos 8 caracteres.' : undefined}
            >
              <div className="password-field">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={mode === 'login' ? loginForm.password : mode === 'recover' ? recoverForm.newPassword : registerForm.password}
                  onChange={(event) => {
                    if (mode === 'login') setLogin('password', event.target.value);
                    else if (mode === 'recover') setRecover('newPassword', event.target.value);
                    else setRegister('password', event.target.value);
                  }}
                  placeholder="••••••••"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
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

            {mode === 'register' && (
              <>
                <div className="auth-choice">
                  <button
                    type="button"
                    className={cn('auth-choice-option', !useInvite && 'is-active')}
                    onClick={() => setUseInvite(false)}
                  >
                    <span className="auth-choice-radio">{!useInvite && <Check size={13} />}</span>
                    <span>
                      <strong>Criar meu espaço</strong>
                      <small>Comece do zero, com categorias e contas padrão.</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={cn('auth-choice-option', useInvite && 'is-active')}
                    onClick={() => setUseInvite(true)}
                  >
                    <span className="auth-choice-radio">{useInvite && <Check size={13} />}</span>
                    <span>
                      <strong>Entrar em um espaço</strong>
                      <small>Use o código de convite de alguém.</small>
                    </span>
                  </button>
                </div>

                {useInvite ? (
                  <Field label="Código do convite">
                    <Input
                      value={registerForm.inviteCode}
                      onChange={(event) => setRegister('inviteCode', event.target.value.toUpperCase())}
                      placeholder="Ex.: ABCD2345"
                      autoComplete="off"
                    />
                  </Field>
                ) : (
                  <Field label="Nome do espaço" hint="Pode ser o nome da família ou das suas finanças.">
                    <Input
                      value={registerForm.householdName}
                      onChange={(event) => setRegister('householdName', event.target.value)}
                      placeholder="Ex.: Finanças da Família"
                    />
                  </Field>
                )}

                <Toggle
                  checked={registerForm.seedDefaults}
                  onChange={(value) => setRegister('seedDefaults', value)}
                  label="Criar categorias e contas padrão"
                  description="Alimentação, moradia, transporte, cartões e mais."
                />
              </>
            )}

            {error && <div className="form-error">{error}</div>}

            <Button type="submit" size="lg" loading={loading} iconRight={ArrowRight} className="auth-submit">
              {mode === 'login' && 'Entrar no Fluxo'}
              {mode === 'register' && 'Criar minha conta'}
              {mode === 'recover' && 'Criar nova senha'}
            </Button>

            {mode === 'login' && (
              <button type="button" className="auth-forgot" onClick={() => changeMode('recover')}>
                Esqueci minha senha
              </button>
            )}
          </form>

          {isDev && (
            <button type="button" className="auth-demo" onClick={enterDemo} disabled={demoLoading}>
              <Sparkles size={15} />
              {demoLoading ? 'Preparando demonstração…' : 'Explorar com dados de demonstração'}
            </button>
          )}

          <p className="auth-terms">
            Seus dados ficam armazenados na sua própria instalação. Sem anúncios, sem venda de informações.
          </p>
        </div>
      </div>
    </div>
  );
}
