import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

export class CloseCycleDto {
  @IsOptional()
  @IsDateString(
    { strict: true },
    { message: 'Ngày đóng vụ không đúng định dạng' },
  )
  closeDate?: string;

  @IsOptional()
  @ToNumber()
  @IsNumber({}, { message: 'Chi phí con giống phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí con giống không được nhỏ hơn 0' })
  seedCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber({}, { message: 'Chi phí thức ăn ao ương phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí thức ăn ao ương không được nhỏ hơn 0' })
  nurseryFeedCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber({}, { message: 'Chi phí thuốc ao ương phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí thuốc ao ương không được nhỏ hơn 0' })
  nurseryMedicineCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber({}, { message: 'Chi phí hóa chất ao ương phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí hóa chất ao ương không được nhỏ hơn 0' })
  nurseryChemicalCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber({}, { message: 'Chi phí điện nước phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí điện nước không được nhỏ hơn 0' })
  electricityCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber({}, { message: 'Chi phí phát sinh khác phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí phát sinh khác không được nhỏ hơn 0' })
  otherCost?: number;

  @IsOptional()
  @IsString({ message: 'Ghi chú đóng vụ phải là chuỗi văn bản' })
  @MaxLength(1000, { message: 'Ghi chú đóng vụ tối đa 1000 ký tự' })
  closeNote?: string;
}
