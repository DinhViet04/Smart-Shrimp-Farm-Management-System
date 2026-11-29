import { IsBoolean } from 'class-validator';

/** Mọi đồng quản lý ngang quyền nên chỉ còn bật / tắt hoạt động của thành viên. */
export class UpdateWorkspaceMemberDto {
  @IsBoolean()
  isActive: boolean;
}
