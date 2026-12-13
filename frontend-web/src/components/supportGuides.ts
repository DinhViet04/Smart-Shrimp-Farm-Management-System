export const farmingModels = [
  {
    id: 'TRADITIONAL',
    title: 'Nuôi truyền thống',
    description: 'Một giai đoạn: chuẩn bị ao → thả trực tiếp vào ao thương phẩm → chăm sóc → thu hoạch.',
  },
  {
    id: 'HIGH_TECH',
    title: 'Nuôi công nghệ cao',
    description: 'Hai giai đoạn: chuẩn bị ao ương và ao nhận → ương → san tôm → nuôi thương phẩm → thu hoạch.',
  },
] as const;

export type FarmingGuide = typeof farmingModels[number]['id'];

export const farmingGuideStart: Record<FarmingGuide, { label: string; articleId: string }[]> = {
  TRADITIONAL: [
    { label: 'Chuẩn bị ao và nguồn nước', articleId: 'mot-giai-doan-chuan-bi' },
    { label: 'Nhận giống và thả trực tiếp', articleId: 'mot-giai-doan-tha-giong' },
    { label: 'Cho ăn và theo dõi tăng trưởng', articleId: 'nuoi-thuong-pham' },
    { label: 'Kiểm tra nước và bất thường', articleId: 'theo-doi-moi-truong' },
    { label: 'Thu hoạch và bàn giao', articleId: 'thu-hoach-ky-thuat' },
  ],
  'HIGH_TECH': [
    { label: 'Chuẩn bị hệ thống hai giai đoạn', articleId: 'hai-giai-doan-ha-tang' },
    { label: 'Thả giống và quản lý ao ương', articleId: 'hai-giai-doan-uong' },
    { label: 'Nghiệm thu và chuyển ao', articleId: 'hai-giai-doan-sang-ao' },
    { label: 'Theo dõi sau sang và nuôi tiếp', articleId: 'hai-giai-doan-sau-sang' },
    { label: 'Thu hoạch từng ao', articleId: 'thu-hoach-ky-thuat' },
  ],
};

export const guideSections = [
  { id: 'OVERVIEW', title: 'Tổng quan', description: 'Đăng nhập, chọn đúng nơi làm việc và hiểu dữ liệu đi qua từng vai trò như thế nào.' },
  { id: 'farming', title: 'Hướng dẫn nuôi tôm', description: 'Quy trình nuôi tôm thẻ chân trắng theo từng mô hình.' },
  { id: 'FARM_MANAGER', title: 'Quản lý trang trại', description: 'Chuẩn bị trại, nhân sự, ao và kho. Theo dõi vụ từ lúc thả giống đến khi xuất báo cáo.' },
  { id: 'TECHNICIAN', title: 'Kỹ thuật viên', description: 'Lưu kết quả đo tại đúng ao, theo dõi cảnh báo và cập nhật công việc đã được phân công.' },
  { id: 'FARMER', title: 'Nông dân', description: 'Kiểm tra ao trước ca làm việc, ghi mỗi cữ ăn và báo cáo sự cố tại hiện trường.' },
] as const;

export type GuideSection = Exclude<typeof guideSections[number]['id'], 'farming'> | FarmingGuide;
export type GuideRole = Extract<GuideSection, 'FARM_MANAGER' | 'TECHNICIAN' | 'FARMER'>;

export interface GuideArticle {
  id: string;
  section: GuideSection;
  position: number;
  published: boolean;
  updatedAt: string;
  title: string;
  purpose: string;
  screen: string | null;
  preparation: string;
  steps: string[];
  result: string;
  problem: string | null;
  example: string | null;
  destination: string | null;
  sources: { label: string; url: string }[];
}

export function guideArticleId(section: GuideSection, articleId: string) {
  return `${section}:${articleId}`;
}

export const splitGuideId = guideArticleId('FARM_MANAGER', 'tach-ao');

export const guideStart: Record<GuideSection, { label: string; articleId: string }[]> = {
  OVERVIEW: [
    { label: 'Đăng nhập đúng tài khoản', articleId: 'dang-nhap' },
    { label: 'Chọn đúng nơi làm việc', articleId: 'workspace' },
    { label: 'Hiểu ai làm việc gì', articleId: 'quy-trinh' },
  ],
  ...farmingGuideStart,
  FARM_MANAGER: [
    { label: 'Chuẩn bị trại và ao', articleId: 'trang-trai' },
    { label: 'Phân công nhân sự', articleId: 'phan-cong' },
    { label: 'Mở vụ nuôi', articleId: 'tao-vu' },
    { label: 'Thu hoạch và tổng kết', articleId: 'thu-hoach' },
  ],
  TECHNICIAN: [
    { label: 'Lưu kết quả đo nước', articleId: 'thong-so-nuoc' },
    { label: 'Ghi mẫu tăng trưởng', articleId: 'tang-truong' },
    { label: 'Kiểm tra sức khỏe tôm', articleId: 'suc-khoe' },
    { label: 'Xem nhiệm vụ được giao', articleId: 'nhiem-vu' },
  ],
  FARMER: [
    { label: 'Kiểm tra ao và vụ', articleId: 'ao-duoc-giao' },
    { label: 'Ghi cữ ăn thực tế', articleId: 'cho-an' },
    { label: 'Đối chiếu cuối ca', articleId: 'lich-su-an' },
  ],
};

export const guideSectionLabels: Record<GuideSection, string> = {
  OVERVIEW: 'Tổng quan',
  FARM_MANAGER: 'Quản lý trang trại',
  TECHNICIAN: 'Kỹ thuật viên',
  FARMER: 'Nông dân',
  TRADITIONAL: 'Nuôi truyền thống',
  HIGH_TECH: 'Nuôi công nghệ cao',
};

export const guideDestinations: Partial<Record<GuideSection, string[]>> = {
  FARM_MANAGER: ['Quản lý Trang Trại', 'Quản Lý Kho', 'Quản lý vụ nuôi', 'Báo cáo sự cố', 'Báo cáo vụ nuôi'],
  TECHNICIAN: ['Môi trường nước', 'Theo dõi tăng trưởng', 'Sức khỏe tôm', 'Báo cáo sự cố'],
  FARMER: ['Quản lý Ao của tôi', 'Nhật ký cho ăn', 'Báo cáo sự cố'],
};
