import { ArticleExtractorService } from './article-extractor.service';
import { ChatbotService } from './chatbot.service';
import { ChatToolsService } from './data-scope/chat-tools.service';
import { TrustedSourceSearchService } from './trusted-source-search.service';
import {
  DEFAULT_TRUSTED_SOURCES,
  getTrustedDomains,
  isAllowedTrustedUrl,
} from './trusted-sources.config';

describe('trusted-sources.config', () => {
  it('mặc định dùng tepbac.com và thuysanvietnam.com.vn', () => {
    expect(getTrustedDomains('')).toEqual(['tepbac.com', 'thuysanvietnam.com.vn']);
  });

  it('chỉ chấp nhận URL hợp lệ thuộc whitelist domain tin cậy', () => {
    expect(isAllowedTrustedUrl('https://tepbac.com/tin-tuc/full/benh-tom-123.html')).toBe(true);
    expect(isAllowedTrustedUrl('https://www.thuysanvietnam.com.vn/ky-thuat-nuoi-tom/')).toBe(true);
    expect(isAllowedTrustedUrl('https://news.tepbac.com/bai-viet')).toBe(true);

    // Chặn domain ngoài, giả mạo hậu tố, nội bộ, giao thức lạ
    expect(isAllowedTrustedUrl('https://example.com/tom')).toBe(false);
    expect(isAllowedTrustedUrl('https://tepbac.com.evil.org/bai-viet')).toBe(false);
    expect(isAllowedTrustedUrl('http://localhost:3000/api')).toBe(false);
    expect(isAllowedTrustedUrl('http://127.0.0.1/admin')).toBe(false);
    expect(isAllowedTrustedUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('ArticleExtractorService', () => {
  const extractor = new ArticleExtractorService();

  it('trích xuất sạch tiêu đề và nội dung chính từ HTML, bỏ menu/script/footer', () => {
    const html = `
      <html>
        <head>
          <meta property="og:title" content="Cách phòng trị bệnh EHP trên tôm thẻ chân trắng" />
          <style>.ads { display: none; }</style>
        </head>
        <body>
          <nav>Trang chủ | Tin tức | Liên hệ</nav>
          <article>
            <h1>Cách phòng trị bệnh EHP trên tôm thẻ chân trắng</h1>
            <p>Vi bào tử trùng EHP (Enterocytozoon hepatopenaei) gây hiện tượng tôm chậm lớn, phân đàn rõ rệt sau 30 ngày nuôi.</p>
            <p>Biện pháp phòng ngừa quan trọng nhất là kiểm tra PCR tôm giống trước khi thả, cải tạo đáy ao kỹ bằng vôi nóng CaO liều 150-200 kg/1.000m² và duy trì pH ổn định từ 7.8 đến 8.2.</p>
            <script>console.log('tracking')</script>
          </article>
          <footer>Bản quyền thuộc Tép Bạc</footer>
        </body>
      </html>
    `;

    const result = extractor.extractFromHtml(
      html,
      'https://tepbac.com/tin-tuc/full/ehp-tom.html',
      DEFAULT_TRUSTED_SOURCES[0],
    );

    expect(result).not.toBeNull();
    expect(result!.title).toBe('Cách phòng trị bệnh EHP trên tôm thẻ chân trắng');
    expect(result!.domain).toBe('tepbac.com');
    expect(result!.content).toContain('Vi bào tử trùng EHP');
    expect(result!.content).toContain('150-200 kg/1.000m²');
    expect(result!.content).not.toContain('console.log');
    expect(result!.content).not.toContain('Bản quyền thuộc Tép Bạc');
  });

  it('từ chối tải URL không nằm trong danh sách nguồn tin cậy', async () => {
    const res = await extractor.extractFromUrl('https://evil-site.com/bai-viet');
    expect(res).toBeNull();
  });
});

describe('TrustedSourceSearchService', () => {
  it('tìm trong nguồn tin cậy -> lọc bỏ link ngoài -> trích bài -> trả câu trả lời kèm link nguồn', async () => {
    const extractor = {
      extractFromUrl: jest.fn().mockResolvedValue({
        url: 'https://tepbac.com/tin-tuc/full/ehp.html',
        title: 'Phòng trị EHP trên tôm',
        domain: 'tepbac.com',
        sourceName: 'Tép Bạc',
        content: 'Bệnh EHP do vi bào tử trùng gây chậm lớn. Phòng bằng PCR giống và xử lý đáy ao bằng vôi nóng.',
        snippet: 'Bệnh EHP do vi bào tử trùng gây chậm lớn...',
      }),
    };

    const service = new TrustedSourceSearchService(extractor as any);
    const responsesCreate = jest.fn().mockResolvedValue({
      output_text: 'Tóm tắt từ Tép Bạc về EHP',
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: 'Tóm tắt...',
              annotations: [
                { type: 'url_citation', url: 'https://evil.com/fake', title: 'Link lạ' },
                {
                  type: 'url_citation',
                  url: 'https://tepbac.com/tin-tuc/full/ehp.html?utm_source=openai',
                  title: 'Phòng trị EHP trên tôm',
                },
              ],
            },
          ],
        },
      ],
    });
    const completionsCreate = jest.fn().mockResolvedValue({
      choices: [{ message: { content: '- **Nguyên nhân**: Vi bào tử trùng EHP gây chậm lớn.\n- **Phòng ngừa**: Xét nghiệm PCR giống và cải tạo đáy ao.' } }],
    });

    (service as any).openai = {
      responses: { create: responsesCreate },
      chat: { completions: { create: completionsCreate } },
    };

    const res = await service.searchAndExtract('Bệnh EHP trên tôm là gì?');

    expect(res.found).toBe(true);
    expect(res.answer).toContain('Vi bào tử trùng EHP');
    expect(res.sources).toHaveLength(1);
    expect(res.sources[0]).toMatchObject({
      title: 'Phòng trị EHP trên tôm',
      url: 'https://tepbac.com/tin-tuc/full/ehp.html',
      domain: 'tepbac.com',
      sourceName: 'Tép Bạc',
      kind: 'WEB',
    });

    // Đảm bảo dùng web_search tương thích gpt-4o-mini và giới hạn truy vấn trong 2 nguồn tin cậy
    expect(responsesCreate.mock.calls[0][0].tools).toEqual([{ type: 'web_search' }]);
    expect(responsesCreate.mock.calls[0][0].input).toContain('site:tepbac.com OR site:thuysanvietnam.com.vn');
    expect(extractor.extractFromUrl).toHaveBeenCalledTimes(1);
    expect(extractor.extractFromUrl).toHaveBeenCalledWith(
      'https://tepbac.com/tin-tuc/full/ehp.html',
      DEFAULT_TRUSTED_SOURCES,
    );
  });

  it('trả về found=false (không dùng Tầng 4) khi không có bài phù hợp trong nguồn tin cậy', async () => {
    const extractor = { extractFromUrl: jest.fn() };
    const service = new TrustedSourceSearchService(extractor as any);
    (service as any).openai = {
      responses: {
        create: jest.fn().mockResolvedValue({ output_text: 'NO_RELEVANT_ARTICLE', output: [] }),
      },
      chat: { completions: { create: jest.fn() } },
    };

    const res = await service.searchAndExtract('Cách lập trình lượng tử?');

    expect(res.found).toBe(false);
    expect(res.sources).toEqual([]);
    expect(res.answer).toContain('chưa tìm thấy thông tin phù hợp');
    expect(extractor.extractFromUrl).not.toHaveBeenCalled();
  });

  it('vẫn trả câu trả lời + link tin cậy nếu trang nguồn chặn fetch trực tiếp nhưng OpenAI đã đọc được bài', async () => {
    const extractor = { extractFromUrl: jest.fn().mockResolvedValue(null) };
    const service = new TrustedSourceSearchService(extractor as any);
    (service as any).openai = {
      responses: {
        create: jest.fn().mockResolvedValue({
          output_text: 'Theo bài viết, cần giữ độ kiềm 120-160 mg/L khi tôm lột xác.',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: 'Theo bài viết...',
                  annotations: [
                    {
                      type: 'url_citation',
                      url: 'https://thuysanvietnam.com.vn/quan-ly-do-kiem-ao-tom/',
                      title: 'Quản lý độ kiềm ao nuôi tôm',
                    },
                  ],
                },
              ],
            },
          ],
        }),
      },
      chat: { completions: { create: jest.fn() } },
    };

    const res = await service.searchAndExtract('Quản lý độ kiềm khi tôm lột xác');

    expect(res.found).toBe(true);
    expect(res.answer).toContain('120-160 mg/L');
    expect(res.sources).toHaveLength(1);
    expect(res.sources[0].url).toBe('https://thuysanvietnam.com.vn/quan-ly-do-kiem-ao-tom/');
    expect(res.sources[0].domain).toBe('thuysanvietnam.com.vn');
  });
});

describe('ChatbotService – luồng RAG -> Nguồn tin cậy -> NOT_FOUND (bỏ Tầng 4)', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const makeService = (trustedResult: { found: boolean; answer: string; sources: any[] }) => {
    const prisma = {
      pond: { findUnique: jest.fn().mockResolvedValue(null) },
      farm: { findFirst: jest.fn().mockResolvedValue(null) },
      inventory: { findMany: jest.fn().mockResolvedValue([]) },
      knowledgeChunk: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const farmAccess = { getAccessibleFarmIds: jest.fn().mockResolvedValue([]) };
    const weatherService = {
      isWeatherInquiry: jest.fn().mockReturnValue(false),
      getWeather: jest.fn(),
      buildWeatherContextString: jest.fn(),
    };
    const agentActionService = {
      handleAgentConversation: jest.fn().mockResolvedValue(null),
      getActionToolDefinitions: jest.fn().mockReturnValue([]),
    };
    const chatDataScope = {
      resolveScope: jest.fn().mockResolvedValue({ userId: 'u1', role: 'FARM_MANAGER', farmIds: [] }),
    };
    const chatTools = {
      describeScope: jest.fn().mockResolvedValue(''),
      describeRouting: jest.fn().mockReturnValue(''),
      getToolDefinitions: jest.fn().mockReturnValue([]),
    };
    const trustedSourceSearch = {
      searchAndExtract: jest.fn().mockResolvedValue(trustedResult),
    };

    const service = new ChatbotService(
      prisma as any,
      farmAccess as any,
      weatherService as any,
      agentActionService as any,
      {} as any,
      chatDataScope as any,
      chatTools as any,
      undefined,
      trustedSourceSearch as any,
    );
    return { service, trustedSourceSearch };
  };

  it('khi Python RAG trả hasLocalKnowledge=false -> chuyển sang Tầng 3 và trả link nguồn', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'NONE',
      }),
    }) as any;

    const { service, trustedSourceSearch } = makeService({
      found: true,
      answer: 'Dữ liệu trích từ bài viết Tép Bạc về bệnh TPD.',
      sources: [
        {
          title: 'Bệnh mờ đục hậu ấu trùng TPD',
          url: 'https://tepbac.com/tin-tuc/full/benh-tpd.html',
          domain: 'tepbac.com',
          sourceName: 'Tép Bạc',
          snippet: 'TPD gây mờ đục...',
          kind: 'WEB',
        },
      ],
    });

    const res: any = await service.ask(
      { question: 'Bệnh TPD trên tôm giống là gì?' },
      { userId: 'u1', role: 'FARM_MANAGER' },
    );

    expect(trustedSourceSearch.searchAndExtract).toHaveBeenCalledTimes(1);
    expect(res.sourceType).toBe('TRUSTED_WEB');
    expect(res.sources).toHaveLength(1);
    expect(res.sources[0].url).toBe('https://tepbac.com/tin-tuc/full/benh-tpd.html');
  });

  it('khi cả RAG và nguồn tin cậy đều không có -> trả NOT_FOUND', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'NONE',
      }),
    }) as any;

    const { service } = makeService({
      found: false,
      answer: 'Hiện tại hệ thống chưa tìm thấy thông tin phù hợp.',
      sources: [],
    });

    const res: any = await service.ask(
      { question: 'Chủ đề không tồn tại trong nuôi tôm' },
      { userId: 'u1', role: 'FARM_MANAGER' },
    );

    expect(res.sourceType).toBe('NOT_FOUND');
    expect(res.sources).toEqual([]);
    expect(res.answer).toContain('chưa tìm thấy thông tin phù hợp');
  });

  it('chặn OpenAI tự trả lời kiến thức tự do ở lượt 0 (vd hỏi ngắn "DIV1") để đi qua RAG -> Nguồn tin cậy', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'NONE',
      }),
    }) as any;

    const { service, trustedSourceSearch } = makeService({
      found: true,
      answer: 'DIV1 (Decapod Iridescent Virus 1) là virus ánh kim gây bệnh nguy hiểm trên tôm thẻ chân trắng.',
      sources: [
        {
          title: 'Bệnh virus ánh kim DIV1 trên tôm',
          url: 'https://tepbac.com/tin-tuc/full/benh-div1-tren-tom.html',
          domain: 'tepbac.com',
          sourceName: 'Tép Bạc',
          snippet: 'DIV1 là virus ánh kim...',
          kind: 'WEB',
        },
      ],
    });

    // Giả lập OpenAI ở answerWithDataTools lượt 0 không gọi tool mà tự bịa câu trả lời ngoài lề
    (service as any).openai = {
      chat: {
        completions: {
          create: jest.fn().mockResolvedValue({
            choices: [{ message: { content: 'DIV1 là virus gây bệnh cho ong mật...' } }],
          }),
        },
      },
    };

    const res: any = await service.ask(
      { question: 'DIV1' },
      { userId: 'u1', role: 'FARM_MANAGER' },
    );

    expect(trustedSourceSearch.searchAndExtract).toHaveBeenCalledTimes(1);
    expect(res.sourceType).toBe('TRUSTED_WEB');
    expect(res.answer).toContain('Decapod Iridescent Virus 1');
    expect(res.answer).not.toContain('ong mật');
    expect(res.sources[0].url).toBe('https://tepbac.com/tin-tuc/full/benh-div1-tren-tom.html');
  });

  it('role FARM_MANAGER hỏi xử lý bệnh chung ("Tôm bị lờ đờ / thân đốm trắng thì xử lí như thế nào") đi thẳng RAG -> Nguồn tin cậy, KHÔNG lan man tra cứu ao', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'NONE',
      }),
    }) as any;

    const { service, trustedSourceSearch } = makeService({
      found: true,
      answer: '**Cách xử lý tôm bị đốm trắng:**\n- Cách ly ao bệnh, không xả nước trực tiếp ra môi trường...',
      sources: [
        {
          title: 'Bệnh đốm trắng trên tôm thẻ chân trắng và cách phòng trị',
          url: 'https://tepbac.com/tin-tuc/full/benh-dom-trang-tren-tom.html',
          domain: 'tepbac.com',
          sourceName: 'Tép Bạc',
          snippet: 'Bệnh đốm trắng...',
          kind: 'WEB',
        },
      ],
    });

    const dataToolCreate = jest.fn();
    (service as any).openai = {
      chat: { completions: { create: dataToolCreate } },
    };

    for (const q of [
      'Tôm bị lờ đờ thì xử lí như thế nào',
      'Tôm bị thân đốm trắng thì xử lí như thế nào',
    ]) {
      const res: any = await service.ask({ question: q }, { userId: 'u1', role: 'FARM_MANAGER' });
      expect(res.sourceType).toBe('TRUSTED_WEB');
      expect(res.sources).toHaveLength(1);
      expect(res.sources[0].url).toContain('tepbac.com');
    }

    // Không hề gọi vòng OpenAI Tool-Calling để đi lục lọi Ao A1/A2/A3
    expect(dataToolCreate).not.toHaveBeenCalled();
    expect(trustedSourceSearch.searchAndExtract).toHaveBeenCalledTimes(2);
  });

  it('vẫn gọi Tool-Calling bình thường khi Manager hỏi có nêu tên ao cụ thể ("Ao A1 tôm bị lờ đờ...")', async () => {
    const { service } = makeService({ found: false, answer: '', sources: [] });
    const dataToolCreate = jest.fn().mockResolvedValue({
      choices: [{ message: { tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'query_shrimp_health', arguments: '{"pondName":"Ao A1"}' } }] } }],
    });
    const chatTools = (service as any).chatTools;
    chatTools.execute = jest.fn().mockResolvedValue({ totalRecords: 1, records: [{ pond: 'Ao A1', status: 'LETHARGIC' }] });
    dataToolCreate
      .mockResolvedValueOnce({
        choices: [{ message: { tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'query_shrimp_health', arguments: '{"pondName":"Ao A1"}' } }] } }],
      })
      .mockResolvedValueOnce({
        choices: [{ message: { content: 'Ao A1 ghi nhận tôm lờ đờ...' } }],
      });
    (service as any).openai = {
      chat: { completions: { create: dataToolCreate } },
    };

    const res: any = await service.ask(
      { question: 'Ao A1 tôm bị lờ đờ thì xử lí như thế nào' },
      { userId: 'u1', role: 'FARM_MANAGER' },
    );

    expect(chatTools.execute).toHaveBeenCalledWith('query_shrimp_health', { pondName: 'Ao A1' }, expect.anything());
    expect(res.answer).toContain('Ao A1');
  });

  it('hỏi dữ liệu ao không tồn tại ("Hôm nay ao Z999 cho ăn bao nhiêu kg?") -> trả lời lịch sự theo phạm vi ao, KHÔNG đẩy sang Tép Bạc', async () => {
    const { service, trustedSourceSearch } = makeService({
      found: false,
      answer: 'Tép Bạc fallback không nên bị gọi',
      sources: [],
    });
    const chatTools = (service as any).chatTools;
    chatTools.getAvailableFarmsAndPonds = jest.fn().mockResolvedValue([
      { farmName: 'Trại A', ponds: ['Ao A1', 'Ao A2', 'Ao A3'] },
    ]);

    // Case 1: OpenAI trả lời trực tiếp ở lượt 0 dựa trên scopeSummary
    (service as any).openai = {
      chat: {
        completions: {
          create: jest.fn().mockResolvedValue({
            choices: [
              {
                message: {
                  content:
                    'Dạ, trong hệ thống trang trại của bạn hiện không có **Ao Z999**. Các ao hiện có là: **Ao A1, Ao A2, Ao A3**. Bạn muốn kiểm tra lượng cho ăn hôm nay của ao nào ạ?',
                },
              },
            ],
          }),
        },
      },
    };

    const res1: any = await service.ask(
      { question: 'Hôm nay ao Z999 cho ăn bao nhiêu kg?' },
      { userId: 'u1', role: 'FARM_MANAGER' },
    );

    expect(trustedSourceSearch.searchAndExtract).not.toHaveBeenCalled();
    expect(res1.answer).toContain('Ao Z999');
    expect(res1.answer).toContain('Ao A1');
    expect(res1.answer).not.toContain('Tép Bạc');

    // Case 2: Nếu OpenAI trả KNOWLEDGE nhầm hoặc lỗi -> vẫn trả farm-data fallback, không search web
    (service as any).openai = {
      chat: {
        completions: {
          create: jest.fn().mockResolvedValue({
            choices: [{ message: { content: 'KNOWLEDGE' } }],
          }),
        },
      },
    };

    const res2: any = await service.ask(
      { question: 'Hôm nay ao Z999 cho ăn bao nhiêu kg?' },
      { userId: 'u1', role: 'FARM_MANAGER' },
    );

    expect(trustedSourceSearch.searchAndExtract).not.toHaveBeenCalled();
    expect(res2.answer).toContain('không tìm thấy Ao Z999');
    expect(res2.answer).toContain('Ao A1');
    expect(res2.answer).toContain('Ao A2');
    expect(res2.answer).not.toContain('tepbac.com');
  });

  it('ChatToolsService trả về pondNotFound kèm danh sách ao thật khi truy vấn ao không tồn tại (Ao Z999)', async () => {
    const prisma = {
      pond: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'p1', name: 'Ao A1' },
          { id: 'p2', name: 'Ao A2' },
        ]),
      },
      farm: {
        findMany: jest.fn().mockResolvedValue([
          { name: 'Trại A', ponds: [{ name: 'Ao A1' }, { name: 'Ao A2' }] },
        ]),
      },
    };
    const scopeService = {
      pondWhere: jest.fn().mockReturnValue({}),
      farmWhere: jest.fn().mockReturnValue({}),
    };
    const tools = new ChatToolsService(prisma as any, scopeService as any);

    const result: any = await tools.execute(
      'get_feeding_status',
      { pondName: 'Ao Z999' },
      { userId: 'u1', role: 'FARM_MANAGER', farmIds: ['f1'] },
    );

    expect(result.pondNotFound).toBe(true);
    expect(result.requestedPondName).toBe('Ao Z999');
    expect(result.availablePonds).toEqual(['Ao A1', 'Ao A2']);
    expect(result.message).toContain('Không tìm thấy ao "Ao Z999"');
  });

  it('role TECHNICIAN hỏi cách xử lý tôm lờ đờ + đối chiếu thuốc sẵn trong kho -> nạp kho từ mọi trại được phân công và đi qua RAG/Nguồn tin cậy, KHÔNG liệt kê danh sách ao lỗi', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'NONE',
      }),
    }) as any;

    const { service, trustedSourceSearch } = makeService({
      found: true,
      answer:
        '**Cách xử lý tôm bị lờ đờ:**\n- Kiểm tra DO, pH, NH3, tăng quạt nước.\n- **Đối chiếu kho:** ✅ [CÓ SẴN TRONG KHO] **Vitamin C** (GrowBest Farm), **Men tiêu hóa BZT** (Hoàng Anh Long).',
      sources: [
        {
          title: 'Xử lý tình trạng tôm lờ đờ bỏ ăn',
          url: 'https://tepbac.com/tin-tuc/full/tom-lo-do-bo-an.html',
          domain: 'tepbac.com',
          sourceName: 'Tép Bạc',
          snippet: 'Tôm lờ đờ...',
          kind: 'WEB',
        },
      ],
    });

    (service as any).farmAccess.getAccessibleFarmIds = jest
      .fn()
      .mockResolvedValue(['farm-1', 'farm-2']);
    (service as any).prisma.inventory.findMany = jest.fn().mockResolvedValue([
      {
        itemName: 'Vitamin C',
        category: 'MEDICINE',
        quantity: 20,
        unit: 'kg',
        description: 'Tăng sức đề kháng, giảm stress cho tôm',
        minThreshold: 5,
        farm: { name: 'GrowBest Farm' },
      },
      {
        itemName: 'Men tiêu hóa BZT',
        category: 'MEDICINE',
        quantity: 15,
        unit: 'gói',
        description: 'Xử lý đáy và hỗ trợ tiêu hóa',
        minThreshold: 3,
        farm: { name: 'Hoàng Anh Long' },
      },
    ]);
    const dataToolCreate = jest.fn();
    (service as any).openai = { chat: { completions: { create: dataToolCreate } } };

    const res: any = await service.ask(
      {
        question:
          'nếu tôm bị lờ đờ thì tôi phải làm như thế nào và sử dụng thuốc gì có sẵn ở trong kho',
      },
      { userId: 'tech-1', role: 'TECHNICIAN' },
    );

    expect(dataToolCreate).not.toHaveBeenCalled();
    expect(trustedSourceSearch.searchAndExtract).toHaveBeenCalledTimes(1);
    const passedContext = trustedSourceSearch.searchAndExtract.mock.calls[0][1]?.pondRealtimeContext || '';
    expect(passedContext).toContain('Vitamin C');
    expect(passedContext).toContain('GrowBest Farm');
    expect(passedContext).toContain('Men tiêu hóa BZT');
    expect(passedContext).toContain('Hoàng Anh Long');
    expect(res.sourceType).toBe('TRUSTED_WEB');
    expect(res.answer).toContain('Vitamin C');
    expect(res.answer).not.toContain('chưa tìm thấy bản ghi dữ liệu phù hợp');
  });

  it('câu hỏi tra cứu kho thuần túy ("trong kho còn những thuốc gì?") vẫn đi qua Tool-Calling', async () => {
    const { service, trustedSourceSearch } = makeService({ found: false, answer: '', sources: [] });
    const chatTools = (service as any).chatTools;
    chatTools.execute = jest.fn().mockResolvedValue({
      totalItems: 1,
      items: [{ itemName: 'Yucca', quantity: 10, unit: 'lít' }],
    });
    const dataToolCreate = jest
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  id: 'tc-inv',
                  type: 'function',
                  function: { name: 'query_inventory', arguments: '{}' },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        choices: [{ message: { content: 'Trong kho hiện còn **Yucca**: 10 lít.' } }],
      });
    (service as any).openai = { chat: { completions: { create: dataToolCreate } } };

    const res: any = await service.ask(
      { question: 'trong kho hiện còn những thuốc gì?' },
      { userId: 'tech-1', role: 'TECHNICIAN' },
    );

    expect(chatTools.execute).toHaveBeenCalledWith('query_inventory', {}, expect.anything());
    expect(trustedSourceSearch.searchAndExtract).not.toHaveBeenCalled();
    expect(res.answer).toContain('Yucca');
  });

  it('làm sạch ký hiệu thô (###, ---, link inline, [CÓ SẴN TRONG KHO], ->) trong câu trả lời chatbox', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        answer: '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'NONE',
      }),
    }) as any;

    const { service } = makeService({
      found: true,
      answer:
        '### Cách xử lý tôm lờ đờ\n---\n- Tăng quạt nước -> ổn định DO ([tepbac.com](https://tepbac.com/tin-tuc/123.html?utm_source=openai))\n- Vitamin C: ✅ [CÓ SẴN TRONG KHO] (25 kg)\n- Kháng sinh: ⚠️ [KHO HIỆN CHƯA CÓ]',
      sources: [
        {
          title: 'Xử lý tôm lờ đờ',
          url: 'https://tepbac.com/tin-tuc/123.html',
          domain: 'tepbac.com',
          sourceName: 'Tép Bạc',
          snippet: '...',
          kind: 'WEB',
        },
      ],
    });

    const res: any = await service.ask(
      { question: 'Tôm bị lờ đờ thì xử lí như thế nào' },
      { userId: 'tech-1', role: 'TECHNICIAN' },
    );

    expect(res.answer).not.toContain('###');
    expect(res.answer).not.toContain('---');
    expect(res.answer).not.toContain('utm_source=openai');
    expect(res.answer).not.toContain('[CÓ SẴN TRONG KHO]');
    expect(res.answer).not.toContain('[KHO HIỆN CHƯA CÓ]');
    expect(res.answer).not.toContain(' -> ');
    expect(res.answer).toContain('**Cách xử lý tôm lờ đờ**');
    expect(res.answer).toContain('**Có sẵn trong kho**');
    expect(res.answer).toContain('**Kho hiện chưa có**');
    expect(res.answer).toContain(' → ');
  });
});

