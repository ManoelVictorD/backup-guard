// Estados da interface renderizados de verdade (auditoria 17/12/2026):
// carregando (spinner + aria-busy durante operação assíncrona), vazio
// (nenhuma versão/arquivo, com a próxima ação) e erro (alerta com
// recuperação). Nada aqui é menção: cada estado é montado na tela.
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../../App';
import { LoadingIndicator } from '../LoadingIndicator';

describe('estados da UI — carregando, vazio e erro', () => {
  it('carregando: spinner visível com role=status e aria-busy só durante a operação', async () => {
    render(<App />);
    expect(screen.queryByTestId('carregando')).not.toBeInTheDocument();

    // Criar o cofre deriva a chave (PBKDF2): enquanto roda, o estado
    // carregando aparece; ao terminar, some e o Painel libera o backup.
    fireEvent.click(screen.getByTestId('criar-cofre-demo'));
    const carregando = await screen.findByTestId('carregando');
    expect(carregando).toHaveAttribute('role', 'status');
    expect(carregando).toHaveAttribute('aria-busy', 'true');
    expect(carregando).toHaveTextContent(/Carregando/);

    await waitFor(() => expect(screen.getByTestId('fazer-backup')).toBeInTheDocument(), {
      timeout: 10_000,
    });
    expect(screen.queryByTestId('carregando')).not.toBeInTheDocument();
  }, 30_000);

  it('carregando: componente isolado não renderiza nada quando ocioso', () => {
    const { rerender } = render(<LoadingIndicator busy={false} />);
    expect(screen.queryByTestId('carregando')).not.toBeInTheDocument();
    rerender(<LoadingIndicator busy label="Carregando versões…" />);
    expect(screen.getByTestId('carregando')).toHaveTextContent('Carregando versões…');
  });

  it('vazio: cofre sem nenhuma versão mostra o estado vazio com a próxima ação', async () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('criar-cofre-demo'));
    await waitFor(() => expect(screen.getByTestId('fazer-backup')).toBeInTheDocument(), {
      timeout: 10_000,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Versões e restauração' }));
    const vazio = screen.getByTestId('versoes-vazio');
    expect(vazio).toHaveTextContent(/Nenhuma versão ainda/);

    // A próxima ação leva de volta ao Painel, onde o backup é feito.
    fireEvent.click(screen.getByRole('button', { name: 'Fazer o primeiro backup' }));
    expect(screen.getByTestId('fazer-backup')).toBeInTheDocument();
  }, 30_000);

  it('erro: alerta com a falha e botão de recuperação que limpa o erro', async () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('criar-cofre-demo'));
    await waitFor(() => expect(screen.getByTestId('fazer-backup')).toBeInTheDocument(), {
      timeout: 10_000,
    });

    // Criar arquivo sem caminho é um erro real do domínio, exibido na tela.
    fireEvent.click(screen.getByRole('button', { name: 'Arquivos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Criar arquivo' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(/Informe o caminho do arquivo novo/);

    // Recuperação: o botão limpa o erro e a pessoa tenta de novo.
    fireEvent.click(screen.getByTestId('erro-recuperar'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Caminho do arquivo novo')).toBeInTheDocument();
  }, 30_000);
});
