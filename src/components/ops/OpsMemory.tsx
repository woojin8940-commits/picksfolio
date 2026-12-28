import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { OpsPage, Card, PrimaryButton } from './OpsShell';
import { opsApi, type OpsBrandMemory } from '../../services/opsApi';

const FIELDS: { key: keyof Omit<OpsBrandMemory, 'updatedAt' | 'modelImageUrl'>; label: string; placeholder: string }[] = [
  { key: 'modelRules', label: '고정 모델', placeholder: '예: 여리여리한 체형, 하얀 피부, 작고 가는 손. 휴대폰으로 얼굴을 가린 거울 셀카 구도' },
  { key: 'tone', label: '말투', placeholder: '예: 친근한 존댓말. 반말과 과한 이모지는 쓰지 않아요' },
  { key: 'policy', label: '교환 · 배송 정책', placeholder: '예: 수령 후 7일 안 교환 가능 · 평일 오후 2시 전 주문은 당일 출고' },
  { key: 'bannedWords', label: '금지 표현', placeholder: '예: 최저가, 100% 보장, 효능처럼 보이는 표현' },
  { key: 'alwaysInclude', label: '항상 넣을 것', placeholder: '예: 광고 콘텐츠 첫 줄에 #광고, AI 모델 이미지에는 가상인물 표시' },
];

const EMPTY: OpsBrandMemory = { modelImageUrl: '', modelRules: '', tone: '', policy: '', bannedWords: '', alwaysInclude: '' };

/** 브랜드 기억 — 모든 AI 작업이 읽는 규칙. 한 번 적어 두면 계속 지킨다. */
const OpsMemory: React.FC<{ username: string; onOpenMenu: () => void }> = ({ username, onOpenMenu }) => {
  const [memory, setMemory] = useState<OpsBrandMemory>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    opsApi.memory(username)
      .then((r) => alive && setMemory({ ...EMPTY, ...(r.memory || {}) }))
      .catch((e) => alive && setMessage(e instanceof Error ? e.message : '불러오지 못했어요.'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [username]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage('');
    try { await opsApi.saveMemory(username, memory); setMessage('저장했어요.'); }
    catch (err) { setMessage(err instanceof Error ? err.message : '저장하지 못했어요.'); }
    finally { setSaving(false); }
  };

  return (
    <OpsPage title="브랜드 기억" onOpenMenu={onOpenMenu} sub="모든 AI가 이 규칙을 보고 일해요. 한 번 적어 두면 계속 지켜요.">
      <Card>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 불러오는 중</div>
        ) : (
          <form onSubmit={save} className="flex flex-col gap-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-semibold text-slate-900">
                고정 모델 사진 주소
                <input
                  type="url"
                  value={memory.modelImageUrl}
                  onChange={(e) => setMemory((m) => ({ ...m, modelImageUrl: e.target.value.trim() }))}
                  placeholder="https://… (얼굴을 휴대폰으로 가린 전신 거울 셀카, 세로 사진)"
                  className="rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal outline-none placeholder:text-slate-400 focus:border-blue-500"
                />
                <span className="text-xs font-normal text-slate-500">콘텐츠 스튜디오가 이 사진의 얼굴 · 체형 · 배경을 그대로 두고 옷만 바꿔 입혀요.</span>
              </label>
              {/^https:\/\//.test(memory.modelImageUrl) && (
                <img src={memory.modelImageUrl} alt="고정 모델" referrerPolicy="no-referrer" className="h-32 w-[72px] shrink-0 rounded-lg bg-slate-100 object-cover" />
              )}
            </div>
            {FIELDS.map((f) => (
              <label key={f.key} className="flex flex-col gap-1.5 text-sm font-semibold text-slate-900">
                {f.label}
                <textarea
                  value={memory[f.key]}
                  onChange={(e) => setMemory((m) => ({ ...m, [f.key]: e.target.value }))}
                  rows={2}
                  placeholder={f.placeholder}
                  className="resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm font-normal leading-relaxed outline-none placeholder:text-slate-400 focus:border-blue-500"
                />
              </label>
            ))}
            <div className="flex items-center gap-3">
              <PrimaryButton type="submit" disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} 저장하기</PrimaryButton>
              {message && <span className="text-sm text-slate-500">{message}</span>}
            </div>
          </form>
        )}
      </Card>
    </OpsPage>
  );
};

export default OpsMemory;
