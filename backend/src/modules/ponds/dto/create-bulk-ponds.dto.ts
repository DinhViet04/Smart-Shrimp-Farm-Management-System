import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { NotBlank } from '../../../common/validation.js';

export class BulkPondItemDto {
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
}

export class CreateBulkPondsDto {
  @IsString()
  @NotBlank()
  @IsNotEmpty({ message: 'Vui lòng chọn trang trại' })
  farmId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Vui lòng thêm ít nhất 1 ao nuôi' })
  @ArrayMaxSize(50, { message: 'Chỉ có thể tạo tối đa 50 ao mỗi lần' })
  @ValidateNested({ each: true })
  @Type(() => BulkPondItemDto)
  ponds: BulkPondItemDto[];
}
