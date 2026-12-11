// Testes do agendamento (próxima execução e descrição em pt-BR).
import { describe, expect, it } from 'vitest';
import { describeSchedule, nextRun, parseTime } from '../schedule';
import type { Schedule } from '../types';

const daily: Schedule = { frequency: 'daily', time: '02:00', weekdays: [1, 2, 3, 4, 5], enabled: true, retention: 7 };

describe('parseTime', () => {
  it('aceita HH:MM válido', () => {
    expect(parseTime('02:00')).toEqual({ hours: 2, minutes: 0 });
    expect(parseTime('23:59')).toEqual({ hours: 23, minutes: 59 });
  });

  it('recusa inválidos', () => {
    expect(parseTime('24:00')).toBeNull();
    expect(parseTime('2:00')).toBeNull();
    expect(parseTime('')).toBeNull();
  });
});

describe('nextRun', () => {
  it('diário: hoje, se o horário ainda não passou', () => {
    const from = new Date(2026, 11, 11, 1, 0, 0); // 11/12 01:00 local
    const next = nextRun(daily, from);
    expect(next?.getDate()).toBe(11);
    expect(next?.getHours()).toBe(2);
    expect(next?.getMinutes()).toBe(0);
  });

  it('diário: amanhã, se o horário já passou', () => {
    const from = new Date(2026, 11, 11, 3, 0, 0); // 11/12 03:00 local
    const next = nextRun(daily, from);
    expect(next?.getDate()).toBe(12);
    expect(next?.getHours()).toBe(2);
  });

  it('semanal: pula para o próximo dia permitido', () => {
    // 11/12/2026 é sexta-feira.
    const weekly: Schedule = { ...daily, frequency: 'weekly', weekdays: [1] }; // só segunda
    const from = new Date(2026, 11, 11, 1, 0, 0);
    const next = nextRun(weekly, from);
    expect(next?.getDay()).toBe(1); // segunda
    expect(next?.getDate()).toBe(14);
  });

  it('desligado não tem próxima execução', () => {
    expect(nextRun({ ...daily, enabled: false })).toBeNull();
    expect(nextRun({ ...daily, frequency: 'disabled' })).toBeNull();
  });

  it('horário inválido não tem próxima execução', () => {
    expect(nextRun({ ...daily, time: '99:99' })).toBeNull();
  });
});

describe('describeSchedule', () => {
  it('descreve o diário em pt-BR', () => {
    expect(describeSchedule(daily)).toBe('Todo dia às 02:00.');
  });

  it('descreve o semanal com os dias', () => {
    const weekly: Schedule = { ...daily, frequency: 'weekly', weekdays: [1, 5] };
    expect(describeSchedule(weekly)).toBe('Toda semana (segunda, sexta) às 02:00.');
  });

  it('descreve o desligado', () => {
    expect(describeSchedule({ ...daily, enabled: false })).toMatch(/desligado/);
  });
});
