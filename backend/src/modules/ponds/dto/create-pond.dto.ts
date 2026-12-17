import { IsString, IsNotEmpty, IsNumber, Min } from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class CreatePondDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Tên ao không được để trống' })
  name: string;

  @IsNumber()
  @Min(1, { message: 'Diện tích phải lớn hơn 0' })
  areaSize: number;

  @IsNumber()
  @Min(0.1, { message: 'Độ sâu phải lớn hơn 0' })
  depth: number;

  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Vui lòng chọn trang trại' })
  farmId: string;
}
