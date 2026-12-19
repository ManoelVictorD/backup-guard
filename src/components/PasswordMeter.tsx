// Medidor de força da senha do cofre (a senha protege TUDO — ela merece
// um medidor honesto: menos de 12 caracteres nem entra).
import { passwordStrength } from '../lib/crypto';

export function PasswordMeter({ password }: { password: string }) {
  if (password.length === 0) return null;
  const { score, label, tips } = passwordStrength(password);
  const level = score <= 1 ? 'weak' : score === 2 ? 'fair' : 'strong';
  const filled = Math.max(1, score);
  return (
    <div>
      <div className="meter" role="meter" aria-label={`Força da senha: ${label}`} aria-valuemin={0} aria-valuemax={4} aria-valuenow={filled} aria-valuetext={label}>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i < filled ? `on-${level}` : undefined} />
        ))}
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        Força: <strong>{label}</strong>
        {tips.length > 0 ? ` — ${tips.join(' ')}` : ' — boa senha.'}
      </p>
    </div>
  );
}
