import {
  DUMMY_PASSWORD_HASH,
  generateOpaqueToken,
  hashPassword,
  hashTokenValue,
  verifyPassword,
} from '../src/auth/token-crypto';

describe('token-crypto', () => {
  it('hashea y verifica una contraseña', async () => {
    const stored = await hashPassword('secreto-seguro');
    expect(stored.startsWith('scrypt$16384$8$1$')).toBe(true);
    await expect(verifyPassword('secreto-seguro', stored)).resolves.toBe(true);
    await expect(verifyPassword('otra-cosa', stored)).resolves.toBe(false);
  });

  it('rechaza hashes manipulados o con formato inválido', async () => {
    await expect(verifyPassword('x', 'no-es-un-hash')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$3$8$1$c2FsdA$aGFzaA')).resolves.toBe(false);
    const stored = await hashPassword('secreto-seguro');
    const tampered = stored.slice(0, -2) + (stored.endsWith('a') ? 'b' : 'a') + stored.slice(-1);
    await expect(verifyPassword('secreto-seguro', tampered)).resolves.toBe(false);
  });

  it('el hash dummy verifica en falso sin romper', async () => {
    await expect(verifyPassword('cualquiera', DUMMY_PASSWORD_HASH)).resolves.toBe(false);
  });

  it('genera tokens opacos únicos y hasheables en SHA-256 hex', () => {
    const a = generateOpaqueToken();
    const b = generateOpaqueToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(hashTokenValue(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashTokenValue(a)).toBe(hashTokenValue(a));
    expect(hashTokenValue(a)).not.toBe(hashTokenValue(b));
  });
});
