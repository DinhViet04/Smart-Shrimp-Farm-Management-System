import { NotificationsGateway } from './notifications.gateway.js';

describe('NotificationsGateway security', () => {
  let gateway: NotificationsGateway;
  let verify: jest.Mock;
  let findUser: jest.Mock;
  let handler: jest.Mock;
  const activeUser = { id: 'u1', role: 'FARMER', isActive: true, deletedAt: null, deletionScheduledAt: null };

  function socket(id = 'socket-1'): any {
    return {
      id, connected: true, data: {}, handshake: { auth: { token: 'access' } },
      disconnect: jest.fn(), join: jest.fn().mockResolvedValue(undefined),
    };
  }

  beforeEach(() => {
    jest.useFakeTimers();
    verify = jest.fn().mockResolvedValue({ sub: 'u1', role: 'ADMIN', exp: Date.now() / 1000 + 600 });
    findUser = jest.fn().mockResolvedValue(activeUser);
    handler = jest.fn().mockResolvedValue({ id: 'message-1' });
    gateway = new NotificationsGateway({ verifyAsync: verify } as any, { get: jest.fn() } as any,
      { user: { findUnique: findUser } } as any);
    gateway.registerChatMessageHandler(handler);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('uses current database roles instead of stale token roles', async () => {
    const client = socket();
    await gateway.handleConnection(client);
    expect(client.join).toHaveBeenCalledWith('user_u1');
    expect(client.join).not.toHaveBeenCalledWith('role_ADMIN');
    await gateway.handleSendChatMessage(client, { groupId: 'g1', content: 'hello' });
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ user: { userId: 'u1', role: 'FARMER' } }));
  });

  it.each([
    { sub: 'u1', exp: 1 },
    { sub: 'u1' },
    { sub: 'u1', type: 'account_restore', exp: 9999999999 },
  ])('rejects expired, unbounded or non-access tokens: %j', async (payload) => {
    verify.mockResolvedValue(payload);
    const client = socket();
    await gateway.handleConnection(client);
    expect(client.disconnect).toHaveBeenCalled();
    expect(client.join).not.toHaveBeenCalled();
  });

  it('disconnects when the access token expires', async () => {
    verify.mockResolvedValue({ sub: 'u1', exp: Date.now() / 1000 + 2 });
    const client = socket();
    await gateway.handleConnection(client);
    await jest.advanceTimersByTimeAsync(2000);
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('rejects a sixth connection for the same account', async () => {
    for (let i = 0; i < 5; i++) await gateway.handleConnection(socket(`socket-${i}`));
    const sixth = socket('sixth');
    await gateway.handleConnection(sixth);
    expect(sixth.disconnect).toHaveBeenCalled();
    expect(sixth.join).not.toHaveBeenCalled();
  });

  it('blocks events and disconnects after the account is disabled', async () => {
    const client = socket();
    await gateway.handleConnection(client);
    findUser.mockResolvedValue({ ...activeUser, isActive: false });
    expect(await gateway.handleSendChatMessage(client, { groupId: 'g1', content: 'hello' }))
      .toMatchObject({ ok: false });
    expect(handler).not.toHaveBeenCalled();
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('disconnects idle sockets when the account is disabled', async () => {
    const client = socket();
    await gateway.handleConnection(client);
    findUser.mockResolvedValue({ ...activeUser, isActive: false });
    await jest.advanceTimersByTimeAsync(30_000);
    expect(client.disconnect).toHaveBeenCalledWith(true);
  });

  it('shares the event budget across sockets and reconnects', async () => {
    const first = socket();
    await gateway.handleConnection(first);
    for (let i = 0; i < 60; i++) await gateway.handleSendChatMessage(first, { groupId: 'g1', content: 'hello' });
    gateway.handleDisconnect(first);
    const next = socket('next');
    await gateway.handleConnection(next);
    expect(await gateway.handleSendChatMessage(next, { groupId: 'g1', content: 'hello' })).toMatchObject({ ok: false });
    expect(handler).toHaveBeenCalledTimes(60);
  });

  it('rejects malformed socket payloads before calling the chat handler', async () => {
    const client = socket();
    await gateway.handleConnection(client);
    expect(await gateway.handleSendChatMessage(client, { groupId: 'g1', content: 123 } as any)).toMatchObject({ ok: false });
    expect(handler).not.toHaveBeenCalled();
  });
});
