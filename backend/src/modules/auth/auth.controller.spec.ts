import { ForbiddenException } from '@nestjs/common';
import { AuthController } from './auth.controller.js';

describe('AuthController token transport', () => {
  const tokens = { accessToken: 'access', refreshToken: 'refresh', user: { id: 'user-1' } };
  let auth: { login: jest.Mock; refreshToken: jest.Mock; logout: jest.Mock };
  let response: any;
  let controller: AuthController;

  beforeEach(() => {
    auth = {
      login: jest.fn().mockResolvedValue(tokens),
      refreshToken: jest.fn().mockResolvedValue(tokens),
      logout: jest.fn().mockResolvedValue({ message: 'ok' }),
    };
    response = { cookie: jest.fn(), setHeader: jest.fn(), clearCookie: jest.fn() };
    controller = new AuthController(auth as any, {} as any, { get: () => 'production' } as any);
  });

  it('keeps web refresh tokens only in a secure HttpOnly cookie', async () => {
    const result = await controller.login({ email: 'a@example.com', password: 'password' }, response, 'cookie');
    expect(result).not.toHaveProperty('refreshToken');
    expect(result).toHaveProperty('accessToken', 'access');
    expect(response.cookie).toHaveBeenCalledWith('ssfm_refresh_token', 'refresh', expect.objectContaining({
      httpOnly: true, secure: true, path: '/api/auth',
    }));
    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
  });

  it('preserves native-client body tokens without setting browser cookies', async () => {
    expect(await controller.login({ email: 'a@example.com', password: 'password' }, response)).toEqual(tokens);
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('never exposes a cookie refresh token in the body, even without the transport header', async () => {
    const request = { headers: { cookie: 'ssfm_refresh_token=old', 'x-ssfm-csrf': '1' } } as any;
    const result = await controller.refresh(request, response);
    expect(auth.refreshToken).toHaveBeenCalledWith('old');
    expect(result).not.toHaveProperty('refreshToken');
    expect(response.cookie).toHaveBeenCalled();
  });

  it('rejects cookie refresh and logout without the CSRF header', async () => {
    const request = { headers: { cookie: 'ssfm_refresh_token=old' } } as any;
    await expect(controller.refresh(request, response)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.logout(request, response)).rejects.toBeInstanceOf(ForbiddenException);
    expect(auth.refreshToken).not.toHaveBeenCalled();
    expect(auth.logout).not.toHaveBeenCalled();
  });

  it('uses only the supplied native token when cookies are also present', async () => {
    const request = { headers: { cookie: 'ssfm_refresh_token=browser-token' } } as any;
    expect(await controller.refresh(request, response, 'native-token')).toEqual(tokens);
    expect(auth.refreshToken).toHaveBeenCalledWith('native-token');
    expect(response.cookie).not.toHaveBeenCalled();
  });

  it('rejects malformed cookies without exposing a URI decoding error', async () => {
    await expect(controller.refresh({ headers: { cookie: 'ssfm_refresh_token=%ZZ', 'x-ssfm-csrf': '1' } } as any, response))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});
