import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ChevronDown, CircleHelp, MapPin, Rocket } from 'lucide-react';
import { GUIDE_TAB, UPDATES_TAB, type SupportTab } from './supportNavigation';
import { guideArticles, guideSections, guideStart, splitGuideId, type GuideRole, type GuideSection } from './supportGuides';

interface SupportContentProps {
  activeTab: SupportTab;
  role?: GuideRole;
  onSelect?: (tab: SupportTab) => void;
  onNavigate?: (destination: string) => void;
}

function SplitExample() {
  return (
    <figure className="rounded-xl border border-blue-100 bg-blue-50/60 p-3 sm:p-4">
      <figcaption className="mb-2 font-semibold text-slate-800">Ví dụ khi nghiệm thu 900.000 con</figcaption>
      <table aria-label="Ví dụ phân bổ tôm theo diện tích" className="w-full text-left tabular-nums">
        <thead className="text-slate-600">
          <tr>
            <th scope="col" className="py-1">Ao nhận</th>
            <th scope="col" className="py-1 text-right">Diện tích</th>
            <th scope="col" className="py-1 text-right">Số tôm</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-blue-100">
          <tr><th scope="row" className="py-1 font-medium">Ao A</th><td className="py-1 text-right">1.000 m²</td><td className="py-1 text-right">150.000 con</td></tr>
          <tr><th scope="row" className="py-1 font-medium">Ao B</th><td className="py-1 text-right">2.000 m²</td><td className="py-1 text-right">300.000 con</td></tr>
          <tr><th scope="row" className="py-1 font-medium">Ao C</th><td className="py-1 text-right">3.000 m²</td><td className="py-1 text-right">450.000 con</td></tr>
        </tbody>
      </table>
      <p className="mt-2 text-slate-600">Tổng diện tích 6.000 m². Mật độ dự kiến ở cả ba ao là 150 con/m².</p>
    </figure>
  );
}

export default function SupportContent({ activeTab, role, onSelect, onNavigate }: SupportContentProps) {
  const initialSection = role ?? 'overview';
  const [section, setSection] = useState<GuideSection>(initialSection);
  const [openArticle, setOpenArticle] = useState<string | null>(guideArticles[initialSection][0].id);
  const titleId = useId();
  const top = useRef<HTMLElement>(null);
  const jumpToArticle = useRef(false);
  const isUpdates = activeTab === UPDATES_TAB;
  const SectionIcon = isUpdates ? Rocket : BookOpen;
  const selectedSection = guideSections.find(({ id }) => id === section) ?? guideSections[0];

  useEffect(() => {
    const container = role ? top.current?.parentElement : window;
    container?.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab, role]);

  useEffect(() => {
    if (!jumpToArticle.current || !openArticle || activeTab !== GUIDE_TAB) return;
    jumpToArticle.current = false;
    const article = document.getElementById(`${titleId}-${openArticle}-button`);
    article?.focus({ preventScroll: true });
    article?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [activeTab, openArticle, section, titleId]);

  function selectSection(next: GuideSection) {
    setSection(next);
    setOpenArticle(guideArticles[next][0].id);
  }

  function openSplitGuide() {
    jumpToArticle.current = true;
    setSection('FARM_MANAGER');
    setOpenArticle(splitGuideId);
    onSelect?.(GUIDE_TAB);
  }

  return (
    <section ref={top} aria-labelledby={titleId} className="relative mx-auto w-full max-w-5xl scroll-mt-4 space-y-5 pb-8">
      <header className="flex items-start gap-3 rounded-2xl bg-gradient-to-br from-blue-950 to-blue-800 p-4 text-white sm:gap-4 sm:p-6">
        <span className="rounded-xl bg-white/15 p-2.5"><SectionIcon aria-hidden="true" className="h-5 w-5 sm:h-6 sm:w-6" /></span>
        <div className="min-w-0">
          <h2 id={titleId} className="text-xl font-bold sm:text-2xl">{activeTab}</h2>
          <p className="mt-1 text-sm text-blue-100">
            {isUpdates ? 'Xem các tính năng mới và cách sử dụng.' : 'Xem quy trình chung hoặc chọn công việc theo vai trò của bạn.'}
          </p>
        </div>
      </header>

      {isUpdates ? (
        <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          <div>
            <p className="text-sm font-medium text-blue-700">Quản lý trang trại · Tách ao</p>
            <h3 className="mt-1 text-lg font-bold text-slate-900">Tự động phân bổ tôm theo diện tích ao</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Nhập tổng tôm sau ương và chọn ao nhận để xem số tôm và mật độ dự kiến. Bảng tự tính lại khi đổi số tôm hoặc thay đổi ao đã chọn.
              Người quản lý có thể chỉnh số tôm thủ công trước khi xác nhận.
            </p>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
            <li>Số tôm được làm tròn theo con và tổng phân bổ khớp với số nghiệm thu.</li>
            <li>Phương án không hợp lệ được báo ngay trên màn hình, gồm thiếu sức chứa hoặc vượt giới hạn của ao.</li>
          </ul>
          <button type="button" onClick={openSplitGuide} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800">
            Xem hướng dẫn tách ao <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </button>
        </article>
      ) : (
        <>
          <div role="group" aria-label="Chọn vai trò để xem hướng dẫn" className="flex flex-wrap gap-2">
            {guideSections.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={section === item.id}
                onClick={() => selectSection(item.id)}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  section === item.id ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:text-blue-800'
                }`}
              >
                {item.title}
              </button>
            ))}
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900">{selectedSection.title}</h3>
            <p className="mt-1 text-sm text-slate-600">{selectedSection.description}</p>
          </div>

          <nav aria-label="Lộ trình cho người mới" className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 sm:p-4">
            <h4 className="font-semibold text-blue-950">Thứ tự bắt đầu</h4>
            <ol className="mt-2 grid gap-2 sm:grid-cols-2">
              {guideStart[section].map(({ label, articleId }, index) => (
                <li key={articleId}>
                  <button
                    type="button"
                    onClick={() => {
                      if (articleId === openArticle) {
                        const button = document.getElementById(`${titleId}-${articleId}-button`);
                        button?.focus({ preventScroll: true });
                        button?.scrollIntoView({ block: 'start' });
                      } else {
                        jumpToArticle.current = true;
                        setOpenArticle(articleId);
                      }
                    }}
                    className="flex w-full items-center gap-2 rounded-lg bg-white px-3 py-2 text-left text-sm font-semibold text-blue-900 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  >
                    <span>{index + 1}.</span>
                    <span className="flex-1">{label}</span>
                    <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                  </button>
                </li>
              ))}
            </ol>
          </nav>

          <div className="space-y-3">
            {guideArticles[section].map((article) => {
              const expanded = article.id === openArticle;
              const detailsId = `${titleId}-${article.id}`;
              const destination = article.destination;
              return (
                <article key={article.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <h4>
                    <button
                      id={`${detailsId}-button`}
                      type="button"
                      onClick={() => setOpenArticle(expanded ? null : article.id)}
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                      className="flex w-full scroll-mt-4 items-start justify-between gap-3 px-4 py-3.5 text-left font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:px-5"
                    >
                      {article.title}
                      <ChevronDown aria-hidden="true" className={`mt-1 h-4 w-4 shrink-0 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                  </h4>
                  <div id={detailsId} hidden={!expanded} className="border-t border-slate-100 px-4 py-4 text-sm leading-relaxed text-slate-700 sm:px-5">
                    <p>{article.purpose}</p>
                    {article.screen && (
                      <p className="mt-3 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-blue-950">
                        <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                        <span><strong className="block">Mở ở đâu</strong>{article.screen}</span>
                      </p>
                    )}
                    <h5 className="mt-4 font-semibold text-slate-900">Trước khi bắt đầu</h5>
                    <p className="mt-1">{article.preparation}</p>
                    <h5 className="mt-4 font-semibold text-slate-900">Thao tác từng bước</h5>
                    <ol className="mb-4 mt-2 list-decimal space-y-2 pl-5 marker:font-semibold marker:text-blue-700">
                      {article.steps.map((step) => <li key={step} className="pl-1">{step}</li>)}
                    </ol>
                    {article.id === splitGuideId && <SplitExample />}
                    {article.example && <p className="rounded-xl bg-blue-50/60 px-3 py-2.5 text-blue-950">{article.example}</p>}
                    <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
                      <h5 className="font-semibold text-slate-900">Kiểm tra kết quả</h5>
                      <p className="mt-0.5">{article.result}</p>
                    </div>
                    {article.problem && (
                      <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-amber-950">
                        <CircleHelp aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <h5 className="font-semibold">Khi gặp vướng mắc</h5>
                          <p className="mt-0.5">{article.problem}</p>
                        </div>
                      </div>
                    )}
                    {section === role && destination && onNavigate && (
                      <button type="button" onClick={() => onNavigate(destination)} className="mt-3 inline-flex items-center gap-2 font-semibold text-blue-700 hover:text-blue-900 hover:underline">
                        Mở {destination} <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
