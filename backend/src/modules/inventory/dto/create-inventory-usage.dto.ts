import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

export class CreateInventoryUsageDto {
  @ToNumber()
  @IsNumber({}, { message: 'Số lượng sử dụng phải là số hợp lệ' })
  @Min(0.01, { message: 'Số lượng sử dụng phải lớn hơn hoặc bằng 0.01' })
  quantityUsed: number;

  @IsOptional()
  @IsDateString(
    { strict: true },
    { message: 'Ngày sử dụng không đúng định dạng ngày tháng' },
  )
  usageDate?: string;

  @IsOptional()
  @IsString({ message: 'Ghi chú phải là chuỗi văn bản' })
  notes?: string;

  @IsOptional()
  @IsString({ message: 'ID ao nuôi phải là chuỗi văn bản' })
  pondId?: string;
}
