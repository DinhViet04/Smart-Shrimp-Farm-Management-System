import { Transform, TransformFnParams } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Role } from '@prisma/client';
import { ToNumber } from '../../../common/validation.js';

const parseBooleanQuery = (value: unknown): unknown => {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value;
};

export class GetUsersQueryDto {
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
  search?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @Transform(({ value }: TransformFnParams) => parseBooleanQuery(value))
  @IsBoolean()
  isActive?: boolean;
}
