import type { GuideSection } from '../components/supportGuides';
import { apiFetch } from '../utils/api';

export interface SupportNewsPost {
  id: string;
  title: string;
  content: string;
  publishedAt: string;
  guide: { id: string; section: GuideSection } | null;
}

interface SupportNewsDraft {
  title: string;
  content: string;
  guideArticleId: string | null;
}

function ticketPath(ticketId: string) {
  return `/api/admin/support-tickets/${encodeURIComponent(ticketId)}`;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiFetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = Array.isArray(body?.message) ? body.message.join('. ') : body?.message;
    throw new Error(response.status < 500 && message ? message : 'Không thể xử lý nội dung hỗ trợ. Vui lòng thử lại.');
  }
  return response.json();
}

export async function listSupportNews(signal: AbortSignal) {
  return request<SupportNewsPost[]>('/api/support-news', { signal });
}

export async function getTicketNews(ticketId: string, signal: AbortSignal) {
  return request<{ news: SupportNewsDraft | null }>(`${ticketPath(ticketId)}/news`, { signal });
}

export async function publishTicketNews(ticketId: string, draft: SupportNewsDraft) {
  return request<SupportNewsDraft>(`${ticketPath(ticketId)}/news`, {
    method: 'PUT',
    body: JSON.stringify(draft),
  });
}

export async function supplementGuideFromReply(ticketId: string, articleId: string, guideUpdatedAt: string, content: string) {
  return request<{ id: string }>(`${ticketPath(ticketId)}/guide-supplement`, {
    method: 'POST',
    body: JSON.stringify({ articleId, guideUpdatedAt, content }),
  });
}
