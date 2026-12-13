import type { GuideArticle } from '../components/supportGuides';
import { apiFetch } from '../utils/api';

async function ensureSuccess(response: Response) {
  if (response.ok) return;
  const body = await response.json().catch(() => null);
  const message = body?.message;
  const details = Array.isArray(message) ? message.join('. ') : message;
  throw new Error(response.status < 500 && details ? details : 'Không thể xử lý bài hướng dẫn. Vui lòng thử lại.');
}

export async function listGuideArticles(admin: boolean, signal?: AbortSignal): Promise<GuideArticle[]> {
  const response = await apiFetch(admin ? '/api/admin/user-guides' : '/api/user-guides', { signal });
  await ensureSuccess(response);
  return response.json();
}

export async function saveGuideArticle(
  article: Omit<GuideArticle, 'id' | 'updatedAt'>,
  existing?: Pick<GuideArticle, 'id' | 'updatedAt'>,
): Promise<GuideArticle> {
  const id = existing?.id;
  const response = await apiFetch(id ? `/api/admin/user-guides/${encodeURIComponent(id)}` : '/api/admin/user-guides', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify({ ...article, ...(existing && { expectedUpdatedAt: existing.updatedAt }) }),
  });
  await ensureSuccess(response);
  return response.json();
}

export async function deleteGuideArticle(id: string) {
  const response = await apiFetch(`/api/admin/user-guides/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await ensureSuccess(response);
}
