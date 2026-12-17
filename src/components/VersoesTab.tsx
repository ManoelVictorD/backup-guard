// Aba Versões e restauração: verificar integridade, restaurar, simular ataque.
// Extraída de App.tsx (auditoria 17/12/2026) sem mudar comportamento/visual.
import { formatDateTime } from '../lib/format';
import type { Manifest } from '../lib/types';

export interface VersoesTabProps {
  isDesktop: boolean;
  busy: boolean;
  versions: Manifest[];
  verifyResult: { version: number; problems: { path: string; problem: string }[] } | null;
  restored: Map<string, string> | null;
  restoredVersion: number | null;
  verifyDemoVersion: (version: number) => Promise<void>;
  verifyDesktopVersion: (version: number) => Promise<void>;
  restoreDemoVersion: (version: number) => Promise<void>;
  restoreDesktopVersion: (version: number) => Promise<void>;
  tamperDemo: (version: number) => void;
  onGoPainel: () => void;
}

export function VersoesTab(props: VersoesTabProps) {
  const { isDesktop, busy, versions, verifyResult, restored, restoredVersion, verifyDemoVersion, verifyDesktopVersion, restoreDemoVersion, restoreDesktopVersion, tamperDemo, onGoPainel } = props;
  return (
  <>
    <section className="card">
      <h2>Versões guardadas</h2>
      <p className="muted">
        Cada versão é um manifesto cifrado com a lista completa de arquivos e os hashes
        SHA-256. O backup incremental só cifra o que mudou; o resto é reutilizado do
        cofre (deduplicação por conteúdo).
      </p>
      {versions.length === 0 && (
        <div data-testid="versoes-vazio">
          <p className="muted">Nenhuma versão ainda — o cofre está vazio de backups.</p>
          <button type="button" className="btn" onClick={onGoPainel}>
            Fazer o primeiro backup
          </button>
        </div>
      )}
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
  );
}
