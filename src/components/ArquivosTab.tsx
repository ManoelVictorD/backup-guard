// Aba Arquivos: pasta virtual (demo) ou manifesto da última versão (desktop).
// Extraída de App.tsx (auditoria 17/12/2026) sem mudar comportamento/visual.
import type { DemoFile, DemoVault } from '../lib/demo';
import { formatBytes } from '../lib/format';
import type { Manifest } from '../lib/types';

export interface ArquivosTabProps {
  isDesktop: boolean;
  demoVault: DemoVault | null;
  demoFiles: DemoFile[];
  desktopManifests: Manifest[];
  selectedFile: string;
  setSelectedFile: (value: string) => void;
  fileContent: string;
  setFileContent: (value: string) => void;
  newFilePath: string;
  setNewFilePath: (value: string) => void;
  addDemoFile: () => void;
  saveEditedFile: () => void;
  setNotice: (value: string) => void;
  onGoPainel: () => void;
}

export function ArquivosTab(props: ArquivosTabProps) {
  const { isDesktop, demoVault, demoFiles, desktopManifests, selectedFile, setSelectedFile, fileContent, setFileContent, newFilePath, setNewFilePath, addDemoFile, saveEditedFile, setNotice, onGoPainel } = props;
  return (
  <>
    {!isDesktop && demoVault && (
      <section className="card">
        <h2>Arquivos da pasta virtual</h2>
        <p className="muted">Clique num arquivo para ver e editar o conteúdo. A edição só entra no backup quando você rodar o próximo.</p>
        {demoFiles.length === 0 && (
          <p className="muted" data-testid="arquivos-vazio">
            Nenhum arquivo na pasta virtual ainda — crie o primeiro no campo abaixo e rode o
            backup no Painel.
          </p>
        )}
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
        <button type="button" className="btn" onClick={onGoPainel}>
          Ir ao Painel e fazer o primeiro backup
        </button>
      </section>
    )}
  </>
  );
}
