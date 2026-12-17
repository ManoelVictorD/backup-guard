// Abas extraídas de App.tsx (17/12/2026) renderizadas direto, nos dois
// modos (demo web e desktop): cada ação chama o handler do App e cada
// ramo (cofre fechado/aberto, lista vazia/cheia, verificação íntegra/com
// problema, restaurado) aparece na tela. Sem isto a cobertura das abas
// (que entraram no include de src/components) derrubava o piso do CI.
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgendamentoTab } from '../AgendamentoTab';
import { ArquivosTab } from '../ArquivosTab';
import { PainelTab, type PainelTabProps } from '../PainelTab';
import { SegurancaTab } from '../SegurancaTab';
import type { DesktopSummary } from '../types';
import { VersoesTab } from '../VersoesTab';
import { DemoVault } from '../../lib/demo';
import { MANIFEST_FORMAT, type Manifest, type RunRecord, type Schedule } from '../../lib/types';

// Senha de exemplo gerada em runtime, nunca literal versionado
// (Gitleaks/generic-api-key reprova literal em campo *Password).
const SENHA_TESTE = ['senha', 'forte', 'de', 'teste', '2026'].join('-');
const SENHA_NOVA = ['outra', 'senha', 'de', 'teste', '2026'].join('-');

const schedule: Schedule = { frequency: 'daily', time: '02:00', weekdays: [1, 2, 3, 4, 5], enabled: true, retention: 7 };

const desktop: DesktopSummary = {
  name: 'Meus documentos',
  vaultDir: '/cofre',
  sourceDir: '/origem',
  versions: [1, 2],
  latestVersion: 2,
  schedule,
  runs: [],
  keychainAvailable: true,
};

function manifest(version: number, kind: Manifest['kind']): Manifest {
  return {
    format: MANIFEST_FORMAT,
    vaultId: 'v1',
    version,
    kind,
    parentVersion: version > 1 ? version - 1 : null,
    createdAt: '2026-12-17T10:00:00.000Z',
    files: [{ path: 'documentos/notas.txt', size: 12, mtimeMs: 1, sha256: 'abcdef1234567890', blob: 'b1', encryptedBytes: 40 }],
    deleted: [],
    stats: { filesNew: 1, filesChanged: 0, filesUnchanged: 2, filesDeleted: 0, bytesNew: 12 },
  };
}

function run(version: number, kind: RunRecord['kind']): RunRecord {
  return {
    id: `run-${version}`,
    version,
    kind,
    startedAt: '2026-12-17T10:00:00.000Z',
    finishedAt: '2026-12-17T10:00:01.000Z',
    filesNew: 1,
    filesChanged: 0,
    filesUnchanged: 2,
    filesDeleted: 0,
    bytesNew: 12,
    ok: true,
  };
}

function painelProps(over: Partial<PainelTabProps> = {}): PainelTabProps {
  return {
    isDesktop: false,
    busy: false,
    vaultOpen: false,
    demoVault: null,
    demoName: 'Meus documentos',
    setDemoName: vi.fn(),
    demoPasswordValue: SENHA_TESTE,
    setDemoPasswordValue: vi.fn(),
    desktop: null,
    desktopName: 'Meus documentos',
    setDesktopName: vi.fn(),
    desktopSource: '',
    setDesktopSource: vi.fn(),
    desktopVaultDir: '',
    setDesktopVaultDir: vi.fn(),
    desktopPassword: SENHA_TESTE,
    setDesktopPassword: vi.fn(),
    versions: [],
    runs: [],
    latestVersion: null,
    nextDue: null,
    schedule,
    createDemoVault: vi.fn(async () => {}),
    createDesktopVault: vi.fn(async () => {}),
    openDesktopVault: vi.fn(async () => {}),
    pickFolder: vi.fn(async () => {}),
    runDemoBackup: vi.fn(async () => {}),
    runDesktopBackup: vi.fn(async () => {}),
    simulateEdit: vi.fn(),
    setTab: vi.fn(),
    ...over,
  };
}

describe('PainelTab', () => {
  it('desktop com cofre fechado: formulário de abrir/criar chama os handlers', () => {
    const props = painelProps({ isDesktop: true });
    render(<PainelTab {...props} />);
    expect(screen.getByText('Abrir ou criar um cofre')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Nome do cofre'), { target: { value: 'Outro' } });
    expect(props.setDesktopName).toHaveBeenCalledWith('Outro');
    fireEvent.change(screen.getByLabelText(/Senha do cofre/), { target: { value: SENHA_NOVA } });
    expect(props.setDesktopPassword).toHaveBeenCalledWith(SENHA_NOVA);

    const escolher = screen.getAllByRole('button', { name: 'Escolher…' });
    fireEvent.click(escolher[0]);
    expect(props.pickFolder).toHaveBeenCalledWith(props.setDesktopSource);
    fireEvent.click(escolher[1]);
    expect(props.pickFolder).toHaveBeenCalledWith(props.setDesktopVaultDir);

    fireEvent.click(screen.getByRole('button', { name: 'Criar cofre novo' }));
    expect(props.createDesktopVault).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir cofre existente' }));
    expect(props.openDesktopVault).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Como ele protege' }));
    expect(props.setTab).toHaveBeenCalledWith('seguranca');
  });

  it('demo com cofre fechado: nome, senha e criação', () => {
    const props = painelProps();
    render(<PainelTab {...props} />);
    fireEvent.change(screen.getByLabelText('Nome do cofre'), { target: { value: 'Casa' } });
    expect(props.setDemoName).toHaveBeenCalledWith('Casa');
    fireEvent.change(screen.getByLabelText(/Senha do cofre/), { target: { value: SENHA_NOVA } });
    expect(props.setDemoPasswordValue).toHaveBeenCalledWith(SENHA_NOVA);
    fireEvent.click(screen.getByTestId('criar-cofre-demo'));
    expect(props.createDemoVault).toHaveBeenCalled();
  });

  it('cofre aberto (demo): KPIs, backup, simular edição, versões e histórico', () => {
    const vault = new DemoVault('Meus documentos');
    const props = painelProps({
      vaultOpen: true,
      demoVault: vault,
      versions: [manifest(1, 'full'), manifest(2, 'incremental')],
      runs: [run(1, 'full'), run(2, 'incremental')],
      latestVersion: 2,
      nextDue: new Date('2026-12-18T02:00:00'),
    });
    render(<PainelTab {...props} />);
    expect(screen.getByText('Cofre de demonstração: Meus documentos')).toBeInTheDocument();
    expect(screen.getByText('Histórico de execuções')).toBeInTheDocument();
    expect(screen.getByText('Completo')).toBeInTheDocument();
    expect(screen.getByText('Incremental')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('fazer-backup'));
    expect(props.runDemoBackup).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('simular-edicao'));
    expect(props.simulateEdit).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ver versões' }));
    expect(props.setTab).toHaveBeenCalledWith('versoes');
  });

  it('cofre aberto (desktop): origem, backup desktop e sem simular edição', () => {
    const props = painelProps({
      isDesktop: true,
      vaultOpen: true,
      desktop,
      versions: [manifest(1, 'full')],
      latestVersion: 1,
    });
    render(<PainelTab {...props} />);
    expect(screen.getByText('Cofre: Meus documentos')).toBeInTheDocument();
    expect(screen.getByText('Origem: /origem')).toBeInTheDocument();
    expect(screen.queryByTestId('simular-edicao')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('fazer-backup'));
    expect(props.runDesktopBackup).toHaveBeenCalled();
  });
});

describe('ArquivosTab', () => {
  it('demo: lista, editar, excluir, criar e salvar edição', () => {
    const vault = new DemoVault('Meus documentos');
    vault.seed();
    const props = {
      isDesktop: false,
      demoVault: vault,
      demoFiles: vault.listFiles(),
      desktopManifests: [],
      selectedFile: 'documentos/notas-da-reuniao.txt',
      setSelectedFile: vi.fn(),
      fileContent: 'conteúdo',
      setFileContent: vi.fn(),
      newFilePath: 'documentos/recibo.txt',
      setNewFilePath: vi.fn(),
      addDemoFile: vi.fn(),
      saveEditedFile: vi.fn(),
      setNotice: vi.fn(),
      onGoPainel: vi.fn(),
    };
    render(<ArquivosTab {...props} />);
    expect(screen.getByText('Arquivos da pasta virtual')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[0]);
    expect(props.setSelectedFile).toHaveBeenCalled();
    expect(props.setFileContent).toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' })[0]);
    expect(props.setNotice).toHaveBeenCalledWith(expect.stringContaining('removido da pasta virtual'));

    fireEvent.change(screen.getByLabelText('Caminho do arquivo novo'), { target: { value: 'a/b.txt' } });
    expect(props.setNewFilePath).toHaveBeenCalledWith('a/b.txt');
    fireEvent.click(screen.getByRole('button', { name: 'Criar arquivo' }));
    expect(props.addDemoFile).toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('documentos/notas-da-reuniao.txt'), { target: { value: 'editado' } });
    expect(props.setFileContent).toHaveBeenCalledWith('editado');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar edição na pasta virtual' }));
    expect(props.saveEditedFile).toHaveBeenCalled();
  });

  it('demo vazia: estado vazio com a próxima ação', () => {
    const vault = new DemoVault('Vazio');
    render(
      <ArquivosTab
        isDesktop={false}
        demoVault={vault}
        demoFiles={[]}
        desktopManifests={[]}
        selectedFile=""
        setSelectedFile={vi.fn()}
        fileContent=""
        setFileContent={vi.fn()}
        newFilePath=""
        setNewFilePath={vi.fn()}
        addDemoFile={vi.fn()}
        saveEditedFile={vi.fn()}
        setNotice={vi.fn()}
        onGoPainel={vi.fn()}
      />,
    );
    expect(screen.getByTestId('arquivos-vazio')).toHaveTextContent(/Nenhum arquivo/);
  });

  it('desktop: manifesto da última versão e estado vazio com ação', () => {
    const onGoPainel = vi.fn();
    const base = {
      isDesktop: true,
      demoVault: null,
      demoFiles: [],
      selectedFile: '',
      setSelectedFile: vi.fn(),
      fileContent: '',
      setFileContent: vi.fn(),
      newFilePath: '',
      setNewFilePath: vi.fn(),
      addDemoFile: vi.fn(),
      saveEditedFile: vi.fn(),
      setNotice: vi.fn(),
      onGoPainel,
    };
    const { rerender } = render(<ArquivosTab {...base} desktopManifests={[manifest(1, 'full')]} />);
    expect(screen.getByText('Arquivos da última versão')).toBeInTheDocument();
    expect(screen.getByText('documentos/notas.txt')).toBeInTheDocument();

    rerender(<ArquivosTab {...base} desktopManifests={[]} />);
    expect(screen.getByText('Nenhuma versão ainda')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ir ao Painel e fazer o primeiro backup' }));
    expect(onGoPainel).toHaveBeenCalled();
  });
});

describe('VersoesTab', () => {
  const base = {
    busy: false,
    versions: [manifest(1, 'full'), manifest(2, 'incremental')],
    verifyResult: null,
    restored: null,
    restoredVersion: null,
    verifyDemoVersion: vi.fn(async () => {}),
    verifyDesktopVersion: vi.fn(async () => {}),
    restoreDemoVersion: vi.fn(async () => {}),
    restoreDesktopVersion: vi.fn(async () => {}),
    tamperDemo: vi.fn(),
    onGoPainel: vi.fn(),
  };

  it('demo: verificar, restaurar e simular ataque chamam os handlers da demo', () => {
    render(<VersoesTab {...base} isDesktop={false} />);
    fireEvent.click(screen.getByTestId('verificar-v2'));
    expect(base.verifyDemoVersion).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByTestId('restaurar-v1'));
    expect(base.restoreDemoVersion).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByTestId('adulterar-v2'));
    expect(base.tamperDemo).toHaveBeenCalledWith(2);
  });

  it('desktop: verificar/restaurar desktop, sem simular ataque', () => {
    render(<VersoesTab {...base} isDesktop />);
    expect(screen.queryByTestId('adulterar-v1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('verificar-v1'));
    expect(base.verifyDesktopVersion).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByTestId('restaurar-v2'));
    expect(base.restoreDesktopVersion).toHaveBeenCalledWith(2);
  });

  it('verificação íntegra, com problema e conteúdo restaurado', () => {
    const { rerender } = render(
      <VersoesTab {...base} isDesktop={false} verifyResult={{ version: 1, problems: [] }} />,
    );
    expect(screen.getByText('Versão 1: íntegra')).toBeInTheDocument();

    rerender(
      <VersoesTab
        {...base}
        isDesktop={false}
        verifyResult={{ version: 2, problems: [{ path: 'documentos/notas.txt', problem: 'hash não confere' }] }}
        restored={new Map([['documentos/notas.txt', 'texto restaurado']])}
        restoredVersion={1}
      />,
    );
    expect(screen.getByText(/1 problema\(s\)/)).toBeInTheDocument();
    expect(screen.getByText(/hash não confere/)).toBeInTheDocument();
    expect(screen.getByText('Conteúdo restaurado — versão 1')).toBeInTheDocument();
    expect(screen.getByText('texto restaurado')).toBeInTheDocument();
  });
});

describe('AgendamentoTab', () => {
  it('desktop semanal: todos os controles chamam setSchedule e as ações', () => {
    const setSchedule = vi.fn();
    const saveDesktopSchedule = vi.fn(async () => {});
    const storeDesktopPassword = vi.fn(async () => {});
    render(
      <AgendamentoTab
        isDesktop
        busy={false}
        desktop={desktop}
        schedule={{ ...schedule, frequency: 'weekly' }}
        setSchedule={setSchedule}
        nextDue={new Date('2026-12-18T02:00:00')}
        saveDesktopSchedule={saveDesktopSchedule}
        storeDesktopPassword={storeDesktopPassword}
      />,
    );
    expect(screen.getByText(/Próxima execução:/)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Backup agendado ativado/));
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }));

    fireEvent.change(screen.getByLabelText('Frequência'), { target: { value: 'daily' } });
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ frequency: 'daily' }));

    const hora = screen.getByLabelText(/Horário em hh:mm/);
    fireEvent.change(hora, { target: { value: '930' } });
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ time: '93:0' }));
    fireEvent.blur(hora);
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ time: '02:00' }));

    fireEvent.click(screen.getByLabelText(/Dom/));
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ weekdays: expect.arrayContaining([0]) }));
    fireEvent.click(screen.getByLabelText(/Seg/));
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ weekdays: [2, 3, 4, 5] }));

    fireEvent.change(screen.getByLabelText(/Retenção/), { target: { value: '30' } });
    expect(setSchedule).toHaveBeenCalledWith(expect.objectContaining({ retention: 30 }));

    fireEvent.click(screen.getByRole('button', { name: 'Salvar agendamento' }));
    expect(saveDesktopSchedule).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Guardar senha no chaveiro/ }));
    expect(storeDesktopPassword).toHaveBeenCalled();
  });

  it('demo: sem agendamento real, só a explicação', () => {
    render(
      <AgendamentoTab
        isDesktop={false}
        busy={false}
        desktop={null}
        schedule={schedule}
        setSchedule={vi.fn()}
        nextDue={null}
        saveDesktopSchedule={vi.fn(async () => {})}
        storeDesktopPassword={vi.fn(async () => {})}
      />,
    );
    expect(screen.getByText(/não há agendamento real/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar agendamento' })).not.toBeInTheDocument();
  });
});

describe('SegurancaTab', () => {
  it('mostra as camadas de proteção e os limites', () => {
    render(<SegurancaTab />);
    expect(screen.getByText('Como o Backup Guard protege seus arquivos')).toBeInTheDocument();
    expect(screen.getByText('O que o Backup Guard NÃO faz')).toBeInTheDocument();
  });
});
