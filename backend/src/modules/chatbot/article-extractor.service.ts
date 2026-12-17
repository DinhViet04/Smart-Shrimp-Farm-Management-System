import { Injectable, Logger } from '@nestjs/common';
import {
  getTrustedSources,
  matchTrustedSource,
  TrustedSourceConfig,
} from './trusted-sources.config';

export interface ExtractedArticle {
  url: string;
  title: string;
  domain: string;
  sourceName: string;
  content: string;
  snippet: string;
}

const FETCH_TIMEOUT_MS = 8_000;
const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_CONTENT_CHARS = 9_000;
const MAX_REDIRECTS = 3;

const HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&ndash;': '–',
  '&mdash;': '—',
  '&hellip;': '...',
  '&ldquo;': '"',
  '&rdquo;': '"',
  '&lsquo;': "'",
  '&rsquo;': "'",
};

/**
 * Tải trang bài viết từ các nguồn tin cậy (whitelist) và trích xuất văn bản sạch
 * (tiêu đề + nội dung chính, bỏ menu/quảng cáo/script/style) — không cần dependency ngoài.
 */
@Injectable()
export class ArticleExtractorService {
  private readonly logger = new Logger(ArticleExtractorService.name);

  async extractFromUrl(
    rawUrl: string,
    sources: TrustedSourceConfig[] = getTrustedSources(),
  ): Promise<ExtractedArticle | null> {
    const initialMatch = matchTrustedSource(rawUrl, sources);
    if (!initialMatch) {
      this.logger.warn(`Blocked untrusted article URL: ${rawUrl}`);
      return null;
    }

    try {
      const fetched = await this.fetchSafeHtml(rawUrl, sources);
      if (!fetched) return null;

      const { html, finalUrl, source } = fetched;
      return this.extractFromHtml(html, finalUrl, source);
    } catch (err: any) {
      this.logger.warn(
        `Failed to extract article from ${rawUrl}: ${err?.message || err}`,
      );
      return null;
    }
  }

  /**
   * Tải HTML an toàn: tự xử lý redirect thủ công để đảm bảo mọi bước redirect
   * vẫn nằm trong whitelist nguồn tin cậy (chống SSRF / redirect ra ngoài).
   */
  private async fetchSafeHtml(
    startUrl: string,
    sources: TrustedSourceConfig[],
  ): Promise<{
    html: string;
    finalUrl: string;
    source: TrustedSourceConfig;
  } | null> {
    let currentUrl = startUrl.trim();
    let currentSource = matchTrustedSource(currentUrl, sources);
    if (!currentSource) return null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; SSFM-ShrimpAssistant/1.0; +https://ssfm.local)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.5',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get('location');
        if (!loc) return null;
        let nextUrl: string;
        try {
          nextUrl = new URL(loc, currentUrl).toString();
        } catch {
          return null;
        }
        const nextSource = matchTrustedSource(nextUrl, sources);
        if (!nextSource) {
          this.logger.warn(
            `Blocked redirect outside trusted domains: ${nextUrl}`,
          );
          return null;
        }
        currentUrl = nextUrl;
        currentSource = nextSource;
        continue;
      }

      if (!response.ok) {
        this.logger.debug?.(
          `Article fetch returned HTTP ${response.status} for ${currentUrl}`,
        );
        return null;
      }

      const contentType = (
        response.headers.get('content-type') || ''
      ).toLowerCase();
      if (
        contentType &&
        !contentType.includes('html') &&
        !contentType.includes('text/plain')
      ) {
        return null;
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > MAX_HTML_BYTES) {
        return null;
      }

      const html = (await response.text()).slice(0, MAX_HTML_BYTES);
      return { html, finalUrl: currentUrl, source: currentSource };
    }

    return null;
  }

  /**
   * Trích xuất tiêu đề và nội dung chính sạch từ chuỗi HTML.
   */
  extractFromHtml(
    html: string,
    url: string,
    source: TrustedSourceConfig,
  ): ExtractedArticle | null {
    if (!html || typeof html !== 'string') return null;

    const title = this.extractTitle(html) || source.name;

    // Ưu tiên lấy khối <article> hoặc <main> nếu đủ nội dung, không thì lấy <body>
    const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
    const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

    let candidateHtml = bodyMatch?.[1] || html;
    if (articleMatch?.[1] && this.stripTags(articleMatch[1]).length >= 250) {
      candidateHtml = articleMatch[1];
    } else if (mainMatch?.[1] && this.stripTags(mainMatch[1]).length >= 250) {
      candidateHtml = mainMatch[1];
    }

    const cleaned = this.htmlToReadableText(candidateHtml);
    if (cleaned.length < 120) {
      return null;
    }

    const content = cleaned.slice(0, MAX_CONTENT_CHARS).trim();
    const snippet = content.replace(/\s+/g, ' ').slice(0, 220).trim();

    return {
      url,
      title,
      domain: source.domain,
      sourceName: source.name,
      content,
      snippet: snippet.length >= 220 ? `${snippet}...` : snippet,
    };
  }

  private extractTitle(html: string): string {
    const ogTitle =
      html.match(
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
      )?.[1] ||
      html.match(
        /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
      )?.[1];
    if (ogTitle) return this.decodeEntities(ogTitle).trim();

    const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
    if (h1) {
      const cleanH1 = this.stripTags(h1).trim();
      if (cleanH1.length >= 8) return cleanH1;
    }

    const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    return titleTag ? this.stripTags(titleTag).trim() : '';
  }

  private htmlToReadableText(rawHtml: string): string {
    let s = rawHtml
      // Xóa script, style, noscript, iframe, svg, form, nav, header, footer, aside
      .replace(
        /<(script|style|noscript|iframe|svg|form|nav|header|footer|aside|button)\b[^>]*>[\s\S]*?<\/\1>/gi,
        ' ',
      )
      // Xóa comment HTML
      .replace(/<!--[\s\S]*?-->/g, ' ')
      // Giữ cấu trúc xuống dòng theo thẻ block
      .replace(/<\/(p|div|li|tr|h[1-6]|section|blockquote)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(td|th)>/gi, ' | ');

    s = this.stripTags(s);

    // Lọc các dòng quá ngắn mang tính điều hướng/rác và chuẩn hóa khoảng trắng
    const lines = s
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter((line) => line.length > 0);

    return lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private stripTags(html: string): string {
    return this.decodeEntities(html.replace(/<[^>]+>/g, ' '))
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  private decodeEntities(text: string): string {
    let out = text;
    for (const [entity, char] of Object.entries(HTML_ENTITIES)) {
      out = out.split(entity).join(char);
    }
    return out
      .replace(/&#(\d+);/g, (_, code) => {
        const n = Number(code);
        return Number.isFinite(n) ? String.fromCharCode(n) : '';
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const n = parseInt(hex, 16);
        return Number.isFinite(n) ? String.fromCharCode(n) : '';
      });
  }
}
