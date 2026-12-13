import { useRef, useState, type FormEvent } from 'react';
import { apiFetch } from '../utils/api';

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxImageSize = 5 * 1024 * 1024;
const inputClass = 'mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal focus-visible:outline-2 focus-visible:outline-blue-600';

export default function SupportRequestForm({ id }: { id: string }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const imageError = image && (
    image.size > maxImageSize ? 'Ảnh đính kèm tối đa 5 MB.'
      : !imageTypes.includes(image.type) || !image.size ? 'Hãy chọn ảnh JPG, PNG hoặc WebP.'
        : ''
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || imageError) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const ticket = {
      scope: 'SYSTEM',
      subject: String(fields.get('subject')).trim(),
      description: String(fields.get('description')).trim(),
      priority: String(fields.get('priority')),
    };
    if (!ticket.subject || !ticket.description) {
      setFeedback({ kind: 'error', text: 'Vui lòng nhập tiêu đề và mô tả chi tiết.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      let body: string | FormData = JSON.stringify(ticket);
      if (image) {
        const withImage = new FormData();
        Object.entries(ticket).forEach(([name, value]) => withImage.set(name, value));
        withImage.set('image', image);
        body = withImage;
      }
      const response = await apiFetch('/api/support-tickets', { method: 'POST', body });
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        const message = error?.message;
        throw new Error(response.status === 413 ? 'Ảnh đính kèm tối đa 5 MB.'
          : (Array.isArray(message) ? message.join('. ') : message) || 'Không thể gửi yêu cầu hỗ trợ.');
      }
      form.reset();
      setImage(null);
      setFeedback({
        kind: 'success',
        text: 'Đã gửi yêu cầu. Bạn có thể theo dõi phản hồi tại Cài đặt → Hỗ trợ.',
      });
    } catch (error) {
      setFeedback({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Không thể gửi yêu cầu hỗ trợ.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section id={id} aria-labelledby={`${id}-title`} className="rounded-2xl border border-blue-100 bg-white p-4 sm:p-6">
      <h3 id={`${id}-title`} className="text-lg font-bold text-slate-900">Tạo yêu cầu hỗ trợ</h3>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <fieldset disabled={saving} className="space-y-4 disabled:opacity-70">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <label className="block text-sm font-semibold text-slate-700">
              Tiêu đề
              <input name="subject" required maxLength={160} className={inputClass} />
            </label>
            <label className="block text-sm font-semibold text-slate-700">
              Mức độ ưu tiên
              <select name="priority" defaultValue="MEDIUM" className={inputClass}>
                <option value="LOW">Thấp</option>
                <option value="MEDIUM">Trung bình</option>
                <option value="HIGH">Cao</option>
                <option value="URGENT">Khẩn cấp</option>
              </select>
            </label>
          </div>
          <label className="block text-sm font-semibold text-slate-700">
            Mô tả chi tiết
            <textarea name="description" required maxLength={5000} rows={4} className={inputClass}
              placeholder="Bạn đang ở màn hình nào, đã thao tác gì và gặp vấn đề ở bước nào?" />
          </label>
          <div>
            <label className="block text-sm font-semibold text-slate-700">
              Ảnh đính kèm <span className="font-normal text-slate-500">(tùy chọn)</span>
              <input
                ref={fileInput}
                type="file"
                accept={imageTypes.join(',')}
                aria-describedby={`${id}-image-help`}
                aria-invalid={Boolean(imageError)}
                onChange={(event) => setImage(event.currentTarget.files?.[0] ?? null)}
                className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-2 file:py-1 file:font-semibold file:text-blue-800`}
              />
            </label>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <p id={`${id}-image-help`} className={imageError ? 'text-rose-700' : 'text-slate-500'}>
                {imageError || 'Một ảnh JPG, PNG hoặc WebP, tối đa 5 MB.'}
              </p>
              {image && (
                <button type="button" onClick={() => {
                  if (fileInput.current) fileInput.current.value = '';
                  setImage(null);
                }} className="font-semibold text-blue-700 hover:underline">
                  Bỏ ảnh
                </button>
              )}
            </div>
          </div>
        </fieldset>
        {feedback && (
          <p role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`text-sm font-medium ${feedback.kind === 'error' ? 'text-rose-700' : 'text-emerald-700'}`}>
            {feedback.text}
          </p>
        )}
        <div className="flex justify-end">
          <button type="submit" disabled={saving || Boolean(imageError)}
            className="rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
            {saving ? 'Đang gửi…' : 'Gửi yêu cầu'}
          </button>
        </div>
      </form>
    </section>
  );
}
