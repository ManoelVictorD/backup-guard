// Backup Guard — agendamento: quando roda o próximo backup.
//
// O agendamento é local e explícito: frequência (diária/semanal),
// horário (HH:MM, hora local) e dias da semana. O cálculo usa a hora
// local do computador — o backup roda quando o app está aberto; se o
// computador estava desligado no horário, o próximo horário válido é o
// seguinte (o app avisa que houve um backup perdido, nunca inventa que
// rodou).

import type { Schedule } from './types';

export function parseTime(time: string): { hours: number; minutes: number } | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

/** Próxima execução a partir de `from` (padrão: agora). */
export function nextRun(schedule: Schedule, from: Date = new Date()): Date | null {
  if (!schedule.enabled || schedule.frequency === 'disabled') return null;
  const parsed = parseTime(schedule.time);
  if (!parsed) return null;
  const { hours, minutes } = parsed;

  const candidate = new Date(from);
  candidate.setSeconds(0, 0);
  candidate.setHours(hours, minutes, 0, 0);
  // Se o horário de hoje já passou, começa a procurar a partir de amanhã.
  if (candidate.getTime() <= from.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }

  if (schedule.frequency === 'daily') return candidate;

  // Semanal: avança até cair num dia da semana permitido.
  const weekdays = schedule.weekdays.length > 0 ? schedule.weekdays : [0, 1, 2, 3, 4, 5, 6];
  for (let i = 0; i < 8; i += 1) {
    if (weekdays.includes(candidate.getDay())) return candidate;
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate;
}

/** Descrição em pt-BR do agendamento, para a interface. */
export function describeSchedule(schedule: Schedule): string {
  if (!schedule.enabled || schedule.frequency === 'disabled') {
    return 'Agendamento desligado — os backups só rodam quando você pedir.';
  }
  const dayNames = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  if (schedule.frequency === 'daily') {
    return `Todo dia às ${schedule.time}.`;
  }
  const days = schedule.weekdays.length > 0
    ? schedule.weekdays.map((d) => dayNames[d]).join(', ')
    : 'todos os dias';
  return `Toda semana (${days}) às ${schedule.time}.`;
}
