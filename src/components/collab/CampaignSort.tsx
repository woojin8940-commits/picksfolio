import React from 'react';

export type CampaignSort = 'recent' | 'schedule_asc' | 'schedule_desc';

/** 업로드 일정(시작일, 없으면 끝일) 기준 정렬. 일정이 없는 캠페인은 맨 뒤로. */
export function sortCampaigns<T extends { upload_from?: string; upload_to?: string; uploadFrom?: string; uploadTo?: string; created_at?: string }>(
  list: T[],
  sort: CampaignSort,
): T[] {
  if (sort === 'recent') return list;
  const key = (c: T) => String(c.upload_from || c.uploadFrom || c.upload_to || c.uploadTo || '').slice(0, 10);
  return [...list].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (!ka && !kb) return 0;
    if (!ka) return 1;
    if (!kb) return -1;
    return sort === 'schedule_asc' ? ka.localeCompare(kb) : kb.localeCompare(ka);
  });
}

export const SortSelect: React.FC<{ value: CampaignSort; onChange: (v: CampaignSort) => void }> = ({ value, onChange }) => (
  <select
    value={value}
    onChange={e => onChange(e.target.value as CampaignSort)}
    className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-700"
    aria-label="정렬"
  >
    <option value="recent">최근 등록순</option>
    <option value="schedule_asc">업로드 일정 빠른 순</option>
    <option value="schedule_desc">업로드 일정 늦은 순</option>
  </select>
);

