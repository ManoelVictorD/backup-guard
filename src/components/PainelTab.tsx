// Aba Painel: criar/abrir o cofre, resumo e histórico de execuções.
// Extraída de App.tsx (auditoria 17/12/2026) sem mudar comportamento/visual.
import { PasswordMeter } from './PasswordMeter';
import type { DesktopSummary, Tab } from './types';
import type { DemoVault } from '../lib/demo';
import { formatBytes, formatDateTime } from '../lib/format';
import { describeSchedule } from '../lib/schedule';
import type { Manifest, RunRecord, Schedule } from '../lib/types';

export interface PainelTabProps {
  isDesktop: boolean;
  busy: boolean;
  vaultOpen: boolean;
  demoVault: DemoVault | null;
  demoName: string;
  setDemoName: (value: string) => void;
  demoPasswordValue: string;
  setDemoPasswordValue: (value: string) => void;
  desktop: DesktopSummary | null;
  desktopName: string;
  setDesktopName: (value: string) => void;
  desktopSource: string;
  setDesktopSource: (value: string) => void;
  desktopVaultDir: string;
  setDesktopVaultDir: (value: string) => void;
  desktopPassword: string;
  setDesktopPassword: (value: string) => void;
  versions: Manifest[];
  runs: RunRecord[];
  latestVersion: number | null;
  nextDue: Date | null;
  schedule: Schedule;
  createDemoVault: () => Promise<void>;
  createDesktopVault: () => Promise<void>;
  openDesktopVault: () => Promise<void>;
  pickFolder: (setter: (value: string) => void) => Promise<void>;
  runDemoBackup: () => Promise<void>;
  runDesktopBackup: () => Promise<void>;
  simulateEdit: () => void;
  setTab: (tab: Tab) => void;
}

export function PainelTab(props: PainelTabProps) {
  const { isDesktop, busy, vaultOpen, demoVault, demoName, setDemoName, demoPasswordValue, setDemoPasswordValue, desktop, desktopName, setDesktopName, desktopSource, setDesktopSource, desktopVaultDir, setDesktopVaultDir, desktopPassword, setDesktopPassword, versions, runs, latestVersion, nextDue, schedule, createDemoVault, createDesktopVault, openDesktopVault, pickFolder, runDemoBackup, runDesktopBackup, simulateEdit, setTab } = props;
  return (
  <div className="painel-grid">
    {!vaultOpen && (
      <section className="hero">
        <h1>Backup manual ou pago; quando precisa, não existe.</h1>
        <p>
          O Backup Guard cifra tudo com AES-256-GCM, guarda versões, roda backup
          incremental e agendado, e restaura com verificação de integridade — 100%
          local, grátis, sem conta e sem nuvem. Se a senha for perdida, nem o autor
          do programa abre o backup: é assim que tem que ser.
        </p>
        <div className="actions">
          <button type="button" className="btn btn-amber" onClick={() => setTab('seguranca')}>
            Como ele protege
          </button>
        </div>
      </section>
    )}

    {!vaultOpen && !isDesktop && (
      <section className="card" aria-label="Criar cofre de demonstração">
        {/* O <form> existe por um motivo técnico: o Chrome emite uma
            mensagem no console ("Password field is not contained in a
            form") para campo de senha fora de formulário — e a
            baseline A39 exige console totalmente silencioso. O
            submit é interceptado; o botão continua type="button". */}
        <form onSubmit={(e) => e.preventDefault()}>
        <h2>Criar o cofre de demonstração</h2>
        <p className="muted">
          A demonstração usa uma pasta virtual com 4 arquivos de exemplo. A senha já
          vem preenchida com uma senha forte gerada na hora — troque se quiser.
        </p>
        <div className="field">
          <label htmlFor="demo-name">Nome do cofre</label>
          {/* autoComplete="username": o Chrome exige autocomplete no
              campo de texto que antecede a senha no mesmo formulário
              (A39 — sem ele, emite "[DOM] Input elements should have
              autocomplete attributes" no console). */}
          <input id="demo-name" autoComplete="username" value={demoName} onChange={(e) => setDemoName(e.target.value)} maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor="demo-password">Senha do cofre (mínimo 12 caracteres)</label>
          <input
            id="demo-password"
            type="password"
            value={demoPasswordValue}
            onChange={(e) => setDemoPasswordValue(e.target.value)}
            autoComplete="new-password"
          />
          <PasswordMeter password={demoPasswordValue} />
          <span className="hint">Sem essa senha ninguém abre o backup — guarde-a num gerenciador de senhas.</span>
        </div>
        <button
          type="button"
          className="btn btn-amber"
          data-testid="criar-cofre-demo"
          disabled={busy || demoPasswordValue.length < 12}
          onClick={() => void createDemoVault()}
        >
          Criar cofre de demonstração
        </button>
        </form>
      </section>
    )}

    {!vaultOpen && isDesktop && (
      <section className="card" aria-label="Abrir ou criar cofre">
        {/* Mesmo motivo do <form> da seção de demonstração: campo de
            senha fora de formulário gera mensagem no console do
            Chrome (A39). Submit interceptado; botões type="button". */}
        <form onSubmit={(e) => e.preventDefault()}>
        <h2>Abrir ou criar um cofre</h2>
        <p className="muted">
          O cofre é uma pasta no seu computador. Tudo dentro dela é cifrado; a pasta
          de origem é o que vai ser copiado para o cofre.
        </p>
        <div className="field">
          <label htmlFor="desktop-name">Nome do cofre</label>
          {/* autoComplete="username": mesmo motivo do campo da demo
              (A39 — o Chrome exige autocomplete no texto que antecede
              a senha no formulário). */}
          <input id="desktop-name" autoComplete="username" value={desktopName} onChange={(e) => setDesktopName(e.target.value)} maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor="desktop-source">Pasta de origem (o que será copiado)</label>
          <input id="desktop-source" value={desktopSource} readOnly placeholder="Clique em Escolher…" />
          <div>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => void pickFolder(setDesktopSource)}>
              Escolher…
            </button>
          </div>
        </div>
        <div className="field">
          <label htmlFor="desktop-vault">Pasta do cofre (onde fica o backup cifrado)</label>
          <input id="desktop-vault" value={desktopVaultDir} readOnly placeholder="Clique em Escolher…" />
          <div>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => void pickFolder(setDesktopVaultDir)}>
              Escolher…
            </button>
          </div>
          <span className="hint">A pasta do cofre precisa estar vazia para criar um cofre novo.</span>
        </div>
        <div className="field">
          <label htmlFor="desktop-password">Senha do cofre (mínimo 12 caracteres)</label>
          <input
            id="desktop-password"
            type="password"
            value={desktopPassword}
            onChange={(e) => setDesktopPassword(e.target.value)}
            autoComplete="new-password"
          />
          <PasswordMeter password={desktopPassword} />
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-amber" disabled={busy || desktopPassword.length < 12} onClick={() => void createDesktopVault()}>
            Criar cofre novo
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy || desktopPassword.length < 12} onClick={() => void openDesktopVault()}>
            Abrir cofre existente
          </button>
        </div>
        </form>
      </section>
    )}

    {vaultOpen && (
      <>
        <section className="kpis" aria-label="Resumo do cofre">
          <div className="kpi">
            <div className="value">{versions.length}</div>
            <div className="label">Versões guardadas</div>
          </div>
          <div className="kpi">
            <div className="value">{latestVersion ?? '—'}</div>
            <div className="label">Última versão</div>
          </div>
          <div className="kpi">
            <div className="value">{runs.filter((r) => r.ok).length}</div>
            <div className="label">Backups concluídos</div>
          </div>
          <div className="kpi">
            <div className="value">{nextDue ? formatDateTime(nextDue.toISOString()) : '—'}</div>
            <div className="label">Próximo backup agendado</div>
          </div>
        </section>

        <section className="card">
          <h2>
            {isDesktop ? `Cofre: ${desktop?.name}` : `Cofre de demonstração: ${demoVault?.name}`}
          </h2>
          <p className="muted">
            {isDesktop
              ? `Origem: ${desktop?.sourceDir ?? ''}`
              : 'Pasta virtual com arquivos de exemplo — edite na aba Arquivos e rode o backup.'}
          </p>
          <p className="muted">
            Agendamento: {describeSchedule(schedule)}
            {nextDue ? ` Próximo: ${formatDateTime(nextDue.toISOString())}.` : ''}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-amber"
              data-testid="fazer-backup"
              disabled={busy}
              onClick={() => void (isDesktop ? runDesktopBackup() : runDemoBackup())}
            >
              Fazer backup agora
            </button>
            {!isDesktop && (
              <button type="button" className="btn btn-ghost" data-testid="simular-edicao" disabled={busy} onClick={simulateEdit}>
                Simular edição de um arquivo
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => setTab('versoes')}>
              Ver versões
            </button>
          </div>
        </section>

        {runs.length > 0 && (
          <section className="card">
            <h2>Histórico de execuções</h2>
            <table className="table">
              <thead>
                <tr>
                  <th>Versão</th>
                  <th>Tipo</th>
                  <th>Quando</th>
                  <th>Novos</th>
                  <th>Alterados</th>
                  <th>Sem mudança</th>
                  <th>Excluídos</th>
                  <th>Cifrado</th>
                </tr>
              </thead>
              <tbody>
                {[...runs].reverse().map((run) => (
                  <tr key={run.id}>
                    <td>v{run.version}</td>
                    <td>
                      <span className={run.kind === 'full' ? 'badge badge-full' : 'badge badge-incremental'}>
                        {run.kind === 'full' ? 'Completo' : 'Incremental'}
                      </span>
                    </td>
                    <td>{formatDateTime(run.startedAt)}</td>
                    <td>{run.filesNew}</td>
                    <td>{run.filesChanged}</td>
                    <td>{run.filesUnchanged}</td>
                    <td>{run.filesDeleted}</td>
                    <td>{formatBytes(run.bytesNew)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </>
    )}
    {!vaultOpen && (
      <section className="card painel-passos" aria-label="Como funciona">
        <h2>Como funciona, em três passos</h2>
        <ol className="passos-lista">
          <li><strong>1 · Crie o cofre</strong><span>Uma senha forte cifra tudo com AES-256-GCM, só nesta máquina.</span></li>
          <li><strong>2 · Rode o backup</strong><span>Incremental: só o que mudou entra, com versões guardadas.</span></li>
          <li><strong>3 · Restaure e confira</strong><span>A restauração verifica a integridade arquivo a arquivo.</span></li>
        </ol>
      </section>
    )}
  </div>
  );
}
