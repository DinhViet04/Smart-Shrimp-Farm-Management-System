import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  IsDateString,
} from 'class-validator';
import { ToBoolean, ToNumber } from '../../../common/validation.js';

export class GetIncidentsDto {
  @IsOptional()
  @IsString()
  farmId?: string;

  @IsOptional()
  @IsString()
  pondId?: string;

  @IsOptional()
  @IsString()
  cropId?: string;

  @IsOptional()
  @IsIn(['OPEN', 'TREATING', 'RESOLVED'])
  status?: string;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  assignedToMe?: boolean;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  reportedByMe?: boolean;

  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  activeOnly?: boolean;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(0)
  page?: number;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(1)
  @Max(500)
  size?: number;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(1900)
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
}
