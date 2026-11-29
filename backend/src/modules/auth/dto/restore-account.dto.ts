import { IsNotEmpty, IsString } from 'class-validator';

export class RestoreAccountDto {
  @IsString()
  @IsNotEmpty({ message: 'Phiên khôi phục không được để trống' })
  restoreToken: string;
}
