import { useEffect, useId, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ChevronDown, CircleHelp, LifeBuoy, MapPin, Rocket } from 'lucide-react';
import { Link } from 'react-router-dom';
import SupportRequestForm from './SupportRequestForm';
import SupportNewsList from './SupportNewsList';
import { GUIDE_TAB, UPDATES_TAB, type SupportTab } from './supportNavigation';
import { farmingModels, guideArticleId, guideSections, guideStart, splitGuideId, type GuideArticle, type GuideRole, type GuideSection } from './supportGuides';
import { listGuideArticles } from '../services/user-guide.service';

interface SupportContentProps {
  activeTab: SupportTab;
  role?: GuideRole;
  canRequestSupport?: boolean;
  initialArticleId?: string | null;
  onSelect?: (tab: SupportTab) => void;
  onNavigate?: (destination: string) => void;
}

function GuidePath({ screen, label }: { screen: string; label: string }) {
  return (
    <p className="mt-3 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-blue-950">
      <MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <span><strong className="block">{label}</strong>{screen}</span>
    </p>
  );
}

export default function SupportContent({ activeTab, role, canRequestSupport = Boolean(role), initialArticleId, onSelect, onNavigate }: SupportContentProps) {
  const initialSection = role ?? 'OVERVIEW';
  const [section, setSection] = useState<GuideSection>(initialSection);
  const [chosenArticle, setChosenArticle] = useState<string | null>();
  const [guideData, setGuideData] = useState<GuideArticle[]>();
  const [guideError, setGuideError] = useState(false);
  const [reloadGuide, setReloadGuide] = useState(0);
  const [requestFormOpen, setRequestFormOpen] = useState(false);
  const titleId = useId();
  const formId = `${titleId}-request-form`;
  const top = useRef<HTMLElement>(null);
  const jumpToArticle = useRef(false);
  const initialArticleOpened = useRef(false);
  const isUpdates = activeTab === UPDATES_TAB;
  const farmingModel = farmingModels.find(({ id }) => id === section);
  const currentTab = farmingModel ? 'farming' : section;
  const SectionIcon = isUpdates ? Rocket : BookOpen;
  const selectedSection = guideSections.find(({ id }) => id === currentTab) ?? guideSections[0];
  const articles = guideData?.filter((article) => article.section === section) ?? [];
  const openArticle = chosenArticle === undefined ? articles[0]?.id : chosenArticle;
  const shortcuts = guideStart[section]
    .map(({ articleId, label }) => ({ articleId: guideArticleId(section, articleId), label }))
    .filter(({ articleId }) => articles.some(({ id }) => id === articleId));
  const hasSplitGuide = guideData?.some(({ id, section }) => id === splitGuideId && section === 'FARM_MANAGER');

  useEffect(() => {
    const controller = new AbortController();
    void listGuideArticles(false, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setGuideData(data);
      setGuideError(false);
      if (initialArticleId && !initialArticleOpened.current) {
        const article = data.find(({ id }) => id === initialArticleId);
        initialArticleOpened.current = true;
        if (article) {
          jumpToArticle.current = true;
          setSection(article.section);
          setChosenArticle(article.id);
        }
      }
    }).catch(() => {
      if (!controller.signal.aborted) setGuideError(true);
    });
    return () => controller.abort();
  }, [reloadGuide, activeTab, initialArticleId]);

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
    setChosenArticle(undefined);
  }

  function openGuide({ id, section: nextSection }: Pick<GuideArticle, 'id' | 'section'>) {
    jumpToArticle.current = true;
    setSection(nextSection);
    setChosenArticle(id);
    onSelect?.(GUIDE_TAB);
  }

  return (
    <section ref={top} aria-labelledby={titleId} className="relative mx-auto w-full max-w-5xl scroll-mt-4 space-y-5 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl bg-gradient-to-br from-blue-950 to-blue-800 p-4 text-white sm:p-6">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <span className="rounded-xl bg-white/15 p-2.5"><SectionIcon aria-hidden="true" className="h-5 w-5 sm:h-6 sm:w-6" /></span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-xl font-bold sm:text-2xl">{activeTab}</h2>
            <p className="mt-1 text-sm text-blue-100">
              {isUpdates ? 'Xem các cập nhật và hướng dẫn mới của SSFM.' : 'Tra cứu kỹ thuật theo mô hình nuôi hoặc học cách thao tác trên SSFM theo vai trò.'}
            </p>
          </div>
        </div>
        {!isUpdates && (canRequestSupport ? (
          <button type="button" aria-expanded={requestFormOpen} aria-controls={requestFormOpen ? formId : undefined}
            onClick={() => setRequestFormOpen((open) => !open)}
            className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-100">
            <LifeBuoy aria-hidden="true" className="h-4 w-4" />
            {requestFormOpen ? 'Đóng biểu mẫu' : 'Tạo yêu cầu hỗ trợ'}
          </button>
        ) : (
          <Link to="/login" className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-100">
            <LifeBuoy aria-hidden="true" className="h-4 w-4" />
            Đăng nhập để tạo yêu cầu hỗ trợ
          </Link>
        ))}
      </header>

      {!isUpdates && canRequestSupport && requestFormOpen && <SupportRequestForm id={formId} />}

      {isUpdates ? (
        <>
          <SupportNewsList onOpenGuide={onSelect ? openGuide : undefined} />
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
            {onSelect && hasSplitGuide && (
              <button type="button" onClick={() => openGuide({ id: splitGuideId, section: 'FARM_MANAGER' })} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800">
                Xem hướng dẫn tách ao <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </article>
        </>
      ) : (
        <>
          <div role="group" aria-label="Chọn mục hướng dẫn" className="flex flex-wrap gap-2">
            {guideSections.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={currentTab === item.id}
                onClick={() => {
                  if (currentTab === item.id) return;
                  selectSection(item.id === 'farming' ? farmingModels[0].id : item.id);
                }}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  currentTab === item.id ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:text-blue-800'
                }`}
              >
                {item.title}
              </button>
            ))}
          </div>

          <div>
            <h3 className="text-lg font-bold text-slate-900">{selectedSection.title}</h3>
            <p className="mt-1 text-sm text-slate-600">{selectedSection.description}</p>
            {farmingModel && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                <h4 className="text-sm font-semibold text-slate-800">Chọn mô hình nuôi</h4>
                <div role="group" aria-label="Mô hình nuôi tôm" className="mt-2 flex flex-wrap gap-2">
                  {farmingModels.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      aria-pressed={model.id === farmingModel.id}
                      onClick={() => { if (model.id !== farmingModel.id) selectSection(model.id); }}
                      className={`rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                        model.id === farmingModel.id
                          ? 'border-blue-200 bg-blue-50 text-blue-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-blue-800'
                      }`}
                    >
                      {model.title}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-sm font-medium text-slate-800">{farmingModel.description}</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Dùng thông số của từng tài liệu theo điều kiện được mô tả và chốt mật độ, lịch đo, tiêu chí sang ao với cán bộ kỹ thuật của trại.
                </p>
              </div>
            )}
          </div>

          {shortcuts.length > 0 && (
          <nav aria-label={farmingModel ? 'Các bước nuôi tôm' : 'Lộ trình cho người mới'} className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 sm:p-4">
            <h4 className="font-semibold text-blue-950">{farmingModel ? 'Quy trình theo giai đoạn' : 'Thứ tự bắt đầu'}</h4>
            <ol className="mt-2 grid gap-2 sm:grid-cols-2">
              {shortcuts.map(({ label, articleId }, index) => (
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
                        setChosenArticle(articleId);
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
          )}

          {guideError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              Không thể tải bài hướng dẫn.{' '}
              <button type="button" className="font-semibold underline" onClick={() => {
                setGuideError(false);
                setReloadGuide((version) => version + 1);
              }}>Thử lại</button>
            </div>
          ) : !guideData ? (
            <p role="status" className="text-sm text-slate-600">Đang tải bài hướng dẫn…</p>
          ) : articles.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Mục này chưa có bài hướng dẫn.</p>
          ) : null}

          <div className="space-y-3">
            {articles.map((article) => {
              const expanded = article.id === openArticle;
              const detailsId = `${titleId}-${article.id}`;
              const destination = article.destination;
              return (
                <article key={article.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                  <h4>
                    <button
                      id={`${detailsId}-button`}
                      type="button"
                      onClick={() => setChosenArticle(expanded ? null : article.id)}
                      aria-expanded={expanded}
                      aria-controls={detailsId}
                      className="flex w-full scroll-mt-4 items-start justify-between gap-3 px-4 py-3.5 text-left font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:px-5"
                    >
                      {article.title}
                      <ChevronDown aria-hidden="true" className={`mt-1 h-4 w-4 shrink-0 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                  </h4>
                  <div id={detailsId} hidden={!expanded} className="border-t border-slate-100 px-4 py-4 text-sm leading-relaxed text-slate-700 sm:px-5">
                    <p className="whitespace-pre-line">{article.purpose}</p>
                    {!farmingModel && article.screen && (
                      <GuidePath screen={article.screen} label="Mở ở đâu" />
                    )}
                    <h5 className="mt-4 font-semibold text-slate-900">Trước khi bắt đầu</h5>
                    <p className="mt-1 whitespace-pre-line">{article.preparation}</p>
                    <h5 className="mt-4 font-semibold text-slate-900">Thao tác từng bước</h5>
                    <ol className="mb-4 mt-2 list-decimal space-y-2 pl-5 marker:font-semibold marker:text-blue-700">
                      {article.steps.map((step, index) => <li key={index} className="pl-1">{step}</li>)}
                    </ol>
                    {article.example && <p className="whitespace-pre-line rounded-xl bg-blue-50/60 px-3 py-2.5 text-blue-950">{article.example}</p>}
                    {farmingModel && article.screen && <GuidePath screen={article.screen} label="Ghi trên SSFM" />}
                    <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5">
                      <h5 className="font-semibold text-slate-900">Kiểm tra kết quả</h5>
                      <p className="mt-0.5 whitespace-pre-line">{article.result}</p>
                    </div>
                    {article.problem && (
                      <div className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-amber-950">
                        <CircleHelp aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                        <div>
                          <h5 className="font-semibold">Khi gặp vướng mắc</h5>
                          <p className="mt-0.5 whitespace-pre-line">{article.problem}</p>
                        </div>
                      </div>
                    )}
                    {article.sources.length > 0 && (
                      <ul aria-label="Nguồn kỹ thuật" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        {article.sources.map(({ label, url }) => (
                          <li key={`${label}-${url}`}>
                            <a href={url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline underline-offset-2 hover:text-blue-900">
                              {label}
                            </a>
                          </li>
                        ))}
                      </ul>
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
