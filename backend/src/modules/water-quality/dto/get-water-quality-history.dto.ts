import {
  IsOptional,
  IsUUID,
  IsDateString,
  IsString,
  IsIn,
  IsInt,
} from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

export class GetWaterQualityHistoryDto {
  @IsOptional()
  @IsString({ message: 'farmId phải là chuỗi hợp lệ' })
  farmId?: string;

  @IsOptional()
  @IsString({ message: 'pondId phải là chuỗi hợp lệ' })
  pondId?: string;

  @IsOptional()
  @IsString({ message: 'cropId phải là chuỗi hợp lệ' })
  cropId?: string;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt({ message: 'year phải là số nguyên' })
  year?: number;

  @IsOptional()
  @IsDateString(
    { strict: true },
    { message: 'fromDate phải là định dạng ngày hợp lệ' },
  )
  fromDate?: string;

  @IsOptional()
  @IsDateString(
    { strict: true },
    { message: 'toDate phải là định dạng ngày hợp lệ' },
  )
  toDate?: string;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  page?: number = 0;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  size?: number = 10;

  @IsOptional()
  @IsString()
  @IsIn(['asc', 'desc'], { message: 'sort chỉ nhận giá trị asc hoặc desc' })
  sort?: string = 'desc';
}
