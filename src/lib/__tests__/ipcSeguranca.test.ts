// ESP-08 (baseline A159): o teste chama o mesmo canal protegido que o
// processo main registra no ipcMain, com origem estranha, quadro
// embutido, remetente trocado e argumento fora do esquema. Canal
// legítimo, no quadro principal e na URL própria, continua funcionando.
import { describe, expect, it, vi } from 'vitest';
import {
  canalProtegido,
  esquemaDeDoisArgumentos,
  esquemaDeDoisTextosNaoVazios,
  esquemaDeTextoNaoVazio,
  esquemaDeUmArgumento,
  esquemaSemArgumentos,
  permissaoConcedida,
  remetenteConfiavel,
  urlSemFragmento,
  type EventoIpc,
} from '../ipcSeguranca';

const URL_PROPRIA = 'backupguardapp://app/index.html';
const sender = { id: 'janela-principal' };

function eventoLegitimo(): EventoIpc {
  return { sender, senderFrame: { url: URL_PROPRIA, parent: null } };
}

describe('remetenteConfiavel (A159)', () => {
  it('aceita quadro principal na URL própria, com fragmento de rota', () => {
    expect(remetenteConfiavel(eventoLegitimo(), URL_PROPRIA, sender)).toBe(true);
    expect(remetenteConfiavel(
      { sender, senderFrame: { url: `${URL_PROPRIA}#/meses`, parent: null } },
      URL_PROPRIA,
      sender,
    )).toBe(true);
    expect(remetenteConfiavel(
      { sender, senderFrame: { url: `${URL_PROPRIA}?origem=atalho`, parent: null } },
      URL_PROPRIA,
      sender,
    )).toBe(true);
  });

  it('recusa origem estranha, quadro embutido, quadro ausente e remetente trocado', () => {
    expect(remetenteConfiavel(
      { sender, senderFrame: { url: 'https://exemplo.invalid/', parent: null } },
      URL_PROPRIA, sender,
    )).toBe(false);
    expect(remetenteConfiavel(
      { sender, senderFrame: { url: 'file:///tmp/outro/dist/index.html', parent: null } },
      URL_PROPRIA, sender,
    )).toBe(false);
    expect(remetenteConfiavel(
      { sender, senderFrame: { url: URL_PROPRIA, parent: { url: URL_PROPRIA } } },
      URL_PROPRIA, sender,
    )).toBe(false);
    expect(remetenteConfiavel({ sender, senderFrame: null }, URL_PROPRIA, sender)).toBe(false);
    expect(remetenteConfiavel({ sender }, URL_PROPRIA, sender)).toBe(false);
    expect(remetenteConfiavel(
      { sender: { id: 'outra-janela' }, senderFrame: { url: URL_PROPRIA, parent: null } },
      URL_PROPRIA, sender,
    )).toBe(false);
    expect(remetenteConfiavel(
      { sender, senderFrame: { parent: null } }, URL_PROPRIA, sender,
    )).toBe(false);
  });

  it('sem remetente esperado informado, confere quadro e URL', () => {
    expect(remetenteConfiavel(eventoLegitimo(), URL_PROPRIA)).toBe(true);
  });

  it('urlSemFragmento corta fragmento e consulta', () => {
    expect(urlSemFragmento(URL_PROPRIA)).toBe(URL_PROPRIA);
    expect(urlSemFragmento(`${URL_PROPRIA}#/rota`)).toBe(URL_PROPRIA);
    expect(urlSemFragmento(`${URL_PROPRIA}?a=1`)).toBe(URL_PROPRIA);
  });
});

describe('permissaoConcedida (deny-by-default)', () => {
  it('sem permissão necessária nomeada, nega tudo', () => {
    for (const permissao of ['media', 'geolocation', 'notifications', 'clipboard-read', 'unknown']) {
      expect(permissaoConcedida(permissao, [])).toBe(false);
    }
  });

  it('concede só a permissão nomeada como necessária', () => {
    expect(permissaoConcedida('clipboard-sanitized-write', ['clipboard-sanitized-write'])).toBe(true);
    expect(permissaoConcedida('media', ['clipboard-sanitized-write'])).toBe(false);
  });
});

describe('esquemas de argumento', () => {
  it('sem argumentos: vazio passa, qualquer argumento recusa', () => {
    expect(esquemaSemArgumentos.safeParse([])).toEqual({ success: true, data: [] });
    expect(esquemaSemArgumentos.safeParse(['x'])).toEqual({ success: false });
    expect(esquemaSemArgumentos.safeParse('x')).toEqual({ success: false });
  });

  it('um argumento: esquema do domínio decide, quantidade errada recusa', () => {
    const esquema = esquemaDeUmArgumento({
      safeParse: (valor: unknown) =>
        typeof valor === 'number'
          ? { success: true as const, data: valor * 2 }
          : { success: false as const },
    });
    expect(esquema.safeParse([21])).toEqual({ success: true, data: [42] });
    expect(esquema.safeParse(['21'])).toEqual({ success: false });
    expect(esquema.safeParse([])).toEqual({ success: false });
    expect(esquema.safeParse([1, 2])).toEqual({ success: false });
    expect(esquema.safeParse(21)).toEqual({ success: false });
  });

  it('texto não vazio com teto', () => {
    const esquema = esquemaDeTextoNaoVazio(4);
    expect(esquema.safeParse(['abc'])).toEqual({ success: true, data: ['abc'] });
    expect(esquema.safeParse([''])).toEqual({ success: false });
    expect(esquema.safeParse(['abcde'])).toEqual({ success: false });
    expect(esquema.safeParse([123])).toEqual({ success: false });
  });

  it('dois textos não vazios com tetos', () => {
    const esquema = esquemaDeDoisTextosNaoVazios(3, 2);
    expect(esquema.safeParse(['ab', 'c'])).toEqual({ success: true, data: ['ab', 'c'] });
    expect(esquema.safeParse(['abcd', 'c'])).toEqual({ success: false });
    expect(esquema.safeParse(['ab', ''])).toEqual({ success: false });
    expect(esquema.safeParse(['ab', 'cde'])).toEqual({ success: false });
    expect(esquema.safeParse(['ab'])).toEqual({ success: false });
    expect(esquema.safeParse(['ab', 1])).toEqual({ success: false });
    expect(esquema.safeParse([1, 'c'])).toEqual({ success: false });
    expect(esquema.safeParse('ab')).toEqual({ success: false });
  });
});

describe('canalProtegido chamado como o ipcMain chama', () => {
  it('origem estranha e quadro embutido não executam o handler', async () => {
    const handler = vi.fn(async () => 'executou');
    const canal = canalProtegido(
      { urlPropria: URL_PROPRIA, senderEsperado: () => sender, recusa: 'recusado' },
      handler,
    );
    await expect(canal(
      { sender, senderFrame: { url: 'https://exemplo.invalid/', parent: null } },
    )).resolves.toBe('recusado');
    await expect(canal(
      { sender, senderFrame: { url: URL_PROPRIA, parent: { url: URL_PROPRIA } } },
    )).resolves.toBe('recusado');
    expect(handler).not.toHaveBeenCalled();
  });

  it('argumento fora do esquema não executa o handler', async () => {
    const handler = vi.fn(async (_evento: EventoIpc, texto: string) => texto.toUpperCase());
    const canal = canalProtegido(
      {
        urlPropria: () => URL_PROPRIA,
        senderEsperado: () => sender,
        esquema: esquemaDeTextoNaoVazio(8),
        recusa: 'recusado',
      },
      handler,
    );
    await expect(canal(eventoLegitimo(), 12345)).resolves.toBe('recusado');
    await expect(canal(eventoLegitimo(), '')).resolves.toBe('recusado');
    await expect(canal(eventoLegitimo())).resolves.toBe('recusado');
    expect(handler).not.toHaveBeenCalled();
    await expect(canal(eventoLegitimo(), 'estado')).resolves.toBe('ESTADO');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('canal sem esquema e sem remetente esperado executa para a URL própria', async () => {
    const canal = canalProtegido(
      { urlPropria: URL_PROPRIA, recusa: null },
      async () => 'ok',
    );
    await expect(canal(eventoLegitimo())).resolves.toBe('ok');
    await expect(canal({ senderFrame: { url: 'file:///outro.html', parent: null } }))
      .resolves.toBeNull();
  });

  it('recusa lançando, com mensagem própria e com mensagem padrão', async () => {
    const comMensagem = canalProtegido(
      {
        urlPropria: URL_PROPRIA, recusa: null,
        lancarNaRecusa: true, mensagemRecusa: 'Origem IPC não autorizada.',
      },
      async () => 'ok',
    );
    await expect(comMensagem({ senderFrame: null }))
      .rejects.toThrow('Origem IPC não autorizada.');
    const padrao = canalProtegido(
      { urlPropria: URL_PROPRIA, recusa: null, lancarNaRecusa: true },
      async () => 'ok',
    );
    await expect(padrao({ senderFrame: null }))
      .rejects.toThrow('Origem IPC não autorizada.');
  });
});

describe('esquemaDeDoisArgumentos', () => {
  const texto = esquemaDeTextoNaoVazio(10);
  const numero = {
    safeParse: (v: unknown) =>
      typeof v === 'number' && Number.isInteger(v) && v >= 1
        ? { success: true as const, data: v }
        : { success: false as const },
  };
  it('aceita par valido e recusa qualquer lado fora do esquema', () => {
    const esquema = esquemaDeDoisArgumentos(
      { safeParse: (v: unknown) => {
          const r = texto.safeParse([v]);
          return r.success ? { success: true as const, data: r.data[0] } : { success: false as const };
        } },
      numero,
    );
    expect(esquema.safeParse(['cofre', 2])).toEqual({ success: true, data: ['cofre', 2] });
    expect(esquema.safeParse(['cofre', 0]).success).toBe(false);
    expect(esquema.safeParse(['', 2]).success).toBe(false);
    expect(esquema.safeParse(['cofre']).success).toBe(false);
    expect(esquema.safeParse('cofre').success).toBe(false);
  });
});
