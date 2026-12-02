import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';

interface FooterProps {
  onNavigateTerms?: () => void;
  onNavigatePrivacy?: () => void;
  onNavigateSignup?: () => void;
}

/* 이 푸터는 홈(마케팅) 화면에서만 그려진다 — App.tsx 가 view === 'home' 일 때만
   붙인다. 그래서 홈과 같은 종이색·먹색을 그대로 쓴다. */
const Footer: React.FC<FooterProps> = ({ onNavigateTerms, onNavigatePrivacy }) => {
  const { language } = useLanguage();
  const en = language === 'en';

  return (
    <footer className="bg-[#F4F5FA] pt-12 md:pt-20 pb-10 border-t border-[#0B0F1A]/[0.07]">
      <div className="container mx-auto px-4 sm:px-6">
        <div className="flex flex-col md:flex-row justify-between gap-8 md:gap-12 mb-8 md:mb-12">
          <div className="max-w-xs">
            <h2 className="text-xl md:text-2xl font-black text-[#0B0F1A] mb-5 md:mb-8 tracking-tighter flex items-center gap-2">
              PICKS
              <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] translate-y-1" />
            </h2>
            <p className="text-[#5B6382] text-sm font-bold leading-relaxed">
              {en
                ? 'Influencer marketing for brands — find the right creators with rankings and AI, then run campaigns and track results in one place.'
                : '브랜드를 위한 인플루언서 마케팅. 랭킹과 AI로 맞는 인플루언서를 찾고, 캠페인과 성과까지 한 곳에서 관리하세요.'}
            </p>
          </div>

        </div>

        {/* Business Information */}
        <div className="border-t border-[#0B0F1A]/[0.07] pt-8">
          <div className="space-y-2">
            <p className="text-[#8B93AE] text-[12.5px] md:text-sm font-bold">
              <span className="text-[#39415C] font-black">{en ? 'Company Name' : '상호명'}</span> {en ? 'Picksfolio' : '픽스폴리오(Picksfolio)'} | <span className="text-[#39415C] font-black">{en ? 'CEO' : '대표자'}</span> {en ? 'Woojin Shin' : '신우진'}
            </p>
            <p className="text-[#8B93AE] text-[12.5px] md:text-sm font-bold">
              <span className="text-[#39415C] font-black">{en ? 'Business Registration No.' : '사업자등록번호'}</span> <span className="whitespace-nowrap">220-26-01995</span>
            </p>
            <p className="text-[#8B93AE] text-[12.5px] md:text-sm font-bold">
              <span className="text-[#39415C] font-black">{en ? 'E-Commerce Permit No.' : '통신판매업신고번호'}</span> <span className="whitespace-nowrap">{en ? '2026-Bucheon Wonmi-0846' : '제 2026-부천원미-0846 호'}</span>
            </p>
            <p className="text-[#8B93AE] text-[12.5px] md:text-sm font-bold">
              <span className="text-[#39415C] font-black">{en ? 'Address' : '사업장 주소'}</span> {en ? '7F #2, 26 Buil-ro 199beon-gil, Wonmi-gu, Bucheon-si, Gyeonggi-do, Korea' : '경기도 부천시 원미구 부일로199번길 26, 7층 2호(상동, 서련코아)'}
            </p>
            <p className="text-[#8B93AE] text-[12.5px] md:text-sm font-bold">
              <span className="text-[#39415C] font-black">{en ? 'Customer Support' : '고객센터'}</span> <span className="whitespace-nowrap">070-7954-8452</span> | <span className="whitespace-nowrap">woojin8940@inplace-ad.com</span>
            </p>
          </div>
          <div className="mt-4 flex gap-4">
            <button
              onClick={onNavigateTerms}
              className="text-[#8B93AE] hover:text-[#0B0F1A] text-sm font-bold transition-colors underline underline-offset-2"
            >
              {en ? 'Terms of Service' : '이용약관'}
            </button>
            <span className="text-[#C3C9DC]">|</span>
            <button
              onClick={onNavigatePrivacy}
              className="text-[#8B93AE] hover:text-[#0B0F1A] text-sm font-bold transition-colors underline underline-offset-2"
            >
              {en ? 'Privacy Policy' : '개인정보처리방침'}
            </button>
          </div>
          {/* 광고로 모집하는 인플루언서 지원 설문. 정적 페이지(public/influencer-apply.html)라
              SPA 라우팅이 아닌 일반 링크로 이동한다. */}
          <a
            href="/influencer-apply"
            className="mt-8 flex w-full sm:w-auto sm:inline-flex items-center justify-center gap-2 bg-[#0B0F1A] text-white hover:bg-[#1F2433] px-6 py-3.5 rounded-full text-sm md:text-base font-black transition-all active:scale-[0.97]"
          >
            {en ? 'Apply as an Influencer' : '인플루언서 지원하기'}
            <ArrowRight size={17} strokeWidth={2.8} />
          </a>
          <p className="text-[#A6ADC6] text-xs font-bold mt-6">&copy; {new Date().getFullYear()} Picksfolio. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
