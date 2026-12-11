// Testes de interface (demo web): o fluxo completo na tela.
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../../App';

describe('App (demo web)', () => {
  it('mostra o hero e o formulário do cofre de demonstração', () => {
    render(<App />);
    expect(screen.getByText('Backup manual ou pago; quando precisa, não existe.')).toBeInTheDocument();
    expect(screen.getByTestId('criar-cofre-demo')).toBeInTheDocument();
    expect(screen.getByText('Demonstração web — nada sai do navegador')).toBeInTheDocument();
  });

  it('cria o cofre, faz backup completo e depois incremental', async () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('criar-cofre-demo'));
    await waitFor(() => expect(screen.getByTestId('fazer-backup')).toBeInTheDocument(), { timeout: 10_000 });

    fireEvent.click(screen.getByTestId('fazer-backup'));
    await waitFor(() => expect(screen.getByText(/Backup completo \(versão 1\)/)).toBeInTheDocument(), { timeout: 10_000 });
    expect(screen.getByText('v1')).toBeInTheDocument(); // versão 1 no histórico

    fireEvent.click(screen.getByTestId('simular-edicao'));
    fireEvent.click(screen.getByTestId('fazer-backup'));
    await waitFor(() => expect(screen.getByText(/Backup incremental \(versão 2\)/)).toBeInTheDocument(), { timeout: 10_000 });
  }, 30_000);

  it('navega para "Como protege" e mostra as 6 etapas', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Como protege' }));
    expect(screen.getByText('Como o Backup Guard protege seus arquivos')).toBeInTheDocument();
    expect(screen.getByText(/Senha vira chave/)).toBeInTheDocument();
    expect(screen.getByText(/Nada sai do seu computador/)).toBeInTheDocument();
  });

  it('o botão de criar cofre fica desabilitado com senha curta', () => {
    render(<App />);
    const password = screen.getByLabelText(/Senha do cofre/) as HTMLInputElement;
    fireEvent.change(password, { target: { value: 'curta' } });
    expect(screen.getByTestId('criar-cofre-demo')).toBeDisabled();
  });
});
