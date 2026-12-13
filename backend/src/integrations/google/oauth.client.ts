import { OAuth2Client, CodeChallengeMethod } from 'google-auth-library';
import type { Config } from '../../config/env.js';
import { AppError } from '../../errors/app.error.js';
export const scopes = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];
export interface GoogleIdentity {
  googleSub: string;
  email: string;
  fullName?: string;
  profilePicture?: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date;
  scopes: string[];
}
export interface GoogleGateway {
  authorize(state: string, nonce: string, challenge: string): string;
  exchange(code: string, verifier: string, nonce: string): Promise<GoogleIdentity>;
  refresh(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken?: string; expiresAt: Date }>;
  revoke(token: string): Promise<void>;
}
export class GoogleOAuthClient implements GoogleGateway {
  constructor(private config: Config) {}
  private client() {
    if (!this.config.GOOGLE_CLIENT_ID || !this.config.GOOGLE_CLIENT_SECRET)
      throw new AppError('OAUTH_NOT_CONFIGURED', 'Configure Google OAuth credentials first', 503);
    const client = new OAuth2Client(
      this.config.GOOGLE_CLIENT_ID,
      this.config.GOOGLE_CLIENT_SECRET,
      this.config.GOOGLE_REDIRECT_URI,
    );
    client.transporter.defaults = { ...client.transporter.defaults, timeout: 15000, retry: false };
    return client;
  }
  authorize(state: string, nonce: string, challenge: string) {
    return this.client().generateAuthUrl({
      scope: scopes,
      access_type: 'offline',
      prompt: 'consent',
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: CodeChallengeMethod.S256,
    });
  }
  async exchange(code: string, verifier: string, nonce: string): Promise<GoogleIdentity> {
    try {
      const client = this.client();
      const { tokens } = await client.getToken({ code, codeVerifier: verifier });
      if (!tokens.id_token || !tokens.access_token) throw new Error('Missing tokens');
      const ticket = await client.verifyIdToken({
        idToken: tokens.id_token,
        audience: this.config.GOOGLE_CLIENT_ID,
      });
      const identity = ticket.getPayload();
      if (
        !identity ||
        !identity.email_verified ||
        !identity.email ||
        !identity.sub ||
        Reflect.get(identity, 'nonce') !== nonce
      )
        throw new Error('Invalid identity');
      const info = await client.getTokenInfo(tokens.access_token);
      if (!scopes.filter((s) => s.includes('gmail.')).every((s) => info.scopes.includes(s)))
        throw new AppError('MISSING_SCOPES', 'Grant Gmail read and send permissions', 403);
      return {
        googleSub: identity.sub,
        email: identity.email,
        fullName: identity.name,
        profilePicture: identity.picture,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? undefined,
        expiresAt: new Date(tokens.expiry_date ?? Date.now() + 3500000),
        scopes: info.scopes,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError('OAUTH_FAILED', 'Google authorization failed. Please connect again.', 401);
    }
  }
  async refresh(refreshToken: string) {
    try {
      const client = this.client();
      client.setCredentials({ refresh_token: refreshToken });
      const { credentials } = await client.refreshAccessToken();
      if (!credentials.access_token) throw new Error('No access token');
      return {
        accessToken: credentials.access_token,
        refreshToken: credentials.refresh_token ?? undefined,
        expiresAt: new Date(credentials.expiry_date ?? Date.now() + 3500000),
      };
    } catch (error) {
      const code = Reflect.get(Object(error), 'response')?.status as unknown;
      if (code === 400 || code === 401)
        throw new AppError(
          'RECONNECT_REQUIRED',
          'Gmail access was revoked. Connect Google again.',
          401,
        );
      throw new AppError(
        'GOOGLE_UNAVAILABLE',
        'Google token refresh failed. Try again later.',
        502,
      );
    }
  }
  async revoke(token: string) {
    try {
      await this.client().revokeToken(token);
    } catch (error) {
      const status = Reflect.get(Object(error), 'response')?.status as unknown;
      if (status !== 400 && status !== 401)
        throw new AppError(
          'REVOCATION_FAILED',
          'Google revocation failed. Retry disconnect or revoke access in your Google Account.',
          502,
        );
    }
  }
}
