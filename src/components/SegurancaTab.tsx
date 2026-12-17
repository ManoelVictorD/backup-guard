// Aba "Como protege": explicação das camadas de proteção (conteúdo estático).
// Extraída de App.tsx (auditoria 17/12/2026) sem mudar comportamento/visual.

export function SegurancaTab() {
  return (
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
  );
}
