import { ExpoPushService } from './expo-push.service';

describe('ExpoPushService', () => {
  const prismaMock = {
    devicePushToken: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
      findMany: jest.fn(),
    },
  };

  let service: ExpoPushService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ExpoPushService(prismaMock as any);
  });

  it('rejects invalid Expo push tokens on register', async () => {
    const res = await service.registerToken('u1', 'invalid-token', 'android');
    expect(res).toEqual({ registered: false, reason: 'INVALID_TOKEN' });
    expect(prismaMock.devicePushToken.upsert).not.toHaveBeenCalled();
  });

  it('upserts valid Expo push tokens on register', async () => {
    prismaMock.devicePushToken.upsert.mockResolvedValue({});
    const res = await service.registerToken(
      'u1',
      'ExponentPushToken[abc123]',
      'android',
    );
    expect(res).toEqual({ registered: true });
    expect(prismaMock.devicePushToken.upsert).toHaveBeenCalledWith({
      where: { token: 'ExponentPushToken[abc123]' },
      update: { userId: 'u1', platform: 'android' },
      create: {
        userId: 'u1',
        token: 'ExponentPushToken[abc123]',
        platform: 'android',
      },
    });
  });

  it('sends push notification and cleans up DeviceNotRegistered tokens', async () => {
    prismaMock.devicePushToken.findMany.mockResolvedValue([
      { token: 'ExponentPushToken[valid1]', userId: 'u1' },
      { token: 'ExponentPushToken[stale2]', userId: 'u1' },
    ]);
    prismaMock.devicePushToken.deleteMany.mockResolvedValue({ count: 1 });

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          data: [
            { status: 'ok', id: 'ticket-1' },
            { status: 'error', details: { error: 'DeviceNotRegistered' } },
          ],
        }),
    } as any);

    await service.sendToUser('u1', {
      id: 'n1',
      title: 'Cảnh báo pH',
      message: 'Ao 1 vượt ngưỡng',
      level: 'DANGER',
      farmId: 'f1',
      pondId: 'p1',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body).toHaveLength(2);
    expect(body[0].priority).toBe('high');
    expect(body[0].channelId).toBe('alerts-danger');

    expect(prismaMock.devicePushToken.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ['ExponentPushToken[stale2]'] } },
    });

    fetchMock.mockRestore();
  });

  it('gửi cho nhiều người bằng 1 truy vấn token và chia lô 100 message', async () => {
    const devices = Array.from({ length: 150 }, (_, i) => ({
      token: `ExponentPushToken[t${i}]`,
      userId: i < 75 ? 'u1' : 'u2',
    }));
    prismaMock.devicePushToken.findMany.mockResolvedValue(devices);

    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [] }),
    } as any);

    await service.sendToUsers([
      { userId: 'u1', notification: { id: 'n1', title: 'A' } },
      { userId: 'u2', notification: { id: 'n2', title: 'B' } },
    ]);

    expect(prismaMock.devicePushToken.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.devicePushToken.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { in: ['u1', 'u2'] } } }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    const second = JSON.parse(fetchMock.mock.calls[1][1]?.body as string);
    expect(first).toHaveLength(100);
    expect(second).toHaveLength(50);
    expect(second[49].data.notificationId).toBe('n2');

    fetchMock.mockRestore();
  });
});
