/** Lời mời Nông dân / Kỹ thuật viên vào một trang trại. */
export type FarmInvitePayload = {
  type: 'farm_invite';
  email: string;
  farmId: string;
  role: 'FARMER' | 'TECHNICIAN';
};

/** FARM_MANAGER = đồng quản lý; FARMER / TECHNICIAN = nhân sự của tổ chức. */
export type WorkspaceInviteRole = 'FARM_MANAGER' | 'FARMER' | 'TECHNICIAN';

/**
 * Lời mời một email CHƯA có tài khoản vào workspace với một vai trò. Người nhận đăng
 * nhập Google (hoặc đăng ký) bằng đúng email này sẽ được tạo tài khoản đúng vai trò và
 * vào workspace ngay.
 */
export type WorkspaceInvitePayload = {
  type: 'workspace_invite';
  email: string;
  workspaceId: string;
  role: WorkspaceInviteRole;
  invitedById?: string;
};

export type InvitePayload = FarmInvitePayload | WorkspaceInvitePayload;

export const WORKSPACE_INVITE_EXPIRES_IN = '7d';
