import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestAccountDeletionDto {
  /** Bắt buộc với tài khoản có mật khẩu. */
  @IsString()
  @IsOptional()
  @MaxLength(128)
  password?: string;

  /** Tài khoản Google chưa đặt mật khẩu: gõ lại đúng email để xác nhận. */
  @IsString()
  @IsOptional()
  @MaxLength(255)
  confirmEmail?: string;
}
