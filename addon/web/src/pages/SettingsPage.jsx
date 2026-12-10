import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useUi } from '../context/UiContext';
import { useApi } from '../hooks/useApi';
import { useTheme } from '../hooks/useTheme';
import { api } from '../lib/api';
import { previewAccent, setAccent } from '../lib/accent';
import { PALETTES, applyPalette } from '../lib/palette';
import { brl, cn, formatDate, formatMonth } from '../lib/format';
import {
  Avatar, Badge, Button, Card, CardHeader, ConfirmDialog, EmptyState, Field, IconButton,
  Input, Modal, PageIntro, Segmented, Select, Textarea
} from '../components/ui';
import {
  BadgeCheck, Check, Copy, Database, Download, FileSpreadsheet, Info, KeyRound,
  Link2, LogOut, Palette, Pencil, Plus, RefreshCw, RotateCcw, Server, ShieldCheck, Sparkles, Tags,
  Trash2, User, Users
} from '../components/icons';
import { CategoryBadge } from '../components/ui';
import { ErrorBlock, LoadingBlock } from '../components/common';
import { CategoryModal } from '../components/CategoryModal';

const TABS = [
  { key: 'profile', label: 'Perfil', icon: User },
  { key: 'appearance', label: 'Aparência', icon: Palette },
  { key: 'space', label: 'Espaço e membros', icon: Users },
  { key: 'categories', label: 'Categorias', icon: Tags },
  { key: 'integrations', label: 'Home Assistant', icon: Server },
  { key: 'data', label: 'Dados', icon: Database }
];

const AVATAR_COLORS = ['#1F9D6B', '#2563EB', '#7C3AED', '#DB2777', '#E11D48', '#F59E0B', '#0D9488', '#64748B'];

function slugify(value = '') {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().replace(/^-+|-+$/g, '') || 'financas';
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      return true;
    } catch {
      return false;
    }
  }
}

export default function SettingsPage() {
  const { user, refreshSession, activeHousehold, isOwner, logout } = useAuth();
  const { month, toast } = useUi();
  const { theme: mode, setTheme: setMode } = useTheme();

  const [tab, setTab] = useState('profile');
  const [paletteSaving, setPaletteSaving] = useState(false);
  const [profile, setProfile] = useState({ name: '', email: '', avatarColor: '#1F9D6B' });
  const [profileSaving, setProfileSaving] = useState(false);
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [householdName, setHouseholdName] = useState('');
  const [householdSaving, setHouseholdSaving] = useState(false);
  const [newHousehold, setNewHousehold] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [spaceWorking, setSpaceWorking] = useState(false);
  const [removeMember, setRemoveMember] = useState(null);
  const [demoConfirm, setDemoConfirm] = useState(false);

  const [categoryKind, setCategoryKind] = useState('expense');
  const [categoryModal, setCategoryModal] = useState({ open: false, category: null });
  const [categoryDialog, setCategoryDialog] = useState(null);
  const [categoryWorking, setCategoryWorking] = useState(false);

  const [tokenName, setTokenName] = useState('Home Assistant');
  const [newToken, setNewToken] = useState('');
  const [tokenDialog, setTokenDialog] = useState(false);
  const [tokenDeleting, setTokenDeleting] = useState(null);
  const [tokenWorking, setTokenWorking] = useState(false);

  const [codesPassword, setCodesPassword] = useState('');
  const [codesWorking, setCodesWorking] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState(null);
  const [resetMember, setResetMember] = useState(null);
  const [resetResult, setResetResult] = useState(null);

  const { data: householdData, loading: householdLoading, error: householdError, reload: reloadHousehold } = useApi('/households/current');
  const { data: categoriesData, reload: reloadCategories } = useApi('/categories?includeArchived=1');
  const { data: tokensData, reload: reloadTokens } = useApi('/ha/tokens');
  const { data: codesData, reload: reloadCodes } = useApi('/auth/recovery-codes');

  const household = householdData?.household;
  const members = householdData?.members || [];
  const categories = categoriesData?.categories || [];
  const tokens = tokensData?.tokens || [];
  const endpoints = tokensData?.endpoints || {};
  const codesCount = codesData?.count ?? 0;

  useEffect(() => {
    if (!user) return;
    setProfile({ name: user.name || '', email: user.email || '', avatarColor: user.avatarColor || '#1F9D6B' });
  }, [user]);

  // A cor do avatar escolhida aqui também vira a cor do site (prévia ao
  // clicar; persistida ao salvar o perfil via AuthContext).
  const savedAccent = useRef(null);
  useEffect(() => {
    if (user) savedAccent.current = user.avatarColor || null;
  }, [user]);
  useEffect(() => () => setAccent(savedAccent.current), []);

  useEffect(() => {
    if (household) setHouseholdName(household.name || '');
  }, [household]);

  const filteredCategories = useMemo(
    () => categories.filter((category) => category.kind === categoryKind),
    [categories, categoryKind]
  );

  const exampleUrl = `${window.location.origin}${endpoints.summary || '/api/public/ha/summary'}`;
  const yamlExample = `rest:
  - resource: "${exampleUrl}"
    headers:
      Authorization: "Bearer SEU_TOKEN"
    scan_interval: 300
    sensor:
      - name: "Fluxo saldo do mês"
        value_template: "{{ value_json.balance }}"
        unit_of_measurement: "BRL"
      - name: "Fluxo despesas do mês"
        value_template: "{{ value_json.expenses }}"
        unit_of_measurement: "BRL"
      - name: "Fluxo faturas abertas"
        value_template: "{{ value_json.openInvoices }}"
        unit_of_measurement: "BRL"`;

  const saveProfile = async (event) => {
    event.preventDefault();
    if (profile.name.trim().length < 2) return toast('Informe seu nome.', 'error');
    setProfileSaving(true);
    try {
      await api.put('/auth/profile', profile);
      await refreshSession();
      toast('Perfil atualizado.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setProfileSaving(false);
    }
  };

  // Tema completo: aplica na hora (prévia) e grava na conta — assim o tema
  // vale em todos os aparelhos da pessoa. Falha desfaz a prévia.
  const choosePalette = async (id) => {
    const applied = applyPalette(id);
    if (applied === (user?.theme || 'padrao')) return;
    setPaletteSaving(true);
    try {
      await api.put('/auth/theme', { theme: applied });
      await refreshSession();
      toast(`Tema ${PALETTES.find((palette) => palette.id === applied)?.name} aplicado.`);
    } catch (err) {
      applyPalette(user?.theme || 'padrao');
      toast(err.message, 'error');
    } finally {
      setPaletteSaving(false);
    }
  };

  const savePassword = async (event) => {
    event.preventDefault();
    if (password.newPassword.length < 8) return toast('A nova senha precisa ter pelo menos 8 caracteres.', 'error');
    if (password.newPassword !== password.confirm) return toast('As senhas não conferem.', 'error');
    setPasswordSaving(true);
    try {
      await api.post('/auth/password', {
        currentPassword: password.currentPassword,
        newPassword: password.newPassword
      });
      setPassword({ currentPassword: '', newPassword: '', confirm: '' });
      toast('Senha alterada.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPasswordSaving(false);
    }
  };

  const saveHousehold = async (event) => {
    event.preventDefault();
    if (householdName.trim().length < 2) return toast('Informe um nome válido.', 'error');
    setHouseholdSaving(true);
    try {
      await api.put('/households/current', { name: householdName.trim() });
      await refreshSession();
      reloadHousehold(true);
      toast('Espaço atualizado.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setHouseholdSaving(false);
    }
  };

  const copyInvite = async () => {
    const ok = await copyText(household?.inviteCode || '');
    toast(ok ? 'Código copiado.' : 'Não foi possível copiar o código.', ok ? 'success' : 'error');
  };

  const regenerateInvite = async () => {
    setSpaceWorking(true);
    try {
      const result = await api.post('/households/current/regenerate-invite');
      await copyText(result.inviteCode);
      reloadHousehold(true);
      toast('Novo código gerado e copiado.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSpaceWorking(false);
    }
  };

  const doRemoveMember = async () => {
    if (!removeMember) return;
    setSpaceWorking(true);
    try {
      await api.del(`/households/current/members/${removeMember.id}`);
      toast('Membro removido do espaço.');
      setRemoveMember(null);
      reloadHousehold(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSpaceWorking(false);
    }
  };

  // Gera (ou regenera) os 8 códigos de uso único. Exibidos apenas uma vez.
  const generateCodes = async (event) => {
    event.preventDefault();
    if (!codesPassword) return toast('Informe sua senha atual.', 'error');
    setCodesWorking(true);
    try {
      const result = await api.post('/auth/recovery-codes', { currentPassword: codesPassword });
      setGeneratedCodes(result.codes);
      setCodesPassword('');
      reloadCodes(true);
      toast('Códigos gerados. Salve-os agora.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCodesWorking(false);
    }
  };

  // O administrador gera uma senha temporária para um membro.
  const doResetPassword = async () => {
    if (!resetMember) return;
    setSpaceWorking(true);
    try {
      const result = await api.post(`/households/current/members/${resetMember.id}/reset-password`);
      setResetResult({ ...result, name: resetMember.name });
      setResetMember(null);
      toast('Senha temporária gerada.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSpaceWorking(false);
    }
  };

  const createHousehold = async (event) => {
    event.preventDefault();
    if (newHousehold.trim().length < 2) return toast('Informe um nome para o novo espaço.', 'error');
    setSpaceWorking(true);
    try {
      await api.post('/households', { name: newHousehold.trim(), seedDefaults: true });
      setNewHousehold('');
      await refreshSession();
      toast('Novo espaço criado. Use o seletor no menu para alternar.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSpaceWorking(false);
    }
  };

  const joinHousehold = async (event) => {
    event.preventDefault();
    if (!joinCode.trim()) return toast('Informe o código do convite.', 'error');
    setSpaceWorking(true);
    try {
      await api.post('/auth/join', { inviteCode: joinCode.trim().toUpperCase() });
      setJoinCode('');
      await refreshSession();
      toast('Você entrou no espaço compartilhado.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSpaceWorking(false);
    }
  };

  const loadDemo = async () => {
    setSpaceWorking(true);
    try {
      await api.post('/households/current/demo', { force: true });
      setDemoConfirm(false);
      window.dispatchEvent(new CustomEvent('cf:refresh'));
      toast('Dados de demonstração adicionados.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSpaceWorking(false);
    }
  };

  const archiveCategory = async () => {
    if (!categoryDialog) return;
    setCategoryWorking(true);
    try {
      await api.del(`/categories/${categoryDialog.id}`);
      toast(categoryDialog.archived ? 'Categoria removida.' : 'Categoria arquivada.');
      setCategoryDialog(null);
      reloadCategories(true);
      window.dispatchEvent(new CustomEvent('cf:refresh'));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCategoryWorking(false);
    }
  };

  const restoreCategory = async (category) => {
    try {
      await api.post(`/categories/${category.id}/restore`);
      toast('Categoria restaurada.');
      reloadCategories(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const createToken = async (event) => {
    event.preventDefault();
    setTokenWorking(true);
    try {
      const result = await api.post('/ha/tokens', { name: tokenName.trim() || 'Home Assistant' });
      setNewToken(result.token);
      setTokenDialog(true);
      reloadTokens(true);
      toast('Token criado. Copie agora: ele não será exibido novamente.');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setTokenWorking(false);
    }
  };

  const deleteToken = async () => {
    if (!tokenDeleting) return;
    setTokenWorking(true);
    try {
      await api.del(`/ha/tokens/${tokenDeleting.id}`);
      toast('Token revogado.');
      setTokenDeleting(null);
      reloadTokens(true);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setTokenWorking(false);
    }
  };

  const exportJson = async () => {
    try {
      await api.download('/households/current/export', `financas-${slugify(household?.name)}.json`);
      toast('Backup JSON exportado.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const exportCsv = async () => {
    try {
      await api.download(`/reports/export.csv?month=${month}`, `lancamentos-${month}.csv`);
      toast('Planilha exportada.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const activeTab = TABS.find((item) => item.key === tab) || TABS[0];
  const ActiveIcon = activeTab.icon;

  return (
    <div className="page-stack">
      <PageIntro
        eyebrow="Configurações"
        title="Seu espaço, do seu jeito"
        description="Gerencie seu perfil, membros, categorias, integrações e backups."
        actions={<Badge tone="soft"><ShieldCheck size={13} /> Dados privados e persistentes</Badge>}
      />

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Seções de configuração">
          {TABS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={cn('settings-nav-item', tab === item.key && 'is-active')}
                onClick={() => setTab(item.key)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button type="button" className="settings-nav-item is-danger" onClick={logout}>
            <LogOut size={18} />
            <span>Sair da conta</span>
          </button>
        </nav>

        <div className="settings-content">
          <div className="settings-section-head">
            <span className="settings-section-icon"><ActiveIcon size={20} /></span>
            <div>
              <h2>{activeTab.label}</h2>
              <p>
                {tab === 'profile' && 'Seus dados de acesso e como você aparece para o espaço.'}
                {tab === 'appearance' && 'Modo claro ou escuro e tema completo do sistema.'}
                {tab === 'space' && 'O espaço financeiro compartilhado, convites e membros.'}
                {tab === 'categories' && 'Organize despesas e ganhos com categorias personalizadas.'}
                {tab === 'integrations' && 'Conecte o Fluxo ao Home Assistant com tokens de API.'}
                {tab === 'data' && 'Exporte seus dados e mantenha tudo seguro.'}
              </p>
            </div>
          </div>

          {tab === 'profile' && (
            <div className="stack">
              <Card>
                <CardHeader title="Dados pessoais" subtitle="Como você aparece no Fluxo" />
                <form className="form-stack" onSubmit={saveProfile}>
                  <div className="form-grid form-grid-2">
                    <Field label="Nome completo">
                      <Input value={profile.name} onChange={(event) => setProfile((prev) => ({ ...prev, name: event.target.value }))} />
                    </Field>
                    <Field label="E-mail">
                      <Input type="email" value={profile.email} onChange={(event) => setProfile((prev) => ({ ...prev, email: event.target.value }))} />
                    </Field>
                  </div>
                  <Field
                    label="Cor do avatar e do site"
                    hint="No tema Verde Fluxo (Aparência), essa cor também será aplicada ao site: botões, destaques, navegação e gráficos passam a combinar com seu avatar. Nos demais temas o destaque vem do próprio tema."
                  >
                    <div className="color-picker">
                      {AVATAR_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={cn('color-swatch', profile.avatarColor === color && 'is-active')}
                          style={{ background: color }}
                          onClick={() => {
                            setProfile((prev) => ({ ...prev, avatarColor: color }));
                            previewAccent(color);
                          }}
                          aria-label={`Cor ${color}`}
                        >
                          {profile.avatarColor === color && <Check size={14} />}
                        </button>
                      ))}
                    </div>
                  </Field>
                  <div className="form-actions">
                    <Avatar name={profile.name} color={profile.avatarColor} size={40} />
                    <Button type="submit" loading={profileSaving} icon={Check}>Salvar perfil</Button>
                  </div>
                </form>
              </Card>

              <Card>
                <CardHeader title="Segurança" subtitle="Altere sua senha de acesso" />
                <form className="form-stack" onSubmit={savePassword}>
                  <Field label="Senha atual">
                    <Input type="password" autoComplete="current-password" value={password.currentPassword} onChange={(event) => setPassword((prev) => ({ ...prev, currentPassword: event.target.value }))} />
                  </Field>
                  <div className="form-grid form-grid-2">
                    <Field label="Nova senha" hint="Mínimo de 8 caracteres.">
                      <Input type="password" autoComplete="new-password" value={password.newPassword} onChange={(event) => setPassword((prev) => ({ ...prev, newPassword: event.target.value }))} />
                    </Field>
                    <Field label="Confirmar nova senha">
                      <Input type="password" autoComplete="new-password" value={password.confirm} onChange={(event) => setPassword((prev) => ({ ...prev, confirm: event.target.value }))} />
                    </Field>
                  </div>
                  <div className="form-actions">
                    <Button type="submit" variant="secondary" loading={passwordSaving} icon={KeyRound}>Alterar senha</Button>
                  </div>
                </form>
              </Card>

              <Card>
                <CardHeader
                  title="Códigos de recuperação"
                  subtitle="Para voltar a acessar sua conta se esquecer a senha"
                  action={<Badge tone={codesCount > 0 ? 'accent' : 'neutral'}>{codesCount > 0 ? `${codesCount} disponíveis` : 'Nenhum'}</Badge>}
                />
                <p className="small-text muted">
                  Gere 8 códigos de uso único e guarde em local seguro (impresso ou gestor de senhas).
                  Cada código serve uma vez e os atuais são substituídos ao gerar novos.
                </p>
                <form className="inline-form" onSubmit={generateCodes}>
                  <Field label="Senha atual" className="grow">
                    <Input
                      type="password"
                      autoComplete="current-password"
                      value={codesPassword}
                      onChange={(event) => setCodesPassword(event.target.value)}
                      placeholder="••••••••"
                    />
                  </Field>
                  <Button type="submit" variant="secondary" loading={codesWorking} icon={KeyRound}>
                    {codesCount > 0 ? 'Regenerar códigos' : 'Gerar códigos'}
                  </Button>
                </form>
              </Card>
            </div>
          )}

          {tab === 'appearance' && (
            <div className="stack">
              <Card>
                <CardHeader title="Modo claro ou escuro" subtitle="Vale para este dispositivo" />
                <Segmented
                  fullWidth
                  options={[
                    { value: 'light', label: 'Claro' },
                    { value: 'dark', label: 'Escuro' }
                  ]}
                  value={mode}
                  onChange={setMode}
                />
              </Card>

              <Card>
                <CardHeader
                  title="Tema do sistema"
                  subtitle="Salvo na sua conta: acompanha você em qualquer aparelho"
                />
                <div className="theme-grid">
                  {PALETTES.map((palette) => (
                    <button
                      key={palette.id}
                      type="button"
                      className={cn('theme-card', (user?.theme || 'padrao') === palette.id && 'is-active')}
                      onClick={() => choosePalette(palette.id)}
                      disabled={paletteSaving}
                      aria-pressed={(user?.theme || 'padrao') === palette.id}
                    >
                      <span className="theme-preview" style={{ background: palette.preview.bg }}>
                        <span className="theme-preview-sidebar" style={{ background: palette.preview.sidebar }} />
                        <span className="theme-preview-body">
                          <span className="theme-preview-surface" style={{ background: palette.preview.surface }} />
                        </span>
                        <span className="theme-preview-accent" style={{ background: palette.preview.accent }} />
                      </span>
                      <span className="theme-card-name">{palette.name}</span>
                      <span className="theme-card-hint">{palette.hint}</span>
                      {(user?.theme || 'padrao') === palette.id && (
                        <span className="theme-card-check"><Check size={12} /></span>
                      )}
                    </button>
                  ))}
                </div>
                <p className="small-text muted theme-note">
                  O tema muda fundo, superfícies, barra lateral e cor de destaque — e continua alternando
                  entre claro e escuro. No tema <strong>Verde Fluxo</strong> o destaque vem da cor do avatar
                  (seção <strong>Perfil</strong>); nos demais temas é o próprio tema que define o destaque.
                </p>
              </Card>
            </div>
          )}

          {tab === 'space' && (
            <div className="stack">
              {householdLoading && !householdData ? (
                <LoadingBlock cards={0} />
              ) : householdError ? (
                <ErrorBlock error={householdError} onRetry={reloadHousehold} />
              ) : (
                <>
                  <Card>
                    <CardHeader title="Espaço financeiro" subtitle={`${members.length} membro(s)`} />
                    <form className="form-stack" onSubmit={saveHousehold}>
                      <div className="form-grid form-grid-2">
                        <Field label="Nome do espaço">
                          <Input value={householdName} onChange={(event) => setHouseholdName(event.target.value)} disabled={!isOwner} />
                        </Field>
                        <Field label="Sua função">
                          <Input value={isOwner ? 'Administrador' : 'Membro'} readOnly />
                        </Field>
                      </div>
                      {isOwner && (
                        <div className="form-actions">
                          <Button type="submit" loading={householdSaving} icon={Check}>Salvar nome</Button>
                        </div>
                      )}
                    </form>
                  </Card>

                  <Card>
                    <CardHeader title="Convite" subtitle="Compartilhe este código para alguém entrar no espaço" />
                    <div className="invite-box">
                      <div>
                        <span>Código do convite</span>
                        <strong>{household?.inviteCode || '—'}</strong>
                      </div>
                      <Button variant="secondary" icon={Copy} onClick={copyInvite}>Copiar</Button>
                      {isOwner && (
                        <Button variant="ghost" icon={RefreshCw} loading={spaceWorking} onClick={regenerateInvite}>Gerar novo</Button>
                      )}
                    </div>
                    <p className="muted small-text">
                      Quem receber o código pode criar uma conta e escolher “Entrar em um espaço existente”, ou usar a opção abaixo.
                    </p>
                    <form className="inline-form" onSubmit={joinHousehold}>
                      <Field label="Entrar com um código" className="grow">
                        <Input value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="Ex.: ABCD2345" />
                      </Field>
                      <Button type="submit" variant="secondary" loading={spaceWorking} icon={Link2}>Entrar</Button>
                    </form>
                  </Card>

                  <Card>
                    <CardHeader
                      title="Membros"
                      subtitle="Pessoas com acesso a este espaço"
                      action={<Badge tone="soft">{members.length}</Badge>}
                    />
                    <div className="member-list">
                      {members.map((member) => (
                        <div className="member-row" key={member.id}>
                          <Avatar name={member.name} color={member.avatarColor} size={40} />
                          <span>
                            <strong>{member.name}{member.id === user?.id ? ' · você' : ''}</strong>
                            <small>{member.email}</small>
                          </span>
                          <Badge tone={member.role === 'owner' ? 'accent' : 'neutral'}>
                            {member.role === 'owner' ? 'Administrador' : 'Membro'}
                          </Badge>
                          {isOwner && member.id !== user?.id && (
                            <IconButton icon={KeyRound} size="sm" label="Redefinir senha do membro" onClick={() => setResetMember(member)} />
                          )}
                          {isOwner && member.id !== user?.id && member.role !== 'owner' && (
                            <IconButton icon={Trash2} size="sm" label="Remover membro" onClick={() => setRemoveMember(member)} />
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>

                  <div className="grid-2">
                    <Card>
                      <CardHeader title="Criar novo espaço" subtitle="Separe finanças pessoais de outro núcleo" />
                      <form className="form-stack" onSubmit={createHousehold}>
                        <Field label="Nome do espaço">
                          <Input value={newHousehold} onChange={(event) => setNewHousehold(event.target.value)} placeholder="Ex.: Finanças pessoais" />
                        </Field>
                        <div className="form-actions">
                          <Button type="submit" variant="secondary" loading={spaceWorking} icon={Plus}>Criar espaço</Button>
                        </div>
                      </form>
                    </Card>

                    {isOwner && (
                      <Card>
                        <CardHeader title="Dados de demonstração" subtitle="Adiciona exemplos para explorar o sistema" />
                        <p className="small-text muted">
                          Cria contas, categorias e lançamentos de exemplo vinculados a você. Pode ser útil em um
                          espaço novo, antes de inserir seus dados reais.
                        </p>
                        <Button variant="soft" icon={Sparkles} onClick={() => setDemoConfirm(true)}>Adicionar dados de exemplo</Button>
                      </Card>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'categories' && (
            <div className="stack">
              <Card>
                <CardHeader
                  title="Categorias"
                  subtitle="Organize lançamentos por tipo de gasto ou receita"
                  action={(
                    <Button size="sm" icon={Plus} onClick={() => setCategoryModal({ open: true, category: null })}>
                      Nova categoria
                    </Button>
                  )}
                />
                <Segmented
                  options={[
                    { value: 'expense', label: `Despesas (${categories.filter((c) => c.kind === 'expense').length})` },
                    { value: 'income', label: `Ganhos (${categories.filter((c) => c.kind === 'income').length})` }
                  ]}
                  value={categoryKind}
                  onChange={setCategoryKind}
                />
                {filteredCategories.length ? (
                  <div className="category-manage-list">
                    {filteredCategories.map((category) => (
                      <div className={cn('category-manage-row', category.archived && 'is-archived')} key={category.id}>
                        <CategoryBadge category={category} />
                        {category.archived && <Badge tone="neutral">Arquivada</Badge>}
                        <span className="category-manage-actions">
                          <IconButton icon={Pencil} size="sm" label="Editar categoria" onClick={() => setCategoryModal({ open: true, category })} />
                          {category.archived ? (
                            <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => restoreCategory(category)}>Restaurar</Button>
                          ) : (
                            <IconButton icon={Trash2} size="sm" label="Arquivar categoria" onClick={() => setCategoryDialog(category)} />
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={Tags}
                    title="Nenhuma categoria"
                    description="Crie categorias para entender melhor para onde o dinheiro vai."
                    action={<Button icon={Plus} onClick={() => setCategoryModal({ open: true, category: null })}>Criar categoria</Button>}
                  />
                )}
              </Card>
            </div>
          )}

          {tab === 'integrations' && (
            <div className="stack">
              <Card>
                <CardHeader
                  title="Tokens de API"
                  subtitle="Use no Home Assistant para ler seus indicadores"
                  action={<Badge tone="soft"><Server size={13} /> REST API</Badge>}
                />
                <form className="inline-form" onSubmit={createToken}>
                  <Field label="Nome do token" className="grow">
                    <Input value={tokenName} onChange={(event) => setTokenName(event.target.value)} placeholder="Home Assistant" />
                  </Field>
                  <Button type="submit" loading={tokenWorking} icon={Plus}>Criar token</Button>
                </form>

                {tokens.length ? (
                  <div className="token-list">
                    {tokens.map((token) => (
                      <div className="token-row" key={token.id}>
                        <span className="token-icon"><KeyRound size={16} /></span>
                        <span className="token-main">
                          <strong>{token.name}</strong>
                          <small><code>{token.prefix}…</code> · criado em {formatDate(token.createdAt)}</small>
                        </span>
                        <span className="token-usage">
                          {token.lastUsedAt ? `usado em ${formatDate(token.lastUsedAt)}` : 'nunca usado'}
                        </span>
                        <IconButton icon={Trash2} size="sm" label="Revogar token" onClick={() => setTokenDeleting(token)} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={KeyRound}
                    title="Nenhum token criado"
                    description="Crie um token para integrar o Fluxo ao Home Assistant."
                    compact
                  />
                )}
              </Card>

              <Card>
                <CardHeader title="Como integrar" subtitle="Exemplo de sensor REST no Home Assistant" />
                <div className="endpoint-list">
                  <div>
                    <span>Resumo financeiro</span>
                    <code>{endpoints.summary || '/api/public/ha/summary'}</code>
                  </div>
                  <div>
                    <span>Saúde do serviço</span>
                    <code>{endpoints.health || '/api/public/ha/health'}</code>
                  </div>
                  <div>
                    <span>Autenticação</span>
                    <code>Authorization: Bearer SEU_TOKEN</code>
                  </div>
                </div>
                <div className="code-block">
                  <div className="code-block-head">
                    <span>configuration.yaml</span>
                    <Button size="sm" variant="ghost" icon={Copy} onClick={async () => {
                      const ok = await copyText(yamlExample);
                      toast(ok ? 'Exemplo copiado.' : 'Não foi possível copiar.', ok ? 'success' : 'error');
                    }}>Copiar</Button>
                  </div>
                  <pre>{yamlExample}</pre>
                </div>
                <div className="inline-note soft">
                  <Info size={16} />
                  <span>Envie o token no cabeçalho <code>Authorization: Bearer</code> (não coloque na URL). Use HTTPS quando acessar de fora da rede local.</span>
                </div>
              </Card>
            </div>
          )}

          {tab === 'data' && (
            <div className="stack">
              <Card>
                <CardHeader title="Exportar dados" subtitle="Leve suas informações para onde quiser" />
                <div className="export-grid">
                  <button type="button" className="export-tile" onClick={exportJson}>
                    <span className="export-icon"><Database size={22} /></span>
                    <strong>Backup completo (JSON)</strong>
                    <span>Contas, lançamentos, divisões, recorrências, orçamentos e acertos.</span>
                    <span className="export-action"><Download size={15} /> Baixar backup</span>
                  </button>
                  <button type="button" className="export-tile" onClick={exportCsv}>
                    <span className="export-icon"><FileSpreadsheet size={22} /></span>
                    <strong>Lançamentos de {formatMonth(month)} (CSV)</strong>
                    <span>Planilha compatível com Excel, com a sua parte em cada lançamento.</span>
                    <span className="export-action"><Download size={15} /> Baixar CSV</span>
                  </button>
                </div>
              </Card>

              <Card>
                <CardHeader title="Armazenamento" subtitle="Onde seus dados ficam" />
                <div className="info-list">
                  <div><BadgeCheck size={17} /><span><strong>Banco local SQLite</strong> — persistido na pasta <code>/data</code> do add-on.</span></div>
                  <div><ShieldCheck size={17} /><span><strong>Privacidade por divisão</strong> — despesas pessoais só aparecem para quem as criou.</span></div>
                  <div><Info size={17} /><span><strong>Backups</strong> — exporte o JSON periodicamente e guarde em local seguro.</span></div>
                </div>
                <div className="inline-note">
                  <Info size={16} />
                  <span>Este app não envia seus dados para servidores externos. Tudo fica na sua instalação do Home Assistant.</span>
                </div>
              </Card>

              <Card className="danger-card">
                <CardHeader title="Sessão" subtitle="Encerrar o acesso neste dispositivo" />
                <Button variant="danger" icon={LogOut} onClick={logout}>Sair da conta</Button>
              </Card>
            </div>
          )}
        </div>
      </div>

      <CategoryModal
        open={categoryModal.open}
        onClose={() => setCategoryModal({ open: false, category: null })}
        category={categoryModal.category}
        defaultKind={categoryKind}
        onSaved={() => { reloadCategories(true); window.dispatchEvent(new CustomEvent('cf:refresh')); }}
      />

      <ConfirmDialog
        open={Boolean(categoryDialog)}
        onClose={() => setCategoryDialog(null)}
        onConfirm={archiveCategory}
        loading={categoryWorking}
        danger
        title="Arquivar categoria"
        confirmLabel="Arquivar"
        message={`"${categoryDialog?.name || ''}" deixará de aparecer nas opções. Lançamentos antigos são mantidos. Você pode restaurá-la depois.`}
      />

      <ConfirmDialog
        open={Boolean(removeMember)}
        onClose={() => setRemoveMember(null)}
        onConfirm={doRemoveMember}
        loading={spaceWorking}
        danger
        title="Remover membro"
        confirmLabel="Remover"
        message={`${removeMember?.name || 'Este membro'} perderá o acesso a este espaço. As despesas e o histórico permanecem.`}
      />

      <ConfirmDialog
        open={demoConfirm}
        onClose={() => setDemoConfirm(false)}
        onConfirm={loadDemo}
        loading={spaceWorking}
        title="Adicionar dados de exemplo"
        confirmLabel="Adicionar"
        message="Serão criados lançamentos e contas de demonstração neste espaço. Seus dados atuais não serão apagados."
      />

      <ConfirmDialog
        open={Boolean(tokenDeleting)}
        onClose={() => setTokenDeleting(null)}
        onConfirm={deleteToken}
        loading={tokenWorking}
        danger
        title="Revogar token"
        confirmLabel="Revogar"
        message={`O token "${tokenDeleting?.name || ''}" deixará de funcionar imediatamente no Home Assistant.`}
      />

      <Modal
        open={tokenDialog}
        onClose={() => { setTokenDialog(false); setNewToken(''); }}
        title="Token criado"
        subtitle="Guarde este token em local seguro"
        size="md"
        footer={(
          <>
            <Button variant="ghost" onClick={() => { setTokenDialog(false); setNewToken(''); }}>Fechar</Button>
            <Button icon={Copy} onClick={async () => {
              const ok = await copyText(newToken);
              toast(ok ? 'Token copiado.' : 'Não foi possível copiar.', ok ? 'success' : 'error');
            }}>Copiar token</Button>
          </>
        )}
      >
        <div className="token-reveal">
          <div className="inline-note">
            <KeyRound size={17} />
            <span>Este token será exibido apenas uma vez. Cole-o no Home Assistant.</span>
          </div>
          <code>{newToken}</code>
          <p className="small-text muted">
            Envie no cabeçalho: <code>Authorization: Bearer {newToken}</code>
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(resetMember)}
        onClose={() => setResetMember(null)}
        onConfirm={doResetPassword}
        loading={spaceWorking}
        danger
        title="Redefinir senha do membro"
        confirmLabel="Gerar senha temporária"
        message={`${resetMember?.name || 'Este membro'} terá a senha substituída por uma temporária e será obrigado a criar uma nova no próximo login. As sessões abertas serão encerradas.`}
      />

      <Modal
        open={Boolean(resetResult)}
        onClose={() => setResetResult(null)}
        title="Senha temporária"
        subtitle={resetResult ? `Para ${resetResult.name}` : ''}
        size="md"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setResetResult(null)}>Fechar</Button>
            <Button icon={Copy} onClick={async () => {
              const ok = await copyText(resetResult?.temporaryPassword || '');
              toast(ok ? 'Senha copiada.' : 'Não foi possível copiar.', ok ? 'success' : 'error');
            }}>Copiar senha</Button>
          </>
        )}
      >
        <div className="token-reveal">
          <div className="inline-note">
            <KeyRound size={17} />
            <span>Entregue esta senha ao membro. Ela será exibida apenas uma vez e deverá ser trocada no próximo login.</span>
          </div>
          <code>{resetResult?.temporaryPassword}</code>
        </div>
      </Modal>

      <Modal
        open={Boolean(generatedCodes)}
        onClose={() => setGeneratedCodes(null)}
        title="Códigos de recuperação"
        subtitle="Guarde em local seguro — não serão exibidos novamente"
        size="md"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setGeneratedCodes(null)}>Fechar</Button>
            <Button icon={Copy} onClick={async () => {
              const ok = await copyText((generatedCodes || []).join('\n'));
              toast(ok ? 'Códigos copiados.' : 'Não foi possível copiar.', ok ? 'success' : 'error');
            }}>Copiar códigos</Button>
          </>
        )}
      >
        <div className="token-reveal">
          <div className="inline-note">
            <ShieldCheck size={17} />
            <span>Anote ou imprima. Cada código serve uma única vez para recuperar sua senha.</span>
          </div>
          <div className="recovery-code-grid">
            {(generatedCodes || []).map((code) => <code key={code}>{code}</code>)}
          </div>
        </div>
      </Modal>
    </div>
  );
}
