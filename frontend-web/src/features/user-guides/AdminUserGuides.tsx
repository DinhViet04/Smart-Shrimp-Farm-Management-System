import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Search } from 'lucide-react';
import { guideDestinations, guideSectionLabels, type GuideArticle, type GuideSection } from '../../components/supportGuides';
import { deleteGuideArticle, listGuideArticles, saveGuideArticle } from '../../services/user-guide.service';
import { getErrorMessage } from '../../utils/errors';

const sectionOptions = Object.entries(guideSectionLabels);
const fieldClass = 'mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-purple-600';
const secondaryButton = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const primaryButton = 'rounded-lg bg-purple-700 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-800 disabled:opacity-50';

type GuideDraft = Omit<GuideArticle, 'id' | 'steps' | 'updatedAt'> & { steps: string };
const textFields = [
  { name: 'purpose', label: 'Mục đích', required: true },
  { name: 'preparation', label: 'Trước khi bắt đầu', required: true },
  { name: 'result', label: 'Kiểm tra kết quả', required: true },
  { name: 'problem', label: 'Khi gặp vướng mắc', required: false },
  { name: 'example', label: 'Ví dụ', required: false },
] as const;

function GuideEditor({ article, newSection, position, onCancel, onSave }: {
  article: GuideArticle | null;
  newSection: GuideSection;
  position: number;
  onCancel: () => void;
  onSave: () => void;
}) {
  const [draft, setDraft] = useState<GuideDraft>(() => article ? {
    section: article.section,
    title: article.title,
    purpose: article.purpose,
    screen: article.screen,
    preparation: article.preparation,
    steps: article.steps.join('\n'),
    result: article.result,
    problem: article.problem,
    example: article.example,
    destination: article.destination,
    sources: article.sources,
    position: article.position,
    published: article.published,
  } : {
    section: newSection, title: '', purpose: '', screen: null, preparation: '',
    steps: '', result: '', problem: null, example: null, destination: null,
    sources: [], position, published: false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function change<K extends keyof GuideDraft>(key: K, value: GuideDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const steps = draft.steps.split('\n').map((step) => step.trim()).filter(Boolean);
    if (!steps.length || steps.length > 30 || steps.some((step) => step.length > 1500)) {
      setError('Nhập từ 1 đến 30 bước, mỗi bước trên một dòng và tối đa 1.500 ký tự.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await saveGuideArticle({ ...draft, steps }, article ?? undefined);
      onSave();
    } catch (reason) {
      setError(getErrorMessage(reason, 'Không thể lưu bài hướng dẫn.'));
    } finally {
      setSaving(false);
    }
  }

  function sectionChanged(section: GuideSection) {
    setDraft((current) => ({
      ...current,
      section,
      destination: current.destination && guideDestinations[section]?.includes(current.destination)
        ? current.destination : null,
    }));
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 className="text-lg font-bold text-slate-900">{article ? 'Sửa bài hướng dẫn' : 'Tạo bài hướng dẫn'}</h2>
      <fieldset disabled={saving} className="mt-4 space-y-4">
        <label className="block text-sm font-semibold text-slate-700">
          Tiêu đề
          <input className={fieldClass} value={draft.title} onChange={(event) => change('title', event.target.value)} required maxLength={180} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-sm font-semibold text-slate-700 sm:col-span-2">
            Mục hướng dẫn
            <select className={fieldClass} value={draft.section} onChange={(event) => sectionChanged(event.target.value as GuideSection)}>
              {sectionOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Thứ tự hiển thị
            <input className={fieldClass} type="number" min={1} max={10000} required value={draft.position || ''}
              onChange={(event) => change('position', Number(event.target.value))} />
          </label>
        </div>
        <label className="block text-sm font-semibold text-slate-700">
          Vị trí thao tác trên SSFM
          <input className={fieldClass} value={draft.screen ?? ''} maxLength={1000} onChange={(event) => change('screen', event.target.value)} />
        </label>
        {guideDestinations[draft.section] && (
          <label className="block text-sm font-semibold text-slate-700">
            Nút mở chức năng
            <select className={fieldClass} value={draft.destination ?? ''} onChange={(event) => change('destination', event.target.value || null)}>
              <option value="">Không hiển thị nút</option>
              {guideDestinations[draft.section]?.map((destination) => <option key={destination}>{destination}</option>)}
            </select>
          </label>
        )}
        {textFields.slice(0, 2).map(({ name, label, required }) => (
          <label key={name} className="block text-sm font-semibold text-slate-700">
            {label}
            <textarea className={fieldClass} rows={2} value={draft[name] ?? ''} required={required} maxLength={3000}
              onChange={(event) => change(name, event.target.value)} />
          </label>
        ))}
        <label className="block text-sm font-semibold text-slate-700">
          Thao tác từng bước
          <textarea className={fieldClass} rows={6} value={draft.steps} required
            onChange={(event) => change('steps', event.target.value)} />
          <span className="font-normal text-slate-500">Mỗi bước trên một dòng. Hệ thống tự đánh số.</span>
        </label>
        {textFields.slice(2).map(({ name, label, required }) => (
          <label key={name} className="block text-sm font-semibold text-slate-700">
            {label}
            <textarea className={fieldClass} rows={2} value={draft[name] ?? ''} required={required} maxLength={3000}
              onChange={(event) => change(name, event.target.value)} />
          </label>
        ))}

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-slate-700">Liên kết nguồn</legend>
          {draft.sources.map((source, index) => (
            <div key={index} className="grid items-center gap-2 sm:grid-cols-[1fr_2fr_auto]">
              <input className={fieldClass} value={source.label} required maxLength={160}
                aria-label={`Tên nguồn ${index + 1}`} placeholder="Tên nguồn"
                onChange={(event) => change('sources', draft.sources.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} />
              <input className={fieldClass} type="url" value={source.url} required maxLength={2048}
                aria-label={`Đường dẫn nguồn ${index + 1}`} placeholder="https://"
                onChange={(event) => change('sources', draft.sources.map((item, i) => i === index ? { ...item, url: event.target.value } : item))} />
              <button type="button" className={secondaryButton} aria-label={`Bỏ nguồn ${index + 1}`}
                onClick={() => change('sources', draft.sources.filter((_, i) => i !== index))}>Bỏ nguồn</button>
            </div>
          ))}
          <button type="button" className={secondaryButton} disabled={draft.sources.length >= 12}
            onClick={() => change('sources', [...draft.sources, { label: '', url: '' }])}>Thêm nguồn</button>
        </fieldset>

        <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={draft.published} onChange={(event) => change('published', event.target.checked)} />
          Hiển thị trên trang hướng dẫn công khai
        </label>
      </fieldset>
      {error && <p role="alert" className="mt-4 text-sm font-medium text-rose-700">{error}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4">
        <button type="button" className={secondaryButton} onClick={onCancel} disabled={saving}>Hủy</button>
        <button type="submit" className={primaryButton} disabled={saving}>
          {saving ? 'Đang lưu…' : draft.published ? 'Lưu và hiển thị' : 'Lưu bản nháp'}
        </button>
      </div>
    </form>
  );
}

export default function AdminUserGuides() {
  const [articles, setArticles] = useState<GuideArticle[]>();
  const [filter, setFilter] = useState<GuideSection | ''>('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<GuideArticle | null>();
  const [reload, setReload] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void listGuideArticles(true, controller.signal).then((items) => {
      if (!controller.signal.aborted) setArticles(items);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(getErrorMessage(reason, 'Không thể tải danh sách bài.'));
    });
    return () => controller.abort();
  }, [reload]);

  function refresh() {
    setError('');
    setReload((version) => version + 1);
  }

  async function remove(article: GuideArticle) {
    if (deleting || !window.confirm(`Xóa vĩnh viễn bài “${article.title}”?`)) return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      await deleteGuideArticle(article.id);
      setArticles((current) => current?.filter(({ id }) => id !== article.id));
      setNotice('Đã xóa bài hướng dẫn.');
    } catch (reason) {
      setError(getErrorMessage(reason, 'Không thể xóa bài hướng dẫn.'));
    } finally {
      setDeleting(false);
    }
  }

  const newSection = filter || 'OVERVIEW';
  const newPosition = Math.min(10000, 1 + Math.max(0, ...(articles ?? [])
    .filter(({ section }) => section === newSection)
    .map(({ position }) => position)));
  const visible = articles?.filter(({ section, title }) =>
    (!filter || section === filter) && title.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));

  return (
    <section className="mx-auto max-w-5xl space-y-4">
      {editing === undefined && (
        <div className="flex justify-end">
          <button type="button" className={`${primaryButton} inline-flex items-center gap-2`} disabled={deleting}
            onClick={() => { setNotice(''); setEditing(null); }}>
            <Plus aria-hidden="true" className="h-4 w-4" /> Tạo bài
          </button>
        </div>
      )}
      {editing !== undefined ? (
        <GuideEditor key={editing?.id ?? 'new'} article={editing} newSection={newSection} position={newPosition}
          onCancel={() => setEditing(undefined)}
          onSave={() => {
            setArticles(undefined);
            setEditing(undefined);
            setNotice('Đã lưu bài hướng dẫn.');
            refresh();
          }} />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              <span className="flex items-center gap-1.5"><Search aria-hidden="true" className="h-4 w-4" /> Tìm theo tiêu đề</span>
              <input className={fieldClass} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Mục hướng dẫn
              <select className={fieldClass} value={filter} onChange={(event) => setFilter(event.target.value as GuideSection | '')}>
                <option value="">Tất cả các mục</option>
                {sectionOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </label>
          </div>
          {error && <p role="alert" className="px-4 pb-3 text-sm text-rose-700">{error}{' '}
            <button type="button" className="font-semibold underline" onClick={refresh}>Tải lại danh sách</button>
          </p>}
          {notice && <p role="status" className="px-4 pb-3 text-sm text-emerald-700">{notice}</p>}
          {!articles && !error && <p role="status" className="p-4 text-sm text-slate-600">Đang tải danh sách…</p>}
          {visible?.length === 0 && <p className="p-4 text-sm text-slate-600">Không có bài hướng dẫn phù hợp.</p>}
          <ul className="divide-y divide-slate-100">
            {visible?.map((article) => (
              <li key={article.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{article.title}</p>
                  <p className="mt-1 text-xs text-slate-600">
                    {guideSectionLabels[article.section]} · {article.published ? 'Đang hiển thị' : 'Bản nháp'} · Thứ tự {article.position}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button type="button" aria-label={`Sửa ${article.title}`} className={secondaryButton} disabled={deleting}
                    onClick={() => { setNotice(''); setEditing(article); }}>Sửa</button>
                  <button type="button" aria-label={`Xóa ${article.title}`} className={`${secondaryButton} text-rose-700`} disabled={deleting}
                    onClick={() => void remove(article)}>Xóa</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
