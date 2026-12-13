import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { listSupportNews, type SupportNewsPost } from '../services/support-publication.service';

const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' });
const linkClass = 'inline-flex items-center gap-2 text-sm font-semibold text-blue-800 hover:underline';

export default function SupportNewsList({ onOpenGuide }: {
  onOpenGuide?: (guide: NonNullable<SupportNewsPost['guide']>) => void;
}) {
  const [posts, setPosts] = useState<SupportNewsPost[]>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void listSupportNews(controller.signal).then((news) => {
      if (!controller.signal.aborted) setPosts(news);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [reload]);

  if (error) return (
    <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
      Không thể tải tin mới.{' '}
      <button type="button" className="font-semibold underline" onClick={() => {
        setError(false);
        setReload((count) => count + 1);
      }}>Thử lại</button>
    </p>
  );
  if (!posts) return <p role="status" className="text-sm text-slate-600">Đang tải tin mới…</p>;

  return posts.map(({ id, title, content, publishedAt, guide }) => (
    <article key={id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <div>
        <time dateTime={publishedAt} className="text-xs font-medium text-slate-500">
          {dateFormat.format(new Date(publishedAt))}
        </time>
        <h3 className="mt-1 break-words text-lg font-bold text-slate-900">{title}</h3>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{content}</p>
      {guide && (
        onOpenGuide ? (
          <button type="button" className={linkClass} onClick={() => onOpenGuide(guide)}>
            Xem bài hướng dẫn <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        ) : (
          <Link to={`/huong-dan?bai=${encodeURIComponent(guide.id)}`} className={linkClass}>
            Xem bài hướng dẫn <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        )
      )}
    </article>
  ));
}
