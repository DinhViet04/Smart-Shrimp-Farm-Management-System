import { useState } from 'react';
import type { Crop } from '../../services/crop.service';

export function PondStatusBadge({ activeCrop }: { activeCrop?: Crop }) {
  if (activeCrop) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        Đang nuôi
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
      Ao trống
    </span>
  );
}

export function PondCropNote({ activeCrop }: { activeCrop?: Crop }) {
  const [now] = useState(() => Date.now());

  if (!activeCrop) {
    return (
      <p className="mt-2.5 text-[11px] font-medium text-slate-400 bg-slate-50 border border-slate-100 rounded-xl px-2.5 py-1.5">
        Chưa có vụ nuôi hoạt động
      </p>
    );
  }

  const doc = Math.max(
    0,
    Math.floor((now - new Date(activeCrop.startDate).getTime()) / 86_400_000),
  );
  const stageLabel = activeCrop.stage === 'NURSERY' ? 'Giai đoạn ương' : 'Thương phẩm';
  const details = [
    stageLabel,
    activeCrop.seedType || null,
    `${doc} ngày tuổi`,
    `${activeCrop.initialShrimpCount.toLocaleString()} con`,
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <p className="mt-2.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50/70 border border-emerald-100 rounded-xl px-2.5 py-1.5 leading-snug">
      {details}
    </p>
  );
}
