import { IsOptional, IsString, IsInt, Min } from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

export class GetFeedingLogsQueryDto {
  @IsString()
  @IsOptional()
  farmId?: string;

  @IsString()
  @IsOptional()
  pondId?: string;

  @IsString()
  @IsOptional()
  cropId?: string;

  @IsString()
  @IsOptional()
  search?: string;

  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(0)
  @IsOptional()
  page?: number = 0;

  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(1)
  @IsOptional()
  size?: number = 10;
}
