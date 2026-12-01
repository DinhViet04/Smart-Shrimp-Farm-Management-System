import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CloseCycleDto {
  @IsOptional()
  @IsDateString({}, { message: 'Ngày đóng vụ không đúng định dạng' })
  closeDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Chi phí con giống phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí con giống không được nhỏ hơn 0' })
  seedCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Chi phí thức ăn ao ương phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí thức ăn ao ương không được nhỏ hơn 0' })
  nurseryFeedCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Chi phí thuốc ao ương phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí thuốc ao ương không được nhỏ hơn 0' })
  nurseryMedicineCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Chi phí hóa chất ao ương phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí hóa chất ao ương không được nhỏ hơn 0' })
  nurseryChemicalCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Chi phí điện nước phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí điện nước không được nhỏ hơn 0' })
  electricityCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'Chi phí phát sinh khác phải là số hợp lệ' })
  @Min(0, { message: 'Chi phí phát sinh khác không được nhỏ hơn 0' })
  otherCost?: number;

  @IsOptional()
  @IsString({ message: 'Ghi chú đóng vụ phải là chuỗi văn bản' })
  @MaxLength(1000, { message: 'Ghi chú đóng vụ tối đa 1000 ký tự' })
  closeNote?: string;
}
