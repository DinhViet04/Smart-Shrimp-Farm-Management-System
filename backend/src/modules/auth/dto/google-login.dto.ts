import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class GoogleLoginDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Token Google không được để trống' })
  credential: string;

  @IsString()
  @IsOptional()
  inviteToken?: string;
}
