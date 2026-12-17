import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

export class HarvestCropDto {
  @ToNumber()
  @IsNumber({}, { message: 'Sản lượng thu hoạch phải là số hợp lệ' })
  @Min(0.01, { message: 'Sản lượng thu hoạch phải lớn hơn 0' })
  actualHarvestKg: number;

  @ToNumber()
  @IsNumber({}, { message: 'Kích cỡ tôm thu hoạch phải là số hợp lệ' })
  @Min(1, { message: 'Kích cỡ tôm thu hoạch phải lớn hơn 0 con/kg' })
  actualHarvestSize: number;

  @ToNumber()
  @IsNumber({}, { message: 'Giá bán phải là số hợp lệ' })
  @Min(0.01, { message: 'Giá bán phải lớn hơn 0' })
  actualHarvestPricePerKg: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestFeedCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestMedicineCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestChemicalCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestSeedCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestElectricityCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestLaborCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestOtherCost?: number;

  @IsOptional()
  @ToNumber()
  @IsNumber()
  @Min(0)
  harvestFeedKg?: number;

  @IsOptional()
  @IsDateString(
    { strict: true },
    { message: 'Ngày thu hoạch không đúng định dạng' },
  )
  actualHarvestDate?: string;

  @IsOptional()
  @IsString({ message: 'Ghi chú thu hoạch phải là chuỗi văn bản' })
  @MaxLength(1000, { message: 'Ghi chú thu hoạch tối đa 1000 ký tự' })
  harvestNote?: string;
}
