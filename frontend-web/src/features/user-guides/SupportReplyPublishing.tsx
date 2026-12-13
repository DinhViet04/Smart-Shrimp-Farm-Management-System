import { useEffect, useRef, useState, type FormEvent } from 'react';
import { guideSectionLabels, type GuideArticle } from '../../components/supportGuides';
import { getTicketNews, publishTicketNews, supplementGuideFromReply } from '../../services/support-publication.service';
import { listGuideArticles } from '../../services/user-guide.service';
import { getErrorMessage } from '../../utils/errors';

const secondaryButton = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primaryButton = 'rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-50';
const inputClass = 'mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-purple-600';
type PublicationMode = 'guide' | 'news';

function PublicationEditor({ ticketId, reply, mode, onCancel, onSaved }: {
  ticketId: string;
  reply: string;
  mode: PublicationMode;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const isNews = mode === 'news';
  const [articles, setArticles] = useState<GuideArticle[]>();
  const [articleId, setArticleId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState(reply);
  const [previouslyPosted, setPreviouslyPosted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const initialized = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([
      listGuideArticles(true, signal),
      isNews && !initialized.current ? getTicketNews(ticketId, signal) : null,
    ]).then(([guides, result]) => {
      if (signal.aborted) return;
      setArticles(isNews ? guides.filter(({ published }) => published) : guides);
      const post = result?.news;
      if (post) {
        setPreviouslyPosted(true);
        setTitle(post.title);
        setContent(post.content);
        setArticleId(guides.some(({ id, published }) => published && id === post.guideArticleId)
          ? post.guideArticleId ?? '' : '');
      }
      initialized.current = true;
    }).catch((reason) => {
      if (!signal.aborted) setError(getErrorMessage(reason, 'Không thể tải dữ liệu xuất bản.'));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [isNews, ticketId, reload]);

  const guide = articles?.find(({ id }) => id === articleId);
  const contentLimit = isNews ? 5000 : 3000;
  const remaining = contentLimit - (guide?.problem && !isNews ? guide.problem.trim().length + 2 : 0);
  const canSave = Boolean(articles && !loading && content.trim() && content.trim().length <= remaining &&
    (isNews ? title.trim() && (!articleId || guide) : guide));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    setError('');
    try {
      if (isNews) {
        await publishTicketNews(ticketId, { title: title.trim(), content: content.trim(), guideArticleId: guide?.id ?? null });
        onSaved(previouslyPosted ? 'Đã cập nhật tin trong Có gì mới.' : 'Đã đăng tin vào Có gì mới.');
      } else if (guide) {
        await supplementGuideFromReply(ticketId, guide.id, guide.updatedAt, content.trim());
        onSaved(guide.published ? 'Đã bổ sung vào bài hướng dẫn.' : 'Đã bổ sung vào bài hướng dẫn nháp.');
      }
    } catch (reason) {
      setError(getErrorMessage(reason, 'Không thể lưu nội dung hỗ trợ.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
      <p className="text-sm text-slate-600">Biên tập nội dung để mọi người có thể đọc. Bỏ tên, thông tin liên hệ và dữ liệu riêng của trang trại trước khi đăng.</p>
      {loading && <p role="status" className="text-sm text-slate-600">Đang tải danh sách bài…</p>}
      {articles && (
        <fieldset disabled={saving || loading} className="space-y-3">
          {isNews && (
            <label className="block text-sm font-semibold text-slate-700">
              Tiêu đề tin
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} required className={inputClass} />
            </label>
          )}
          <label className="block text-sm font-semibold text-slate-700">
            {isNews ? 'Bài hướng dẫn liên quan (tùy chọn)' : 'Bài hướng dẫn cần bổ sung'}
            <select value={articleId} onChange={(event) => setArticleId(event.target.value)}
              required={!isNews} className={inputClass}>
              <option value="">{isNews ? 'Không gắn liên kết' : 'Chọn bài hướng dẫn'}</option>
              {articles.map((article) => (
                <option key={article.id} value={article.id}>
                  {guideSectionLabels[article.section]} · {article.title}{!article.published && ' (bản nháp)'}
                </option>
              ))}
            </select>
          </label>
          {!isNews && guide && (
            <p className="text-sm text-slate-600">
              Nội dung sẽ được thêm vào cuối mục <strong>Khi gặp vướng mắc</strong>.
              {!guide.published && ' Bài này đang là bản nháp.'}
            </p>
          )}
          <label className="block text-sm font-semibold text-slate-700">
            {isNews ? 'Nội dung tin' : 'Nội dung bổ sung'}
            <textarea value={content} onChange={(event) => setContent(event.target.value)}
              rows={5} required className={inputClass} />
          </label>
          {content.trim().length > remaining && (
            <p role="alert" className="text-sm text-rose-700">
              {remaining > 0 ? `Hãy rút gọn nội dung còn tối đa ${remaining.toLocaleString('vi-VN')} ký tự.`
                : 'Mục Khi gặp vướng mắc đã hết chỗ. Hãy chỉnh bài trong Quản lý hướng dẫn trước.'}
            </p>
          )}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}{' '}
          <button type="button" className="font-semibold underline" disabled={loading} onClick={() => {
            setLoading(true);
            setError('');
            setReload((count) => count + 1);
          }}>Tải lại danh sách bài</button>
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={secondaryButton} onClick={onCancel} disabled={saving}>Hủy</button>
        <button type="submit" className={primaryButton} disabled={!canSave || saving}>
          {saving ? 'Đang lưu…' : isNews ? (previouslyPosted ? 'Cập nhật tin' : 'Đăng tin') : 'Lưu bổ sung'}
        </button>
      </div>
    </form>
  );
}

export default function SupportReplyPublishing({ ticketId, reply, disabled }: {
  ticketId: string;
  reply: string;
  disabled: boolean;
}) {
  const [mode, setMode] = useState<PublicationMode>();
  const [notice, setNotice] = useState('');

  function open(next: PublicationMode) {
    setNotice('');
    setMode(next);
  }

  return (
    <section aria-label="Chia sẻ nội dung từ phản hồi" className="mt-4">
      {mode ? (
        <PublicationEditor ticketId={ticketId} reply={reply} mode={mode}
          onCancel={() => setMode(undefined)}
          onSaved={(message) => { setMode(undefined); setNotice(message); }} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryButton} disabled={disabled} onClick={() => open('guide')}>Bổ sung vào bài hướng dẫn</button>
          <button type="button" className={secondaryButton} disabled={disabled} onClick={() => open('news')}>Đăng vào Có gì mới</button>
        </div>
      )}
      {notice && <p role="status" className="mt-2 text-sm font-medium text-emerald-700">{notice}</p>}
    </section>
  );
}
