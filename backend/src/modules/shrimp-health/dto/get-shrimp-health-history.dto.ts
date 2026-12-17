import {
  IsOptional,
  IsUUID,
  IsDateString,
  IsString,
  IsIn,
} from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

/**
 * DTO for querying shrimp health history with pagination & filters (FE-21).
 */
export class GetShrimpHealthHistoryDto {
  @IsOptional()
  @IsString({ message: 'farmId phải là chuỗi hợp lệ' })
  farmId?: string;

  @IsOptional()
  @IsString({ message: 'pondId phải là chuỗi hợp lệ' })
  pondId?: string;

  @IsOptional()
  @IsString()
  @IsIn(['NORMAL', 'LETHARGIC', 'EDGE_GATHERING', 'LOSS_OF_APPETITE'], {
    message:
      'healthStatus phải là: NORMAL, LETHARGIC, EDGE_GATHERING hoặc LOSS_OF_APPETITE',
  })
  healthStatus?: string;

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
