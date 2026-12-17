import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { ToNumber } from '../../../common/validation.js';

export class GetAuditLogsQueryDto {
  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @ToNumber({ emptyAsUndefined: true })
  @IsInt()
  @Min(5)
  @Max(100)
  pageSize = 20;

  @IsOptional()
  @IsString()
  action?: string;
}
