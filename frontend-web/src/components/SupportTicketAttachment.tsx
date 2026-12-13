import { useEffect, useState } from 'react';
import { apiFetch } from '../utils/api';

export default function SupportTicketAttachment({ ticketId }: { ticketId: string }) {
  const [imageUrl, setImageUrl] = useState<string>();
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    async function loadImage() {
      try {
        const response = await apiFetch(`/api/support-tickets/${encodeURIComponent(ticketId)}/attachment`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Không thể tải ảnh.');
        const image = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(image);
        setImageUrl(objectUrl);
      } catch {
        if (!controller.signal.aborted) setLoadFailed(true);
      }
    }
    void loadImage();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [ticketId]);

  return (
    <figure className="mt-4">
      <figcaption className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
        Ảnh đính kèm
      </figcaption>
      {imageUrl ? (
        <a href={imageUrl} target="_blank" rel="noopener noreferrer" aria-label="Mở ảnh đính kèm kích thước đầy đủ">
          <img src={imageUrl} alt="Ảnh đính kèm yêu cầu hỗ trợ" className="max-h-64 max-w-full rounded-lg border border-slate-200 object-contain" />
        </a>
      ) : (
        <p role="status" className="text-sm text-slate-500">
          {loadFailed ? 'Không thể tải ảnh đính kèm.' : 'Đang tải ảnh…'}
        </p>
      )}
    </figure>
  );
}
