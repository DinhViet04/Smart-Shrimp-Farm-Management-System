import { Test, TestingModule } from '@nestjs/testing';
import { NotificationLevel } from '@prisma/client';
import { NotificationsService } from './notifications.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsGateway } from './notifications.gateway';
import { ExpoPushService } from './expo-push.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  const prismaMock = {
    notification: {
      createManyAndReturn: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const gatewayMock = { sendNotificationToUser: jest.fn() };
  const pushMock = { sendToUsers: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: NotificationsGateway, useValue: gatewayMock },
        { provide: ExpoPushService, useValue: pushMock },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('gửi hàng loạt: 1 truy vấn, bỏ người nhận trùng, phát đúng id thật', async () => {
    prismaMock.notification.createManyAndReturn.mockImplementation(
      ({ data }: { data: Array<{ userId: string }> }) =>
        Promise.resolve(data.map((d, i) => ({ ...d, id: `n${i}` }))),
    );

    await service.notifyWaterQualityUpdate({
      farmId: 'f1',
      pondId: 'p1',
      pondName: 'Ao 1',
      farmName: 'Trại A',
      technicianName: 'KTV',
      recipientUserIds: ['u1', 'u2', 'u1', ''],
      level: NotificationLevel.WARNING,
      title: 'Cảnh báo',
      message: 'DO thấp',
    });

    expect(prismaMock.notification.createManyAndReturn).toHaveBeenCalledTimes(
      1,
    );
    const { data } =
      prismaMock.notification.createManyAndReturn.mock.calls[0][0];
    expect(data.map((d: { userId: string }) => d.userId)).toEqual(['u1', 'u2']);

    expect(gatewayMock.sendNotificationToUser).toHaveBeenCalledTimes(2);
    expect(gatewayMock.sendNotificationToUser).toHaveBeenCalledWith(
      'u2',
      expect.objectContaining({
        id: 'n1',
        pondName: 'Ao 1',
        farmName: 'Trại A',
      }),
    );
    expect(pushMock.sendToUsers).toHaveBeenCalledTimes(1);
    expect(pushMock.sendToUsers.mock.calls[0][0]).toHaveLength(2);
  });

  it('không làm gì khi không có người nhận', async () => {
    const result = await service.notifyGrowthUpdate({
      farmId: 'f1',
      pondId: 'p1',
      pondName: 'Ao 1',
      farmName: 'Trại A',
      technicianName: 'KTV',
      recipientUserIds: [],
      level: NotificationLevel.INFO,
      title: 't',
      message: 'm',
    });
    expect(result).toEqual([]);
    expect(prismaMock.notification.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('dọn dẹp chỉ xoá thông báo ĐÃ ĐỌC quá hạn', async () => {
    prismaMock.notification.deleteMany.mockResolvedValue({ count: 3 });
    const count = await service.cleanupOldReadNotifications(60);
    expect(count).toBe(3);
    const { where } = prismaMock.notification.deleteMany.mock.calls[0][0];
    expect(where.isRead).toBe(true);
    expect(where.createdAt.lt).toBeInstanceOf(Date);
  });
});
