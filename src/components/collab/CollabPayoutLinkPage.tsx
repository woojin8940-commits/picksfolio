import React, { useCallback, useEffect, useState } from 'react';

/**
 * 정산 정보 링크 페이지 — /pay/<토큰>
 *
 * 브랜드가 직접 운영하는 캠페인에서, 인플루언서가 가입 없이 정산 서류 두 개를 보내는 화면이다.
 *   · 신분증 사본 또는 사업자등록증
 *   · 통장 사본
 * 서버는 파일을 암호화해 두고, 이 화면에는 파일 이름만 돌려준다.
 */

type Summary = { docName: string; bankbookName: string; hasDoc: boolean; hasBankbook: boolean; submittedAt: string };
type PageData = {
  campaign: { title: string; brandName: string; thumbnailUrl: string };
  influencer: { handle: string };
  submitted: Summary | null;
};

const MAX_BYTES = 4 * 1024 * 1024;

/** 사진은 긴 변 2000px JPEG 로 줄여 보낸다(휴대폰 원본은 5MB 를 넘기 쉽다). PDF 는 그대로. */
async function prepareFile(file: File): Promise<{ file?: File; error?: string }> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return file.size > MAX_BYTES ? { error: 'PDF 파일은 4MB 이하로 올려 주세요.' } : { file };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no canvas');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    if (!blob) throw new Error('no blob');
    return { file: new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) };
  } catch {
    if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= MAX_BYTES) return { file };
    return { error: '사진(JPG · PNG) 또는 PDF 파일로 올려 주세요.' };
  }
}

const FilePick: React.FC<{
  label: string;
  hint: string;
  file: File | null;
  existingName: string;
  onPick: (f: File | null) => void;
}> = ({ label, hint, file, existingName, onPick }) => (
  <div>
    <p className="text-sm font-black text-slate-900 mb-1.5">{label}</p>
    <label className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-4 cursor-pointer hover:bg-slate-100 transition-colors">
      <span className="shrink-0 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-black">{file || existingName ? '다시 선택' : '파일 선택'}</span>
      <span className={`min-w-0 flex-1 text-xs font-bold truncate ${file ? 'text-blue-600' : 'text-slate-500'}`}>
        {file ? file.name : existingName ? `제출됨 · ${existingName}` : '사진 또는 PDF'}
      </span>
      <input
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          onPick(e.target.files?.[0] || null);
          e.target.value = '';
        }}
      />
    </label>
    <p className="text-[12px] text-slate-400 font-bold mt-1">{hint}</p>
  </div>
);

const CollabPayoutLinkPage: React.FC<{ token: string }> = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PageData | null>(null);
  const [done, setDone] = useState(false);
  const [doc, setDoc] = useState<File | null>(null);
  const [bankbook, setBankbook] = useState<File | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/collab-payout?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error || '링크를 열 수 없어요.');
        return;
      }
      setData(json);
    } catch {
      setError('불러오지 못했어요. 잠시 후 다시 열어 주세요.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // 브라우저 탭 · 공유 제목도 카톡 미리보기와 같은 이름으로.
  useEffect(() => {
    document.title = '정산 정보 입력 | PICKSFOLIO';
  }, []);

  const existing = data?.submitted || null;

  const submit = async () => {
    setFormError('');
    if (!doc && !existing?.hasDoc) return setFormError('신분증 사본 또는 사업자등록증을 올려 주세요.');
    if (!bankbook && !existing?.hasBankbook) return setFormError('통장 사본을 올려 주세요.');
    if (!doc && !bankbook) return setFormError('새로 올릴 파일을 골라 주세요.');

    setSaving(true);
    const form = new FormData();
    for (const [key, f] of [['doc', doc], ['bankbook', bankbook]] as const) {
      if (!f) continue;
      const prepared = await prepareFile(f);
      if (prepared.error || !prepared.file) {
        setSaving(false);
        setFormError(prepared.error || '파일을 읽지 못했어요.');
        return;
      }
      form.set(key, prepared.file);
    }
    try {
      const res = await fetch(`/api/collab-payout?t=${encodeURIComponent(token)}`, { method: 'POST', body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(json?.error || '제출하지 못했어요. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setData((d) => (d ? { ...d, submitted: json.submitted } : d));
      setDoc(null);
      setBankbook(null);
      setDone(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setFormError('제출하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="w-9 h-9 border-2 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-6 text-center">
        <div>
          <p className="text-base font-black text-slate-900">링크를 열 수 없어요</p>
          <p className="text-sm text-slate-500 font-medium mt-2">{error}</p>
        </div>
      </div>
    );
  }

  const { campaign } = data;
  const brand = campaign.brandName || '브랜드';

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-xl mx-auto px-4 py-6 space-y-3">
        <div className="bg-white rounded-2xl border border-slate-100 p-4">
          <div className="flex items-center gap-3">
            {campaign.thumbnailUrl ? (
              <img src={campaign.thumbnailUrl} alt="" className="w-12 h-12 rounded-xl object-cover bg-slate-100 shrink-0" />
            ) : (
              <span className="w-12 h-12 rounded-xl bg-slate-100 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-400 truncate">{campaign.brandName}</p>
              <p className="text-base font-black text-slate-900 truncate">{campaign.title || '캠페인'}</p>
              {data.influencer.handle && <p className="text-xs font-bold text-slate-500 truncate">{`@${data.influencer.handle}`}</p>}
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <span className="px-2 py-1 rounded-lg bg-slate-900 text-white text-xs font-black">정산 정보 입력</span>
            <span className={`px-2 py-1 rounded-lg text-xs font-black ${existing ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
              {existing ? '제출 완료' : '제출 전'}
            </span>
          </div>
          <p className="mt-3 text-xs font-bold text-slate-500 leading-relaxed break-keep">
            {`정산금 지급에 필요한 서류예요. 올린 파일은 암호화해 보관하고 ${brand}만 확인할 수 있어요.`}
          </p>
        </div>

        {done && (
          <div className="rounded-2xl bg-emerald-600 text-white p-5 text-center shadow-sm">
            <div className="mx-auto w-11 h-11 rounded-full bg-white/20 flex items-center justify-center">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
            </div>
            <p className="text-base font-black mt-2.5">완료</p>
            <p className="text-sm font-bold text-white/90 mt-0.5">{`정산 서류를 ${brand}에 전달했어요.`}</p>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-4">
          <FilePick
            label="신분증 사본 또는 사업자등록증"
            hint="개인은 신분증(주민등록증 · 운전면허증) 앞면, 사업자는 사업자등록증을 올려 주세요."
            file={doc}
            existingName={existing?.docName || ''}
            onPick={setDoc}
          />
          <FilePick
            label="통장 사본"
            hint="계좌번호와 예금주가 보이는 통장 첫 장이나 은행 앱 계좌 정보 화면을 올려 주세요."
            file={bankbook}
            existingName={existing?.bankbookName || ''}
            onPick={setBankbook}
          />

          {formError && <p className="text-sm font-bold text-red-600">{formError}</p>}

          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-black disabled:opacity-50"
          >
            {saving ? '제출하는 중...' : existing ? '수정 완료' : '제출'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CollabPayoutLinkPage;
