import { ForbiddenException } from '@nestjs/common';
import { ChatbotService } from './chatbot.service';

describe('ChatbotService access control', () => {
  it('does not use pond data when the user cannot access its farm', async () => {
    const prisma = {
      pond: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'pond-1',
          farmId: 'farm-1',
          farm: { name: 'Farm 1' },
          crops: [],
          waterQualityRecords: [],
        }),
      },
    };
    const farmAccess = {
      assertCanAccessFarm: jest
        .fn()
        .mockRejectedValue(new ForbiddenException('forbidden')),
    };
    const weatherService = {
      getWeather: jest.fn(),
      isWeatherInquiry: jest.fn().mockReturnValue(false),
      buildWeatherContextString: jest.fn(),
    };
    const agentActionService = { handleAgentConversation: jest.fn().mockResolvedValue(null) };
    const chatDataScope = {
      resolveScope: jest.fn().mockResolvedValue({ userId: 'user-1', role: 'TECHNICIAN', farmIds: [] }),
    };
    const chatTools = { describeScope: jest.fn().mockResolvedValue('') };
    const service = new ChatbotService(
      prisma as any,
      farmAccess as any,
      weatherService as any,
      agentActionService as any,
      {} as any,
      chatDataScope as any,
      chatTools as any,
    );

    await expect(
      service.ask(
        { question: 'Tình trạng ao?', pondId: 'pond-1' },
        { userId: 'user-1', role: 'TECHNICIAN' },
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(farmAccess.assertCanAccessFarm).toHaveBeenCalledWith(
      { userId: 'user-1', role: 'TECHNICIAN' },
      'farm-1',
    );
  });
});

describe('ChatbotService – thẻ cho ăn của Nông dân', () => {
  const makeService = (create: jest.Mock, role: string) => {
    const prisma = { pond: { findUnique: jest.fn().mockResolvedValue(null) } };
    const agentActionService = {
      handleAgentConversation: jest.fn().mockResolvedValue(null),
      getActionToolDefinitions: jest.fn().mockReturnValue(
        role === 'FARMER'
          ? [{ type: 'function', function: { name: 'draft_record_feeding', parameters: { type: 'object', properties: {} } } }]
          : [],
      ),
      draftFromToolCall: jest.fn().mockResolvedValue({ isAgentAction: true, answer: 'chọn ao', actionDraft: { intent: 'RECORD_FEEDING' } }),
      stampDraft: jest.fn((d) => d),
    };
    const chatDataScope = { resolveScope: jest.fn().mockResolvedValue({ userId: 'u1', role, farmIds: ['f1'] }) };
    const chatTools = {
      describeScope: jest.fn().mockResolvedValue(''),
      describeRouting: jest.fn().mockReturnValue(''),
      getToolDefinitions: jest.fn().mockReturnValue([]),
      execute: jest.fn(),
    };
    const service = new ChatbotService(
      prisma as any, {} as any, {} as any, agentActionService as any, {} as any, chatDataScope as any, chatTools as any,
    );
    (service as any).openai = { chat: { completions: { create } } };
    return { service, agentActionService };
  };

  it('bắt buộc OpenAI gọi draft_record_feeding khi nông dân nói "tôi muốn cho ăn"', async () => {
    const create = jest.fn().mockResolvedValue({
      choices: [{ message: { tool_calls: [{ id: 't1', type: 'function', function: { name: 'draft_record_feeding', arguments: '{}' } }] } }],
    });
    const { service, agentActionService } = makeService(create, 'FARMER');
    const res: any = await service.ask({ question: 'tôi muốn cho ăn' } as any, { userId: 'u1', role: 'FARMER' });

    expect(create.mock.calls[0][0].tool_choice).toEqual({ type: 'function', function: { name: 'draft_record_feeding' } });
    expect(agentActionService.draftFromToolCall).toHaveBeenCalledWith('draft_record_feeding', {}, expect.anything(), 'tôi muốn cho ăn', expect.anything());
    expect(res.actionDraft.intent).toBe('RECORD_FEEDING');
  });

  it('không ép mở thẻ khi nông dân chỉ hỏi tư vấn', async () => {
    const create = jest.fn().mockResolvedValue({ choices: [{ message: { content: 'Nên cho khoảng 5 kg/cữ.' } }] });
    const { service } = makeService(create, 'FARMER');
    await service.ask({ question: 'hôm nay nên cho ăn bao nhiêu' } as any, { userId: 'u1', role: 'FARMER' });
    expect(create.mock.calls[0][0].tool_choice).toBe('auto');
  });
});

describe('ChatbotService – OpenAI phân loại muốn cho ăn / chỉ hỏi', () => {
  const build = (intent: 'RECORD' | 'QUESTION') => {
    const create = jest.fn().mockResolvedValue({ choices: [{ message: { content: 'Trả lời' } }] });
    const agentActionService = {
      handleAgentConversation: jest.fn().mockResolvedValue(null),
      getActionToolDefinitions: jest.fn().mockReturnValue([
        { type: 'function', function: { name: 'draft_record_feeding', parameters: { type: 'object', properties: {} } } },
      ]),
      draftFromToolCall: jest.fn(),
      stampDraft: jest.fn((d) => d),
    };
    const chatTools = {
      describeScope: jest.fn().mockResolvedValue(''),
      describeRouting: jest.fn().mockReturnValue(''),
      getToolDefinitions: jest.fn().mockReturnValue([
        { type: 'function', function: { name: 'get_feeding_status', parameters: { type: 'object', properties: {} } } },
      ]),
      execute: jest.fn(),
    };
    const feedingAgent = { classifyFeedingIntent: jest.fn().mockResolvedValue(intent) };
    const service = new ChatbotService(
      { pond: { findUnique: jest.fn() } } as any, {} as any, {} as any, agentActionService as any, {} as any,
      { resolveScope: jest.fn().mockResolvedValue({ userId: 'u1', role: 'FARMER', farmIds: ['f1'] }) } as any,
      chatTools as any, feedingAgent as any,
    );
    (service as any).openai = { chat: { completions: { create } } };
    return { service, create, feedingAgent };
  };

  it('QUESTION: không ép và bỏ công cụ ghi cho ăn khỏi lượt hỏi', async () => {
    const { service, create, feedingAgent } = build('QUESTION');
    await service.ask({ question: 'ao 1 hôm qua cho ăn ít quá' } as any, { userId: 'u1', role: 'FARMER' });
    expect(feedingAgent.classifyFeedingIntent).toHaveBeenCalled();
    const req = create.mock.calls[0][0];
    expect(req.tool_choice).toBe('auto');
    expect(req.tools.map((t: any) => t.function.name)).toEqual(['get_feeding_status']);
  });

  it('RECORD: bắt buộc gọi draft_record_feeding', async () => {
    const { service, create } = build('RECORD');
    await service.ask({ question: 'cho ăn ao C1' } as any, { userId: 'u1', role: 'FARMER' });
    expect(create.mock.calls[0][0].tool_choice).toEqual({ type: 'function', function: { name: 'draft_record_feeding' } });
  });
});

describe('ChatbotService – AI điều trị sức khỏe tôm (SHRIMP_TREATMENT)', () => {
  const makeService = (farmIds: string[]) => {
    const prisma = {
      pond: {
        findUnique: jest.fn().mockResolvedValue({
          name: 'Ao 1', areaSize: 1000, depth: 1.5, farmId: 'f1', farm: { name: 'Trại A' },
        }),
      },
      inventory: {
        findMany: jest.fn().mockResolvedValue([
          { itemName: 'Men tiêu hóa Bio', category: 'MEDICINE', quantity: 5, unit: 'kg', description: 'Đường ruột' },
          { itemName: 'Iodine 90', category: 'CHEMICAL', quantity: 0, unit: 'lít', description: 'Sát trùng' },
        ]),
      },
    };
    const agentActionService = { handleAgentConversation: jest.fn() };
    const chatDataScope = { resolveScope: jest.fn().mockResolvedValue({ userId: 'u1', role: 'TECHNICIAN', farmIds }) };
    const create = jest.fn().mockResolvedValue({ choices: [{ message: { content: '1. Chẩn đoán...' } }] });
    const service = new ChatbotService(
      prisma as any, {} as any, {} as any, agentActionService as any, {} as any, chatDataScope as any, {} as any,
    );
    (service as any).openai = { chat: { completions: { create } } };
    return { service, create, agentActionService };
  };

  it('gọi thẳng OpenAI với kho thực tế, chỉ liệt kê hàng còn tồn', async () => {
    const { service, create, agentActionService } = makeService(['f1']);

    const res = await service.ask(
      { question: 'Phác đồ đợt 1?', pondId: 'pond-1', mode: 'SHRIMP_TREATMENT' },
      { userId: 'u1', role: 'TECHNICIAN' },
    );

    expect(res.answer).toBe('1. Chẩn đoán...');
    expect(agentActionService.handleAgentConversation).not.toHaveBeenCalled();
    const systemPrompt = create.mock.calls[0][0].messages[0].content as string;
    expect(systemPrompt).toContain('"Men tiêu hóa Bio"');
    expect(systemPrompt).not.toContain('Iodine 90'); // hết tồn -> không coi là có sẵn
    expect(systemPrompt).toContain('Số lượng cần nhập');
    expect(systemPrompt).toContain('1500 m³');
  });

  it('không dùng dữ liệu ao ngoài phạm vi trang trại của người dùng', async () => {
    const { service, create } = makeService(['other-farm']);

    const res = await service.ask(
      { question: 'Phác đồ?', pondId: 'pond-1', mode: 'SHRIMP_TREATMENT' },
      { userId: 'u1', role: 'TECHNICIAN' },
    );

    expect(res.answer).toContain('không có quyền');
    expect(create).not.toHaveBeenCalled();
  });
});
