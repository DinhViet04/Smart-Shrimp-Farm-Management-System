import { ArticleExtractorService } from './article-extractor.service';
import { ChatbotService } from './chatbot.service';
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
});

