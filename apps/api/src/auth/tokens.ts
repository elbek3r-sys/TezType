import { SignJWT, jwtVerify } from 'jose';

export interface TokenClaims {
  sub: string;
  role: 'student' | 'teacher' | 'parent' | 'admin';
  ageGroup: 'kids' | 'teen' | 'pro';
}

export class TokenService {
  private readonly key: Uint8Array;
  constructor(secret: string, private readonly ttl = '7d') {
    this.key = new TextEncoder().encode(secret);
  }

  sign(c: TokenClaims): Promise<string> {
    return new SignJWT({ role: c.role, ageGroup: c.ageGroup })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(c.sub)
      .setIssuedAt()
      .setIssuer('teztype')
      .setExpirationTime(this.ttl)
      .sign(this.key);
  }

  async verify(token: string): Promise<TokenClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: 'teztype', algorithms: ['HS256'] });
      if (typeof payload.sub !== 'string') return null;
      return { sub: payload.sub, role: payload.role as TokenClaims['role'], ageGroup: payload.ageGroup as TokenClaims['ageGroup'] };
    } catch {
      return null;
    }
  }
}
