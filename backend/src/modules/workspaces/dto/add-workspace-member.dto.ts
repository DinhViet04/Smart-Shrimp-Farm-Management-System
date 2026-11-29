import { IsEmail, IsIn, IsOptional, IsUUID } from 'class-validator';
import type { WorkspaceInviteRole } from '../../auth/invite.types.js';

/**
 * Thêm người vào tổ chức. Email đã có tài khoản đúng vai trò → thêm ngay;
 * email chưa có tài khoản → gửi lời mời qua Gmail.
 */
export class AddWorkspaceMemberDto {
  /** Quản trị viên hệ thống chọn từ danh sách người dùng */
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsEmail({}, { message: 'Email không hợp lệ' })
  email?: string;

  /** Mặc định FARM_MANAGER (đồng quản lý) */
  @IsOptional()
  @IsIn(['FARM_MANAGER', 'TECHNICIAN', 'FARMER'], {
    message: 'Vai trò không hợp lệ',
  })
  role?: WorkspaceInviteRole;
}
