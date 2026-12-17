// Aba Agendamento: frequência, horário, dias, retenção e chaveiro (desktop).
// Extraída de App.tsx (auditoria 17/12/2026) sem mudar comportamento/visual.
import type { DesktopSummary } from './types';
import { formatDateTime } from '../lib/format';
import { describeSchedule } from '../lib/schedule';
import type { Schedule } from '../lib/types';

export interface AgendamentoTabProps {
  isDesktop: boolean;
  busy: boolean;
  desktop: DesktopSummary | null;
  schedule: Schedule;
  setSchedule: (schedule: Schedule) => void;
  nextDue: Date | null;
  saveDesktopSchedule: () => Promise<void>;
  storeDesktopPassword: () => Promise<void>;
}

export function AgendamentoTab(props: AgendamentoTabProps) {
  const { isDesktop, busy, desktop, schedule, setSchedule, nextDue, saveDesktopSchedule, storeDesktopPassword } = props;
  return (
  <section className="card">
    <h2>Agendamento do backup</h2>
    <p className="muted">
      O backup roda sozinho no horário, sem você lembrar. No desktop, ele roda quando o
      app está aberto; com a senha guardada no chaveiro do sistema, roda mesmo com o app
      fechado. Na demonstração, o agendamento é só uma simulação — nada é agendado de
      verdade no navegador.
    </p>
    <div className="field">
      <label htmlFor="sched-enabled">
        <input
          id="sched-enabled"
          type="checkbox"
          checked={schedule.enabled}
          onChange={(e) => setSchedule({ ...schedule, enabled: e.target.checked })}
          style={{ width: 'auto', marginRight: 8 }}
        />
        Backup agendado ativado
      </label>
    </div>
    <div className="grid-2">
      <div className="field">
        <label htmlFor="sched-freq">Frequência</label>
        <select
          id="sched-freq"
          value={schedule.frequency}
          onChange={(e) => setSchedule({ ...schedule, frequency: e.target.value as Schedule['frequency'] })}
        >
          <option value="daily">Todo dia</option>
          <option value="weekly">Toda semana</option>
          <option value="disabled">Desligado</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="sched-time">Horário (hh:mm, 24h)</label>
        <input
          id="sched-time"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="hh:mm"
          maxLength={5}
          aria-label="Horário em hh:mm (24 horas)"
          value={schedule.time}
          onChange={(e) => {
            const digitos = e.target.value.replace(/\D/g, '').slice(0, 4);
            const texto = [digitos.slice(0, 2), digitos.slice(2)].filter(Boolean).join(':');
            setSchedule({ ...schedule, time: texto });
          }}
          onBlur={() => {
            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) {
              setSchedule({ ...schedule, time: '02:00' });
            }
          }}
        />
      </div>
    </div>
    {schedule.frequency === 'weekly' && (
      <div className="field">
        <span className="small muted">Dias da semana</span>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((label, day) => (
            <label key={day} className="small" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={schedule.weekdays.includes(day)}
                onChange={(e) => {
                  const weekdays = e.target.checked
                    ? [...schedule.weekdays, day]
                    : schedule.weekdays.filter((d) => d !== day);
                  setSchedule({ ...schedule, weekdays });
                }}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
    )}
    <div className="field">
      <label htmlFor="sched-retention">Retenção — quantas versões guardar (1–365)</label>
      <input
        id="sched-retention"
        type="number"
        min={1}
        max={365}
        value={schedule.retention}
        onChange={(e) => setSchedule({ ...schedule, retention: Number(e.target.value) || 7 })}
      />
      <span className="hint">Versões mais antigas são apagadas automaticamente depois do backup.</span>
    </div>
    <p className="muted">{describeSchedule(schedule)}</p>
    {nextDue && <p className="muted">Próxima execução: {formatDateTime(nextDue.toISOString())}.</p>}
    {isDesktop && desktop ? (
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" className="btn" disabled={busy} onClick={() => void saveDesktopSchedule()}>
          Salvar agendamento
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void storeDesktopPassword()}>
          Guardar senha no chaveiro (backup com app fechado)
        </button>
      </div>
    ) : (
      <p className="small muted">
        Na demonstração web não há agendamento real: o navegador não roda sozinho às 2h
        da manhã. No app de desktop, este mesmo formulário liga o agendador local.
      </p>
    )}
  </section>
  );
}
