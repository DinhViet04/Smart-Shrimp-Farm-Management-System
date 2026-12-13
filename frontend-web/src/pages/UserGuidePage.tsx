import { ArrowLeft } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import SupportContent from '../components/SupportContent';
import { GUIDE_TAB } from '../components/supportNavigation';

function canCreateSupportRequest() {
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    return Boolean(localStorage.getItem('accessToken')) &&
      ['FARM_MANAGER', 'TECHNICIAN', 'FARMER'].includes(user?.role);
  } catch {
    return false;
  }
}

export default function UserGuidePage() {
  const [params] = useSearchParams();
  const articleId = params.get('bai');
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-blue-800">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Trang chủ
          </Link>
          <Link to="/login" className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800">
            Đăng nhập
          </Link>
        </div>
      </header>
      <main className="px-4 py-5 sm:px-6 sm:py-8">
        <h1 className="sr-only">Trung tâm hỗ trợ</h1>
        <SupportContent key={articleId} activeTab={GUIDE_TAB} initialArticleId={articleId} canRequestSupport={canCreateSupportRequest()} />
      </main>
    </div>
  );
}
