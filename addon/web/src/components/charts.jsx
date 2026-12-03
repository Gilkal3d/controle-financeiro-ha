import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart,
  Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { brl, compactBrl, formatDate, pct } from '../lib/format';
import { EmptyState } from './ui';
import { ChartPie } from './icons';

const axisStyle = {
  fontSize: 11,
  fill: 'var(--muted)',
  fontFamily: 'inherit'
};

function TooltipBox({ active, payload, label, labelFormatter }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <strong>{labelFormatter ? labelFormatter(label, payload) : label}</strong>
      {payload.map((entry) => (
        <div key={entry.dataKey || entry.name} className="chart-tooltip-row">
          <span className="chart-tooltip-dot" style={{ background: entry.color || entry.fill }} />
          <span>{entry.name}</span>
          <b>{brl(entry.value)}</b>
        </div>
      ))}
    </div>
  );
}

export function CashflowChart({ data = [], height = 280 }) {
  if (!data.length) {
    return <EmptyState icon={ChartPie} title="Sem histórico ainda" description="Adicione lançamentos para visualizar a evolução." compact />;
  }
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="netLine" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F6C453" stopOpacity={0.9} />
              <stop offset="100%" stopColor="#F6C453" stopOpacity={0.2} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 6" vertical={false} />
          <XAxis dataKey="label" tick={axisStyle} axisLine={false} tickLine={false} dy={8} />
          <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={compactBrl} width={68} />
          <Tooltip content={<TooltipBox labelFormatter={(l) => `Mês de ${l}`} />} cursor={{ fill: 'var(--surface-hover)' }} />
          <Bar dataKey="income" name="Receitas" fill="#1F9D6B" radius={[5, 5, 0, 0]} maxBarSize={18} />
          <Bar dataKey="expense" name="Despesas" fill="#E06C5A" radius={[5, 5, 0, 0]} maxBarSize={18} />
          <Line type="monotone" dataKey="net" name="Saldo" stroke="#F6C453" strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryDonut({ data = [], total = 0, height = 260, showLegend = true, onSelect }) {
  const filtered = data.filter((d) => d.total > 0);
  if (!filtered.length) {
    return <EmptyState icon={ChartPie} title="Sem despesas no período" description="As categorias aparecem aqui." compact />;
  }
  return (
    <div className="donut-wrap" style={{ minHeight: height }}>
      <div style={{ width: '100%', height }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie
              data={filtered}
              dataKey="total"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius="62%"
              outerRadius="88%"
              paddingAngle={2}
              stroke="var(--surface)"
              strokeWidth={2}
              onClick={(entry) => onSelect?.(entry)}
            >
              {filtered.map((entry) => <Cell key={entry.id || entry.name} fill={entry.color} />)}
            </Pie>
            <Tooltip content={<TooltipBox />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="donut-center">
        <span>Total</span>
        <strong>{brl(total)}</strong>
      </div>
      {showLegend && (
        <div className="donut-legend">
          {filtered.slice(0, 6).map((item) => (
            <button
              type="button"
              key={item.id || item.name}
              className="donut-legend-item"
              onClick={() => onSelect?.(item)}
            >
              <i style={{ background: item.color }} />
              <span>{item.name}</span>
              <b>{pct((item.total / (total || 1)) * 100)}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function DailyChart({ data = [], height = 220 }) {
  if (!data.length) {
    return <EmptyState icon={ChartPie} title="Sem movimentações diárias" description="Adicione despesas e ganhos para ver o fluxo do mês." compact />;
  }
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id="dailyExpense" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#E06C5A" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#E06C5A" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="dailyIncome" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1F9D6B" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#1F9D6B" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 6" vertical={false} />
          <XAxis dataKey="date" tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={(v) => formatDate(v, { year: false })} dy={8} minTickGap={28} />
          <YAxis tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={compactBrl} width={68} />
          <Tooltip content={<TooltipBox labelFormatter={(l) => formatDate(l)} />} />
          <Area type="monotone" dataKey="expense" name="Despesas" stroke="#E06C5A" fill="url(#dailyExpense)" strokeWidth={2} />
          <Area type="monotone" dataKey="income" name="Receitas" stroke="#1F9D6B" fill="url(#dailyIncome)" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MemberBars({ data = [], height = 220 }) {
  if (!data.length) {
    return <EmptyState icon={ChartPie} title="Sem despesas compartilhadas" description="Divida um lançamento para ver a participação de cada pessoa." compact />;
  }
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 6" horizontal={false} />
          <XAxis type="number" tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={compactBrl} />
          <YAxis type="category" dataKey="name" tick={axisStyle} axisLine={false} tickLine={false} width={84} />
          <Tooltip content={<TooltipBox />} cursor={{ fill: 'var(--surface-hover)' }} />
          <Bar dataKey="total" name="Parte" radius={[0, 6, 6, 0]} maxBarSize={22}>
            {data.map((entry) => <Cell key={entry.id} fill={entry.avatarColor || '#1F9D6B'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AccountBars({ data = [], height = 220 }) {
  if (!data.length) {
    return <EmptyState icon={ChartPie} title="Sem gastos por conta" description="Os cartões e contas aparecem aqui." compact />;
  }
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 6" horizontal={false} />
          <XAxis type="number" tick={axisStyle} axisLine={false} tickLine={false} tickFormatter={compactBrl} />
          <YAxis type="category" dataKey="name" tick={axisStyle} axisLine={false} tickLine={false} width={104} />
          <Tooltip content={<TooltipBox />} cursor={{ fill: 'var(--surface-hover)' }} />
          <Bar dataKey="total" name="Gasto" radius={[0, 6, 6, 0]} maxBarSize={22}>
            {data.map((entry) => <Cell key={entry.id} fill={entry.color} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
