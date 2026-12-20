import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import {
  ArticleExtractorService,
  ExtractedArticle,
} from './article-extractor.service';
import {
  getTrustedSources,
  matchTrustedSource,
  TrustedSourceConfig,
} from './trusted-sources.config';

export interface TrustedCitationSource {
  title: string;
  url: string;
  domain: string;
  sourceName: string;
  snippet: string;
  kind: 'WEB';
}

export interface TrustedSearchResult {
  found: boolean;
  answer: string;
  sources: TrustedCitationSource[];
}

interface RawUrlCitation {
  url: string;
  title: string;
}

interface CacheEntry {
  createdAt: number;
  result: TrustedSearchResult;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 phút
const MAX_CACHE_ENTRIES = 200;
const MAX_ARTICLES_TO_EXTRACT = 4;

/**
 * Tầng 3 của AI Chatbox tổng:
 * Khi RAG nội bộ không có dữ liệu khớp -> tự động tìm bài viết trong danh sách nguồn tin cậy
 * (mặc định: tepbac.com, thuysanvietnam.com.vn), truy cập trích xuất nội dung bài, lọc đúng dữ liệu
 * trả lời người dùng và gắn link nguồn trang gốc ở dưới.
 * Không có bài phù hợp -> trả về found = false (KHÔNG dùng kiến thức tự do của OpenAI).
 */
@Injectable()
export class TrustedSourceSearchService {
  private readonly logger = new Logger(TrustedSourceSearchService.name);
  private openai: OpenAI | null = null;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly articleExtractor: ArticleExtractorService) {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
    if (apiKey) {
      this.openai = new OpenAI({ apiKey });
    }
  }

  buildNotFoundAnswer(sources: TrustedSourceConfig[] = getTrustedSources()): string {
    const sourceLabels = sources.map((s) => `**${s.name}** (${s.domain})`).join(', ');
    return (
      `Dạ, tôi đã kiểm tra trong cẩm nang nội bộ và các nguồn thủy sản tin cậy (${sourceLabels}) ` +
      `nhưng hiện **chưa tìm thấy thông tin phù hợp** cho câu hỏi này — nên tôi không tự đoán để tránh tư vấn sai cho bạn.\n\n` +
      `Bạn có thể thử diễn đạt rõ hơn (ví dụ: tên bệnh, biểu hiện của tôm, chỉ số nước hoặc kỹ thuật cần tra cứu), ` +
      `hoặc hỏi trực tiếp về dữ liệu các ao, vụ nuôi và kho vật tư trong trang trại của bạn nhé!`
    );
  }

  async searchAndExtract(
    question: string,
    options?: {
      pondRealtimeContext?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      sources?: TrustedSourceConfig[];
    },
  ): Promise<TrustedSearchResult> {
    const trustedSources = options?.sources ?? getTrustedSources();
    const cleanQuestion = (question || '').trim();
    if (!cleanQuestion || trustedSources.length === 0) {
      return {
        found: false,
        answer: this.buildNotFoundAnswer(trustedSources),
        sources: [],
      };
    }

    if (!this.openai) {
      return {
        found: false,
        answer: this.buildNotFoundAnswer(trustedSources),
        sources: [],
      };
    }

    // Chỉ cache khi không có ngữ cảnh ao/kho riêng biệt (tránh trả nhầm liều lượng giữa các ao)
    const canCache = !options?.pondRealtimeContext?.trim();
    const cacheKey = this.makeCacheKey(cleanQuestion, trustedSources);
    if (canCache) {
      const cached = this.getCached(cacheKey);
      if (cached) return cached;
    }

    try {
      // ── BƯỚC 3.1: Tìm bài viết giới hạn trong danh sách nguồn tin cậy (OpenAI web_search) ──
      const searchStep = await this.searchTrustedArticles(
        cleanQuestion,
        trustedSources,
        options?.history,
      );
      if (!searchStep || searchStep.citations.length === 0) {
        return {
          found: false,
          answer: this.buildNotFoundAnswer(trustedSources),
          sources: [],
        };
      }

      // ── BƯỚC 3.2: Truy cập & trích xuất nội dung trực tiếp từ các bài viết tìm được ──
      const targetCitations = searchStep.citations.slice(0, MAX_ARTICLES_TO_EXTRACT);
      const extractedList = (
        await Promise.all(
          targetCitations.map(async (c) => {
            const article = await this.articleExtractor.extractFromUrl(c.url, trustedSources);
            if (!article) return null;
            return {
              ...article,
              title: article.title && article.title !== article.sourceName ? article.title : c.title || article.title,
            };
          }),
        )
      ).filter((item): item is ExtractedArticle => Boolean(item));

      let finalResult: TrustedSearchResult | null = null;

      if (extractedList.length > 0) {
        // ── BƯỚC 3.3a: Trích xuất dữ liệu trả lời bám sát nội dung bài vừa tải ──
        const extractedAnswer = await this.extractAnswerFromArticles(
          cleanQuestion,
          extractedList,
          options?.pondRealtimeContext,
          options?.history,
        );

        if (extractedAnswer) {
          finalResult = {
            found: true,
            answer: extractedAnswer,
            sources: extractedList.map((a) => ({
              title: a.title,
              url: a.url,
              domain: a.domain,
              sourceName: a.sourceName,
              snippet: a.snippet,
              kind: 'WEB',
            })),
          };
        }
      }

      if (!finalResult && searchStep.groundedText && !/^NO_RELEVANT_ARTICLE\b/i.test(searchStep.groundedText)) {
        // ── BƯỚC 3.3b: Trang nguồn chặn fetch (Cloudflare/403) hoặc trang lấy về thiếu nội dung chính
        // -> dùng nội dung OpenAI đã đọc từ đúng các URL tin cậy đã qua whitelist domain ──
        let fallbackAnswer = this.stripTrailingSources(searchStep.groundedText);
        if (options?.pondRealtimeContext?.trim() && this.openai) {
          const primaryCitation = targetCitations[0];
          const matchedPrimary = primaryCitation
            ? matchTrustedSource(primaryCitation.url, trustedSources)
            : undefined;
          const syntheticArticle: ExtractedArticle = {
            url: primaryCitation?.url || '',
            title: primaryCitation?.title || matchedPrimary?.name || 'Nguồn tin cậy',
            domain: matchedPrimary?.domain || '',
            sourceName: matchedPrimary?.name || matchedPrimary?.domain || 'Nguồn tin cậy',
            content: searchStep.groundedText,
            snippet: searchStep.groundedText.slice(0, 180),
          };
          const crossChecked = await this.extractAnswerFromArticles(
            cleanQuestion,
            [syntheticArticle],
            options.pondRealtimeContext,
            options.history,
          ).catch(() => null);
          if (crossChecked) {
            fallbackAnswer = crossChecked;
          }
        }
        finalResult = {
          found: true,
          answer: fallbackAnswer,
          sources: targetCitations.map((c) => {
            const matched = matchTrustedSource(c.url, trustedSources);
            return {
              title: c.title || matched?.name || c.url,
              url: c.url,
              domain: matched?.domain || '',
              sourceName: matched?.name || matched?.domain || '',
              snippet: '',
              kind: 'WEB',
            };
          }),
        };
      }

      if (!finalResult) {
        finalResult = {
          found: false,
          answer: this.buildNotFoundAnswer(trustedSources),
          sources: [],
        };
      }

      if (canCache && finalResult.found) {
        this.setCached(cacheKey, finalResult);
      }
      return finalResult;
    } catch (err: any) {
      this.logger.warn(`TrustedSourceSearchService failed: ${err?.message || err}`);
      return {
        found: false,
        answer: this.buildNotFoundAnswer(trustedSources),
        sources: [],
      };
    }
  }

  /**
   * Bước 3.1: Gọi OpenAI Responses API với tool web_search và chỉ thị tìm kiếm theo domain
   * (site:tepbac.com OR site:thuysanvietnam.com.vn), sau đó lọc cứng lại bằng whitelist domain.
   * Kèm lịch sử hội thoại gần nhất để OpenAI hiểu đúng các câu hỏi nối tiếp ("cách xử lý thế nào?").
   */
  private async searchTrustedArticles(
    question: string,
    sources: TrustedSourceConfig[],
    history?: Array<{ role: 'user' | 'assistant'; content: string }>,
  ): Promise<{ citations: RawUrlCitation[]; groundedText: string } | null> {
    if (!this.openai) return null;
    const allowedDomains = sources.map((s) => s.domain);
    const model = process.env.OPENAI_WEB_SEARCH_MODEL || 'gpt-4o-mini';

    const instructions =
      `Bạn là bộ tìm kiếm tài liệu chuyên ngành NUÔI TÔM & THỦY SẢN của hệ thống Smart Shrimp Farm Management.\n` +
      `Mọi câu hỏi hoặc từ viết tắt ngắn (ví dụ: DIV1, EHP, EMS, AHPND, TPD, WSSV, PCR, FCR, DOC, DO...) ĐỀU phải hiểu trong ngữ cảnh NUÔI TÔM / THỦY SẢN (tôm thẻ chân trắng, tôm sú, ao nuôi tôm).\n` +
      `QUY TẮC TÌM KIẾM BẮT BUỘC (RẤT QUAN TRỌNG):\n` +
      `- Chỉ tìm trên các trang tin cậy: ${allowedDomains.join(', ')}.\n` +
      `- Mỗi truy vấn web_search PHẢI NGẮN GỌN (5 - 8 từ khóa chuyên ngành cốt lõi + 1 bộ lọc site:<domain>, vd "chi phí đầu tư nuôi tôm thẻ chân trắng site:tepbac.com" hoặc "quy trình nuôi tôm thẻ chân trắng site:thuysanvietnam.com.vn").\n` +
      `- TUYỆT ĐỐI KHÔNG nhét các con số riêng của người dùng (như "5 ha", "6 ao", "2000m2", "3 tỷ", tên ao, hay cụm "có sẵn trong kho") vào chuỗi tìm kiếm web_search vì sẽ không khớp bài báo.\n` +
      `- Nếu câu hỏi có nhiều khía cạnh (vd vừa hỏi lịch trình/quy trình vừa hỏi chi phí đầu tư), hãy thực hiện 2 lượt web_search ngắn riêng cho từng khía cạnh trên ${allowedDomains.join(' và ')}.\n` +
      `- Khi tìm thấy bài viết liên quan, hãy tổng hợp chi tiết, dễ hiểu bằng tiếng Việt bám sát thông tin/định mức trong bài viết và áp dụng quy đổi theo quy mô người dùng nêu (nếu có), kèm trích dẫn nguồn từ bài tìm được. Trình bày sạch bằng tiêu đề in đậm (**...**) và gạch đầu dòng (- ), không dùng ###, ---, không tự ghi mục "Nguồn tham khảo".\n` +
      `- CHỈ trả lời đúng một từ NO_RELEVANT_ARTICLE khi hoàn toàn không tìm thấy bài viết nào liên quan đến chủ đề nuôi tôm/thủy sản của câu hỏi trên các trang ${allowedDomains.join(', ')}.`;

    const recentContext = (history || [])
      .slice(-4)
      .map((h) => `${h.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${h.content.slice(0, 400)}`)
      .join('\n');

    const searchInput = recentContext
      ? `Ngữ cảnh hội thoại trước đó:\n${recentContext}\n\nCâu hỏi người dùng (hãy rút gọn thành từ khóa chuyên ngành nuôi tôm ngắn gọn để tìm trên ${allowedDomains.join(', ')}): ${question}`
      : `Câu hỏi người dùng (hãy rút gọn thành từ khóa chuyên ngành nuôi tôm ngắn gọn để tìm trên ${allowedDomains.join(', ')}): ${question}`;

    const response: any = await (this.openai as any).responses.create({
      model,
      instructions,
      input: searchInput,
      tools: [{ type: 'web_search' }],
      include: ['web_search_call.action.sources'],
    });

    const groundedText = String(response?.output_text || '').trim();
    if (!groundedText || /^NO_RELEVANT_ARTICLE\b/i.test(groundedText)) {
      return { citations: [], groundedText: '' };
    }

    const citations = this.extractTrustedCitations(response, sources);
    return { citations, groundedText };
  }

  /**
   * Lọc toàn bộ url_citation từ Responses API, loại trùng và chỉ giữ URL thuộc đúng whitelist.
   * Nếu OpenAI không gắn inline annotation nhưng web_search_call đã trả về nguồn khớp whitelist,
   * dùng danh sách nguồn từ web_search_call.action.sources để ArticleExtractorService tải và kiểm chứng trực tiếp.
   */
  extractTrustedCitations(
    response: any,
    sources: TrustedSourceConfig[] = getTrustedSources(),
  ): RawUrlCitation[] {
    const seen = new Set<string>();
    const results: RawUrlCitation[] = [];

    const outputs = Array.isArray(response?.output) ? response.output : [];
    for (const item of outputs) {
      if (item?.type !== 'message' || !Array.isArray(item.content)) continue;
      for (const block of item.content) {
        const annotations = Array.isArray(block?.annotations) ? block.annotations : [];
        for (const ann of annotations) {
          if (ann?.type !== 'url_citation' || !ann?.url) continue;
          const cleanUrl = this.cleanCitationUrl(String(ann.url));
          if (!cleanUrl) continue;
          if (!matchTrustedSource(cleanUrl, sources)) continue;
          if (seen.has(cleanUrl)) continue;
          seen.add(cleanUrl);
          results.push({
            url: cleanUrl,
            title: String(ann.title || '').trim(),
          });
        }
      }
    }

    if (results.length === 0) {
      for (const item of outputs) {
        if (item?.type !== 'web_search_call') continue;
        const callSources = Array.isArray(item?.action?.sources) ? item.action.sources : [];
        for (const src of callSources) {
          if (!src?.url) continue;
          const cleanUrl = this.cleanCitationUrl(String(src.url));
          if (!cleanUrl) continue;
          const matched = matchTrustedSource(cleanUrl, sources);
          if (!matched) continue;
          if (seen.has(cleanUrl)) continue;
          seen.add(cleanUrl);
          results.push({
            url: cleanUrl,
            title: String(src.title || '').trim(),
          });
          if (results.length >= MAX_ARTICLES_TO_EXTRACT) break;
        }
        if (results.length >= MAX_ARTICLES_TO_EXTRACT) break;
      }
    }

    return results;
  }

  /**
   * Bước 3.3a: Trích xuất dữ liệu trả lời bám sát 100% nội dung bài viết vừa tải về.
   */
  private async extractAnswerFromArticles(
    question: string,
    articles: ExtractedArticle[],
    pondRealtimeContext?: string,
    history?: Array<{ role: 'user' | 'assistant'; content: string }>,
  ): Promise<string | null> {
    if (!this.openai || articles.length === 0) return null;

    const articlesContext = articles
      .map(
        (a, idx) =>
          `[BÀI VIẾT ${idx + 1} - "${a.title}" (${a.sourceName} - ${a.url})]:\n${a.content}`,
      )
      .join('\n\n====================================\n\n');

    const systemPrompt =
      `Bạn là Trợ lý Kỹ thuật Nuôi Tôm của hệ thống Smart Shrimp Farm Management (SSFM).\n` +
      `NHIỆM VỤ: Trích xuất chính xác dữ liệu, quy trình, nguyên nhân, cách xử lý hoặc liều lượng từ các BÀI VIẾT NGUỒN TIN CẬY dưới đây để trả lời câu hỏi của người dùng.\n\n` +
      `${pondRealtimeContext ? `${pondRealtimeContext}\n\n` : ''}` +
      `NỘI DUNG BÀI VIẾT ĐÃ TRÍCH XUẤT TỪ NGUỒN TIN CẬY:\n${articlesContext}\n\n` +
      `QUY TẮC BẮT BUỘC (KHÔNG ĐƯỢC VI PHẠM):\n` +
      `1. CHỈ sử dụng kiến thức, quy trình, định mức, đơn giá và thông số có thật trong phần [NỘI DUNG BÀI VIẾT ĐÃ TRÍCH XUẤT] ở trên. KHÔNG bịa đặt phác đồ hoặc số liệu không có cơ sở.\n` +
      `1b. [ÁP DỤNG QUY ĐỔI THEO QUY MÔ NGƯỜI DÙNG NÊU]: Nếu người dùng đưa ra quy mô cụ thể (ví dụ: số ha, số ao, diện tích mỗi ao m², thể tích m³, ngân sách/vốn đầu tư...), hãy dùng đúng quy trình, mật độ, định mức và đơn giá tham khảo CÓ TRONG các bài viết trên để lập lịch trình và tính toán quy đổi chi tiết cho quy mô người dùng nêu (hiển thị rõ định mức gốc theo bài viết và phép tính quy đổi cho toàn trại). Với hạng mục mà bài viết KHÔNG nêu đơn giá cụ thể, TUYỆT ĐỐI KHÔNG tự bịa đơn giá — hãy tính rõ định mức/số lượng cần dùng (vd: số con giống, tấn vôi, kg hóa chất) và ghi chú nhân theo đơn giá thị trường tại địa phương.\n` +
      `2. Chấp nhận các thuật ngữ đồng nghĩa hoặc gần nghĩa trong ngành nuôi tôm (ví dụ: "hội chứng co cơ" / "cong thân đục cơ" / "CMS"), và nếu người dùng hỏi nhầm khái niệm (ví dụ: "PCR là bệnh gì" trong khi bài viết nói PCR là kỹ thuật xét nghiệm bệnh tôm) thì giải thích rõ lại dựa đúng theo nội dung bài viết.\n` +
      `3. CHỈ trả lời đúng một từ NOT_IN_ARTICLE khi các bài viết trên hoàn toàn KHÔNG liên quan đến chủ đề người dùng hỏi.\n` +
      `4. Trả lời thẳng vào đúng trọng tâm câu hỏi của người dùng (ví dụ hỏi "xử lý như thế nào" thì đi thẳng vào các bước xử lý, nguyên nhân ngắn gọn và liều lượng trong bài), KHÔNG lan man hay liệt kê các ao khi người dùng không hỏi về ao của họ. Nếu có [DANH MỤC THUỐC & HÓA CHẤT HIỆN CÓ TRONG KHO VẬT TƯ CỦA TRANG TRẠI] ở trên, hãy tạo một mục ngắn đối chiếu thuốc/hóa chất phù hợp với phác đồ trong bài: ghi rõ **Có sẵn trong kho** (kèm đúng tên sản phẩm, số lượng tồn, và tên trang trại nếu có) hoặc **Kho hiện chưa có** nếu kho chưa có loại phù hợp; nếu kho trống thì nêu rõ kho hiện chưa có thuốc/hóa chất nhập sẵn.\n` +
      `5. Trình bày sạch đẹp, tự nhiên bằng tiếng Việt: chỉ dùng tiêu đề in đậm (**...**) và gạch đầu dòng (- ), in đậm số liệu và liều lượng quan trọng. TUYỆT ĐỐI KHÔNG dùng dấu #, ##, ###, dấu gạch ngang phân cách (---), ngoặc vuông kỹ thuật ([...]), dấu backtick (\`), mũi tên ASCII (->, =>) hay chèn link URL trong nội dung.\n` +
      `6. TUYỆT ĐỐI KHÔNG tự viết dòng "Nguồn tham khảo" hay chèn URL ở cuối câu trả lời — hệ thống sẽ tự động gắn thẻ link nguồn trang gốc ngay bên dưới.`;

    const completion = await this.openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.1,
      messages: [
        { role: 'system', content: systemPrompt },
        ...(history || []).slice(-4),
        { role: 'user', content: question },
      ],
    });

    const answer = (completion.choices[0]?.message?.content || '').trim();
    if (!answer || /^NOT_IN_ARTICLE\b/i.test(answer)) {
      return null;
    }

    return this.stripTrailingSources(answer);
  }

  private cleanCitationUrl(rawUrl: string): string {
    try {
      const u = new URL(rawUrl.trim());
      // Xóa tham số tracking utm_* để link nguồn gọn sạch
      for (const key of [...u.searchParams.keys()]) {
        if (key.toLowerCase().startsWith('utm_')) {
          u.searchParams.delete(key);
        }
      }
      u.hash = '';
      return u.toString();
    } catch {
      return '';
    }
  }

  private stripTrailingSources(text: string): string {
    return (text || '')
      .replace(
        /(?:\r?\n)+\s*(?:📖\s*|📚\s*|🔗\s*)?(?:Nguồn\s*(?:tham\s*khảo|trích\s*dẫn|bài\s*viết)?|Tài\s*liệu\s*tham\s*khảo|Cẩm\s*nang\s*tham\s*khảo)[\s\S]*$/i,
        '',
      )
      // Xóa trích dẫn link markdown kiểu OpenAI web_search: ([tepbac.com](https://...))
      .replace(/\s*\(\s*\[[^\]]+\]\(https?:\/\/[^)]+\)\s*\)/gi, '')
      // Chuyển link markdown còn sót [nhãn](https://...) -> nhãn (nguồn đã gắn thẻ riêng phía dưới)
      .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi, '$1')
      // Bỏ ngoặc vuông kỹ thuật quanh nhãn kho
      .replace(/(?:✅\s*)?\[CÓ SẴN TRONG KHO([^\]]*)\]/gi, '**Có sẵn trong kho$1**')
      .replace(/(?:⚠️\s*)?\[KHO HIỆN CHƯA CÓ([^\]]*)\]/gi, '**Kho hiện chưa có$1**')
      .replace(/(?:✅\s*)?\[CÓ SẴN\]/gi, '**Có sẵn trong kho**')
      .replace(/(?:⚠️\s*)?\[CHƯA CÓ\]/gi, '**Kho hiện chưa có**')
      // Chuyển tiêu đề markdown ### Tiêu đề -> **Tiêu đề**
      .replace(/^\s*#{1,6}\s+(.+)$/gm, (_m, title: string) => `**${title.replace(/\*\*/g, '').trim()}**`)
      // Bỏ dòng kẻ ngang --- / *** và dấu blockquote >
      .replace(/^\s*[-*_]{3,}\s*$/gm, '')
      .replace(/^\s*>\s?/gm, '')
      // Chuẩn hóa mũi tên ASCII & bỏ khoảng trắng/dòng trống thừa
      .replace(/\s+(?:->|=>)\s+/g, ' → ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private makeCacheKey(question: string, sources: TrustedSourceConfig[]): string {
    const normalizedQ = question.toLowerCase().replace(/\s+/g, ' ').trim();
    const domainsKey = sources
      .map((s) => s.domain)
      .sort()
      .join(',');
    return `${domainsKey}::${normalizedQ}`;
  }

  private getCached(key: string): TrustedSearchResult | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.createdAt > CACHE_TTL_MS) {
      this.cache.delete(key);
      return null;
    }
    return entry.result;
  }

  private setCached(key: string, result: TrustedSearchResult): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, { createdAt: Date.now(), result });
  }
}

