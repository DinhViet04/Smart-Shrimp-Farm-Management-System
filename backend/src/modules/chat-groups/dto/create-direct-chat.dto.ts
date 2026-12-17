import { IsNotEmpty, IsString } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class CreateDirectChatDto {
  @IsString({ message: 'Mã người nhận phải là chuỗi ký tự' })
  @NotBlank()
  @IsNotEmpty({ message: 'Vui lòng chọn người nhận tin nhắn riêng' })
  targetUserId: string;
}
