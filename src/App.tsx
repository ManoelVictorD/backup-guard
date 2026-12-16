// Backup Guard — interface (React).
//
// Dois modos, um só app:
// - DEMO WEB (GitHub Pages): cofre virtual em memória, mesmo motor de
//   criptografia do desktop. Qualquer pessoa testa o fluxo completo sem
//   instalar nada.
// - DESKTOP (Electron): cofre real em disco, pastas escolhidas pelo
//   usuário, agendamento com a senha no chaveiro do sistema.
//
// A interface nunca mostra a senha em log nem em tela depois de digitada
// (só no campo de senha), e nunca exibe caminho interno em mensagem de
// erro — os erros do domínio já nascem seguros para exibir (A8).

import { useEffect, useMemo, useState } from 'react';
import { PasswordMeter } from './components/PasswordMeter';
import { DemoVault } from './lib/demo';
import { formatBytes, formatDateTime } from './lib/format';
import { describeSchedule, nextRun } from './lib/schedule';
import type { Manifest, RunRecord, Schedule } from './lib/types';

type Tab = 'painel' | 'arquivos' | 'versoes' | 'agendamento' | 'seguranca';

interface DesktopSummary {
  name: string;
  vaultDir: string;
  sourceDir: string;
  versions: number[];
  latestVersion: number | null;
  schedule: Schedule;
  runs: RunRecord[];
  keychainAvailable: boolean;
}

function demoPassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#$%&*';
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Ocorreu um erro inesperado.';
}

export default function App() {
  const isDesktop = typeof window !== 'undefined' && 'backupGuard' in window;
  const [tab, setTab] = useState<Tab>('painel');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // ---- Demo web ----
  const [demoVault, setDemoVault] = useState<DemoVault | null>(null);
  const [demoPasswordValue, setDemoPasswordValue] = useState(() => demoPassword());
  const [demoName, setDemoName] = useState('Meus documentos');
  const [demoVersions, setDemoVersions] = useState<Manifest[]>([]);
  const [demoRuns, setDemoRuns] = useState<RunRecord[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [fileContent, setFileContent] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [verifyResult, setVerifyResult] = useState<{ version: number; problems: { path: string; problem: string }[] } | null>(null);
  const [restored, setRestored] = useState<Map<string, string> | null>(null);
  const [restoredVersion, setRestoredVersion] = useState<number | null>(null);
  const [demoSchedule, setDemoSchedule] = useState<Schedule>({
    frequency: 'daily',
    time: '02:00',
    weekdays: [1, 2, 3, 4, 5],
    enabled: true,
    retention: 7,
  });

  // ---- Desktop ----
  const [desktop, setDesktop] = useState<DesktopSummary | null>(null);
  const [desktopName, setDesktopName] = useState('Meus documentos');
  const [desktopSource, setDesktopSource] = useState('');
  const [desktopVaultDir, setDesktopVaultDir] = useState('');
  const [desktopPassword, setDesktopPassword] = useState('');
  const [desktopManifests, setDesktopManifests] = useState<Manifest[]>([]);
  const [desktopSchedule, setDesktopSchedule] = useState<Schedule>({
    frequency: 'daily',
    time: '02:00',
    weekdays: [1, 2, 3, 4, 5],
    enabled: false,
    retention: 7,
  });

  const versions = isDesktop ? desktopManifests : demoVersions;
  const runs = isDesktop ? desktop?.runs ?? [] : demoRuns;
  const latestVersion = versions.length > 0 ? versions[versions.length - 1].version : null;
  const nextDue = useMemo(() => {
    const schedule = isDesktop ? desktopSchedule : demoSchedule;
    return nextRun(schedule);
  }, [isDesktop, desktopSchedule, demoSchedule]);

  useEffect(() => {
    if (!isDesktop) return;
    setDesktopSchedule(desktop?.schedule ?? {
      frequency: 'daily', time: '02:00', weekdays: [1, 2, 3, 4, 5], enabled: false, retention: 7,
    });
  }, [desktop, isDesktop]);

  function clearMessages() {
    setError('');
    setNotice('');
  }

  // ---------- Demo web: criar cofre ----------
  async function createDemoVault() {
    clearMessages();
    setBusy(true);
    try {
      const vault = new DemoVault(demoName.trim() || 'Meus documentos');
      await vault.unlock(demoPasswordValue);
      vault.seed();
      setDemoVault(vault);
      setDemoVersions([]);
      setDemoRuns([]);
      setVerifyResult(null);
      setRestored(null);
      setNotice('Cofre de demonstração criado e destravado. Os arquivos de exemplo já estão na pasta virtual — rode o primeiro backup.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function runDemoBackup() {
    if (!demoVault) return;
    clearMessages();
    setBusy(true);
    try {
      const run = await demoVault.runBackup();
      setDemoVersions(demoVault.versions);
      setDemoRuns(demoVault.history);
      setNotice(
        run.kind === 'full'
          ? `Backup completo (versão ${run.version}): ${run.filesNew} arquivo(s) cifrado(s), ${formatBytes(run.bytesNew)}.`
          : `Backup incremental (versão ${run.version}): ${run.filesChanged} alterado(s), ${run.filesNew} novo(s), ${run.filesUnchanged} sem mudança — só o que mudou foi cifrado de novo.`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function simulateEdit() {
    if (!demoVault) return;
    clearMessages();
    const file = demoVault.listFiles().find((f) => f.path === 'documentos/notas-da-reuniao.txt');
    if (!file) return;
    const text = new TextDecoder().decode(file.content);
    demoVault.setFile(file.path, `${text}- Pagar o contador até dia 10\n`);
    setNotice('Arquivo editado na pasta virtual: "documentos/notas-da-reuniao.txt" ganhou uma linha. Rode o backup de novo e veja o incremental pegar só ele.');
  }

  async function verifyDemoVersion(version: number) {
    if (!demoVault) return;
    clearMessages();
    setBusy(true);
    try {
      const problems = await demoVault.verifyVersion(version);
      setVerifyResult({ version, problems });
      setNotice(
        problems.length === 0
          ? `Versão ${version}: integridade OK — todos os arquivos decifrados e com o hash conferido.`
          : `Versão ${version}: ${problems.length} problema(s) de integridade detectado(s) — o backup NÃO é confiável.`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function tamperDemo(version: number) {
    if (!demoVault) return;
    clearMessages();
    const path = demoVault.tamperBlob(version);
    if (path) {
      setNotice(`Ataque simulado: um byte do blob cifrado de "${path}" foi alterado. Agora clique em "Verificar integridade" na versão ${version} e veja o app detectar.`);
    } else {
      setError('Não foi possível simular a adulteração nesta versão.');
    }
  }

  async function restoreDemoVersion(version: number) {
    if (!demoVault) return;
    clearMessages();
    setBusy(true);
    try {
      const files = await demoVault.restoreVersion(version);
      setRestored(files);
      setRestoredVersion(version);
      setNotice(`Versão ${version} restaurada com verificação: ${files.size} arquivo(s) decifrados e com o hash conferido.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function saveEditedFile() {
    if (!demoVault || !selectedFile) return;
    demoVault.setFile(selectedFile, fileContent);
    setNotice(`"${selectedFile}" atualizado na pasta virtual. Rode o backup para gravar a mudança.`);
  }

  function addDemoFile() {
    if (!demoVault) return;
    const path = newFilePath.trim();
    if (!path) {
      setError('Informe o caminho do arquivo novo, ex.: documentos/recibo.txt.');
      return;
    }
    clearMessages();
    try {
      demoVault.setFile(path, 'Conteúdo novo — edite na aba Arquivos.\n');
      setNewFilePath('');
      setNotice(`Arquivo "${path}" criado na pasta virtual.`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  // ---------- Desktop: abrir/criar cofre ----------
  async function pickFolder(setter: (value: string) => void) {
    try {
      const folder = await window.backupGuard.openFolderDialog();
      if (folder) setter(folder);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function refreshDesktop(vaultDir: string) {
    const summary = await window.backupGuard.getVault(vaultDir);
    if (summary) {
      setDesktop({
        name: summary.header.name,
        vaultDir,
        sourceDir: summary.sourceDir,
        versions: summary.versions,
        latestVersion: summary.latestVersion,
        schedule: summary.schedule,
        runs: summary.runs,
        keychainAvailable: summary.keychainAvailable,
      });
      setDesktopSchedule(summary.schedule);
    }
    setDesktopManifests(await window.backupGuard.listManifests(vaultDir));
  }

  async function createDesktopVault() {
    clearMessages();
    setBusy(true);
    try {
      if (!desktopSource || !desktopVaultDir) {
        setError('Escolha a pasta de origem e a pasta do cofre.');
        return;
      }
      await window.backupGuard.createVault({
        name: desktopName.trim() || 'Meus documentos',
        sourceDir: desktopSource,
        vaultDir: desktopVaultDir,
        password: desktopPassword,
      });
      const summary = await window.backupGuard.openVault({
        vaultDir: desktopVaultDir,
        password: desktopPassword,
        sourceDir: desktopSource,
      });
      setDesktop({
        name: summary.header.name,
        vaultDir: desktopVaultDir,
        sourceDir: summary.sourceDir,
        versions: summary.versions,
        latestVersion: summary.latestVersion,
        schedule: summary.schedule,
        runs: summary.runs,
        keychainAvailable: summary.keychainAvailable,
      });
      setNotice('Cofre criado e aberto. Rode o primeiro backup.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function openDesktopVault() {
    clearMessages();
    setBusy(true);
    try {
      if (!desktopSource || !desktopVaultDir) {
        setError('Escolha a pasta de origem e a pasta do cofre.');
        return;
      }
      const summary = await window.backupGuard.openVault({
        vaultDir: desktopVaultDir,
        password: desktopPassword,
        sourceDir: desktopSource,
      });
      setDesktop({
        name: summary.header.name,
        vaultDir: desktopVaultDir,
        sourceDir: summary.sourceDir,
        versions: summary.versions,
        latestVersion: summary.latestVersion,
        schedule: summary.schedule,
        runs: summary.runs,
        keychainAvailable: summary.keychainAvailable,
      });
      setDesktopManifests(await window.backupGuard.listManifests(desktopVaultDir));
      setNotice('Cofre aberto. A senha está só na memória — fechar o cofre apaga a senha.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function runDesktopBackup() {
    if (!desktop) return;
    clearMessages();
    setBusy(true);
    try {
      const run = await window.backupGuard.runBackup(desktop.vaultDir);
      await refreshDesktop(desktop.vaultDir);
      setNotice(
        run.kind === 'full'
          ? `Backup completo (versão ${run.version}): ${run.filesNew} arquivo(s) cifrado(s), ${formatBytes(run.bytesNew)}.`
          : `Backup incremental (versão ${run.version}): ${run.filesChanged} alterado(s), ${run.filesNew} novo(s), ${run.filesUnchanged} sem mudança.`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function verifyDesktopVersion(version: number) {
    if (!desktop) return;
    clearMessages();
    setBusy(true);
    try {
      const problems = await window.backupGuard.verifyVersion(desktop.vaultDir, version);
      setVerifyResult({ version, problems });
      setNotice(
        problems.length === 0
          ? `Versão ${version}: integridade OK.`
          : `Versão ${version}: ${problems.length} problema(s) de integridade detectado(s).`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function restoreDesktopVersion(version: number) {
    if (!desktop) return;
    clearMessages();
    try {
      const target = await window.backupGuard.openFolderDialog();
      if (!target) return;
      setBusy(true);
      const result = await window.backupGuard.restoreVersion({
        vaultDir: desktop.vaultDir,
        version,
        targetDir: target,
        overwrite: false,
      });
      setNotice(`Versão ${version} restaurada: ${result.filesRestored} arquivo(s), ${formatBytes(result.bytesRestored)} — todos com o hash conferido.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveDesktopSchedule() {
    if (!desktop) return;
    clearMessages();
    setBusy(true);
    try {
      const saved = await window.backupGuard.setSchedule(desktop.vaultDir, desktopSchedule);
      setDesktopSchedule(saved);
      setNotice(
        saved.enabled
          ? `Agendamento salvo: ${describeSchedule(saved)}`
          : 'Agendamento desligado.',
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function storeDesktopPassword() {
    if (!desktop) return;
    clearMessages();
    try {
      const ok = await window.backupGuard.storeSchedulePassword(desktop.vaultDir, desktopPassword);
      setNotice(
        ok
          ? 'Senha guardada no chaveiro do sistema — o backup agendado roda mesmo com o app fechado.'
          : 'O chaveiro do sistema não está disponível neste computador — o agendamento só roda com o app aberto e o cofre destravado.',
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const demoFiles = demoVault ? demoVault.listFiles() : [];
  const vaultOpen = isDesktop ? desktop !== null : demoVault !== null;
  const schedule = isDesktop ? desktopSchedule : demoSchedule;
  const setSchedule = isDesktop ? setDesktopSchedule : setDemoSchedule;

  const tabs: Array<{ id: Tab; label: string; disabled: boolean }> = [
    { id: 'painel', label: 'Painel', disabled: false },
    { id: 'arquivos', label: 'Arquivos', disabled: !vaultOpen },
    { id: 'versoes', label: 'Versões e restauração', disabled: !vaultOpen },
    { id: 'agendamento', label: 'Agendamento', disabled: !vaultOpen },
    { id: 'seguranca', label: 'Como protege', disabled: false },
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">B</span>
          <div>
            <div className="brand-name">Backup Guard</div>
            <div className="brand-tag">Seu backup existe quando você precisa dele</div>
          </div>
        </div>
        <div className="spacer" />
        <span className="mode-badge">{isDesktop ? 'App de desktop' : 'Demonstração web — nada sai do navegador'}</span>
      </header>

      <nav className="tabs" aria-label="Seções do app">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-selected={tab === t.id}
            disabled={t.disabled}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="main">
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="alert alert-ok" role="status">
            {notice}
          </div>
        )}

        {tab === 'painel' && (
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
        )}

        {tab === 'arquivos' && vaultOpen && (
          <>
            {!isDesktop && demoVault && (
              <section className="card">
                <h2>Arquivos da pasta virtual</h2>
                <p className="muted">Clique num arquivo para ver e editar o conteúdo. A edição só entra no backup quando você rodar o próximo.</p>
                <ul className="file-list">
                  {demoFiles.map((file) => (
                    <li key={file.path}>
                      <span className="path mono">{file.path}</span>
                      <span className="muted small">{formatBytes(file.content.length)}</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={() => {
                          setSelectedFile(file.path);
                          setFileContent(new TextDecoder().decode(file.content));
                        }}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-small"
                        onClick={() => {
                          demoVault.removeFile(file.path);
                          if (selectedFile === file.path) setSelectedFile('');
                          setNotice(`"${file.path}" removido da pasta virtual — o próximo backup registra a exclusão.`);
                        }}
                      >
                        Excluir
                      </button>
                    </li>
                  ))}
                </ul>
                <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                  <input
                    aria-label="Caminho do arquivo novo"
                    placeholder="documentos/recibo.txt"
                    value={newFilePath}
                    onChange={(e) => setNewFilePath(e.target.value)}
                    style={{ flex: 1, border: '1px solid var(--line)', borderRadius: 8, padding: '9px 11px' }}
                  />
                  <button type="button" className="btn" onClick={addDemoFile}>
                    Criar arquivo
                  </button>
                </div>
                {selectedFile && (
                  <div style={{ marginTop: 16 }}>
                    <div className="field">
                      <label htmlFor="file-editor">{selectedFile}</label>
                      <textarea id="file-editor" rows={8} value={fileContent} onChange={(e) => setFileContent(e.target.value)} />
                    </div>
                    <button type="button" className="btn" onClick={saveEditedFile}>
                      Salvar edição na pasta virtual
                    </button>
                  </div>
                )}
              </section>
            )}
            {isDesktop && desktopManifests.length > 0 && (
              <section className="card">
                <h2>Arquivos da última versão</h2>
                <p className="muted">
                  No desktop, os arquivos vivem na pasta de origem do seu computador. Aqui está
                  o que a versão mais recente do cofre contém (o conteúdo está cifrado no
                  cofre — a lista é o manifesto).
                </p>
                <ul className="file-list">
                  {desktopManifests[desktopManifests.length - 1].files.map((file) => (
                    <li key={file.path}>
                      <span className="path mono">{file.path}</span>
                      <span className="muted small">{formatBytes(file.size)}</span>
                      <span className="muted small mono">{file.sha256.slice(0, 12)}…</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {isDesktop && desktopManifests.length === 0 && (
              <section className="card">
                <h2>Nenhuma versão ainda</h2>
                <p className="muted">Rode o primeiro backup na aba Painel para ver os arquivos aqui.</p>
              </section>
            )}
          </>
        )}

        {tab === 'versoes' && vaultOpen && (
          <>
            <section className="card">
              <h2>Versões guardadas</h2>
              <p className="muted">
                Cada versão é um manifesto cifrado com a lista completa de arquivos e os hashes
                SHA-256. O backup incremental só cifra o que mudou; o resto é reutilizado do
                cofre (deduplicação por conteúdo).
              </p>
              {versions.length === 0 && <p className="muted">Nenhuma versão ainda — rode o primeiro backup.</p>}
              <table className="table">
                <thead>
                  <tr>
                    <th>Versão</th>
                    <th>Tipo</th>
                    <th>Criada em</th>
                    <th>Arquivos</th>
                    <th>Novos / Alterados</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {[...versions].reverse().map((manifest) => (
                    <tr key={manifest.version}>
                      <td>v{manifest.version}</td>
                      <td>
                        <span className={manifest.kind === 'full' ? 'badge badge-full' : 'badge badge-incremental'}>
                          {manifest.kind === 'full' ? 'Completo' : 'Incremental'}
                        </span>
                      </td>
                      <td>{formatDateTime(manifest.createdAt)}</td>
                      <td>{manifest.files.length}</td>
                      <td>
                        {manifest.stats.filesNew} / {manifest.stats.filesChanged}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-small"
                            data-testid={`verificar-v${manifest.version}`}
                            disabled={busy}
                            onClick={() => void (isDesktop ? verifyDesktopVersion(manifest.version) : verifyDemoVersion(manifest.version))}
                          >
                            Verificar integridade
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-small"
                            data-testid={`restaurar-v${manifest.version}`}
                            disabled={busy}
                            onClick={() => void (isDesktop ? restoreDesktopVersion(manifest.version) : restoreDemoVersion(manifest.version))}
                          >
                            Restaurar
                          </button>
                          {!isDesktop && (
                            <button
                              type="button"
                              className="btn btn-danger btn-small"
                              data-testid={`adulterar-v${manifest.version}`}
                              disabled={busy}
                              onClick={() => tamperDemo(manifest.version)}
                            >
                              Simular ataque
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {verifyResult && (
                <div style={{ marginTop: 14 }}>
                  {verifyResult.problems.length === 0 ? (
                    <span className="badge badge-ok">Versão {verifyResult.version}: íntegra</span>
                  ) : (
                    <div>
                      <span className="badge badge-bad">
                        Versão {verifyResult.version}: {verifyResult.problems.length} problema(s)
                      </span>
                      <ul className="small" style={{ marginTop: 8 }}>
                        {verifyResult.problems.map((p) => (
                          <li key={p.path}>
                            <span className="mono">{p.path}</span> — {p.problem}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>

            {restored && restoredVersion !== null && (
              <section className="card">
                <h2>Conteúdo restaurado — versão {restoredVersion}</h2>
                <p className="muted">
                  Todos os arquivos foram decifrados e tiveram o hash SHA-256 conferido contra o
                  manifesto antes de serem entregues. Se um só arquivo falhasse, nada seria
                  restaurado.
                </p>
                {[...restored.entries()].map(([path, text]) => (
                  <div key={path} style={{ marginBottom: 12 }}>
                    <strong className="mono small">{path}</strong>
                    <pre
                      style={{
                        background: 'var(--mist)',
                        padding: 12,
                        borderRadius: 8,
                        overflowX: 'auto',
                        fontSize: 13,
                        margin: '6px 0 0',
                      }}
                    >
                      {text}
                    </pre>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {tab === 'agendamento' && vaultOpen && (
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
        )}

        {tab === 'seguranca' && (
          <>
            <section className="card">
              <h2>Como o Backup Guard protege seus arquivos</h2>
              <ol className="steps">
                <li>
                  <strong>Senha vira chave.</strong> A sua senha passa por PBKDF2-SHA-512 com
                  600.000 iterações e um sal aleatório de 16 bytes. Quebrar a senha por força
                  bruta custa 600.000 hashes por tentativa — e o sal impede tabelas prontas.
                </li>
                <li>
                  <strong>Cada arquivo é cifrado com AES-256-GCM.</strong> IV aleatório de 12
                  bytes por arquivo, tag de autenticação de 16 bytes. Qualquer bit alterado é
                  detectado na decifragem — o arquivo adulterado nunca é entregue como válido.
                </li>
                <li>
                  <strong>O manifesto também é cifrado.</strong> A lista de arquivos e os hashes
                  SHA-256 vivem dentro de um manifesto cifrado com a mesma chave. Sem a senha,
                  nem a lista de arquivos existe.
                </li>
                <li>
                  <strong>Integridade verificada na restauração.</strong> Antes de escrever
                  qualquer arquivo restaurado, o app decifra tudo e confere o SHA-256 de cada
                  arquivo contra o manifesto. Um arquivo ruim aborta a restauração inteira.
                </li>
                <li>
                  <strong>Nada sai do seu computador.</strong> Sem conta, sem nuvem, sem
                  telemetria, sem servidor. O cofre é uma pasta no seu disco — e a senha nunca
                  é gravada em claro (no desktop, o agendamento usa o chaveiro do sistema).
                </li>
                <li>
                  <strong>Sem verificador de senha.</strong> O cofre não guarda nenhum valor que
                  permita testar a senha sem decifrar um manifesto inteiro. Isso tira o
                  oráculo de força bruta offline do atacante.
                </li>
              </ol>
            </section>
            <section className="card">
              <h2>O que o Backup Guard NÃO faz</h2>
              <ul className="checklist">
                <li>Não recupera senha perdida — sem a senha, o backup está perdido. É o preço da criptografia de verdade.</li>
                <li>Não protege contra ransomware que cifra a pasta do cofre junto — guarde uma cópia do cofre fora do computador (HD externo, outro disco).</li>
                <li>Não cifra arquivos com mais de 1 GiB cada — o limite é declarado e recusado com erro claro.</li>
                <li>Não envia nada para lugar nenhum — se um dia houver sincronização em nuvem, ela será opcional e o cofre continuará cifrado antes de sair da máquina.</li>
              </ul>
            </section>
          </>
        )}
      </main>

      <footer className="footer">
        Backup Guard 1.0.0 — backup criptografado, local e grátis. AES-256-GCM · PBKDF2-SHA-512
        (600.000 iterações) · SHA-256 · 100% offline. Sem conta, sem nuvem, sem telemetria.
      </footer>
    </div>
  );
}
