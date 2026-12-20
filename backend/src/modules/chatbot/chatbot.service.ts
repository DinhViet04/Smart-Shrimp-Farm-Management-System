import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import OpenAI from 'openai';
import { AskChatbotDto } from './dto/ask-chatbot.dto';
import { CreateDocumentDto } from './dto/create-document.dto';
import { AgentActionResult, AgentActionService } from './agent-action.service';
import { FeedingRecordAgentService } from './feeding-record-agent.service';
import { ChatDataScopeService, ChatScope } from './data-scope/chat-data-scope.service';
import { ChatToolsService } from './data-scope/chat-tools.service';
import { FileParserService, UploadedFileDto } from './file-parser.service';
import * as XLSX from 'xlsx';
import { ExecuteActionDto } from './dto/execute-action.dto';
import { AuthUser, FarmAccessService } from '../farm-access/farm-access.service';
import { WeatherService, WeatherData } from './weather.service';
import { TrustedSourceSearchService } from './trusted-source-search.service';

interface ChunkMatch {
  documentTitle: string;
  chunkIndex: number;
  content: string;
  score: number;
}

@Injectable()
export class ChatbotService implements OnModuleInit {
  private readonly logger = new Logger(ChatbotService.name);
  private openai: OpenAI | null = null;
  private apiKey: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly farmAccess: FarmAccessService,
    private readonly weatherService: WeatherService,
    private readonly agentActionService: AgentActionService,
    private readonly fileParserService: FileParserService,
    private readonly chatDataScope: ChatDataScopeService,
    private readonly chatTools: ChatToolsService,
    @Optional() private readonly feedingAgent?: FeedingRecordAgentService,
    @Optional() private readonly trustedSourceSearch?: TrustedSourceSearchService,
  ) {
    const rawKey = (process.env.OPENAI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
    this.apiKey = rawKey || null;
    if (this.apiKey) {
      this.openai = new OpenAI({ apiKey: this.apiKey });
      this.logger.log(
        'OpenAI ChatGPT API initialized successfully for RAG Chatbot.',
      );
    } else {
      this.logger.warn(
        'OPENAI_API_KEY not found in environment. Chatbot will use built-in local semantic matching fallback.',
      );
    }
  }

  async onModuleInit() {
    // Tự động kiểm tra và nạp sẵn tài liệu tri thức mẫu nếu database chưa có
    try {
      const docCount = await this.prisma.knowledgeDocument.count();
      if (docCount === 0) {
        this.logger.log(
          'Seeding initial smart shrimp farming knowledge documents...',
        );
        await this.seedDefaultKnowledge();
      }
    } catch (err) {
      this.logger.warn('Could not check knowledge documents on startup:', err);
    }
  }

  // ── 1. EMBEDDING HELPERS (OpenAI text-embedding-3-small) ─────────────────────
  private async getEmbedding(text: string): Promise<number[]> {
    if (this.openai && this.apiKey) {
      try {
        const response = await this.openai.embeddings.create({
          model: 'text-embedding-3-small',
          input: text,
        });
        return response.data[0].embedding;
      } catch (err) {
        this.logger.warn(
          'OpenAI embedding failed, falling back to local vectorizer:',
          err.message,
        );
      }
    }
    // Fallback: Tạo vector 64 chiều đơn giản nếu chưa có API Key
    return this.createLocalVector(text);
  }

  private createLocalVector(text: string, dimensions = 64): number[] {
    const vector = new Array(dimensions).fill(0);
    const words = text
      .toLowerCase()
      .replace(/[^\w\sà-ỹ]/g, '')
      .split(/\s+/)
      .filter(Boolean);
    if (words.length === 0) return vector;

    words.forEach((word) => {
      let hash = 0;
      for (let i = 0; i < word.length; i++) {
        hash = (hash << 5) - hash + word.charCodeAt(i);
        hash |= 0;
      }
      const index = Math.abs(hash) % dimensions;
      vector[index] += 1;
    });

    const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
    return norm > 0 ? vector.map((val) => val / norm) : vector;
  }

  private cosineSimilarity(vecA: number[], vecB: number[]): number {
    if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
    const len = Math.min(vecA.length, vecB.length);
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < len; i++) {
      dot += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  // ── 2. CHUNKING LOGIC ─────────────────────────────────────────────────────
  private splitTextIntoChunks(
    text: string,
    maxChunkLength = 600,
    overlap = 100,
  ): string[] {
    if (!text || text.length <= maxChunkLength) return [text.trim()];

    const chunks: string[] = [];
    let startIndex = 0;

    while (startIndex < text.length) {
      let endIndex = startIndex + maxChunkLength;

      if (endIndex < text.length) {
        const punctuationIndex = Math.max(
          text.lastIndexOf('\n', endIndex),
          text.lastIndexOf('. ', endIndex),
          text.lastIndexOf('? ', endIndex),
        );

        if (punctuationIndex > startIndex + 150) {
          endIndex = punctuationIndex + 1;
        }
      }

      const chunk = text.slice(startIndex, endIndex).trim();
      if (chunk.length > 20) {
        chunks.push(chunk);
      }

      startIndex = endIndex - overlap;
      if (startIndex >= text.length - overlap) break;
    }

    return chunks;
  }

  // ── 3. DOCUMENT MANAGEMENT ─────────────────────────────────────────────────
  async createDocument(dto: CreateDocumentDto, uploadedBy?: string) {
    const doc = await this.prisma.knowledgeDocument.create({
      data: {
        title: dto.title,
        category: dto.category || 'GENERAL',
        content: dto.content,
        fileName: dto.fileName || null,
        fileType: dto.fileType || 'manual',
        fileSize: dto.content.length,
        uploadedBy: uploadedBy || null,
      },
    });

    const chunkTexts = this.splitTextIntoChunks(dto.content);

    for (let i = 0; i < chunkTexts.length; i++) {
      const chunkContent = chunkTexts[i];
      const embedding = await this.getEmbedding(chunkContent);

      await this.prisma.knowledgeChunk.create({
        data: {
          documentId: doc.id,
          chunkIndex: i + 1,
          content: chunkContent,
          embedding: embedding as any,
          metadata: {
            title: dto.title,
            category: dto.category || 'GENERAL',
          },
        },
      });
    }
    this.invalidateChunkCache();

    return {
      message: 'Tạo tài liệu và trích xuất vector chunks thành công!',
      documentId: doc.id,
      chunksCount: chunkTexts.length,
    };
  }

  async getAllDocuments() {
    return this.prisma.knowledgeDocument.findMany({
      include: {
        _count: {
          select: { chunks: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getDocumentById(id: string) {
    return this.prisma.knowledgeDocument.findUnique({
      where: { id },
      include: {
        chunks: {
          orderBy: { chunkIndex: 'asc' },
        },
      },
    });
  }

  /**
   * Kho tri thức dùng chung cho mọi trang trại: Admin xóa được mọi tài liệu,
   * Quản lý trang trại chỉ xóa tài liệu do chính mình tải lên.
   */
  async deleteDocument(id: string, currentUser: AuthUser) {
    const doc = await this.prisma.knowledgeDocument.findUnique({
      where: { id },
      select: { id: true, uploadedBy: true },
    });
    if (!doc) {
      throw new NotFoundException('Không tìm thấy tài liệu.');
    }
    const uid = currentUser.userId || (currentUser as any).id;
    if (currentUser.role !== 'ADMIN' && doc.uploadedBy !== uid) {
      throw new ForbiddenException(
        'Bạn chỉ có thể xóa tài liệu do chính mình tải lên. Tài liệu dùng chung chỉ Quản trị viên mới được xóa.',
      );
    }
    await this.prisma.knowledgeDocument.delete({
      where: { id },
    });
    this.invalidateChunkCache();
    return { message: 'Đã xóa tài liệu và dữ liệu vector chunks liên quan.' };
  }

  // ── GOOGLE DRIVE SYNC PROXY ──────────────────────────────────────────────
  async getDriveStatus() {
    const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
    try {
      const response = await fetch(`${aiServiceUrl}/api/v1/documents/drive/status`);
      if (!response.ok) {
        throw new Error(`AI Service returned status ${response.status}`);
      }
      return await response.json();
    } catch (err: any) {
      return {
        isConfigured: false,
        error: `Không thể kết nối tới AI Microservice: ${err.message}`,
      };
    }
  }

  async syncDriveDocuments(body?: { folderId?: string; force?: boolean; pruneDeleted?: boolean }) {
    const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
    try {
      const response = await fetch(`${aiServiceUrl}/api/v1/documents/drive/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: AbortSignal.timeout(120_000), // Timeout sau 2 phút cho batch sync
      });
      const data = await response.json();
      if (!response.ok) {
        throw new BadRequestException(data.detail || 'Lỗi khi đồng bộ tài liệu từ Google Drive');
      }
      return data;
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(`Không thể thực hiện đồng bộ Google Drive: ${err.message}`);
    }
  }

  // ── 3.5. SIMILARITY SEARCH ───────────────────────────────────────────────
  /**
   * Cache đoạn tài liệu + vector trong bộ nhớ để không phải tải toàn bộ bảng chunk
   * (kèm embedding) từ DB ở mỗi câu hỏi. Tự làm mới sau TTL hoặc khi thêm / xóa tài liệu.
   */
  private chunkCache: { loadedAt: number; chunks: Array<Omit<ChunkMatch, 'score'> & { embedding: number[] }> } | null =
    null;
  private static readonly CHUNK_CACHE_TTL_MS = 10 * 60 * 1000;

  private invalidateChunkCache() {
    this.chunkCache = null;
  }

  private async loadChunks() {
    if (this.chunkCache && Date.now() - this.chunkCache.loadedAt < ChatbotService.CHUNK_CACHE_TTL_MS) {
      return this.chunkCache.chunks;
    }
    const rows = await this.prisma.knowledgeChunk.findMany({
      select: {
        chunkIndex: true,
        content: true,
        embedding: true,
        document: { select: { title: true } },
      },
    });
    const chunks = rows.map((chunk) => {
      let embedding: number[] = [];
      if (Array.isArray(chunk.embedding)) {
        embedding = chunk.embedding as number[];
      } else if (typeof chunk.embedding === 'string') {
        try {
          embedding = JSON.parse(chunk.embedding);
        } catch {
          embedding = [];
        }
      }
      return {
        documentTitle: chunk.document?.title || 'Tài liệu nuôi tôm',
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
        embedding,
      };
    });
    this.chunkCache = { loadedAt: Date.now(), chunks };
    return chunks;
  }

  private async searchSimilarChunks(
    questionEmbedding: number[],
    topK = 3,
  ): Promise<ChunkMatch[]> {
    try {
      if (!this.prisma.knowledgeChunk) {
        return [];
      }
      const chunks = await this.loadChunks();

      const scoredChunks: ChunkMatch[] = chunks.map(({ embedding, ...chunk }) => ({
        ...chunk,
        score: this.cosineSimilarity(questionEmbedding, embedding),
      }));

      scoredChunks.sort((a, b) => b.score - a.score);
      return scoredChunks.slice(0, topK);
    } catch (err) {
      this.logger.error('Error searching similar chunks:', err);
      return [];
    }
  }

  private normalizeQuestionText(question: string): string {
    return (question || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Trích xuất TÊN AO THẬT được nêu trong câu hỏi (vd: "Ao A1", "ao 3", "ao Z999", "ao nuôi D3").
   * Loại trừ hoàn toàn các cụm chỉ diện tích/thể tích/định lượng như:
   * "mỗi ao 2000m2", "ao 1500 m²", "ao 3000m3", "ao 2ha", "ao 50 ngày", "ao 100 con/m2".
   */
  private extractMentionedPondLabel(question: string): string | null {
    if (!question) return null;
    const unitSuffixRe =
      /(?:m2|m²|m3|m³|ha|hecta|cm|mm|km|m|kg|g|l|lit|lít|tan|tấn|con|ty|tỷ|trieu|triệu|ngay|ngày|tuan|tuần|thang|tháng|nam|năm|gio|giờ|phut|phút|%)$/i;
    const followingUnitRe =
      /^\s*(?:m2|m²|m3|m³|mét|met|ha|hecta|héc|cm|mm|kg|ký|ky|gam|tấn|tan|con|tỷ|ty|triệu|trieu|nghìn|nghin|ngàn|ngan|ngày|ngay|tuần|tuan|tháng|thang|năm|nam|giờ|gio|phút|phut|%|cữ|cu|vụ|vu|ao)\b/i;
    const quantifierBeforeRe =
      /(?:mỗi|moi|từng|tung|khoảng|khoang|cỡ|co|diện\s*tích|dien\s*tich|thể\s*tích|the\s*tich|\b\d+)\s*$/i;

    const pattern = /\bao\s+(?:nuôi\s+|số\s+)?([a-zA-ZÀ-ỹ]{0,4}\d+[a-zA-Z0-9.,-]*)\b/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(question)) !== null) {
      const token = (match[1] || '').trim();
      if (!token) continue;

      // Bỏ qua số thập phân (vd "ao 1.5m", "ao 2,5 ha")
      if (/[.,]/.test(token)) continue;

      // Bỏ qua nếu bản thân token dính đơn vị đo (vd "2000m2", "3000m3", "2ha", "50cm")
      if (unitSuffixRe.test(token)) continue;

      // Bỏ qua nếu ngay sau token là đơn vị đo / từ định lượng (vd "ao 2000 m2", "ao 30 ngày")
      const afterText = question.slice(match.index + match[0].length);
      if (followingUnitRe.test(afterText)) continue;

      // Bỏ qua số thuần túy >= 100 (thường là diện tích/số lượng như "ao 2000", "ao 1500"),
      // vẫn giữ nguyên mã ao có chữ đi kèm như "ao Z999", "ao A100" hoặc số nhỏ "ao 1".."ao 99".
      if (/^\d+$/.test(token) && Number(token) >= 100) continue;

      // Bỏ qua nếu ngay trước chữ "ao" là từ định lượng quy mô giả định ("mỗi ao 2000", "6 ao 1500")
      const beforeText = question.slice(Math.max(0, match.index - 24), match.index);
      if (quantifierBeforeRe.test(beforeText) && /^\d+$/.test(token)) continue;

      return `Ao ${token.toUpperCase()}`;
    }
    return null;
  }

  /**
   * Nhận diện câu hỏi GIẢ ĐỊNH / LẬP KẾ HOẠCH / DỰ TOÁN CHI PHÍ / LỊCH TRÌNH NUÔI TÔM
   * (vd: "Tôi có trang trại 5 ha, 6 ao nuôi mỗi ao 2000m2 và 3 tỷ. Cho tôi lịch trình và tính toán toàn bộ chi phí",
   * "Chi phí nuôi tôm thẻ 1 ha hết khoảng bao nhiêu?", "Ao 2000m2 nên thả bao nhiêu giống?").
   * Những câu này KHÔNG hỏi dữ liệu DB hệ thống mà cần đi qua RAG -> Nguồn tin cậy.
   */
  private isHypotheticalOrPlanningQuestion(question: string): boolean {
    const norm = this.normalizeQuestionText(question);
    if (!norm) return false;

    // Nếu câu nêu tên ao THẬT trong hệ thống (vd "Ao A1", "Ao Z999") -> không phải câu giả định thuần túy
    if (this.extractMentionedPondLabel(question)) return false;

    // Nếu câu hỏi trực tiếp lịch sử / trạng thái hiện tại trong DB -> không phải giả định
    if (
      /\b(hom\s+nay|hom\s+qua|tuan\s+nay|tuan\s+truoc|thang\s+nay|vu\s+truoc|vu\s+vua\s+roi|vu\s+hien\s+tai|vua\s+do|vua\s+cho\s+an|da\s+cho\s+an|cho\s+an\s+chua|ton\s+kho|nhap\s+kho|xuat\s+kho|xuat\s+file|su\s+co|ban\s+ghi|lich\s+su|nhat\s+ky)\b/i.test(
        norm,
      )
    ) {
      return false;
    }

    const hasPlanningOrBudgetCue =
      /\b(lich\s+trinh|ke\s+hoach|lap\s+ke\s+hoach|du\s+toan|tinh\s+toan(\s+toan\s+bo)?\s+chi\s+phi|uoc\s+tinh\s+chi\s+phi|chi\s+phi\s+(dau\s+tu|nuoi\s+tom|xay\s+dung|cai\s+tao|1\s*ha|mot\s+ha|1\s*ao|moi\s+ao)|von\s+dau\s+tu|can\s+bao\s+nhieu\s+(von|tien)|het\s+bao\s+nhieu\s+(tien|von|chi\s+phi)|ton\s+bao\s+nhieu\s+(tien|chi\s+phi)|quy\s+trinh\s+nuoi|mo\s+hinh\s+nuoi|thiet\s+ke\s+ao|xay\s+dung\s+ao|muon\s+nuoi\s+tom|bat\s+dau\s+nuoi\s+tom|nen\s+tha\s+bao\s+nhieu|mat\s+do\s+tha)\b/i.test(
        norm,
      );

    const hasHypotheticalScaleCue =
      /\b(\d+(?:[.,]\d+)?\s*(?:ha|hecta|m2|m3|ty|trieu)|moi\s+ao\s+\d+|\d+\s+ao\s+nuoi)\b/i.test(norm) &&
      /\b(lich\s+trinh|ke\s+hoach|chi\s+phi|tinh\s+toan|du\s+toan|tu\s+van|huong\s+dan|quy\s+trinh|nen|bao\s+nhieu|nhu\s+the\s+nao|ra\s+sao|muon\s+nuoi)\b/i.test(
        norm,
      );

    return hasPlanningOrBudgetCue || hasHypotheticalScaleCue;
  }

  private hasNonInventoryFarmCue(question: string): boolean {
    const norm = this.normalizeQuestionText(question);
    if (!norm) return false;
    if (this.isHypotheticalOrPlanningQuestion(question)) return false;
    if (this.extractMentionedPondLabel(question)) return true;

    return /\b(ao\s+(cua\s+)?(toi|minh|em|anh|chi|nha|nay|do|kia|nao|hien\s+tai|dang\s+nuoi)|cac\s+ao|tat\s+ca\s+(cac\s+)?ao|toan\s+bo\s+ao|trai\s+(cua\s+)?(toi|minh|nay|do|nao)|trang\s+trai\s+(cua\s+)?(toi|minh|nay|do|nao)|vu\s+(nay|truoc|vua\s+roi|hien\s+tai|thu\s*\d+|cu|moi)|ton\s+kho|nhap\s+kho|xuat\s+kho|xuat\s+file|nha\s+cung\s+cap|nhan\s+vien|ky\s+thuat\s+vien|nong\s+dan|su\s+co|loi\s+nhuan\s+(vu|thang|nam|trai|cua)|doanh\s+thu\s+(vu|thang|nam|trai|cua)|chi\s+phi\s+(vu|thang|nam|trai|cua)|thu\s+hoach\s+(vu|ao|duoc)|nhat\s+ky|lich\s+su|ban\s+ghi|hom\s+nay|hom\s+qua|tuan\s+nay|tuan\s+truoc|thang\s+nay|vua\s+do|vua\s+cho\s+an|da\s+cho\s+an|cho\s+an\s+chua|cua\s+toi|cua\s+minh|cua\s+trai|hien\s+tai\s+(ph|do|nh3|no2|kiem|man|nuoc)|tao\s+(trang\s+trai|ao|vu)|them\s+(\d+\s+)?ao|ghi\s+nhan|nhap\s+so\s+do)\b/i.test(
      norm,
    );
  }

  private asksTechnicalHowOrWhat(question: string): boolean {
    const norm = this.normalizeQuestionText(question);
    if (!norm) return false;
    return /\b(xu\s*l[iy]\s*(nhu\s+)?(the\s+nao|ra\s+sao|sao)|(?:phai|nen|can)\s+lam\s+(nhu\s+)?(sao|gi|the\s+nao|ra\s+sao)|lam\s+(nhu\s+)?(the\s+nao|sao)\s+(de|khi)|cach\s+(xu\s*l[iy]|dieu\s+tri|tri|chua|phong|khac\s+phuc|ha|tang|giam|nuoi|cho\s+an|gay\s+mau|cai\s+tao|tinh)|(?:su\s+dung|dung|xai|danh|tat|tron)\s+(?:thuoc|hoa\s+chat|men|khoang|san\s+pham|loai\s+thuoc)\s+(?:gi|nao)|phac\s+do|dieu\s+tri\s+(nhu\s+)?(the\s+nao|ra\s+sao|bang\s+gi)|(?:tri|chua|khac\s+phuc)\s+(nhu\s+)?(the\s+nao|ra\s+sao|bang\s+gi)|phong\s+ngua\s+(nhu\s+)?(the\s+nao|ra\s+sao)|nguyen\s+nhan(\s+do\s+dau)?|trieu\s+chung|bieu\s+hien|dau\s+hieu|la\s+benh\s+gi|la\s+gi\b|la\s+hien\s+tuong\s+gi|lich\s+trinh|ke\s+hoach|du\s+toan|quy\s+trinh\s+nuoi|tinh\s+toan\s+.*chi\s+phi)\b/i.test(
      norm,
    );
  }

  /**
   * Nhận diện câu hỏi KIẾN THỨC / CÁCH XỬ LÝ KỸ THUẬT / LẬP KẾ HOẠCH GIẢ ĐỊNH CHUNG
   * (không nhắc tới ao/vụ/lịch sử cụ thể của người dùng và không mở màn hình ao cụ thể).
   * Bao gồm cả trường hợp hỏi cách xử lý bệnh/triệu chứng kết hợp đối chiếu thuốc có sẵn trong kho
   * vì Tầng 2 (RAG) và Tầng 3 (Nguồn tin cậy) đều tự nạp & đối chiếu kho thuốc/hóa chất thật từ DB.
   */
  private isPureTechnicalKnowledgeQuestion(question: string, focusPondId?: string): boolean {
    if (!question || focusPondId) return false;
    const norm = this.normalizeQuestionText(question);
    if (!norm) return false;

    // 0. Câu hỏi giả định / lập kế hoạch nuôi / dự toán chi phí theo quy mô tự nêu -> đi thẳng RAG -> Nguồn tin cậy
    if (this.isHypotheticalOrPlanningQuestion(question)) return true;

    // 1. Nếu câu nhắc tới ao cụ thể, trang trại của người dùng, vụ, ngày, tồn kho thuần túy hoặc lệnh thao tác -> Tầng 1 (Tool-Calling)
    if (this.hasNonInventoryFarmCue(question)) return false;

    // 2. Thuật ngữ / tên bệnh viết tắt ngắn chuyên ngành nuôi tôm (vd: "DIV1", "EHP", "TPD", "EMS", "WSSV", "PCR")
    if (/^(div1|ehp|tpd|ems|ahpnd|wssv|yhv|tsv|ihhnv|imnv|cms|wfd|fcr|pcr)(\s+la\s+(benh\s+)?gi)?\??$/i.test(norm)) {
      return true;
    }

    // 3. Câu hỏi cách xử lý / điều trị / dùng thuốc gì / phòng ngừa / nguyên nhân / định nghĩa kỹ thuật chung
    return this.asksTechnicalHowOrWhat(question);
  }

  /**
   * CHỈ trả về thông báo không tìm thấy ao khi câu hỏi nêu RÕ một mã ao cụ thể (vd: "Ao Z999")
   * nhưng mã ao đó KHÔNG TỒN TẠI trong bất kỳ trang trại nào thuộc phạm vi người dùng.
   *
   * TUYỆT ĐỐI KHÔNG trả về câu "chưa tìm thấy bản ghi dữ liệu phù hợp..." cho các câu hỏi chung —
   * nếu không khớp tình huống "sai tên ao", luôn trả về null để câu hỏi đi tiếp qua RAG -> Nguồn tin cậy.
   */
  private async buildNonExistentPondFallback(
    question: string,
    scope: ChatScope,
  ): Promise<string | null> {
    const mentionedPond = this.extractMentionedPondLabel(question);
    if (!mentionedPond) return null;

    const farmList = this.chatTools.getAvailableFarmsAndPonds
      ? await this.chatTools
        .getAvailableFarmsAndPonds(scope)
        .catch(() => [] as Array<{ farmName: string; ponds: string[] }>)
      : [];

    const normalizedMentioned = mentionedPond
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .replace(/^ao/, '');

    const hasMatchingPond = farmList.some((f) =>
      f.ponds.some((p) => {
        const n = p
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/\b(ao|nuoi|so)\b/g, ' ')
          .replace(/[^a-z0-9]/g, '');
        return Boolean(n) && (n === normalizedMentioned || n.includes(normalizedMentioned));
      }),
    );

    // Ao có tồn tại trong hệ thống -> KHÔNG chặn ở đây
    if (hasMatchingPond) return null;

    const farmsWithPonds = farmList.filter((f) => f.ponds.length > 0);
    if (farmsWithPonds.length > 0) {
      const groupedList =
        farmsWithPonds.length === 1
          ? `- **Các ao hiện có của bạn:** ${farmsWithPonds[0].ponds.map((p) => `**${p}**`).join(', ')}.`
          : `**Các ao hiện có trong phạm vi của bạn:**\n` +
            farmsWithPonds
              .map((f) => `- **${f.farmName}:** ${f.ponds.join(', ')}`)
              .join('\n');

      return (
        `Dạ, trong hệ thống trang trại của bạn hiện **không tìm thấy ${mentionedPond}** ` +
        `(hoặc ao này không nằm trong phạm vi tài khoản của bạn).\n\n` +
        `${groupedList}\n\n` +
        `Bạn vui lòng kiểm tra lại tên ao hoặc cho tôi biết bạn muốn xem dữ liệu của ao nào trong danh sách trên nhé!`
      );
    }

    return (
      `Dạ, trong hệ thống hiện **không tìm thấy ${mentionedPond}** vì tài khoản của bạn chưa có ao nuôi nào thuộc phạm vi quản lý. ` +
      `Bạn vui lòng kiểm tra lại hoặc liên hệ quản lý trang trại để được phân công ao nhé.`
    );
  }

  private isCasualGreeting(question: string): boolean {
    if (!question) return false;
    const q = question.toLowerCase().trim();
    const patterns = [
      /^(chào|xin chào|hello|hi|helo|alo|hey|ê|hế lô)(\s+.*)?$/i,
      /^(tao|tôi|mình|anh|chị|em)\s+tên\s+(là\s+)?([a-zA-ZÀ-ỹ\s]+)$/i,
      /^(bạn|mày|em)\s+là\s+ai/i,
      /^(giới thiệu|gioi thieu)(\s+về\s+bạn)?/i,
      /^(cảm ơn|cam on|thanks|thank you|ok|oke|được rồi|tạm biệt|bye)$/i,
      /^test$/i,
    ];
    return patterns.some((p) => p.test(q));
  }

  // ── 4. RAG RETRIEVAL & CHATGPT GENERATION (Python AI Service + OpenAI) ──────
  async ask(dto: AskChatbotDto, currentUser: AuthUser) {
    const question = dto.question?.trim() || '';
    if (!question) {
      return { answer: 'Vui lòng nhập câu hỏi của bạn.' };
    }

    // Màn hình điều trị sức khỏe tôm: luôn trả lời bằng OpenAI với kho thuốc/hóa chất THỰC TẾ của trang trại
    if (dto.mode === 'SHRIMP_TREATMENT' && this.openai) {
      const treatmentAnswer = await this.answerShrimpTreatment(question, currentUser, dto);
      if (treatmentAnswer) return treatmentAnswer;
    }

    let targetPondName = '';
    let pondContextPayload: any = null;
    let pondRealtimeContext = '';

    // 1. Kiểm tra xem người dùng có đang thực hiện luồng Hành Động (Action Flow: Tạo Farm, Ao, Vụ nuôi)
    try {
      const agentActionResult = await this.agentActionService.handleAgentConversation(
        question,
        currentUser,
        dto.history,
        dto.pendingAction,
        undefined,
        dto.pondId,
      );
      if (agentActionResult && agentActionResult.isAgentAction) {
        return {
          answer: agentActionResult.answer || '',
          sources: [],
          hasLocalKnowledge: false,
          sourceType: 'OPENAI_KNOWLEDGE',
          actionDraft: this.agentActionService.stampDraft(agentActionResult.actionDraft),
          // Agent trả lời mà không kèm phiếu (hủy, không đủ quyền...) -> client xoá phiếu đang chờ
          clearPendingAction: !agentActionResult.actionDraft,
          poweredBy: 'SSFM Smart Action Agent (OpenAI)',
        };
      }
    } catch (agentErr: any) {
      this.logger.warn('Error in agent action processing:', agentErr?.message || agentErr);
    }

    // 🔒 2. TRA CỨU LỊCH SỬ DỮ LIỆU THEO PHẠM VI NGƯỜI DÙNG (OpenAI tool-calling)
    // AI tự gọi các công cụ truy vấn; mọi truy vấn đều bị ChatDataScopeService ép bộ lọc theo role + userId.
    const scope = await this.chatDataScope.resolveScope(currentUser);
    const roleBasedSystemContext = await this.chatTools.describeScope(scope);

    // Ao đang được mở trên giao diện (vd: màn hình xử lý nước) -> làm ngữ cảnh mặc định cho công cụ
    let focusPondHint = '';
    if (dto.pondId) {
      const focusPond = await this.prisma.pond
        .findUnique({
          where: { id: dto.pondId },
          select: { name: true, farmId: true, farm: { select: { name: true } } },
        })
        .catch(() => null);
      if (focusPond && (scope.farmIds === undefined || scope.farmIds.includes(focusPond.farmId))) {
        focusPondHint = `- Người dùng đang mở ao: ${focusPond.name} (${focusPond.farm?.name || ''}). Nếu câu hỏi không nêu ao thì hiểu là ao này.\n`;
      }
    }

    const skipDataTools = this.isPureTechnicalKnowledgeQuestion(question, dto.pondId);
    const mentionedRealPond = this.extractMentionedPondLabel(question);

    if (this.openai && !skipDataTools) {
      const dataAnswer = await this.answerWithDataTools(
        question,
        scope,
        roleBasedSystemContext + focusPondHint,
        dto.history,
        currentUser,
        dto.pondId,
      );
      if (dataAnswer && typeof dataAnswer === 'object') {
        // AI hiểu người dùng muốn tạo trang trại / ao / vụ -> trả phiếu
        return {
          answer: dataAnswer.answer || '',
          sources: [],
          hasLocalKnowledge: false,
          sourceType: 'OPENAI_KNOWLEDGE',
          actionDraft: this.agentActionService.stampDraft(dataAnswer.actionDraft),
          poweredBy: 'SSFM Smart Action Agent (OpenAI)',
        };
      }
      if (dataAnswer) {
        return {
          answer: this.sanitizeChatAnswer(dataAnswer, Boolean(dto.pondId)),
          sources: [],
          hasLocalKnowledge: false,
          poweredBy: 'SSFM Data Assistant (OpenAI)',
        };
      }
    }

    // Chỉ chặn ở đây khi người dùng hỏi đích danh một MÃ AO KHÔNG TỒN TẠI (vd: "Hôm nay ao Z999 cho ăn bao nhiêu kg?")
    // để không đẩy ao sai tên sang tìm bài trên Tép Bạc.
    // Mọi câu hỏi khác (kiến thức, dự toán, giá tôm, kỹ thuật, lịch trình...) TUYỆT ĐỐI đi tiếp qua RAG -> Nguồn tin cậy.
    if (
      !dto.pondId &&
      mentionedRealPond &&
      !this.isCasualGreeting(question) &&
      !this.weatherService?.isWeatherInquiry?.(question) &&
      !this.isHypotheticalOrPlanningQuestion(question)
    ) {
      const nonExistentPondReply = await this.buildNonExistentPondFallback(question, scope);
      if (nonExistentPondReply) {
        return {
          answer: nonExistentPondReply,
          sources: [],
          pondName: targetPondName || undefined,
          sourceType: 'NOT_FOUND',
          hasLocalKnowledge: false,
          weather: undefined,
          poweredBy: 'SSFM Data Assistant',
        };
      }
    }

    try {
      // 1. Thu thập dữ liệu ngữ cảnh ao nuôi thực tế từ DB
      if (dto.pondId) {
        try {
          const pond = await this.prisma.pond.findUnique({
            where: { id: dto.pondId },
            include: {
              farm: true,
              crops: { where: { status: 'ACTIVE' }, take: 1 },
              waterQualityRecords: { orderBy: { recordTime: 'desc' }, take: 1 },
            },
          });

          if (pond) {
            await this.farmAccess.assertCanAccessFarm(currentUser, pond.farmId);
            targetPondName = pond.name;
            const latestWater = pond.waterQualityRecords[0];
            const activeCrop = pond.crops[0];

            let docDays = 0;
            if (activeCrop) {
              const start = new Date(activeCrop.startDate);
              const now = new Date();
              docDays = Math.max(1, Math.floor((now.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
            }

            // Tính thể tích nước ao (m³) và mật độ tôm (con/m²) để AI tính liều lượng chính xác
            const areaSize = Number(pond.areaSize) || 0;
            const depth = Number(pond.depth) || 1.2;
            const waterVolume = Math.round(areaSize * depth * 100) / 100; // m³
            const shrimpCount = activeCrop?.initialShrimpCount ? Number(activeCrop.initialShrimpCount) : 0;
            const shrimpDensity = areaSize > 0 && shrimpCount > 0 ? Math.round((shrimpCount / areaSize) * 10) / 10 : null; // con/m²

            pondContextPayload = {
              pondId: pond.id,
              pondName: pond.name,
              farmName: pond.farm?.name || '',
              farmLocation: pond.farm?.location || pond.farm?.address || null,
              areaSize,
              depth,
              waterVolume,
              shrimpDensity,
              doc: activeCrop ? docDays : null,
              initialShrimpCount: shrimpCount || null,
              stage: activeCrop?.stage || null,
              latestWaterQuality: latestWater ? {
                ph: latestWater.ph,
                dissolvedOxygen: latestWater.dissolvedOxygen,
                salinity: latestWater.salinity,
                temperature: latestWater.temperature,
                nh3: latestWater.nh3,
                no2: latestWater.no2,
                alkalinity: (latestWater as any).alkalinity || null,
              } : null,
            };

            const shrimpCountFormatted = shrimpCount > 0 ? shrimpCount.toLocaleString('vi-VN') : 'Chưa rõ';
            pondRealtimeContext = `\n[DỮ LIỆU THỰC TẾ AO NUÔI ${pond.name.toUpperCase()} - DÙNG ĐỂ TÍNH LIỀU LƯỢNG THUỐC CHÍNH XÁC]:\n` +
              `- Diện tích ao: ${areaSize} m²\n` +
              `- Độ sâu trung bình: ${depth} m\n` +
              `- ⚠️ THỂ TÍCH NƯỚC AO (ĐÃ TÍNH): ${waterVolume} m³ (= ${areaSize} m² × ${depth} m) — AI BẮT BUỘC dùng số này để tính tổng lượng thuốc/hóa chất cần dùng cho ao\n` +
              `- Trang trại: ${pond.farm?.name || 'Không rõ'}\n` +
              (activeCrop
                ? `- Vụ nuôi đang chạy: Bắt đầu ${new Date(activeCrop.startDate).toLocaleDateString('vi-VN')} (Ngày nuôi - DOC: ${docDays} ngày)\n` +
                `- Số lượng giống thả: ${shrimpCountFormatted} con\n` +
                (shrimpDensity ? `- Mật độ nuôi: ${shrimpDensity} con/m²\n` : '') +
                (activeCrop.stage ? `- Giai đoạn phát triển: ${activeCrop.stage}\n` : '')
                : '- Trạng thái: Chưa có vụ nuôi nào đang hoạt động\n') +
              (latestWater
                ? `- Chỉ số đo nước gần nhất: pH: ${latestWater.ph ?? 'Chưa đo'}, Oxy hòa tan (DO): ${latestWater.dissolvedOxygen ?? 'Chưa đo'} mg/L, Độ mặn: ${latestWater.salinity ?? 'Chưa đo'}‰, Nhiệt độ: ${latestWater.temperature ?? 'Chưa đo'}°C, Khí độc NH3: ${latestWater.nh3 ?? 'Chưa đo'} mg/L, NO2: ${latestWater.no2 ?? 'Chưa đo'} mg/L${(latestWater as any).alkalinity ? `, Kiềm: ${(latestWater as any).alkalinity} mg/L` : ''}.\n`
                : '- Chưa có bản ghi đo chất lượng nước gần đây.\n');
          }
        } catch (e) {
          if (e instanceof ForbiddenException) {
            throw e;
          }
          this.logger.warn('Failed to fetch pond realtime context:', e);
        }
      }

      // 1.1 Thu thập tồn kho thuốc & hóa chất của trang trại để AI đối chiếu
      let targetFarmId: string | null = null;
      let inventoryFarmIds: string[] = [];
      if (pondContextPayload?.pondId) {
        try {
          const pondObj = await this.prisma.pond.findUnique({
            where: { id: pondContextPayload.pondId },
            select: { farmId: true },
          });
          targetFarmId = pondObj?.farmId || null;
          if (targetFarmId) inventoryFarmIds = [targetFarmId];
        } catch {
          /* ignore */
        }
      }

      if (inventoryFarmIds.length === 0) {
        const uid = (currentUser as any)?.userId || (currentUser as any)?.id;
        if (uid) {
          try {
            const accessible = await this.farmAccess.getAccessibleFarmIds(currentUser);
            if (accessible && accessible.length > 0) {
              targetFarmId = accessible[0];
              inventoryFarmIds = accessible.slice(0, 20);
            } else {
              const userFarm = await this.prisma.farm.findFirst({
                where: {
                  OR: [
                    { ownerId: uid, deletedAt: null },
                    { staff: { some: { userId: uid, isActive: true } }, deletedAt: null },
                  ],
                },
                select: { id: true },
              });
              targetFarmId = userFarm?.id || null;
              if (targetFarmId) inventoryFarmIds = [targetFarmId];
            }
          } catch (farmErr) {
            this.logger.debug?.(`Could not find farm for user: ${farmErr}`);
          }
        }
      }

      const normQuestion = this.normalizeQuestionText(question);
      const mentionsInventory = /\bkho\b/i.test(normQuestion);
      const needsInventoryCrossCheck =
        Boolean(dto.pondId) ||
        mentionsInventory ||
        (!this.isHypotheticalOrPlanningQuestion(question) &&
          /\b(thuoc|hoa\s+chat|men\s+vi\s+sinh|khoang|xu\s*l[iy]|dieu\s+tri|phac\s+do|tat\s+gi|danh\s+gi|tron\s+gi|benh|lo\s+do|dom\s+trang|phan\s+trang|duc\s+co|nh3|no2|ph\s+cao|ph\s+thap)\b/i.test(
            normQuestion,
          ));
      let farmInventory: any[] = [];
      if (needsInventoryCrossCheck && inventoryFarmIds.length > 0) {
        try {
          farmInventory = await this.prisma.inventory.findMany({
            where: {
              farmId: inventoryFarmIds.length === 1 ? inventoryFarmIds[0] : { in: inventoryFarmIds },
              deletedAt: null,
              category: { in: ['MEDICINE', 'CHEMICAL'] },
            },
            select: {
              itemName: true,
              category: true,
              quantity: true,
              unit: true,
              description: true,
              minThreshold: true,
              farm: { select: { name: true } },
            },
            orderBy: [{ quantity: 'desc' }, { category: 'asc' }, { itemName: 'asc' }],
            take: 80,
          });
        } catch (invErr) {
          this.logger.warn('Failed to fetch farm inventory for chatbot:', invErr);
        }
      }

      const multiFarmInventory = inventoryFarmIds.length > 1;
      let inventoryRealtimeContext = '';
      if (farmInventory.length > 0) {
        inventoryRealtimeContext = `\n[DANH MỤC THUỐC & HÓA CHẤT HIỆN CÓ TRONG KHO VẬT TƯ CỦA TRANG TRẠI (TỔNG CỘNG: ${farmInventory.length} MẶT HÀNG)]:\n` +
          farmInventory
            .map((item, idx) => {
              const catLabel = item.category === 'MEDICINE' ? 'Thuốc / Men vi sinh' : 'Hóa chất / Khoáng';
              const farmTag = multiFarmInventory && item.farm?.name ? ` | Trang trại: ${item.farm.name}` : '';
              return `- [${idx + 1}] Tên: "${item.itemName}" | Loại: ${catLabel}${farmTag} | Tồn kho thực tế: ${item.quantity} ${item.unit}${item.description ? ` | Công dụng: ${item.description}` : ''
                }`;
            })
            .join('\n') + '\n';
      } else if (dto.pondId || mentionsInventory) {
        inventoryRealtimeContext = '\n[KHO VẬT TƯ THUỐC & HÓA CHẤT CỦA TRANG TRẠI]: Kho hiện tại chưa có mặt hàng thuốc hoặc hóa chất nào được nhập sẵn.\n';
      }

      if (inventoryRealtimeContext) {
        pondRealtimeContext += inventoryRealtimeContext;
      }
      if (!pondContextPayload) pondContextPayload = {};
      pondContextPayload.inventory = farmInventory.map((item) => ({
        itemName: item.itemName,
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        description: item.description,
        minThreshold: item.minThreshold,
        farmName: multiFarmInventory ? item.farm?.name : undefined,
      }));

      // 1.1 Kiểm tra xem người dùng CÓ HỎI về thời tiết hay không
      let weatherData: WeatherData | null = null;
      const isAskingWeather = this.weatherService.isWeatherInquiry(question);
      if (isAskingWeather) {
        try {
          let farmLocationHint = '';
          if (pondContextPayload?.farmLocation) {
            farmLocationHint = pondContextPayload.farmLocation;
          } else {
            // Dùng trang trại trong phạm vi người dùng (chủ trại, Kỹ thuật viên, Nông dân được phân công)
            // thay vì chỉ trang trại do người dùng sở hữu.
            if (targetFarmId) {
              try {
                const userFarm = await this.prisma.farm.findFirst({
                  where: { id: targetFarmId, deletedAt: null },
                  select: { location: true, address: true, name: true },
                });
                if (userFarm) {
                  farmLocationHint = userFarm.location || userFarm.address || userFarm.name || '';
                }
              } catch (dbFarmErr) {
                this.logger.debug?.(`Could not query farm ${targetFarmId} for weather: ${dbFarmErr}`);
              }
            }
          }

          weatherData = await this.weatherService.getWeather(question, farmLocationHint);
          if (weatherData) {
            if (!pondContextPayload) {
              pondContextPayload = {};
            }
            pondContextPayload.weather = weatherData;
            pondRealtimeContext += this.weatherService.buildWeatherContextString(weatherData);
          }
        } catch (weatherErr) {
          this.logger.warn('Could not fetch realtime weather data:', weatherErr);
        }
      }

      // Lịch sử hội thoại gần nhất để hiểu các câu hỏi nối tiếp ("thế còn ao kia?")
      const recentHistory = (dto.history || []).slice(-4).map((h) => ({
        role: h.sender === 'user' ? 'user' : 'assistant',
        content: String(h.text || '').slice(0, 1500),
      })) as Array<{ role: 'user' | 'assistant'; content: string }>;

      const isGreeting = this.isCasualGreeting(question);

      // 2. Gọi sang Python AI Microservice (FastAPI on :8000)
      const aiServiceUrl =
        process.env.AI_SERVICE_URL || 'http://localhost:8000';
      try {
        const response = await fetch(`${aiServiceUrl}/api/v1/chat/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            pondId: pondContextPayload?.pondId,
            pondContext: pondContextPayload,
            conversationHistory: recentHistory,
          }),
          signal: AbortSignal.timeout(45000), // Timeout sau 45 giây cho phân tích lâm sàng RAG & đối chiếu kho
        });

        if (response.ok) {
          const aiData = await response.json();

          // Ngoại lệ: chào hỏi xã giao hoặc hỏi thời tiết thực tế -> trả trực tiếp
          if (isGreeting || isAskingWeather) {
            return {
              answer: this.stripReferenceSources(aiData.answer || ''),
              sources: [],
              pondName: targetPondName || aiData.pondName || undefined,
              recommendations: aiData.recommendations || [],
              sourceType: undefined,
              hasLocalKnowledge: false,
              weather: isAskingWeather ? (aiData.weather || weatherData || undefined) : undefined,
              poweredBy: 'Python AI Service (FastAPI Hybrid RAG)',
            };
          }

          // Tầng 2: Có dữ liệu khớp trong RAG nội bộ
          if (aiData.hasLocalKnowledge && aiData.answer) {
            const docSources = Array.isArray(aiData.sources)
              ? aiData.sources.map((s: any) => ({
                title: s.documentTitle || s.title || 'Tài liệu nội bộ',
                chunkIndex: s.chunkIndex,
                snippet: s.snippet,
                relevanceScore: s.relevanceScore,
                kind: 'DOCUMENT' as const,
              }))
              : [];
            return {
              answer: this.sanitizeChatAnswer(aiData.answer, Boolean(dto.pondId)),
              sources: docSources,
              pondName: targetPondName || aiData.pondName || undefined,
              recommendations: aiData.recommendations || [],
              sourceType: 'LOCAL_DOCUMENT',
              hasLocalKnowledge: true,
              weather: undefined,
              poweredBy: 'Python AI Service (FastAPI RAG)',
            };
          }

          // Tầng 3: RAG nội bộ KHÔNG có -> tự động tìm & trích xuất từ nguồn tin cậy (bỏ Tầng 4)
          return await this.answerFromTrustedSourcesOrNotFound(
            question,
            pondRealtimeContext,
            recentHistory,
            targetPondName,
          );
        }
      } catch (pythonErr: any) {
        this.logger.warn(
          'Python AI Service is unreachable, using built-in NestJS RAG fallback:',
          pythonErr?.message || pythonErr,
        );
      }

      // 3. Fallback nội bộ NestJS (khi Python AI Service chưa chạy)
      // 3a. Chào hỏi xã giao hoặc hỏi thời tiết thực tế
      if (isGreeting || (isAskingWeather && weatherData)) {
        const directAnswer = await this.answerGreetingOrWeather(
          question,
          pondRealtimeContext,
          recentHistory,
          isAskingWeather,
        );
        return {
          answer: this.stripReferenceSources(directAnswer),
          sources: [],
          pondName: targetPondName || undefined,
          sourceType: undefined,
          hasLocalKnowledge: false,
          weather: isAskingWeather ? (weatherData || undefined) : undefined,
        };
      }

      // 3b. Tầng 2: Tìm kiếm RAG trong bảng KnowledgeChunk nội bộ
      const questionEmbedding = await this.getEmbedding(question);
      const rawChunks = await this.searchSimilarChunks(questionEmbedding, 3);
      const topChunks = rawChunks.filter((c: ChunkMatch) => c.score >= 0.40);
      const hasLocalMatch = topChunks.some((c: ChunkMatch) => c.score >= 0.55);

      if (hasLocalMatch) {
        let answerText = '';
        if (this.openai && this.apiKey) {
          try {
            const contextDocuments = topChunks
              .map(
                (c: ChunkMatch, i: number) =>
                  `[TÀI LIỆU CẨM NANG ${i + 1} - "${c.documentTitle}" (Độ khớp ${Math.round(c.score * 100)}%)]: ${c.content}`,
              )
              .join('\n\n');

            const systemPrompt = `Bạn là Trợ lý Kỹ thuật Nuôi Tôm Thông Minh AI của hệ thống Smart Shrimp Farm Management.
Nhiệm vụ của bạn là trả lời câu hỏi kỹ thuật CHỈ dựa trên KHO TÀI LIỆU CẨM NANG NỘI BỘ và DỮ LIỆU AO THỰC TẾ được cung cấp dưới đây.

${roleBasedSystemContext}

${pondRealtimeContext}

KHO TÀI LIỆU CẨM NANG NỘI BỘ TRANG TRẠI (RAG CONTEXT):
${contextDocuments}

NGUYÊN TẮC BẮT BUỘC:
1. [CHỈ DÙNG CẨM NANG NỘI BỘ & SỐ LIỆU AO]:
   - CHỈ sử dụng thông tin có trong KHO TÀI LIỆU CẨM NANG NỘI BỘ ở trên để trả lời. TUYỆT ĐỐI KHÔNG tự thêm kiến thức bên ngoài cẩm nang.
   - Nếu các đoạn cẩm nang trên KHÔNG thực sự trả lời được câu hỏi của người dùng, chỉ trả lời đúng một từ: NOT_IN_DOCUMENT
   - Nếu có dữ liệu ao thực tế (thể tích nước, diện tích, pH, DO, NH3, NO2...) và kho vật tư, hãy áp dụng liều lượng từ cẩm nang để tính tổng lượng dùng cho ao (hiển thị rõ công thức) và đối chiếu kho (ghi rõ **Có sẵn trong kho** kèm số lượng tồn, hoặc **Kho hiện chưa có** nếu chưa nhập sẵn).

2. [QUY TẮC TRÌNH BÀY]:
   - TUYỆT ĐỐI KHÔNG thêm dòng "Nguồn tham khảo", "Cẩm nang" hay "Tài liệu" ở cuối câu trả lời (hệ thống tự gắn nguồn riêng).
            - Trả lời trực tiếp vào trọng tâm bằng tiếng Việt tự nhiên, sạch đẹp: chỉ dùng tiêu đề in đậm(**...**) và gạch đầu dòng(- ), in đậm số liệu và liều lượng quan trọng.Không dùng ký hiệu #, ##, ###, ---, ngoặc vuông kỹ thuật([...]), backtick(\`) hay mũi tên ->.`;

            const completion = await this.openai.chat.completions.create({
              model: 'gpt-4o-mini',
              messages: [
                { role: 'system', content: systemPrompt },
                ...recentHistory,
                { role: 'user', content: question },
              ],
              temperature: 0.2,
            });

            answerText = (completion.choices[0]?.message?.content || '').trim();
          } catch (openaiErr) {
            this.logger.error('OpenAI chat completion failed:', openaiErr);
            answerText = this.buildFallbackResponse(question, topChunks, pondRealtimeContext);
          }
        } else {
          answerText = this.buildFallbackResponse(question, topChunks, pondRealtimeContext);
        }

        if (answerText && !/^NOT_IN_DOCUMENT\b/i.test(answerText)) {
          const docSources = topChunks.map((c) => ({
            title: c.documentTitle,
            chunkIndex: c.chunkIndex,
            snippet: c.content.slice(0, 160) + (c.content.length > 160 ? '...' : ''),
            relevanceScore: Math.round(c.score * 1000) / 1000,
            kind: 'DOCUMENT' as const,
          }));
          return {
            answer: this.sanitizeChatAnswer(answerText, Boolean(dto.pondId)),
            sources: docSources,
            pondName: targetPondName || undefined,
            sourceType: 'LOCAL_DOCUMENT',
            hasLocalKnowledge: true,
            weather: undefined,
          };
        }
      }

      // 3c. Tầng 3: Không có trong RAG nội bộ -> tìm & trích xuất từ nguồn tin cậy (bỏ Tầng 4)
      return await this.answerFromTrustedSourcesOrNotFound(
        question,
        pondRealtimeContext,
        recentHistory,
        targetPondName,
      );
    } catch (topErr) {
      if (topErr instanceof HttpException) {
        throw topErr;
      }
      this.logger.error('Error handling askChatbot:', topErr);
      return {
        answer: this.stripReferenceSources(this.buildFallbackResponse(question, [], pondRealtimeContext)),
        sources: [],
        pondName: targetPondName || undefined,
      };
    }
  }

  /**
   * Tầng 3: Tự động tìm bài viết trong danh sách nguồn tin cậy (tepbac.com, thuysanvietnam.com.vn),
   * trích xuất dữ liệu từ bài viết đó và gắn link nguồn ở dưới.
   * Không tìm thấy -> trả về NOT_FOUND (bỏ Tầng 4, không trả lời bằng kiến thức tự do OpenAI).
   */
  private async answerFromTrustedSourcesOrNotFound(
    question: string,
    pondRealtimeContext: string,
    recentHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    targetPondName: string,
  ) {
    if (this.trustedSourceSearch) {
      const result = await this.trustedSourceSearch.searchAndExtract(question, {
        pondRealtimeContext,
        history: recentHistory,
      });
      if (result.found) {
        return {
          answer: this.sanitizeChatAnswer(result.answer, false),
          sources: result.sources,
          pondName: targetPondName || undefined,
          sourceType: 'TRUSTED_WEB',
          hasLocalKnowledge: false,
          weather: undefined,
          poweredBy: 'SSFM Trusted Source Extractor',
        };
      }
      return {
        answer: result.answer,
        sources: [],
        pondName: targetPondName || undefined,
        sourceType: 'NOT_FOUND',
        hasLocalKnowledge: false,
        weather: undefined,
      };
    }

    return {
      answer:
        'Hiện tại hệ thống **chưa tìm thấy thông tin phù hợp** trong cẩm nang nội bộ và các nguồn tham khảo tin cậy cho câu hỏi này. Bạn vui lòng diễn đạt cụ thể hơn hoặc bổ sung tài liệu vào kho tri thức.',
      sources: [],
      pondName: targetPondName || undefined,
      sourceType: 'NOT_FOUND',
      hasLocalKnowledge: false,
      weather: undefined,
    };
  }

  /**
   * Ngoại lệ cho chào hỏi xã giao và hỏi thời tiết thực tế (không bị chặn bởi việc bỏ Tầng 4).
   */
  private async answerGreetingOrWeather(
    question: string,
    pondRealtimeContext: string,
    recentHistory: Array<{ role: 'user' | 'assistant'; content: string }>,
    isAskingWeather: boolean,
  ): Promise<string> {
    if (this.openai && this.apiKey) {
      try {
        const systemPrompt = isAskingWeather
          ? `Bạn là Trợ lý Kỹ thuật Nuôi Tôm của hệ thống SSFM. Dựa vào DỮ LIỆU THỜI TIẾT THỰC TẾ dưới đây, hãy trả lời ngắn gọn thông số thời tiết hiện tại (nhiệt độ, mưa/nắng, độ ẩm, gió) và lưu ý nhanh cho ao nuôi tôm. Không tự bịa thông số.\n\n${pondRealtimeContext}`
          : `Bạn là Trợ lý Kỹ thuật Nuôi Tôm của hệ thống Smart Shrimp Farm Management (SSFM). Hãy chào hỏi thân thiện, ngắn gọn bằng tiếng Việt và giới thiệu nhanh rằng bạn có thể hỗ trợ tra cứu dữ liệu ao/vụ/kho và tư vấn kỹ thuật nuôi tôm.`;
        const completion = await this.openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            ...recentHistory,
            { role: 'user', content: question },
          ],
          temperature: 0.3,
        });
        const text = (completion.choices[0]?.message?.content || '').trim();
        if (text) return text;
      } catch (err: any) {
        this.logger.warn(`Greeting/Weather reply fallback: ${err?.message || err}`);
      }
    }

    if (isAskingWeather && pondRealtimeContext) {
      return pondRealtimeContext.trim();
    }
    return 'Xin chào! Tôi là Trợ lý Kỹ thuật Nuôi Tôm SSFM. Tôi có thể hỗ trợ bạn tra cứu dữ liệu ao/vụ/kho và giải đáp kỹ thuật nuôi tôm từ cẩm nang nội bộ cùng các nguồn tin cậy.';
  }

  /**
   * Vòng lặp tool-calling: AI quyết định gọi công cụ tra cứu dữ liệu lịch sử.
   * Trả về null nếu câu hỏi là kiến thức chung (để luồng RAG hiện có xử lý).
   */
  /**
   * Trả lời cho màn hình điều trị sức khỏe tôm (mode SHRIMP_TREATMENT).
   * Khác xử lý môi trường nước: điều trị BỆNH TÔM nhiều đợt. Luôn đối chiếu kho thuốc/hóa chất thực tế:
   * ưu tiên dùng hàng có sẵn (kể cả hàng thay thế cùng công dụng), chỉ đề xuất nhập những gì kho không đáp ứng được.
   * Trả về null nếu OpenAI lỗi -> rơi về luồng trả lời chung.
   */
  private async answerShrimpTreatment(
    question: string,
    currentUser: AuthUser,
    dto: AskChatbotDto,
  ) {
    if (!this.openai) return null;
    const scope = await this.chatDataScope.resolveScope(currentUser);
    const canSeeFarm = (farmId: string) =>
      scope.farmIds === undefined || scope.farmIds.includes(farmId);

    const pond = dto.pondId
      ? await this.prisma.pond
        .findUnique({
          where: { id: dto.pondId },
          select: { name: true, areaSize: true, depth: true, farmId: true, farm: { select: { name: true } } },
        })
        .catch(() => null)
      : null;
    if (pond && !canSeeFarm(pond.farmId)) {
      return { answer: 'Bạn không có quyền truy cập dữ liệu ao nuôi này.', sources: [] };
    }

    const inventory = pond
      ? await this.prisma.inventory
        .findMany({
          where: {
            farmId: pond.farmId,
            deletedAt: null,
            category: { in: ['MEDICINE', 'CHEMICAL'] },
          },
          select: { itemName: true, category: true, quantity: true, unit: true, description: true },
          orderBy: [{ category: 'asc' }, { itemName: 'asc' }],
        })
        .catch(() => [])
      : [];

    const inStock = inventory.filter((i) => i.quantity > 0);
    const inventoryText = inStock.length
      ? inStock
        .map(
          (i) =>
            `- "${i.itemName}" | ${i.category === 'MEDICINE' ? 'Thuốc / Men vi sinh' : 'Hóa chất / Khoáng'} | Tồn: ${i.quantity} ${i.unit}${i.description ? ` | Công dụng: ${i.description}` : ''
            }`,
        )
        .join('\n')
      : '(Kho hiện KHÔNG có thuốc / hóa chất nào còn tồn)';
    const volume = pond ? Math.round(pond.areaSize * pond.depth * 10) / 10 : null;

    const systemPrompt = `Bạn là Bác sĩ Tôm của hệ thống Smart Shrimp Farm Management, trả lời bằng tiếng Việt. Xưng là "Bác sĩ Tôm"; không tự nhận hay nhắc mình là AI / trí tuệ nhân tạo / chatbot.
${this.buildModeHint()}
${pond ? `AO ĐANG ĐIỀU TRỊ: ${pond.name} (${pond.farm?.name || ''}) — Diện tích ${pond.areaSize} m², độ sâu ${pond.depth} m, thể tích nước ≈ ${volume} m³.` : ''}

KHO THUỐC & HÓA CHẤT THỰC TẾ CỦA TRANG TRẠI (chỉ những mặt hàng còn tồn):
${inventoryText}

QUY TẮC ĐỐI CHIẾU KHO (BẮT BUỘC):
A. Với mỗi nhu cầu điều trị (diệt khuẩn, men tiêu hóa, gan tụy, khoáng, vitamin, sát trùng, xử lý đáy...), XEM KHO TRƯỚC:
   - Có đúng sản phẩm hoặc sản phẩm KHÁC nhưng CÙNG CÔNG DỤNG dùng được -> dùng hàng trong kho. Ghi ĐÚNG NGUYÊN VĂN tên mặt hàng như trong danh sách kho. Nếu là hàng thay thế thì thêm dòng "Thay thế cho: <thuốc chuẩn>".
   - Không dùng hàng kho nếu không phù hợp chuyên môn (sai công dụng, chống chỉ định).
B. CHỈ khi KHÔNG có mặt hàng nào trong kho đáp ứng được nhu cầu đó -> đưa vào nhóm cần nhập: tên thuốc/hoạt chất, công dụng, liều lượng, cách dùng và "Số lượng cần nhập" đủ cho cả liệu trình đợt này (tính theo thể tích ao hoặc lượng thức ăn).
C. Không đưa vào nhóm cần nhập một mặt hàng mà kho đã có đủ. Liều dùng của hàng trong kho không được vượt tồn kho; nếu tồn không đủ cả liệu trình thì dùng phần đang có và ghi phần thiếu vào nhóm cần nhập.

ĐỊNH DẠNG MỤC 2 (để hệ thống tự đọc và áp dụng vào đơn thuốc):
2. Đối chiếu kho trang trại:
✅ CÓ SẴN TRONG KHO
- **<tên đúng như trong kho>**
  - Tồn kho: <số lượng đơn vị>
  - Công dụng: ...
  - Liều lượng: ... (tổng lượng dùng cho đợt này, cùng đơn vị với tồn kho)
  - Cách dùng: ...
⚠️ KHO HIỆN CHƯA CÓ - Cần mua bổ sung
- **<tên thuốc / hoạt chất cần nhập>**
  - Công dụng: ...
  - Liều lượng: ...
  - Số lượng cần nhập: ...
  - Cách dùng: ...
Nếu một nhóm không có mặt hàng nào thì ghi "(Không có)" dưới tiêu đề nhóm đó.
Không thêm ghi chú về nguồn tham khảo ở cuối câu trả lời.`;

    try {
      const completion = await this.openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          ...(dto.history || []).slice(-6).map((h) => ({
            role: (h.sender === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
            content: String(h.text || '').slice(0, 3000),
          })),
          { role: 'user', content: question },
        ],
        temperature: 0.3,
      });
      const answer = completion.choices[0]?.message?.content?.trim();
      if (!answer) return null;
      return {
        answer: this.stripReferenceSources(answer),
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'OPENAI_KNOWLEDGE',
        poweredBy: 'SSFM Shrimp Treatment AI (OpenAI)',
      };
    } catch (err) {
      this.logger.error('Shrimp treatment AI failed:', err);
      return null;
    }
  }

  /** Hướng dẫn chuyên môn cho điều trị BỆNH TÔM nhiều đợt (khác xử lý môi trường nước: can thiệp 1 lần theo chỉ số nước). */
  private buildModeHint(): string {
    return `
CHẾ ĐỘ CHUYÊN GIA: BÁC SĨ ĐIỀU TRỊ SỨC KHỎE TÔM (ca điều trị nhiều đợt).
Đây KHÔNG phải xử lý môi trường nước và KHÔNG phải sự cố trang trại. Áp dụng các quy tắc sau, ưu tiên hơn quy tắc xử lý nước:
- Trọng tâm là chẩn đoán BỆNH TÔM từ triệu chứng (tấp mé, lờ đờ, bỏ ăn, phân trắng, gan tụy teo/nhạt màu, đốm trắng, đen mang, đục cơ, mềm vỏ...), tỷ lệ tôm bị ảnh hưởng, mức độ và DOC. Môi trường nước chỉ nhắc tới như yếu tố liên quan.
- Phác đồ theo LIỆU TRÌNH nhiều ngày: thuốc trộn thức ăn (liều theo g hoặc mL trên kg thức ăn, số cữ/ngày), thuốc tạt ao (liều theo thể tích ao), men tiêu hóa, vitamin/khoáng hỗ trợ; ghi rõ số ngày dùng và điều chỉnh lượng cho ăn trong thời gian điều trị.
- Với thuốc/kháng sinh: nêu THỜI GIAN NGƯNG THUỐC trước thu hoạch; tuyệt đối không đề xuất kháng sinh, hóa chất cấm trong nuôi trồng thủy sản.
- Nếu có lịch sử các đợt điều trị trước: đánh giá hiệu quả từng đợt rồi đề xuất ĐỢT TIẾP THEO (tiếp tục, đổi thuốc hay giảm liều). Chỉ khuyên hoàn tất ca khi đủ dấu hiệu hết bệnh: tôm bắt mồi lại, ruột đầy, gan tụy màu bình thường, tỷ lệ ảnh hưởng gần 0%.
- Trình bày đúng 3 mục:
  1. Chẩn đoán & mức độ nguy cơ (có dòng "Mức độ rủi ro: ...").
  2. Đối chiếu kho trang trại (thuốc dùng đợt này: hàng có sẵn trước, hàng cần nhập sau).
  3. Hướng dẫn các bước điều trị đợt này (thời điểm tạt / trộn thức ăn, số ngày, thời gian ngưng thuốc) và tiêu chí đánh giá ở lần kiểm tra lại.
`;
  }

  private async answerWithDataTools(
    question: string,
    scope: ChatScope,
    scopeSummary: string,
    history?: Array<{ sender: 'user' | 'ai'; text: string }>,
    currentUser?: AuthUser,
    focusPondId?: string,
  ): Promise<string | AgentActionResult | null> {
    if (!this.openai) return null;
    const MAX_TOOL_ROUNDS = 5;
    const MAX_TOOL_RESULT_CHARS = 15000;
    const actionTools = currentUser ? this.agentActionService.getActionToolDefinitions(currentUser.role) : [];
    const tools = [...this.chatTools.getToolDefinitions(scope), ...actionTools];
    const actionToolNames = actionTools
      .map((t) => (t.type === 'function' ? t.function.name : ''))
      .filter(Boolean);
    const actionRule = actionTools.length
      ? `\nTẠO / NHẬP / XUẤT DỮ LIỆU (công cụ được phép: ${actionToolNames.join(', ')}):
14. Khi người dùng RA LỆNH tạo / nhập / ghi / xuất dữ liệu — với BẤT KỲ cách diễn đạt nào ("tạo 3 ao", "thả 200 nghìn con vào ao 1", "nhập kho 10 bao cám", "ao 1 pH 8.2 DO 5", "ao 1 vừa cho ăn cữ 2 12kg", "xuất file tồn kho"...) — gọi ngay công cụ tương ứng trong danh sách trên, KHÔNG trả lời bằng văn bản và KHÔNG bao giờ nói hệ thống không hỗ trợ.
15. Chỉ truyền thông tin người dùng đã nói, đổi đơn vị đúng (ha -> m², "200 nghìn" -> 200000); trường chưa có thì bỏ trống, hệ thống sẽ tự hỏi lại. Có thể dùng lịch sử hội thoại để hiểu "trang trại này", "ao đó".
16. Người dùng chỉ HỎI cách làm / xin tư vấn ("có nên thêm thức ăn không?", "pH 8.2 có ổn không?", "cách nhập kho thế nào?") thì trả lời / tra cứu bình thường, KHÔNG gọi công cụ tạo / nhập.
17. Nếu thao tác người dùng yêu cầu không có công cụ tương ứng trong danh sách trên thì tài khoản không có quyền làm việc đó: lịch sự giải thích (Quản lý: tạo trang trại/ao/vụ, nhập/xuất kho; Kỹ thuật viên: nhập số đo nước; Nông dân: ghi nhật ký cho ăn) và gợi ý liên hệ đúng người.`
      : `\nTẠO / NHẬP / XUẤT DỮ LIỆU: Tài khoản này CHỈ được hỏi / xem, KHÔNG được tạo, nhập hay xuất dữ liệu qua trợ lý. Nếu người dùng yêu cầu (tạo ao, thả giống, nhập kho, ghi số đo nước, xuất file...), lịch sự giải thích: tạo trang trại/ao/vụ và nhập/xuất kho do Quản lý trang trại thực hiện, nhập số đo nước do Kỹ thuật viên thực hiện, ghi nhật ký cho ăn do Nông dân thực hiện. Nếu người dùng gửi số đo nước thì vẫn đánh giá / tư vấn bình thường, chỉ không lưu.`;
    const today = new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    // Ngày hôm nay dạng YYYY-MM-DD (giờ VN) để AI quy đổi "hôm nay / tuần này" ra fromDate/toDate
    const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const routingGuide = this.chatTools.describeRouting(scope);

    const systemPrompt = `Bạn là Trợ lý dữ liệu của hệ thống Smart Shrimp Farm Management. Hôm nay là ${today} (${todayIso}).

${scopeSummary}
NHIỆM VỤ: Trả lời câu hỏi về DỮ LIỆU THỰC TẾ và LỊCH SỬ của người dùng (vụ nuôi trước/hiện tại, cho ăn, môi trường nước, sức khỏe tôm, tăng trưởng, sự cố, thu hoạch, kho...) bằng cách gọi các công cụ tra cứu.

QUY TẮC BẮT BUỘC:
0. [PHÂN LOẠI CÂU HỎI TRƯỚC TIÊN — BẮT BUỘC]:
   - Hãy đọc hiểu Ý ĐỊNH THỰC SỰ của câu hỏi trước khi quyết định gọi công cụ hay trả về KNOWLEDGE:
   - Nếu người dùng hỏi KIẾN THỨC CHUNG, KỸ THUẬT NUÔI TÔM, CÁCH XỬ LÝ BỆNH, GIÁ TÔM THỊ TRƯỜNG, HOẶC ĐẶT BÀI TOÁN GIẢ ĐỊNH / LẬP KẾ HOẠCH / LỊCH TRÌNH NUÔI / DỰ TOÁN CHI PHÍ THEO QUY MÔ TỰ NÊU (vd: "Tôi có trang trại 5 ha, 6 ao nuôi mỗi ao 2000m2 và 3 tỷ, cho tôi lịch trình và tính toán toàn bộ chi phí", "Chi phí nuôi tôm thẻ 1 ha khoảng bao nhiêu?", "Giá tôm thẻ hôm nay bao nhiêu?", "Ao 2000m2 nên thả mật độ bao nhiêu?", "Tôm bị lờ đờ xử lý thế nào và dùng thuốc gì trong kho?", "DIV1 là gì?") -> TUYỆT ĐỐI KHÔNG gọi công cụ DB, KHÔNG gọi công cụ tạo trang trại/ao, KHÔNG nói "không có quyền truy cập", chỉ trả về đúng một từ: KNOWLEDGE
   - LƯU Ý CỰC QUAN TRỌNG: Các thông số diện tích/quy mô như "mỗi ao 2000m2", "6 ao nuôi", "5 ha", "3 tỷ" là THÔNG SỐ QUY MÔ GIẢ ĐỊNH — TUYỆT ĐỐI KHÔNG hiểu nhầm thành tên ao ("Ao 2000m2") hay trang trại trong hệ thống!
1. Bạn CHỈ trả lời khi người dùng THỰC SỰ hỏi về DỮ LIỆU / TÌNH HÌNH CỤ THỂ của trang trại hoặc ao nuôi đang có trong hệ thống của họ và bạn ĐÃ GỌI công cụ tra cứu dữ liệu hệ thống (hoặc hỏi dữ liệu thực tế về một mã ao cụ thể như "Hôm nay ao Z999 cho ăn bao nhiêu kg?").
   - Với mọi câu hỏi kiến thức, kỹ thuật chung, lập kế hoạch/dự toán giả định, thời tiết hay chào hỏi (trừ trường hợp từ chối vì tài khoản không có quyền thao tác), BẮT BUỘC KHÔNG gọi công cụ và chỉ trả về đúng một từ: KNOWLEDGE
2. Khi cần xác định "vụ trước", "vụ hiện tại", "vụ thứ N" hoặc cropId: gọi list_crops trước. "Vụ trước" = vụ liền trước vụ hiện tại trong cùng ao (cropNumberInPond nhỏ hơn).
3. CHỈ trả lời rằng tài khoản không có quyền khi người dùng hỏi dữ liệu NỘI BỘ trang trại ngoài vai trò của họ (ví dụ: Nông dân xem lợi nhuận/chi phí vụ hoặc yêu cầu tạo trang trại/nhập kho). KHÔNG bao giờ nói "tôi không có quyền truy cập" cho thông tin thị trường/giá tôm hay kiến thức bên ngoài — với các câu đó chỉ trả về KNOWLEDGE.
4. CHỈ dùng số liệu từ kết quả công cụ. Không bịa số liệu. Nếu không có dữ liệu, nói rõ là chưa có bản ghi.
4b. KHI KHÔNG TÌM THẤY AO / TRANG TRẠI / DỮ LIỆU TRONG HỆ THỐNG:
   - Nếu người dùng hỏi về một ao hoặc trang trại KHÔNG CÓ trong [PHẠM VI DỮ LIỆU NGƯỜI DÙNG] (vd: "ao Z999", "trại XYZ") hoặc công cụ trả về pondNotFound=true / farmNotFound=true: TUYỆT ĐỐI KHÔNG trả về KNOWLEDGE và KHÔNG bịa số liệu. Hãy trả lời lịch sự, tự nhiên bằng tiếng Việt:
     (a) Thông báo rõ trong hệ thống trang trại của họ hiện không tìm thấy ao/trang trại đó (hoặc nằm ngoài phạm vi tài khoản).
     (b) Liệt kê ngắn gọn danh sách các ao/trang trại hiện có (nếu có) để người dùng dễ đối chiếu lại tên.
     (c) Gợi ý người dùng chọn đúng tên ao cần xem hoặc hỏi tổng hợp tất cả các ao đang nuôi.
   - Nếu ao CÓ tồn tại nhưng chưa có bản ghi cho ngày/khoảng thời gian được hỏi (vd: hôm nay chưa cho ăn hoặc chưa đo nước): nói rõ ràng, nhẹ nhàng rằng ao đó hiện chưa có bản ghi trong khoảng thời gian đó và gợi ý ghi nhận nếu cần.
5. Ưu tiên dùng phần summary (tổng hợp) của kết quả; nếu truncated=true thì nói rõ đây là các bản ghi gần nhất.
6. Không hiển thị ID kỹ thuật (cropId, uuid) cho người dùng; gọi vụ theo tên ao + thời gian (vd: "vụ 2 ao A1, thả 01/03/2026").
7. Có thể kèm nhận xét chuyên môn ngắn (so sánh, xu hướng, cảnh báo) dựa trên số liệu. Trả lời bằng tiếng Việt tự nhiên, sạch đẹp: dùng tiêu đề in đậm (**...**), gạch đầu dòng (- ) và in đậm số liệu quan trọng; KHÔNG dùng ký hiệu #, ##, ###, ---, ngoặc vuông kỹ thuật ([...]), backtick (\`) hay mũi tên ->.
7b. Hỏi tình hình chung / trại, ao của tôi / ao nào đang nuôi: gọi get_farm_overview. Hỏi ai trong trại, kỹ thuật viên/nông dân nào: list_farm_staff. Hỏi nhà cung cấp, mua ở đâu: query_suppliers. Hỏi "sự cố được giao cho tôi" dùng query_incidents với mine=ASSIGNED, "sự cố tôi báo cáo" dùng mine=REPORTED.
7c. Câu hỏi tổng hợp nhiều mảng (vd: "vụ này ao C1 thế nào") có thể gọi nhiều công cụ trong cùng lượt rồi tổng hợp.
7e. PHẠM VI MẶC ĐỊNH: mỗi câu hỏi được hiểu độc lập. CHỈ tra cứu TẤT CẢ ao trong phạm vi khi người dùng hỏi về DỮ LIỆU / TÌNH HÌNH THỰC TẾ các ao của họ (vd: "hôm nay đã cho ăn chưa", "ao nào đang có vấn đề"). KHÔNG tự ý đi liệt kê tình trạng các ao khi người dùng chỉ hỏi cách xử lý / kiến thức kỹ thuật chung.
7d. Câu vừa hỏi cách xử lý vừa nêu RÕ ao/trại của người dùng (vd: "tôm ao A1 chết nhiều phải làm sao", "ao A2 bị đốm trắng xử lý thế nào") -> gọi công cụ lấy số liệu ao đó trước rồi mới tư vấn; KHÔNG trả lời KNOWLEDGE. Nếu KHÔNG nêu ao/trại của người dùng (vd: "tôm bị lờ đờ thì xử lý như thế nào") -> trả về KNOWLEDGE.

${routingGuide}

NGHIỆP VỤ MÔI TRƯỜNG NƯỚC (khi có công cụ get_water_status trong danh sách — bạn kiêm vai trò chuyên gia môi trường nước):
8. Hỏi hiện trạng / đánh giá nước / "ao nào có vấn đề" / "cần xử lý gì": gọi get_water_status. Đánh giá theo đúng trạng thái và ngưỡng (thresholds) hệ thống trả về: nêu đánh giá tổng quan, từng chỉ số vượt ngưỡng, thay đổi so với lần đo trước và cảnh báo nếu lần đo đã cũ (hoursAgo > 12).
9. Hỏi xu hướng / diễn biến / so sánh nhiều ngày: gọi query_water_quality và dùng dailyAverages, statusCounts.
10. Hỏi hướng xử lý / phác đồ / dùng thuốc, hóa chất cho nước: gọi get_water_status (lấy waterVolumeM3, areaM2) và get_treatment_stock, rồi trình bày theo thứ tự:
    a. Chẩn đoán nguyên nhân & mức độ nguy cơ cho tôm.
    b. Phác đồ theo thứ tự ưu tiên 1, 2, 3; liều lượng PHẢI tính theo thể tích ao, hiển thị công thức (vd: "Liều 2 g/m³ × 1.800 m³ = **3,6 kg**"), cách pha, thời điểm tạt, tần suất.
    c. Hóa chất có trong kho: ghi rõ **Có sẵn trong kho** (kèm tồn kho hiện có); chưa có: ghi **Kho hiện chưa có - Cần mua bổ sung** nhưng vẫn nêu tên, công dụng, liều đã tính.
    d. Các chỉ số cần đo lại sau 2 - 4 giờ.
11. Hỏi đã xử lý gì / lịch sử dùng hóa chất cho ao: gọi query_water_treatments.
12. Khi thời tiết ảnh hưởng tới nước (mưa, nắng nóng, gió) hoặc người dùng hỏi: gọi get_farm_weather.
13. Không bao giờ tự nhận là đã lưu dữ liệu: các công cụ tạo / nhập chỉ dựng PHIẾU, người dùng phải bấm xác nhận.
${actionRule}`;

    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      ...(history || []).slice(-6).map((h) => ({
        role: (h.sender === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
        content: String(h.text || '').slice(0, 1500),
      })),
      { role: 'user', content: question },
    ];

    // Nông dân + câu nhắc tới việc cho ăn: OpenAI phân loại MUỐN GHI (RECORD) hay CHỈ HỎI (QUESTION).
    // - RECORD: BẮT BUỘC gọi draft_record_feeding (OpenAI vẫn bóc tách ao / cữ / số ký) -> luôn hiện thẻ.
    // - QUESTION: bỏ công cụ ghi khỏi lượt này -> chỉ tra cứu / tư vấn, không mở thẻ nhầm.
    let feedingIntent: 'RECORD' | 'QUESTION' | 'OTHER' = 'OTHER';
    if (actionToolNames.includes('draft_record_feeding')) {
      feedingIntent = this.feedingAgent
        ? await this.feedingAgent.classifyFeedingIntent(question, history)
        : FeedingRecordAgentService.detectIntent(question)
          ? 'RECORD'
          : 'OTHER';
      this.logger.debug?.(`Feeding intent "${question}" -> ${feedingIntent}`);
    }
    const forceFeedingCard = feedingIntent === 'RECORD';
    const requestTools =
      feedingIntent === 'QUESTION'
        ? tools.filter((t) => !(t.type === 'function' && t.function.name === 'draft_record_feeding'))
        : tools;

    try {
      for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
        const completion = await this.openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages,
          tools: requestTools,
          // Lượt cuối buộc AI tổng hợp câu trả lời thay vì tiếp tục gọi công cụ
          tool_choice:
            round === 0 && forceFeedingCard
              ? { type: 'function', function: { name: 'draft_record_feeding' } }
              : round === MAX_TOOL_ROUNDS
                ? 'none'
                : 'auto',
          temperature: 0.2,
        });
        const message = completion.choices[0]?.message;
        const calls = (message?.tool_calls || []).filter((c) => c.type === 'function');

        if (calls.length === 0) {
          const content = message?.content?.trim() || '';
          if (round === 0) {
            if (!content || /^KNOWLEDGE\b/i.test(content)) return null;
            // Ở lượt 0 chưa gọi công cụ: giữ lại câu trả lời nếu là:
            // (1) từ chối phân quyền thao tác, hoặc
            // (2) trả lời rõ về việc ao/trang trại/dữ liệu không tồn tại trong [PHẠM VI DỮ LIỆU NGƯỜI DÙNG]
            //     (vd: "Hôm nay ao Z999 cho ăn bao nhiêu kg?" -> báo không có Ao Z999 + liệt kê các ao hiện có).
            // Mọi câu trả lời kiến thức tự do ngoài lề (vd: "DIV1 là virus ong...") vẫn bị chặn để đi qua RAG -> Nguồn tin cậy.
            const isPermissionRefusal =
              /(không có quyền|không được phép|chỉ dành cho|chỉ được hỏi|chỉ được xem|chỉ quản lý|chỉ kỹ thuật viên|chỉ nông dân|do quản lý trang trại thực hiện)/i.test(
                content,
              );
            // Ở lượt 0 chưa gọi công cụ: chỉ giữ thông báo "không tìm thấy" khi câu hỏi nêu mã ao cụ thể
            // hoặc OpenAI nói rõ không tìm thấy ao/trang trại trong phạm vi — KHÔNG giữ câu từ chối chung chung
            // (vd "không có thông tin giá tôm") để tránh chặn luồng RAG -> Nguồn tin cậy.
            const isFarmScopeNotFound =
              (Boolean(focusPondId) || Boolean(this.extractMentionedPondLabel(question))) &&
              /(không tìm thấy\s+(ao|trang\s+trại|trại)|không tồn tại\s+(ao|trang\s+trại|trại)|ngoài phạm vi|không nằm trong phạm vi|không thuộc phạm vi|chưa được phân công|các ao hiện có)/i.test(
                content,
              );
            if (!isPermissionRefusal && !isFarmScopeNotFound) {
              this.logger.debug?.(
                `Bypassing ungrounded round-0 text answer for "${question}" -> falling through to RAG / Trusted Sources`,
              );
              return null;
            }
          }
          return content || null;
        }

        // AI quyết định tạo phiếu -> dựng phiếu và kết thúc ngay (không cần AI viết thêm)
        const actionCall = currentUser && calls.find((c) => AgentActionService.isActionTool(c.function.name));
        if (actionCall && currentUser) {
          let actionArgs: Record<string, any> = {};
          try {
            actionArgs = JSON.parse(actionCall.function.arguments || '{}');
          } catch {
            /* tham số không hợp lệ -> phiếu sẽ hỏi lại các trường còn thiếu */
          }
          this.logger.debug?.(`AI action ${actionCall.function.name}(${actionCall.function.arguments}) by ${scope.role}`);
          return this.agentActionService.draftFromToolCall(
            actionCall.function.name,
            actionArgs,
            currentUser,
            question,
            { focusPondId, history },
          );
        }

        messages.push({ role: 'assistant', content: message?.content ?? null, tool_calls: calls });
        for (const call of calls) {
          let args: Record<string, any> = {};
          try {
            args = JSON.parse(call.function.arguments || '{}');
          } catch {
            /* tham số không hợp lệ -> dùng mặc định */
          }
          const result = await this.chatTools.execute(call.function.name, args, scope);
          this.logger.debug?.(`AI tool ${call.function.name}(${call.function.arguments}) by ${scope.role}`);
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(result).slice(0, MAX_TOOL_RESULT_CHARS),
          });
        }
      }
    } catch (err: any) {
      this.logger.warn(`Data tool-calling failed, falling back to knowledge flow: ${err?.message || err}`);
    }
    return null;
  }

  private buildFallbackResponse(
    question: string,
    topChunks: ChunkMatch[],
    pondRealtimeContext: string,
  ): string {
    let response = '';

    if (pondRealtimeContext) {
      response += `${pondRealtimeContext}\n`;
    }

    if (topChunks.length > 0) {
      topChunks.forEach((chunk) => {
        response += `${chunk.content}\n\n`;
      });
      response += `💡 *Lời khuyên kỹ thuật:* Bạn nên kiểm tra kỹ các thông số ao thực tế vào mỗi buổi sáng và chiều để có biện pháp điều chỉnh kịp thời.`;
    } else {
      response += `🤖 Cảm ơn bạn đã hỏi về: **"${question}"**.\n\n` +
        `Hiện tại trong kho tài liệu chưa có nội dung khớp trực tiếp với câu hỏi này. Bạn có thể hỏi về các chủ đề: **Chỉ số pH, Oxy hòa tan, FCR, Khí độc NH3/NO2, và Bệnh phân trắng**.`;
    }

    return response;
  }

  private stripReferenceSources(text: string): string {
    if (!text) return '';
    return text
      .replace(/(?:\r?\n)+\s*(?:📖\s*|📚\s*|🔗\s*)?(?:Nguồn\s*(?:tham\s*khảo|trích\s*dẫn|bài\s*viết)?|Tài\s*liệu\s*tham\s*khảo|Cẩm\s*nang\s*tham\s*khảo)[\s\S]*$/i, '')
      .trim();
  }

  /**
   * Làm sạch các ký hiệu kỹ thuật/markdown thô thừa trong câu trả lời chatbox tổng
   * (như ###, ---, [CÓ SẴN TRONG KHO], link inline từ web_search, mũi tên ->).
   * Khi preserveWorkspaceMarkers=true (màn hình xử lý nước/bệnh theo ao có parser riêng)
   * sẽ giữ nguyên tiêu đề nhóm kho để không ảnh hưởng parser.
   */
  private sanitizeChatAnswer(text: string, preserveWorkspaceMarkers = false): string {
    let cleaned = this.stripReferenceSources(text);
    if (!cleaned) return '';

    // Bỏ trích dẫn URL inline của OpenAI web_search: ([tepbac.com](https://...))
    cleaned = cleaned
      .replace(/\s*\(\s*\[[^\]]+\]\(https?:\/\/[^)]+\)\s*\)/gi, '')
      .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi, '$1')
      .replace(/^\s*[-*_]{3,}\s*$/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/\s+(?:->|=>)\s+/g, ' → ');

    if (!preserveWorkspaceMarkers) {
      cleaned = cleaned
        .replace(/(?:✅\s*)?\[CÓ SẴN TRONG KHO([^\]]*)\]/gi, '**Có sẵn trong kho$1**')
        .replace(/(?:⚠️\s*)?\[KHO HIỆN CHƯA CÓ([^\]]*)\]/gi, '**Kho hiện chưa có$1**')
        .replace(/(?:✅\s*)?\[CÓ SẴN\]/gi, '**Có sẵn trong kho**')
        .replace(/(?:⚠️\s*)?\[CHƯA CÓ\]/gi, '**Kho hiện chưa có**')
        .replace(/^\s*#{1,6}\s+(.+)$/gm, (_m, title: string) => `**${title.replace(/\*\*/g, '').trim()}**`);
    }

    return cleaned.replace(/\n{3,}/g, '\n\n').trim();
  }

  // ── 5. SEED INITIAL KNOWLEDGE DOCUMENTS ────────────────────────────────────
  private async seedDefaultKnowledge() {
    const initialDocs: CreateDocumentDto[] = [
      {
        title: 'Quy Chuẩn Chất Lượng Nước Nuôi Tôm Thẻ Chân Trắng',
        category: 'WATER_QUALITY',
        content: `Quy chuẩn kỹ thuật quốc gia về môi trường nước ao nuôi tôm thẻ chân trắng (Litopenaeus vannamei):
1. Độ pH: Dao động tối ưu từ 7.5 đến 8.3. Chênh lệch pH giữa sáng (6h) và chiều (14h) không được vượt quá 0.5 đơn vị. Nếu pH dưới 7.5, tôm khó lột xác, mềm vỏ; cần tạt vôi nông nghiệp CaCO3 hoặc vôi tôi Ca(OH)2 liều lượng 10-15 kg/1.000 m3. Nếu pH trên 8.5, khí độc NH3 trở nên cực kỳ độc; cần tạt mật đường hoặc mật rỉ kết hợp vi sinh để kìm hãm sự phát triển của tảo.
2. Hàm lượng Oxy hòa tan (DO): Phải duy trì tối thiểu >= 5.0 mg/L ở mọi tầng nước, đặc biệt là tầng đáy ao. Khi oxy hòa tan xuống dưới 4.0 mg/L, tôm giảm ăn rõ rệt; dưới 3.0 mg/L, tôm nổi đầu tấp mé và nguy cơ chết hàng loạt. Cần bố trí hệ thống quạt nước và sục khí đáy hoạt động liên tục từ 22h đêm đến 6h sáng.
3. Độ kiềm (Alkalinity): Mức an toàn là 120 - 160 mg/L tính theo CaCO3. Độ kiềm giữ ổn định pH. Khi độ kiềm thấp (< 100 mg/L), sử dụng Sodium Bicarbonate (NaHCO3 - soda lạnh) vào ban đêm liều 15-20 kg/1.000 m3.
4. Khí độc: Hàm lượng NH3/NH4+ tự do phải < 0.1 mg/L, Nitrit (NO2-) < 0.2 mg/L, Hydro sulfide (H2S) < 0.03 mg/L. Khi phát hiện khí độc vượt ngưỡng, lập tức giảm 30-50% lượng thức ăn, tăng cường quạt sục khí và tạt vi sinh Yucca hấp thụ khí độc.`,
      },
      {
        title: 'Quản Lý Thức Ăn Và Kéo Giảm Hệ Số Chuyển Đổi FCR',
        category: 'FEEDING',
        content: `Hướng dẫn kỹ thuật quản lý thức ăn và tối ưu hóa hệ số FCR trong nuôi tôm công nghệ cao:
1. Công thức tính FCR: Hệ số FCR = Tổng khối lượng thức ăn đã cho tôm ăn (kg) chia cho Tổng sản lượng tôm thu hoạch (kg). Chỉ số FCR lý tưởng cho tôm thẻ là từ 1.05 đến 1.25.
2. Quy tắc canh nhá (vó ăn):
- Sau khi thả tôm 20 ngày tuổi, bắt đầu đặt nhá để theo dõi sức ăn.
- Mỗi nhá đặt khoảng 0.8 - 1% lượng thức ăn của cữ ăn đó.
- Kiểm tra nhá sau 1.5 - 2 giờ: Nếu nhá hết sạch thức ăn và đường ruột tôm đầy đặn, tăng 5% lượng thức ăn ở cữ tiếp theo. Nếu nhá còn thừa thức ăn từ 5-10%, giữ nguyên cữ sau. Nếu còn thừa > 10%, giảm ngay 20-30% thức ăn hoặc cắt cữ tiếp theo để tránh làm ô nhiễm đáy ao.
3. Chia cữ ăn khoa học: Nên chia làm 4 - 5 cữ ăn mỗi ngày (6h00, 10h00, 14h00, 18h00, 21h00). Cữ ăn sáng và chiều tối nên cho lượng thức ăn nhiều hơn cữ trưa khi nhiệt độ nước quá cao.
4. Bổ sung dưỡng chất: Trộn men vi sinh đường ruột (Bacillus subtilis, Lactobacillus), Beta-glucan tăng miễn dịch và Acid hữu cơ để bảo vệ gan tụy và cải thiện khả năng tiêu hóa, giúp tôm hấp thụ triệt để thức ăn.`,
      },
      {
        title: 'Phòng Ngừa Và Điều Trị Bệnh Đục Cơ Và Phân Trắng',
        category: 'SHRIMP_DISEASE',
        content: `Phác đồ phòng trị các bệnh phổ biến trên tôm nuôi nước lợ:
1. Bệnh Đục Cơ và Cong Thân (Muscle Necrosis):
- Nguyên nhân: Do tôm bị sốc nhiệt khi kiểm tra nhá vào lúc trời nắng gắt, hoặc do thiếu hụt các khoáng chất vi lượng thiết yếu như Canxi, Magie, Kali (tỷ lệ Ca:Mg:K mất cân bằng).
- Biểu hiện: Cơ thịt phần đuôi hoặc toàn thân tôm bị mờ đục như nước gạo, cơ co quắp không duỗi thẳng được, tôm lột xác dính vỏ và rớt đáy.
- Phác đồ điều trị: Tuyệt đối không kéo nhá hoặc tác động mạnh vào ao lúc trời nắng gắt từ 11h - 14h. Tạt khoáng tạt chuyên dụng vào ban đêm (liều lượng 5 - 10 kg/1.000 m3) kết hợp bổ sung Kali (KCl) và Magie (MgCl2) liên tục trong 3 ngày.
2. Bệnh Phân Trắng (White Feces Disease):
- Nguyên nhân: Do nhiễm khuẩn Vibrio parahaemolyticus hoặc vi bào tử trùng Enterocytozoon hepatopenaei (EHP) kết hợp với thức ăn bị ẩm mốc độc tố mycotoxin.
- Biểu hiện: Xuất hiện các sợi phân màu trắng nổi trên mặt nước theo hướng gió, tôm bị ốp thân, ruột đứt khúc hoặc rỗng ruột, gan tụy teo nhợt nhạt.
- Phác đồ điều trị: Ngừng cho ăn hoàn toàn 1 ngày. Xi-phông sạch đáy ao và diệt khuẩn nước nguồn bằng Iodine hoặc BKC lúc 18h tối. Sau đó cho ăn lại với 50% khẩu phần, trộn tinh dầu tỏi lên men, thảo dược bảo vệ gan và men tiêu hóa sống liều cao liên tục 5 - 7 ngày.`,
      },
    ];

    for (const docDto of initialDocs) {
      await this.createDocument(docDto, 'SYSTEM_SEED');
    }
    this.logger.log(
      'Seed completed: 3 knowledge documents with OpenAI vector chunks successfully created.',
    );
  }

  /**
   * Thực thi hành động do AI tạo (Tạo Farm, Pond, Crop) sau khi người dùng bấm xác nhận
   */

  /**
   * Upload tệp (Excel, PDF, Word) và yêu cầu AI phân tích dữ liệu nhập kho tự động
   */
  async handleFileUploadAndAction(
    file: UploadedFileDto,
    question: string,
    currentUser: AuthUser,
    history?: any,
  ) {
    if (currentUser.role !== 'FARM_MANAGER' && currentUser.role !== 'ADMIN') {
      throw new ForbiddenException(
        'Chỉ Quản lý Trang trại (Farm Manager) hoặc Quản trị viên mới có quyền tải tệp lên để xử lý tự động.',
      );
    }
    if (!file) {
      throw new BadRequestException('Vui lòng chọn tệp để tải lên.');
    }

    let safeFileName = file.originalname;
    try {
      const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8');
      if (decoded && !decoded.includes('\ufffd')) safeFileName = decoded;
    } catch { }

    const parsed = await this.fileParserService.parseBuffer(
      file.buffer,
      safeFileName,
      file.mimetype,
    );

    const q =
      (question || '').trim() ||
      `Hãy phân tích tệp danh sách vật tư ${safeFileName} và chuẩn bị nhập kho`;

    const agentActionResult = await this.agentActionService.handleAgentConversation(
      q,
      currentUser,
      history,
      undefined,
      {
        fileName: safeFileName,
        fileType: parsed.fileType,
        extractedText: parsed.extractedText,
      },
    );

    if (agentActionResult) {
      return {
        answer: agentActionResult.answer || '',
        sources: [],
        hasLocalKnowledge: false,
        sourceType: 'OPENAI_KNOWLEDGE',
        actionDraft: this.agentActionService.stampDraft(agentActionResult.actionDraft),
        poweredBy: 'SSFM Smart Action Agent (OpenAI)',
      };
    }

    return {
      answer: `Tôi đã nhận tệp **${file.originalname}** (${parsed.fileType.toUpperCase()}) nhưng chưa nhận diện được yêu cầu thao tác cụ thể. Bạn vui lòng hướng dẫn rõ hơn (ví dụ: *"Nhập danh sách này vào kho trang trại..."*) nhé!`,
      sources: [],
      hasLocalKnowledge: false,
    };
  }

  /**
   * Xuất báo cáo tồn kho của trang trại ra file Excel (.xlsx)
   */
  async exportInventoryExcel(farmId: string, currentUser: AuthUser) {
    if (currentUser.role !== 'FARM_MANAGER' && currentUser.role !== 'ADMIN') {
      throw new ForbiddenException(
        'Chỉ Quản lý Trang trại (Farm Manager) hoặc Quản trị viên mới có quyền xuất dữ liệu kho.',
      );
    }

    await this.farmAccess.assertCanAccessFarm(currentUser, farmId);

    const farm = await this.prisma.farm.findUnique({
      where: { id: farmId },
      select: { id: true, name: true },
    });
    if (!farm) {
      throw new NotFoundException('Không tìm thấy thông tin trang trại.');
    }

    const inventoryItems = await this.prisma.inventory.findMany({
      where: { farmId, deletedAt: null },
      orderBy: [{ category: 'asc' }, { itemName: 'asc' }],
    });

    const categoryLabels: Record<string, string> = {
      FEED: 'Thức ăn',
      MEDICINE: 'Thuốc / Men vi sinh',
      CHEMICAL: 'Hóa chất xử lý',
    };

    const rows = inventoryItems.map((item, idx) => ({
      STT: idx + 1,
      'Tên Vật Tư': item.itemName,
      'Phân Loại': categoryLabels[item.category] || item.category,
      'Số Lượng Tồn': Number(item.quantity),
      'Đơn Vị Tính': item.unit,
      'Ngưỡng Tối Thiểu': Number(item.minThreshold || 0),
      'Đơn Giá (VNĐ)': Number(item.pricePerPackage || 0),
      'Mô Tả / Công Dụng': item.description || '',
      'Ngày Cập Nhật': item.updatedAt
        ? new Date(item.updatedAt).toLocaleDateString('vi-VN')
        : '',
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet['!cols'] = [
      { wch: 6 },
      { wch: 30 },
      { wch: 22 },
      { wch: 15 },
      { wch: 12 },
      { wch: 18 },
      { wch: 16 },
      { wch: 35 },
      { wch: 15 },
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Ton_Kho');

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    const safeFarmName = farm.name.replace(/[^a-zA-Z0-9_À-ɏẠ-ỹ]/g, '_');
    const filename = `Bao_Cao_Ton_Kho_${safeFarmName}_${new Date().toISOString().slice(0, 10)}.xlsx`;

    return {
      buffer,
      filename,
      farmName: farm.name,
      totalItems: inventoryItems.length,
    };
  }

  async executeAction(dto: ExecuteActionDto, currentUser: AuthUser) {
    return this.agentActionService.executeAgentAction(dto, currentUser);
  }

}
