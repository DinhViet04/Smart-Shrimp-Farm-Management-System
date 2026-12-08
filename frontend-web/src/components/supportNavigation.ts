export const GUIDE_TAB = 'Hướng dẫn sử dụng';
export const UPDATES_TAB = 'Có gì mới';
export type SupportTab = typeof GUIDE_TAB | typeof UPDATES_TAB;

export function isSupportTab(tab: string): tab is SupportTab {
  return tab === GUIDE_TAB || tab === UPDATES_TAB;
}
