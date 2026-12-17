import { IsOptional, IsInt, IsNumber, Min, Max } from 'class-validator';
import { INT32_MAX } from '../../../common/validation.js';

export class UpdateHarvestCountDto {
  @IsOptional()
  @IsInt()
  @Min(0, { message: 'Số lượng tôm thu hoạch không được âm' })
  @Max(INT32_MAX, { message: 'Số lượng tôm thu hoạch quá lớn' })
  actualHarvestCount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Sản lượng thu hoạch không được âm' })
  actualHarvestKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1, { message: 'Kích cỡ tôm thu hoạch phải lớn hơn 0' })
  actualHarvestSize?: number;
}
