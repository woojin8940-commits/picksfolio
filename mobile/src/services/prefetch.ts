import { prefetch } from '@/services/api';
import { BRIEFING_PATH } from '@/services/briefing';
import { dmAccountsPath, dmPath } from '@/screens/DmScreen';
import { ORDERS_PATH, PAYOUT_PATH } from '@/screens/PayoutScreen';
import { productsPath, statusPath } from '@/screens/ProductsScreen';

/**
 * 크리에이터로 로그인하면 탭 화면에 쓸 내용을 한꺼번에 미리 받아 둔다.
 * 탭을 누르는 순간 이미 받아 둔 내용이 바로 보이고, 화면은 뒤에서 새로 고친다.
 * 요청은 동시에 보낸다(같은 요청이 겹치면 api 가 하나로 합친다).
 */
export function prefetchCreatorTabs(username: string): void {
  const base = username.toLowerCase();
  void prefetch(BRIEFING_PATH);
  void prefetch(dmAccountsPath(base));
  void prefetch(dmPath(base));
  void prefetch(PAYOUT_PATH);
  void prefetch(ORDERS_PATH);
  void prefetch(productsPath('전체', '')).then((res: any) => {
    const list = Array.isArray(res?.products) ? res.products : [];
    if (list.length) void prefetch(statusPath(list));
  });
}
