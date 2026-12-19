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
import { AgendamentoTab } from './components/AgendamentoTab';
import { ArquivosTab } from './components/ArquivosTab';
import { LoadingIndicator } from './components/LoadingIndicator';
import { PainelTab } from './components/PainelTab';
import { SegurancaTab } from './components/SegurancaTab';
import type { DesktopSummary, Tab } from './components/types';
import { VersoesTab } from './components/VersoesTab';
import { DemoVault } from './lib/demo';
import { formatBytes } from './lib/format';
import { describeSchedule, nextRun } from './lib/schedule';
import type { Manifest, RunRecord, Schedule } from './lib/types';

// As abas vivem em src/components/*Tab.tsx (extraídas na auditoria de
// 17/12/2026); o App é o dono do estado e dos handlers e só orquestra.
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
            aria-current={tab === t.id ? 'page' : undefined}
            disabled={t.disabled}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="main" id="conteudo" aria-busy={busy}>
        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>{' '}
            <button
              type="button"
              className="btn btn-ghost btn-small"
              data-testid="erro-recuperar"
              onClick={() => setError('')}
            >
              Entendi, tentar de novo
            </button>
          </div>
        )}
        {notice && (
          <div className="alert alert-ok" role="status">
            {notice}
          </div>
        )}

        {tab === 'painel' && (
          <PainelTab
            isDesktop={isDesktop}
            busy={busy}
            vaultOpen={vaultOpen}
            demoVault={demoVault}
            demoName={demoName}
            setDemoName={setDemoName}
            demoPasswordValue={demoPasswordValue}
            setDemoPasswordValue={setDemoPasswordValue}
            desktop={desktop}
            desktopName={desktopName}
            setDesktopName={setDesktopName}
            desktopSource={desktopSource}
            setDesktopSource={setDesktopSource}
            desktopVaultDir={desktopVaultDir}
            setDesktopVaultDir={setDesktopVaultDir}
            desktopPassword={desktopPassword}
            setDesktopPassword={setDesktopPassword}
            versions={versions}
            runs={runs}
            latestVersion={latestVersion}
            nextDue={nextDue}
            schedule={schedule}
            createDemoVault={createDemoVault}
            createDesktopVault={createDesktopVault}
            openDesktopVault={openDesktopVault}
            pickFolder={pickFolder}
            runDemoBackup={runDemoBackup}
            runDesktopBackup={runDesktopBackup}
            simulateEdit={simulateEdit}
            setTab={setTab}
          />
        )}

        {tab === 'arquivos' && vaultOpen && (
          <ArquivosTab
            isDesktop={isDesktop}
            demoVault={demoVault}
            demoFiles={demoFiles}
            desktopManifests={desktopManifests}
            selectedFile={selectedFile}
            setSelectedFile={setSelectedFile}
            fileContent={fileContent}
            setFileContent={setFileContent}
            newFilePath={newFilePath}
            setNewFilePath={setNewFilePath}
            addDemoFile={addDemoFile}
            saveEditedFile={saveEditedFile}
            setNotice={setNotice}
            onGoPainel={() => setTab('painel')}
          />
        )}

        {tab === 'versoes' && vaultOpen && (
          <VersoesTab
            isDesktop={isDesktop}
            busy={busy}
            versions={versions}
            verifyResult={verifyResult}
            restored={restored}
            restoredVersion={restoredVersion}
            verifyDemoVersion={verifyDemoVersion}
            verifyDesktopVersion={verifyDesktopVersion}
            restoreDemoVersion={restoreDemoVersion}
            restoreDesktopVersion={restoreDesktopVersion}
            tamperDemo={tamperDemo}
            onGoPainel={() => setTab('painel')}
          />
        )}

        {tab === 'agendamento' && vaultOpen && (
          <AgendamentoTab
            isDesktop={isDesktop}
            busy={busy}
            desktop={desktop}
            schedule={schedule}
            setSchedule={setSchedule}
            nextDue={nextDue}
            saveDesktopSchedule={saveDesktopSchedule}
            storeDesktopPassword={storeDesktopPassword}
          />
        )}

        {tab === 'seguranca' && <SegurancaTab />}
      </main>

      <LoadingIndicator busy={busy} />

      <footer className="footer">
        Backup Guard 1.0.0 — backup criptografado, local e grátis. AES-256-GCM · PBKDF2-SHA-512
        (600.000 iterações) · SHA-256 · 100% offline. Sem conta, sem nuvem, sem telemetria.
      </footer>
    </div>
  );
}
