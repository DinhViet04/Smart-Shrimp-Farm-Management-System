import { ChatGroupsService } from './chat-groups.service.js';

describe('ChatGroupsService attachment security and persistence', () => {
  const user = { userId: 'u1', role: 'FARMER' };
  const origin = 'https://test.supabase.co';
  const objectUrl = `${origin}/storage/v1/object/authenticated/chat-attachments/g1/file.pdf`;
  const group = {
    id: 'g1', type: 'DIRECT', farmId: null,
    members: [{ userId: 'u1', user: { id: 'u1', fullName: 'User', role: 'FARMER' } }],
  };
  let prisma: any;
  let gateway: any;
  let service: ChatGroupsService;
  let fetchMock: jest.SpyInstance;
  const previousEnv = { ...process.env };

  beforeEach(() => {
    process.env.SUPABASE_URL = origin;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only-key';
    process.env.SUPABASE_STORAGE_BUCKET = 'chat-attachments';
    prisma = {
      chatGroup: { findFirst: jest.fn().mockResolvedValue(group), update: jest.fn().mockResolvedValue({}) },
      chatGroupMember: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      chatMessage: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ ...data, sender: { id: 'u1' }, replyTo: null })),
      },
    };
    gateway = { sendChatMessageToUsers: jest.fn(), sendChatReceiptToUsers: jest.fn() };
    service = new ChatGroupsService(prisma, {} as any, gateway);
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...previousEnv };
  });

  function privateBucketAndSignature() {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ public: false }) });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => [{
      path: 'g1/file.pdf', signedURL: '/object/sign/chat-attachments/g1/file.pdf?token=temporary', error: null,
    }] });
  }

  it('denies an outsider before issuing storage requests', async () => {
    await expect(service.getGroupMessages('g1', { userId: 'outsider', role: 'FARMER' })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.chatMessage.findMany).not.toHaveBeenCalled();
  });

  it('refuses to serve private chat files from a public bucket', async () => {
    prisma.chatMessage.findMany.mockResolvedValue([{ attachmentUrl: objectUrl }]);
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ public: true }) });
    await expect(service.getGroupMessages('g1', user)).rejects.toThrow('private');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('signs legacy public references only after authorizing the reader', async () => {
    prisma.chatMessage.findMany.mockResolvedValue([{ id: 'm1', attachmentUrl: objectUrl.replace('/authenticated/', '/public/') }]);
    privateBucketAndSignature();
    const result = await service.getGroupMessages('g1', user);
    expect(result[0].attachmentUrl).toBe(`${origin}/storage/v1/object/sign/chat-attachments/g1/file.pdf?token=temporary`);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toEqual({ paths: ['g1/file.pdf'], expiresIn: 900 });
  });

  it.each([
    'https://attacker.example/file.pdf',
    `${origin}/storage/v1/object/authenticated/chat-attachments/other-group/file.pdf`,
    `${origin}/storage/v1/object/authenticated/chat-attachments/g1/%2Fother.pdf`,
  ])('rejects attachment references outside the authorized group: %s', async (attachmentUrl) => {
    await expect(service.sendMessage('g1', '', user, { attachmentUrl })).rejects.toThrow();
    expect(prisma.chatMessage.create).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not leak arbitrary historical attachment links', async () => {
    prisma.chatMessage.findMany.mockResolvedValue([{ attachmentUrl: 'javascript:alert(1)' }]);
    expect(await service.getGroupMessages('g1', user)).toEqual([{ attachmentUrl: null }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stores a stable private reference and delivers only a temporary URL', async () => {
    privateBucketAndSignature();
    const result = await service.sendMessage('g1', '', user, { attachmentUrl: objectUrl });
    expect(prisma.chatMessage.create.mock.calls[0][0].data.attachmentUrl).toBe(objectUrl);
    expect(result.attachmentUrl).toContain('/object/sign/');
    expect(gateway.sendChatMessageToUsers).toHaveBeenCalledWith(['u1'], expect.objectContaining({ attachmentUrl: result.attachmentUrl }));
  });

  it('does not acknowledge or broadcast messages when the database write fails', async () => {
    prisma.chatMessage.create.mockRejectedValue(new Error('database unavailable'));
    await expect(service.sendMessage('g1', 'hello', user)).rejects.toThrow('database unavailable');
    expect(gateway.sendChatMessageToUsers).not.toHaveBeenCalled();
  });

  it('returns the saved message on retry without broadcasting it twice', async () => {
    const saved = { id: 'saved-message', content: 'hello', attachmentUrl: null };
    prisma.chatMessage.create.mockResolvedValueOnce(saved).mockRejectedValueOnce({ code: 'P2002' });
    prisma.chatMessage.findUniqueOrThrow = jest.fn().mockResolvedValue(saved);
    await service.sendMessage('g1', 'hello', user, { clientMessageId: 'request-1' });
    expect(await service.sendMessage('g1', 'hello', user, { clientMessageId: 'request-1' })).toEqual(saved);
    const first = prisma.chatMessage.create.mock.calls[0][0];
    const second = prisma.chatMessage.create.mock.calls[1][0];
    expect(second.data.id).toBe(first.data.id);
    expect(gateway.sendChatMessageToUsers).toHaveBeenCalledTimes(1);
  });

  it('does not broadcast before the database confirms persistence', async () => {
    let finish!: (value: any) => void;
    prisma.chatMessage.create.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const pending = service.sendMessage('g1', 'hello', user);
    await new Promise((resolve) => setImmediate(resolve));
    expect(gateway.sendChatMessageToUsers).not.toHaveBeenCalled();
    finish({ id: 'm1', content: 'hello' });
    await pending;
    expect(gateway.sendChatMessageToUsers).toHaveBeenCalled();
  });

  it('rejects fake PDF bytes before upload', async () => {
    await expect(service.uploadAttachment('g1', {
      originalname: 'fake.pdf', mimetype: 'application/pdf', buffer: Buffer.from('<script>bad</script>'), size: 20,
    }, user)).rejects.toThrow('định dạng');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates new attachment buckets as private', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    fetchMock.mockResolvedValueOnce({ ok: true });
    fetchMock.mockResolvedValueOnce({ ok: true });
    const result = await service.uploadAttachment('g1', {
      originalname: 'file.pdf', mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.7'), size: 8,
    }, user);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body as string)).toMatchObject({ public: false });
    expect(result.attachmentUrl).toContain('/object/authenticated/chat-attachments/g1/');
  });
});
