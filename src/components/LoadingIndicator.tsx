// Estado carregando REAL: aparece enquanto uma operação assíncrona roda
// (criar/abrir cofre, backup, verificar, restaurar, salvar agendamento).
// Fixo no canto inferior: não empurra o layout (sem layout shift) e é
// anunciado a leitores de tela via role="status" + aria-busy.
export function LoadingIndicator({ busy, label }: { busy: boolean; label?: string }) {
  if (!busy) return null;
  return (
    <div className="loading-indicator" role="status" aria-busy="true" data-testid="carregando">
      <span className="spinner" aria-hidden="true" />
      <span>{label ?? 'Carregando… operação em andamento, não feche o app.'}</span>
    </div>
  );
}
