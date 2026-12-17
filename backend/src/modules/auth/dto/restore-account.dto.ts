import { IsNotEmpty, IsString } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class RestoreAccountDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Phiên khôi phục không được để trống' })
  restoreToken: string;
}
