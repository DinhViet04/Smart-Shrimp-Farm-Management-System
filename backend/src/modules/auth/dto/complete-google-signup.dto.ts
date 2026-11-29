import { IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { Role } from '@prisma/client';

export class CompleteGoogleSignupDto {
  @IsString()
  @IsNotEmpty({ message: 'Phiên đăng ký Google không được để trống' })
  signupToken: string;

  @IsIn([Role.FARM_MANAGER, Role.TECHNICIAN, Role.FARMER], {
    message: 'Vai trò không hợp lệ',
  })
  role: Role;

  @IsString()
  @IsOptional()
  inviteToken?: string;
}
