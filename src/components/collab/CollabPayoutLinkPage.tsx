import React, { useCallback, useEffect, useState } from 'react';

/**
 * 정산 정보 링크 페이지 — /pay/<토큰>
 *
 * 브랜드가 직접 운영하는 캠페인에서, 인플루언서가 가입 없이 정산 서류를 보내는 화면이다.
 *   · 개인(프리랜서): 이름 · 주민등록번호 · 신분증 사본
 *   · 사업자       : 상호 · 사업자등록번호 · 사업자등록증 사본
 *   · 공통         : 은행 · 예금주 · 계좌번호 · 통장 사본
 * 서버는 주민등록번호 · 계좌번호 · 파일을 암호화해 두고, 이 화면에는 가린 값만 돌려준다.
 */

type Summary = {
  payeeType: 'individual' | 'business';
  payeeName: string;
  rrnMasked: string;
  businessNumber: string;
  bankName: string;
  accountHolder: string;
  accountMasked: string;
  docName: string;
  bankbookName: string;
  hasDoc: boolean;
  hasBankbook: boolean;
  submittedAt: string;
};
type PageData = {
  campaign: { title: string; brandName: string; thumbnailUrl: string };
  influencer: { handle: string };
  submitted: Summary | null;
};

const INPUT = 'w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500';
const LABEL = 'block text-xs font-black text-slate-700 mb-1.5';

const BANKS = [
  'KB국민은행', '신한은행', '우리은행', '하나은행', 'NH농협은행', 'IBK기업은행', '카카오뱅크', '토스뱅크', '케이뱅크',
  'SC제일은행', '한국씨티은행', 'iM뱅크(대구)', '부산은행', '경남은행', '광주은행', '전북은행', '제주은행',
  'KDB산업은행', '수협은행', '우체국', '새마을금고', '신협', '저축은행',
];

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
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return { file: new File([blob], name, { type: 'image/jpeg' }) };
  } catch {
    if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= MAX_BYTES) return { file };
    return { error: '사진(JPG · PNG) 또는 PDF 파일로 올려 주세요.' };
  }
}

const formatRrnInput = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 13);
  return d.length > 6 ? `${d.slice(0, 6)}-${d.slice(6)}` : d;
};
const formatBizInput = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 10);
  if (d.length > 5) return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
  if (d.length > 3) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return d;
};

const FilePick: React.FC<{
  label: string;
  hint: string;
  file: File | null;
  existingName: string;
  onPick: (f: File | null) => void;
}> = ({ label, hint, file, existingName, onPick }) => (
  <div>
    <p className={LABEL}>{`${label} *`}</p>
    <label className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 cursor-pointer hover:bg-slate-100 transition-colors">
      <span className="shrink-0 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-black">{file || existingName ? '다시 선택' : '파일 선택'}</span>
      <span className="min-w-0 flex-1 text-xs font-bold text-slate-600 truncate">
        {file ? file.name : existingName ? `등록됨 · ${existingName}` : '사진 또는 PDF'}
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
  const [editing, setEditing] = useState(true);
  const [done, setDone] = useState(false);

  const [payeeType, setPayeeType] = useState<'individual' | 'business'>('individual');
  const [payeeName, setPayeeName] = useState('');
  const [rrn, setRrn] = useState('');
  const [businessNumber, setBusinessNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankCustom, setBankCustom] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [doc, setDoc] = useState<File | null>(null);
  const [bankbook, setBankbook] = useState<File | null>(null);
  const [agree, setAgree] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const fill = (s: Summary | null) => {
    if (!s) return;
    setPayeeType(s.payeeType);
    setPayeeName(s.payeeName);
    setBusinessNumber(s.businessNumber);
    if (BANKS.includes(s.bankName)) {
      setBankName(s.bankName);
      setBankCustom('');
    } else {
      setBankName('기타');
      setBankCustom(s.bankName);
    }
    setAccountHolder(s.accountHolder);
  };

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/collab-payout?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error || '링크를 열 수 없어요.');
        return;
      }
      setData(json);
      fill(json.submitted);
      setEditing(!json.submitted);
    } catch {
      setError('불러오지 못했어요. 잠시 후 다시 열어 주세요.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const existing = data?.submitted || null;
  const sameType = existing?.payeeType === payeeType;

  const submit = async () => {
    setFormError('');
    const bank = bankName === '기타' ? bankCustom.trim() : bankName;
    const rrnDigits = rrn.replace(/\D/g, '');
    const bizDigits = businessNumber.replace(/\D/g, '');
    const accDigits = accountNumber.replace(/\D/g, '');
    const problems = [
      !payeeName.trim() ? (payeeType === 'individual' ? '이름을 입력해 주세요.' : '상호를 입력해 주세요.') : '',
      payeeType === 'individual' && !(rrnDigits.length === 13 || (!rrnDigits && sameType && existing?.rrnMasked)) ? '주민등록번호 13자리를 입력해 주세요.' : '',
      payeeType === 'business' && bizDigits.length !== 10 ? '사업자등록번호 10자리를 입력해 주세요.' : '',
      !(doc || (sameType && existing?.hasDoc)) ? (payeeType === 'individual' ? '신분증 사본을 올려 주세요.' : '사업자등록증 사본을 올려 주세요.') : '',
      !bank ? '은행을 골라 주세요.' : '',
      !accountHolder.trim() ? '예금주를 입력해 주세요.' : '',
      !(accDigits.length >= 8 || (!accDigits && existing?.accountMasked)) ? '계좌번호를 확인해 주세요.' : '',
      !(bankbook || existing?.hasBankbook) ? '통장 사본을 올려 주세요.' : '',
      !agree ? '정보 제공에 동의해 주세요.' : '',
    ].filter(Boolean);
    if (problems.length) {
      setFormError(problems[0]);
      return;
    }

    setSaving(true);
    const form = new FormData();
    form.set('payeeType', payeeType);
    form.set('payeeName', payeeName.trim());
    if (payeeType === 'individual') form.set('rrn', rrnDigits);
    else form.set('businessNumber', bizDigits);
    form.set('bankName', bank);
    form.set('accountHolder', accountHolder.trim());
    form.set('accountNumber', accountNumber.trim());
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
      setRrn('');
      setAccountNumber('');
      setDoc(null);
      setBankbook(null);
      setAgree(false);
      setEditing(false);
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
  const isIndividual = payeeType === 'individual';

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="max-w-xl mx-auto px-4 py-6 space-y-3">
        {/* 머리 */}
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
            <span className="px-2 py-1 rounded-lg bg-slate-900 text-white text-xs font-black">정산 정보</span>
            <span className={`px-2 py-1 rounded-lg text-xs font-black ${existing ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
              {existing ? '제출 완료' : '입력 전'}
            </span>
          </div>
          <p className="mt-3 text-xs font-bold text-slate-500 leading-relaxed break-keep">
            {`정산금 지급과 세금 신고에 필요한 정보예요. 입력한 내용은 암호화해 보관하고 ${brand}만 확인할 수 있어요.`}
          </p>
        </div>

        {done && (
          <div className="rounded-2xl bg-emerald-600 text-white p-5 text-center shadow-sm">
            <div className="mx-auto w-11 h-11 rounded-full bg-white/20 flex items-center justify-center">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>
            </div>
            <p className="text-base font-black mt-2.5">완료</p>
            <p className="text-sm font-bold text-white/90 mt-0.5">{`정산 정보를 ${brand}에 전달했어요.`}</p>
          </div>
        )}

        {/* 제출한 내용(가린 값) */}
        {existing && !editing && (
          <div className="bg-white rounded-2xl border border-slate-100 p-4">
            <p className="text-sm font-black text-slate-900">제출한 정보</p>
            <dl className="mt-3 grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="font-bold text-slate-400">구분</dt>
              <dd className="font-bold text-slate-800">{existing.payeeType === 'individual' ? '개인(프리랜서)' : '사업자'}</dd>
              <dt className="font-bold text-slate-400">{existing.payeeType === 'individual' ? '이름' : '상호'}</dt>
              <dd className="font-bold text-slate-800">{existing.payeeName}</dd>
              {existing.payeeType === 'individual' ? (
                <>
                  <dt className="font-bold text-slate-400">주민등록번호</dt>
                  <dd className="font-bold text-slate-800">{existing.rrnMasked}</dd>
                </>
              ) : (
                <>
                  <dt className="font-bold text-slate-400">사업자등록번호</dt>
                  <dd className="font-bold text-slate-800">{existing.businessNumber}</dd>
                </>
              )}
              <dt className="font-bold text-slate-400">입금 계좌</dt>
              <dd className="font-bold text-slate-800">{`${existing.bankName} ${existing.accountMasked} · ${existing.accountHolder}`}</dd>
              <dt className="font-bold text-slate-400">서류</dt>
              <dd className="font-bold text-slate-800 break-all">{[existing.docName, existing.bankbookName].filter(Boolean).join(' · ')}</dd>
            </dl>
            <button
              type="button"
              onClick={() => {
                setDone(false);
                setEditing(true);
              }}
              className="mt-4 w-full py-3 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-700 hover:bg-slate-50"
            >
              수정하기
            </button>
          </div>
        )}

        {/* 입력 */}
        {editing && (
          <div className="bg-white rounded-2xl border border-slate-100 p-4 space-y-4">
            <div>
              <p className={LABEL}>구분 *</p>
              <div className="grid grid-cols-2 gap-2">
                {([['individual', '개인(프리랜서)'], ['business', '사업자']] as const).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setPayeeType(v)}
                    className={`py-2.5 rounded-xl text-sm font-black border transition-colors ${
                      payeeType === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[12px] text-slate-400 font-bold mt-1">
                {isIndividual ? '사업자등록이 없으면 개인을 골라 주세요. 원천징수(3.3%) 신고에 쓰여요.' : '세금계산서 · 계산서 발행 확인에 쓰여요.'}
              </p>
            </div>

            {isIndividual ? (
              <>
                <div>
                  <label className={LABEL} htmlFor="pay-name">이름 *</label>
                  <input id="pay-name" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} className={INPUT} autoComplete="name" />
                </div>
                <div>
                  <label className={LABEL} htmlFor="pay-rrn">주민등록번호 *</label>
                  <input
                    id="pay-rrn"
                    value={rrn}
                    onChange={(e) => setRrn(formatRrnInput(e.target.value))}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder={sameType && existing?.rrnMasked ? `${existing.rrnMasked} (변경할 때만 입력)` : '000000-0000000'}
                    className={INPUT}
                  />
                </div>
                <FilePick
                  label="신분증 사본"
                  hint="주민등록증 또는 운전면허증 앞면을 올려 주세요."
                  file={doc}
                  existingName={sameType ? existing?.docName || '' : ''}
                  onPick={setDoc}
                />
              </>
            ) : (
              <>
                <div>
                  <label className={LABEL} htmlFor="pay-name">상호 *</label>
                  <input id="pay-name" value={payeeName} onChange={(e) => setPayeeName(e.target.value)} className={INPUT} autoComplete="organization" />
                </div>
                <div>
                  <label className={LABEL} htmlFor="pay-biz">사업자등록번호 *</label>
                  <input
                    id="pay-biz"
                    value={businessNumber}
                    onChange={(e) => setBusinessNumber(formatBizInput(e.target.value))}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="000-00-00000"
                    className={INPUT}
                  />
                </div>
                <FilePick
                  label="사업자등록증 사본"
                  hint="사업자등록증 사진이나 홈택스에서 받은 PDF를 올려 주세요."
                  file={doc}
                  existingName={sameType ? existing?.docName || '' : ''}
                  onPick={setDoc}
                />
              </>
            )}

            <div className="h-px bg-slate-100" />

            <div>
              <label className={LABEL} htmlFor="pay-bank">은행 *</label>
              <select id="pay-bank" value={bankName} onChange={(e) => setBankName(e.target.value)} className={INPUT}>
                <option value="">은행을 골라 주세요</option>
                {BANKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
                <option value="기타">기타(직접 입력)</option>
              </select>
              {bankName === '기타' && (
                <input value={bankCustom} onChange={(e) => setBankCustom(e.target.value)} placeholder="은행명" className={`${INPUT} mt-2`} />
              )}
            </div>
            <div>
              <label className={LABEL} htmlFor="pay-holder">예금주 *</label>
              <input id="pay-holder" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} className={INPUT} />
              <p className="text-[12px] text-slate-400 font-bold mt-1">
                {isIndividual ? '본인 명의 계좌로 입력해 주세요.' : '사업자 명의 계좌로 입력해 주세요.'}
              </p>
            </div>
            <div>
              <label className={LABEL} htmlFor="pay-account">계좌번호 *</label>
              <input
                id="pay-account"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/[^0-9-]/g, '').slice(0, 30))}
                inputMode="numeric"
                autoComplete="off"
                placeholder={existing?.accountMasked ? `${existing.accountMasked} (변경할 때만 입력)` : '숫자만 입력'}
                className={INPUT}
              />
            </div>
            <FilePick
              label="통장 사본"
              hint="계좌번호와 예금주가 보이는 통장 첫 장이나 은행 앱 계좌 정보 화면을 올려 주세요."
              file={bankbook}
              existingName={existing?.bankbookName || ''}
              onPick={setBankbook}
            />

            <label className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-3.5 py-3 cursor-pointer">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 w-4 h-4 accent-slate-900" />
              <span className="text-xs font-bold text-slate-600 leading-relaxed break-keep">
                {`정산금 지급과 세금 신고를 위해 위 정보를 ${brand}에 제공하는 데 동의합니다. 정보는 관련 법령에 따른 보관 기간이 지나면 파기됩니다.`}
              </span>
            </label>

            {formError && <p className="text-sm font-bold text-red-600">{formError}</p>}

            <div className="flex gap-2">
              {existing && (
                <button
                  type="button"
                  onClick={() => {
                    fill(existing);
                    setRrn('');
                    setAccountNumber('');
                    setDoc(null);
                    setBankbook(null);
                    setFormError('');
                    setEditing(false);
                  }}
                  className="px-5 py-3.5 rounded-xl border border-slate-200 bg-white text-sm font-black text-slate-600"
                >
                  취소
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit()}
                className="flex-1 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-black disabled:opacity-50"
              >
                {saving ? '제출하는 중...' : existing ? '수정 완료' : '제출'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CollabPayoutLinkPage;
